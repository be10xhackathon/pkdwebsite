<?php
date_default_timezone_set('Asia/Kolkata');

$port = 3306;
$dbName = "u866320482_pkd";
$user = "u866320482_pkd";
$password = "Nithila@2014";
$hosts = [
  "srv1137.hstgr.io",
  "localhost",
  "127.0.0.1",
];

$pdo = null;
$lastDbError = null;
foreach ($hosts as $host) {
  $dsn = "mysql:host={$host};port={$port};dbname={$dbName};charset=utf8mb4";
  try {
    $pdo = new PDO($dsn, $user, $password, [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
      PDO::ATTR_EMULATE_PREPARES => false,
      PDO::ATTR_TIMEOUT => 5,
    ]);
    break;
  } catch (Throwable $e) {
    $lastDbError = $e;
  }
}

if (!$pdo instanceof PDO) {
  http_response_code(500);
  header("Content-Type: application/json");
  echo json_encode(["message" => "Database connection failed"]);
  exit;
}

if (!function_exists("db_table_exists")) {
  function db_table_exists(PDO $pdo, string $table): bool {
    $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t");
    $stmt->execute([":t" => $table]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return ((int)($row["c"] ?? 0)) > 0;
  }
}

if (!function_exists("db_column_exists")) {
  function db_column_exists(PDO $pdo, string $table, string $column): bool {
    $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND COLUMN_NAME = :c");
    $stmt->execute([":t" => $table, ":c" => $column]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return ((int)($row["c"] ?? 0)) > 0;
  }
}

if (!function_exists("migrate_patient_code_to_uhid")) {
  function migrate_patient_code_to_uhid(PDO $pdo): void {
  $tables = [
    "patients",
    "appointments",
    "opd_visits",
    "ipd_admissions",
    "bills_master",
    "ehr_encounters",
    "ehr_vitals",
    "ehr_diagnosis",
    "ehr_medication",
    "ehr_allergies",
    "ehr_clinical_notes",
    "ehr_documents",
  ];

    foreach ($tables as $table) {
      if (!db_table_exists($pdo, $table)) continue;
      if (!db_column_exists($pdo, $table, "patient_code")) continue;
      if (db_column_exists($pdo, $table, "uhid")) continue;
      try {
        $pdo->exec("ALTER TABLE `{$table}` RENAME COLUMN `patient_code` TO `uhid`");
      } catch (Throwable $e) {
        // Keep request alive; individual API handlers can still fail with clear message.
      }
    }
  }
}

try {
  migrate_patient_code_to_uhid($pdo);
} catch (Throwable $e) {
  // Never fail API bootstrap on optional schema migration attempts.
}
