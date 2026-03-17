<?php
header("Content-Type: application/json");
require __DIR__ . "/db.php";

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  try {
    $stmt = $pdo->query(
      "SELECT service_id, service_code, service_name, category, fee_amount, created_at, updated_at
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
