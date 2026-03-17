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

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  $limit = isset($_GET["limit"]) ? max(1, min(1000, (int)$_GET["limit"])) : 500;
  $stmt = $pdo->query(
    "SELECT
      id,
      patient_code,
      patient_id,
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
    ORDER BY visit_date DESC, id DESC
    LIMIT " . $limit
  );
  echo json_encode($stmt->fetchAll());
  exit;
}

if ($method === "POST") {
  $body = read_json_body();
  $required = ["patient_code", "patient_name", "doctor_name", "visit_time"];
  foreach ($required as $field) {
    if (!isset($body[$field]) || trim((string)$body[$field]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $field"]);
      exit;
    }
  }

  $id = uuid_v4();
  $stmt = $pdo->prepare(
    "INSERT INTO opd_visits
      (id, patient_code, patient_id, patient_name, age, gender, doctor_name, location, visit_date, visit_time, token_no, status)
    VALUES
      (:id, :patient_code, :patient_id, :patient_name, :age, :gender, :doctor_name, :location, :visit_date, :visit_time, :token_no, :status)"
  );

  $stmt->execute([
    ":id" => $id,
    ":patient_code" => trim((string)$body["patient_code"]),
    ":patient_id" => isset($body["patient_id"]) ? trim((string)$body["patient_id"]) : null,
    ":patient_name" => trim((string)$body["patient_name"]),
    ":age" => max(0, (int)($body["age"] ?? 0)),
    ":gender" => normalize_gender((string)($body["gender"] ?? "Male")),
    ":doctor_name" => trim((string)$body["doctor_name"]),
    ":location" => isset($body["location"]) ? trim((string)$body["location"]) : "",
    ":visit_date" => normalize_date((string)($body["visit_date"] ?? date("Y-m-d"))),
    ":visit_time" => trim((string)$body["visit_time"]),
    ":token_no" => isset($body["token_no"]) ? trim((string)$body["token_no"]) : "",
    ":status" => normalize_status((string)($body["status"] ?? "Waiting")),
  ]);

  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

if ($method === "PUT") {
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $body = read_json_body();
  $stmt = $pdo->prepare(
    "UPDATE opd_visits SET
      patient_code = :patient_code,
      patient_id = :patient_id,
      patient_name = :patient_name,
      age = :age,
      gender = :gender,
      doctor_name = :doctor_name,
      location = :location,
      visit_date = :visit_date,
      visit_time = :visit_time,
      token_no = :token_no,
      status = :status,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = :id"
  );

  $stmt->execute([
    ":id" => $id,
    ":patient_code" => trim((string)($body["patient_code"] ?? "")),
    ":patient_id" => isset($body["patient_id"]) ? trim((string)$body["patient_id"]) : null,
    ":patient_name" => trim((string)($body["patient_name"] ?? "")),
    ":age" => max(0, (int)($body["age"] ?? 0)),
    ":gender" => normalize_gender((string)($body["gender"] ?? "Male")),
    ":doctor_name" => trim((string)($body["doctor_name"] ?? "")),
    ":location" => isset($body["location"]) ? trim((string)$body["location"]) : "",
    ":visit_date" => normalize_date((string)($body["visit_date"] ?? date("Y-m-d"))),
    ":visit_time" => trim((string)($body["visit_time"] ?? "")),
    ":token_no" => isset($body["token_no"]) ? trim((string)$body["token_no"]) : "",
    ":status" => normalize_status((string)($body["status"] ?? "Waiting")),
  ]);

  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

if ($method === "DELETE") {
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $stmt = $pdo->prepare("DELETE FROM opd_visits WHERE id = :id");
  $stmt->execute([":id" => $id]);
  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
