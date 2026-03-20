<?php
date_default_timezone_set('Asia/Kolkata');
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

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  $stmt = $pdo->query("SELECT id, name, specialty, department, mobile, email, patients, rating, status, initials FROM doctors ORDER BY name");
  echo json_encode($stmt->fetchAll());
  exit;
}

if ($method === "POST") {
  $body = read_json_body();
  $required = ["name", "specialty", "department"];
  foreach ($required as $field) {
    if (!isset($body[$field]) || trim((string)$body[$field]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $field"]);
      exit;
    }
  }

  $id = isset($body["id"]) && trim((string)$body["id"]) !== "" ? trim((string)$body["id"]) : uuid_v4();
  $stmt = $pdo->prepare(
    "INSERT INTO doctors (id, name, specialty, department, mobile, email, patients, rating, status, initials)
     VALUES (:id, :name, :specialty, :department, :mobile, :email, :patients, :rating, :status, :initials)"
  );
  $stmt->execute([
    ":id" => $id,
    ":name" => trim((string)$body["name"]),
    ":specialty" => trim((string)$body["specialty"]),
    ":department" => trim((string)$body["department"]),
    ":mobile" => isset($body["mobile"]) && trim((string)$body["mobile"]) !== "" ? trim((string)$body["mobile"]) : null,
    ":email" => isset($body["email"]) && trim((string)$body["email"]) !== "" ? trim((string)$body["email"]) : null,
    ":patients" => isset($body["patients"]) ? (int)$body["patients"] : 0,
    ":rating" => isset($body["rating"]) ? (float)$body["rating"] : 0,
    ":status" => isset($body["status"]) && trim((string)$body["status"]) !== "" ? trim((string)$body["status"]) : "Available",
    ":initials" => isset($body["initials"]) && trim((string)$body["initials"]) !== "" ? trim((string)$body["initials"]) : null,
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
  $required = ["name", "specialty", "department"];
  foreach ($required as $field) {
    if (!isset($body[$field]) || trim((string)$body[$field]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $field"]);
      exit;
    }
  }

  $stmt = $pdo->prepare(
    "UPDATE doctors
     SET name = :name,
         specialty = :specialty,
         department = :department,
         mobile = :mobile,
         email = :email,
         status = :status,
         initials = :initials,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = :id"
  );
  $stmt->execute([
    ":id" => $id,
    ":name" => trim((string)$body["name"]),
    ":specialty" => trim((string)$body["specialty"]),
    ":department" => trim((string)$body["department"]),
    ":mobile" => isset($body["mobile"]) && trim((string)$body["mobile"]) !== "" ? trim((string)$body["mobile"]) : null,
    ":email" => isset($body["email"]) && trim((string)$body["email"]) !== "" ? trim((string)$body["email"]) : null,
    ":status" => isset($body["status"]) && trim((string)$body["status"]) !== "" ? trim((string)$body["status"]) : "Available",
    ":initials" => isset($body["initials"]) && trim((string)$body["initials"]) !== "" ? trim((string)$body["initials"]) : null,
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
  $stmt = $pdo->prepare("DELETE FROM doctors WHERE id = :id");
  $stmt->execute([":id" => $id]);
  echo json_encode(["ok" => true, "id" => $id]);
  exit;
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
