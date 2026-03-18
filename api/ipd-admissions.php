<?php
header("Content-Type: application/json");
require __DIR__ . "/db.php";

function read_json_body(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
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

function normalize_gender(string $value): string {
  $allowed = ["Male", "Female", "Other"];
  return in_array($value, $allowed, true) ? $value : "Male";
}

function normalize_status(string $value): string {
  $allowed = ["Admitted", "Critical", "Discharged"];
  return in_array($value, $allowed, true) ? $value : "Admitted";
}

function normalize_date(?string $value): ?string {
  if ($value === null) return null;
  $trimmed = trim($value);
  if ($trimmed === "") return null;
  if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $trimmed)) return $trimmed;
  return null;
}

function has_column(PDO $pdo, string $table, string $column): bool {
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
  $row = $stmt->fetch();
  return ((int)($row["c"] ?? 0)) > 0;
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function get_primary_key_columns(PDO $pdo, string $table): array {
  $stmt = $pdo->query("SHOW KEYS FROM {$table} WHERE Key_name = 'PRIMARY'");
  $rows = $stmt->fetchAll();
  usort($rows, static fn ($a, $b) => ((int)($a["Seq_in_index"] ?? 0)) <=> ((int)($b["Seq_in_index"] ?? 0)));
  $columns = [];
  foreach ($rows as $row) {
    $name = (string)($row["Column_name"] ?? "");
    if ($name !== "") $columns[] = $name;
  }
  return $columns;
}

function ensure_ipd_schema(PDO $pdo): void {
  if (!table_exists($pdo, "ipd_admissions")) {
    throw new RuntimeException("ipd_admissions table not found.");
  }

  if (!has_column($pdo, "ipd_admissions", "ipd_id")) {
    try {
      $pdo->exec("ALTER TABLE ipd_admissions ADD COLUMN ipd_id VARCHAR(64) NULL");
    } catch (Throwable $e) {
      // Keep API readable even if DDL is restricted.
    }
  }

  if (has_column($pdo, "ipd_admissions", "id")) {
    $pdo->exec("UPDATE ipd_admissions SET ipd_id = COALESCE(NULLIF(ipd_id,''), CAST(id AS CHAR(64))) WHERE ipd_id IS NULL OR ipd_id = ''");
  }

  if (has_column($pdo, "ipd_admissions", "ipd_id")) {
    $pdo->exec("UPDATE ipd_admissions SET ipd_id = UUID() WHERE ipd_id IS NULL OR ipd_id = ''");
  } else {
    return;
  }

  $dupStmt = $pdo->query("SELECT ipd_id FROM ipd_admissions GROUP BY ipd_id HAVING COUNT(*) > 1");
  $dups = $dupStmt->fetchAll();
  foreach ($dups as $dup) {
    $dupId = (string)($dup["ipd_id"] ?? "");
    if ($dupId === "") continue;
    while (true) {
      $countStmt = $pdo->prepare("SELECT COUNT(*) AS c FROM ipd_admissions WHERE ipd_id = :ipd_id");
      $countStmt->execute([":ipd_id" => $dupId]);
      $row = $countStmt->fetch();
      if ((int)($row["c"] ?? 0) <= 1) break;
      $fixStmt = $pdo->prepare("UPDATE ipd_admissions SET ipd_id = UUID() WHERE ipd_id = :ipd_id LIMIT 1");
      $fixStmt->execute([":ipd_id" => $dupId]);
    }
  }

  try {
    $pdo->exec("ALTER TABLE ipd_admissions MODIFY ipd_id VARCHAR(64) NOT NULL");
  } catch (Throwable $e) {
    // Ignore strict-mode DDL errors; API can still use existing schema.
  }
  $pkCols = get_primary_key_columns($pdo, "ipd_admissions");
  if (!(count($pkCols) === 1 && $pkCols[0] === "ipd_id")) {
    try {
      if (!empty($pkCols)) {
        $pdo->exec("ALTER TABLE ipd_admissions DROP PRIMARY KEY");
      }
      $pdo->exec("ALTER TABLE ipd_admissions ADD PRIMARY KEY (ipd_id)");
    } catch (Throwable $e) {
      // PK may be blocked by FK constraints; keep endpoint operational.
    }
  }
}

function resolve_patient(PDO $pdo, ?string $patientCodeInput, ?string $patientIdInput): array {
  $patientsHasId = has_column($pdo, "patients", "id");
  $patientsHasPatientCode = has_column($pdo, "patients", "patient_code");
  $patientCode = $patientCodeInput !== null && trim($patientCodeInput) !== "" ? trim($patientCodeInput) : null;
  $patientId = $patientIdInput !== null && trim($patientIdInput) !== "" ? trim($patientIdInput) : null;

  if ($patientCode === null && $patientId !== null && $patientsHasId) {
    $stmt = $pdo->prepare("SELECT id, patient_code FROM patients WHERE id = :id LIMIT 1");
    $stmt->execute([":id" => $patientId]);
    $row = $stmt->fetch();
    if ($row) {
      $patientCode = (string)($row["patient_code"] ?? "");
      $patientId = (string)($row["id"] ?? $patientId);
    }
  }

  if ($patientCode !== null && $patientsHasPatientCode) {
    $selectId = $patientsHasId ? "id" : "NULL AS id";
    $stmt = $pdo->prepare("SELECT {$selectId}, patient_code FROM patients WHERE patient_code = :patient_code LIMIT 1");
    $stmt->execute([":patient_code" => $patientCode]);
    $row = $stmt->fetch();
    if ($row) {
      return [
        "ok" => true,
        "patient_id" => isset($row["id"]) ? (string)$row["id"] : null,
        "patient_code" => (string)$row["patient_code"],
      ];
    }
  }

  return ["ok" => false];
}

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  ensure_ipd_schema($pdo);
  $limit = isset($_GET["limit"]) ? max(1, min(1000, (int)$_GET["limit"])) : 500;
  $patientsHasId = has_column($pdo, "patients", "id");
  $patientsHasPatientCode = has_column($pdo, "patients", "patient_code");
  $hasPatientCode = has_column($pdo, "ipd_admissions", "patient_code");
  $hasPatientId = has_column($pdo, "ipd_admissions", "patient_id");
  $joinClause = "";
  if ($hasPatientCode && $patientsHasPatientCode) {
    $joinClause = "LEFT JOIN patients p ON p.patient_code = i.patient_code";
  } elseif ($hasPatientId && $patientsHasId) {
    $joinClause = "LEFT JOIN patients p ON p.id = i.patient_id";
  }

  $patientCodeSelect = $hasPatientCode ? "i.patient_code" : "COALESCE(p.patient_code, NULL) AS patient_code";
  $patientIdSelect = $hasPatientId
    ? "i.patient_id"
    : ($patientsHasId ? "COALESCE(p.id, NULL) AS patient_id" : "NULL AS patient_id");

  $idExpr = has_column($pdo, "ipd_admissions", "ipd_id")
    ? "i.ipd_id AS id"
    : (has_column($pdo, "ipd_admissions", "id")
    ? "i.id"
    : "CONCAT(COALESCE(i.patient_code,''), '|', COALESCE(i.admission_date,''), '|', COALESCE(i.treating_doctor,'')) AS id");
  $orderBy = has_column($pdo, "ipd_admissions", "ipd_id")
    ? "i.admission_date DESC, i.ipd_id DESC"
    : (has_column($pdo, "ipd_admissions", "id")
    ? "i.admission_date DESC, i.id DESC"
    : "i.admission_date DESC");

  $sql = "
    SELECT
      {$idExpr},
      {$patientCodeSelect},
      {$patientIdSelect},
      i.patient_name,
      i.age,
      i.gender,
      i.contact,
      i.ward,
      i.bed_number,
      i.diagnosis,
      i.treating_doctor,
      i.location,
      i.admission_date,
      i.expected_discharge,
      i.status,
      i.notes
    FROM ipd_admissions i
    {$joinClause}
    ORDER BY {$orderBy}
    LIMIT {$limit}
  ";
  $stmt = $pdo->query($sql);
  echo json_encode($stmt->fetchAll());
  exit;
}

if ($method === "POST") {
  ensure_ipd_schema($pdo);
  $body = read_json_body();
  $required = ["patient_name", "age", "treating_doctor"];
  foreach ($required as $field) {
    if (!isset($body[$field]) || trim((string)$body[$field]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $field"]);
      exit;
    }
  }

  $resolved = resolve_patient(
    $pdo,
    isset($body["patient_code"]) ? (string)$body["patient_code"] : null,
    isset($body["patient_id"]) ? (string)$body["patient_id"] : null
  );
  if (!$resolved["ok"]) {
    http_response_code(400);
    echo json_encode(["message" => "Patient code not found in Patients table."]);
    exit;
  }

  $id = uuid_v4();
  $hasPatientCode = has_column($pdo, "ipd_admissions", "patient_code");
  $hasPatientId = has_column($pdo, "ipd_admissions", "patient_id");
  $hasIpdId = has_column($pdo, "ipd_admissions", "ipd_id");
  $hasLegacyId = has_column($pdo, "ipd_admissions", "id");

  $columns = [];
  $params = [];
  if ($hasIpdId) {
    $columns[] = "ipd_id";
    $params[":ipd_id"] = $id;
  } elseif ($hasLegacyId) {
    $columns[] = "id";
    $params[":id"] = $id;
  }
  if ($hasPatientCode) {
    $columns[] = "patient_code";
    $params[":patient_code"] = $resolved["patient_code"];
  }
  if ($hasPatientId) {
    $columns[] = "patient_id";
    $params[":patient_id"] = $resolved["patient_id"];
  }
  $columns = array_merge($columns, [
    "patient_name",
    "age",
    "gender",
    "contact",
    "ward",
    "bed_number",
    "diagnosis",
    "treating_doctor",
    "location",
    "admission_date",
    "expected_discharge",
    "status",
    "notes",
  ]);

  $params[":patient_name"] = trim((string)$body["patient_name"]);
  $params[":age"] = max(0, (int)$body["age"]);
  $params[":gender"] = normalize_gender((string)($body["gender"] ?? "Male"));
  $params[":contact"] = isset($body["contact"]) && trim((string)$body["contact"]) !== "" ? trim((string)$body["contact"]) : null;
  $params[":ward"] = trim((string)($body["ward"] ?? "General"));
  $params[":bed_number"] = isset($body["bed_number"]) && trim((string)$body["bed_number"]) !== "" ? trim((string)$body["bed_number"]) : null;
  $params[":diagnosis"] = isset($body["diagnosis"]) && trim((string)$body["diagnosis"]) !== "" ? trim((string)$body["diagnosis"]) : null;
  $params[":treating_doctor"] = trim((string)$body["treating_doctor"]);
  $params[":location"] = trim((string)($body["location"] ?? ""));
  $params[":admission_date"] = normalize_date(isset($body["admission_date"]) ? (string)$body["admission_date"] : null) ?? date("Y-m-d");
  $params[":expected_discharge"] = normalize_date(isset($body["expected_discharge"]) ? (string)$body["expected_discharge"] : null);
  $params[":status"] = normalize_status((string)($body["status"] ?? "Admitted"));
  $params[":notes"] = isset($body["notes"]) && trim((string)$body["notes"]) !== "" ? trim((string)$body["notes"]) : null;

  $placeholders = array_map(static fn ($col) => ":" . $col, $columns);
  $stmt = $pdo->prepare(
    "INSERT INTO ipd_admissions (" . implode(", ", $columns) . ")
     VALUES (" . implode(", ", $placeholders) . ")"
  );
  $stmt->execute($params);

  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

if ($method === "PUT") {
  ensure_ipd_schema($pdo);
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $idColumn = has_column($pdo, "ipd_admissions", "ipd_id")
    ? "ipd_id"
    : (has_column($pdo, "ipd_admissions", "id") ? "id" : null);
  if ($idColumn === null) {
    http_response_code(500);
    echo json_encode(["message" => "IPD admissions identifier column not found."]);
    exit;
  }

  $body = read_json_body();
  $required = ["patient_name", "age", "treating_doctor"];
  foreach ($required as $field) {
    if (!isset($body[$field]) || trim((string)$body[$field]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $field"]);
      exit;
    }
  }

  $resolved = resolve_patient(
    $pdo,
    isset($body["patient_code"]) ? (string)$body["patient_code"] : null,
    isset($body["patient_id"]) ? (string)$body["patient_id"] : null
  );
  if (!$resolved["ok"]) {
    http_response_code(400);
    echo json_encode(["message" => "Patient code not found in Patients table."]);
    exit;
  }

  $hasPatientCode = has_column($pdo, "ipd_admissions", "patient_code");
  $hasPatientId = has_column($pdo, "ipd_admissions", "patient_id");
  $setParts = [];
  $params = [":id" => $id];

  if ($hasPatientCode) {
    $setParts[] = "patient_code = :patient_code";
    $params[":patient_code"] = $resolved["patient_code"];
  }
  if ($hasPatientId) {
    $setParts[] = "patient_id = :patient_id";
    $params[":patient_id"] = $resolved["patient_id"];
  }

  $setParts = array_merge($setParts, [
    "patient_name = :patient_name",
    "age = :age",
    "gender = :gender",
    "contact = :contact",
    "ward = :ward",
    "bed_number = :bed_number",
    "diagnosis = :diagnosis",
    "treating_doctor = :treating_doctor",
    "location = :location",
    "expected_discharge = :expected_discharge",
    "status = :status",
    "notes = :notes",
    "updated_at = CURRENT_TIMESTAMP",
  ]);

  $params[":patient_name"] = trim((string)$body["patient_name"]);
  $params[":age"] = max(0, (int)$body["age"]);
  $params[":gender"] = normalize_gender((string)($body["gender"] ?? "Male"));
  $params[":contact"] = isset($body["contact"]) && trim((string)$body["contact"]) !== "" ? trim((string)$body["contact"]) : null;
  $params[":ward"] = trim((string)($body["ward"] ?? "General"));
  $params[":bed_number"] = isset($body["bed_number"]) && trim((string)$body["bed_number"]) !== "" ? trim((string)$body["bed_number"]) : null;
  $params[":diagnosis"] = isset($body["diagnosis"]) && trim((string)$body["diagnosis"]) !== "" ? trim((string)$body["diagnosis"]) : null;
  $params[":treating_doctor"] = trim((string)$body["treating_doctor"]);
  $params[":location"] = trim((string)($body["location"] ?? ""));
  $params[":expected_discharge"] = normalize_date(isset($body["expected_discharge"]) ? (string)$body["expected_discharge"] : null);
  $params[":status"] = normalize_status((string)($body["status"] ?? "Admitted"));
  $params[":notes"] = isset($body["notes"]) && trim((string)$body["notes"]) !== "" ? trim((string)$body["notes"]) : null;

  $stmt = $pdo->prepare(
    "UPDATE ipd_admissions
     SET " . implode(", ", $setParts) . "
     WHERE {$idColumn} = :id"
  );
  $stmt->execute($params);

  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

if ($method === "DELETE") {
  ensure_ipd_schema($pdo);
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $idColumn = has_column($pdo, "ipd_admissions", "ipd_id")
    ? "ipd_id"
    : (has_column($pdo, "ipd_admissions", "id") ? "id" : null);
  if ($idColumn === null) {
    http_response_code(500);
    echo json_encode(["message" => "IPD admissions identifier column not found."]);
    exit;
  }

  $stmt = $pdo->prepare("DELETE FROM ipd_admissions WHERE {$idColumn} = :id");
  $stmt->execute([":id" => $id]);
  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
