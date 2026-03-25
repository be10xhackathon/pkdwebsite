<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";

$method = $_SERVER["REQUEST_METHOD"];
$overrideBody = null;
if ($method === "POST") {
  $overrideBody = read_json_body();
  $override = strtoupper(trim((string)($overrideBody["_method"] ?? "")));
  if ($override === "PUT" || $override === "DELETE") {
    $method = $override;
  }
}

function read_json_body(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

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

function ensure_services_schema(PDO $pdo): void {
  if (!column_exists($pdo, "services", "gst")) {
    $pdo->exec("ALTER TABLE services ADD COLUMN gst DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER fee_amount");
  }
}

if ($method === "GET") {
  try {
    ensure_services_schema($pdo);

    $stmt = $pdo->query(
      "SELECT service_id, service_code, service_name, category, fee_amount, gst, created_at, updated_at
       FROM services
       ORDER BY service_code"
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
    ensure_services_schema($pdo);
    $body = is_array($overrideBody) ? $overrideBody : read_json_body();

    $serviceId = isset($body["service_id"]) ? (int)$body["service_id"] : 0;
    $serviceCode = trim((string)($body["service_code"] ?? ""));
    $serviceName = trim((string)($body["service_name"] ?? ""));
    $category = trim((string)($body["category"] ?? ""));
    $feeAmount = isset($body["fee_amount"]) ? (float)$body["fee_amount"] : 0.0;
    $gst = isset($body["gst"]) ? (float)$body["gst"] : 0.0;

    if ($serviceId <= 0 || $serviceCode === "" || $serviceName === "") {
      http_response_code(400);
      echo json_encode(["message" => "service_id, service_code and service_name are required"]);
      exit;
    }

    $stmt = $pdo->prepare(
      "INSERT INTO services (service_id, service_code, service_name, category, fee_amount, gst)
       VALUES (:service_id, :service_code, :service_name, :category, :fee_amount, :gst)"
    );
    $stmt->execute([
      ":service_id" => $serviceId,
      ":service_code" => $serviceCode,
      ":service_name" => $serviceName,
      ":category" => $category,
      ":fee_amount" => $feeAmount,
      ":gst" => $gst,
    ]);

    echo json_encode(["ok" => true, "id" => $serviceId]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "PUT") {
  try {
    ensure_services_schema($pdo);
    $body = is_array($overrideBody) ? $overrideBody : read_json_body();
    $id = isset($_GET["id"]) ? (int)$_GET["id"] : (isset($body["id"]) ? (int)$body["id"] : 0);
    if ($id <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing or invalid service id"]);
      exit;
    }

    $setParts = [];
    $params = [":id" => $id];

    if (array_key_exists("service_id", $body)) {
      $nextId = (int)$body["service_id"];
      if ($nextId <= 0) {
        http_response_code(400);
        echo json_encode(["message" => "service_id must be a positive integer"]);
        exit;
      }
      $setParts[] = "service_id = :service_id";
      $params[":service_id"] = $nextId;
    }
    if (array_key_exists("service_code", $body)) {
      $setParts[] = "service_code = :service_code";
      $params[":service_code"] = trim((string)$body["service_code"]);
    }
    if (array_key_exists("category", $body)) {
      $setParts[] = "category = :category";
      $params[":category"] = trim((string)$body["category"]);
    }
    if (array_key_exists("service_name", $body)) {
      $setParts[] = "service_name = :service_name";
      $params[":service_name"] = trim((string)$body["service_name"]);
    }
    if (array_key_exists("fee_amount", $body)) {
      $setParts[] = "fee_amount = :fee_amount";
      $params[":fee_amount"] = (float)$body["fee_amount"];
    }
    if (array_key_exists("gst", $body)) {
      $setParts[] = "gst = :gst";
      $params[":gst"] = (float)$body["gst"];
    }

    if (column_exists($pdo, "services", "updated_at")) {
      $setParts[] = "updated_at = CURRENT_TIMESTAMP";
    }

    if (count($setParts) === 0) {
      http_response_code(400);
      echo json_encode(["message" => "No updatable fields provided"]);
      exit;
    }

    $stmt = $pdo->prepare(
      "UPDATE services
       SET " . implode(", ", $setParts) . "
       WHERE service_id = :id"
    );
    $stmt->execute($params);

    if ($stmt->rowCount() === 0) {
      $exists = $pdo->prepare("SELECT service_id FROM services WHERE service_id = :id LIMIT 1");
      $exists->execute([":id" => $id]);
      if (!$exists->fetch(PDO::FETCH_ASSOC)) {
        http_response_code(404);
        echo json_encode(["message" => "Service not found"]);
        exit;
      }
    }

    echo json_encode(["ok" => true, "id" => $params[":service_id"] ?? $id]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "DELETE") {
  try {
    $body = is_array($overrideBody) ? $overrideBody : read_json_body();
    $id = isset($_GET["id"]) ? (int)$_GET["id"] : (isset($body["id"]) ? (int)$body["id"] : 0);
    if ($id <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing or invalid service id"]);
      exit;
    }

    $stmt = $pdo->prepare("DELETE FROM services WHERE service_id = :id");
    $stmt->execute([":id" => $id]);

    if ($stmt->rowCount() === 0) {
      http_response_code(404);
      echo json_encode(["message" => "Service not found"]);
      exit;
    }

    echo json_encode(["ok" => true, "id" => $id]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
