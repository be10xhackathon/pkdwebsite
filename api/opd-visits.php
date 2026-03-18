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

function normalize_status(string $value): string {
  $allowed = ["Waiting", "In Consultation", "Completed"];
  return in_array($value, $allowed, true) ? $value : "Waiting";
}

function normalize_gender(string $value): string {
  $allowed = ["Male", "Female", "Other"];
  return in_array($value, $allowed, true) ? $value : "Male";
}

function normalize_date(string $value): string {
  if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) return $value;
  return date("Y-m-d");
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function column_exists(PDO $pdo, string $table, string $column): bool {
  if (!table_exists($pdo, $table)) return false;
  $stmt = $pdo->query("SHOW COLUMNS FROM {$table} LIKE " . $pdo->quote($column));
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

function ensure_opd_schema(PDO $pdo): void {
  if (!table_exists($pdo, "opd_visits")) {
    throw new RuntimeException("opd_visits table not found.");
  }

  if (!column_exists($pdo, "opd_visits", "opd_id")) {
    $pdo->exec("ALTER TABLE opd_visits ADD COLUMN opd_id VARCHAR(64) NULL");
  }

  if (column_exists($pdo, "opd_visits", "id")) {
    $pdo->exec("UPDATE opd_visits SET opd_id = COALESCE(NULLIF(opd_id,''), CAST(id AS CHAR(64))) WHERE opd_id IS NULL OR opd_id = ''");
  }

  $pdo->exec("UPDATE opd_visits SET opd_id = UUID() WHERE opd_id IS NULL OR opd_id = ''");

  // Resolve duplicate opd_id values before adding PK.
  $dupStmt = $pdo->query("SELECT opd_id FROM opd_visits GROUP BY opd_id HAVING COUNT(*) > 1");
  $dups = $dupStmt->fetchAll();
  foreach ($dups as $dup) {
    $dupId = (string)($dup["opd_id"] ?? "");
    if ($dupId === "") continue;
    while (true) {
      $countStmt = $pdo->prepare("SELECT COUNT(*) AS c FROM opd_visits WHERE opd_id = :opd_id");
      $countStmt->execute([":opd_id" => $dupId]);
      $row = $countStmt->fetch();
      if ((int)($row["c"] ?? 0) <= 1) break;
      $fixStmt = $pdo->prepare("UPDATE opd_visits SET opd_id = UUID() WHERE opd_id = :opd_id LIMIT 1");
      $fixStmt->execute([":opd_id" => $dupId]);
    }
  }

  $pdo->exec("ALTER TABLE opd_visits MODIFY opd_id VARCHAR(64) NOT NULL");
  $pkCols = get_primary_key_columns($pdo, "opd_visits");
  if (!(count($pkCols) === 1 && $pkCols[0] === "opd_id")) {
    if (!empty($pkCols)) {
      $pdo->exec("ALTER TABLE opd_visits DROP PRIMARY KEY");
    }
    $pdo->exec("ALTER TABLE opd_visits ADD PRIMARY KEY (opd_id)");
  }
}

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  try {
    ensure_opd_schema($pdo);
    $limit = isset($_GET["limit"]) ? max(1, min(1000, (int)$_GET["limit"])) : 500;
    $idExpr = column_exists($pdo, "opd_visits", "opd_id")
      ? "opd_id AS id"
      : (column_exists($pdo, "opd_visits", "id")
      ? "id"
      : "CONCAT(COALESCE(patient_code,''), '|', COALESCE(visit_date,''), '|', COALESCE(visit_time,''), '|', COALESCE(doctor_name,'')) AS id");
    $patientIdExpr = column_exists($pdo, "opd_visits", "patient_id")
      ? "patient_id"
      : "'' AS patient_id";
    $orderBy = column_exists($pdo, "opd_visits", "opd_id")
      ? "visit_date DESC, visit_time DESC, opd_id DESC"
      : (column_exists($pdo, "opd_visits", "id")
      ? "visit_date DESC, id DESC"
      : "visit_date DESC, visit_time DESC");

    $stmt = $pdo->query(
      "SELECT
        {$idExpr},
        patient_code,
        {$patientIdExpr},
        patient_name,
        age,
        gender,
        doctor_name,
        location,
        visit_date,
        visit_time,
        token_no,
        status
      FROM opd_visits
      ORDER BY {$orderBy}
      LIMIT " . $limit
    );
    echo json_encode($stmt->fetchAll());
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to load OPD visits", "error" => $e->getMessage()]);
  }
  exit;
}

if ($method === "POST") {
  ensure_opd_schema($pdo);
  $body = read_json_body();
  $required = ["patient_code", "patient_name", "doctor_name", "visit_time"];
  foreach ($required as $field) {
    if (!isset($body[$field]) || trim((string)$body[$field]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $field"]);
      exit;
    }
  }

  $hasOpdId = column_exists($pdo, "opd_visits", "opd_id");
  $hasPatientId = column_exists($pdo, "opd_visits", "patient_id");
  $opdId = uuid_v4();

  $columns = [];
  $values = [];
  $params = [];

  if ($hasOpdId) {
    $columns[] = "opd_id";
    $values[] = ":opd_id";
    $params[":opd_id"] = $opdId;
  } elseif (column_exists($pdo, "opd_visits", "id")) {
    $columns[] = "id";
    $values[] = ":id";
    $params[":id"] = $opdId;
  }

  $columns[] = "patient_code";
  $values[] = ":patient_code";
  $params[":patient_code"] = trim((string)$body["patient_code"]);

  if ($hasPatientId) {
    $columns[] = "patient_id";
    $values[] = ":patient_id";
    $params[":patient_id"] = isset($body["patient_id"]) ? trim((string)$body["patient_id"]) : null;
  }

  $columns = array_merge($columns, ["patient_name", "age", "gender", "doctor_name", "location", "visit_date", "visit_time", "token_no", "status"]);
  $values = array_merge($values, [":patient_name", ":age", ":gender", ":doctor_name", ":location", ":visit_date", ":visit_time", ":token_no", ":status"]);

  $params[":patient_name"] = trim((string)$body["patient_name"]);
  $params[":age"] = max(0, (int)($body["age"] ?? 0));
  $params[":gender"] = normalize_gender((string)($body["gender"] ?? "Male"));
  $params[":doctor_name"] = trim((string)$body["doctor_name"]);
  $params[":location"] = isset($body["location"]) ? trim((string)$body["location"]) : "";
  $params[":visit_date"] = normalize_date((string)($body["visit_date"] ?? date("Y-m-d")));
  $params[":visit_time"] = trim((string)$body["visit_time"]);
  $params[":token_no"] = isset($body["token_no"]) ? trim((string)$body["token_no"]) : "";
  $params[":status"] = normalize_status((string)($body["status"] ?? "Waiting"));

  $sql = "INSERT INTO opd_visits (" . implode(", ", $columns) . ") VALUES (" . implode(", ", $values) . ")";
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);

  echo json_encode(["ok" => true, "id" => $opdId]);
  exit;
}

if ($method === "PUT") {
  ensure_opd_schema($pdo);
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $idColumn = column_exists($pdo, "opd_visits", "opd_id")
    ? "opd_id"
    : (column_exists($pdo, "opd_visits", "id") ? "id" : null);
  if ($idColumn === null) {
    http_response_code(500);
    echo json_encode(["message" => "OPD visits identifier column not found."]);
    exit;
  }

  $body = read_json_body();
  $hasPatientId = column_exists($pdo, "opd_visits", "patient_id");
  $setParts = [
    "patient_code = :patient_code",
    "patient_name = :patient_name",
    "age = :age",
    "gender = :gender",
    "doctor_name = :doctor_name",
    "location = :location",
    "visit_date = :visit_date",
    "visit_time = :visit_time",
    "token_no = :token_no",
    "status = :status",
    "updated_at = CURRENT_TIMESTAMP",
  ];
  if ($hasPatientId) {
    array_unshift($setParts, "patient_id = :patient_id");
  }

  $sql = "UPDATE opd_visits SET " . implode(", ", $setParts) . " WHERE {$idColumn} = :id";
  $stmt = $pdo->prepare($sql);
  $params = [
    ":id" => $id,
    ":patient_code" => trim((string)($body["patient_code"] ?? "")),
    ":patient_name" => trim((string)($body["patient_name"] ?? "")),
    ":age" => max(0, (int)($body["age"] ?? 0)),
    ":gender" => normalize_gender((string)($body["gender"] ?? "Male")),
    ":doctor_name" => trim((string)($body["doctor_name"] ?? "")),
    ":location" => isset($body["location"]) ? trim((string)$body["location"]) : "",
    ":visit_date" => normalize_date((string)($body["visit_date"] ?? date("Y-m-d"))),
    ":visit_time" => trim((string)($body["visit_time"] ?? "")),
    ":token_no" => isset($body["token_no"]) ? trim((string)$body["token_no"]) : "",
    ":status" => normalize_status((string)($body["status"] ?? "Waiting")),
  ];
  if ($hasPatientId) {
    $params[":patient_id"] = isset($body["patient_id"]) ? trim((string)$body["patient_id"]) : null;
  }
  $stmt->execute($params);

  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

if ($method === "DELETE") {
  ensure_opd_schema($pdo);
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $idColumn = column_exists($pdo, "opd_visits", "opd_id")
    ? "opd_id"
    : (column_exists($pdo, "opd_visits", "id") ? "id" : null);
  if ($idColumn === null) {
    http_response_code(500);
    echo json_encode(["message" => "OPD visits identifier column not found."]);
    exit;
  }

  $stmt = $pdo->prepare("DELETE FROM opd_visits WHERE {$idColumn} = :id");
  $stmt->execute([":id" => $id]);
  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
