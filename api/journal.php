<?php
date_default_timezone_set('Asia/Kolkata');

function journal_column_exists(PDO $pdo, string $table, string $column): bool {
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

function resolve_performed_by(): string {
  $fromHeader = trim((string)($_SERVER["HTTP_X_USER_ID"] ?? ""));
  if ($fromHeader !== "") {
    return $fromHeader;
  }
  $fromAltHeader = trim((string)($_SERVER["HTTP_X_USER"] ?? ""));
  if ($fromAltHeader !== "") {
    return $fromAltHeader;
  }
  $fromServerUser = trim((string)($_SERVER["REMOTE_USER"] ?? ""));
  if ($fromServerUser !== "") {
    return $fromServerUser;
  }
  return "admin";
}

function ensure_patient_journal_table(PDO $pdo): void {
  static $checked = false;
  if ($checked) {
    return;
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS patient_journal (
      journal_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(32) NULL,
      module_name VARCHAR(64) NOT NULL,
      activity_type VARCHAR(64) NOT NULL,
      reference_table VARCHAR(64) NULL,
      reference_id VARCHAR(128) NULL,
      activity_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      details_json LONGTEXT NULL,
      performed_by VARCHAR(128) NOT NULL DEFAULT 'admin',
      created_by VARCHAR(128) NULL,
      PRIMARY KEY (journal_id),
      KEY idx_patient_journal_patient_code (patient_code),
      KEY idx_patient_journal_activity_at (activity_at),
      KEY idx_patient_journal_module (module_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  if (!journal_column_exists($pdo, "patient_journal", "performed_by")) {
    $pdo->exec("ALTER TABLE patient_journal ADD COLUMN performed_by VARCHAR(128) NOT NULL DEFAULT 'admin' AFTER details_json");
  }

  $checked = true;
}

function journal_activity(
  PDO $pdo,
  ?string $patientCode,
  string $moduleName,
  string $activityType,
  ?string $referenceTable = null,
  ?string $referenceId = null,
  ?array $details = null
): void {
  try {
    ensure_patient_journal_table($pdo);
    $stmt = $pdo->prepare(
      "INSERT INTO patient_journal
      (patient_code, module_name, activity_type, reference_table, reference_id, details_json, performed_by, created_by)
      VALUES
      (:patient_code, :module_name, :activity_type, :reference_table, :reference_id, :details_json, :performed_by, :created_by)"
    );

    $safePatientCode = $patientCode !== null && trim($patientCode) !== "" ? trim($patientCode) : null;
    $safeRefTable = $referenceTable !== null && trim($referenceTable) !== "" ? trim($referenceTable) : null;
    $safeRefId = $referenceId !== null && trim($referenceId) !== "" ? trim($referenceId) : null;
    $payload = $details !== null ? json_encode($details, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;
    $performedBy = resolve_performed_by();
    $createdBy = $_SERVER["REMOTE_ADDR"] ?? null;

    $stmt->execute([
      ":patient_code" => $safePatientCode,
      ":module_name" => trim($moduleName),
      ":activity_type" => trim($activityType),
      ":reference_table" => $safeRefTable,
      ":reference_id" => $safeRefId,
      ":details_json" => $payload,
      ":performed_by" => $performedBy,
      ":created_by" => $createdBy,
    ]);
  } catch (Throwable $e) {
    // Do not block core workflows if journaling fails.
  }
}
