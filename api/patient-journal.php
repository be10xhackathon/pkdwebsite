<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
  http_response_code(405);
  echo json_encode(["message" => "Method not allowed"]);
  exit;
}

echo json_encode([]);
