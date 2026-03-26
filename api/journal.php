<?php
date_default_timezone_set('Asia/Kolkata');

// Journaling removed: keep no-op shims so existing API handlers remain stable.
function ensure_patient_journal_table(PDO $pdo): void {
  // no-op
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
  // no-op
}

