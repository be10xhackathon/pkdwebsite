<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";
require_once __DIR__ . "/journal.php";
require_once __DIR__ . "/patient-code-sequence.php";

$method = $_SERVER["REQUEST_METHOD"];

function column_exists(PDO $pdo, string $table, string $column): bool {
  $stmt = $pdo->prepare(
    "SELECT COUNT(*) AS c
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = :table_name
       AND COLUMN_NAME = :column_name"
  );
  $stmt->execute([
    ":table_name" => $table,
    ":column_name" => $column,
  ]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  return ((int)($row["c"] ?? 0)) > 0;
}

function read_json_body(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

function normalize_patient_code(?string $patientCode): ?string {
  $value = trim((string)$patientCode);
  if ($value === "") return null;
  return strtoupper($value);
}

function quote_ident(string $name): string {
  return "`" . str_replace("`", "``", $name) . "`";
}

function fallback_next_patient_code(PDO $pdo): string {
  $stmt = $pdo->query(
    "SELECT MAX(CAST(SUBSTRING_INDEX(patient_code, '-', -1) AS UNSIGNED)) AS max_no
     FROM patients
     WHERE patient_code REGEXP '^(PT|PKD)-[0-9]+$'"
  );
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $maxNo = (int)($row["max_no"] ?? 5000);
  $next = max(5000, $maxNo) + 1;
  return "PKD-" . str_pad((string)$next, 4, "0", STR_PAD_LEFT);
}

function fk_name_for_table(string $table): string {
  $base = "fk_" . preg_replace('/[^a-zA-Z0-9_]/', "_", $table) . "_patient_code";
  if (strlen($base) <= 60) return $base;
  return substr($base, 0, 45) . "_" . substr(sha1($table), 0, 14);
}

function migrate_patient_code_prefix(PDO $pdo, string $fromPrefix, string $toPrefix): array {
  $from = strtoupper(trim($fromPrefix));
  $to = strtoupper(trim($toPrefix));
  if ($from === "" || $to === "" || $from === $to) {
    throw new RuntimeException("Invalid prefix migration request.");
  }

  $fromLike = $from . "-%";
  $fromLen = strlen($from) + 2; // prefix + hyphen, SQL SUBSTRING is 1-based
  $qTo = $pdo->quote($to);
  $qFromLike = $pdo->quote($fromLike);
  $fromLenInt = (int)$fromLen;

  $dbStmt = $pdo->query("SELECT DATABASE() AS dbname");
  $dbRow = $dbStmt->fetch(PDO::FETCH_ASSOC);
  $db = (string)($dbRow["dbname"] ?? "");
  if ($db === "") {
    throw new RuntimeException("Database not selected.");
  }

  $tablesStmt = $pdo->prepare(
    "SELECT TABLE_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = :db
       AND COLUMN_NAME = 'patient_code'
     ORDER BY CASE WHEN TABLE_NAME = 'patients' THEN 0 ELSE 1 END, TABLE_NAME"
  );
  $tablesStmt->execute([":db" => $db]);
  $tables = array_map(static fn ($r) => (string)$r["TABLE_NAME"], $tablesStmt->fetchAll(PDO::FETCH_ASSOC));
  if (count($tables) === 0) {
    return ["tables_updated" => 0, "rows_updated" => 0, "details" => []];
  }

  $details = [];
  $totalRows = 0;
  $pdo->beginTransaction();
  try {
    foreach ($tables as $table) {
      $qt = quote_ident($table);
      $stmt = $pdo->query(
        "UPDATE {$qt}
         SET patient_code = CONCAT({$qTo}, '-', SUBSTRING(patient_code, {$fromLenInt}))
         WHERE patient_code LIKE {$qFromLike}"
      );
      $affected = (int)$stmt->rowCount();
      $totalRows += $affected;
      $details[] = ["table" => $table, "rows_updated" => $affected];
    }
    $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) {
      $pdo->rollBack();
    }
    throw $e;
  }

  return [
    "from_prefix" => $from,
    "to_prefix" => $to,
    "tables_updated" => count($details),
    "rows_updated" => $totalRows,
    "details" => $details,
  ];
}

function enforce_patient_code_foreign_keys(PDO $pdo): array {
  $dbStmt = $pdo->query("SELECT DATABASE() AS dbname");
  $dbRow = $dbStmt->fetch(PDO::FETCH_ASSOC);
  $db = (string)($dbRow["dbname"] ?? "");
  if ($db === "") {
    throw new RuntimeException("Database not selected.");
  }

  $tablesStmt = $pdo->prepare(
    "SELECT TABLE_NAME, IS_NULLABLE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = :db
       AND COLUMN_NAME = 'patient_code'
       AND TABLE_NAME <> 'patients'"
  );
  $tablesStmt->execute([":db" => $db]);
  $tables = $tablesStmt->fetchAll(PDO::FETCH_ASSOC);

  $patientMetaStmt = $pdo->prepare(
    "SELECT COLUMN_TYPE, CHARACTER_SET_NAME, COLLATION_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = :db
       AND TABLE_NAME = 'patients'
       AND COLUMN_NAME = 'patient_code'
     LIMIT 1"
  );
  $patientMetaStmt->execute([":db" => $db]);
  $patientMeta = $patientMetaStmt->fetch(PDO::FETCH_ASSOC);
  if (!$patientMeta) {
    throw new RuntimeException("patients.patient_code metadata not found.");
  }
  $parentColumnType = (string)$patientMeta["COLUMN_TYPE"];
  $parentCharset = (string)($patientMeta["CHARACTER_SET_NAME"] ?? "");
  $parentCollation = (string)($patientMeta["COLLATION_NAME"] ?? "");
  $safeParentCollation = preg_replace('/[^a-zA-Z0-9_]/', '', $parentCollation);
  $joinExpr = $safeParentCollation !== ""
    ? ("p.`patient_code` = x.`patient_code` COLLATE " . $safeParentCollation)
    : "p.`patient_code` = x.`patient_code`";

  $parentIdxStmt = $pdo->prepare(
    "SELECT COUNT(*) AS c
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = :db
       AND TABLE_NAME = 'patients'
       AND COLUMN_NAME = 'patient_code'
       AND NON_UNIQUE = 0"
  );
  $parentIdxStmt->execute([":db" => $db]);
  $hasUniqueParentKey = ((int)($parentIdxStmt->fetch(PDO::FETCH_ASSOC)["c"] ?? 0)) > 0;
  if (!$hasUniqueParentKey) {
    $pdo->exec("ALTER TABLE `patients` ADD UNIQUE INDEX `uq_patients_patient_code` (`patient_code`)");
  }

  $pkStmt = $pdo->prepare(
    "SELECT COUNT(*) AS c
     FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = :db
       AND TABLE_NAME = 'patients'
       AND CONSTRAINT_TYPE = 'PRIMARY KEY'"
  );
  $pkStmt->execute([":db" => $db]);
  $hasPrimary = ((int)($pkStmt->fetch(PDO::FETCH_ASSOC)["c"] ?? 0)) > 0;
  if (!$hasPrimary) {
    $pdo->exec("ALTER TABLE `patients` ADD PRIMARY KEY (`patient_code`)");
  }

  $details = [];

  foreach ($tables as $t) {
    $table = (string)$t["TABLE_NAME"];
    $nullable = strtoupper((string)$t["IS_NULLABLE"]) === "YES";
    $qt = quote_ident($table);

    $fkStmt = $pdo->prepare(
      "SELECT CONSTRAINT_NAME
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = :db
         AND TABLE_NAME = :table
         AND COLUMN_NAME = 'patient_code'
         AND REFERENCED_TABLE_NAME IS NOT NULL"
    );
    $fkStmt->execute([
      ":db" => $db,
      ":table" => $table,
    ]);
    $existingFks = $fkStmt->fetchAll(PDO::FETCH_ASSOC);
    $dropped = [];

    foreach ($existingFks as $fkRow) {
      $fkName = (string)$fkRow["CONSTRAINT_NAME"];
      $pdo->exec("ALTER TABLE {$qt} DROP FOREIGN KEY " . quote_ident($fkName));
      $dropped[] = $fkName;
    }

    $charsetSql = $parentCharset !== "" ? " CHARACTER SET {$parentCharset}" : "";
    $collationSql = $parentCollation !== "" ? " COLLATE {$parentCollation}" : "";
    $nullSql = $nullable ? " NULL" : " NOT NULL";
    $pdo->exec(
      "ALTER TABLE {$qt}
       MODIFY COLUMN `patient_code` {$parentColumnType}{$charsetSql}{$collationSql}{$nullSql}"
    );

    $orphansSql = "SELECT COUNT(*) AS c
      FROM {$qt} x
      LEFT JOIN `patients` p ON {$joinExpr}
      WHERE x.`patient_code` IS NOT NULL
        AND (
          TRIM(x.`patient_code`) = ''
          OR p.`patient_code` IS NULL
        )";
    $orphans = (int)($pdo->query($orphansSql)->fetch(PDO::FETCH_ASSOC)["c"] ?? 0);
    $cleaned = 0;

    if ($orphans > 0) {
      if ($nullable) {
        $cleaned = (int)$pdo->exec(
          "UPDATE {$qt} x
           LEFT JOIN `patients` p ON {$joinExpr}
           SET x.`patient_code` = NULL
           WHERE x.`patient_code` IS NOT NULL
             AND (
               TRIM(x.`patient_code`) = ''
               OR p.`patient_code` IS NULL
             )"
        );
      } else {
        $cleaned = (int)$pdo->exec(
          "DELETE x
           FROM {$qt} x
           LEFT JOIN `patients` p ON {$joinExpr}
           WHERE x.`patient_code` IS NOT NULL
             AND (
               TRIM(x.`patient_code`) = ''
               OR p.`patient_code` IS NULL
             )"
        );
      }
    }

    $idxStmt = $pdo->prepare(
      "SELECT COUNT(*) AS c
       FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = :db
         AND TABLE_NAME = :table
         AND COLUMN_NAME = 'patient_code'"
    );
    $idxStmt->execute([
      ":db" => $db,
      ":table" => $table,
    ]);
    $hasIndex = ((int)($idxStmt->fetch(PDO::FETCH_ASSOC)["c"] ?? 0)) > 0;

    if (!$hasIndex) {
      $idxName = "idx_" . preg_replace('/[^a-zA-Z0-9_]/', "_", $table) . "_patient_code";
      if (strlen($idxName) > 64) {
        $idxName = substr($idxName, 0, 49) . "_" . substr(sha1($table), 0, 14);
      }
      $pdo->exec("ALTER TABLE {$qt} ADD INDEX " . quote_ident($idxName) . " (`patient_code`)");
    }

    $fkName = fk_name_for_table($table);
    $pdo->exec(
      "ALTER TABLE {$qt}
       ADD CONSTRAINT " . quote_ident($fkName) . "
       FOREIGN KEY (`patient_code`) REFERENCES `patients`(`patient_code`)
       ON UPDATE CASCADE
       ON DELETE CASCADE"
    );

    $details[] = [
      "table" => $table,
      "orphans_found" => $orphans,
      "rows_cleaned" => $cleaned,
      "dropped_fks" => $dropped,
      "fk_added" => $fkName,
    ];
  }

  return [
    "database" => $db,
    "tables_processed" => count($details),
    "details" => $details,
  ];
}

if ($method === "GET") {
  try {
    if ((string)($_GET["action"] ?? "") === "show_create_patient_fk_tables") {
      $out = [];
      foreach (["patients", "appointments"] as $tbl) {
        $stmt = $pdo->query("SHOW CREATE TABLE " . quote_ident($tbl));
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        $out[$tbl] = $row["Create Table"] ?? null;
      }
      echo json_encode(["ok" => true, "tables" => $out]);
      exit;
    }

    if ((string)($_GET["action"] ?? "") === "diagnose_appointments_fk") {
      try {
        $pdo->exec("DROP TABLE IF EXISTS `appointments_fk_test`");
        $pdo->exec(
          "CREATE TABLE `appointments_fk_test` (
            `appt_id` varchar(64) NOT NULL,
            `patient_code` varchar(32) DEFAULT NULL,
            KEY `idx_appointments_fk_test_patient_code` (`patient_code`),
            CONSTRAINT `fk_appointments_fk_test_patient_code`
              FOREIGN KEY (`patient_code`) REFERENCES `patients`(`patient_code`)
              ON UPDATE CASCADE ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        $pdo->exec("DROP TABLE IF EXISTS `appointments_fk_test`");
        echo json_encode(["ok" => true, "message" => "Temp FK table create/drop succeeded"]);
        exit;
      } catch (Throwable $e) {
        $statusText = "";
        try {
          $statusRow = $pdo->query("SHOW ENGINE INNODB STATUS")->fetch(PDO::FETCH_ASSOC);
          $statusText = (string)($statusRow["Status"] ?? "");
        } catch (Throwable $ignored) {
          $statusText = "";
        }
        echo json_encode([
          "ok" => false,
          "message" => $e->getMessage(),
          "innodb_status_excerpt" => $statusText !== "" ? substr($statusText, 0, 4000) : null,
        ]);
        exit;
      }
    }

    if ((string)($_GET["action"] ?? "") === "rebuild_appointments_with_patient_fk") {
      try {
        $inboundStmt = $pdo->query(
          "SELECT
             kcu.TABLE_NAME,
             kcu.CONSTRAINT_NAME,
             kcu.COLUMN_NAME,
             kcu.REFERENCED_COLUMN_NAME,
             rc.UPDATE_RULE,
             rc.DELETE_RULE
           FROM information_schema.KEY_COLUMN_USAGE kcu
           JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
             ON rc.CONSTRAINT_SCHEMA = kcu.TABLE_SCHEMA
            AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
            AND rc.TABLE_NAME = kcu.TABLE_NAME
           WHERE kcu.TABLE_SCHEMA = DATABASE()
             AND kcu.REFERENCED_TABLE_NAME = 'appointments'"
        );
        $inbound = $inboundStmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($inbound as $fk) {
          $childTable = quote_ident((string)$fk["TABLE_NAME"]);
          $fkName = quote_ident((string)$fk["CONSTRAINT_NAME"]);
          $pdo->exec("ALTER TABLE {$childTable} DROP FOREIGN KEY {$fkName}");
        }

        $pdo->exec("DROP TABLE IF EXISTS `appointments_new_fk`");
        $pdo->exec(
          "CREATE TABLE `appointments_new_fk` (
            `appt_id` varchar(64) NOT NULL,
            `patient_code` varchar(32) DEFAULT NULL,
            `doctor_name` varchar(191) NOT NULL,
            `appointment_date` date NOT NULL,
            `appointment_time` varchar(32) NOT NULL,
            `appointment_type` varchar(100) NOT NULL,
            `status` enum('Confirmed','Pending','Cancelled') NOT NULL DEFAULT 'Pending',
            `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
            `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
            KEY `idx_appointments_patient_code` (`patient_code`),
            CONSTRAINT `fk_appointments_patient_code`
              FOREIGN KEY (`patient_code`) REFERENCES `patients`(`patient_code`)
              ON UPDATE CASCADE ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );

        $pdo->exec(
          "INSERT INTO `appointments_new_fk`
           (`appt_id`, `patient_code`, `doctor_name`, `appointment_date`, `appointment_time`, `appointment_type`, `status`, `created_at`, `updated_at`)
           SELECT `appt_id`, `patient_code`, `doctor_name`, `appointment_date`, `appointment_time`, `appointment_type`, `status`, `created_at`, `updated_at`
           FROM `appointments`"
        );

        $pdo->exec("DROP TABLE `appointments`");
        $pdo->exec("RENAME TABLE `appointments_new_fk` TO `appointments`");

        foreach ($inbound as $fk) {
          $childTable = quote_ident((string)$fk["TABLE_NAME"]);
          $fkName = quote_ident((string)$fk["CONSTRAINT_NAME"]);
          $childColumn = quote_ident((string)$fk["COLUMN_NAME"]);
          $refColumn = quote_ident((string)$fk["REFERENCED_COLUMN_NAME"]);
          $updateRule = strtoupper((string)$fk["UPDATE_RULE"] ?: "CASCADE");
          $deleteRule = strtoupper((string)$fk["DELETE_RULE"] ?: "RESTRICT");
          $pdo->exec(
            "ALTER TABLE {$childTable}
             ADD CONSTRAINT {$fkName}
             FOREIGN KEY ({$childColumn}) REFERENCES `appointments`({$refColumn})
             ON UPDATE {$updateRule}
             ON DELETE {$deleteRule}"
          );
        }

        echo json_encode([
          "ok" => true,
          "message" => "appointments rebuilt with patient_code FK",
          "inbound_fks_restored" => count($inbound),
        ]);
        exit;
      } catch (Throwable $e) {
        http_response_code(500);
        echo json_encode(["ok" => false, "message" => $e->getMessage()]);
        exit;
      }
    }

    if ((string)($_GET["action"] ?? "") === "inspect_patient_code_fk_state") {
      $db = (string)($pdo->query("SELECT DATABASE() AS dbname")->fetch(PDO::FETCH_ASSOC)["dbname"] ?? "");
      $parentMetaStmt = $pdo->prepare(
        "SELECT COLLATION_NAME
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = :db
           AND TABLE_NAME = 'patients'
           AND COLUMN_NAME = 'patient_code'
         LIMIT 1"
      );
      $parentMetaStmt->execute([":db" => $db]);
      $parentCollation = (string)($parentMetaStmt->fetch(PDO::FETCH_ASSOC)["COLLATION_NAME"] ?? "");
      $safeParentCollation = preg_replace('/[^a-zA-Z0-9_]/', '', $parentCollation);
      $joinExpr = $safeParentCollation !== ""
        ? ("p.patient_code = t.patient_code COLLATE " . $safeParentCollation)
        : "p.patient_code = t.patient_code";
      $tablesStmt = $pdo->prepare(
        "SELECT c.TABLE_NAME, c.IS_NULLABLE, c.COLUMN_TYPE, c.CHARACTER_SET_NAME, c.COLLATION_NAME, t.ENGINE
         FROM information_schema.COLUMNS c
         JOIN information_schema.TABLES t
           ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
         WHERE c.TABLE_SCHEMA = :db
           AND c.COLUMN_NAME = 'patient_code'
         ORDER BY c.TABLE_NAME"
      );
      $tablesStmt->execute([":db" => $db]);
      $tables = $tablesStmt->fetchAll(PDO::FETCH_ASSOC);
      foreach ($tables as &$tbl) {
        $tableName = (string)$tbl["TABLE_NAME"];
        $qt = quote_ident($tableName);
        $counts = $pdo->query(
          "SELECT
             SUM(CASE WHEN t.patient_code IS NOT NULL THEN 1 ELSE 0 END) AS non_null_count,
             SUM(CASE WHEN t.patient_code IS NOT NULL AND TRIM(t.patient_code) = '' THEN 1 ELSE 0 END) AS blank_count,
             SUM(CASE WHEN t.patient_code IS NOT NULL AND TRIM(t.patient_code) <> '' THEN 1 ELSE 0 END) AS valued_count,
             SUM(CASE WHEN t.patient_code IS NOT NULL AND TRIM(t.patient_code) <> '' AND p.patient_code IS NULL THEN 1 ELSE 0 END) AS orphan_count
           FROM {$qt} t
           LEFT JOIN patients p ON {$joinExpr}"
        )->fetch(PDO::FETCH_ASSOC);
        $tbl["non_null_count"] = (int)($counts["non_null_count"] ?? 0);
        $tbl["blank_count"] = (int)($counts["blank_count"] ?? 0);
        $tbl["valued_count"] = (int)($counts["valued_count"] ?? 0);
        $tbl["orphan_count"] = (int)($counts["orphan_count"] ?? 0);
      }
      unset($tbl);

      $idxStmt = $pdo->prepare(
        "SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = :db
           AND COLUMN_NAME = 'patient_code'
         ORDER BY TABLE_NAME, INDEX_NAME"
      );
      $idxStmt->execute([":db" => $db]);
      $indexes = $idxStmt->fetchAll(PDO::FETCH_ASSOC);

      $fkStmt = $pdo->prepare(
        "SELECT TABLE_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
         FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = :db
           AND COLUMN_NAME = 'patient_code'
           AND REFERENCED_TABLE_NAME IS NOT NULL
         ORDER BY TABLE_NAME, CONSTRAINT_NAME"
      );
      $fkStmt->execute([":db" => $db]);
      $fks = $fkStmt->fetchAll(PDO::FETCH_ASSOC);

      echo json_encode([
        "ok" => true,
        "database" => $db,
        "tables" => $tables,
        "indexes" => $indexes,
        "fks" => $fks,
      ]);
      exit;
    }

    if ((string)($_GET["action"] ?? "") === "enforce_patient_code_fks") {
      $result = enforce_patient_code_foreign_keys($pdo);
      echo json_encode(["ok" => true] + $result);
      exit;
    }

    if ((string)($_GET["action"] ?? "") === "migrate_patient_code_prefix") {
      $fromPrefix = isset($_GET["from"]) ? (string)$_GET["from"] : "PT";
      $toPrefix = isset($_GET["to"]) ? (string)$_GET["to"] : "PKD";
      $result = migrate_patient_code_prefix($pdo, $fromPrefix, $toPrefix);
      echo json_encode(["ok" => true] + $result);
      exit;
    }

    $idExpr = column_exists($pdo, "patients", "id")
      ? "id"
      : "patient_code AS id";
    $notesExpr = column_exists($pdo, "patients", "notes")
      ? "notes"
      : "NULL AS notes";
    $addressExpr = column_exists($pdo, "patients", "address")
      ? "address"
      : "location AS address";
    $stmt = $pdo->query(
      "SELECT {$idExpr}, patient_code, name, age, gender, mobile, location, {$addressExpr}, status, registered_date, initials, {$notesExpr}
       FROM patients
       ORDER BY patient_code DESC"
    );
    echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "POST") {
  try {
    $body = read_json_body();
    $name = trim((string)($body["name"] ?? ""));
    $location = trim((string)($body["location"] ?? ""));
    if ($name === "" || $location === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing required fields"]);
      exit;
    }

    $hasNotes = column_exists($pdo, "patients", "notes");
    $patientCode = "";
    if (function_exists("next_patient_code")) {
      try {
        $patientCode = next_patient_code($pdo);
      } catch (Throwable $ignored) {
        $patientCode = fallback_next_patient_code($pdo);
      }
    } else {
      $patientCode = fallback_next_patient_code($pdo);
    }
    $age = isset($body["age"]) ? (int)$body["age"] : 0;
    $gender = trim((string)($body["gender"] ?? "Male"));
    $mobile = trim((string)($body["mobile"] ?? ""));
    $status = trim((string)($body["status"] ?? "Outpatient"));
    $registeredDate = trim((string)($body["registered_date"] ?? date("Y-m-d")));
    $initials = trim((string)($body["initials"] ?? ""));

    if ($hasNotes) {
      $stmt = $pdo->prepare(
        "INSERT INTO patients (patient_code, name, age, gender, mobile, location, status, registered_date, initials, notes)
         VALUES (:patient_code, :name, :age, :gender, :mobile, :location, :status, :registered_date, :initials, :notes)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":name" => $name,
        ":age" => $age,
        ":gender" => $gender !== "" ? $gender : "Male",
        ":mobile" => $mobile !== "" ? $mobile : null,
        ":location" => $location,
        ":status" => $status !== "" ? $status : "Outpatient",
        ":registered_date" => $registeredDate !== "" ? $registeredDate : date("Y-m-d"),
        ":initials" => $initials !== "" ? $initials : null,
        ":notes" => isset($body["notes"]) ? trim((string)$body["notes"]) : null,
      ]);
    } else {
      $stmt = $pdo->prepare(
        "INSERT INTO patients (patient_code, name, age, gender, mobile, location, status, registered_date, initials)
         VALUES (:patient_code, :name, :age, :gender, :mobile, :location, :status, :registered_date, :initials)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":name" => $name,
        ":age" => $age,
        ":gender" => $gender !== "" ? $gender : "Male",
        ":mobile" => $mobile !== "" ? $mobile : null,
        ":location" => $location,
        ":status" => $status !== "" ? $status : "Outpatient",
        ":registered_date" => $registeredDate !== "" ? $registeredDate : date("Y-m-d"),
        ":initials" => $initials !== "" ? $initials : null,
      ]);
    }

    if (function_exists("journal_activity")) {
      journal_activity(
        $pdo,
        $patientCode,
        "Patients",
        "CREATE",
        "patients",
        $patientCode,
        [
          "name" => $name,
          "status" => $status,
          "location" => $location,
        ]
      );
    }

    echo json_encode(["ok" => true, "id" => $patientCode, "patient_code" => $patientCode]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "PUT") {
  try {
    $id = trim((string)($_GET["id"] ?? ""));
    if ($id === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $body = read_json_body();
    $name = trim((string)($body["name"] ?? ""));
    $location = trim((string)($body["location"] ?? ""));
    if ($name === "" || $location === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing required fields"]);
      exit;
    }

    $hasId = column_exists($pdo, "patients", "id");
    $hasNotes = column_exists($pdo, "patients", "notes");
    $where = $hasId ? "(patient_code = :id OR id = :id)" : "patient_code = :id";
    $existsStmt = $pdo->prepare("SELECT COUNT(*) AS c FROM patients WHERE {$where}");
    $existsStmt->execute([":id" => $id]);
    $existsRow = $existsStmt->fetch(PDO::FETCH_ASSOC);
    if ((int)($existsRow["c"] ?? 0) === 0) {
      http_response_code(404);
      echo json_encode(["message" => "Patient not found"]);
      exit;
    }

    $age = isset($body["age"]) ? (int)$body["age"] : 0;
    $gender = trim((string)($body["gender"] ?? "Male"));
    $mobile = trim((string)($body["mobile"] ?? ""));
    $status = trim((string)($body["status"] ?? "Outpatient"));
    $registeredDate = trim((string)($body["registered_date"] ?? date("Y-m-d")));
    $initials = trim((string)($body["initials"] ?? ""));

    if ($hasNotes) {
      $stmt = $pdo->prepare(
        "UPDATE patients
         SET name = :name,
             age = :age,
             gender = :gender,
             mobile = :mobile,
             location = :location,
             status = :status,
             registered_date = :registered_date,
             initials = :initials,
             notes = :notes
         WHERE {$where}"
      );
      $stmt->execute([
        ":id" => $id,
        ":name" => $name,
        ":age" => $age,
        ":gender" => $gender !== "" ? $gender : "Male",
        ":mobile" => $mobile !== "" ? $mobile : null,
        ":location" => $location,
        ":status" => $status !== "" ? $status : "Outpatient",
        ":registered_date" => $registeredDate !== "" ? $registeredDate : date("Y-m-d"),
        ":initials" => $initials !== "" ? $initials : null,
        ":notes" => isset($body["notes"]) ? trim((string)$body["notes"]) : null,
      ]);
    } else {
      $stmt = $pdo->prepare(
        "UPDATE patients
         SET name = :name,
             age = :age,
             gender = :gender,
             mobile = :mobile,
             location = :location,
             status = :status,
             registered_date = :registered_date,
             initials = :initials
         WHERE {$where}"
      );
      $stmt->execute([
        ":id" => $id,
        ":name" => $name,
        ":age" => $age,
        ":gender" => $gender !== "" ? $gender : "Male",
        ":mobile" => $mobile !== "" ? $mobile : null,
        ":location" => $location,
        ":status" => $status !== "" ? $status : "Outpatient",
        ":registered_date" => $registeredDate !== "" ? $registeredDate : date("Y-m-d"),
        ":initials" => $initials !== "" ? $initials : null,
      ]);
    }

    if (function_exists("journal_activity")) {
      journal_activity(
        $pdo,
        strtoupper($id),
        "Patients",
        "UPDATE",
        "patients",
        strtoupper($id),
        [
          "name" => $name,
          "status" => $status,
          "location" => $location,
        ]
      );
    }

    echo json_encode(["ok" => true, "id" => strtoupper($id)]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "DELETE") {
  try {
    $id = trim((string)($_GET["id"] ?? ""));
    if ($id === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $hasId = column_exists($pdo, "patients", "id");
    $where = $hasId ? "(patient_code = :id OR id = :id)" : "patient_code = :id";

    $beforeStmt = $pdo->prepare(
      "SELECT patient_code, name, age, gender, mobile, location, status, registered_date, initials
       FROM patients
       WHERE {$where}
       LIMIT 1"
    );
    $beforeStmt->execute([":id" => $id]);
    $before = $beforeStmt->fetch(PDO::FETCH_ASSOC);
    if (!$before) {
      http_response_code(404);
      echo json_encode(["message" => "Patient not found"]);
      exit;
    }

    $stmt = $pdo->prepare("DELETE FROM patients WHERE {$where}");
    $stmt->execute([":id" => $id]);

    if ((int)$stmt->rowCount() === 0) {
      http_response_code(404);
      echo json_encode(["message" => "Patient not found"]);
      exit;
    }

    if (function_exists("journal_activity")) {
      journal_activity(
        $pdo,
        strtoupper($id),
        "Patients",
        "DELETE",
        "patients",
        strtoupper((string)($before["patient_code"] ?? $id)),
        [
          "deleted" => true,
          "patient_code" => $before["patient_code"] ?? strtoupper($id),
          "name" => $before["name"] ?? null,
          "age" => isset($before["age"]) ? (int)$before["age"] : null,
          "gender" => $before["gender"] ?? null,
          "mobile" => $before["mobile"] ?? null,
          "location" => $before["location"] ?? null,
          "status" => $before["status"] ?? null,
          "registered_date" => $before["registered_date"] ?? null,
          "initials" => $before["initials"] ?? null,
        ]
      );
    }

    echo json_encode(["ok" => true, "id" => strtoupper($id)]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
