<?php
header("Content-Type: application/json");
require __DIR__ . "/db.php";

function build_initials(string $name): string {
  $trimmed = trim($name);
  if ($trimmed === "") return "PT";
  $parts = preg_split('/\s+/', $trimmed) ?: [];
  $initials = "";
  foreach ($parts as $part) {
    if ($part !== "") {
      $initials .= strtoupper(substr($part, 0, 1));
    }
  }
  return substr($initials ?: "PT", 0, 8);
}

function next_patient_code(PDO $pdo): string {
  $stmt = $pdo->query("SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(patient_code, '-', -1) AS UNSIGNED)), 0) + 1 AS next_num FROM patients");
  $row = $stmt->fetch();
  $nextNum = isset($row["next_num"]) ? (int)$row["next_num"] : 1;
  return "PT-" . str_pad((string)$nextNum, 4, "0", STR_PAD_LEFT);
}

function uuid_v4(): string {
  $data = random_bytes(16);
  $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
  $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
  $hex = bin2hex($data);
  return sprintf(
    "%s-%s-%s-%s-%s",
    substr($hex, 0, 8),
    substr($hex, 8, 4),
    substr($hex, 12, 4),
    substr($hex, 16, 4),
    substr($hex, 20, 12)
  );
}

function has_unique_index_on_column(PDO $pdo, string $table, string $column): bool {
  $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME = :table_name AND COLUMN_NAME = :column_name AND NON_UNIQUE = 0");
  $stmt->execute([
    ":table_name" => $table,
    ":column_name" => $column,
  ]);
  $row = $stmt->fetch();
  return ((int)($row["c"] ?? 0)) > 0;
}

function get_primary_key_columns(PDO $pdo, string $table): array {
  $stmt = $pdo->prepare("SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=:table_name AND CONSTRAINT_NAME='PRIMARY' ORDER BY ORDINAL_POSITION");
  $stmt->execute([":table_name" => $table]);
  $rows = $stmt->fetchAll();
  return array_map(static fn ($r) => (string)$r["COLUMN_NAME"], $rows);
}

function column_exists(PDO $pdo, string $table, string $column): bool {
  $stmt = $pdo->prepare("SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=:table_name AND COLUMN_NAME=:column_name");
  $stmt->execute([
    ":table_name" => $table,
    ":column_name" => $column,
  ]);
  $row = $stmt->fetch();
  return ((int)($row["c"] ?? 0)) > 0;
}

function ensure_patients_master_and_appointments_schema(PDO $pdo): void {
  // Ensure appointments.patient_code FK points to patients.patient_code.
  $fkStmt = $pdo->query("SELECT CONSTRAINT_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='appointments' AND COLUMN_NAME='patient_code' AND REFERENCED_TABLE_NAME='patients' LIMIT 1");
  $fkRow = $fkStmt->fetch();

  if ($fkRow && !empty($fkRow["CONSTRAINT_NAME"]) && ($fkRow["REFERENCED_COLUMN_NAME"] ?? "") !== "patient_code") {
    $fkName = str_replace("`", "``", (string)$fkRow["CONSTRAINT_NAME"]);
    $pdo->exec("ALTER TABLE appointments DROP FOREIGN KEY `{$fkName}`");
  }

  // Convert any appointment links still using patients.id to patients.patient_code.
  $pdo->exec("UPDATE appointments a INNER JOIN patients p ON a.patient_code = p.id SET a.patient_code = p.patient_code");
  $pdo->exec("ALTER TABLE appointments MODIFY patient_code VARCHAR(32) NULL");

  $fkStmtAfter = $pdo->query("SELECT CONSTRAINT_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='appointments' AND COLUMN_NAME='patient_code' AND REFERENCED_TABLE_NAME='patients' LIMIT 1");
  $fkAfter = $fkStmtAfter->fetch();
  if (!$fkAfter || ($fkAfter["REFERENCED_COLUMN_NAME"] ?? "") !== "patient_code") {
    $pdo->exec("ALTER TABLE appointments ADD CONSTRAINT fk_appointments_patient_code FOREIGN KEY (patient_code) REFERENCES patients(patient_code) ON DELETE SET NULL ON UPDATE CASCADE");
  }

  // Make patients.patient_code the primary key (master key), keep id as unique for compatibility.
  $pkColumns = get_primary_key_columns($pdo, "patients");
  if (!(count($pkColumns) === 1 && $pkColumns[0] === "patient_code")) {
    if (!has_unique_index_on_column($pdo, "patients", "id")) {
      $pdo->exec("ALTER TABLE patients ADD UNIQUE KEY uk_patients_id (id)");
    }
    $pdo->exec("ALTER TABLE patients DROP PRIMARY KEY, ADD PRIMARY KEY (patient_code)");
  }

  // Remove duplicated patient fields from appointments table.
  if (column_exists($pdo, "appointments", "patient_name")) {
    $pdo->exec("ALTER TABLE appointments DROP COLUMN patient_name");
  }
  if (column_exists($pdo, "appointments", "location")) {
    $pdo->exec("ALTER TABLE appointments DROP COLUMN location");
  }
}

if ($_SERVER["REQUEST_METHOD"] === "GET") {
  $limit = isset($_GET["limit"]) ? max(1, min(200, (int)$_GET["limit"])) : 50;
  $stmt = $pdo->query("SELECT
      a.id,
      a.patient_code,
      p.name AS patient_name,
      p.age AS patient_age,
      p.gender AS patient_gender,
      p.location AS location,
      a.doctor_name,
      a.appointment_date,
      a.appointment_time,
      a.appointment_type,
      a.status,
      a.created_at,
      a.updated_at
    FROM appointments a
    LEFT JOIN patients p ON p.patient_code = a.patient_code
    ORDER BY a.created_at DESC
    LIMIT " . $limit);
  $rows = $stmt->fetchAll();
  echo json_encode($rows);
  exit;
}

if ($_SERVER["REQUEST_METHOD"] === "PUT") {
  $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
  if ($id === "") {
    http_response_code(400);
    echo json_encode(["message" => "Missing id"]);
    exit;
  }

  $body = json_decode(file_get_contents("php://input"), true);
  if (!is_array($body)) {
    http_response_code(400);
    echo json_encode(["message" => "Invalid JSON payload"]);
    exit;
  }

  $required = ["doctor_name", "appointment_date", "appointment_time", "appointment_type", "status"];
  foreach ($required as $k) {
    if (!isset($body[$k]) || trim((string)$body[$k]) === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing field: $k"]);
      exit;
    }
  }

  try {
    $findAppointment = $pdo->prepare("SELECT id, patient_code FROM appointments WHERE id = :id LIMIT 1");
    $findAppointment->execute([":id" => $id]);
    $appointment = $findAppointment->fetch();
    if (!$appointment) {
      http_response_code(404);
      echo json_encode(["message" => "Appointment not found"]);
      exit;
    }

    $patientCode = isset($appointment["patient_code"]) ? (string)$appointment["patient_code"] : "";
    if ($patientCode === "") {
      http_response_code(400);
      echo json_encode(["message" => "Appointment patient_code is missing"]);
      exit;
    }

    $updateAppointment = $pdo->prepare("UPDATE appointments
      SET doctor_name = :doctor_name,
          appointment_date = :appointment_date,
          appointment_time = :appointment_time,
          appointment_type = :appointment_type,
          status = :status,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = :id");
    $updateAppointment->execute([
      ":id" => $id,
      ":doctor_name" => trim((string)$body["doctor_name"]),
      ":appointment_date" => (string)$body["appointment_date"],
      ":appointment_time" => trim((string)$body["appointment_time"]),
      ":appointment_type" => trim((string)$body["appointment_type"]),
      ":status" => trim((string)$body["status"]),
    ]);

    if (isset($body["patient_name"]) || isset($body["location"])) {
      $updatePatient = $pdo->prepare("UPDATE patients
        SET name = COALESCE(:name, name),
            location = COALESCE(:location, location),
            updated_at = CURRENT_TIMESTAMP
        WHERE patient_code = :patient_code");
      $updatePatient->execute([
        ":name" => isset($body["patient_name"]) && trim((string)$body["patient_name"]) !== "" ? trim((string)$body["patient_name"]) : null,
        ":location" => isset($body["location"]) && trim((string)$body["location"]) !== "" ? trim((string)$body["location"]) : null,
        ":patient_code" => $patientCode,
      ]);
    }

    echo json_encode(["ok" => true, "id" => $id, "patient_code" => $patientCode]);
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to update appointment", "error" => $e->getMessage()]);
  }
  exit;
}

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
  http_response_code(405);
  echo json_encode(["message" => "Method not allowed. Use GET, POST, or PUT."]);
  exit;
}

$body = json_decode(file_get_contents("php://input"), true);
$required = ["patient_name","doctor_name","location","appointment_date","appointment_time","appointment_type","status"];
foreach ($required as $k) {
  if (empty($body[$k])) {
    http_response_code(400);
    echo json_encode(["message" => "Missing field: $k"]);
    exit;
  }
}

try {
  ensure_patients_master_and_appointments_schema($pdo);
  $pdo->exec("LOCK TABLES patients WRITE, appointments WRITE");

  $patientName = trim((string)$body["patient_name"]);
  $location = trim((string)$body["location"]);
  $appointmentDate = (string)$body["appointment_date"];
  $mobile = isset($body["mobile"]) ? trim((string)$body["mobile"]) : null;
  $patientAgeRaw = isset($body["patient_age"]) ? trim((string)$body["patient_age"]) : "";
  $patientAge = is_numeric($patientAgeRaw) ? max(0, (int)$patientAgeRaw) : 0;
  $patientGenderRaw = isset($body["patient_gender"]) ? trim((string)$body["patient_gender"]) : "";
  $allowedGenders = ["Male", "Female", "Other"];
  $patientGender = in_array($patientGenderRaw, $allowedGenders, true) ? $patientGenderRaw : "Male";

  $patient = false;
  if ($mobile !== null && $mobile !== "") {
    $findByMobile = $pdo->prepare("SELECT id, patient_code FROM patients WHERE mobile = :mobile ORDER BY created_at DESC LIMIT 1");
    $findByMobile->execute([":mobile" => $mobile]);
    $patient = $findByMobile->fetch();
  }
  if (!$patient) {
    $findByNameLocation = $pdo->prepare("SELECT id, patient_code FROM patients WHERE name = :name AND location = :location ORDER BY created_at DESC LIMIT 1");
    $findByNameLocation->execute([
      ":name" => $patientName,
      ":location" => $location,
    ]);
    $patient = $findByNameLocation->fetch();
  }

  if ($patient && !empty($patient["patient_code"])) {
    $appointmentPatientCode = (string)$patient["patient_code"];
  } else {
    $patientId = uuid_v4();
    $newPatientCode = next_patient_code($pdo);
    $insertPatient = $pdo->prepare("INSERT INTO patients
      (id, patient_code, name, age, gender, mobile, location, status, registered_date, initials)
      VALUES (:id, :patient_code, :name, :age, :gender, :mobile, :location, :status, :registered_date, :initials)");
    try {
      $insertPatient->execute([
        ":id" => $patientId,
        ":patient_code" => $newPatientCode,
        ":name" => $patientName,
        ":age" => $patientAge,
        ":gender" => $patientGender,
        ":mobile" => $mobile !== "" ? $mobile : null,
        ":location" => $location,
        ":status" => "Outpatient",
        ":registered_date" => $appointmentDate,
        ":initials" => build_initials($patientName),
      ]);
      $appointmentPatientCode = $newPatientCode;
    } catch (Throwable $insertPatientError) {
      // If mobile already exists, reuse that patient instead of failing appointment creation.
      if ($mobile !== null && $mobile !== "") {
        $retryByMobile = $pdo->prepare("SELECT patient_code FROM patients WHERE mobile = :mobile ORDER BY created_at DESC LIMIT 1");
        $retryByMobile->execute([":mobile" => $mobile]);
        $existingByMobile = $retryByMobile->fetch();
        if ($existingByMobile && !empty($existingByMobile["patient_code"])) {
          $appointmentPatientCode = (string)$existingByMobile["patient_code"];
        } else {
          throw $insertPatientError;
        }
      } else {
        throw $insertPatientError;
      }
    }
  }

  // Keep Patients as master: always sync patient demographics from appointment form.
  $updatePatient = $pdo->prepare("UPDATE patients
    SET name = :name,
        location = :location,
        age = :age,
        gender = :gender,
        updated_at = CURRENT_TIMESTAMP
    WHERE patient_code = :patient_code");
  $updatePatient->execute([
    ":name" => $patientName,
    ":location" => $location,
    ":age" => $patientAge,
    ":gender" => $patientGender,
    ":patient_code" => $appointmentPatientCode,
  ]);

  $id = uuid_v4();
  $sql = "INSERT INTO appointments
  (id, patient_code, doctor_name, appointment_date, appointment_time, appointment_type, status)
  VALUES (:id,:patient_code,:doctor_name,:appointment_date,:appointment_time,:appointment_type,:status)";
  $stmt = $pdo->prepare($sql);
  $stmt->execute([
    ":id" => $id,
    ":patient_code" => $appointmentPatientCode,
    ":doctor_name" => $body["doctor_name"],
    ":appointment_date" => $appointmentDate,
    ":appointment_time" => $body["appointment_time"],
    ":appointment_type" => $body["appointment_type"],
    ":status" => $body["status"],
  ]);

  $pdo->exec("UNLOCK TABLES");
  echo json_encode(["ok" => true, "id" => $id, "patient_code" => $appointmentPatientCode]);
} catch (Throwable $e) {
  try {
    $pdo->exec("UNLOCK TABLES");
  } catch (Throwable $unlockError) {
    // Ignore unlock failures in error path.
  }
  http_response_code(500);
  echo json_encode(["message" => "Failed to create appointment", "error" => $e->getMessage()]);
}
