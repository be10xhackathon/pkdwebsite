<?php
date_default_timezone_set('Asia/Kolkata');

function ensure_app_sequences_table(PDO $pdo): void {
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS app_sequences (
      sequence_name VARCHAR(64) NOT NULL,
      next_num BIGINT UNSIGNED NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (sequence_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );
}

function max_patient_code_suffix(PDO $pdo): int {
  $max = 5000;

  $sources = [
    "SELECT MAX(CAST(SUBSTRING_INDEX(patient_code, '-', -1) AS UNSIGNED)) AS n FROM patients WHERE patient_code REGEXP '^(PT|PKD)-[0-9]+$'",
    "SELECT MAX(CAST(SUBSTRING_INDEX(patient_code, '-', -1) AS UNSIGNED)) AS n FROM appointments WHERE patient_code REGEXP '^(PT|PKD)-[0-9]+$'",
  ];

  foreach ($sources as $sql) {
    try {
      $stmt = $pdo->query($sql);
      $row = $stmt->fetch(PDO::FETCH_ASSOC);
      $n = (int)($row["n"] ?? 0);
      if ($n > $max) {
        $max = $n;
      }
    } catch (Throwable $e) {
      // Ignore missing table/column in mixed schema states.
    }
  }

  try {
    $stmt = $pdo->query("SELECT MAX(CAST(SUBSTRING_INDEX(patient_code, '-', -1) AS UNSIGNED)) AS n FROM patient_journal WHERE patient_code REGEXP '^(PT|PKD)-[0-9]+$'");
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    $n = (int)($row["n"] ?? 0);
    if ($n > $max) {
      $max = $n;
    }
  } catch (Throwable $e) {
    // patient_journal may not exist yet in some environments.
  }

  return $max;
}

function seed_patient_code_sequence_if_needed(PDO $pdo): void {
  ensure_app_sequences_table($pdo);
  $stmt = $pdo->prepare("SELECT next_num FROM app_sequences WHERE sequence_name = :name LIMIT 1");
  $stmt->execute([":name" => "patient_code"]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  if ($row) {
    return;
  }

  $seed = max_patient_code_suffix($pdo) + 1;
  if ($seed < 5001) {
    $seed = 5001;
  }

  $insert = $pdo->prepare(
    "INSERT INTO app_sequences (sequence_name, next_num)
     VALUES (:name, :next_num)
     ON DUPLICATE KEY UPDATE next_num = GREATEST(next_num, VALUES(next_num))"
  );
  $insert->execute([
    ":name" => "patient_code",
    ":next_num" => $seed,
  ]);
}

function next_patient_code(PDO $pdo): string {
  seed_patient_code_sequence_if_needed($pdo);

  $startedTx = false;
  if (!$pdo->inTransaction()) {
    $pdo->beginTransaction();
    $startedTx = true;
  }

  try {
    $lock = $pdo->prepare("SELECT next_num FROM app_sequences WHERE sequence_name = :name FOR UPDATE");
    $lock->execute([":name" => "patient_code"]);
    $row = $lock->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
      throw new RuntimeException("patient_code sequence row missing");
    }

    $current = (int)$row["next_num"];
    if ($current < 5001) {
      $current = 5001;
    }

    $update = $pdo->prepare("UPDATE app_sequences SET next_num = :next_num WHERE sequence_name = :name");
    $update->execute([
      ":name" => "patient_code",
      ":next_num" => $current + 1,
    ]);

    if ($startedTx) {
      $pdo->commit();
    }

    return "PKD-" . str_pad((string)$current, 4, "0", STR_PAD_LEFT);
  } catch (Throwable $e) {
    if ($startedTx && $pdo->inTransaction()) {
      $pdo->rollBack();
    }
    throw $e;
  }
}

