<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";
require_once __DIR__ . "/journal.php";

$method = $_SERVER["REQUEST_METHOD"];

if ($method !== "GET") {
  http_response_code(405);
  echo json_encode(["message" => "Method not allowed"]);
  exit;
}

try {
  ensure_patient_journal_table($pdo);

  $lookup = isset($_GET["lookup"]) ? trim((string)$_GET["lookup"]) : "";
  $patientCode = isset($_GET["patient_code"]) ? trim((string)$_GET["patient_code"]) : "";
  $moduleName = isset($_GET["module_name"]) ? trim((string)$_GET["module_name"]) : "";
  $dateFrom = isset($_GET["date_from"]) ? trim((string)$_GET["date_from"]) : "";
  $dateTo = isset($_GET["date_to"]) ? trim((string)$_GET["date_to"]) : "";
  $limit = isset($_GET["limit"]) ? max(1, min(1000, (int)$_GET["limit"])) : 200;

  if ($lookup === "patients") {
    $lookupSql = "SELECT j.patient_code,
                         COALESCE(NULLIF(TRIM(p.name), ''), 'DELETED') AS patient_name
                  FROM (
                    SELECT DISTINCT patient_code
                    FROM patient_journal
                    WHERE patient_code IS NOT NULL AND patient_code <> ''
                  ) AS j
                  LEFT JOIN patients p ON BINARY p.patient_code = BINARY j.patient_code
                  ORDER BY j.patient_code DESC
                  LIMIT {$limit}";
    $lookupStmt = $pdo->query($lookupSql);
    echo json_encode($lookupStmt->fetchAll(PDO::FETCH_ASSOC));
    exit;
  }

  $where = [];
  $params = [];
  if ($patientCode !== "") {
    $where[] = "patient_code = :patient_code";
    $params[":patient_code"] = $patientCode;
  }
  if ($moduleName !== "") {
    $where[] = "module_name = :module_name";
    $params[":module_name"] = $moduleName;
  }
  if ($dateFrom !== "" && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom)) {
    $where[] = "DATE(activity_at) >= :date_from";
    $params[":date_from"] = $dateFrom;
  }
  if ($dateTo !== "" && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo)) {
    $where[] = "DATE(activity_at) <= :date_to";
    $params[":date_to"] = $dateTo;
  }

  $whereSql = count($where) ? ("WHERE " . implode(" AND ", $where)) : "";
  $sql = "SELECT journal_id, patient_code, module_name, activity_type, reference_table, reference_id, activity_at, details_json, performed_by, created_by
          FROM patient_journal
          {$whereSql}
          ORDER BY activity_at DESC, journal_id DESC
          LIMIT {$limit}";

  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
  echo json_encode($rows);
} catch (Throwable $e) {
  http_response_code(500);
  echo json_encode(["message" => $e->getMessage()]);
}
