<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";

function fail(int $code, string $message): void {
  http_response_code($code);
  echo json_encode(["message" => $message]);
  exit;
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function ensure_documents_schema(PDO $pdo): void {
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_documents (
      document_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      title VARCHAR(191) NOT NULL,
      doc_type VARCHAR(60) NOT NULL DEFAULT 'General',
      file_name VARCHAR(191) NULL,
      file_url TEXT NULL,
      uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      uploaded_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (document_id),
      KEY idx_ehr_documents_patient_code (patient_code),
      KEY idx_ehr_documents_encounter_id (encounter_id),
      KEY idx_ehr_documents_uploaded_at (uploaded_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );
}

function patient_exists(PDO $pdo, string $patientCode): bool {
  if (!table_exists($pdo, "patients")) return false;
  $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM patients WHERE patient_code = :patient_code");
  $stmt->execute([":patient_code" => $patientCode]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  return ((int)($row["c"] ?? 0)) > 0;
}

function safe_filename(string $name): string {
  $name = str_replace(["\\", "/", "\0"], "", $name);
  $name = preg_replace('/[^a-zA-Z0-9._-]/', "_", $name);
  $name = preg_replace('/_+/', "_", $name);
  return trim((string)$name, "._-");
}

if (($_SERVER["REQUEST_METHOD"] ?? "GET") !== "POST") {
  fail(405, "Method not allowed");
}

try {
  ensure_documents_schema($pdo);
} catch (Throwable $e) {
  fail(500, "Failed to initialize documents schema");
}

$patientCode = strtoupper(trim((string)($_POST["patient_code"] ?? "")));
$encounterIdRaw = trim((string)($_POST["encounter_id"] ?? ""));
$encounterId = $encounterIdRaw !== "" ? (int)$encounterIdRaw : null;
$title = trim((string)($_POST["title"] ?? ""));
$docType = trim((string)($_POST["doc_type"] ?? ""));
$uploadedBy = trim((string)($_POST["performed_by"] ?? "admin"));

if ($patientCode === "") fail(400, "Missing patient_code");
if (!patient_exists($pdo, $patientCode)) fail(400, "Patient code not found in Patients table.");
if (!isset($_FILES["file"])) fail(400, "Missing file");

$file = $_FILES["file"];
if (!is_array($file) || (int)($file["error"] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
  fail(400, "File upload failed.");
}

$maxSize = 15 * 1024 * 1024; // 15 MB
$size = (int)($file["size"] ?? 0);
if ($size <= 0 || $size > $maxSize) {
  fail(400, "Invalid file size. Max allowed is 15 MB.");
}

$originalName = (string)($file["name"] ?? "document");
$safeOriginal = safe_filename($originalName);
if ($safeOriginal === "") $safeOriginal = "document";
$ext = strtolower((string)pathinfo($safeOriginal, PATHINFO_EXTENSION));
$allowed = ["pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "csv", "doc", "docx", "xls", "xlsx"];
if (!in_array($ext, $allowed, true)) {
  fail(400, "Unsupported file type.");
}

$uploadsDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . "uploads" . DIRECTORY_SEPARATOR . "ehr";
if (!is_dir($uploadsDir)) {
  if (!mkdir($uploadsDir, 0775, true) && !is_dir($uploadsDir)) {
    fail(500, "Unable to create upload directory.");
  }
}

$stamp = date("Ymd_His");
$rand = bin2hex(random_bytes(4));
$storedName = $patientCode . "_" . $stamp . "_" . $rand . "_" . $safeOriginal;
$targetPath = $uploadsDir . DIRECTORY_SEPARATOR . $storedName;

if (!move_uploaded_file((string)$file["tmp_name"], $targetPath)) {
  fail(500, "Failed to move uploaded file.");
}

$scheme = (!empty($_SERVER["HTTPS"]) && $_SERVER["HTTPS"] !== "off") ? "https" : "http";
$host = (string)($_SERVER["HTTP_HOST"] ?? "pkdnursinghome.com");
$publicUrl = $scheme . "://" . $host . "/pkdnursing/uploads/ehr/" . rawurlencode($storedName);

if ($title === "") $title = pathinfo($safeOriginal, PATHINFO_FILENAME);
if ($docType === "") $docType = "General";

try {
  $stmt = $pdo->prepare(
    "INSERT INTO ehr_documents
      (patient_code, encounter_id, title, doc_type, file_name, file_url, uploaded_at, uploaded_by)
     VALUES
      (:patient_code, :encounter_id, :title, :doc_type, :file_name, :file_url, :uploaded_at, :uploaded_by)"
  );
  $stmt->execute([
    ":patient_code" => $patientCode,
    ":encounter_id" => $encounterId,
    ":title" => $title,
    ":doc_type" => $docType,
    ":file_name" => $safeOriginal,
    ":file_url" => $publicUrl,
    ":uploaded_at" => date("Y-m-d H:i:s"),
    ":uploaded_by" => $uploadedBy !== "" ? $uploadedBy : "admin",
  ]);

  echo json_encode([
    "ok" => true,
    "document_id" => (int)$pdo->lastInsertId(),
    "file_name" => $safeOriginal,
    "file_url" => $publicUrl,
  ]);
  exit;
} catch (Throwable $e) {
  @unlink($targetPath);
  fail(500, "Failed to save document metadata.");
}

