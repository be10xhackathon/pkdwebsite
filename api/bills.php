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

function to_nullable_text($value): ?string {
  if (!isset($value)) return null;
  $text = trim((string)$value);
  return $text !== "" ? $text : null;
}

function to_number($value, float $fallback = 0.0): float {
  if (!isset($value) || $value === "") return $fallback;
  if (!is_numeric($value)) return $fallback;
  return (float)$value;
}

function to_int($value, int $fallback = 0): int {
  if (!isset($value) || $value === "") return $fallback;
  if (!is_numeric($value)) return $fallback;
  return (int)$value;
}

function column_exists(PDO $pdo, string $table, string $column): bool {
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

function normalize_bill_datetime($value): ?string {
  $text = to_nullable_text($value);
  if ($text === null) return null;

  $formats = [
    "Y-m-d h:i:s A",
    "Y-m-d H:i:s",
    "Y-m-d",
  ];

  foreach ($formats as $fmt) {
    $dt = DateTime::createFromFormat($fmt, $text);
    if ($dt instanceof DateTime) {
      return $dt->format("Y-m-d H:i:s");
    }
  }

  $ts = strtotime($text);
  if ($ts !== false) {
    return date("Y-m-d H:i:s", $ts);
  }

  return null;
}

function normalize_bill_type($value): string {
  $v = strtoupper(trim((string)$value));
  if ($v === "GENERAL" || $v === "MIXED") return "Other";
  $allowed = ["OPD", "IPD", "PROCEDURE", "LAB", "PHARMACY", "PACKAGE", "OTHER"];
  return in_array($v, $allowed, true) ? ($v === "OTHER" ? "Other" : $v) : "OPD";
}

function ensure_bills_master_columns(PDO $pdo, string $masterTable): void {
  if (!column_exists($pdo, $masterTable, "consultant")) {
    $pdo->exec("ALTER TABLE {$masterTable} ADD COLUMN consultant VARCHAR(191) NULL AFTER uhid");
  }
}

function resolve_consultant_for_patient(PDO $pdo, string $patientCode): ?string {
  $patientCode = trim($patientCode);
  if ($patientCode === "") return null;

  try {
    if (column_exists($pdo, "ipd_admissions", "uhid") && column_exists($pdo, "ipd_admissions", "treating_doctor")) {
      $ipdStmt = $pdo->prepare(
        "SELECT treating_doctor
         FROM ipd_admissions
         WHERE uhid = :uhid
           AND treating_doctor IS NOT NULL
           AND TRIM(treating_doctor) <> ''
         ORDER BY admission_date DESC
         LIMIT 1"
      );
      $ipdStmt->execute([":uhid" => $patientCode]);
      $ipdRow = $ipdStmt->fetch(PDO::FETCH_ASSOC);
      $doctor = to_nullable_text($ipdRow["treating_doctor"] ?? null);
      if ($doctor !== null) return $doctor;
    }
  } catch (Throwable $e) {
    // Ignore schema/state issues and try OPD fallback.
  }

  try {
    if (column_exists($pdo, "opd_visits", "uhid") && column_exists($pdo, "opd_visits", "doctor_name")) {
      $opdStmt = $pdo->prepare(
        "SELECT doctor_name
         FROM opd_visits
         WHERE uhid = :uhid
           AND doctor_name IS NOT NULL
           AND TRIM(doctor_name) <> ''
         ORDER BY visit_date DESC, visit_time DESC
         LIMIT 1"
      );
      $opdStmt->execute([":uhid" => $patientCode]);
      $opdRow = $opdStmt->fetch(PDO::FETCH_ASSOC);
      $doctor = to_nullable_text($opdRow["doctor_name"] ?? null);
      if ($doctor !== null) return $doctor;
    }
  } catch (Throwable $e) {
    // Ignore and return null.
  }

  return null;
}

function normalize_detail_lines(array $details): array {
  $normalized = [];
  foreach ($details as $idx => $line) {
    $qty = max(0.0, to_number($line["qty"] ?? null, 1));
    $unitPrice = max(0.0, to_number($line["unit_price"] ?? null, 0));
    $discountPercent = max(0.0, to_number($line["discount_percent"] ?? null, 0));
    $discountAmount = array_key_exists("discount_amount", $line)
      ? max(0.0, to_number($line["discount_amount"], 0))
      : (($qty * $unitPrice * $discountPercent) / 100.0);
    $taxPercent = max(0.0, to_number($line["tax_percent"] ?? null, 0));
    $taxable = max(0.0, ($qty * $unitPrice) - $discountAmount);
    $taxAmount = array_key_exists("tax_amount", $line)
      ? max(0.0, to_number($line["tax_amount"], 0))
      : (($taxable * $taxPercent) / 100.0);
    $lineTotal = $taxable + $taxAmount;
    $drAmount = max(0.0, to_number($line["dr_amount"] ?? null, 0));
    $drAmount = min($drAmount, $lineTotal);
    $nhAmount = max(0.0, to_number($line["nh_amount"] ?? null, $lineTotal - $drAmount));

    $normalized[] = [
      "line_no" => $idx + 1,
      "service_id" => to_int($line["service_id"] ?? null, 0),
      "service_code" => to_nullable_text($line["service_code"] ?? null) ?? "",
      "service_name" => to_nullable_text($line["service_name"] ?? null) ?? "",
      "category" => to_nullable_text($line["category"] ?? null),
      "qty" => $qty,
      "unit_price" => $unitPrice,
      "discount_percent" => $discountPercent,
      "discount_amount" => $discountAmount,
      "tax_percent" => $taxPercent,
      "tax_amount" => $taxAmount,
      "dr_amount" => $drAmount,
      "nh_amount" => $nhAmount,
      "line_total" => $lineTotal,
      "item_status" => to_nullable_text($line["item_status"] ?? null) ?? "Active",
      "performed_at" => to_nullable_text($line["performed_at"] ?? null),
      "remarks" => to_nullable_text($line["remarks"] ?? null),
    ];
  }
  return $normalized;
}

$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
  try {
    $masterTable = "bills_master";
    $detailTable = "bills_detail";
    if ((string)($_GET["action"] ?? "") === "ensure_consultant_column") {
      ensure_bills_master_columns($pdo, $masterTable);
      echo json_encode([
        "ok" => true,
        "has_consultant" => column_exists($pdo, $masterTable, "consultant"),
      ]);
      exit;
    }
    if ((string)($_GET["action"] ?? "") === "backfill_consultant") {
      ensure_bills_master_columns($pdo, $masterTable);
      $rows = $pdo->query("SELECT bill_id, uhid, consultant FROM {$masterTable}")->fetchAll(PDO::FETCH_ASSOC);
      $updated = 0;
      foreach ($rows as $r) {
        $billId = (int)($r["bill_id"] ?? 0);
        $patientCode = trim((string)($r["uhid"] ?? ""));
        $existing = to_nullable_text($r["consultant"] ?? null);
        if ($billId <= 0 || $patientCode === "" || $existing !== null) continue;
        $resolved = resolve_consultant_for_patient($pdo, $patientCode);
        if ($resolved === null) continue;
        $u = $pdo->prepare("UPDATE {$masterTable} SET consultant = :consultant WHERE bill_id = :bill_id");
        $u->execute([":consultant" => $resolved, ":bill_id" => $billId]);
        $updated += (int)$u->rowCount();
      }
      echo json_encode(["ok" => true, "rows_updated" => $updated]);
      exit;
    }
    if ((string)($_GET["action"] ?? "") === "resolve_consultant") {
      $patientCode = trim((string)($_GET["uhid"] ?? ""));
      $resolved = resolve_consultant_for_patient($pdo, $patientCode);
      echo json_encode(["ok" => true, "uhid" => $patientCode, "consultant" => $resolved]);
      exit;
    }
    ensure_bills_master_columns($pdo, $masterTable);
    $apptCol = column_exists($pdo, $masterTable, "appointment_id")
      ? "appointment_id"
      : (column_exists($pdo, $masterTable, "appt_id") ? "appt_id" : null);
    $consultantCol = column_exists($pdo, $masterTable, "consultant") ? "consultant" : null;
    $specialityCol = column_exists($pdo, $masterTable, "speciality") ? "speciality" : null;
    $opdCol = column_exists($pdo, $masterTable, "opd_visit_id")
      ? "opd_visit_id"
      : (column_exists($pdo, $masterTable, "opd_id") ? "opd_id" : null);
    $ipdCol = column_exists($pdo, $masterTable, "ipd_admission_id")
      ? "ipd_admission_id"
      : (column_exists($pdo, $masterTable, "ipd_id") ? "ipd_id" : null);
    $advanceCol = column_exists($pdo, $masterTable, "advance_amount")
      ? "advance_amount"
      : (column_exists($pdo, $masterTable, "advance_payment") ? "advance_payment" : null);
    $drTotalCol = column_exists($pdo, $masterTable, "dr_toal")
      ? "dr_toal"
      : (column_exists($pdo, $masterTable, "dr_total") ? "dr_total" : null);
    $nhTotalCol = column_exists($pdo, $masterTable, "nh_total")
      ? "nh_total"
      : null;
    $legacyPatientCodeCol = column_exists($pdo, $masterTable, "patient_code") ? "patient_code" : null;
    $patientCodeExpr = $legacyPatientCodeCol
      ? "COALESCE(NULLIF(TRIM(bm.uhid), ''), NULLIF(TRIM(bm.{$legacyPatientCodeCol}), ''))"
      : "NULLIF(TRIM(bm.uhid), '')";

    $patientCode = isset($_GET["uhid"]) ? trim((string)$_GET["uhid"]) : "";
    $billId = isset($_GET["bill_id"]) ? (int)$_GET["bill_id"] : 0;

    $where = [];
    $params = [];
    if ($patientCode !== "") {
      $where[] = "{$patientCodeExpr} = :uhid";
      $params[":uhid"] = $patientCode;
    }
    if ($billId > 0) {
      $where[] = "bm.bill_id = :bill_id";
      $params[":bill_id"] = $billId;
    }
    $whereSql = count($where) ? ("WHERE " . implode(" AND ", $where)) : "";

    $stmt = $pdo->prepare(
      "SELECT
        bm.bill_id, bm.bill_no, {$patientCodeExpr} AS uhid,
        " . ($consultantCol ? "bm.{$consultantCol} AS consultant" : "NULL AS consultant") . ",
        " . ($specialityCol ? "bm.{$specialityCol} AS speciality" : "NULL AS speciality") . ",
        " . ($apptCol ? "bm.{$apptCol} AS appointment_id" : "NULL AS appointment_id") . ",
        " . ($opdCol ? "bm.{$opdCol} AS opd_visit_id" : "NULL AS opd_visit_id") . ",
        " . ($ipdCol ? "bm.{$ipdCol} AS ipd_admission_id" : "NULL AS ipd_admission_id") . ",
        bm.bill_date, bm.bill_type, bm.subtotal, bm.discount_amount, bm.taxable_amount, bm.tax_amount, bm.round_off,
        bm.total_amount, bm.paid_amount, bm.balance_amount, bm.payment_status, bm.payment_mode,
        " . ($advanceCol ? "bm.{$advanceCol} AS advance_payment" : "0 AS advance_payment") . ",
        " . ($drTotalCol ? "bm.{$drTotalCol} AS dr_total" : "0 AS dr_total") . ",
        " . ($nhTotalCol ? "bm.{$nhTotalCol} AS nh_total" : "0 AS nh_total") . ",
        bm.insurance_provider, bm.insurance_claim_no, bm.notes, bm.created_at, bm.updated_at,
        p.name AS patient_name
       FROM {$masterTable} bm
       LEFT JOIN patients p ON p.uhid = {$patientCodeExpr}
       $whereSql
       ORDER BY bm.bill_date DESC, bm.bill_id DESC"
    );
    $stmt->execute($params);
    $masters = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if (!$masters) {
      echo json_encode([]);
      exit;
    }

    $billIds = array_map(fn($row) => (int)$row["bill_id"], $masters);
    $placeholders = implode(",", array_fill(0, count($billIds), "?"));
    $detailStmt = $pdo->prepare(
      "SELECT
        bill_detail_id, bill_id, line_no, service_id, service_code, service_name, category,
        qty, unit_price,
        " . (column_exists($pdo, $detailTable, "discount_percent") ? "discount_percent" : "0 AS discount_percent") . ",
        discount_amount,
        " . (column_exists($pdo, $detailTable, "tax_percent") ? "tax_percent" : (column_exists($pdo, $detailTable, "GST") ? "GST AS tax_percent" : "0 AS tax_percent")) . ",
        " . (column_exists($pdo, $detailTable, "tax_amount") ? "tax_amount" : "0 AS tax_amount") . ",
        " . (column_exists($pdo, $detailTable, "dr_amount") ? "dr_amount" : "0 AS dr_amount") . ",
        " . (column_exists($pdo, $detailTable, "nh_amount") ? "nh_amount" : "0 AS nh_amount") . ",
        line_total,
        " . (column_exists($pdo, $detailTable, "item_status") ? "item_status" : "'Active' AS item_status") . ",
        performed_at, remarks
       FROM {$detailTable}
       WHERE bill_id IN ($placeholders)
       ORDER BY bill_id DESC, line_no ASC"
    );
    $detailStmt->execute($billIds);
    $details = $detailStmt->fetchAll(PDO::FETCH_ASSOC);

    $detailMap = [];
    foreach ($details as $d) {
      $id = (int)$d["bill_id"];
      if (!isset($detailMap[$id])) $detailMap[$id] = [];
      $detailMap[$id][] = $d;
    }

    foreach ($masters as &$m) {
      $id = (int)$m["bill_id"];
      $m["details"] = $detailMap[$id] ?? [];
    }
    unset($m);

    echo json_encode($masters);
    exit;
  } catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "POST" || $method === "PUT") {
  try {
    $masterTable = "bills_master";
    $detailTable = "bills_detail";
    ensure_bills_master_columns($pdo, $masterTable);
    $apptCol = column_exists($pdo, $masterTable, "appointment_id")
      ? "appointment_id"
      : (column_exists($pdo, $masterTable, "appt_id") ? "appt_id" : null);
    $consultantCol = column_exists($pdo, $masterTable, "consultant") ? "consultant" : null;
    $specialityCol = column_exists($pdo, $masterTable, "speciality") ? "speciality" : null;
    $opdCol = column_exists($pdo, $masterTable, "opd_visit_id")
      ? "opd_visit_id"
      : (column_exists($pdo, $masterTable, "opd_id") ? "opd_id" : null);
    $ipdCol = column_exists($pdo, $masterTable, "ipd_admission_id")
      ? "ipd_admission_id"
      : (column_exists($pdo, $masterTable, "ipd_id") ? "ipd_id" : null);
    $advanceCol = column_exists($pdo, $masterTable, "advance_amount")
      ? "advance_amount"
      : (column_exists($pdo, $masterTable, "advance_payment") ? "advance_payment" : null);
    $drTotalCol = column_exists($pdo, $masterTable, "dr_toal")
      ? "dr_toal"
      : (column_exists($pdo, $masterTable, "dr_total") ? "dr_total" : null);
    $nhTotalCol = column_exists($pdo, $masterTable, "nh_total")
      ? "nh_total"
      : null;

    $idFromQuery = isset($_GET["id"]) ? (int)$_GET["id"] : 0;
    if ($method === "PUT" && $idFromQuery <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $body = read_json_body();
    $patientCode = to_nullable_text($body["uhid"] ?? null);
    $detailsInput = isset($body["details"]) && is_array($body["details"]) ? $body["details"] : [];
    if (!$patientCode) {
      http_response_code(400);
      echo json_encode(["message" => "UHID is required."]);
      exit;
    }
    if (!count($detailsInput)) {
      http_response_code(400);
      echo json_encode(["message" => "At least one bill item is required."]);
      exit;
    }

    $patientStmt = $pdo->prepare("SELECT uhid FROM patients WHERE uhid = ? LIMIT 1");
    $patientStmt->execute([$patientCode]);
    if (!$patientStmt->fetch(PDO::FETCH_ASSOC)) {
      http_response_code(400);
      echo json_encode(["message" => "UHID not found in Patients table."]);
      exit;
    }

    $details = normalize_detail_lines($detailsInput);
    foreach ($details as $d) {
      if ((int)$d["service_id"] <= 0) {
        http_response_code(400);
        echo json_encode(["message" => "Each bill item must include a valid service_id."]);
        exit;
      }
    }

    $grossSubtotal = 0.0;
    $detailDiscountAmount = 0.0;
    $taxAmount = 0.0;
    foreach ($details as $d) {
      $grossSubtotal += ((float)$d["qty"] * (float)$d["unit_price"]);
      $detailDiscountAmount += (float)$d["discount_amount"];
      $taxAmount += (float)$d["tax_amount"];
    }
    // Subtotal should be SUM(qty * unit_price) - item-level discount.
    $subtotal = $grossSubtotal - $detailDiscountAmount;
    $extraDiscountAmount = max(0.0, to_number($body["discount_amount"] ?? null, 0));
    // Store only bill-level discount in bills_master.discount_amount.
    $discountAmount = $extraDiscountAmount;
    // Taxable amount should apply only bill-level discount on top of subtotal.
    $taxableAmount = $subtotal - $extraDiscountAmount;
    $roundOff = to_number($body["round_off"] ?? null, 0);
    $totalAmount = $taxableAmount + $taxAmount + $roundOff;
    $paidAmount = max(0.0, to_number($body["paid_amount"] ?? null, 0));
    $advanceRaw = $body["advance_amount"] ?? ($body["advance_payment"] ?? null);
    $advancePayment = max(0.0, to_number($advanceRaw, 0));
    $drTotal = max(0.0, to_number(($body["dr_total"] ?? ($body["dr_toal"] ?? null)), 0));
    $nhTotal = max(0.0, to_number(($body["nh_total"] ?? null), 0));
    $balanceAmount = $totalAmount - $paidAmount - $advancePayment;
    $paymentStatus = to_nullable_text($body["payment_status"] ?? null);
    if (!$paymentStatus) {
      $paymentStatus = $balanceAmount <= 0 ? "Paid" : ($paidAmount > 0 ? "Partially Paid" : "Unpaid");
    }

    $consultantValue = to_nullable_text($body["consultant"] ?? null);
    if ($consultantValue === null) {
      $consultantValue = resolve_consultant_for_patient($pdo, $patientCode);
    }

    $pdo->beginTransaction();

    if ($method === "POST") {
      $prefix = "PKD/" . date("Ym") . "/";
      $seqStmt = $pdo->query(
         "SELECT COALESCE(MAX(CAST(SUBSTRING(bill_no, " . (strlen("PKD/YYYYMM/") + 1) . ") AS UNSIGNED)), 1000) + 1 AS next_seq
         FROM {$masterTable}
         WHERE bill_no LIKE CONCAT('{$prefix}', '%')"
      );
      $nextSeq = (int)($seqStmt->fetch(PDO::FETCH_ASSOC)["next_seq"] ?? 1001);
      $billNo = $prefix . str_pad((string)$nextSeq, 4, "0", STR_PAD_LEFT);

      $masterCols = [
        "bill_no",
        "uhid",
        "bill_date",
        "bill_type",
        "subtotal",
        "discount_amount",
        "taxable_amount",
        "tax_amount",
        "round_off",
        "total_amount",
        "paid_amount",
        "balance_amount",
        "payment_status",
        "payment_mode",
        "insurance_provider",
        "insurance_claim_no",
        "notes",
      ];
      $masterVals = [
        ":bill_no",
        ":uhid",
        "COALESCE(:bill_date, NOW())",
        ":bill_type",
        ":subtotal",
        ":discount_amount",
        ":taxable_amount",
        ":tax_amount",
        ":round_off",
        ":total_amount",
        ":paid_amount",
        ":balance_amount",
        ":payment_status",
        ":payment_mode",
        ":insurance_provider",
        ":insurance_claim_no",
        ":notes",
      ];
      if ($apptCol) {
        $masterCols[] = $apptCol;
        $masterVals[] = ":appt_link";
      }
      if ($consultantCol) {
        $masterCols[] = $consultantCol;
        $masterVals[] = ":consultant";
      }
      if ($specialityCol) {
        $masterCols[] = $specialityCol;
        $masterVals[] = ":speciality";
      }
      if ($opdCol) {
        $masterCols[] = $opdCol;
        $masterVals[] = ":opd_link";
      }
      if ($ipdCol) {
        $masterCols[] = $ipdCol;
        $masterVals[] = ":ipd_link";
      }
      if ($advanceCol) {
        $masterCols[] = $advanceCol;
        $masterVals[] = ":advance_payment";
      }
      if ($drTotalCol) {
        $masterCols[] = $drTotalCol;
        $masterVals[] = ":dr_total";
      }
      if ($nhTotalCol) {
        $masterCols[] = $nhTotalCol;
        $masterVals[] = ":nh_total";
      }

      $insertMaster = $pdo->prepare(
        "INSERT INTO {$masterTable}
        (" . implode(", ", $masterCols) . ")
         VALUES
        (" . implode(", ", $masterVals) . ")"
      );
      $insertParams = [
        ":bill_no" => $billNo,
        ":uhid" => $patientCode,
        ":bill_date" => normalize_bill_datetime($body["bill_date"] ?? null),
        ":bill_type" => normalize_bill_type($body["bill_type"] ?? null),
        ":subtotal" => $subtotal,
        ":discount_amount" => $discountAmount,
        ":taxable_amount" => $taxableAmount,
        ":tax_amount" => $taxAmount,
        ":round_off" => $roundOff,
        ":total_amount" => $totalAmount,
        ":paid_amount" => $paidAmount,
        ":balance_amount" => $balanceAmount,
        ":payment_status" => $paymentStatus,
        ":payment_mode" => to_nullable_text($body["payment_mode"] ?? null),
        ":insurance_provider" => to_nullable_text($body["insurance_provider"] ?? null),
        ":insurance_claim_no" => to_nullable_text($body["insurance_claim_no"] ?? null),
        ":notes" => to_nullable_text($body["notes"] ?? null),
      ];
      if ($advanceCol) $insertParams[":advance_payment"] = $advancePayment;
      if ($drTotalCol) $insertParams[":dr_total"] = $drTotal;
      if ($nhTotalCol) $insertParams[":nh_total"] = $nhTotal;
      if ($apptCol) $insertParams[":appt_link"] = to_nullable_text($body["appointment_id"] ?? null);
      if ($consultantCol) $insertParams[":consultant"] = $consultantValue;
      if ($specialityCol) $insertParams[":speciality"] = to_nullable_text($body["speciality"] ?? null);
      if ($opdCol) $insertParams[":opd_link"] = to_nullable_text($body["opd_visit_id"] ?? null);
      if ($ipdCol) $insertParams[":ipd_link"] = to_nullable_text($body["ipd_admission_id"] ?? null);
      $insertMaster->execute($insertParams);
      $billId = (int)$pdo->lastInsertId();
    } else {
      $billId = $idFromQuery;
      $existsStmt = $pdo->prepare("SELECT bill_id, bill_no FROM {$masterTable} WHERE bill_id = ? LIMIT 1");
      $existsStmt->execute([$billId]);
      $existing = $existsStmt->fetch(PDO::FETCH_ASSOC);
      if (!$existing) {
        $pdo->rollBack();
        http_response_code(404);
        echo json_encode(["message" => "Bill not found."]);
        exit;
      }
      $billNo = (string)$existing["bill_no"];

      $setParts = [
        "uhid = :uhid",
        "bill_date = COALESCE(:bill_date, bill_date)",
        "bill_type = :bill_type",
        "subtotal = :subtotal",
        "discount_amount = :discount_amount",
        "taxable_amount = :taxable_amount",
        "tax_amount = :tax_amount",
        "round_off = :round_off",
        "total_amount = :total_amount",
        "paid_amount = :paid_amount",
        "balance_amount = :balance_amount",
        "payment_status = :payment_status",
        "payment_mode = :payment_mode",
        "insurance_provider = :insurance_provider",
        "insurance_claim_no = :insurance_claim_no",
        "notes = :notes",
      ];
      if ($apptCol) $setParts[] = "{$apptCol} = :appt_link";
      if ($consultantCol) $setParts[] = "{$consultantCol} = :consultant";
      if ($specialityCol) $setParts[] = "{$specialityCol} = :speciality";
      if ($opdCol) $setParts[] = "{$opdCol} = :opd_link";
      if ($ipdCol) $setParts[] = "{$ipdCol} = :ipd_link";
      if ($advanceCol && $advancePayment > 0) $setParts[] = "{$advanceCol} = :advance_payment";
      if ($drTotalCol) $setParts[] = "{$drTotalCol} = :dr_total";
      if ($nhTotalCol) $setParts[] = "{$nhTotalCol} = :nh_total";

      $updateMaster = $pdo->prepare(
        "UPDATE {$masterTable}
         SET " . implode(", ", $setParts) . "
         WHERE bill_id = :bill_id"
      );
      $updateParams = [
        ":bill_id" => $billId,
        ":uhid" => $patientCode,
        ":bill_date" => normalize_bill_datetime($body["bill_date"] ?? null),
        ":bill_type" => normalize_bill_type($body["bill_type"] ?? null),
        ":subtotal" => $subtotal,
        ":discount_amount" => $discountAmount,
        ":taxable_amount" => $taxableAmount,
        ":tax_amount" => $taxAmount,
        ":round_off" => $roundOff,
        ":total_amount" => $totalAmount,
        ":paid_amount" => $paidAmount,
        ":balance_amount" => $balanceAmount,
        ":payment_status" => $paymentStatus,
        ":payment_mode" => to_nullable_text($body["payment_mode"] ?? null),
        ":insurance_provider" => to_nullable_text($body["insurance_provider"] ?? null),
        ":insurance_claim_no" => to_nullable_text($body["insurance_claim_no"] ?? null),
        ":notes" => to_nullable_text($body["notes"] ?? null),
      ];
      if ($advanceCol && $advancePayment > 0) $updateParams[":advance_payment"] = $advancePayment;
      if ($drTotalCol) $updateParams[":dr_total"] = $drTotal;
      if ($nhTotalCol) $updateParams[":nh_total"] = $nhTotal;
      if ($apptCol) $updateParams[":appt_link"] = to_nullable_text($body["appointment_id"] ?? null);
      if ($consultantCol) $updateParams[":consultant"] = $consultantValue;
      if ($specialityCol) $updateParams[":speciality"] = to_nullable_text($body["speciality"] ?? null);
      if ($opdCol) $updateParams[":opd_link"] = to_nullable_text($body["opd_visit_id"] ?? null);
      if ($ipdCol) $updateParams[":ipd_link"] = to_nullable_text($body["ipd_admission_id"] ?? null);
      $updateMaster->execute($updateParams);

      $delStmt = $pdo->prepare("DELETE FROM {$detailTable} WHERE bill_id = ?");
      $delStmt->execute([$billId]);
    }

    $detailCols = ["bill_id", "line_no", "service_id", "service_code", "service_name", "category", "qty", "unit_price", "discount_amount", "line_total", "performed_at", "remarks"];
    $detailVals = [":bill_id", ":line_no", ":service_id", ":service_code", ":service_name", ":category", ":qty", ":unit_price", ":discount_amount", ":line_total", ":performed_at", ":remarks"];
    if (column_exists($pdo, $detailTable, "discount_percent")) { $detailCols[] = "discount_percent"; $detailVals[] = ":discount_percent"; }
    if (column_exists($pdo, $detailTable, "tax_percent")) { $detailCols[] = "tax_percent"; $detailVals[] = ":tax_percent"; }
    if (column_exists($pdo, $detailTable, "tax_amount")) { $detailCols[] = "tax_amount"; $detailVals[] = ":tax_amount"; }
    if (column_exists($pdo, $detailTable, "dr_amount")) { $detailCols[] = "dr_amount"; $detailVals[] = ":dr_amount"; }
    if (column_exists($pdo, $detailTable, "nh_amount")) { $detailCols[] = "nh_amount"; $detailVals[] = ":nh_amount"; }
    if (column_exists($pdo, $detailTable, "GST")) { $detailCols[] = "GST"; $detailVals[] = ":gst"; }
    if (column_exists($pdo, $detailTable, "item_status")) { $detailCols[] = "item_status"; $detailVals[] = ":item_status"; }
    $insertDetail = $pdo->prepare(
      "INSERT INTO {$detailTable}
      (" . implode(", ", $detailCols) . ")
       VALUES
      (" . implode(", ", $detailVals) . ")"
    );
    foreach ($details as $d) {
      $detailParams = [
        ":bill_id" => $billId,
        ":line_no" => $d["line_no"],
        ":service_id" => $d["service_id"],
        ":service_code" => $d["service_code"],
        ":service_name" => $d["service_name"],
        ":category" => $d["category"],
        ":qty" => $d["qty"],
        ":unit_price" => $d["unit_price"],
        ":discount_amount" => $d["discount_amount"],
        ":line_total" => $d["line_total"],
        ":performed_at" => $d["performed_at"],
        ":remarks" => $d["remarks"],
      ];
      if (column_exists($pdo, $detailTable, "discount_percent")) $detailParams[":discount_percent"] = $d["discount_percent"];
      if (column_exists($pdo, $detailTable, "tax_percent")) $detailParams[":tax_percent"] = $d["tax_percent"];
      if (column_exists($pdo, $detailTable, "tax_amount")) $detailParams[":tax_amount"] = $d["tax_amount"];
      if (column_exists($pdo, $detailTable, "dr_amount")) $detailParams[":dr_amount"] = $d["dr_amount"];
      if (column_exists($pdo, $detailTable, "nh_amount")) $detailParams[":nh_amount"] = $d["nh_amount"];
      if (column_exists($pdo, $detailTable, "GST")) $detailParams[":gst"] = $d["tax_percent"];
      if (column_exists($pdo, $detailTable, "item_status")) $detailParams[":item_status"] = $d["item_status"];
      $insertDetail->execute($detailParams);
    }

    $pdo->commit();
    if ($method === "POST") {
      journal_activity(
        $pdo,
        $patientCode,
        "billing",
        "CREATE_BILL",
        $masterTable,
        (string)$billId,
        [
          "bill_no" => $billNo,
          "bill_type" => $body["bill_type"] ?? "OPD",
          "total_amount" => $totalAmount,
          "payment_status" => $paymentStatus,
          "line_count" => count($details),
        ]
      );
      http_response_code(201);
    } else {
      journal_activity(
        $pdo,
        $patientCode,
        "billing",
        "UPDATE_BILL",
        $masterTable,
        (string)$billId,
        [
          "bill_no" => $billNo,
          "bill_type" => $body["bill_type"] ?? "OPD",
          "total_amount" => $totalAmount,
          "payment_status" => $paymentStatus,
          "line_count" => count($details),
        ]
      );
    }
    echo json_encode(["ok" => true, "bill_id" => $billId, "bill_no" => $billNo]);
    exit;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) {
      $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

if ($method === "DELETE") {
  try {
    $masterTable = "bills_master";
    $detailTable = "bills_detail";
    $id = isset($_GET["id"]) ? (int)$_GET["id"] : 0;
    if ($id <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $existsStmt = $pdo->prepare("SELECT bill_id, bill_no, uhid FROM {$masterTable} WHERE bill_id = ? LIMIT 1");
    $existsStmt->execute([$id]);
    $existing = $existsStmt->fetch(PDO::FETCH_ASSOC);
    if (!$existing) {
      http_response_code(404);
      echo json_encode(["message" => "Bill not found."]);
      exit;
    }

    $billNo = (string)($existing["bill_no"] ?? "");
    $patientCode = to_nullable_text($existing["uhid"] ?? null);

    $pdo->beginTransaction();
    $delDetail = $pdo->prepare("DELETE FROM {$detailTable} WHERE bill_id = ?");
    $delDetail->execute([$id]);
    $delMaster = $pdo->prepare("DELETE FROM {$masterTable} WHERE bill_id = ?");
    $delMaster->execute([$id]);
    $pdo->commit();

    if ($patientCode !== null) {
      journal_activity(
        $pdo,
        $patientCode,
        "billing",
        "DELETE_BILL",
        $masterTable,
        (string)$id,
        ["bill_no" => $billNo]
      );
    }

    echo json_encode(["ok" => true, "bill_id" => $id, "bill_no" => $billNo]);
    exit;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) {
      $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(["message" => $e->getMessage()]);
    exit;
  }
}

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
exit;
