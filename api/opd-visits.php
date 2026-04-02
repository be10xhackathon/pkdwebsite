<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";
require_once __DIR__ . "/journal.php";

function read_json_body() {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

function table_exists($pdo, $table) {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function column_exists($pdo, $table, $column) {
  if (!table_exists($pdo, $table)) return false;
  $stmt = $pdo->query("SHOW COLUMNS FROM {$table} LIKE " . $pdo->quote($column));
  return $stmt->fetch() !== false;
}

function ensure_opd_schema($pdo) {
  if (!table_exists($pdo, "opd_visits")) {
    throw new RuntimeException("opd_visits table not found.");
  }
  if (opd_visit_type_column($pdo) === null) {
    $pdo->exec("ALTER TABLE opd_visits ADD COLUMN visit_type VARCHAR(50) NULL DEFAULT 'Consultation'");
  }
  ensure_visit_type_is_varchar($pdo);
}

function opd_visit_type_column($pdo) {
  if (column_exists($pdo, "opd_visits", "visit_type")) return "visit_type";
  if (column_exists($pdo, "opd_visits", "visitType")) return "visitType";
  if (column_exists($pdo, "opd_visits", "visittype")) return "visittype";
  return null;
}

function ensure_visit_type_is_varchar($pdo) {
  $col = opd_visit_type_column($pdo);
  if ($col === null) return;
  $stmt = $pdo->prepare(
    "SELECT DATA_TYPE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'opd_visits'
       AND COLUMN_NAME = :col
     LIMIT 1"
  );
  $stmt->execute([":col" => $col]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $dataType = strtolower((string)($row["DATA_TYPE"] ?? ""));
  if ($dataType === "enum") {
    $pdo->exec("ALTER TABLE opd_visits MODIFY COLUMN {$col} VARCHAR(50) NULL DEFAULT 'Consultation'");
  }
}

function opd_id_column($pdo) {
  if (column_exists($pdo, "opd_visits", "opt_id")) return "opt_id";
  if (column_exists($pdo, "opd_visits", "opd_id")) return "opd_id";
  if (column_exists($pdo, "opd_visits", "id")) return "id";
  if (column_exists($pdo, "opd_visits", "appt_id")) return "appt_id";
  return null;
}

function opd_id_columns($pdo) {
  $cols = [];
  if (column_exists($pdo, "opd_visits", "opt_id")) $cols[] = "opt_id";
  if (column_exists($pdo, "opd_visits", "opd_id")) $cols[] = "opd_id";
  if (column_exists($pdo, "opd_visits", "id")) $cols[] = "id";
  if (column_exists($pdo, "opd_visits", "appt_id")) $cols[] = "appt_id";
  return $cols;
}

function next_opd_id($pdo) {
  $idColumn = opd_id_column($pdo);
  if ($idColumn === null) return "OPD-2001";
  $stmt = $pdo->query(
    "SELECT MAX(CAST(SUBSTRING_INDEX({$idColumn}, '-', -1) AS UNSIGNED)) AS max_no
     FROM opd_visits
     WHERE {$idColumn} REGEXP '^OPD-[0-9]+$'"
  );
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $maxNo = (int)($row["max_no"] ?? 0);
  $next = max(2000, $maxNo) + 1;
  return "OPD-" . $next;
}

function normalize_status($value) {
  $allowed = ["Waiting", "In Consultation", "Completed"];
  return in_array($value, $allowed, true) ? $value : "Waiting";
}

function normalize_gender($value) {
  $allowed = ["Male", "Female", "Other"];
  return in_array($value, $allowed, true) ? $value : "Male";
}

function normalize_visit_type($value) {
  $v = trim((string)$value);
  $k = strtolower(preg_replace('/\s+/', ' ', $v));
  if ($k === "consultation") return "Consultation";
  if ($k === "dressing") return "Dressing";
  if ($k === "report review") return "Report Review";
  if ($k === "minor procedure") return "Minor Procedure";
  if ($k === "blood transfusion") return "Blood Transfusion";
  if ($k === "drip") return "Drip";
  if ($k === "loop") return "Loop";
  return "Consultation";
}

function requested_visit_type($body) {
  if (is_array($body)) {
    if (array_key_exists("visit_type", $body)) return normalize_visit_type((string)$body["visit_type"]);
    if (array_key_exists("visitType", $body)) return normalize_visit_type((string)$body["visitType"]);
    if (array_key_exists("visittype", $body)) return normalize_visit_type((string)$body["visittype"]);
  }
  return "Consultation";
}

function normalize_date($value) {
  if (is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) return $value;
  return date("Y-m-d");
}

function starts_with($text, $prefix) {
  return substr((string)$text, 0, strlen($prefix)) === $prefix;
}

function token_base_for_date($visitDate) {
  $today = date("Y-m-d");
  return ((string)$visitDate === $today) ? 101 : 1;
}

function next_token_no($pdo, $visitDate, $doctorName = "") {
  $hasDoctorName = column_exists($pdo, "opd_visits", "doctor_name");
  $doctor = trim((string)$doctorName);
  $sql = "SELECT MAX(CAST(token_no AS UNSIGNED)) AS max_no
          FROM opd_visits
          WHERE visit_date = :visit_date
            AND token_no REGEXP '^[0-9]+$'";
  $params = [":visit_date" => $visitDate];
  if ($hasDoctorName && $doctor !== "") {
    $sql .= " AND LOWER(TRIM(doctor_name)) = LOWER(TRIM(:doctor_name))";
    $params[":doctor_name"] = $doctor;
  }
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  $maxNo = (int)($row["max_no"] ?? 0);
  $next = $maxNo > 0 ? ($maxNo + 1) : 1;
  return str_pad((string)$next, 3, "0", STR_PAD_LEFT);
}

function normalize_daily_tokens($pdo) {
  if (!column_exists($pdo, "opd_visits", "token_no") || !column_exists($pdo, "opd_visits", "visit_date")) {
    throw new RuntimeException("Required columns token_no/visit_date not found in opd_visits.");
  }
  $idColumn = opd_id_column($pdo);
  if ($idColumn === null) {
    throw new RuntimeException("No OPD identifier column found.");
  }

  $hasDoctorName = column_exists($pdo, "opd_visits", "doctor_name");
  $rows = $pdo->query(
    "SELECT {$idColumn} AS id_value, visit_date" . ($hasDoctorName ? ", doctor_name" : "") . "
     FROM opd_visits
     ORDER BY visit_date ASC, visit_time ASC, {$idColumn} ASC"
  )->fetchAll(PDO::FETCH_ASSOC);

  $perDateDoctorCounter = [];
  $maps = [];
  foreach ($rows as $row) {
    $id = isset($row["id_value"]) ? (string)$row["id_value"] : "";
    $visitDate = isset($row["visit_date"]) ? (string)$row["visit_date"] : date("Y-m-d");
    $doctor = $hasDoctorName ? trim((string)($row["doctor_name"] ?? "")) : "";
    $counterKey = $visitDate . "|" . strtolower($doctor);
    if (!isset($perDateDoctorCounter[$counterKey])) {
      $perDateDoctorCounter[$counterKey] = token_base_for_date($visitDate);
    }
    $newToken = str_pad((string)$perDateDoctorCounter[$counterKey], 3, "0", STR_PAD_LEFT);
    $perDateDoctorCounter[$counterKey] += 1;
    $maps[] = ["id" => $id, "visit_date" => $visitDate, "new_token" => $newToken];
  }

  $changed = 0;
  if (count($maps) > 0) {
    $pdo->beginTransaction();
    try {
      foreach ($maps as $map) {
        $u = $pdo->prepare("UPDATE opd_visits SET token_no = :token_no WHERE {$idColumn} = :id");
        $u->execute([
          ":token_no" => $map["new_token"],
          ":id" => $map["id"],
        ]);
        $changed += (int)$u->rowCount();
      }
      $pdo->commit();
    } catch (Throwable $e) {
      if ($pdo->inTransaction()) $pdo->rollBack();
      throw $e;
    }
  }

  return ["rows_changed" => $changed, "id_column" => $idColumn];
}

function bill_master_link_column($pdo) {
  if (!table_exists($pdo, "bills_master")) return null;
  if (column_exists($pdo, "bills_master", "opd_visit_id")) return "opd_visit_id";
  if (column_exists($pdo, "bills_master", "opd_id")) return "opd_id";
  return null;
}

function bill_master_consultant_column($pdo) {
  if (!table_exists($pdo, "bills_master")) return null;
  if (column_exists($pdo, "bills_master", "consultant")) return "consultant";
  if (column_exists($pdo, "bills_master", "doctor_name")) return "doctor_name";
  return null;
}

function latest_bill_status_map($pdo, $column, $values, $billType = null) {
  if (!table_exists($pdo, "bills_master")) return [];
  if (!column_exists($pdo, "bills_master", $column) || !column_exists($pdo, "bills_master", "payment_status")) return [];
  $clean = [];
  foreach ((array)$values as $v) {
    $s = trim((string)$v);
    if ($s !== "") $clean[$s] = true;
  }
  $keys = array_keys($clean);
  if (!count($keys)) return [];
  $quoted = array_map(function ($v) use ($pdo) { return $pdo->quote($v); }, $keys);
  $billTypeFilter = "";
  if ($billType !== null && column_exists($pdo, "bills_master", "bill_type")) {
    $billTypeFilter = " AND bill_type = " . $pdo->quote((string)$billType);
  }
  $sql = "SELECT {$column} AS key_value, payment_status, bill_date, bill_id
          FROM bills_master
          WHERE {$column} IN (" . implode(",", $quoted) . ")" . $billTypeFilter . "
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

function next_bill_no($pdo) {
  $prefix = "PKD/" . date("Ym") . "/";
  $seqStmt = $pdo->query(
    "SELECT COALESCE(MAX(CAST(SUBSTRING(bill_no, " . (strlen("PKD/YYYYMM/") + 1) . ") AS UNSIGNED)), 1000) + 1 AS next_seq
     FROM bills_master
     WHERE bill_no LIKE CONCAT(" . $pdo->quote($prefix) . ", '%')"
  );
  $nextSeq = (int)($seqStmt->fetch(PDO::FETCH_ASSOC)["next_seq"] ?? 1001);
  return $prefix . str_pad((string)$nextSeq, 4, "0", STR_PAD_LEFT);
}

function fetch_service_s001($pdo) {
  if (!table_exists($pdo, "services")) {
    throw new RuntimeException("services table not found.");
  }
  $stmt = $pdo->prepare(
    "SELECT
      service_id,
      service_code,
      service_name,
      " . (column_exists($pdo, "services", "category") ? "category" : "NULL") . " AS category,
      " . (column_exists($pdo, "services", "fee_amount") ? "fee_amount" : "0") . " AS fee_amount,
      " . (column_exists($pdo, "services", "GST") ? "GST" : "0") . " AS gst
     FROM services
     WHERE service_code = 'SRV-001'
     LIMIT 1"
  );
  $stmt->execute();
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  if (!$row) {
    throw new RuntimeException("Service SRV-001 not found in services table.");
  }
  return [
    "service_id" => (int)($row["service_id"] ?? 0),
    "service_code" => (string)($row["service_code"] ?? "SRV-001"),
    "service_name" => (string)($row["service_name"] ?? "General Physician Consultation"),
    "category" => isset($row["category"]) ? (string)$row["category"] : "Consultation",
    "fee_amount" => (float)($row["fee_amount"] ?? 0),
    "gst" => (float)($row["gst"] ?? 0),
  ];
}

function create_bill_for_new_opd_visit($pdo, $patientCode, $opdId, $doctorName, $visitDate, $visitTime) {
  if (!table_exists($pdo, "bills_master") || !table_exists($pdo, "bills_detail")) {
    throw new RuntimeException("bills_master or bills_detail table not found.");
  }

  $service = fetch_service_s001($pdo);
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
  $vDate = is_string($visitDate) ? trim($visitDate) : "";
  $vTime = is_string($visitTime) ? trim($visitTime) : "";
  if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $vDate) && $vTime !== "") {
    $ts = strtotime($vDate . " " . $vTime);
    if ($ts !== false) $billDate = date("Y-m-d H:i:s", $ts);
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
    ":bill_type" => "OPD",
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
    ":notes" => "Auto-created from OPD visit",
  ];

  $consultantCol = bill_master_consultant_column($pdo);
  if ($consultantCol !== null) {
    $masterCols[] = $consultantCol;
    $masterVals[] = ":consultant";
    $masterParams[":consultant"] = trim((string)$doctorName);
  }
  $opdLinkCol = bill_master_link_column($pdo);
  if ($opdLinkCol !== null) {
    $masterCols[] = $opdLinkCol;
    $masterVals[] = ":opd_link";
    $masterParams[":opd_link"] = $opdId;
  }

  $insertMaster = $pdo->prepare(
    "INSERT INTO bills_master (" . implode(", ", $masterCols) . ")
     VALUES (" . implode(", ", $masterVals) . ")"
  );
  $insertMaster->execute($masterParams);
  $billId = (int)$pdo->lastInsertId();
  sync_bill_consultant_from_opd($pdo, $billId, $opdId);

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
    ":remarks" => "Auto-created from OPD visit {$opdId}",
  ];

  if (column_exists($pdo, "bills_detail", "discount_percent")) { $detailCols[] = "discount_percent"; $detailVals[] = ":discount_percent"; $detailParams[":discount_percent"] = 0; }
  if (column_exists($pdo, "bills_detail", "tax_percent")) { $detailCols[] = "tax_percent"; $detailVals[] = ":tax_percent"; $detailParams[":tax_percent"] = $taxPercent; }
  if (column_exists($pdo, "bills_detail", "tax_amount")) { $detailCols[] = "tax_amount"; $detailVals[] = ":tax_amount"; $detailParams[":tax_amount"] = $taxAmount; }
  if (column_exists($pdo, "bills_detail", "GST")) { $detailCols[] = "GST"; $detailVals[] = ":gst"; $detailParams[":gst"] = $taxPercent; }
  if (column_exists($pdo, "bills_detail", "dr_amount")) { $detailCols[] = "dr_amount"; $detailVals[] = ":dr_amount"; $detailParams[":dr_amount"] = 0; }
  if (column_exists($pdo, "bills_detail", "nh_amount")) { $detailCols[] = "nh_amount"; $detailVals[] = ":nh_amount"; $detailParams[":nh_amount"] = $totalAmount; }
  if (column_exists($pdo, "bills_detail", "item_status")) { $detailCols[] = "item_status"; $detailVals[] = ":item_status"; $detailParams[":item_status"] = "Active"; }
  if (column_exists($pdo, "bills_detail", "performed_at")) { $detailCols[] = "performed_at"; $detailVals[] = ":performed_at"; $detailParams[":performed_at"] = $billDate; }

  $insertDetail = $pdo->prepare(
    "INSERT INTO bills_detail (" . implode(", ", $detailCols) . ")
     VALUES (" . implode(", ", $detailVals) . ")"
  );
  $insertDetail->execute($detailParams);

  return ["bill_id" => $billId, "bill_no" => $billNo];
}

function sync_bill_consultant_from_opd($pdo, $billId, $opdId) {
  if (!table_exists($pdo, "bills_master") || !table_exists($pdo, "opd_visits")) return;
  if ($billId <= 0 || trim((string)$opdId) === "") return;
  if (!column_exists($pdo, "opd_visits", "doctor_name")) return;
  $idColumn = opd_id_column($pdo);
  if ($idColumn === null) return;

  $doctorStmt = $pdo->prepare("SELECT doctor_name FROM opd_visits WHERE {$idColumn} = :opd_id LIMIT 1");
  $doctorStmt->execute([":opd_id" => $opdId]);
  $row = $doctorStmt->fetch(PDO::FETCH_ASSOC);
  $doctor = isset($row["doctor_name"]) ? trim((string)$row["doctor_name"]) : "";
  if ($doctor === "") return;

  if (column_exists($pdo, "bills_master", "consultant")) {
    $up = $pdo->prepare("UPDATE bills_master SET consultant = :doctor WHERE bill_id = :bill_id");
    $up->execute([":doctor" => $doctor, ":bill_id" => $billId]);
    return;
  }

  if (column_exists($pdo, "bills_master", "doctor_name")) {
    $up = $pdo->prepare("UPDATE bills_master SET doctor_name = :doctor WHERE bill_id = :bill_id");
    $up->execute([":doctor" => $doctor, ":bill_id" => $billId]);
  }
}

function delete_bill_for_opd_visit($pdo, $opdId) {
  if (!table_exists($pdo, "bills_master") || !table_exists($pdo, "bills_detail")) return;

  $opdLinkCol = bill_master_link_column($pdo);
  if ($opdLinkCol === null) return;

  $billIdsStmt = $pdo->prepare("SELECT bill_id FROM bills_master WHERE {$opdLinkCol} = :opd_id");
  $billIdsStmt->execute([":opd_id" => $opdId]);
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

function update_fk_references($pdo, $parentTable, $parentColumn, $oldValue, $newValue) {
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
    if (!table_exists($pdo, $table) || !column_exists($pdo, $table, $column)) continue;
    $up = $pdo->prepare("UPDATE {$table} SET {$column} = :new_id WHERE {$column} = :old_id");
    $up->execute([":new_id" => $newValue, ":old_id" => $oldValue]);
  }
}

function resolve_patient($pdo, $patientCodeInput, $patientIdInput) {
  if (!column_exists($pdo, "patients", "uhid")) return ["ok" => false];

  $patientsHasId = column_exists($pdo, "patients", "id");
  $patientCode = is_string($patientCodeInput) ? trim($patientCodeInput) : "";
  $patientId = is_string($patientIdInput) ? trim($patientIdInput) : "";

  if ($patientCode === "" && $patientId !== "" && $patientsHasId) {
    $stmt = $pdo->prepare("SELECT uhid FROM patients WHERE id = :id LIMIT 1");
    $stmt->execute([":id" => $patientId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    $patientCode = isset($row["uhid"]) ? (string)$row["uhid"] : "";
  }
  if ($patientCode === "") return ["ok" => false];

  $select = "uhid, " . ($patientsHasId ? "id" : "NULL AS id") . ", "
    . (column_exists($pdo, "patients", "name") ? "name" : "NULL AS name") . ", "
    . (column_exists($pdo, "patients", "age") ? "age" : "NULL AS age") . ", "
    . (column_exists($pdo, "patients", "gender") ? "gender" : "NULL AS gender") . ", "
    . (column_exists($pdo, "patients", "location") ? "location" : "NULL AS location");
  $stmt = $pdo->prepare("SELECT {$select} FROM patients WHERE uhid = :uhid LIMIT 1");
  $stmt->execute([":uhid" => $patientCode]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  if (!$row) return ["ok" => false];

  return [
    "ok" => true,
    "uhid" => (string)$row["uhid"],
    "patient_id" => isset($row["id"]) ? (string)$row["id"] : null,
    "name" => isset($row["name"]) ? (string)$row["name"] : "",
    "age" => isset($row["age"]) ? (int)$row["age"] : 0,
    "gender" => isset($row["gender"]) ? (string)$row["gender"] : "Male",
    "location" => isset($row["location"]) ? (string)$row["location"] : "",
  ];
}

function normalize_opd_ids($pdo) {
  $idColumn = opd_id_column($pdo);
  if ($idColumn === null) throw new RuntimeException("No OPD identifier column found.");

  $meta = $pdo->prepare(
    "SELECT COLUMN_TYPE, IS_NULLABLE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'opd_visits'
       AND COLUMN_NAME = :col
     LIMIT 1"
  );
  $meta->execute([":col" => $idColumn]);
  $m = $meta->fetch(PDO::FETCH_ASSOC);
  $colType = strtolower((string)($m["COLUMN_TYPE"] ?? ""));
  $isNullable = strtoupper((string)($m["IS_NULLABLE"] ?? "NO")) === "YES";
  if (strpos($colType, "char") === false && strpos($colType, "text") === false) {
    $pdo->exec("ALTER TABLE opd_visits MODIFY COLUMN {$idColumn} VARCHAR(64) " . ($isNullable ? "NULL" : "NOT NULL"));
  }

  $orderBy = "visit_date ASC, visit_time ASC";
  if (!column_exists($pdo, "opd_visits", "visit_date")) $orderBy = "1 ASC";
  if ($idColumn !== null) $orderBy .= ", {$idColumn} ASC";
  $rows = $pdo->query("SELECT {$idColumn} AS id_value FROM opd_visits ORDER BY {$orderBy}")->fetchAll(PDO::FETCH_ASSOC);
  $maps = [];
  $counter = 2001;
  foreach ($rows as $r) {
    $old = isset($r["id_value"]) ? (string)$r["id_value"] : "";
    $new = "OPD-" . $counter;
    $counter += 1;
    if (trim($old) === $new) continue;
    $maps[] = ["old" => $old, "new" => $new];
  }

  $changed = 0;
  if (count($maps) > 0) {
    $pdo->beginTransaction();
    try {
      foreach ($maps as $map) {
        $stmt = $pdo->prepare("UPDATE opd_visits SET {$idColumn} = :new_id WHERE {$idColumn} = :old_id");
        $stmt->execute([":new_id" => $map["new"], ":old_id" => $map["old"]]);
        $changed += (int)$stmt->rowCount();
        update_fk_references($pdo, "opd_visits", $idColumn, $map["old"], $map["new"]);
        if (table_exists($pdo, "bills_master") && column_exists($pdo, "bills_master", "opd_visit_id")) {
          $b = $pdo->prepare("UPDATE bills_master SET opd_visit_id = :new_id WHERE opd_visit_id = :old_id");
          $b->execute([":new_id" => $map["new"], ":old_id" => $map["old"]]);
        }
        if (table_exists($pdo, "patient_journal") && column_exists($pdo, "patient_journal", "reference_id")) {
          $j = $pdo->prepare(
            "UPDATE patient_journal
             SET reference_id = :new_id
             WHERE module_name = 'opd_visits'
               AND reference_table = 'opd_visits'
               AND reference_id = :old_id"
          );
          $j->execute([":new_id" => $map["new"], ":old_id" => $map["old"]]);
        }
      }
      $pdo->commit();
    } catch (Throwable $e) {
      if ($pdo->inTransaction()) $pdo->rollBack();
      throw $e;
    }
  }

  return ["id_column" => $idColumn, "rows_changed" => $changed, "mappings" => $maps];
}

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  try {
    ensure_opd_schema($pdo);
    if ((string)($_GET["action"] ?? "") === "next_token") {
      $visitDate = normalize_date(isset($_GET["visit_date"]) ? (string)$_GET["visit_date"] : date("Y-m-d"));
      $doctorName = trim((string)($_GET["doctor_name"] ?? ""));
      if ($doctorName === "") {
        http_response_code(400);
        echo json_encode(["message" => "Missing field: doctor_name"]);
        exit;
      }
      echo json_encode([
        "visit_date" => $visitDate,
        "doctor_name" => $doctorName,
        "token_no" => next_token_no($pdo, $visitDate, $doctorName),
      ]);
      exit;
    }
    if ((string)($_GET["action"] ?? "") === "normalize_opd_ids") {
      echo json_encode(["ok" => true] + normalize_opd_ids($pdo));
      exit;
    }
    if ((string)($_GET["action"] ?? "") === "normalize_token_numbers") {
      echo json_encode(["ok" => true] + normalize_daily_tokens($pdo));
      exit;
    }

    $idColumn = opd_id_column($pdo);
    $today = date("Y-m-d");
    $hasVisitDate = column_exists($pdo, "opd_visits", "visit_date");
    $hasDoctorsTable = table_exists($pdo, "doctors");
    $canJoinDoctors = $hasDoctorsTable && column_exists($pdo, "doctors", "name") && column_exists($pdo, "doctors", "id");
    $orderParts = [];
    if ($hasVisitDate) $orderParts[] = "v.visit_date DESC";
    if ($canJoinDoctors) {
      $orderParts[] = "CAST(COALESCE(NULLIF(TRIM(d.id), ''), '999999') AS UNSIGNED) ASC";
      $orderParts[] = "LOWER(TRIM(v.doctor_name)) ASC";
    } elseif (column_exists($pdo, "opd_visits", "doctor_name")) {
      $orderParts[] = "LOWER(TRIM(v.doctor_name)) ASC";
    }
    if (column_exists($pdo, "opd_visits", "token_no")) $orderParts[] = "CAST(v.token_no AS UNSIGNED) ASC";
    if (column_exists($pdo, "opd_visits", "visit_time")) $orderParts[] = "v.visit_time ASC";
    if ($idColumn !== null) $orderParts[] = "v.{$idColumn} ASC";
    $orderBy = count($orderParts) > 0 ? implode(", ", $orderParts) : "1 ASC";
    $limit = isset($_GET["limit"]) ? max(1, min(1000, (int)$_GET["limit"])) : 500;
    $whereSql = $hasVisitDate ? "WHERE v.visit_date >= " . $pdo->quote($today) : "";
    $hasPatientsTable = table_exists($pdo, "patients");
    $canJoinPatients = $hasPatientsTable && column_exists($pdo, "patients", "uhid");

    if ($canJoinPatients) {
      $joinConditions = [];
      if (column_exists($pdo, "opd_visits", "uhid")) {
        $joinConditions[] = "(NULLIF(TRIM(v.uhid), '') IS NOT NULL AND p.uhid = v.uhid)";
      }
      if (column_exists($pdo, "opd_visits", "patient_id") && column_exists($pdo, "patients", "id")) {
        $joinConditions[] = "(NULLIF(TRIM(v.patient_id), '') IS NOT NULL AND CAST(p.id AS CHAR) = CAST(v.patient_id AS CHAR))";
      }
      if (column_exists($pdo, "opd_visits", "patient_name") && column_exists($pdo, "patients", "name")) {
        $joinConditions[] = "(NULLIF(TRIM(v.patient_name), '') IS NOT NULL AND LOWER(TRIM(p.name)) = LOWER(TRIM(v.patient_name)))";
      }
      $joinOn = count($joinConditions) > 0 ? implode(" OR ", $joinConditions) : "1=0";
      $rows = $pdo->query(
        "SELECT v.*, p.uhid AS linked_patient_uhid, p.name AS linked_patient_name, p.location AS linked_location
         FROM opd_visits v
         LEFT JOIN patients p ON {$joinOn}
         " . ($canJoinDoctors ? "LEFT JOIN doctors d ON LOWER(TRIM(d.name)) = LOWER(TRIM(v.doctor_name))" : "") . "
         {$whereSql}
         ORDER BY {$orderBy}
         LIMIT {$limit}"
      )->fetchAll(PDO::FETCH_ASSOC);
    } else {
      $rows = $pdo->query(
        "SELECT v.*
         FROM opd_visits v
         " . ($canJoinDoctors ? "LEFT JOIN doctors d ON LOWER(TRIM(d.name)) = LOWER(TRIM(v.doctor_name))" : "") . "
         {$whereSql}
         ORDER BY {$orderBy}
         LIMIT {$limit}"
      )->fetchAll(PDO::FETCH_ASSOC);
    }

    $paymentById = [];
    $paymentByPatientCode = [];
    $linkCol = bill_master_link_column($pdo);
    if ($linkCol !== null && $idColumn !== null) {
      $opdIds = [];
      foreach ($rows as $r) {
        $idVal = isset($r[$idColumn]) ? trim((string)$r[$idColumn]) : "";
        if ($idVal !== "") $opdIds[] = $idVal;
      }
      $paymentById = latest_bill_status_map($pdo, $linkCol, $opdIds, null);
    }
    if (column_exists($pdo, "bills_master", "uhid")) {
      $patientCodes = [];
      foreach ($rows as $r) {
        $pc = isset($r["uhid"]) ? trim((string)$r["uhid"]) : "";
        if ($pc === "" && isset($r["linked_patient_uhid"])) {
          $pc = trim((string)$r["linked_patient_uhid"]);
        }
        if ($pc !== "") $patientCodes[] = $pc;
      }
      $paymentByPatientCode = latest_bill_status_map($pdo, "uhid", $patientCodes, null);
    }

    $out = [];
    foreach ($rows as $row) {
      $visitTypeCol = opd_visit_type_column($pdo);
      $visitTypeValue = "";
      if (isset($row["visit_type"]) && trim((string)$row["visit_type"]) !== "") {
        $visitTypeValue = (string)$row["visit_type"];
      } elseif (isset($row["visitType"]) && trim((string)$row["visitType"]) !== "") {
        $visitTypeValue = (string)$row["visitType"];
      } elseif (isset($row["visittype"]) && trim((string)$row["visittype"]) !== "") {
        $visitTypeValue = (string)$row["visittype"];
      } elseif ($visitTypeCol !== null && isset($row[$visitTypeCol])) {
        $visitTypeValue = (string)$row[$visitTypeCol];
      }
      $idValue = $idColumn !== null && isset($row[$idColumn]) ? (string)$row[$idColumn] : "";
      $pc = isset($row["uhid"]) ? trim((string)$row["uhid"]) : "";
      if ($pc === "" && isset($row["linked_patient_uhid"])) {
        $pc = trim((string)$row["linked_patient_uhid"]);
      }
      $paymentStatus = "Unpaid";
      if ($idValue !== "" && isset($paymentById[$idValue])) {
        $paymentStatus = $paymentById[$idValue];
      } elseif ($pc !== "" && isset($paymentByPatientCode[$pc])) {
        $paymentStatus = $paymentByPatientCode[$pc];
      }
      $out[] = [
        "id" => $idValue,
        "uhid" => isset($row["uhid"]) && trim((string)$row["uhid"]) !== ""
          ? (string)$row["uhid"]
          : (isset($row["linked_patient_uhid"]) ? (string)$row["linked_patient_uhid"] : ""),
        "patient_id" => isset($row["patient_id"]) ? (string)$row["patient_id"] : "",
        "patient_name" => isset($row["linked_patient_name"]) && trim((string)$row["linked_patient_name"]) !== ""
          ? (string)$row["linked_patient_name"]
          : (isset($row["patient_name"]) ? (string)$row["patient_name"] : ""),
        "age" => isset($row["age"]) ? (int)$row["age"] : 0,
        "gender" => isset($row["gender"]) ? (string)$row["gender"] : "Male",
        "doctor_name" => isset($row["doctor_name"]) ? (string)$row["doctor_name"] : "",
        "visit_type" => normalize_visit_type($visitTypeValue),
        "location" => isset($row["linked_location"]) && trim((string)$row["linked_location"]) !== ""
          ? (string)$row["linked_location"]
          : (isset($row["location"]) ? (string)$row["location"] : ""),
        "visit_date" => isset($row["visit_date"]) ? (string)$row["visit_date"] : "",
        "visit_time" => isset($row["visit_time"]) ? (string)$row["visit_time"] : "",
        "token_no" => isset($row["token_no"]) ? (string)$row["token_no"] : "",
        "status" => isset($row["status"]) ? (string)$row["status"] : "Waiting",
        "payment_status" => $paymentStatus,
      ];
    }
    echo json_encode($out);
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to load OPD visits", "error" => $e->getMessage()]);
  }
  exit;
}

if ($method === "POST") {
  try {
    ensure_opd_schema($pdo);
    if ((string)($_GET["action"] ?? "") === "promote_last_opd_bill_to_ipd") {
      $body = read_json_body();
      $uhid = trim((string)($body["uhid"] ?? ""));
      if ($uhid === "") {
        http_response_code(400);
        echo json_encode(["message" => "Missing field: uhid"]);
        exit;
      }

      if (!table_exists($pdo, "bills_master") || !column_exists($pdo, "bills_master", "uhid") || !column_exists($pdo, "bills_master", "bill_type")) {
        echo json_encode(["ok" => true, "updated" => false, "reason" => "bills_master schema not available"]);
        exit;
      }

      $latestStmt = $pdo->prepare(
        "SELECT bill_id
         FROM bills_master
         WHERE uhid = :uhid
           AND UPPER(TRIM(COALESCE(bill_type, ''))) = 'OPD'
         ORDER BY bill_date DESC, bill_id DESC
         LIMIT 1"
      );
      $latestStmt->execute([":uhid" => $uhid]);
      $latest = $latestStmt->fetch(PDO::FETCH_ASSOC);
      if (!$latest) {
        echo json_encode(["ok" => true, "updated" => false, "reason" => "No OPD bill found for this UHID"]);
        exit;
      }

      $billId = (int)($latest["bill_id"] ?? 0);
      $upStmt = $pdo->prepare("UPDATE bills_master SET bill_type = 'IPD' WHERE bill_id = :bill_id");
      $upStmt->execute([":bill_id" => $billId]);
      echo json_encode([
        "ok" => true,
        "updated" => ((int)$upStmt->rowCount()) > 0,
        "bill_id" => $billId,
      ]);
      exit;
    }

    $body = read_json_body();
    if (!isset($body["uhid"]) || trim((string)$body["uhid"]) === "") {
      http_response_code(400); echo json_encode(["message" => "Missing field: uhid"]); exit;
    }
    if (!isset($body["doctor_name"]) || trim((string)$body["doctor_name"]) === "") {
      http_response_code(400); echo json_encode(["message" => "Missing field: doctor_name"]); exit;
    }
    if (!isset($body["visit_time"]) || trim((string)$body["visit_time"]) === "") {
      http_response_code(400); echo json_encode(["message" => "Missing field: visit_time"]); exit;
    }

    $patient = resolve_patient($pdo, isset($body["uhid"]) ? $body["uhid"] : null, isset($body["patient_id"]) ? $body["patient_id"] : null);
    if (!$patient["ok"]) {
      http_response_code(400); echo json_encode(["message" => "UHID not found in Patients table."]); exit;
    }

    $idColumn = opd_id_column($pdo);
    $opdId = next_opd_id($pdo);
    $columns = [];
    $values = [];
    $params = [];

    if ($idColumn !== null && $idColumn !== "appt_id") { $columns[] = $idColumn; $values[] = ":" . $idColumn; $params[":" . $idColumn] = $opdId; }
    if (column_exists($pdo, "opd_visits", "appt_id")) {
      $columns[] = "appt_id";
      $values[] = ":appt_id";
      $params[":appt_id"] = isset($body["appt_id"]) && trim((string)$body["appt_id"]) !== ""
        ? trim((string)$body["appt_id"])
        : null;
    }
    if (column_exists($pdo, "opd_visits", "uhid")) { $columns[] = "uhid"; $values[] = ":uhid"; $params[":uhid"] = $patient["uhid"]; }
    if (column_exists($pdo, "opd_visits", "patient_id")) { $columns[] = "patient_id"; $values[] = ":patient_id"; $params[":patient_id"] = $patient["patient_id"]; }
    if (column_exists($pdo, "opd_visits", "patient_name")) { $columns[] = "patient_name"; $values[] = ":patient_name"; $params[":patient_name"] = isset($body["patient_name"]) ? trim((string)$body["patient_name"]) : $patient["name"]; }
    if (column_exists($pdo, "opd_visits", "age")) { $columns[] = "age"; $values[] = ":age"; $params[":age"] = max(0, (int)($body["age"] ?? $patient["age"])); }
    if (column_exists($pdo, "opd_visits", "gender")) { $columns[] = "gender"; $values[] = ":gender"; $params[":gender"] = normalize_gender((string)($body["gender"] ?? $patient["gender"])); }
    if (column_exists($pdo, "opd_visits", "doctor_name")) { $columns[] = "doctor_name"; $values[] = ":doctor_name"; $params[":doctor_name"] = trim((string)$body["doctor_name"]); }
    $visitType = requested_visit_type($body);
    if (column_exists($pdo, "opd_visits", "visit_type")) {
      $columns[] = "visit_type";
      $values[] = ":visit_type";
      $params[":visit_type"] = $visitType;
    } else {
      $visitTypeCol = opd_visit_type_column($pdo);
      if ($visitTypeCol !== null) { $columns[] = $visitTypeCol; $values[] = ":visit_type"; $params[":visit_type"] = $visitType; }
    }
    if (column_exists($pdo, "opd_visits", "location")) { $columns[] = "location"; $values[] = ":location"; $params[":location"] = isset($body["location"]) ? trim((string)$body["location"]) : $patient["location"]; }
    if (column_exists($pdo, "opd_visits", "visit_date")) { $columns[] = "visit_date"; $values[] = ":visit_date"; $params[":visit_date"] = normalize_date((string)($body["visit_date"] ?? date("Y-m-d"))); }
    $tokenDate = isset($params[":visit_date"]) ? (string)$params[":visit_date"] : date("Y-m-d");
    $tokenDoctor = trim((string)($body["doctor_name"] ?? ""));
    $computedToken = next_token_no($pdo, $tokenDate, $tokenDoctor);
    if (column_exists($pdo, "opd_visits", "visit_time")) { $columns[] = "visit_time"; $values[] = ":visit_time"; $params[":visit_time"] = trim((string)$body["visit_time"]); }
    if (column_exists($pdo, "opd_visits", "token_no")) { $columns[] = "token_no"; $values[] = ":token_no"; $params[":token_no"] = $computedToken; }
    if (column_exists($pdo, "opd_visits", "status")) { $columns[] = "status"; $values[] = ":status"; $params[":status"] = normalize_status((string)($body["status"] ?? "Waiting")); }

    $pdo->beginTransaction();
    $sql = "INSERT INTO opd_visits (" . implode(", ", $columns) . ") VALUES (" . implode(", ", $values) . ")";
    $pdo->prepare($sql)->execute($params);

    $bill = create_bill_for_new_opd_visit(
      $pdo,
      $patient["uhid"],
      $opdId,
      trim((string)$body["doctor_name"]),
      isset($params[":visit_date"]) ? (string)$params[":visit_date"] : date("Y-m-d"),
      isset($params[":visit_time"]) ? (string)$params[":visit_time"] : ""
    );

    $pdo->commit();
    journal_activity($pdo, $patient["uhid"], "opd_visits", "CREATE", "opd_visits", $opdId);
    echo json_encode(["ok" => true, "id" => $opdId, "bill" => $bill]);
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    http_response_code(500);
    echo json_encode(["message" => "Failed to save OPD visit", "error" => $e->getMessage()]);
  }
  exit;
}

if ($method === "PUT") {
  try {
    ensure_opd_schema($pdo);
    $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
    if ($id === "") { http_response_code(400); echo json_encode(["message" => "Missing id"]); exit; }
    $idColumns = opd_id_columns($pdo);
    if (count($idColumns) === 0) { http_response_code(500); echo json_encode(["message" => "OPD visits identifier column not found."]); exit; }
    $body = read_json_body();
    $patient = resolve_patient($pdo, isset($body["uhid"]) ? $body["uhid"] : null, isset($body["patient_id"]) ? $body["patient_id"] : null);
    if (!$patient["ok"]) { http_response_code(400); echo json_encode(["message" => "UHID not found in Patients table."]); exit; }

    $setParts = [];
    $setValues = [];
    if (column_exists($pdo, "opd_visits", "uhid")) { $setParts[] = "uhid = ?"; $setValues[] = $patient["uhid"]; }
    if (column_exists($pdo, "opd_visits", "patient_id")) { $setParts[] = "patient_id = ?"; $setValues[] = $patient["patient_id"]; }
    if (column_exists($pdo, "opd_visits", "patient_name")) { $setParts[] = "patient_name = ?"; $setValues[] = isset($body["patient_name"]) ? trim((string)$body["patient_name"]) : $patient["name"]; }
    if (column_exists($pdo, "opd_visits", "age")) { $setParts[] = "age = ?"; $setValues[] = max(0, (int)($body["age"] ?? $patient["age"])); }
    if (column_exists($pdo, "opd_visits", "gender")) { $setParts[] = "gender = ?"; $setValues[] = normalize_gender((string)($body["gender"] ?? $patient["gender"])); }
    if (column_exists($pdo, "opd_visits", "doctor_name")) { $setParts[] = "doctor_name = ?"; $setValues[] = trim((string)($body["doctor_name"] ?? "")); }
    $visitType = requested_visit_type($body);
    if (column_exists($pdo, "opd_visits", "visit_type")) {
      $setParts[] = "visit_type = ?";
      $setValues[] = $visitType;
    } else {
      $visitTypeCol = opd_visit_type_column($pdo);
      if ($visitTypeCol !== null) { $setParts[] = "{$visitTypeCol} = ?"; $setValues[] = $visitType; }
    }
    if (column_exists($pdo, "opd_visits", "location")) { $setParts[] = "location = ?"; $setValues[] = isset($body["location"]) ? trim((string)$body["location"]) : $patient["location"]; }
    if (column_exists($pdo, "opd_visits", "visit_date")) { $setParts[] = "visit_date = ?"; $setValues[] = normalize_date((string)($body["visit_date"] ?? date("Y-m-d"))); }
    if (column_exists($pdo, "opd_visits", "visit_time")) { $setParts[] = "visit_time = ?"; $setValues[] = trim((string)($body["visit_time"] ?? "")); }
    if (column_exists($pdo, "opd_visits", "token_no")) { $setParts[] = "token_no = ?"; $setValues[] = isset($body["token_no"]) ? trim((string)$body["token_no"]) : ""; }
    if (column_exists($pdo, "opd_visits", "status")) { $setParts[] = "status = ?"; $setValues[] = normalize_status((string)($body["status"] ?? "Waiting")); }
    if (column_exists($pdo, "opd_visits", "updated_at")) { $setParts[] = "updated_at = CURRENT_TIMESTAMP"; }
    if (count($setParts) === 0) {
      http_response_code(400);
      echo json_encode(["message" => "No updatable OPD fields found."]);
      exit;
    }

    $whereParts = [];
    $idValues = [];
    foreach ($idColumns as $idx => $colName) {
      $whereParts[] = "{$colName} = ?";
      $idValues[] = $id;
    }
    $sql = "UPDATE opd_visits SET " . implode(", ", $setParts) . " WHERE (" . implode(" OR ", $whereParts) . ")";
    $stmt = $pdo->prepare($sql);
    $stmt->execute(array_merge($setValues, $idValues));
    if ((int)$stmt->rowCount() === 0) {
      http_response_code(404);
      echo json_encode(["message" => "OPD record not found for update"]);
      exit;
    }
    journal_activity($pdo, $patient["uhid"], "opd_visits", "UPDATE", "opd_visits", $id);
    echo json_encode(["ok" => true, "id" => $id]);
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => "Failed to update OPD visit", "error" => $e->getMessage()]);
  }
  exit;
}

if ($method === "DELETE") {
  try {
    ensure_opd_schema($pdo);
    $id = isset($_GET["id"]) ? trim((string)$_GET["id"]) : "";
    if ($id === "") { http_response_code(400); echo json_encode(["message" => "Missing id"]); exit; }
    $idColumns = opd_id_columns($pdo);
    if (count($idColumns) === 0) { http_response_code(500); echo json_encode(["message" => "OPD visits identifier column not found."]); exit; }
    $pdo->beginTransaction();
    delete_bill_for_opd_visit($pdo, $id);
    $whereParts = [];
    $idParams = [];
    foreach ($idColumns as $idx => $colName) {
      $ph = ":id_" . $idx;
      $whereParts[] = "{$colName} = {$ph}";
      $idParams[$ph] = $id;
    }
    $stmt = $pdo->prepare("DELETE FROM opd_visits WHERE (" . implode(" OR ", $whereParts) . ")");
    $stmt->execute($idParams);
    $pdo->commit();
    echo json_encode(["ok" => true, "id" => $id]);
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    http_response_code(500);
    echo json_encode(["message" => "Failed to delete OPD visit", "error" => $e->getMessage()]);
  }
  exit;
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
