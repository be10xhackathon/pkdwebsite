<?php
header("Content-Type: application/json");
require __DIR__ . "/db.php";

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
    $patientCode = isset($_GET["patient_code"]) ? trim((string)$_GET["patient_code"]) : "";
    $billId = isset($_GET["bill_id"]) ? (int)$_GET["bill_id"] : 0;

    $where = [];
    $params = [];
    if ($patientCode !== "") {
      $where[] = "bm.patient_code = :patient_code";
      $params[":patient_code"] = $patientCode;
    }
    if ($billId > 0) {
      $where[] = "bm.bill_id = :bill_id";
      $params[":bill_id"] = $billId;
    }
    $whereSql = count($where) ? ("WHERE " . implode(" AND ", $where)) : "";

    $stmt = $pdo->prepare(
      "SELECT
        bm.bill_id, bm.bill_no, bm.patient_code, bm.appointment_id, bm.opd_visit_id, bm.ipd_admission_id,
        bm.bill_date, bm.bill_type, bm.subtotal, bm.discount_amount, bm.taxable_amount, bm.tax_amount, bm.round_off,
        bm.total_amount, bm.paid_amount, bm.balance_amount, bm.payment_status, bm.payment_mode,
        bm.insurance_provider, bm.insurance_claim_no, bm.notes, bm.created_at, bm.updated_at,
        p.name AS patient_name
       FROM bills_master bm
       LEFT JOIN patients p ON p.patient_code = bm.patient_code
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
        qty, unit_price, discount_percent, discount_amount, tax_percent, tax_amount, line_total,
        item_status, performed_at, remarks
       FROM bills_detail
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
    $idFromQuery = isset($_GET["id"]) ? (int)$_GET["id"] : 0;
    if ($method === "PUT" && $idFromQuery <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing id"]);
      exit;
    }

    $body = read_json_body();
    $patientCode = to_nullable_text($body["patient_code"] ?? null);
    $detailsInput = isset($body["details"]) && is_array($body["details"]) ? $body["details"] : [];
    if (!$patientCode) {
      http_response_code(400);
      echo json_encode(["message" => "Patient code is required."]);
      exit;
    }
    if (!count($detailsInput)) {
      http_response_code(400);
      echo json_encode(["message" => "At least one bill item is required."]);
      exit;
    }

    $patientStmt = $pdo->prepare("SELECT patient_code FROM patients WHERE patient_code = ? LIMIT 1");
    $patientStmt->execute([$patientCode]);
    if (!$patientStmt->fetch(PDO::FETCH_ASSOC)) {
      http_response_code(400);
      echo json_encode(["message" => "Patient code not found in Patients table."]);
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

    $subtotal = 0.0;
    $detailDiscountAmount = 0.0;
    $taxAmount = 0.0;
    foreach ($details as $d) {
      $subtotal += ((float)$d["qty"] * (float)$d["unit_price"]);
      $detailDiscountAmount += (float)$d["discount_amount"];
      $taxAmount += (float)$d["tax_amount"];
    }
    $extraDiscountAmount = max(0.0, to_number($body["discount_amount"] ?? null, 0));
    $discountAmount = $detailDiscountAmount + $extraDiscountAmount;
    $taxableAmount = $subtotal - $discountAmount;
    $roundOff = to_number($body["round_off"] ?? null, 0);
    $totalAmount = $taxableAmount + $taxAmount + $roundOff;
    $paidAmount = max(0.0, to_number($body["paid_amount"] ?? null, 0));
    $balanceAmount = $totalAmount - $paidAmount;
    $paymentStatus = to_nullable_text($body["payment_status"] ?? null);
    if (!$paymentStatus) {
      $paymentStatus = $balanceAmount <= 0 ? "Paid" : ($paidAmount > 0 ? "Partially Paid" : "Unpaid");
    }

    $pdo->beginTransaction();

    if ($method === "POST") {
      $seqStmt = $pdo->query(
        "SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(bill_no, '-', -1) AS UNSIGNED)), 0) + 1 AS next_seq
         FROM bills_master
         WHERE bill_no LIKE CONCAT('BILL-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-%')"
      );
      $nextSeq = (int)($seqStmt->fetch(PDO::FETCH_ASSOC)["next_seq"] ?? 1);
      $billNo = "BILL-" . date("Ymd") . "-" . str_pad((string)$nextSeq, 4, "0", STR_PAD_LEFT);

      $insertMaster = $pdo->prepare(
        "INSERT INTO bills_master
        (bill_no, patient_code, appointment_id, opd_visit_id, ipd_admission_id, bill_date, bill_type,
         subtotal, discount_amount, taxable_amount, tax_amount, round_off, total_amount,
         paid_amount, balance_amount, payment_status, payment_mode, insurance_provider, insurance_claim_no, notes)
         VALUES
        (:bill_no, :patient_code, :appointment_id, :opd_visit_id, :ipd_admission_id, COALESCE(:bill_date, NOW()), :bill_type,
         :subtotal, :discount_amount, :taxable_amount, :tax_amount, :round_off, :total_amount,
         :paid_amount, :balance_amount, :payment_status, :payment_mode, :insurance_provider, :insurance_claim_no, :notes)"
      );
      $insertMaster->execute([
        ":bill_no" => $billNo,
        ":patient_code" => $patientCode,
        ":appointment_id" => to_nullable_text($body["appointment_id"] ?? null),
        ":opd_visit_id" => to_nullable_text($body["opd_visit_id"] ?? null),
        ":ipd_admission_id" => to_nullable_text($body["ipd_admission_id"] ?? null),
        ":bill_date" => to_nullable_text($body["bill_date"] ?? null),
        ":bill_type" => to_nullable_text($body["bill_type"] ?? null) ?? "OPD",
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
      ]);
      $billId = (int)$pdo->lastInsertId();
    } else {
      $billId = $idFromQuery;
      $existsStmt = $pdo->prepare("SELECT bill_id, bill_no FROM bills_master WHERE bill_id = ? LIMIT 1");
      $existsStmt->execute([$billId]);
      $existing = $existsStmt->fetch(PDO::FETCH_ASSOC);
      if (!$existing) {
        $pdo->rollBack();
        http_response_code(404);
        echo json_encode(["message" => "Bill not found."]);
        exit;
      }
      $billNo = (string)$existing["bill_no"];

      $updateMaster = $pdo->prepare(
        "UPDATE bills_master
         SET patient_code = :patient_code,
             appointment_id = :appointment_id,
             opd_visit_id = :opd_visit_id,
             ipd_admission_id = :ipd_admission_id,
             bill_date = COALESCE(:bill_date, bill_date),
             bill_type = :bill_type,
             subtotal = :subtotal,
             discount_amount = :discount_amount,
             taxable_amount = :taxable_amount,
             tax_amount = :tax_amount,
             round_off = :round_off,
             total_amount = :total_amount,
             paid_amount = :paid_amount,
             balance_amount = :balance_amount,
             payment_status = :payment_status,
             payment_mode = :payment_mode,
             insurance_provider = :insurance_provider,
             insurance_claim_no = :insurance_claim_no,
             notes = :notes
         WHERE bill_id = :bill_id"
      );
      $updateMaster->execute([
        ":bill_id" => $billId,
        ":patient_code" => $patientCode,
        ":appointment_id" => to_nullable_text($body["appointment_id"] ?? null),
        ":opd_visit_id" => to_nullable_text($body["opd_visit_id"] ?? null),
        ":ipd_admission_id" => to_nullable_text($body["ipd_admission_id"] ?? null),
        ":bill_date" => to_nullable_text($body["bill_date"] ?? null),
        ":bill_type" => to_nullable_text($body["bill_type"] ?? null) ?? "OPD",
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
      ]);

      $delStmt = $pdo->prepare("DELETE FROM bills_detail WHERE bill_id = ?");
      $delStmt->execute([$billId]);
    }

    $insertDetail = $pdo->prepare(
      "INSERT INTO bills_detail
      (bill_id, line_no, service_id, service_code, service_name, category, qty, unit_price,
       discount_percent, discount_amount, tax_percent, tax_amount, line_total, item_status, performed_at, remarks)
       VALUES
      (:bill_id, :line_no, :service_id, :service_code, :service_name, :category, :qty, :unit_price,
       :discount_percent, :discount_amount, :tax_percent, :tax_amount, :line_total, :item_status, :performed_at, :remarks)"
    );
    foreach ($details as $d) {
      $insertDetail->execute([
        ":bill_id" => $billId,
        ":line_no" => $d["line_no"],
        ":service_id" => $d["service_id"],
        ":service_code" => $d["service_code"],
        ":service_name" => $d["service_name"],
        ":category" => $d["category"],
        ":qty" => $d["qty"],
        ":unit_price" => $d["unit_price"],
        ":discount_percent" => $d["discount_percent"],
        ":discount_amount" => $d["discount_amount"],
        ":tax_percent" => $d["tax_percent"],
        ":tax_amount" => $d["tax_amount"],
        ":line_total" => $d["line_total"],
        ":item_status" => $d["item_status"],
        ":performed_at" => $d["performed_at"],
        ":remarks" => $d["remarks"],
      ]);
    }

    $pdo->commit();
    if ($method === "POST") {
      http_response_code(201);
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

http_response_code(405);
echo json_encode(["message" => "Method not allowed"]);
