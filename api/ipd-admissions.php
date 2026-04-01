<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";
require_once __DIR__ . "/journal.php";

function read_json_body(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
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

function next_ipd_id(PDO $pdo): string {
  $idColumn = has_column($pdo, "ipd_admissions", "ipd_id")
    ? "ipd_id"
    : (has_column($pdo, "ipd_admissions", "id") ? "id" : null);
  if ($idColumn === null) return "IPD-3501";
  $stmt = $pdo->query(
    "SELECT MAX(CAST(SUBSTRING_INDEX({$idColumn}, '-', -1) AS UNSIGNED)) AS max_no
     FROM ipd_admissions
     WHERE {$idColumn} REGEXP '^IPD-[0-9]+$'"
  );
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $maxNo = (int)($row["max_no"] ?? 0);
  $next = max(3500, $maxNo) + 1;
  return "IPD-" . $next;
}

function bill_master_ipd_link_column(PDO $pdo): ?string {
  if (!table_exists($pdo, "bills_master")) return null;
  if (has_column($pdo, "bills_master", "ipd_admission_id")) return "ipd_admission_id";
  if (has_column($pdo, "bills_master", "ipd_id")) return "ipd_id";
  return null;
}

function bill_master_consultant_column(PDO $pdo): ?string {
  if (!table_exists($pdo, "bills_master")) return null;
  if (has_column($pdo, "bills_master", "consultant")) return "consultant";
  if (has_column($pdo, "bills_master", "doctor_name")) return "doctor_name";
  return null;
}

function latest_bill_status_map(PDO $pdo, string $column, array $values): array {
  if (!table_exists($pdo, "bills_master")) return [];
  if (!has_column($pdo, "bills_master", $column) || !has_column($pdo, "bills_master", "payment_status")) return [];
  $clean = [];
  foreach ($values as $v) {
    $s = trim((string)$v);
    if ($s !== "") $clean[$s] = true;
  }
  $keys = array_keys($clean);
  if (!count($keys)) return [];
  $quoted = array_map(fn($v) => $pdo->quote($v), $keys);
  $sql = "SELECT {$column} AS key_value, payment_status, bill_date, bill_id
          FROM bills_master
          WHERE {$column} IN (" . implode(",", $quoted) . ")
          ORDER BY bill_date DESC, bill_id DESC";
  $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
  $map = [];
  foreach ($rows as $r) {
    $k = trim((string)($r["key_value"] ?? ""));
    if ($k === "" || isset($map[$k])) continue;
    $map[$k] = trim((string)($r["payment_status"] ?? "")) ?: "Unpaid";
  }
  return $map;
}

function next_bill_no(PDO $pdo): string {
  $prefix = "PKD/" . date("Ym") . "/";
  $seqStmt = $pdo->query(
    "SELECT COALESCE(MAX(CAST(SUBSTRING(bill_no, " . (strlen("PKD/YYYYMM/") + 1) . ") AS UNSIGNED)), 1000) + 1 AS next_seq
     FROM bills_master
     WHERE bill_no LIKE CONCAT(" . $pdo->quote($prefix) . ", '%')"
  );
  $nextSeq = (int)($seqStmt->fetch(PDO::FETCH_ASSOC)["next_seq"] ?? 1001);
  return $prefix . str_pad((string)$nextSeq, 4, "0", STR_PAD_LEFT);
}

function fetch_service_s002(PDO $pdo): array {
  if (!table_exists($pdo, "services")) {
    throw new RuntimeException("services table not found.");
  }
  $stmt = $pdo->prepare(
    "SELECT
      service_id,
      service_code,
      service_name,
      " . (has_column($pdo, "services", "category") ? "category" : "NULL") . " AS category,
      " . (has_column($pdo, "services", "fee_amount") ? "fee_amount" : "0") . " AS fee_amount,
      " . (has_column($pdo, "services", "GST") ? "GST" : "0") . " AS gst
     FROM services
     WHERE service_code = 'SRV-002'
     LIMIT 1"
  );
  $stmt->execute();
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  if (!$row) {
    throw new RuntimeException("Service SRV-002 not found in services table.");
  }
  return [
    "service_id" => (int)($row["service_id"] ?? 0),
    "service_code" => (string)($row["service_code"] ?? "SRV-002"),
    "service_name" => (string)($row["service_name"] ?? "General Physician Consultation"),
    "category" => isset($row["category"]) ? (string)$row["category"] : "Consultation",
    "fee_amount" => (float)($row["fee_amount"] ?? 0),
    "gst" => (float)($row["gst"] ?? 0),
  ];
}

function fetch_doctor_speciality(PDO $pdo, string $doctorName): string {
  $doctor = trim($doctorName);
  if ($doctor === "") return "";
  if (!table_exists($pdo, "doctors")) return "";
  $doctorSpecialityCol = has_column($pdo, "doctors", "specialty")
    ? "specialty"
    : (has_column($pdo, "doctors", "speciality") ? "speciality" : null);
  if ($doctorSpecialityCol === null) return "";

  $nameColumn = has_column($pdo, "doctors", "name")
    ? "name"
    : (has_column($pdo, "doctors", "doctor_name") ? "doctor_name" : null);
  if ($nameColumn === null) return "";

  $stmt = $pdo->prepare(
    "SELECT {$doctorSpecialityCol} AS doctor_speciality
     FROM doctors
     WHERE LOWER(TRIM({$nameColumn})) = LOWER(TRIM(:doctor_name))
     ORDER BY " . (has_column($pdo, "doctors", "id") ? "id ASC" : "{$nameColumn} ASC") . "
     LIMIT 1"
  );
  $stmt->execute([":doctor_name" => $doctor]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  return trim((string)($row["doctor_speciality"] ?? ""));
}

function create_bill_for_new_ipd_admission(
  PDO $pdo,
  string $patientCode,
  string $ipdId,
  string $doctorName,
  ?string $admissionDate
): array {
  if (!table_exists($pdo, "bills_master") || !table_exists($pdo, "bills_detail")) {
    throw new RuntimeException("bills_master or bills_detail table not found.");
  }

  $service = fetch_service_s002($pdo);
  $qty = 1.0;
  $unitPrice = max(0.0, (float)$service["fee_amount"]);
  $taxPercent = max(0.0, (float)$service["gst"]);
  $subtotal = $qty * $unitPrice;
  $discountAmount = 0.0;
  $taxableAmount = $subtotal - $discountAmount;
  $taxAmount = ($taxableAmount * $taxPercent) / 100.0;
  $totalAmount = $taxableAmount + $taxAmount;
  $balanceAmount = $totalAmount;
  $billNo = next_bill_no($pdo);

  $billDate = date("Y-m-d H:i:s");
  $aDate = trim((string)($admissionDate ?? ""));
  if ($aDate !== "") {
    $normalizedAdmission = normalize_date($aDate);
    if ($normalizedAdmission !== null) {
      $billDate = $normalizedAdmission;
    } else {
      $ts = strtotime($aDate);
      if ($ts !== false) $billDate = date("Y-m-d H:i:s", $ts);
    }
  }

  $masterCols = [
    "bill_no", "uhid", "bill_date", "bill_type",
    "subtotal", "discount_amount", "taxable_amount", "tax_amount", "round_off",
    "total_amount", "paid_amount", "balance_amount", "payment_status", "payment_mode", "notes"
  ];
  $masterVals = [
    ":bill_no", ":uhid", ":bill_date", ":bill_type",
    ":subtotal", ":discount_amount", ":taxable_amount", ":tax_amount", ":round_off",
    ":total_amount", ":paid_amount", ":balance_amount", ":payment_status", ":payment_mode", ":notes"
  ];
  $masterParams = [
    ":bill_no" => $billNo,
    ":uhid" => $patientCode,
    ":bill_date" => $billDate,
    ":bill_type" => "IPD",
    ":subtotal" => $subtotal,
    ":discount_amount" => $discountAmount,
    ":taxable_amount" => $taxableAmount,
    ":tax_amount" => $taxAmount,
    ":round_off" => 0,
    ":total_amount" => $totalAmount,
    ":paid_amount" => 0,
    ":balance_amount" => $balanceAmount,
    ":payment_status" => "Unpaid",
    ":payment_mode" => "Cash",
    ":notes" => "Auto-created from IPD admission",
  ];

  $consultantCol = bill_master_consultant_column($pdo);
  if ($consultantCol !== null) {
    $masterCols[] = $consultantCol;
    $masterVals[] = ":consultant";
    $masterParams[":consultant"] = trim((string)$doctorName);
  }
  $billSpecialityCol = has_column($pdo, "bills_master", "specialty")
    ? "specialty"
    : (has_column($pdo, "bills_master", "speciality") ? "speciality" : null);
  if ($billSpecialityCol !== null) {
    $masterCols[] = $billSpecialityCol;
    $masterVals[] = ":speciality";
    $masterParams[":speciality"] = fetch_doctor_speciality($pdo, $doctorName);
  }
  $ipdLinkCol = bill_master_ipd_link_column($pdo);
  if ($ipdLinkCol !== null) {
    $masterCols[] = $ipdLinkCol;
    $masterVals[] = ":ipd_link";
    $masterParams[":ipd_link"] = $ipdId;
  }

  $insertMaster = $pdo->prepare(
    "INSERT INTO bills_master (" . implode(", ", $masterCols) . ")
     VALUES (" . implode(", ", $masterVals) . ")"
  );
  $insertMaster->execute($masterParams);
  $billId = (int)$pdo->lastInsertId();

  $detailCols = ["bill_id", "line_no", "service_id", "service_code", "service_name", "category", "qty", "unit_price", "discount_amount", "line_total", "remarks"];
  $detailVals = [":bill_id", ":line_no", ":service_id", ":service_code", ":service_name", ":category", ":qty", ":unit_price", ":discount_amount", ":line_total", ":remarks"];
  $detailParams = [
    ":bill_id" => $billId,
    ":line_no" => 1,
    ":service_id" => (int)$service["service_id"],
    ":service_code" => (string)$service["service_code"],
    ":service_name" => (string)$service["service_name"],
    ":category" => (string)$service["category"],
    ":qty" => $qty,
    ":unit_price" => $unitPrice,
    ":discount_amount" => $discountAmount,
    ":line_total" => $totalAmount,
    ":remarks" => "Auto-created from IPD admission {$ipdId}",
  ];

  if (has_column($pdo, "bills_detail", "discount_percent")) { $detailCols[] = "discount_percent"; $detailVals[] = ":discount_percent"; $detailParams[":discount_percent"] = 0; }
  if (has_column($pdo, "bills_detail", "tax_percent")) { $detailCols[] = "tax_percent"; $detailVals[] = ":tax_percent"; $detailParams[":tax_percent"] = $taxPercent; }
  if (has_column($pdo, "bills_detail", "tax_amount")) { $detailCols[] = "tax_amount"; $detailVals[] = ":tax_amount"; $detailParams[":tax_amount"] = $taxAmount; }
  if (has_column($pdo, "bills_detail", "GST")) { $detailCols[] = "GST"; $detailVals[] = ":gst"; $detailParams[":gst"] = $taxPercent; }
  if (has_column($pdo, "bills_detail", "dr_amount")) { $detailCols[] = "dr_amount"; $detailVals[] = ":dr_amount"; $detailParams[":dr_amount"] = 0; }
  if (has_column($pdo, "bills_detail", "nh_amount")) { $detailCols[] = "nh_amount"; $detailVals[] = ":nh_amount"; $detailParams[":nh_amount"] = $totalAmount; }
  if (has_column($pdo, "bills_detail", "item_status")) { $detailCols[] = "item_status"; $detailVals[] = ":item_status"; $detailParams[":item_status"] = "Active"; }
  if (has_column($pdo, "bills_detail", "performed_at")) { $detailCols[] = "performed_at"; $detailVals[] = ":performed_at"; $detailParams[":performed_at"] = $billDate; }

  $insertDetail = $pdo->prepare(
    "INSERT INTO bills_detail (" . implode(", ", $detailCols) . ")
     VALUES (" . implode(", ", $detailVals) . ")"
  );
  $insertDetail->execute($detailParams);

  return ["bill_id" => $billId, "bill_no" => $billNo];
}

function delete_bill_for_ipd_admission(PDO $pdo, string $ipdId): void {
  if (!table_exists($pdo, "bills_master") || !table_exists($pdo, "bills_detail")) return;
  $ipdLinkCol = bill_master_ipd_link_column($pdo);
  if ($ipdLinkCol === null) return;

  $billIdsStmt = $pdo->prepare("SELECT bill_id FROM bills_master WHERE {$ipdLinkCol} = :ipd_id");
  $billIdsStmt->execute([":ipd_id" => $ipdId]);
  $rows = $billIdsStmt->fetchAll(PDO::FETCH_ASSOC);
  if (!$rows || count($rows) === 0) return;

  $billIds = [];
  foreach ($rows as $r) {
    $id = (int)($r["bill_id"] ?? 0);
    if ($id > 0) $billIds[] = $id;
  }
  if (count($billIds) === 0) return;

  $placeholders = implode(", ", array_fill(0, count($billIds), "?"));
  $delDetails = $pdo->prepare("DELETE FROM bills_detail WHERE bill_id IN ({$placeholders})");
  $delDetails->execute($billIds);
  $delMaster = $pdo->prepare("DELETE FROM bills_master WHERE bill_id IN ({$placeholders})");
  $delMaster->execute($billIds);
}

function update_fk_references(PDO $pdo, string $parentTable, string $parentColumn, string $oldValue, string $newValue): void {
  $stmt = $pdo->prepare(
    "SELECT TABLE_NAME, COLUMN_NAME
     FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND REFERENCED_TABLE_NAME = :table_name
       AND REFERENCED_COLUMN_NAME = :column_name"
  );
  $stmt->execute([
    ":table_name" => $parentTable,
    ":column_name" => $parentColumn,
  ]);
  $refs = $stmt->fetchAll(PDO::FETCH_ASSOC);
  foreach ($refs as $ref) {
    $table = (string)($ref["TABLE_NAME"] ?? "");
    $column = (string)($ref["COLUMN_NAME"] ?? "");
    if ($table === "" || $column === "") continue;
    if (!table_exists($pdo, $table) || !has_column($pdo, $table, $column)) continue;
    $up = $pdo->prepare("UPDATE {$table} SET {$column} = :new_id WHERE {$column} = :old_id");
    $up->execute([":new_id" => $newValue, ":old_id" => $oldValue]);
  }
}

function normalize_ipd_ids(PDO $pdo): array {
  $idColumn = has_column($pdo, "ipd_admissions", "ipd_id")
    ? "ipd_id"
    : (has_column($pdo, "ipd_admissions", "id") ? "id" : null);
  if ($idColumn === null) {
    throw new RuntimeException("No IPD identifier column found.");
  }

  $orderBy = has_column($pdo, "ipd_admissions", "admission_date")
    ? "admission_date ASC, {$idColumn} ASC"
    : "{$idColumn} ASC";
  $rows = $pdo->query("SELECT {$idColumn} AS id_value FROM ipd_admissions ORDER BY {$orderBy}")->fetchAll(PDO::FETCH_ASSOC);
  $updates = [];
  $counter = 3501;
  foreach ($rows as $row) {
    $oldId = isset($row["id_value"]) ? (string)$row["id_value"] : "";
    $newId = "IPD-" . $counter;
    $counter += 1;
    if (trim($oldId) === $newId) continue;
    $updates[] = ["old" => $oldId, "new" => $newId];
  }

  $updated = 0;
  if (count($updates) > 0) {
    $pdo->beginTransaction();
    try {
      foreach ($updates as $map) {
        $old = $map["old"];
        $new = $map["new"];
        if ($old === "") {
          $stmt = $pdo->prepare("UPDATE ipd_admissions SET {$idColumn} = :new_id WHERE {$idColumn} = ''");
          $stmt->execute([":new_id" => $new]);
        } else {
          $stmt = $pdo->prepare("UPDATE ipd_admissions SET {$idColumn} = :new_id WHERE {$idColumn} = :old_id");
          $stmt->execute([
            ":new_id" => $new,
            ":old_id" => $old,
          ]);
        }
        $updated += (int)$stmt->rowCount();
        update_fk_references($pdo, "ipd_admissions", $idColumn, $old, $new);

        if (table_exists($pdo, "bills_master") && has_column($pdo, "bills_master", "ipd_admission_id")) {
          $billStmt = $pdo->prepare("UPDATE bills_master SET ipd_admission_id = :new_id WHERE ipd_admission_id = :old_id");
          $billStmt->execute([":new_id" => $new, ":old_id" => $old]);
        }
        if (table_exists($pdo, "patient_journal") && has_column($pdo, "patient_journal", "reference_id")) {
          $jrStmt = $pdo->prepare(
            "UPDATE patient_journal
             SET reference_id = :new_id
             WHERE module_name = 'ipd_admissions'
               AND reference_table = 'ipd_admissions'
               AND reference_id = :old_id"
          );
          $jrStmt->execute([":new_id" => $new, ":old_id" => $old]);
        }
      }
      $pdo->commit();
    } catch (Throwable $e) {
      if ($pdo->inTransaction()) {
        $pdo->rollBack();
      }
      throw $e;
    }
  }

  return [
    "id_column" => $idColumn,
    "rows_changed" => $updated,
    "mappings" => $updates,
  ];
}

function normalize_gender(?string $value): string {
  $allowed = ["Male", "Female", "Other"];
  $v = trim((string)$value);
  return in_array($v, $allowed, true) ? $v : "Male";
}

function normalize_status(?string $value): string {
  $allowed = ["Admitted", "Critical", "Discharged"];
  $v = trim((string)$value);
  return in_array($v, $allowed, true) ? $v : "Admitted";
}

function normalize_date(?string $value): ?string {
  if ($value === null) return null;
  $trimmed = trim((string)$value);
  if ($trimmed === "") return null;

  if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $trimmed)) {
    $dt = DateTime::createFromFormat("Y-m-d H:i:s", $trimmed . " 00:00:00");
    return $dt ? $dt->format("Y-m-d H:i:s") : null;
  }

  $dt24 = DateTime::createFromFormat("Y-m-d H:i:s", $trimmed);
  if ($dt24 !== false) {
    return $dt24->format("Y-m-d H:i:s");
  }

  $dt12 = DateTime::createFromFormat("Y-m-d h:i:s A", strtoupper($trimmed));
  if ($dt12 !== false) {
    return $dt12->format("Y-m-d H:i:s");
  }

  return null;
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function has_column(PDO $pdo, string $table, string $column): bool {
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

function is_column_nullable(PDO $pdo, string $table, string $column): bool {
  $stmt = $pdo->prepare(
    "SELECT IS_NULLABLE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = :table_name
       AND COLUMN_NAME = :column_name
     LIMIT 1"
  );
  $stmt->execute([
    ":table_name" => $table,
    ":column_name" => $column,
  ]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  return strtoupper((string)($row["IS_NULLABLE"] ?? "YES")) === "YES";
}

function table_col_expr(PDO $pdo, string $tableAlias, string $table, string $column, string $fallbackSql): string {
  return has_column($pdo, $table, $column)
    ? "{$tableAlias}.{$column} AS {$column}"
    : "{$fallbackSql} AS {$column}";
}

function ensure_ipd_schema(PDO $pdo): void {
  if (!table_exists($pdo, "ipd_admissions")) {
    throw new RuntimeException("ipd_admissions table not found.");
  }
}

function latest_appointment_id_for_patient(PDO $pdo, string $patientCode): ?string {
  if (!table_exists($pdo, "appointments") || !has_column($pdo, "appointments", "appt_id")) {
    return null;
  }
  $stmt = $pdo->prepare(
    "SELECT appt_id
     FROM appointments
     WHERE uhid = :uhid
       AND appt_id IS NOT NULL
       AND TRIM(appt_id) <> ''
     ORDER BY appointment_date DESC, appointment_time DESC, created_at DESC
     LIMIT 1"
  );
  $stmt->execute([":uhid" => $patientCode]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $apptId = isset($row["appt_id"]) ? trim((string)$row["appt_id"]) : "";
  return $apptId !== "" ? $apptId : null;
}

function resolve_patient(PDO $pdo, ?string $patientCodeInput, ?string $patientIdInput): array {
  $patientsHasId = has_column($pdo, "patients", "id");
  $patientsHasPatientCode = has_column($pdo, "patients", "uhid");
  if (!$patientsHasPatientCode) {
    return ["ok" => false];
  }

  $patientCode = $patientCodeInput !== null && trim($patientCodeInput) !== "" ? trim($patientCodeInput) : null;
  $patientId = $patientIdInput !== null && trim($patientIdInput) !== "" ? trim($patientIdInput) : null;

  $whereSql = "uhid = :uhid";
  $params = [":uhid" => $patientCode ?? ""];

  if ($patientCode === null && $patientId !== null) {
    if ($patientsHasId) {
      $whereSql = "id = :id";
      $params = [":id" => $patientId];
    } else {
      $whereSql = "uhid = :uhid";
      $params = [":uhid" => $patientId];
    }
  }

  $selectParts = ["uhid"];
  $selectParts[] = $patientsHasId ? "id" : "NULL AS id";
  $selectParts[] = has_column($pdo, "patients", "name") ? "name" : "NULL AS name";
  $selectParts[] = has_column($pdo, "patients", "age") ? "age" : "NULL AS age";
  $selectParts[] = has_column($pdo, "patients", "gender") ? "gender" : "NULL AS gender";
  $selectParts[] = has_column($pdo, "patients", "mobile") ? "mobile" : "NULL AS mobile";
  $selectParts[] = has_column($pdo, "patients", "location") ? "location" : "NULL AS location";

  $stmt = $pdo->prepare(
    "SELECT " . implode(", ", $selectParts) . "
     FROM patients
     WHERE {$whereSql}
     LIMIT 1"
  );
  $stmt->execute($params);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  if (!$row) {
    return ["ok" => false];
  }

  return [
    "ok" => true,
    "patient_id" => isset($row["id"]) ? (string)$row["id"] : null,
    "uhid" => (string)$row["uhid"],
    "name" => isset($row["name"]) ? (string)$row["name"] : null,
    "age" => isset($row["age"]) ? (int)$row["age"] : null,
    "gender" => isset($row["gender"]) ? (string)$row["gender"] : null,
    "mobile" => isset($row["mobile"]) ? (string)$row["mobile"] : null,
    "location" => isset($row["location"]) ? (string)$row["location"] : null,
  ];
}

function add_insert_col(array &$columns, array &$params, string $column, mixed $value): void {
  $columns[] = $column;
  $params[":" . $column] = $value;
}

function add_set_col(array &$setParts, array &$params, string $column, mixed $value): void {
  $setParts[] = "{$column} = :{$column}";
  $params[":" . $column] = $value;
}

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  if ((string)($_GET["action"] ?? "") === "normalize_ipd_ids") {
    try {
      $result = normalize_ipd_ids($pdo);
      echo json_encode(["ok" => true] + $result);
    } catch (Throwable $e) {
      http_response_code(500);
      echo json_encode(["ok" => false, "message" => $e->getMessage()]);
    }
    exit;
  }

  try {
    ensure_ipd_schema($pdo);
    $limit = isset($_GET["limit"]) ? max(1, min(1000, (int)$_GET["limit"])) : 500;

    $patientsHasId = has_column($pdo, "patients", "id");
    $patientsHasPatientCode = has_column($pdo, "patients", "uhid");
    $hasIpdPatientCode = has_column($pdo, "ipd_admissions", "uhid");
    $hasIpdPatientId = has_column($pdo, "ipd_admissions", "patient_id");

    $joinClause = "";
    if ($hasIpdPatientCode && $patientsHasPatientCode) {
      $joinClause = "LEFT JOIN patients p ON p.uhid = i.uhid";
    } elseif ($hasIpdPatientId && $patientsHasId) {
      $joinClause = "LEFT JOIN patients p ON p.id = i.patient_id";
    }

    $idExpr = has_column($pdo, "ipd_admissions", "ipd_id")
      ? "i.ipd_id AS id"
      : (has_column($pdo, "ipd_admissions", "appt_id")
      ? "i.appt_id AS id"
      : (has_column($pdo, "ipd_admissions", "id")
      ? "i.id"
      : "CONCAT(COALESCE(i.uhid,''), '|', COALESCE(i.admission_date,''), '|', COALESCE(i.treating_doctor,'')) AS id"));

    $orderBy = has_column($pdo, "ipd_admissions", "ipd_id")
      ? "i.admission_date DESC, i.ipd_id DESC"
      : (has_column($pdo, "ipd_admissions", "appt_id")
      ? "i.admission_date DESC, i.appt_id DESC"
      : (has_column($pdo, "ipd_admissions", "id")
      ? "i.admission_date DESC, i.id DESC"
      : "i.admission_date DESC"));

    $patientCodeExpr = $hasIpdPatientCode
      ? "i.uhid AS uhid"
      : "COALESCE(p.uhid, NULL) AS uhid";
    $patientIdExpr = $hasIpdPatientId
      ? "i.patient_id AS patient_id"
      : ($patientsHasId ? "COALESCE(p.id, NULL) AS patient_id" : "NULL AS patient_id");

    $patientNameFallback = has_column($pdo, "patients", "name") ? "COALESCE(p.name, '')" : "''";
    $ageFallback = has_column($pdo, "patients", "age") ? "COALESCE(p.age, 0)" : "0";
    $genderFallback = has_column($pdo, "patients", "gender") ? "COALESCE(p.gender, 'Male')" : "'Male'";
    $contactFallback = has_column($pdo, "patients", "mobile") ? "COALESCE(p.mobile, '')" : "''";
    $locationFallback = has_column($pdo, "patients", "location") ? "COALESCE(p.location, '')" : "''";
    $addressFallback = has_column($pdo, "patients", "address")
      ? "COALESCE(p.address, '')"
      : (has_column($pdo, "patients", "location") ? "COALESCE(p.location, '')" : "''");

    $expectedDischargeExpr = has_column($pdo, "ipd_admissions", "dischaged_date")
      ? "i.dischaged_date AS expected_discharge"
      : (has_column($pdo, "ipd_admissions", "discharged_date")
      ? "i.discharged_date AS expected_discharge"
      : table_col_expr($pdo, "i", "ipd_admissions", "expected_discharge", "NULL"));
    $dischagedDateExpr = has_column($pdo, "ipd_admissions", "dischaged_date")
      ? "i.dischaged_date AS dischaged_date"
      : (has_column($pdo, "ipd_admissions", "discharged_date")
      ? "i.discharged_date AS dischaged_date"
      : table_col_expr($pdo, "i", "ipd_admissions", "expected_discharge", "NULL"));
    $dischargeRoomTypeExpr = has_column($pdo, "ipd_admissions", "discharge_room_type")
      ? "i.discharge_room_type AS discharge_room_type"
      : table_col_expr($pdo, "i", "ipd_admissions", "room_type", "'General'");

    $selectCols = [
      $idExpr,
      $patientCodeExpr,
      $patientIdExpr,
      table_col_expr($pdo, "i", "ipd_admissions", "patient_name", $patientNameFallback),
      table_col_expr($pdo, "i", "ipd_admissions", "age", $ageFallback),
      table_col_expr($pdo, "i", "ipd_admissions", "gender", $genderFallback),
      table_col_expr($pdo, "i", "ipd_admissions", "contact", $contactFallback),
      table_col_expr($pdo, "i", "ipd_admissions", "ward", "'General'"),
      table_col_expr($pdo, "i", "ipd_admissions", "room_type", "'General'"),
      table_col_expr($pdo, "i", "ipd_admissions", "bed_number", "''"),
      table_col_expr($pdo, "i", "ipd_admissions", "diagnosis", "''"),
      table_col_expr($pdo, "i", "ipd_admissions", "treating_doctor", "''"),
      table_col_expr($pdo, "i", "ipd_admissions", "address", $addressFallback),
      table_col_expr($pdo, "i", "ipd_admissions", "location", $locationFallback),
      table_col_expr($pdo, "i", "ipd_admissions", "admission_date", "NULL"),
      $expectedDischargeExpr,
      $dischagedDateExpr,
      $dischargeRoomTypeExpr,
      table_col_expr($pdo, "i", "ipd_admissions", "status", "'Admitted'"),
      table_col_expr($pdo, "i", "ipd_admissions", "notes", "NULL"),
    ];

    $hasAdmissionDate = has_column($pdo, "ipd_admissions", "admission_date");
    $whereClause = $hasAdmissionDate
      ? "WHERE DATE(i.admission_date) >= DATE_SUB(CURDATE(), INTERVAL 1 YEAR)"
      : "";

    $sql = "
      SELECT
        " . implode(",\n        ", $selectCols) . "
      FROM ipd_admissions i
      {$joinClause}
      {$whereClause}
      ORDER BY {$orderBy}
      LIMIT {$limit}
    ";
    $stmt = $pdo->query($sql);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $paymentById = [];
    $paymentByPatientCode = [];
    $ipdLinkCol = bill_master_ipd_link_column($pdo);
    if ($ipdLinkCol !== null) {
      $ipdIds = array_map(fn($r) => trim((string)($r["id"] ?? "")), $rows);
      $paymentById = latest_bill_status_map($pdo, $ipdLinkCol, $ipdIds);
    }
    if (has_column($pdo, "bills_master", "uhid")) {
      $patientCodes = array_map(fn($r) => trim((string)($r["uhid"] ?? "")), $rows);
      $paymentByPatientCode = latest_bill_status_map($pdo, "uhid", $patientCodes);
    }

    foreach ($rows as &$r) {
      $idVal = trim((string)($r["id"] ?? ""));
      $pc = trim((string)($r["uhid"] ?? ""));
      if ($idVal !== "" && isset($paymentById[$idVal])) {
        $r["payment_status"] = $paymentById[$idVal];
      } elseif ($pc !== "" && isset($paymentByPatientCode[$pc])) {
        $r["payment_status"] = $paymentByPatientCode[$pc];
      } else {
        $r["payment_status"] = "Unpaid";
      }
    }
    unset($r);

    usort($rows, function ($a, $b) {
      $statusA = strtolower(trim((string)($a["status"] ?? "")));
      $statusB = strtolower(trim((string)($b["status"] ?? "")));
      $payA = strtolower(trim((string)($a["payment_status"] ?? "")));
      $payB = strtolower(trim((string)($b["payment_status"] ?? "")));

      $priority = function (string $status, string $payment): int {
        if ($status === "admitted") return 0;
        if ($status === "discharged" && $payment === "unpaid") return 1;
        if ($status === "discharged") return 2;
        return 3;
      };

      $pa = $priority($statusA, $payA);
      $pb = $priority($statusB, $payB);
      if ($pa !== $pb) return $pa <=> $pb;

      $ta = strtotime((string)($a["admission_date"] ?? "")) ?: 0;
      $tb = strtotime((string)($b["admission_date"] ?? "")) ?: 0;
      if ($ta !== $tb) return $tb <=> $ta;

      return strnatcasecmp((string)($a["id"] ?? ""), (string)($b["id"] ?? ""));
    });

    echo json_encode($rows);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to load IPD admissions", "error" => $e->getMessage()]);
    exit;
  }
}

if ($method === "POST") {
  try {
    ensure_ipd_schema($pdo);
    $body = read_json_body();

    // Required inputs for Admit Patient flow.
    $requiredInputMap = [
      "uhid" => isset($body["uhid"]) ? trim((string)$body["uhid"]) : "",
      "treating_doctor" => isset($body["treating_doctor"]) ? trim((string)$body["treating_doctor"]) : "",
      "ward" => isset($body["ward"]) ? trim((string)$body["ward"]) : "",
      "bed_number" => isset($body["bed_number"]) ? trim((string)$body["bed_number"]) : "",
      "admission_date" => isset($body["admission_date"]) ? trim((string)$body["admission_date"]) : "",
      "expected_discharge" => isset($body["expected_discharge"]) ? trim((string)$body["expected_discharge"]) : "",
    ];
    foreach ($requiredInputMap as $field => $value) {
      if ($value === "") {
        http_response_code(400);
        echo json_encode(["message" => "Missing field: {$field}"]);
        exit;
      }
    }

    $resolved = resolve_patient(
      $pdo,
      isset($body["uhid"]) ? (string)$body["uhid"] : null,
      isset($body["patient_id"]) ? (string)$body["patient_id"] : null
    );
    if (!$resolved["ok"]) {
      http_response_code(400);
      echo json_encode(["message" => "UHID not found in Patients table."]);
      exit;
    }

    if (has_column($pdo, "ipd_admissions", "treating_doctor")) {
      $doctor = trim((string)($body["treating_doctor"] ?? ""));
      if ($doctor === "") {
        http_response_code(400);
        echo json_encode(["message" => "Missing field: treating_doctor"]);
        exit;
      }
    }

    $id = next_ipd_id($pdo);
    $columns = [];
    $params = [];

    $hasApptId = has_column($pdo, "ipd_admissions", "appt_id");
    $hasIpdId = has_column($pdo, "ipd_admissions", "ipd_id");
    $hasLegacyId = has_column($pdo, "ipd_admissions", "id");
    $hasPatientCode = has_column($pdo, "ipd_admissions", "uhid");
    $hasPatientId = has_column($pdo, "ipd_admissions", "patient_id");

    if ($hasIpdId) {
      add_insert_col($columns, $params, "ipd_id", $id);
    }

    if ($hasApptId) {
      $apptId = isset($body["appt_id"]) && trim((string)$body["appt_id"]) !== ""
        ? trim((string)$body["appt_id"])
        : latest_appointment_id_for_patient($pdo, (string)$resolved["uhid"]);
      if ($apptId === null && !is_column_nullable($pdo, "ipd_admissions", "appt_id")) {
        http_response_code(400);
        echo json_encode(["message" => "No linked appointment found for this patient."]);
        exit;
      }
      add_insert_col($columns, $params, "appt_id", $apptId);
    } elseif ($hasLegacyId) {
      add_insert_col($columns, $params, "id", $id);
    }

    if ($hasPatientCode) {
      add_insert_col($columns, $params, "uhid", $resolved["uhid"]);
    }
    if ($hasPatientId) {
      add_insert_col($columns, $params, "patient_id", $resolved["patient_id"]);
    }
    if (has_column($pdo, "ipd_admissions", "patient_name")) {
      $patientName = trim((string)($body["patient_name"] ?? ($resolved["name"] ?? "")));
      add_insert_col($columns, $params, "patient_name", $patientName);
    }
    if (has_column($pdo, "ipd_admissions", "age")) {
      $ageRaw = $body["age"] ?? $resolved["age"] ?? 0;
      add_insert_col($columns, $params, "age", max(0, (int)$ageRaw));
    }
    if (has_column($pdo, "ipd_admissions", "gender")) {
      add_insert_col($columns, $params, "gender", normalize_gender((string)($body["gender"] ?? $resolved["gender"] ?? "Male")));
    }
    if (has_column($pdo, "ipd_admissions", "contact")) {
      $contact = isset($body["contact"]) ? trim((string)$body["contact"]) : trim((string)($resolved["mobile"] ?? ""));
      add_insert_col($columns, $params, "contact", $contact);
    }
    if (has_column($pdo, "ipd_admissions", "ward")) {
      add_insert_col($columns, $params, "ward", trim((string)($body["ward"] ?? "")));
    }
    if (has_column($pdo, "ipd_admissions", "room_type")) {
      add_insert_col($columns, $params, "room_type", trim((string)($body["room_type"] ?? "")));
    }
    if (has_column($pdo, "ipd_admissions", "bed_number")) {
      add_insert_col($columns, $params, "bed_number", isset($body["bed_number"]) ? trim((string)$body["bed_number"]) : null);
    }
    if (has_column($pdo, "ipd_admissions", "diagnosis")) {
      add_insert_col($columns, $params, "diagnosis", isset($body["diagnosis"]) ? trim((string)$body["diagnosis"]) : null);
    }
    if (has_column($pdo, "ipd_admissions", "treating_doctor")) {
      add_insert_col($columns, $params, "treating_doctor", trim((string)($body["treating_doctor"] ?? "")));
    }
    if (has_column($pdo, "ipd_admissions", "location")) {
      $location = isset($body["location"]) ? trim((string)$body["location"]) : trim((string)($resolved["location"] ?? ""));
      add_insert_col($columns, $params, "location", $location);
    }
    if (has_column($pdo, "ipd_admissions", "admission_date")) {
      add_insert_col($columns, $params, "admission_date", normalize_date((string)($body["admission_date"] ?? "")) ?? date("Y-m-d H:i:s"));
    }
    $expectedDischargeInput = normalize_date((string)($body["expected_discharge"] ?? ""));
    if (has_column($pdo, "ipd_admissions", "expected_discharge")) {
      add_insert_col($columns, $params, "expected_discharge", $expectedDischargeInput);
    }
    // On admit flow, never stamp discharged date.
    if (has_column($pdo, "ipd_admissions", "dischaged_date")) {
      add_insert_col($columns, $params, "dischaged_date", null);
    } elseif (has_column($pdo, "ipd_admissions", "discharged_date")) {
      add_insert_col($columns, $params, "discharged_date", null);
    }
    if (has_column($pdo, "ipd_admissions", "status")) {
      add_insert_col($columns, $params, "status", normalize_status((string)($body["status"] ?? "Admitted")));
    }
    if (has_column($pdo, "ipd_admissions", "notes")) {
      add_insert_col($columns, $params, "notes", isset($body["notes"]) ? trim((string)$body["notes"]) : null);
    }

    if (count($columns) === 0) {
      throw new RuntimeException("No writable columns found in ipd_admissions.");
    }

    $placeholders = array_map(static fn ($col) => ":" . $col, $columns);
    $pdo->beginTransaction();
    $stmt = $pdo->prepare(
      "INSERT INTO ipd_admissions (" . implode(", ", $columns) . ")
       VALUES (" . implode(", ", $placeholders) . ")"
    );
    $stmt->execute($params);

    $bill = create_bill_for_new_ipd_admission(
      $pdo,
      (string)$resolved["uhid"],
      $id,
      trim((string)($body["treating_doctor"] ?? "")),
      isset($params[":admission_date"]) ? (string)$params[":admission_date"] : null
    );
    $pdo->commit();

    $journalRefId = $id;
    journal_activity(
      $pdo,
      $resolved["uhid"] ?? null,
      "ipd_admissions",
      "CREATE",
      "ipd_admissions",
      $journalRefId,
      [
        "treating_doctor" => $body["treating_doctor"] ?? null,
        "admission_date" => $params[":admission_date"] ?? null,
        "status" => $body["status"] ?? "Admitted",
      ]
    );

    echo json_encode(["ok" => true, "id" => $id, "bill" => $bill]);
    exit;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) {
      $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(["message" => "Failed to save IPD admission", "error" => $e->getMessage()]);
    exit;
  }
}

if ($method === "PUT") {
  try {
    ensure_ipd_schema($pdo);
    $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
    if ($id === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $idColumn = has_column($pdo, "ipd_admissions", "ipd_id")
      ? "ipd_id"
      : (has_column($pdo, "ipd_admissions", "appt_id")
      ? "appt_id"
      : (has_column($pdo, "ipd_admissions", "id") ? "id" : null));
    if ($idColumn === null) {
      http_response_code(500);
      echo json_encode(["message" => "IPD admissions identifier column not found."]);
      exit;
    }

    $body = read_json_body();
    $resolved = resolve_patient(
      $pdo,
      isset($body["uhid"]) ? (string)$body["uhid"] : null,
      isset($body["patient_id"]) ? (string)$body["patient_id"] : null
    );
    if (!$resolved["ok"]) {
      http_response_code(400);
      echo json_encode(["message" => "UHID not found in Patients table."]);
      exit;
    }

    $setParts = [];
    $params = [":id" => $id];

    if (has_column($pdo, "ipd_admissions", "uhid")) {
      add_set_col($setParts, $params, "uhid", $resolved["uhid"]);
    }
    if (has_column($pdo, "ipd_admissions", "patient_id")) {
      add_set_col($setParts, $params, "patient_id", $resolved["patient_id"]);
    }
    if (has_column($pdo, "ipd_admissions", "patient_name")) {
      add_set_col($setParts, $params, "patient_name", trim((string)($body["patient_name"] ?? ($resolved["name"] ?? ""))));
    }
    if (has_column($pdo, "ipd_admissions", "age")) {
      add_set_col($setParts, $params, "age", max(0, (int)($body["age"] ?? $resolved["age"] ?? 0)));
    }
    if (has_column($pdo, "ipd_admissions", "gender")) {
      add_set_col($setParts, $params, "gender", normalize_gender((string)($body["gender"] ?? $resolved["gender"] ?? "Male")));
    }
    if (has_column($pdo, "ipd_admissions", "contact")) {
      $contact = isset($body["contact"]) ? trim((string)$body["contact"]) : trim((string)($resolved["mobile"] ?? ""));
      add_set_col($setParts, $params, "contact", $contact);
    }
    if (has_column($pdo, "ipd_admissions", "ward")) {
      add_set_col($setParts, $params, "ward", trim((string)($body["ward"] ?? "General")));
    }
    if (has_column($pdo, "ipd_admissions", "room_type")) {
      add_set_col($setParts, $params, "room_type", trim((string)($body["room_type"] ?? "General")));
    }
    if (has_column($pdo, "ipd_admissions", "bed_number")) {
      add_set_col($setParts, $params, "bed_number", isset($body["bed_number"]) ? trim((string)$body["bed_number"]) : null);
    }
    if (has_column($pdo, "ipd_admissions", "diagnosis")) {
      add_set_col($setParts, $params, "diagnosis", isset($body["diagnosis"]) ? trim((string)$body["diagnosis"]) : null);
    }
    if (has_column($pdo, "ipd_admissions", "treating_doctor")) {
      add_set_col($setParts, $params, "treating_doctor", trim((string)($body["treating_doctor"] ?? "")));
    }
    if (has_column($pdo, "ipd_admissions", "location")) {
      $location = isset($body["location"]) ? trim((string)$body["location"]) : trim((string)($resolved["location"] ?? ""));
      add_set_col($setParts, $params, "location", $location);
    }
    $statusValue = normalize_status((string)($body["status"] ?? "Admitted"));
    if (has_column($pdo, "ipd_admissions", "status")) {
      add_set_col($setParts, $params, "status", $statusValue);
    }

    $explicitDischargeDateInput = normalize_date((string)($body["dischaged_date"] ?? ($body["discharged_date"] ?? "")));
    $fallbackFromExpected = normalize_date((string)($body["expected_discharge"] ?? ""));
    $finalDischargeDateInput = $explicitDischargeDateInput ?? $fallbackFromExpected;

    // Do not update discharge date during regular edit/admit updates.
    // Only set it when status becomes Discharged.
    if ($statusValue === "Discharged") {
      $dateToSet = $finalDischargeDateInput ?? date("Y-m-d H:i:s");
      if (has_column($pdo, "ipd_admissions", "dischaged_date")) {
        add_set_col($setParts, $params, "dischaged_date", $dateToSet);
      } elseif (has_column($pdo, "ipd_admissions", "discharged_date")) {
        add_set_col($setParts, $params, "discharged_date", $dateToSet);
      } elseif (has_column($pdo, "ipd_admissions", "expected_discharge")) {
        add_set_col($setParts, $params, "expected_discharge", $dateToSet);
      }
    }
    if (has_column($pdo, "ipd_admissions", "notes")) {
      add_set_col($setParts, $params, "notes", isset($body["notes"]) ? trim((string)$body["notes"]) : null);
    }
    if (has_column($pdo, "ipd_admissions", "updated_at")) {
      $setParts[] = "updated_at = CURRENT_TIMESTAMP";
    }

    if (count($setParts) === 0) {
      throw new RuntimeException("No updatable columns found in ipd_admissions.");
    }

    $stmt = $pdo->prepare(
      "UPDATE ipd_admissions
       SET " . implode(", ", $setParts) . "
       WHERE {$idColumn} = :id"
    );
    $stmt->execute($params);

    journal_activity(
      $pdo,
      $resolved["uhid"] ?? null,
      "ipd_admissions",
      "UPDATE",
      "ipd_admissions",
      $id,
      [
        "treating_doctor" => $body["treating_doctor"] ?? null,
        "expected_discharge" => $body["expected_discharge"] ?? null,
        "status" => $body["status"] ?? null,
      ]
    );

    echo json_encode(["ok" => true, "id" => $id]);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to update IPD admission", "error" => $e->getMessage()]);
    exit;
  }
}

if ($method === "DELETE") {
  try {
    ensure_ipd_schema($pdo);
    $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
    if ($id === "") {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $idColumn = has_column($pdo, "ipd_admissions", "ipd_id")
      ? "ipd_id"
      : (has_column($pdo, "ipd_admissions", "appt_id")
      ? "appt_id"
      : (has_column($pdo, "ipd_admissions", "id") ? "id" : null));
    if ($idColumn === null) {
      http_response_code(500);
      echo json_encode(["message" => "IPD admissions identifier column not found."]);
      exit;
    }

    $patientCode = null;
    if (has_column($pdo, "ipd_admissions", "uhid")) {
      $findStmt = $pdo->prepare("SELECT uhid FROM ipd_admissions WHERE {$idColumn} = :id LIMIT 1");
      $findStmt->execute([":id" => $id]);
      $existing = $findStmt->fetch(PDO::FETCH_ASSOC);
      $patientCode = $existing["uhid"] ?? null;
    }

    $pdo->beginTransaction();
    delete_bill_for_ipd_admission($pdo, $id);
    $stmt = $pdo->prepare("DELETE FROM ipd_admissions WHERE {$idColumn} = :id");
    $stmt->execute([":id" => $id]);
    $pdo->commit();

    journal_activity(
      $pdo,
      is_string($patientCode) ? $patientCode : null,
      "ipd_admissions",
      "DELETE",
      "ipd_admissions",
      $id
    );

    echo json_encode(["ok" => true, "id" => $id]);
    exit;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) {
      $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(["message" => "Failed to delete IPD admission", "error" => $e->getMessage()]);
    exit;
  }
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
