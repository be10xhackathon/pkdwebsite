<?php
date_default_timezone_set('Asia/Kolkata');
require __DIR__ . "/db.php";

function fail(int $code, string $message): void {
  http_response_code($code);
  header("Content-Type: application/json");
  echo json_encode(["message" => $message]);
  exit;
}

function extension_of(string $nameOrPath): string {
  $ext = pathinfo($nameOrPath, PATHINFO_EXTENSION);
  return strtolower(trim((string)$ext));
}

function content_disposition_for(string $mime, string $filename, string $sourcePath = ""): string {
  $inlineMimes = [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "text/plain",
    "text/csv",
    "text/html",
  ];
  $inlineExts = ["pdf", "jpg", "jpeg", "png", "gif", "webp", "txt", "csv", "html", "htm"];
  $ext = extension_of($filename);
  if ($ext === "" && $sourcePath !== "") {
    $ext = extension_of($sourcePath);
  }
  $disposition = (in_array(strtolower($mime), $inlineMimes, true) || in_array($ext, $inlineExts, true))
    ? "inline"
    : "attachment";
  return $disposition . '; filename="' . addslashes($filename) . '"';
}

$documentId = isset($_GET["document_id"]) ? (int)$_GET["document_id"] : 0;
if ($documentId <= 0) {
  fail(400, "Missing or invalid document_id");
}

try {
  $stmt = $pdo->prepare(
    "SELECT document_id, title, file_name, file_url
     FROM ehr_documents
     WHERE document_id = :document_id
     LIMIT 1"
  );
  $stmt->execute([":document_id" => $documentId]);
  $doc = $stmt->fetch(PDO::FETCH_ASSOC);
  if (!$doc) fail(404, "Document not found");

  $fileUrl = trim((string)($doc["file_url"] ?? ""));
  if ($fileUrl === "") fail(404, "Document URL is empty");

  $filename = trim((string)($doc["file_name"] ?? ""));
  if ($filename === "") {
    $filename = trim((string)($doc["title"] ?? ""));
  }
  if ($filename === "") $filename = "ehr-document-" . $documentId;

  $isRemote = preg_match('/^https?:\/\//i', $fileUrl) === 1;
  if ($isRemote) {
    $content = false;
    $contentType = "application/octet-stream";

    if (function_exists("curl_init")) {
      $ch = curl_init($fileUrl);
      curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT => 30,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_USERAGENT => "PKDEHRDownload/1.0",
      ]);
      $content = curl_exec($ch);
      $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
      $ctype = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
      if ($ctype !== "") $contentType = explode(";", $ctype)[0];
      curl_close($ch);
      if ($status >= 400 || $content === false) {
        fail(502, "Unable to fetch remote document. Source returned HTTP " . $status);
      }
    } else {
      $content = @file_get_contents($fileUrl);
      if ($content === false) {
        fail(502, "Unable to fetch remote document.");
      }
    }

    header("Content-Type: " . $contentType);
    header("X-Content-Type-Options: nosniff");
    header("Content-Disposition: " . content_disposition_for($contentType, $filename, $fileUrl));
    header("Content-Length: " . strlen($content));
    echo $content;
    exit;
  }

  $pathCandidates = [];
  $root = dirname(__DIR__);
  $clean = str_replace(["\\", "\0"], ["/", ""], $fileUrl);
  $pathCandidates[] = $clean;
  $pathCandidates[] = $root . "/" . ltrim($clean, "/");
  if (str_starts_with($clean, "/pkdnursing/")) {
    $pathCandidates[] = $root . "/" . substr($clean, strlen("/pkdnursing/"));
  }

  $localPath = null;
  foreach ($pathCandidates as $candidate) {
    if (@is_file($candidate)) {
      $localPath = $candidate;
      break;
    }
  }
  if ($localPath === null) {
    fail(404, "Document file not found on server.");
  }

  $finfo = finfo_open(FILEINFO_MIME_TYPE);
  $mime = $finfo ? (string)finfo_file($finfo, $localPath) : "application/octet-stream";
  if ($finfo) finfo_close($finfo);
  if ($mime === "") $mime = "application/octet-stream";

  header("Content-Type: " . $mime);
  header("X-Content-Type-Options: nosniff");
  header("Content-Disposition: " . content_disposition_for($mime, $filename, $localPath));
  header("Content-Length: " . filesize($localPath));
  readfile($localPath);
  exit;
} catch (Throwable $e) {
  fail(500, "Failed to download document: " . $e->getMessage());
}
