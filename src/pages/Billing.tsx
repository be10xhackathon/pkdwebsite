import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { nowInIST, todayISOInIST } from "@/lib/datetime";

interface PatientRow {
  id: string;
  patient_code: string;
  name: string;
  age: number;
  gender: string;
  mobile: string;
  location: string;
  status: string;
  registered_date: string;
}

interface ServiceRow {
  service_id: number;
  service_code: string;
  service_name: string;
  category: string;
  fee_amount: string | number;
  gst?: string | number;
}

type BillLine = {
  line_no: number;
  service_id: number;
  service_code: string;
  service_name: string;
  category: string;
  description: string;
  qty: number;
  unit_price: number;
  gst: number;
  discount_amount: number;
  amount: number;
};

type BillDetailRow = {
  bill_detail_id: number;
  bill_id: number;
  line_no: number;
  service_id: number;
  service_code: string;
  service_name: string;
  category: string | null;
  qty: string | number;
  unit_price: string | number;
  discount_percent?: string | number;
  discount_amount?: string | number;
  tax_percent?: string | number;
  tax_amount?: string | number;
  line_total: string | number;
  item_status?: string;
  performed_at?: string | null;
  remarks?: string | null;
};

type BillMasterRow = {
  bill_id: number;
  bill_no: string;
  patient_code: string;
  patient_name?: string;
  consultant?: string | null;
  appointment_id?: string | null;
  opd_visit_id?: string | null;
  ipd_admission_id?: string | null;
  bill_type: string;
  bill_date: string;
  discount_amount?: string | number;
  paid_amount?: string | number;
  payment_mode?: string | null;
  notes?: string | null;
  subtotal: string | number;
  total_amount: string | number;
  balance_amount: string | number;
  payment_status: string;
  details: BillDetailRow[];
};

type LoadIssue = {
  source: string;
  message: string;
};

const toDateOnly = (value?: string) => {
  if (!value) return "";
  const m = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : "";
};

const money = (value: number) =>
  `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const dayDiffInclusive = (startText?: string, endText?: string) => {
  const start = toDateOnly(startText);
  const end = toDateOnly(endText) || todayISOInIST();
  if (!start || !end) return 1;
  const startDate = new Date(`${start}T00:00:00`);
  const endDate = new Date(`${end}T00:00:00`);
  const ms = endDate.getTime() - startDate.getTime();
  const days = Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, days);
};

const findRate = (services: ServiceRow[], predicate: (s: ServiceRow) => boolean, fallback = 0) => {
  const matched = services.find(predicate);
  if (!matched) return fallback;
  const numeric = Number(matched.fee_amount);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const findService = (services: ServiceRow[], predicate: (s: ServiceRow) => boolean) => services.find(predicate);

const normalizeBillType = (value?: string) => {
  const v = String(value || "").trim().toUpperCase();
  if (v === "IPD") return "IPD";
  if (v === "OTHER" || v === "OTHERS" || v === "GENERAL" || v === "MIXED") return "Other";
  return "OPD";
};

const resolvePatientCodeFromLookup = (value: string, options: PatientRow[]): string => {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const typed = raw.toLowerCase();

  const exact = options.find((p) => {
    const label = `${p.name} - ${p.patient_code}`.toLowerCase();
    return label === typed || p.patient_code.toLowerCase() === typed || p.name.toLowerCase() === typed;
  });
  if (exact) return exact.patient_code;

  const dashIndex = raw.lastIndexOf("-");
  if (dashIndex >= 0) {
    const maybeCode = raw.slice(dashIndex + 1).trim();
    const byCode = options.find((p) => p.patient_code.toLowerCase() === maybeCode.toLowerCase());
    if (byCode) return byCode.patient_code;
  }
  return "";
};

const computeLineTotal = (qty: number, unitPrice: number, gst: number, discountAmount: number) => {
  const safeQty = Number.isFinite(qty) ? Math.max(0, Math.trunc(qty)) : 0;
  const safePrice = Number.isFinite(unitPrice) ? Math.max(0, unitPrice) : 0;
  const safeDiscount = Number.isFinite(discountAmount) ? Math.max(0, discountAmount) : 0;
  const safeGst = Number.isFinite(gst) ? Math.max(0, Math.trunc(gst)) : 0;
  const taxable = Math.max(0, safeQty * safePrice - safeDiscount);
  return taxable + ((taxable * safeGst) / 100);
};

const Billing = () => {
  const location = useLocation();
  const queryPatientCode = new URLSearchParams(location.search).get("patient_code") || "";

  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [savedBills, setSavedBills] = useState<BillMasterRow[]>([]);
  const [billsLoading, setBillsLoading] = useState(false);
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [billingLines, setBillingLines] = useState<BillLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadIssues, setLoadIssues] = useState<LoadIssue[]>([]);
  const [patientLookup, setPatientLookup] = useState(queryPatientCode);
  const [selectedPatientCode, setSelectedPatientCode] = useState(queryPatientCode);
  const [billDate, setBillDate] = useState(todayISOInIST());
  const [billType, setBillType] = useState("OPD");
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [consultantName, setConsultantName] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [extraDiscount, setExtraDiscount] = useState("0");
  const [billNotes, setBillNotes] = useState("");
  const detailDescriptionRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const sources = [
          { key: "patients", path: "/patients" },
          { key: "services", path: "/services" },
        ] as const;
        const settled = await Promise.allSettled(sources.map((s) => apiGet<any[]>(s.path)));

        const issues: LoadIssue[] = [];
        const getData = (index: number) => {
          const result = settled[index];
          if (result.status === "fulfilled") {
            const value = result.value as any;
            if (Array.isArray(value)) return value;
            if (value && Array.isArray(value.rows)) return value.rows;
            issues.push({
              source: sources[index].key,
              message: "Invalid API response shape (expected array)",
            });
            return [];
          }
          issues.push({
            source: sources[index].key,
            message: result.reason?.message || "Request failed",
          });
          return [];
        };

        const patientsResp = getData(0) as PatientRow[];
        const servicesResp = getData(1) as ServiceRow[];

        setPatients(patientsResp);
        setServices(servicesResp);
        setLoadIssues(issues);

        if (queryPatientCode) {
          const matched = patientsResp.find((p) => p.patient_code === queryPatientCode);
          if (matched) {
            setSelectedPatientCode(matched.patient_code);
            setPatientLookup(`${matched.name} - ${matched.patient_code}`);
          }
        }

        if (issues.length) {
          toast({
            title: "Billing loaded with partial data",
            description: issues.map((i) => `${i.source}: ${i.message}`).join(" | "),
            variant: "destructive",
          });
        }
      } catch (error: any) {
        setLoadIssues([{ source: "billing", message: error?.message || "Unknown error" }]);
        toast({
          title: "Failed to load billing data",
          description: error?.message || "Check DB/API setup for billing sources.",
          variant: "destructive",
        });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [queryPatientCode]);

  useEffect(() => {
    const loadBills = async () => {
      // Clear previous patient's bill state immediately so details refresh on patient switch.
      setSavedBills([]);
      setSelectedBillId(null);
      if (!selectedPatientCode) {
        setBillsLoading(false);
        return;
      }
      try {
        setBillsLoading(true);
        const rows = await apiGet<BillMasterRow[]>(`/bills?patient_code=${encodeURIComponent(selectedPatientCode)}`);
        const safeRows = Array.isArray(rows) ? rows : [];
        setSavedBills(safeRows);
        setSelectedBillId((safeRows.length ? safeRows[0].bill_id : null) ?? null);
      } catch {
        setSavedBills([]);
        setSelectedBillId(null);
      } finally {
        setBillsLoading(false);
      }
    };
    void loadBills();
  }, [selectedPatientCode]);

  const patientOptions = useMemo(
    () => patients.filter((p) => p.patient_code && p.name).sort((a, b) => (a.name || "").localeCompare(b.name || "")),
    [patients]
  );

  const selectedPatient = useMemo(
    () => patientOptions.find((p) => p.patient_code === selectedPatientCode),
    [patientOptions, selectedPatientCode]
  );

  const selectedBill = useMemo(
    () => savedBills.find((b) => b.bill_id === selectedBillId) || savedBills[0] || null,
    [savedBills, selectedBillId]
  );

  useEffect(() => {
    if (billsLoading) {
      setBillingLines([]);
      return;
    }
    if (!selectedBill?.details?.length) {
      setBillingLines([]);
      return;
    }
    const lines: BillLine[] = selectedBill.details.map((d) => {
      const qty = Number(d.qty || 0) || 0;
      const unitPrice = Number(d.unit_price || 0) || 0;
      const gst = Number(d.tax_percent || 0) || 0;
      const discount = Number(d.discount_amount || 0) || 0;
      return {
        line_no: Number(d.line_no || 0),
        service_id: Number(d.service_id || 0),
        service_code: String(d.service_code || ""),
        service_name: String(d.service_name || ""),
        category: String(d.category || ""),
        description: String(d.service_name || d.remarks || "Service Charge"),
        qty,
        unit_price: unitPrice,
        gst,
        discount_amount: discount,
        amount: Number(d.line_total || computeLineTotal(qty, unitPrice, gst, discount)),
      };
    });
    setBillingLines(lines);
  }, [billsLoading, selectedBill]);

  const updateLine = (index: number, patch: Partial<BillLine>) => {
    setBillingLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const next: BillLine = { ...line, ...patch };
        next.qty = Math.max(0, Math.trunc(Number(next.qty || 0)));
        next.gst = Math.max(0, Math.trunc(Number(next.gst || 0)));
        const amount = computeLineTotal(next.qty, next.unit_price, next.gst, next.discount_amount);
        return { ...next, amount };
      })
    );
  };

  const onDescriptionChange = (index: number, text: string) => {
    const typed = text;
    const exact = services.find((s) => s.service_name.toLowerCase() === typed.trim().toLowerCase());
    if (exact) {
      const unitPrice = Number(exact.fee_amount || 0) || 0;
      const gst = Number(exact.gst || 0) || 0;
      updateLine(index, {
        description: exact.service_name,
        service_name: exact.service_name,
        service_id: Number(exact.service_id || 0),
        service_code: String(exact.service_code || ""),
        category: String(exact.category || "General"),
        unit_price: unitPrice,
        gst,
      });
      return;
    }
    updateLine(index, { description: typed, service_name: typed });
  };

  const addDetailRow = () => {
    if (!services.length) {
      toast({
        title: "Services not loaded",
        description: "Cannot add detail row without services data.",
        variant: "destructive",
      });
      return;
    }
    const preferredService =
      findService(
        services,
        (s) => (s.category || "").toLowerCase() === "consultation" || s.service_name.toLowerCase().includes("consultation")
      ) || services[0];
    const qty = 1;
    const unitPrice = Number(preferredService?.fee_amount || 0) || 0;
    const gst = Number(preferredService?.gst || 0) || 0;
    const discountAmount = 0;
    const nextLineNo = billingLines.length > 0 ? Math.max(...billingLines.map((l) => l.line_no || 0), 0) + 1 : 1;
    setBillingLines((prev) => [
      ...prev,
      {
        line_no: nextLineNo,
        service_id: Number(preferredService?.service_id || 0),
        service_code: String(preferredService?.service_code || "SERVICE"),
        service_name: String(preferredService?.service_name || "Service"),
        category: String(preferredService?.category || "General"),
        description: String(preferredService?.service_name || "Service"),
        qty,
        unit_price: unitPrice,
        gst,
        discount_amount: discountAmount,
        amount: computeLineTotal(qty, unitPrice, gst, discountAmount),
      },
    ]);
    const focusIndex = billingLines.length;
    setTimeout(() => {
      const el = detailDescriptionRefs.current[focusIndex];
      if (el) {
        el.focus();
        el.select();
      }
    }, 0);
  };

  const totalAmount = useMemo(() => billingLines.reduce((sum, line) => sum + line.amount, 0), [billingLines]);

  const onPatientLookupChange = (value: string) => {
    setPatientLookup(value);
    const resolvedCode = resolvePatientCodeFromLookup(value, patientOptions);
    if (resolvedCode) {
      setSelectedPatientCode(resolvedCode);
    }
  };

  const selectedBillOptionValue = selectedBillId ? String(selectedBillId) : "";

  const onBillSelectionChange = (value: string) => {
    const id = Number(value);
    if (Number.isFinite(id) && id > 0) {
      setSelectedBillId(id);
    }
  };

  useEffect(() => {
    if (selectedBill) {
      setBillDate(toDateOnly(selectedBill.bill_date) || todayISOInIST());
      setBillType(normalizeBillType(selectedBill.bill_type));
      setPaymentMode(selectedBill.payment_mode || "Cash");
      setConsultantName((selectedBill.consultant || "").trim());
      setPaidAmount(String(Number(selectedBill.paid_amount || 0)));
      setExtraDiscount(String(Number(selectedBill.discount_amount || 0)));
      setBillNotes(selectedBill.notes || "");
      return;
    }

    setBillDate(todayISOInIST());
    setBillType("OPD");
    setPaymentMode("Cash");
    setConsultantName("");
    setPaidAmount("0");
    setExtraDiscount("0");
    setBillNotes("");
  }, [selectedBill, selectedPatientCode]);

  const saveOrUpdateBill = async (mode: "create" | "update") => {
    if (!selectedPatientCode) {
      toast({ title: "Patient required", description: "Select a patient first.", variant: "destructive" });
      return;
    }
    if (!billingLines.length) {
      toast({ title: "No bill lines", description: "No billable records found for this patient.", variant: "destructive" });
      return;
    }
    if (billingLines.some((line) => !line.service_id || line.service_id <= 0)) {
      toast({
        title: "Service mapping missing",
        description: "One or more bill lines are not mapped to Services table. Please verify services.",
        variant: "destructive",
      });
      return;
    }

    const formatBillDateTime12 = (dateText?: string) => {
      const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(dateText || "") ? String(dateText) : todayISOInIST();
      const now = nowInIST();
      const hour24 = now.getHours();
      const hour12 = hour24 % 12 || 12;
      const ampm = hour24 >= 12 ? "PM" : "AM";
      const mm = String(now.getMinutes()).padStart(2, "0");
      const ss = String(now.getSeconds()).padStart(2, "0");
      return `${baseDate} ${String(hour12).padStart(2, "0")}:${mm}:${ss} ${ampm}`;
    };

    const payload = {
      patient_code: selectedPatientCode,
      appointment_id: null,
      opd_visit_id: null,
      ipd_admission_id: null,
      bill_date: mode === "create" ? formatBillDateTime12(billDate) : (billDate || null),
      bill_type: normalizeBillType(billType),
      payment_mode: paymentMode || null,
      consultant: consultantName || null,
      paid_amount: Number(paidAmount) || 0,
      discount_amount: Number(extraDiscount) || 0,
      notes: billNotes || null,
      details: billingLines.map((line) => ({
        service_id: line.service_id,
        service_code: line.service_code,
        service_name: line.description || line.service_name,
        category: line.category,
        qty: line.qty,
        unit_price: line.unit_price,
        discount_percent: 0,
        discount_amount: line.discount_amount,
        tax_percent: line.gst,
        tax_amount: 0,
        item_status: "Active",
        performed_at: billDate || null,
        remarks: line.description,
      })),
    };

    try {
      setSaving(true);
      if (mode === "update") {
        if (!selectedBill) {
          toast({ title: "No bill selected", description: "Create a bill first.", variant: "destructive" });
          return;
        }
        await apiPut(`/bills/${selectedBill.bill_id}`, payload);
        toast({ title: "Bill updated", description: `Bill #${selectedBill.bill_no} updated successfully.` });
      } else {
        const created = await apiPost<{ bill_id: number; bill_no: string }>("/bills", payload);
        toast({ title: "Bill created", description: `Bill #${created.bill_no} created successfully.` });
      }

      const rows = await apiGet<BillMasterRow[]>(`/bills?patient_code=${encodeURIComponent(selectedPatientCode)}`);
      const safeRows = Array.isArray(rows) ? rows : [];
      setSavedBills(safeRows);
      setSelectedBillId((safeRows.length ? safeRows[0].bill_id : null) ?? null);
    } catch (error: any) {
      toast({ title: "Failed to save bill", description: error?.message || "Could not persist billing data.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const printBill = () => {
    const escapeHtml = (value: string) =>
      value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");

    const patientName = selectedPatient?.name || "Unknown";
    const billNo = selectedBill?.bill_no || "Preview";
    const billDate = toDateOnly(selectedBill?.bill_date) || todayISOInIST();
    const toDateTimeParts = (value?: string) => {
      const source = value && value.trim() ? value : "";
      const dt = source ? new Date(source) : nowInIST();
      if (Number.isNaN(dt.getTime())) {
        const normalized = source.replace("T", " ").trim();
        const datePart = normalized.slice(0, 10);
        const timePart = normalized.slice(11, 19);
        return {
          dateText: /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : todayISOInIST(),
          timeText: /^\d{2}:\d{2}:\d{2}$/.test(timePart) ? timePart : "00:00:00",
        };
      }
      const pad = (n: number) => String(n).padStart(2, "0");
      return {
        dateText: `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`,
        timeText: `${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`,
      };
    };
    const { dateText: billPrintDate, timeText: billPrintTime } = toDateTimeParts(selectedBill?.bill_date);
    const ageGender = selectedPatient ? `${selectedPatient.age}/${selectedPatient.gender}` : "-";
    const patientAddress = selectedPatient?.location || "-";
    const patientPhone = selectedPatient?.mobile || "-";
    const paymentModeLabel = selectedBill?.payment_mode || paymentMode || "-";
    const consultant = (selectedBill?.consultant || consultantName || "—").trim() || "—";
    const discountAmount = Number(selectedBill?.discount_amount ?? extraDiscount ?? 0) || 0;
    const billNoBarcodeUrl = `https://quickchart.io/barcode?type=code128&text=${encodeURIComponent(
      billNo
    )}&width=280&height=18&includetext=false`;
    const logoSrc = `${window.location.origin}${import.meta.env.BASE_URL}favicon.png`;

    const rows = selectedBill?.details?.length
      ? selectedBill.details.map((d, idx) => {
          const qty = Number(d.qty || 0);
          const rate = Number(d.unit_price || 0);
          const amount = Number(d.line_total || 0);
          const explicitDiscount = Number(d.discount_amount || 0);
          const inferredDiscount = Math.max(0, (qty * rate) - amount);
          return {
            line: idx + 1,
            description: d.service_name || d.service_code || "Service",
            qty,
            rate,
            discount: explicitDiscount > 0 ? explicitDiscount : inferredDiscount,
            amount,
          };
        })
      : billingLines.map((line, idx) => ({
          line: idx + 1,
          description: line.description,
          qty: Number(line.qty || 0),
          rate: Number(line.unit_price || 0),
          discount: Number(line.discount_amount || 0),
          amount: Number(line.amount || 0),
        }));

    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    const totalAmountPaid = total - discountAmount;
    const rowsHtml = rows
      .map(
        (r) => `
          <tr>
            <td>${r.line}</td>
            <td>${r.description}</td>
            <td style="text-align:right;">${r.qty}</td>
            <td style="text-align:right;">${money(r.rate)}</td>
            <td style="text-align:right;">${money(r.discount)}</td>
            <td style="text-align:right;">${money(r.amount)}</td>
          </tr>`
      )
      .join("");

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Bill ${billNo}</title>
          <style>
            body { font-family: "Courier New", Courier, monospace; padding: 24px; color: #000; }
            .bill-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
            .header-left { display: flex; flex-direction: row; align-items: center; gap: 10px; }
            .hospital-logo { width: 96px; height: 96px; object-fit: cover; border-radius: 6px; }
            .hospital-name { margin: 0; font-size: 20px; line-height: 1.15; text-align: left; color: #0b2c6b; font-weight: 700; font-family: Arial, sans-serif; white-space: pre-line; }
            .hospital-address { margin: 0; font-size: 13px; line-height: 1.4; text-align: right; color: #6b7280; white-space: pre-line; }
            .hospital-address strong { font-weight: 700; }
            .cash-bill { margin: 10px 0 6px; text-align: center; font-family: "Courier New", Courier, monospace; font-size: 18px; font-weight: 700; }
            .header-line { border: 0; border-top: 1px solid #9ca3af; margin: 0 0 14px; }
            .bill-details { margin-bottom: 14px; font-size: 13px; color: #000; }
            .detail-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 5px; }
            .detail-left { flex: 1; text-align: left; }
            .detail-right { min-width: 320px; text-align: right; }
            .detail-item { display: inline-grid; grid-template-columns: 120px 12px 1fr; align-items: baseline; }
            .detail-item .label { text-align: left; }
            .detail-item .colon { text-align: center; }
            .detail-item .value { text-align: left; }
            .detail-right .detail-item { grid-template-columns: 120px 12px 170px; justify-items: end; white-space: nowrap; }
            .detail-right .detail-item .label { text-align: right; }
            .detail-right .detail-item .colon { text-align: center; width: 12px; }
            .detail-right .detail-item .value { text-align: right; min-width: 170px; white-space: nowrap; }
            .barcode-wrap { display: inline-block; }
            .barcode-wrap img { display: block; width: 280px; height: 18px; object-fit: contain; }
            .summary-block { margin: 10px 0 8px; font-size: 13px; color: #000; display: flex; justify-content: flex-end; }
            .summary-content { width: 420px; }
            .summary-row { margin-bottom: 4px; }
            .summary-item { display: grid; grid-template-columns: 170px 12px 1fr; justify-items: end; }
            .summary-item .label { text-align: right; }
            .summary-item .colon { text-align: center; width: 12px; }
            .summary-item .value { text-align: right; min-width: 140px; }
            .summary-line { border: 0; border-top: 1px solid #9ca3af; margin: 8px 0; }
            .billed-by { margin-top: 16px; font-size: 13px; color: #000; text-align: right; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th, td { border: 1px solid #ccc; padding: 8px; font-size: 13px; }
            th { background: #f5f5f5; text-align: left; }
            tbody tr:nth-child(odd) { background: #e0f2fe; }
            tbody tr:nth-child(even) { background: #e5e7eb; }
          </style>
        </head>
        <body>
          <div class="bill-header">
            <div class="header-left">
              <img class="hospital-logo" src="${logoSrc}" alt="Hospital Logo" />
              <h1 class="hospital-name">PKD Nursing Home</h1>
            </div>
            <div class="hospital-address">77, Mahatma Gandhi Mandapam Street
Pollachi-642001.

<strong>Phone:</strong> 04259-226848
<strong>GSTIN:</strong> 45AADCD4578M8MC</div>
          </div>
          <div class="cash-bill">Cash Bill</div>
          <hr class="header-line" />
          <div class="bill-details">
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Bill No.</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(billNo)}</span>
                </span>
              </div>
              <div class="detail-right"><span class="barcode-wrap"><img src="${billNoBarcodeUrl}" alt="Barcode for ${escapeHtml(
      billNo
    )}" /></span></div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Patient Name</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(patientName)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Age/Gender</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(ageGender)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Address</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(patientAddress)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Date</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(billPrintDate)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Phone</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(patientPhone)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Time</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(billPrintTime)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Consultant</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(consultant)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Payment Mode</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(paymentModeLabel)}</span>
                </span>
              </div>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Description</th>
                <th style="text-align:right;">Qty</th>
                <th style="text-align:right;">Rate</th>
                <th style="text-align:right;">Discount</th>
                <th style="text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <hr class="summary-line" />
          <div class="summary-block">
            <div class="summary-content">
              <div class="summary-row">
                <span class="summary-item">
                  <span class="label"><strong>Total Amount</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${money(total)}</span>
                </span>
              </div>
              <div class="summary-row">
                <span class="summary-item">
                  <span class="label"><strong>Discount Amount</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${money(discountAmount)}</span>
                </span>
              </div>
              <div class="summary-row">
                <span class="summary-item">
                  <span class="label"><strong>Total Amount Paid</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${money(totalAmountPaid)}</span>
                </span>
              </div>
            </div>
          </div>
          <hr class="summary-line" />
          <div class="billed-by"><br/><br/><strong>Billed By:</strong> Leela</div>
          <script>window.onload = function () { window.print(); };</script>
        </body>
      </html>
    `;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      toast({ title: "Print failed", description: "Unable to open print document.", variant: "destructive" });
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1000);
    }, 150);
  };

  return (
    <DashboardLayout title="Billing" subtitle="Patient Billing">
      <div className="space-y-6">
        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Patient Selection</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Patient (Name - Code)</Label>
              <Input
                list="billing-patient-options"
                value={patientLookup}
                onChange={(e) => onPatientLookupChange(e.target.value)}
                onBlur={(e) => {
                  const resolvedCode = resolvePatientCodeFromLookup(e.currentTarget.value, patientOptions);
                  if (resolvedCode) {
                    const matched = patientOptions.find((p) => p.patient_code === resolvedCode);
                    setSelectedPatientCode(resolvedCode);
                    setPatientLookup(matched ? `${matched.name} - ${matched.patient_code}` : resolvedCode);
                    return;
                  }
                  setSelectedPatientCode("");
                  setSavedBills([]);
                  setSelectedBillId(null);
                }}
                onFocus={(e) => e.currentTarget.select()}
                placeholder="Type patient name or code"
              />
              <datalist id="billing-patient-options">
                {patientOptions.map((p) => (
                  <option key={p.patient_code} value={`${p.name} - ${p.patient_code}`} />
                ))}
              </datalist>
              <datalist id="billing-service-options">
                {services.map((s) => (
                  <option key={`${s.service_id}-${s.service_code}`} value={s.service_name} />
                ))}
              </datalist>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="space-y-1">
                  <Label>Bill No.</Label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={selectedBillOptionValue}
                    onChange={(e) => onBillSelectionChange(e.target.value)}
                    aria-label="Bill No"
                  >
                    {savedBills.map((b) => (
                      <option key={b.bill_id} value={String(b.bill_id)}>
                        {b.bill_no}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Bill Type</Label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={billType}
                    onChange={(e) => setBillType(e.target.value)}
                    aria-label="Bill Type"
                  >
                    <option value="IPD">IPD</option>
                    <option value="OPD">OPD</option>
                    <option value="Other">Others</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="space-y-1 text-sm">
              <p><span className="text-muted-foreground">Patient Code:</span> {selectedPatient?.patient_code || "—"}</p>
              <p><span className="text-muted-foreground">Name:</span> {selectedPatient?.name || "—"}</p>
              <p><span className="text-muted-foreground">Age/Gender:</span> {selectedPatient ? `${selectedPatient.age} / ${selectedPatient.gender}` : "—"}</p>
              <p><span className="text-muted-foreground">Mobile:</span> {selectedPatient?.mobile || "—"}</p>
              <p><span className="text-muted-foreground">Location:</span> {selectedPatient?.location || "—"}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Itemized Bill (DB-Driven)</CardTitle>
          </CardHeader>
          <CardContent>
            {loadIssues.length > 0 ? (
              <div className="mb-4 rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                <p className="font-medium">Some Billing API sources failed:</p>
                <ul className="list-disc pl-5">
                  {loadIssues.map((issue, idx) => (
                    <li key={`${issue.source}-${idx}`}>
                      {issue.source}: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="w-[170px]"
                aria-label="Bill Date"
              />
              <select
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                aria-label="Payment Mode"
              >
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="UPI">UPI</option>
                <option value="Net Banking">Net Banking</option>
                <option value="Insurance">Insurance</option>
              </select>
              <Input
                value={consultantName}
                onChange={(e) => setConsultantName(e.target.value)}
                className="w-[220px]"
                placeholder="Consultant"
                aria-label="Consultant"
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="w-[140px]"
                placeholder="Paid Amount"
                aria-label="Paid Amount"
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                value={extraDiscount}
                onChange={(e) => setExtraDiscount(e.target.value)}
                className="w-[150px]"
                placeholder="Discount"
                aria-label="Discount Amount"
              />
              <Input
                value={billNotes}
                onChange={(e) => setBillNotes(e.target.value)}
                className="min-w-[220px] flex-1"
                placeholder="Notes"
                aria-label="Bill Notes"
              />
              <Button type="button" variant="outline" onClick={addDetailRow} disabled={loading}>
                + Add Detail Row
              </Button>
              <Button onClick={() => void saveOrUpdateBill("create")} disabled={saving || loading || billingLines.length === 0}>
                {saving ? "Saving..." : "Create Bill"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void saveOrUpdateBill("update")}
                disabled={saving || loading || billingLines.length === 0 || !selectedBill}
              >
                {saving ? "Saving..." : "Update Bill"}
              </Button>
              <button
                type="button"
                className="text-sm font-medium text-primary underline underline-offset-2"
                onClick={printBill}
                disabled={loading || billingLines.length === 0}
              >
                Print Bill
              </button>
              <span className="text-sm text-muted-foreground">
                {selectedBill ? `Latest Bill: ${selectedBill.bill_no}` : "No saved bill for this patient yet"}
              </span>
            </div>
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading billing records...</p>
            ) : billingLines.length === 0 ? (
              <p className="text-sm text-muted-foreground">No bill details found for selected patient.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sl.no</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead className="text-right">Unit Price</TableHead>
                    <TableHead className="text-right">GST</TableHead>
                    <TableHead className="text-right">Discount</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {billingLines.map((line, idx) => (
                    <TableRow key={`${line.description}-${idx}`}>
                      <TableCell>{line.line_no || idx + 1}</TableCell>
                      <TableCell>
                        <Input
                          list="billing-service-options"
                          value={line.description}
                          ref={(el) => {
                            detailDescriptionRefs.current[idx] = el;
                          }}
                          onChange={(e) => onDescriptionChange(idx, e.target.value)}
                          className="h-8"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          value={line.qty}
                          onChange={(e) => updateLine(idx, { qty: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
                          className="h-8"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unit_price}
                          readOnly
                          disabled
                          className="h-8 text-right bg-muted"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          value={line.gst}
                          onChange={(e) => updateLine(idx, { gst: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.discount_amount}
                          onChange={(e) => updateLine(idx, { discount_amount: Number(e.target.value) || 0 })}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell className="text-right">{money(line.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={6} className="font-semibold">Total Payable</TableCell>
                    <TableCell className="text-right font-semibold">{money(totalAmount)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Saved Bills</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {savedBills.length === 0 ? (
              <p className="text-muted-foreground">No bills saved for this patient.</p>
            ) : (
              savedBills.map((b) => (
                <button
                  type="button"
                  key={b.bill_id}
                  className={`w-full rounded border p-2 text-left ${selectedBillId === b.bill_id ? "border-primary" : ""}`}
                  onClick={() => setSelectedBillId(b.bill_id)}
                >
                  <p className="font-medium">{b.bill_no}</p>
                  <p className="text-muted-foreground">
                    {toDateOnly(b.bill_date)} · {money(Number(b.total_amount || 0))} · {b.payment_status}
                  </p>
                </button>
              ))
            )}
          </CardContent>
        </Card>

      </div>
    </DashboardLayout>
  );
};

export default Billing;
