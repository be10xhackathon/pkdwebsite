<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";
require_once __DIR__ . "/journal.php";
require_once __DIR__ . "/patient-code-sequence.php";

function build_initials(string $name): string {
  $trimmed = trim($name);
  if ($trimmed === "") return "PT";
  $parts = preg_split('/\s+/', $trimmed) ?: [];
  $initials = "";
  foreach ($parts as $part) {
    if ($part !== "") {
      $initials .= strtoupper(substr($part, 0, 1));
    }
  }
  return substr($initials ?: "PT", 0, 8);
}

function uuid_v4(): string {
  $data = random_bytes(16);
  $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
  $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
  $hex = bin2hex($data);
  return sprintf(
    "%s-%s-%s-%s-%s",
    substr($hex, 0, 8),
    substr($hex, 8, 4),
    substr($hex, 12, 4),
    substr($hex, 16, 4),
    substr($hex, 20, 12)
  );
}

function has_unique_index_on_column(PDO $pdo, string $table, string $column): bool {
  $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME = :table_name AND COLUMN_NAME = :column_name AND NON_UNIQUE = 0");
  $stmt->execute([
    ":table_name" => $table,
    ":column_name" => $column,
  ]);
  $row = $stmt->fetch();
  return ((int)($row["c"] ?? 0)) > 0;
}

function get_primary_key_columns(PDO $pdo, string $table): array {
  $stmt = $pdo->prepare("SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=:table_name AND CONSTRAINT_NAME='PRIMARY' ORDER BY ORDINAL_POSITION");
  $stmt->execute([":table_name" => $table]);
  $rows = $stmt->fetchAll();
  return array_map(static fn ($r) => (string)$r["COLUMN_NAME"], $rows);
}

function column_exists(PDO $pdo, string $table, string $column): bool {
  $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=:table_name AND COLUMN_NAME=:column_name");
  $stmt->execute([
    ":table_name" => $table,
    ":column_name" => $column,
  ]);
  $row = $stmt->fetch();
  return ((int)($row["c"] ?? 0)) > 0;
}

function appointment_id_column(PDO $pdo): string {
  if (column_exists($pdo, "appointments", "appt_id")) return "appt_id";
  if (column_exists($pdo, "appointments", "id")) return "id";
  throw new RuntimeException("No appointment identifier column found.");
}

function next_appointment_id(PDO $pdo): string {
  if (!column_exists($pdo, "appointments", "appt_id")) {
    throw new RuntimeException("appointments.appt_id column is required for new appointment IDs.");
  }
  $stmt = $pdo->query(
    "SELECT MAX(CAST(SUBSTRING_INDEX(appt_id, '-', -1) AS UNSIGNED)) AS max_no
     FROM appointments
     WHERE appt_id REGEXP '^APP-[0-9]+$'"
  );
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $maxNo = (int)($row["max_no"] ?? 0);
  $next = max(1000, $maxNo) + 1;
  return "APP-" . $next;
}

function ensure_appointments_appt_id(PDO $pdo): void {
  if (!column_exists($pdo, "appointments", "appt_id")) {
    $pdo->exec("ALTER TABLE appointments ADD COLUMN appt_id VARCHAR(64) NULL");
  }

  // Backfill from legacy id values where they already follow APP-*.
  if (column_exists($pdo, "appointments", "id")) {
    $pdo->exec(
      "UPDATE appointments
       SET appt_id = id
       WHERE (appt_id IS NULL OR appt_id = '')
         AND id REGEXP '^APP-[0-9]+$'"
    );
  }

  // Assign APP-* IDs for any remaining rows missing appt_id.
  if (!column_exists($pdo, "appointments", "id")) {
    return;
  }
  $missing = $pdo->query(
    "SELECT id
     FROM appointments
     WHERE appt_id IS NULL OR appt_id = ''
     ORDER BY appointment_date ASC, appointment_time ASC, id ASC"
  )->fetchAll(PDO::FETCH_ASSOC);
  foreach ($missing as $row) {
    $legacyId = (string)($row["id"] ?? "");
    if ($legacyId === "") continue;
    $newId = next_appointment_id($pdo);
    $up = $pdo->prepare("UPDATE appointments SET appt_id = :new_id WHERE id = :legacy_id");
    $up->execute([
      ":new_id" => $newId,
      ":legacy_id" => $legacyId,
    ]);
  }
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function update_fk_references(PDO $pdo, string $parentTable, string $parentColumn, string $oldValue, string $newValue): void {
  $stmt = $pdo->prepare(
    "SELECT TABLE_NAME, COLUMN_NAME
     FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND REFERENCED_TABLE_NAME = :table_name
       AND REFERENCED_COLUMN_NAME = :column_name"
  );
  $stmt->execute([
    ":table_name" => $parentTable,
    ":column_name" => $parentColumn,
  ]);
  $refs = $stmt->fetchAll(PDO::FETCH_ASSOC);
  foreach ($refs as $ref) {
    $table = (string)($ref["TABLE_NAME"] ?? "");
    $column = (string)($ref["COLUMN_NAME"] ?? "");
    if ($table === "" || $column === "") continue;
    if (!table_exists($pdo, $table) || !column_exists($pdo, $table, $column)) continue;
    $up = $pdo->prepare("UPDATE {$table} SET {$column} = :new_id WHERE {$column} = :old_id");
    $up->execute([":new_id" => $newValue, ":old_id" => $oldValue]);
  }
}

function normalize_appointment_ids(PDO $pdo): array {
  $idCol = appointment_id_column($pdo);

  $meta = $pdo->prepare(
    "SELECT COLUMN_TYPE, IS_NULLABLE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'appointments'
       AND COLUMN_NAME = :col
     LIMIT 1"
  );
  $meta->execute([":col" => $idCol]);
  $m = $meta->fetch(PDO::FETCH_ASSOC);
  $colType = strtolower((string)($m["COLUMN_TYPE"] ?? ""));
  $isNullable = strtoupper((string)($m["IS_NULLABLE"] ?? "NO")) === "YES";
  if (strpos($colType, "char") === false && strpos($colType, "text") === false) {
    $pdo->exec("ALTER TABLE appointments MODIFY COLUMN {$idCol} VARCHAR(64) " . ($isNullable ? "NULL" : "NOT NULL"));
  }

  $orderBy = "appointment_date ASC, appointment_time ASC";
  if (!column_exists($pdo, "appointments", "appointment_date")) $orderBy = "1 ASC";
  $orderBy .= ", {$idCol} ASC";
  $rows = $pdo->query("SELECT {$idCol} AS id_value FROM appointments ORDER BY {$orderBy}")->fetchAll(PDO::FETCH_ASSOC);

  $maps = [];
  $counter = 1001;
  foreach ($rows as $row) {
    $old = isset($row["id_value"]) ? (string)$row["id_value"] : "";
    $new = "APP-" . $counter;
    $counter += 1;
    if (trim($old) === $new) continue;
    $maps[] = ["old" => $old, "new" => $new];
  }

  $changed = 0;
  if (count($maps) > 0) {
    $pdo->beginTransaction();
    try {
      foreach ($maps as $map) {
        $old = $map["old"];
        $new = $map["new"];
        $stmt = $pdo->prepare("UPDATE appointments SET {$idCol} = :new_id WHERE {$idCol} = :old_id");
        $stmt->execute([":new_id" => $new, ":old_id" => $old]);
        $changed += (int)$stmt->rowCount();

        update_fk_references($pdo, "appointments", $idCol, $old, $new);

        if (table_exists($pdo, "bills_master") && column_exists($pdo, "bills_master", "appointment_id")) {
          $billStmt = $pdo->prepare("UPDATE bills_master SET appointment_id = :new_id WHERE appointment_id = :old_id");
          $billStmt->execute([":new_id" => $new, ":old_id" => $old]);
        }
        if (table_exists($pdo, "opd_visits") && column_exists($pdo, "opd_visits", "appt_id")) {
          $opdStmt = $pdo->prepare("UPDATE opd_visits SET appt_id = :new_id WHERE appt_id = :old_id");
          $opdStmt->execute([":new_id" => $new, ":old_id" => $old]);
        }
        if (table_exists($pdo, "ipd_admissions") && column_exists($pdo, "ipd_admissions", "appt_id")) {
          $ipdStmt = $pdo->prepare("UPDATE ipd_admissions SET appt_id = :new_id WHERE appt_id = :old_id");
          $ipdStmt->execute([":new_id" => $new, ":old_id" => $old]);
        }
        if (table_exists($pdo, "patient_journal") && column_exists($pdo, "patient_journal", "reference_id")) {
          $jr = $pdo->prepare(
            "UPDATE patient_journal
             SET reference_id = :new_id
             WHERE module_name = 'appointments'
               AND reference_table = 'appointments'
               AND reference_id = :old_id"
          );
          $jr->execute([":new_id" => $new, ":old_id" => $old]);
        }
      }
      $pdo->commit();
    } catch (Throwable $e) {
      if ($pdo->inTransaction()) {
        $pdo->rollBack();
      }
      throw $e;
    }
  }

  return [
    "id_column" => $idCol,
    "rows_changed" => $changed,
    "mappings" => $maps,
  ];
}

function ensure_patients_master_and_appointments_schema(PDO $pdo): void {
  ensure_appointments_appt_id($pdo);
  $patientsHasId = column_exists($pdo, "patients", "id");

  // Keep registered_date as DATETIME so time is preserved (not forced to 00:00:00).
  try {
    $typeStmt = $pdo->query("SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='patients' AND COLUMN_NAME='registered_date' LIMIT 1");
    $typeRow = $typeStmt ? $typeStmt->fetch(PDO::FETCH_ASSOC) : null;
    $dataType = strtolower((string)($typeRow["DATA_TYPE"] ?? ""));
    if ($dataType === "date") {
      $pdo->exec("ALTER TABLE patients MODIFY registered_date DATETIME NOT NULL");
    }
  } catch (Throwable $e) {
    // Non-blocking schema adjustment.
  }

  // Ensure appointments.uhid FK points to patients.uhid.
  $fkStmt = $pdo->query("SELECT CONSTRAINT_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='appointments' AND COLUMN_NAME='uhid' AND REFERENCED_TABLE_NAME='patients' LIMIT 1");
  $fkRow = $fkStmt->fetch();

  if ($fkRow && !empty($fkRow["CONSTRAINT_NAME"]) && ($fkRow["REFERENCED_COLUMN_NAME"] ?? "") !== "uhid") {
    $fkName = str_replace("`", "``", (string)$fkRow["CONSTRAINT_NAME"]);
    $pdo->exec("ALTER TABLE appointments DROP FOREIGN KEY `{$fkName}`");
  }

  // Convert any appointment links still using patients.id to patients.uhid.
  if ($patientsHasId) {
    $pdo->exec("UPDATE appointments a INNER JOIN patients p ON a.uhid = p.id SET a.uhid = p.uhid");
  }
  $pdo->exec("ALTER TABLE appointments MODIFY uhid VARCHAR(32) NULL");

  $fkStmtAfter = $pdo->query("SELECT CONSTRAINT_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='appointments' AND COLUMN_NAME='uhid' AND REFERENCED_TABLE_NAME='patients' LIMIT 1");
  $fkAfter = $fkStmtAfter->fetch();
  if (!$fkAfter || ($fkAfter["REFERENCED_COLUMN_NAME"] ?? "") !== "uhid") {
    $pdo->exec("ALTER TABLE appointments ADD CONSTRAINT fk_appointments_uhid FOREIGN KEY (uhid) REFERENCES patients(uhid) ON DELETE SET NULL ON UPDATE CASCADE");
  }

  // Make patients.uhid the primary key (master key), keep id as unique for compatibility.
  $pkColumns = get_primary_key_columns($pdo, "patients");
  if (!(count($pkColumns) === 1 && $pkColumns[0] === "uhid") && $patientsHasId) {
    if (!has_unique_index_on_column($pdo, "patients", "id")) {
      $pdo->exec("ALTER TABLE patients ADD UNIQUE KEY uk_patients_id (id)");
    }
    $pdo->exec("ALTER TABLE patients DROP PRIMARY KEY, ADD PRIMARY KEY (uhid)");
  }

  // Remove duplicated patient fields from appointments table.
  if (column_exists($pdo, "appointments", "patient_name")) {
    $pdo->exec("ALTER TABLE appointments DROP COLUMN patient_name");
  }
  if (column_exists($pdo, "appointments", "location")) {
    $pdo->exec("ALTER TABLE appointments DROP COLUMN location");
  }
}

if ($_SERVER["REQUEST_METHOD"] === "GET") {
  try {
    if ((string)($_GET["action"] ?? "") === "normalize_appt_ids") {
      $result = normalize_appointment_ids($pdo);
      echo json_encode(["ok" => true] + $result);
      exit;
    }
    $idCol = appointment_id_column($pdo);
    $limit = isset($_GET["limit"]) ? max(1, min(200, (int)$_GET["limit"])) : 50;
    $stmt = $pdo->query("SELECT
        a.{$idCol} AS id,
        a.uhid,
        p.name AS patient_name,
        p.age AS patient_age,
        p.gender AS patient_gender,
        p.location AS location,
        a.doctor_name,
        a.appointment_date,
        a.appointment_time,
        a.appointment_type,
        a.status,
        a.created_at,
        a.updated_at
      FROM appointments a
      LEFT JOIN patients p ON p.uhid = a.uhid
      ORDER BY a.created_at DESC
      LIMIT " . $limit);
    $rows = $stmt->fetchAll();
    echo json_encode($rows);
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to load appointments", "error" => $e->getMessage()]);
  }
  exit;
}

if ($_SERVER["REQUEST_METHOD"] === "PUT") {
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $body = json_decode(file_get_contents("php://input"), true);
  if (!is_array($body)) {
    http_response_code(400);
    echo json_encode(["message" => "Invalid JSON payload"]);
    exit;
  }

  $required = ["doctor_name", "appointment_date", "appointment_time", "appointment_type", "status"];
  foreach ($required as $k) {
    if (!isset($body[$k]) || trim((string)$body[$k]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $k"]);
      exit;
    }
  }

  try {
    $idCol = appointment_id_column($pdo);
    $findAppointment = $pdo->prepare("SELECT {$idCol} AS id, uhid FROM appointments WHERE {$idCol} = :id LIMIT 1");
    $findAppointment->execute([":id" => $id]);
    $appointment = $findAppointment->fetch();
    if (!$appointment) {
      http_response_code(404);
      echo json_encode(["message" => "Appointment not found"]);
      exit;
    }

    $patientCode = isset($appointment["uhid"]) ? (string)$appointment["uhid"] : "";
    if ($patientCode === "") {
      http_response_code(400);
      echo json_encode(["message" => "Appointment uhid is missing"]);
      exit;
    }

    $updateAppointment = $pdo->prepare("UPDATE appointments
      SET doctor_name = :doctor_name,
          appointment_date = :appointment_date,
          appointment_time = :appointment_time,
          appointment_type = :appointment_type,
          status = :status,
          updated_at = CURRENT_TIMESTAMP
      WHERE {$idCol} = :id");
    $updateAppointment->execute([
      ":id" => $id,
      ":doctor_name" => trim((string)$body["doctor_name"]),
      ":appointment_date" => (string)$body["appointment_date"],
      ":appointment_time" => trim((string)$body["appointment_time"]),
      ":appointment_type" => trim((string)$body["appointment_type"]),
      ":status" => trim((string)$body["status"]),
    ]);

    if (isset($body["patient_name"]) || isset($body["location"])) {
      $updatePatient = $pdo->prepare("UPDATE patients
        SET name = COALESCE(:name, name),
            location = COALESCE(:location, location),
            updated_at = CURRENT_TIMESTAMP
        WHERE uhid = :uhid");
      $updatePatient->execute([
        ":name" => isset($body["patient_name"]) && trim((string)$body["patient_name"]) !== "" ? trim((string)$body["patient_name"]) : null,
        ":location" => isset($body["location"]) && trim((string)$body["location"]) !== "" ? trim((string)$body["location"]) : null,
        ":uhid" => $patientCode,
      ]);

      journal_activity(
        $pdo,
        $patientCode,
        "patients",
        "UPDATE_PROFILE_FROM_APPOINTMENT",
        "patients",
        $patientCode,
        [
          "patient_name" => $body["patient_name"] ?? null,
          "location" => $body["location"] ?? null,
        ]
      );
    }

    journal_activity(
      $pdo,
      $patientCode,
      "appointments",
      "UPDATE",
      "appointments",
      $id,
      [
        "doctor_name" => $body["doctor_name"] ?? null,
        "appointment_date" => $body["appointment_date"] ?? null,
        "appointment_time" => $body["appointment_time"] ?? null,
        "appointment_type" => $body["appointment_type"] ?? null,
        "status" => $body["status"] ?? null,
      ]
    );

    echo json_encode(["ok" => true, "id" => $id, "uhid" => $patientCode]);
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to update appointment", "error" => $e->getMessage()]);
  }
  exit;
}

if ($_SERVER["REQUEST_METHOD"] === "DELETE") {
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  try {
    $idCol = appointment_id_column($pdo);
    $findStmt = $pdo->prepare("SELECT {$idCol} AS id, uhid FROM appointments WHERE {$idCol} = :id LIMIT 1");
    $findStmt->execute([":id" => $id]);
    $row = $findStmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
      http_response_code(404);
      echo json_encode(["message" => "Appointment not found"]);
      exit;
    }

    $patientCode = isset($row["uhid"]) ? (string)$row["uhid"] : "";
    $deleteStmt = $pdo->prepare("DELETE FROM appointments WHERE {$idCol} = :id");
    $deleteStmt->execute([":id" => $id]);

    if ($deleteStmt->rowCount() < 1) {
      http_response_code(404);
      echo json_encode(["message" => "Appointment not found"]);
      exit;
    }

    if ($patientCode !== "") {
      journal_activity(
        $pdo,
        $patientCode,
        "appointments",
        "DELETE",
        "appointments",
        $id,
        ["status" => "deleted"]
      );
    }

    echo json_encode(["ok" => true, "id" => $id]);
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to delete appointment", "error" => $e->getMessage()]);
  }
  exit;
}

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
  http_response_code(405);
  echo json_encode(["message" => "Method not allowed. Use GET, POST, PUT, or DELETE."]);
  exit;
}

$body = json_decode(file_get_contents("php://input"), true);
$required = ["patient_name","doctor_name","location","appointment_date","appointment_time","appointment_type","status"];
foreach ($required as $k) {
  if (empty($body[$k])) {
    http_response_code(400);
    echo json_encode(["message" => "Missing field: $k"]);
    exit;
  }
}

try {
  ensure_patients_master_and_appointments_schema($pdo);
  $pdo->exec("LOCK TABLES patients WRITE, appointments WRITE");
  $createdNewPatient = false;
  $newPatientDetails = null;

  $patientName = trim((string)$body["patient_name"]);
  $location = trim((string)$body["location"]);
  $appointmentDate = (string)$body["appointment_date"];
  $mobile = isset($body["mobile"]) ? trim((string)$body["mobile"]) : null;
  $patientAgeRaw = isset($body["patient_age"]) ? trim((string)$body["patient_age"]) : "";
  $patientAge = is_numeric($patientAgeRaw) ? max(0, (int)$patientAgeRaw) : 0;
  $patientGenderRaw = isset($body["patient_gender"]) ? trim((string)$body["patient_gender"]) : "";
  $allowedGenders = ["Male", "Female", "Other"];
  $patientGender = in_array($patientGenderRaw, $allowedGenders, true) ? $patientGenderRaw : "Male";

  $patient = false;
  $patientsHasId = column_exists($pdo, "patients", "id");
  $patientSelect = $patientsHasId ? "id, uhid" : "uhid";
  if ($mobile !== null && $mobile !== "") {
    $findByMobile = $pdo->prepare("SELECT {$patientSelect} FROM patients WHERE mobile = :mobile ORDER BY created_at DESC LIMIT 1");
    $findByMobile->execute([":mobile" => $mobile]);
    $patient = $findByMobile->fetch();
  }
  if (!$patient) {
    $findByNameLocation = $pdo->prepare("SELECT {$patientSelect} FROM patients WHERE name = :name AND location = :location ORDER BY created_at DESC LIMIT 1");
    $findByNameLocation->execute([
      ":name" => $patientName,
      ":location" => $location,
    ]);
    $patient = $findByNameLocation->fetch();
  }

  if ($patient && !empty($patient["uhid"])) {
    $appointmentPatientCode = (string)$patient["uhid"];
  } else {
    $patientId = uuid_v4();
    $newPatientCode = next_uhid($pdo);
    if ($patientsHasId) {
      $insertPatient = $pdo->prepare("INSERT INTO patients
        (id, uhid, name, age, gender, mobile, location, status, registered_date, initials)
        VALUES (:id, :uhid, :name, :age, :gender, :mobile, :location, :status, :registered_date, :initials)");
    } else {
      $insertPatient = $pdo->prepare("INSERT INTO patients
        (uhid, name, age, gender, mobile, location, status, registered_date, initials)
        VALUES (:uhid, :name, :age, :gender, :mobile, :location, :status, :registered_date, :initials)");
    }
    try {
      $insertParams = [
        ":uhid" => $newPatientCode,
        ":name" => $patientName,
        ":age" => $patientAge,
        ":gender" => $patientGender,
        ":mobile" => $mobile !== "" ? $mobile : null,
        ":location" => $location,
        ":status" => "Outpatient",
        ":registered_date" => date("Y-m-d H:i:s"),
        ":initials" => build_initials($patientName),
      ];
      if ($patientsHasId) {
        $insertParams[":id"] = $patientId;
      }
      $insertPatient->execute($insertParams);
      $appointmentPatientCode = $newPatientCode;
      $createdNewPatient = true;
      $newPatientDetails = [
        "name" => $patientName,
        "age" => $patientAge,
        "gender" => $patientGender,
        "mobile" => $mobile,
        "location" => $location,
      ];
    } catch (Throwable $insertPatientError) {
      // If mobile already exists, reuse that patient instead of failing appointment creation.
      if ($mobile !== null && $mobile !== "") {
        $retryByMobile = $pdo->prepare("SELECT uhid FROM patients WHERE mobile = :mobile ORDER BY created_at DESC LIMIT 1");
        $retryByMobile->execute([":mobile" => $mobile]);
        $existingByMobile = $retryByMobile->fetch();
        if ($existingByMobile && !empty($existingByMobile["uhid"])) {
          $appointmentPatientCode = (string)$existingByMobile["uhid"];
        } else {
          throw $insertPatientError;
        }
      } else {
        throw $insertPatientError;
      }
    }
  }

  // Keep Patients as master: always sync patient demographics from appointment form.
  $updatePatient = $pdo->prepare("UPDATE patients
    SET name = :name,
        location = :location,
        age = :age,
        gender = :gender,
        updated_at = CURRENT_TIMESTAMP
    WHERE uhid = :uhid");
  $updatePatient->execute([
    ":name" => $patientName,
    ":location" => $location,
    ":age" => $patientAge,
    ":gender" => $patientGender,
    ":uhid" => $appointmentPatientCode,
  ]);

  $idCol = appointment_id_column($pdo);
  $id = next_appointment_id($pdo);
  $sql = "INSERT INTO appointments
  ({$idCol}, uhid, doctor_name, appointment_date, appointment_time, appointment_type, status)
  VALUES (:id,:uhid,:doctor_name,:appointment_date,:appointment_time,:appointment_type,:status)";
  $stmt = $pdo->prepare($sql);
  $stmt->execute([
    ":id" => $id,
    ":uhid" => $appointmentPatientCode,
    ":doctor_name" => $body["doctor_name"],
    ":appointment_date" => $appointmentDate,
    ":appointment_time" => $body["appointment_time"],
    ":appointment_type" => $body["appointment_type"],
    ":status" => $body["status"],
  ]);

  $pdo->exec("UNLOCK TABLES");
  if ($createdNewPatient) {
    journal_activity(
      $pdo,
      $appointmentPatientCode,
      "patients",
      "CREATE",
      "patients",
      $appointmentPatientCode,
      $newPatientDetails
    );
  }
  journal_activity(
    $pdo,
    $appointmentPatientCode,
    "appointments",
    "CREATE",
    "appointments",
    $id,
    [
      "doctor_name" => $body["doctor_name"] ?? null,
      "appointment_date" => $appointmentDate,
      "appointment_time" => $body["appointment_time"] ?? null,
      "appointment_type" => $body["appointment_type"] ?? null,
      "status" => $body["status"] ?? null,
    ]
  );
  echo json_encode(["ok" => true, "id" => $id, "uhid" => $appointmentPatientCode]);
} catch (Throwable $e) {
  try {
    $pdo->exec("UNLOCK TABLES");
  } catch (Throwable $unlockError) {
    // Ignore unlock failures in error path.
  }
  http_response_code(500);
  echo json_encode(["message" => "Failed to create appointment", "error" => $e->getMessage()]);
}
