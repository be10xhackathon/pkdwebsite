<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";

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

if ($method === "GET") {
  try {
    if (!column_exists($pdo, "services", "gst")) {
      $pdo->exec("ALTER TABLE services ADD COLUMN gst DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER fee_amount");
    }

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

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
