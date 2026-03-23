<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";

function read_json_body(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

function text_or_null($value): ?string {
  if (!isset($value)) return null;
  $v = trim((string)$value);
  return $v === "" ? null : $v;
}

function number_or_null($value): ?float {
  if (!isset($value) || $value === "") return null;
  if (!is_numeric($value)) return null;
  return (float)$value;
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function ensure_ehr_schema(PDO $pdo): void {
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_encounters (
      encounter_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      encounter_no VARCHAR(40) NOT NULL,
      patient_code VARCHAR(64) NOT NULL,
      encounter_type VARCHAR(20) NOT NULL DEFAULT 'OPD',
      encounter_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      doctor_name VARCHAR(191) NULL,
      chief_complaint TEXT NULL,
      diagnosis TEXT NULL,
      treatment_plan TEXT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Open',
      created_by VARCHAR(120) NULL,
      updated_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (encounter_id),
      UNIQUE KEY uq_ehr_encounter_no (encounter_no),
      KEY idx_ehr_encounters_patient_code (patient_code),
      KEY idx_ehr_encounters_date (encounter_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_vitals (
      vital_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      temperature DECIMAL(5,2) NULL,
      pulse INT NULL,
      respiratory_rate INT NULL,
      systolic_bp INT NULL,
      diastolic_bp INT NULL,
      spo2 INT NULL,
      weight_kg DECIMAL(6,2) NULL,
      height_cm DECIMAL(6,2) NULL,
      bmi DECIMAL(6,2) NULL,
      notes TEXT NULL,
      recorded_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (vital_id),
      KEY idx_ehr_vitals_patient_code (patient_code),
      KEY idx_ehr_vitals_encounter_id (encounter_id),
      KEY idx_ehr_vitals_recorded_at (recorded_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_diagnoses (
      diagnosis_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      icd_code VARCHAR(40) NULL,
      diagnosis_text TEXT NOT NULL,
      diagnosis_type VARCHAR(20) NOT NULL DEFAULT 'Provisional',
      is_primary TINYINT(1) NOT NULL DEFAULT 0,
      noted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      noted_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (diagnosis_id),
      KEY idx_ehr_diagnoses_patient_code (patient_code),
      KEY idx_ehr_diagnoses_encounter_id (encounter_id),
      KEY idx_ehr_diagnoses_noted_at (noted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  // Compatibility table name requested by UI/users: ehr_diagnosis
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_diagnosis (
      diagnosis_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      icd_code VARCHAR(40) NULL,
      diagnosis_text TEXT NOT NULL,
      diagnosis_type VARCHAR(20) NOT NULL DEFAULT 'Provisional',
      is_primary TINYINT(1) NOT NULL DEFAULT 0,
      noted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      noted_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (diagnosis_id),
      KEY idx_ehr_diagnosis_patient_code (patient_code),
      KEY idx_ehr_diagnosis_encounter_id (encounter_id),
      KEY idx_ehr_diagnosis_noted_at (noted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_medications (
      medication_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      medication_name VARCHAR(191) NOT NULL,
      dosage VARCHAR(100) NULL,
      frequency VARCHAR(100) NULL,
      duration VARCHAR(100) NULL,
      route VARCHAR(60) NULL,
      start_date DATE NULL,
      end_date DATE NULL,
      instructions TEXT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Active',
      prescribed_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (medication_id),
      KEY idx_ehr_medications_patient_code (patient_code),
      KEY idx_ehr_medications_encounter_id (encounter_id),
      KEY idx_ehr_medications_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  // Compatibility table name requested by UI/users: ehr_medication
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_medication (
      medication_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      medication_name VARCHAR(191) NOT NULL,
      dosage VARCHAR(100) NULL,
      frequency VARCHAR(100) NULL,
      duration VARCHAR(100) NULL,
      route VARCHAR(60) NULL,
      start_date DATE NULL,
      end_date DATE NULL,
      instructions TEXT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Active',
      prescribed_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (medication_id),
      KEY idx_ehr_medication_patient_code (patient_code),
      KEY idx_ehr_medication_encounter_id (encounter_id),
      KEY idx_ehr_medication_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_allergies (
      allergy_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      allergen VARCHAR(191) NOT NULL,
      reaction_text VARCHAR(191) NULL,
      severity VARCHAR(20) NOT NULL DEFAULT 'Mild',
      status VARCHAR(20) NOT NULL DEFAULT 'Active',
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      recorded_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (allergy_id),
      KEY idx_ehr_allergies_patient_code (patient_code),
      KEY idx_ehr_allergies_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS ehr_clinical_notes (
      note_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      patient_code VARCHAR(64) NOT NULL,
      encounter_id BIGINT UNSIGNED NULL,
      note_type VARCHAR(40) NOT NULL DEFAULT 'Progress',
      note_text TEXT NOT NULL,
      noted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      noted_by VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (note_id),
      KEY idx_ehr_notes_patient_code (patient_code),
      KEY idx_ehr_notes_encounter_id (encounter_id),
      KEY idx_ehr_notes_noted_at (noted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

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

function diagnosis_table_name(PDO $pdo): string {
  if (table_exists($pdo, "ehr_diagnosis")) return "ehr_diagnosis";
  if (table_exists($pdo, "ehr_diagnoses")) return "ehr_diagnoses";
  return "ehr_diagnosis";
}

function medication_table_name(PDO $pdo): string {
  if (table_exists($pdo, "ehr_medication")) return "ehr_medication";
  if (table_exists($pdo, "ehr_medications")) return "ehr_medications";
  return "ehr_medication";
}

function next_encounter_no(PDO $pdo): string {
  $prefix = "EHR/" . date("Ymd") . "/";
  $stmt = $pdo->prepare(
    "SELECT COALESCE(MAX(CAST(SUBSTRING(encounter_no, :offset) AS UNSIGNED)), 0) + 1 AS next_no
     FROM ehr_encounters
     WHERE encounter_no LIKE :prefix_like"
  );
  $offset = strlen($prefix) + 1;
  $stmt->execute([
    ":offset" => $offset,
    ":prefix_like" => $prefix . "%",
  ]);
  $nextNo = (int)($stmt->fetch(PDO::FETCH_ASSOC)["next_no"] ?? 1);
  return $prefix . str_pad((string)$nextNo, 4, "0", STR_PAD_LEFT);
}

function patient_exists(PDO $pdo, string $patientCode): bool {
  if (!table_exists($pdo, "patients")) return false;
  $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM patients WHERE patient_code = :patient_code");
  $stmt->execute([":patient_code" => $patientCode]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  return ((int)($row["c"] ?? 0)) > 0;
}

function try_delete_local_document_file(string $fileUrl): void {
  $url = trim($fileUrl);
  if ($url === "") return;
  if (preg_match('/^https?:\/\//i', $url) !== 1) return;

  $parsed = parse_url($url);
  $path = isset($parsed["path"]) ? (string)$parsed["path"] : "";
  if ($path === "") return;
  // Only delete files under /pkdnursing/uploads/ehr/
  if (strpos($path, "/pkdnursing/uploads/ehr/") !== 0) return;

  $root = dirname(__DIR__);
  $relative = substr($path, strlen("/pkdnursing/"));
  $fullPath = $root . DIRECTORY_SEPARATOR . str_replace("/", DIRECTORY_SEPARATOR, $relative);
  if (is_file($fullPath)) {
    @unlink($fullPath);
  }
}

$method = $_SERVER["REQUEST_METHOD"] ?? "GET";

try {
  ensure_ehr_schema($pdo);
} catch (Throwable $e) {
  http_response_code(500);
  echo json_encode(["message" => "Failed to initialize EHR schema", "error" => $e->getMessage()]);
  exit;
}

if ($method === "GET") {
  try {
    $patientCode = isset($_GET["patient_code"]) ? trim((string)$_GET["patient_code"]) : "";
    if ($patientCode === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing patient_code"]);
      exit;
    }

    $patientStmt = $pdo->prepare(
      "SELECT patient_code, name, age, gender, mobile, address, location
       FROM patients
       WHERE patient_code = :patient_code
       LIMIT 1"
    );
    $patientStmt->execute([":patient_code" => $patientCode]);
    $patient = $patientStmt->fetch(PDO::FETCH_ASSOC);
    if (!$patient) {
      http_response_code(404);
      echo json_encode(["message" => "Patient not found"]);
      exit;
    }

    $encounters = $pdo->prepare(
      "SELECT * FROM ehr_encounters
       WHERE patient_code = :patient_code
       ORDER BY encounter_date DESC, encounter_id DESC
       LIMIT 200"
    );
    $encounters->execute([":patient_code" => $patientCode]);

    $vitals = $pdo->prepare(
      "SELECT * FROM ehr_vitals
       WHERE patient_code = :patient_code
       ORDER BY recorded_at DESC, vital_id DESC
       LIMIT 200"
    );
    $vitals->execute([":patient_code" => $patientCode]);

    $diagnosisTable = diagnosis_table_name($pdo);
    $diagnoses = $pdo->prepare(
      "SELECT * FROM {$diagnosisTable}
       WHERE patient_code = :patient_code
       ORDER BY noted_at DESC, diagnosis_id DESC
       LIMIT 200"
    );
    $diagnoses->execute([":patient_code" => $patientCode]);

    $medicationTable = medication_table_name($pdo);
    $medications = $pdo->prepare(
      "SELECT * FROM {$medicationTable}
       WHERE patient_code = :patient_code
       ORDER BY medication_id DESC
       LIMIT 200"
    );
    $medications->execute([":patient_code" => $patientCode]);

    $allergies = $pdo->prepare(
      "SELECT * FROM ehr_allergies
       WHERE patient_code = :patient_code
       ORDER BY allergy_id DESC
       LIMIT 200"
    );
    $allergies->execute([":patient_code" => $patientCode]);

    $notes = $pdo->prepare(
      "SELECT * FROM ehr_clinical_notes
       WHERE patient_code = :patient_code
       ORDER BY noted_at DESC, note_id DESC
       LIMIT 200"
    );
    $notes->execute([":patient_code" => $patientCode]);

    $documents = $pdo->prepare(
      "SELECT * FROM ehr_documents
       WHERE patient_code = :patient_code
       ORDER BY uploaded_at DESC, document_id DESC
       LIMIT 200"
    );
    $documents->execute([":patient_code" => $patientCode]);

    echo json_encode([
      "patient" => $patient,
      "encounters" => $encounters->fetchAll(PDO::FETCH_ASSOC),
      "vitals" => $vitals->fetchAll(PDO::FETCH_ASSOC),
      "diagnoses" => $diagnoses->fetchAll(PDO::FETCH_ASSOC),
      "medications" => $medications->fetchAll(PDO::FETCH_ASSOC),
      "allergies" => $allergies->fetchAll(PDO::FETCH_ASSOC),
      "notes" => $notes->fetchAll(PDO::FETCH_ASSOC),
      "documents" => $documents->fetchAll(PDO::FETCH_ASSOC),
    ]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to load EHR chart", "error" => $e->getMessage()]);
    exit;
  }
}

if ($method === "POST") {
  $body = read_json_body();
  $action = isset($body["action"]) ? trim((string)$body["action"]) : "";
  $patientCode = isset($body["patient_code"]) ? trim((string)$body["patient_code"]) : "";
  $performedBy = text_or_null($body["performed_by"] ?? null) ?? "admin";

  if ($action === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing action"]);
    exit;
  }
  if ($patientCode === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing patient_code"]);
    exit;
  }
  if (!patient_exists($pdo, $patientCode)) {
    http_response_code(400);
    echo json_encode(["message" => "Patient code not found in Patients table."]);
    exit;
  }

  try {
    if ($action === "create_encounter") {
      $encounterNo = next_encounter_no($pdo);
      $stmt = $pdo->prepare(
        "INSERT INTO ehr_encounters
          (encounter_no, patient_code, encounter_type, encounter_date, doctor_name, chief_complaint, diagnosis, treatment_plan, status, created_by, updated_by)
         VALUES
          (:encounter_no, :patient_code, :encounter_type, :encounter_date, :doctor_name, :chief_complaint, :diagnosis, :treatment_plan, :status, :created_by, :updated_by)"
      );
      $stmt->execute([
        ":encounter_no" => $encounterNo,
        ":patient_code" => $patientCode,
        ":encounter_type" => text_or_null($body["encounter_type"] ?? null) ?? "OPD",
        ":encounter_date" => text_or_null($body["encounter_date"] ?? null) ?? date("Y-m-d H:i:s"),
        ":doctor_name" => text_or_null($body["doctor_name"] ?? null),
        ":chief_complaint" => text_or_null($body["chief_complaint"] ?? null),
        ":diagnosis" => text_or_null($body["diagnosis"] ?? null),
        ":treatment_plan" => text_or_null($body["treatment_plan"] ?? null),
        ":status" => text_or_null($body["status"] ?? null) ?? "Open",
        ":created_by" => $performedBy,
        ":updated_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId(), "encounter_no" => $encounterNo]);
      exit;
    }

    if ($action === "create_vital") {
      $encounterId = isset($body["encounter_id"]) && $body["encounter_id"] !== "" ? (int)$body["encounter_id"] : null;
      $height = number_or_null($body["height_cm"] ?? null);
      $weight = number_or_null($body["weight_kg"] ?? null);
      $bmi = ($height !== null && $height > 0 && $weight !== null) ? round($weight / (($height / 100.0) * ($height / 100.0)), 2) : null;

      $stmt = $pdo->prepare(
        "INSERT INTO ehr_vitals
          (patient_code, encounter_id, recorded_at, temperature, pulse, respiratory_rate, systolic_bp, diastolic_bp, spo2, weight_kg, height_cm, bmi, notes, recorded_by)
         VALUES
          (:patient_code, :encounter_id, :recorded_at, :temperature, :pulse, :respiratory_rate, :systolic_bp, :diastolic_bp, :spo2, :weight_kg, :height_cm, :bmi, :notes, :recorded_by)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":encounter_id" => $encounterId,
        ":recorded_at" => text_or_null($body["recorded_at"] ?? null) ?? date("Y-m-d H:i:s"),
        ":temperature" => number_or_null($body["temperature"] ?? null),
        ":pulse" => isset($body["pulse"]) && $body["pulse"] !== "" ? (int)$body["pulse"] : null,
        ":respiratory_rate" => isset($body["respiratory_rate"]) && $body["respiratory_rate"] !== "" ? (int)$body["respiratory_rate"] : null,
        ":systolic_bp" => isset($body["systolic_bp"]) && $body["systolic_bp"] !== "" ? (int)$body["systolic_bp"] : null,
        ":diastolic_bp" => isset($body["diastolic_bp"]) && $body["diastolic_bp"] !== "" ? (int)$body["diastolic_bp"] : null,
        ":spo2" => isset($body["spo2"]) && $body["spo2"] !== "" ? (int)$body["spo2"] : null,
        ":weight_kg" => $weight,
        ":height_cm" => $height,
        ":bmi" => $bmi,
        ":notes" => text_or_null($body["notes"] ?? null),
        ":recorded_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
      exit;
    }

    if ($action === "create_diagnosis") {
      $diagnosisTable = diagnosis_table_name($pdo);
      $stmt = $pdo->prepare(
        "INSERT INTO {$diagnosisTable}
          (patient_code, encounter_id, icd_code, diagnosis_text, diagnosis_type, is_primary, noted_at, noted_by)
         VALUES
          (:patient_code, :encounter_id, :icd_code, :diagnosis_text, :diagnosis_type, :is_primary, :noted_at, :noted_by)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":encounter_id" => isset($body["encounter_id"]) && $body["encounter_id"] !== "" ? (int)$body["encounter_id"] : null,
        ":icd_code" => text_or_null($body["icd_code"] ?? null),
        ":diagnosis_text" => text_or_null($body["diagnosis_text"] ?? null) ?? "",
        ":diagnosis_type" => text_or_null($body["diagnosis_type"] ?? null) ?? "Provisional",
        ":is_primary" => !empty($body["is_primary"]) ? 1 : 0,
        ":noted_at" => text_or_null($body["noted_at"] ?? null) ?? date("Y-m-d H:i:s"),
        ":noted_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
      exit;
    }

    if ($action === "create_medication") {
      $medicationTable = medication_table_name($pdo);
      $stmt = $pdo->prepare(
        "INSERT INTO {$medicationTable}
          (patient_code, encounter_id, medication_name, dosage, frequency, duration, route, start_date, end_date, instructions, status, prescribed_by)
         VALUES
          (:patient_code, :encounter_id, :medication_name, :dosage, :frequency, :duration, :route, :start_date, :end_date, :instructions, :status, :prescribed_by)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":encounter_id" => isset($body["encounter_id"]) && $body["encounter_id"] !== "" ? (int)$body["encounter_id"] : null,
        ":medication_name" => text_or_null($body["medication_name"] ?? null) ?? "",
        ":dosage" => text_or_null($body["dosage"] ?? null),
        ":frequency" => text_or_null($body["frequency"] ?? null),
        ":duration" => text_or_null($body["duration"] ?? null),
        ":route" => text_or_null($body["route"] ?? null),
        ":start_date" => text_or_null($body["start_date"] ?? null),
        ":end_date" => text_or_null($body["end_date"] ?? null),
        ":instructions" => text_or_null($body["instructions"] ?? null),
        ":status" => text_or_null($body["status"] ?? null) ?? "Active",
        ":prescribed_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
      exit;
    }

    if ($action === "create_allergy") {
      $stmt = $pdo->prepare(
        "INSERT INTO ehr_allergies
          (patient_code, allergen, reaction_text, severity, status, recorded_at, recorded_by)
         VALUES
          (:patient_code, :allergen, :reaction_text, :severity, :status, :recorded_at, :recorded_by)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":allergen" => text_or_null($body["allergen"] ?? null) ?? "",
        ":reaction_text" => text_or_null($body["reaction_text"] ?? null),
        ":severity" => text_or_null($body["severity"] ?? null) ?? "Mild",
        ":status" => text_or_null($body["status"] ?? null) ?? "Active",
        ":recorded_at" => text_or_null($body["recorded_at"] ?? null) ?? date("Y-m-d H:i:s"),
        ":recorded_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
      exit;
    }

    if ($action === "create_note") {
      $stmt = $pdo->prepare(
        "INSERT INTO ehr_clinical_notes
          (patient_code, encounter_id, note_type, note_text, noted_at, noted_by)
         VALUES
          (:patient_code, :encounter_id, :note_type, :note_text, :noted_at, :noted_by)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":encounter_id" => isset($body["encounter_id"]) && $body["encounter_id"] !== "" ? (int)$body["encounter_id"] : null,
        ":note_type" => text_or_null($body["note_type"] ?? null) ?? "Progress",
        ":note_text" => text_or_null($body["note_text"] ?? null) ?? "",
        ":noted_at" => text_or_null($body["noted_at"] ?? null) ?? date("Y-m-d H:i:s"),
        ":noted_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
      exit;
    }

    if ($action === "create_document") {
      $stmt = $pdo->prepare(
        "INSERT INTO ehr_documents
          (patient_code, encounter_id, title, doc_type, file_name, file_url, uploaded_at, uploaded_by)
         VALUES
          (:patient_code, :encounter_id, :title, :doc_type, :file_name, :file_url, :uploaded_at, :uploaded_by)"
      );
      $stmt->execute([
        ":patient_code" => $patientCode,
        ":encounter_id" => isset($body["encounter_id"]) && $body["encounter_id"] !== "" ? (int)$body["encounter_id"] : null,
        ":title" => text_or_null($body["title"] ?? null) ?? "",
        ":doc_type" => text_or_null($body["doc_type"] ?? null) ?? "General",
        ":file_name" => text_or_null($body["file_name"] ?? null),
        ":file_url" => text_or_null($body["file_url"] ?? null),
        ":uploaded_at" => text_or_null($body["uploaded_at"] ?? null) ?? date("Y-m-d H:i:s"),
        ":uploaded_by" => $performedBy,
      ]);
      echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
      exit;
    }

    if ($action === "delete_document") {
      $documentId = isset($body["document_id"]) ? (int)$body["document_id"] : 0;
      if ($documentId <= 0) {
        http_response_code(400);
        echo json_encode(["message" => "Missing or invalid document_id"]);
        exit;
      }

      $find = $pdo->prepare(
        "SELECT document_id, patient_code, file_url
         FROM ehr_documents
         WHERE document_id = :document_id
         LIMIT 1"
      );
      $find->execute([":document_id" => $documentId]);
      $row = $find->fetch(PDO::FETCH_ASSOC);
      if (!$row) {
        http_response_code(404);
        echo json_encode(["message" => "Document not found"]);
        exit;
      }
      $rowPatientCode = trim((string)($row["patient_code"] ?? ""));
      if ($rowPatientCode !== $patientCode) {
        http_response_code(400);
        echo json_encode(["message" => "Document does not belong to selected patient"]);
        exit;
      }

      $del = $pdo->prepare("DELETE FROM ehr_documents WHERE document_id = :document_id");
      $del->execute([":document_id" => $documentId]);
      try_delete_local_document_file((string)($row["file_url"] ?? ""));

      echo json_encode(["ok" => true, "document_id" => $documentId]);
      exit;
    }

    http_response_code(400);
    echo json_encode(["message" => "Unsupported action"]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to save EHR record", "error" => $e->getMessage()]);
    exit;
  }
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
