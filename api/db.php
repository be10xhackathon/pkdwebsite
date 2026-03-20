<?php
date_default_timezone_set('Asia/Kolkata');

$host = "srv1137.hstgr.io";
$port = 3306;
$dbName = "u866320482_pkd";
$user = "u866320482_pkd";
$password = "Nithila@2014";

$dsn = "mysql:host={$host};port={$port};dbname={$dbName};charset=utf8mb4";

try {
  $pdo = new PDO($dsn, $user, $password, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
  ]);
} catch (Throwable $e) {
  http_response_code(500);
  header("Content-Type: application/json");
  echo json_encode(["message" => "Database connection failed"]);
  exit;
}
