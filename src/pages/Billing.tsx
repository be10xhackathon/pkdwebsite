import { type FocusEvent, useEffect, useMemo, useRef, useState } from "react";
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
import { Printer, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { formatDateDdMmYyyy, nowInIST, todayISOInIST } from "@/lib/datetime";

interface PatientRow {
  id: string;
  patient_code: string;
  name: string;
  age: number;
  gender: string;
  mobile: string;
  address?: string;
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

interface DoctorRow {
  id: string;
  name: string;
}

type IPDAdmissionPrintRow = {
  id: string;
  patient_code?: string;
  uhid?: string;
  ipd_id?: string;
  admission_room_type?: string;
  admission_date?: string;
  expected_discharge?: string;
  dischaged_date?: string;
  discharged_date?: string;
  room_type?: string;
  discharge_room_type?: string;
  ward?: string;
};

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
  dr_amount: number;
  nh_amount: number;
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
  dr_amount?: string | number;
  nh_amount?: string | number;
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
  round_off?: string | number;
  discount_amount?: string | number;
  advance_payment?: string | number;
  dr_total?: string | number;
  dr_toal?: string | number;
  nh_total?: string | number;
  paid_amount?: string | number;
  payment_mode?: string | null;
  insurance_provider?: string | null;
  insurance_claim_no?: string | null;
  speciality?: string | null;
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
const NEW_BILL_OPTION_VALUE = "__new_bill__";
const MERCHANT_NAME = "PKD Nursing Home";
const GPAY_NUMBER = "+919894726848";
const UPI_VPA = "PKDNURSINGHOME@iob";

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
  if (v === "OTHER" || v === "OTHERS" || v === "GENERAL" || v === "MIXED") return "Others";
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

const computeDiscountFromAmount = (qty: number, unitPrice: number, gst: number, amount: number) => {
  const safeQty = Number.isFinite(qty) ? Math.max(0, Math.trunc(qty)) : 0;
  const safePrice = Number.isFinite(unitPrice) ? Math.max(0, unitPrice) : 0;
  const safeGst = Number.isFinite(gst) ? Math.max(0, Math.trunc(gst)) : 0;
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;

  const gross = safeQty * safePrice;
  const gstFactor = 1 + safeGst / 100;
  const taxableFromAmount = gstFactor > 0 ? safeAmount / gstFactor : safeAmount;
  const discount = Math.max(0, gross - taxableFromAmount);
  return discount;
};

const Billing = () => {
  const location = useLocation();
  const queryPatientCode =
    new URLSearchParams(location.search).get("uhid") ||
    new URLSearchParams(location.search).get("patient_code") ||
    "";

  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [ipdAdmissions, setIpdAdmissions] = useState<IPDAdmissionPrintRow[]>([]);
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
  const [insuranceProvider, setInsuranceProvider] = useState("");
  const [insuranceClaimNo, setInsuranceClaimNo] = useState("");
  const [speciality, setSpeciality] = useState("");
  const [consultantName, setConsultantName] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [paymentValue, setPaymentValue] = useState("0.00");
  const [advanceAmount, setAdvanceAmount] = useState("0");
  const [extraDiscount, setExtraDiscount] = useState("0");
  const [billNotes, setBillNotes] = useState("");
  const [recentlyCreatedBillId, setRecentlyCreatedBillId] = useState<number | null>(null);
  const [recentlyCreatedBillNo, setRecentlyCreatedBillNo] = useState("");
  const [cancelingBill, setCancelingBill] = useState(false);
  const [hasBillingChanges, setHasBillingChanges] = useState(false);
  const patientLookupRef = useRef<HTMLInputElement | null>(null);
  const detailDescriptionRefs = useRef<Array<HTMLInputElement | null>>([]);
  const discountAmountRef = useRef<HTMLInputElement | null>(null);
  const advanceAmountRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const sources = [
          { key: "patients", path: "/patients" },
          { key: "services", path: "/services" },
          { key: "doctors", path: "/doctors" },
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

        const patientsRaw = getData(0) as any[];
        const patientsResp: PatientRow[] = (Array.isArray(patientsRaw) ? patientsRaw : [])
          .map((p) => {
            const patientCode = String(p?.patient_code ?? p?.uhid ?? p?.id ?? "").trim();
            const patientName = String(p?.name ?? p?.patient_name ?? "").trim();
            return {
              id: String(p?.id ?? patientCode),
              patient_code: patientCode,
              name: patientName,
              age: Number(p?.age ?? 0) || 0,
              gender: String(p?.gender ?? ""),
              mobile: String(p?.mobile ?? ""),
              address: String(p?.address ?? ""),
              location: String(p?.location ?? ""),
              status: String(p?.status ?? ""),
              registered_date: String(p?.registered_date ?? ""),
            } satisfies PatientRow;
          })
          .filter((p) => p.patient_code && p.name);
        const servicesResp = getData(1) as ServiceRow[];
        const doctorsResp = getData(2) as DoctorRow[];

        setPatients(patientsResp);
        setServices(servicesResp);
        setDoctors(doctorsResp);
        setLoadIssues(issues);

        if (queryPatientCode) {
          const queryCode = String(queryPatientCode).trim().toLowerCase();
          const matched = patientsResp.find((p) => String(p.patient_code).trim().toLowerCase() === queryCode);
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
    const t = setTimeout(() => {
      patientLookupRef.current?.focus();
      patientLookupRef.current?.select();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const loadBills = async () => {
      // Clear previous patient's bill state immediately so details refresh on patient switch.
      setSavedBills([]);
      setSelectedBillId(null);
      setRecentlyCreatedBillId(null);
      setRecentlyCreatedBillNo("");
      setHasBillingChanges(false);
      if (!selectedPatientCode) {
        setBillsLoading(false);
        return;
      }
      try {
        setBillsLoading(true);
        const rows = await apiGet<BillMasterRow[]>(`/bills?uhid=${encodeURIComponent(selectedPatientCode)}`);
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

  useEffect(() => {
    const loadIpdAdmissions = async () => {
      if (!selectedPatientCode) {
        setIpdAdmissions([]);
        return;
      }
      try {
        const rows = await apiGet<any[]>("/ipd-admissions");
        const safeRows = Array.isArray(rows) ? rows : [];
        const normalized: IPDAdmissionPrintRow[] = safeRows.map((r: any) => {
          const id = String(r?.id ?? r?.ipd_id ?? "").trim();
          const uhid = String(r?.uhid ?? r?.patient_code ?? "").trim();
          return {
            id,
            ipd_id: String(r?.ipd_id ?? id).trim(),
            patient_code: uhid,
            uhid,
            admission_date: String(r?.admission_date ?? "").trim(),
            expected_discharge: String(
              r?.expected_discharge ?? r?.dischaged_date ?? r?.discharged_date ?? ""
            ).trim(),
            dischaged_date: String(r?.dischaged_date ?? "").trim(),
            discharged_date: String(r?.discharged_date ?? "").trim(),
            admission_room_type: String(r?.admission_room_type ?? "").trim(),
            room_type: String(r?.room_type ?? r?.ward ?? "").trim(),
            discharge_room_type: String(r?.discharge_room_type ?? "").trim(),
            ward: String(r?.ward ?? "").trim(),
          };
        });
        setIpdAdmissions(normalized.filter((r) => String(r.uhid || r.patient_code || "").trim() === selectedPatientCode));
      } catch {
        setIpdAdmissions([]);
      }
    };
    void loadIpdAdmissions();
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
    () => (selectedBillId ? savedBills.find((b) => b.bill_id === selectedBillId) || null : null),
    [savedBills, selectedBillId]
  );

  const selectedIpdAdmission = useMemo(() => {
    if (!selectedPatientCode || ipdAdmissions.length === 0) return null;
    const linkedId = String(selectedBill?.ipd_admission_id || "").trim();
    if (linkedId) {
      const linked = ipdAdmissions.find((r) => String(r.id || "").trim() === linkedId);
      if (linked) return linked;
    }
    const sorted = [...ipdAdmissions].sort((a, b) =>
      String(b.admission_date || "").localeCompare(String(a.admission_date || ""))
    );
    return sorted[0] || null;
  }, [ipdAdmissions, selectedBill?.ipd_admission_id, selectedPatientCode]);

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
        dr_amount: Number(d.dr_amount || 0) || 0,
        nh_amount: Number(d.nh_amount || Math.max(0, Number(d.line_total || 0) - Number(d.dr_amount || 0))) || 0,
      };
    });
    setBillingLines(lines);
  }, [billsLoading, selectedBill]);

  const updateLine = (index: number, patch: Partial<BillLine>) => {
    setHasBillingChanges(true);
    setBillingLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const next: BillLine = { ...line, ...patch };
        next.qty = Math.max(0, Math.trunc(Number(next.qty || 0)));
        next.gst = Math.max(0, Math.trunc(Number(next.gst || 0)));
        const amount = computeLineTotal(next.qty, next.unit_price, next.gst, next.discount_amount);
        const drAmount = Math.max(0, Number(next.dr_amount || 0));
        const safeDrAmount = Math.min(drAmount, amount);
        const nhAmount = Math.max(0, amount - safeDrAmount);
        return { ...next, amount, dr_amount: safeDrAmount, nh_amount: nhAmount };
      })
    );
  };

  const updateLineAmount = (index: number, enteredAmount: number) => {
    setHasBillingChanges(true);
    setBillingLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const qty = Math.max(0, Math.trunc(Number(line.qty || 0)));
        const gst = Math.max(0, Math.trunc(Number(line.gst || 0)));
        const unitPrice = Math.max(0, Number(line.unit_price || 0));
        const safeAmount = Math.max(0, Number(enteredAmount || 0));
        const derivedDiscount = computeDiscountFromAmount(qty, unitPrice, gst, safeAmount);
        const drAmount = Math.max(0, Number(line.dr_amount || 0));
        const safeDrAmount = Math.min(drAmount, safeAmount);
        const nhAmount = Math.max(0, safeAmount - safeDrAmount);
        return {
          ...line,
          qty,
          gst,
          discount_amount: derivedDiscount,
          dr_amount: safeDrAmount,
          nh_amount: nhAmount,
          amount: safeAmount,
        };
      })
    );
  };

  const updateLineDrAmount = (index: number, enteredDrAmount: number) => {
    setHasBillingChanges(true);
    setBillingLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const amount = Math.max(0, Number(line.amount || 0));
        const drAmount = Math.max(0, Number(enteredDrAmount || 0));
        const safeDrAmount = Math.min(drAmount, amount);
        const nhAmount = Math.max(0, amount - safeDrAmount);
        return { ...line, dr_amount: safeDrAmount, nh_amount: nhAmount };
      })
    );
  };

  const deleteDetailRow = (index: number) => {
    setHasBillingChanges(true);
    setBillingLines((prev) =>
      prev
        .filter((_, i) => i !== index)
        .map((line, i) => ({
          ...line,
          line_no: i + 1,
        }))
    );
  };

  const onDescriptionChange = (index: number, text: string) => {
    const typed = String(text || "");
    const search = typed.trim().toLowerCase();
    const matched = search
      ? services.find((s) => s.service_name.toLowerCase().startsWith(search)) ||
        services.find((s) => s.service_name.toLowerCase().includes(search))
      : null;

    if (matched) {
      const unitPrice = Number(matched.fee_amount || 0) || 0;
      const gst = Number(matched.gst || 0) || 0;
      updateLine(index, {
        description: typed,
        service_name: matched.service_name,
        service_id: Number(matched.service_id || 0),
        service_code: String(matched.service_code || ""),
        category: String(matched.category || "General"),
        unit_price: unitPrice,
        gst,
      });
      return;
    }
    updateLine(index, {
      description: typed,
      service_name: typed,
      service_id: 0,
      service_code: "",
      category: "General",
      unit_price: 0,
      gst: 0,
    });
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
    const amount = computeLineTotal(qty, unitPrice, gst, discountAmount);
    const nextLineNo = billingLines.length > 0 ? Math.max(...billingLines.map((l) => l.line_no || 0), 0) + 1 : 1;
    setHasBillingChanges(true);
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
        amount,
        dr_amount: 0,
        nh_amount: amount,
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
  const drAmountTotal = useMemo(
    () => billingLines.reduce((sum, line) => sum + (Number(line.dr_amount || 0) || 0), 0),
    [billingLines]
  );
  const nhAmountTotal = useMemo(
    () => billingLines.reduce((sum, line) => sum + (Number(line.nh_amount || 0) || 0), 0),
    [billingLines]
  );
  const drAmountTotalForFrame = useMemo(() => {
    if (!selectedBill) return drAmountTotal;
    const raw = (selectedBill.dr_total ?? selectedBill.dr_toal);
    return Math.max(0, Number(raw ?? drAmountTotal) || 0);
  }, [selectedBill, drAmountTotal]);
  const nhAmountTotalForFrame = useMemo(() => {
    if (!selectedBill) return nhAmountTotal;
    const raw = selectedBill.nh_total;
    return Math.max(0, Number(raw ?? nhAmountTotal) || 0);
  }, [selectedBill, nhAmountTotal]);
  const totalPayableRaw = useMemo(() => {
    const billLevelDiscount = Number(extraDiscount) || 0;
    const paid = Number(paidAmount) || 0;
    const advance = Number(advanceAmount) || 0;
    return totalAmount - billLevelDiscount - paid - advance;
  }, [totalAmount, extraDiscount, paidAmount, advanceAmount]);
  const totalPayableInDetails = useMemo(() => {
    const billLevelDiscount = Number(extraDiscount) || 0;
    const paid = Number(paidAmount) || 0;
    const advance = Number(advanceAmount) || 0;
    return Math.max(0, totalAmount - billLevelDiscount - paid - advance);
  }, [totalAmount, extraDiscount, paidAmount, advanceAmount]);
  const currentBillPayable = useMemo(() => {
    return Math.max(0, Number(paymentValue) || 0);
  }, [paymentValue]);

  const paymentQrText = useMemo(() => {
    if (!selectedPatientCode) return "";
    const billNo = selectedBill?.bill_no || "New Bill";
    const patient = selectedPatient?.name || "Unknown";
    const mode = selectedBill?.payment_mode || paymentMode || "Cash";
    const billDateText = toDateOnly(selectedBill?.bill_date) || billDate || todayISOInIST();
    return [
      `Merchant Name: ${MERCHANT_NAME}`,
      `Bill No: ${billNo}`,
      `Patient Name: ${patient}`,
      `UHID: ${selectedPatientCode}`,
      `Bill Amount: ${money(currentBillPayable)}`,
      `Payment Mode: ${mode}`,
      `Bill Date: ${billDateText}`,
    ].join("\n");
  }, [selectedBill, selectedPatient, selectedPatientCode, paymentMode, billDate, currentBillPayable]);

  const upiPaymentUri = useMemo(() => {
    if (!selectedPatientCode || currentBillPayable <= 0) return "";
    const billNo = (selectedBill?.bill_no || "NEWBILL").trim();
    const note = `${MERCHANT_NAME} Bill ${billNo}`;
    const params = new URLSearchParams({
      pa: UPI_VPA,
      pn: MERCHANT_NAME,
      am: currentBillPayable.toFixed(2),
      cu: "INR",
      tr: billNo,
      tn: note,
      mc: "8011",
    });
    return `upi://pay?${params.toString()}`;
  }, [selectedPatientCode, currentBillPayable, selectedBill?.bill_no]);

  const paymentQrUrl = useMemo(() => {
    if (!upiPaymentUri) return "";
    return `https://quickchart.io/qr?text=${encodeURIComponent(upiPaymentUri)}&size=180`;
  }, [upiPaymentUri]);

  const currentPaymentStatus = useMemo(() => {
    const fromBill = (selectedBill?.payment_status || "").trim();
    if (fromBill) return fromBill;
    const paid = Number(paidAmount) || 0;
    if (totalAmount <= 0) return "Unpaid";
    if (paid <= 0) return "Unpaid";
    if (paid >= totalAmount) return "Paid";
    return "Partially Paid";
  }, [selectedBill?.payment_status, paidAmount, totalAmount]);
  const currentAdvanceAmount = Number(advanceAmount) || 0;
  const disableAdjustments = String(currentPaymentStatus || "").toLowerCase() === "paid";
  const isIpdBillType = normalizeBillType(billType) === "IPD";
  const disableInitialDeposit = disableAdjustments || !isIpdBillType;
  const canPrintAdvance = currentAdvanceAmount > 0 && disableInitialDeposit;
  const isInsuranceMode = String(paymentMode || "").toLowerCase() === "insurance";
  const isUpiMode = String(paymentMode || "").toLowerCase() === "upi";
  const paymentAmount = Number(paymentValue) || 0;
  const showPaymentQr = isUpiMode && paymentAmount > 0 && !!paymentQrUrl;

  useEffect(() => {
    setPaymentValue((Number(totalPayableInDetails) || 0).toFixed(2));
  }, [totalPayableInDetails, selectedBillId, selectedPatientCode]);

  const onPatientLookupChange = (value: string) => {
    setPatientLookup(value);
    const resolvedCode = resolvePatientCodeFromLookup(value, patientOptions);
    if (resolvedCode) {
      setSelectedPatientCode(resolvedCode);
      setHasBillingChanges(false);
    }
  };

  const selectedBillOptionValue = selectedBillId ? String(selectedBillId) : NEW_BILL_OPTION_VALUE;
  const isNewBillSelected = selectedBillId === null;

  const onBillSelectionChange = (value: string) => {
    if (value === NEW_BILL_OPTION_VALUE) {
      setSelectedBillId(null);
      setHasBillingChanges(false);
      return;
    }
    const id = Number(value);
    if (Number.isFinite(id) && id > 0) {
      setSelectedBillId(id);
      setHasBillingChanges(false);
    }
  };

  const deleteSavedBill = async (bill: BillMasterRow) => {
    const ok = window.confirm(`Are you sure you want to delete bill ${bill.bill_no}?`);
    if (!ok) return;
    try {
      await apiDelete(`/bills/${bill.bill_id}`);
      const rows = await apiGet<BillMasterRow[]>(`/bills?uhid=${encodeURIComponent(selectedPatientCode)}`);
      const safeRows = Array.isArray(rows) ? rows : [];
      setSavedBills(safeRows);
      setSelectedBillId((safeRows.length ? safeRows[0].bill_id : null) ?? null);
      if (recentlyCreatedBillId === bill.bill_id) {
        setRecentlyCreatedBillId(null);
        setRecentlyCreatedBillNo("");
      }
      setHasBillingChanges(false);
      toast({ title: "Bill deleted", description: `${bill.bill_no} deleted successfully.` });
    } catch (error: any) {
      toast({ title: "Failed to delete bill", description: error?.message || "Could not delete bill.", variant: "destructive" });
    }
  };

  useEffect(() => {
    if (selectedBill) {
      setBillDate(toDateOnly(selectedBill.bill_date) || todayISOInIST());
      setBillType(normalizeBillType(selectedBill.bill_type));
      setPaymentMode(selectedBill.payment_mode || "Cash");
      setInsuranceProvider(selectedBill.insurance_provider || "");
      setInsuranceClaimNo(selectedBill.insurance_claim_no || "");
      setSpeciality(selectedBill.speciality || "");
      setConsultantName(((selectedBill.consultant || "").trim()) || (doctors[0]?.name || ""));
      setPaidAmount(String(Number(selectedBill.paid_amount || 0)));
      setAdvanceAmount(String(Number(selectedBill.advance_payment || 0)));
      setExtraDiscount(String(Number(selectedBill.discount_amount || 0)));
      setBillNotes(selectedBill.notes || "");
      return;
    }

    setBillDate(todayISOInIST());
    setBillType("OPD");
    setPaymentMode("Cash");
    setInsuranceProvider("");
    setInsuranceClaimNo("");
    setSpeciality("");
    setConsultantName(doctors[0]?.name || "");
    setPaidAmount("0");
    setAdvanceAmount("0");
    setExtraDiscount("0");
    setBillNotes("");
    setHasBillingChanges(false);
  }, [selectedBill, selectedPatientCode, doctors]);

  const saveOrUpdateBill = async (mode: "create" | "update", options?: { skipDirtyConfirm?: boolean }) => {
    if (!selectedPatientCode) {
      toast({ title: "Patient required", description: "Select a patient first.", variant: "destructive" });
      return { ok: false as const, latestBill: null as BillMasterRow | null };
    }
    const preferredService =
      findService(
        services,
        (s) => (s.category || "").toLowerCase() === "consultation" || s.service_name.toLowerCase().includes("consultation")
      ) || services[0];

    const autoLineForCreate: BillLine[] =
      mode === "create" && billingLines.length === 0 && preferredService
        ? (() => {
            const amount = computeLineTotal(
              1,
              Number(preferredService.fee_amount || 0) || 0,
              Number(preferredService.gst || 0) || 0,
              0
            );
            return [{
              line_no: 1,
              service_id: Number(preferredService.service_id || 0),
              service_code: String(preferredService.service_code || ""),
              service_name: String(preferredService.service_name || "Service"),
              category: String(preferredService.category || "General"),
              description: String(preferredService.service_name || "Service"),
              qty: 1,
              unit_price: Number(preferredService.fee_amount || 0) || 0,
              gst: Number(preferredService.gst || 0) || 0,
              discount_amount: 0,
              dr_amount: 0,
              nh_amount: amount,
              amount,
            }];
          })()
        : [];

    const linesToSave = billingLines.length ? billingLines : autoLineForCreate;

    if (!linesToSave.length) {
      toast({ title: "No bill lines", description: "Add at least one bill detail row.", variant: "destructive" });
      return { ok: false as const, latestBill: null as BillMasterRow | null };
    }
    if (linesToSave.some((line) => !line.service_id || line.service_id <= 0)) {
      toast({
        title: "Service mapping missing",
        description: "One or more bill lines are not mapped to Services table. Please verify services.",
        variant: "destructive",
      });
      return { ok: false as const, latestBill: null as BillMasterRow | null };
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
    const paymentDelta = Math.max(0, Number(paymentValue) || 0);
    const currentPaidAmount = Math.max(0, Number(selectedBill?.paid_amount ?? paidAmount) || 0);
    const paidAmountForSave = mode === "update" ? currentPaidAmount + paymentDelta : currentPaidAmount;

    const resolvedUhid =
      String(selectedPatientCode || "").trim() ||
      resolvePatientCodeFromLookup(patientLookup, patientOptions) ||
      String(selectedPatient?.patient_code || "").trim();

    if (!resolvedUhid) {
      toast({
        title: "Patient required",
        description: "Select a valid Patient Name - UHID before saving bill.",
        variant: "destructive",
      });
      return { ok: false as const, latestBill: null as BillMasterRow | null };
    }

    const payload = {
      uhid: resolvedUhid,
      patient_code: resolvedUhid,
      appointment_id: null,
      opd_visit_id: null,
      ipd_admission_id: null,
      bill_date: mode === "create" ? formatBillDateTime12(billDate) : (billDate || null),
      bill_type: normalizeBillType(billType),
      payment_mode: paymentMode || null,
      insurance_provider: isInsuranceMode ? (insuranceProvider.trim() || null) : null,
      insurance_claim_no: isInsuranceMode ? (insuranceClaimNo.trim() || null) : null,
      speciality: speciality.trim() || null,
      consultant: (consultantName || "Consultant").trim(),
      paid_amount: paidAmountForSave,
      advance_amount: Number(advanceAmount) || 0,
      advance_payment: Number(advanceAmount) || 0,
      discount_amount: Number(extraDiscount) || 0,
      dr_total: Number(drAmountTotal) || 0,
      dr_toal: Number(drAmountTotal) || 0,
      nh_total: Number(nhAmountTotal) || 0,
      notes: billNotes || null,
      details: linesToSave.map((line) => ({
        service_id: line.service_id,
        service_code: line.service_code,
        service_name: line.service_name || line.description,
        category: line.category,
        qty: line.qty,
        unit_price: line.unit_price,
        discount_percent: 0,
        discount_amount: line.discount_amount,
        tax_percent: line.gst,
        tax_amount: 0,
        dr_amount: Number(line.dr_amount || 0),
        nh_amount: Number(line.nh_amount || 0),
        item_status: "Active",
        performed_at: billDate || null,
        remarks: line.description,
      })),
    };

    try {
      setSaving(true);
      const creatingFromNewBill = mode === "create" && isNewBillSelected;
      if (mode === "update") {
        const isIpdBill = String(billType || "").trim().toUpperCase() === "IPD";
        const isPaid = String(currentPaymentStatus || "").trim().toLowerCase() === "paid";
        const skipAmountValidation = isIpdBill && !isPaid;
        const paymentEntry = Number(paymentValue) || 0;
        const effectiveHasChanges = hasBillingChanges || paymentEntry > 0;
        if (paymentEntry > 0 && !hasBillingChanges) {
          setHasBillingChanges(true);
        }
        if (!skipAmountValidation && totalPayableRaw < 0) {
          const discount = Number(extraDiscount) || 0;
          const advance = Number(advanceAmount) || 0;
          const paid = Number(paidAmount) || 0;
          const discountExceeded = totalAmount - discount - advance - paid < 0 && discount > 0;
          if (discountExceeded) {
            window.alert("Discount Amount cannot be greater than amount payable.");
            setTimeout(() => {
              discountAmountRef.current?.focus();
              discountAmountRef.current?.select();
            }, 0);
          } else {
            window.alert("Advance Amount cannot be greater than total payable amount.");
            setTimeout(() => {
              advanceAmountRef.current?.focus();
              advanceAmountRef.current?.select();
            }, 0);
          }
          return { ok: false as const, latestBill: null as BillMasterRow | null };
        }
        if (!skipAmountValidation && totalPayableInDetails < 0) {
          window.alert("Discount Amount cannot be greater than amount payable.");
          setTimeout(() => {
            discountAmountRef.current?.focus();
            discountAmountRef.current?.select();
          }, 0);
          return { ok: false as const, latestBill: null as BillMasterRow | null };
        }
        if (!effectiveHasChanges) {
          window.alert("There's nothing changed in the bill.");
          return { ok: false as const, latestBill: null as BillMasterRow | null };
        }
        if (effectiveHasChanges && !options?.skipDirtyConfirm) {
          const billLabel = selectedBill?.bill_no || "selected bill";
          const okToUpdate = window.confirm(`Are you sure you want to update ${billLabel}?`);
          if (!okToUpdate) {
            setHasBillingChanges(false);
            setPaymentValue((Number(totalPayableInDetails) || 0).toFixed(2));
            return { ok: false as const, latestBill: null as BillMasterRow | null };
          }
        }
      }
      let createdMeta: { bill_id: number; bill_no: string } | null = null;
      if (mode === "update") {
        if (!selectedBill) {
          toast({ title: "No bill selected", description: "Create a bill first.", variant: "destructive" });
          return { ok: false as const, latestBill: null as BillMasterRow | null };
        }
        await apiPut(`/bills/${selectedBill.bill_id}`, payload);
        toast({ title: "Bill updated", description: `Bill #${selectedBill.bill_no} updated successfully.` });
      } else {
        createdMeta = await apiPost<{ bill_id: number; bill_no: string }>("/bills", payload);
        toast({ title: "Bill created", description: `Bill #${createdMeta.bill_no} created successfully.` });
      }

      const rows = await apiGet<BillMasterRow[]>(`/bills?uhid=${encodeURIComponent(selectedPatientCode)}`);
      const safeRows = Array.isArray(rows) ? rows : [];
      setSavedBills(safeRows);
      let latestBill: BillMasterRow | null = null;
      if (mode === "create") {
        const createdById =
          typeof createdMeta?.bill_id === "number" ? safeRows.find((b) => b.bill_id === createdMeta.bill_id) : null;
        const createdRow = createdById || safeRows[0] || null;
        setSelectedBillId(createdRow?.bill_id ?? null);
        latestBill = createdRow;
        if (creatingFromNewBill && createdRow) {
          setRecentlyCreatedBillId(createdRow.bill_id);
          setRecentlyCreatedBillNo(createdRow.bill_no);
        } else {
          setRecentlyCreatedBillId(null);
          setRecentlyCreatedBillNo("");
        }
      } else {
        const refreshed = (selectedBill ? safeRows.find((b) => b.bill_id === selectedBill.bill_id) : null) || safeRows[0] || null;
        setSelectedBillId(refreshed?.bill_id ?? null);
        latestBill = refreshed;
        // After successful update, this is no longer a "newly created and cancellable" bill.
        setRecentlyCreatedBillId(null);
        setRecentlyCreatedBillNo("");
      }
      setHasBillingChanges(false);
      return { ok: true as const, latestBill };
    } catch (error: any) {
      toast({ title: "Failed to save bill", description: error?.message || "Could not persist billing data.", variant: "destructive" });
      return { ok: false as const, latestBill: null as BillMasterRow | null };
    } finally {
      setSaving(false);
    }
  };

  const cancelNewBill = async (options?: { skipConfirm?: boolean }) => {
    if (!selectedPatientCode) return;
    const billToCancel =
      (recentlyCreatedBillId ? savedBills.find((b) => b.bill_id === recentlyCreatedBillId) : null) ||
      (recentlyCreatedBillNo ? savedBills.find((b) => b.bill_no === recentlyCreatedBillNo) : null) ||
      null;
    if (!billToCancel) {
      toast({ title: "Cancel not available", description: "No newly created bill found to cancel.", variant: "destructive" });
      return false;
    }

    if (!options?.skipConfirm) {
      const ok = window.confirm(`Cancel bill ${billToCancel.bill_no}? This will delete bill master and details.`);
      if (!ok) return false;
    }

    try {
      setCancelingBill(true);
      await apiDelete(`/bills/${billToCancel.bill_id}`);
      const rows = await apiGet<BillMasterRow[]>(`/bills?uhid=${encodeURIComponent(selectedPatientCode)}`);
      const safeRows = Array.isArray(rows) ? rows : [];
      setSavedBills(safeRows);
      setSelectedBillId(null);
      setRecentlyCreatedBillId(null);
      setRecentlyCreatedBillNo("");
      setHasBillingChanges(false);
      toast({ title: "Bill cancelled", description: `${billToCancel.bill_no} deleted successfully.` });
      return true;
    } catch (error: any) {
      toast({ title: "Failed to cancel bill", description: error?.message || "Could not cancel bill.", variant: "destructive" });
      return false;
    } finally {
      setCancelingBill(false);
    }
  };

  const handleSelectSavedBill = async (bill: BillMasterRow) => {
    if (canCancelBill && recentlyCreatedBillId && bill.bill_id !== recentlyCreatedBillId) {
      const cancelAndContinue = window.confirm("You have a new bill in the process. Cancel it?");
      if (!cancelAndContinue) return;
      const cancelled = await cancelNewBill({ skipConfirm: true });
      if (!cancelled) return;
    }
    setSelectedBillId(bill.bill_id);
    setHasBillingChanges(false);
  };

  const canCreateBill = !saving && !loading && !!selectedPatientCode && isNewBillSelected;
  const canCancelBill =
    !saving &&
    !cancelingBill &&
    !!recentlyCreatedBillId &&
    !!selectedBill &&
    selectedBill.bill_id === recentlyCreatedBillId;
  const canUpdateBill = !saving && !loading && billingLines.length > 0 && !!selectedBill;
  const canPrintBill = !loading && billingLines.length > 0;
  const canAddDetailRow = !loading && !!selectedPatientCode;
  const selectAllOnFocus = (e: FocusEvent<HTMLInputElement>) => {
    e.currentTarget.select();
  };

  const printBill = (
    billOverride?: BillMasterRow | null,
    options?: { forceBillType?: "OPD" | "IPD" | "Others"; advanceOnly?: boolean; advanceAmount?: number }
  ) => {
    const billForPrint = billOverride || selectedBill;
    const escapeHtml = (value: string) =>
      value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");

    const patientName = selectedPatient?.name || "Unknown";
    const ageGender = selectedPatient ? `${selectedPatient.age}/${selectedPatient.gender}` : "-";
    const patientAddress = selectedPatient?.address || selectedPatient?.location || "-";
    const patientPhone = selectedPatient?.mobile || "-";
    const paymentModeLabel = billForPrint?.payment_mode || paymentMode || "-";
    const firstNonBlank = (...values: Array<string | undefined | null>) => {
      for (const v of values) {
        const t = String(v ?? "").trim();
        if (t) return t;
      }
      return "";
    };
    const isAdvanceOnlyPrint = Boolean(options?.advanceOnly);
    const normalizedPrintBillType = normalizeBillType(options?.forceBillType || billForPrint?.bill_type || billType);
    const printLayoutName = normalizedPrintBillType === "IPD"
        ? "IPD_BILL_LAYOUT"
        : "OPD_BILL_LAYOUT";
    const printBillHeading = isAdvanceOnlyPrint
      ? "Advance Payment Receipt"
      : normalizedPrintBillType === "IPD"
        ? "FINAL BILL"
        : "OPD Payment Receipt";
    const isIpdLayout = normalizedPrintBillType === "IPD";
    const cashBillTopMargin = normalizedPrintBillType === "OPD" ? "2px" : "10px";
    const headerTopOffset = normalizedPrintBillType === "OPD" ? "-6px" : "0px";
    const headerImageWidth = "44%";
    const headerAddressLineHeight = "1.25";
    const printPageRule = isAdvanceOnlyPrint
      ? "@page { size: A5 landscape; margin: 8mm; }"
      : normalizedPrintBillType === "OPD"
        ? "@page { size: A5 landscape; margin: 8mm; }"
        : normalizedPrintBillType === "IPD"
          ? "@page { size: A4 portrait; margin: 8mm; }"
          : "@page { margin: 8mm; }";
    const printScaleRule = normalizedPrintBillType === "IPD" ? "zoom: 80%;" : "";
    const consultant = (billForPrint?.consultant || consultantName || "—").trim() || "—";
    const ipdNo = firstNonBlank(
      selectedIpdAdmission?.ipd_id,
      selectedIpdAdmission?.id,
      billForPrint?.ipd_admission_id
    ) || "-";
    const admissionDateValue = firstNonBlank(selectedIpdAdmission?.admission_date) || "-";
    const dischargeDateValue =
      firstNonBlank(
        selectedIpdAdmission?.dischaged_date,
        selectedIpdAdmission?.discharged_date,
        selectedIpdAdmission?.expected_discharge
      ) || "-";
    const roomTypeValue =
      firstNonBlank(
        selectedIpdAdmission?.admission_room_type,
        selectedIpdAdmission?.room_type,
        selectedIpdAdmission?.ward
      ) || "-";
    const dischargeRoomTypeValue = firstNonBlank(selectedIpdAdmission?.discharge_room_type) || "-";
    const primaryPanelValue = String(billForPrint?.insurance_provider || "").trim() || "-";
    const insuranceClaimNoValue = String(billForPrint?.insurance_claim_no || "").trim() || "-";
    const specialityValue = String(billForPrint?.speciality || "").trim() || "-";
    const advanceOnlyAmount = Math.max(0, Number(options?.advanceAmount ?? 0) || 0);
    const discountAmount = isAdvanceOnlyPrint ? 0 : (Number(billForPrint?.discount_amount ?? extraDiscount ?? 0) || 0);
    const billHeaderImageSrc = `${window.location.origin}${import.meta.env.BASE_URL}bill.jpeg`;
    const billNoText = (billForPrint?.bill_no || "—").trim() || "—";
    const billedByUser =
      (typeof window !== "undefined" ? ((window as any).LoggedInUser as string | undefined) : undefined) ||
      (typeof window !== "undefined" ? sessionStorage.getItem("pkd_auth_user") || "" : "") ||
      "admin";

    const formatDatePart = (raw: string) => {
      const text = String(raw || "").trim();
      const m = text.match(/^(\d{4}-\d{2}-\d{2})/);
      if (m) return m[1];
      const dt = new Date(text);
      if (Number.isNaN(dt.getTime())) return "-";
      const y = dt.getFullYear();
      const mo = String(dt.getMonth() + 1).padStart(2, "0");
      const d = String(dt.getDate()).padStart(2, "0");
      return `${y}-${mo}-${d}`;
    };
    const formatTimePart = (raw: string) => {
      const text = String(raw || "").trim();
      const m12 = text.match(/(\d{1,2}:\d{2}:\d{2}\s?(?:AM|PM))/i);
      if (m12) return m12[1].toUpperCase().replace(/\s+/, " ");
      const m24 = text.match(/(\d{2}):(\d{2}):(\d{2})/);
      if (m24) {
        const h24 = Number(m24[1]) || 0;
        const mm = m24[2];
        const ss = m24[3];
        const ampm = h24 >= 12 ? "PM" : "AM";
        const h12 = ((h24 + 11) % 12) + 1;
        return `${String(h12).padStart(2, "0")}:${mm}:${ss} ${ampm}`;
      }
      const dt = new Date(text);
      if (Number.isNaN(dt.getTime())) return "-";
      const h24 = dt.getHours();
      const ampm = h24 >= 12 ? "PM" : "AM";
      const hh = String(((h24 + 11) % 12) + 1).padStart(2, "0");
      const mm = String(dt.getMinutes()).padStart(2, "0");
      const ss = String(dt.getSeconds()).padStart(2, "0");
      return `${hh}:${mm}:${ss} ${ampm}`;
    };
    const billDateTimeRaw = String(billForPrint?.bill_date || billDate || "");
    const printDate = formatDatePart(billDateTimeRaw);
    const printTime = formatTimePart(billDateTimeRaw);
    const billDateTimeValue = billDateTimeRaw.trim() || "-";

    const rows = isAdvanceOnlyPrint
      ? [
          {
            line: 1,
            description: "Initial Deposit",
            qty: 1,
            rate: advanceOnlyAmount,
            gst: 0,
            discount: 0,
            amount: advanceOnlyAmount,
          },
        ]
      : (billForPrint?.details || []).length
      ? (billForPrint?.details || []).map((d, idx) => {
          const qty = Number(d.qty || 0);
          const rate = Number(d.unit_price || 0);
          const amount = Number(d.line_total || 0);
          const explicitDiscount = Number(d.discount_amount || 0);
          const inferredDiscount = Math.max(0, (qty * rate) - amount);
          const gst = Number(d.tax_percent || 0);
          return {
            line: idx + 1,
            description: d.service_name || d.service_code || "Service",
            qty,
            rate,
            gst: Number.isFinite(gst) ? gst : 0,
            discount: explicitDiscount > 0 ? explicitDiscount : inferredDiscount,
            amount,
          };
        })
      : billingLines.map((line, idx) => ({
          line: idx + 1,
          description: line.description,
          qty: Number(line.qty || 0),
          rate: Number(line.unit_price || 0),
          gst: Number(line.gst || 0),
          discount: Number(line.discount_amount || 0),
          amount: Number(line.amount || 0),
        }));

    const showGstColumn = isAdvanceOnlyPrint;
    const detailTotal = rows.reduce((sum, row) => sum + row.amount, 0);
    const subtotalAmount = isAdvanceOnlyPrint ? detailTotal : (Number(billForPrint?.subtotal ?? detailTotal ?? 0) || 0);
    const roundOffAmount = Number(billForPrint?.round_off ?? 0) || 0;
    const netAmount = isAdvanceOnlyPrint
      ? subtotalAmount
      : (Number(billForPrint?.total_amount ?? (subtotalAmount - discountAmount + roundOffAmount)) || 0);
    const advanceAmountValue = Number(billForPrint?.advance_payment ?? advanceAmount ?? 0) || 0;
    const amountPaidValue = Number(billForPrint?.paid_amount ?? paidAmount ?? 0) || 0;
    const balanceAmountValue = isAdvanceOnlyPrint
      ? Math.max(0, netAmount - amountPaidValue)
      : (Number(billForPrint?.balance_amount ?? (netAmount - amountPaidValue)) || 0);
    const rowsHtml = rows
      .map(
        (r) => `
          <tr>
            <td>${r.line}</td>
            <td>${r.description}</td>
            <td style="text-align:right;">${r.qty}</td>
            <td style="text-align:right;">${money(r.rate)}</td>
            ${showGstColumn ? `<td style="text-align:right;">${r.gst}</td>` : ""}
            <td style="text-align:right;">${money(r.discount)}</td>
            <td style="text-align:right;">${money(r.amount)}</td>
          </tr>`
      )
      .join("");
    const summaryRowsHtml = isAdvanceOnlyPrint
      ? `
                  <tr class="summary-total-row">
                    <td class="label"><strong>Initial Payment</strong></td>
                    <td class="colon"><strong>:</strong></td>
                    <td class="value"><strong>${money(subtotalAmount)}</strong></td>
                  </tr>
        `
      : normalizedPrintBillType === "OPD"
        ? `
                  <tr class="summary-total-row">
                    <td class="label"><strong>Total Amount</strong></td>
                    <td class="colon"><strong>:</strong></td>
                    <td class="value"><strong>${money(subtotalAmount)}</strong></td>
                  </tr>
        `
      : `
                  <tr${isIpdLayout ? ` class="ipd-total-amount-row"` : ""}>
                    <td class="label">Total Amount</td>
                    <td class="colon">:</td>
                    <td class="value">${money(subtotalAmount)}</td>
                  </tr>
                  <tr>
                    <td class="label">Discount Amount</td>
                    <td class="colon">:</td>
                    <td class="value">${money(discountAmount)}</td>
                  </tr>
                  <tr>
                    <td class="label">Net Amount</td>
                    <td class="colon">:</td>
                    <td class="value">${money(netAmount)}</td>
                  </tr>
                  ${
                    isIpdLayout
                      ? `<tr>
                    <td class="label">Initial Deposit</td>
                    <td class="colon">:</td>
                    <td class="value">${money(advanceAmountValue)}</td>
                  </tr>`
                      : ""
                  }
                  <tr>
                    <td class="label">Amount Paid</td>
                    <td class="colon">:</td>
                    <td class="value">${money(amountPaidValue)}</td>
                  </tr>
                  <tr>
                    <td class="label">Balance to be Paid</td>
                    <td class="colon">:</td>
                    <td class="value">${money(balanceAmountValue)}</td>
                  </tr>
        `;
    const billDetailsClass = isIpdLayout ? "bill-details ipd-details" : "bill-details opd-details";

    const billDetailsHtml =
      normalizedPrintBillType === "IPD"
        ? `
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
                  <span class="label"><strong>UHID</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(selectedPatientCode || "-")}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Age/Gender</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(ageGender)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>IPD No.</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(ipdNo)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Contact No.</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(patientPhone)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Bill No.</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(billNoText)}</span>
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
                  <span class="label"><strong>Bill Date & Time</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(billDateTimeValue)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Primary Doctor Name</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(consultant)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Admission Date</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(admissionDateValue)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Speciality</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(specialityValue)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Admission Room Type</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(roomTypeValue)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Primary Panel</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(primaryPanelValue)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Discharge Date</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(dischargeDateValue)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Insurance Claim No.</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(insuranceClaimNoValue)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Discharge Room Type</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(dischargeRoomTypeValue)}</span>
                </span>
              </div>
            </div>
          `
        : `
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
                  <span class="label"><strong>Bill No.</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(billNoText)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Age/Gender</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(ageGender)}</span>
                </span>
              </div>
              <div class="detail-right">
                <span class="detail-item">
                  <span class="label"><strong>Date</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(printDate)}</span>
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
                  <span class="value">${escapeHtml(printTime)}</span>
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
                  <span class="label"><strong>Payment Mode</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(paymentModeLabel)}</span>
                </span>
              </div>
            </div>
            <div class="detail-row">
              <div class="detail-left">
                <span class="detail-item">
                  <span class="label"><strong>Consultant Name</strong></span>
                  <span class="colon"><strong>:</strong></span>
                  <span class="value">${escapeHtml(consultant)}</span>
                </span>
              </div>
              <div class="detail-right"></div>
            </div>
          `;

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="pkd-bill-layout" content="${printLayoutName}" />
          <title></title>
          <style>
            ${printPageRule}
            html, body { margin: 0; padding: 0; }
            body { font-family: "Courier New", Courier, monospace; padding: 12px; color: #000; ${printScaleRule} }
            .bill-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-top: ${headerTopOffset}; }
            .header-image-wrap { width: ${headerImageWidth}; min-width: ${headerImageWidth}; text-align: left; }
            .header-image { display: block; width: 100%; height: auto; object-fit: contain; }
            .hospital-address { margin: 0; font-size: 13px; line-height: ${headerAddressLineHeight}; text-align: right; color: #6b7280; white-space: pre-line; }
            .hospital-address strong { font-weight: 700; }
            .cash-bill { margin: ${cashBillTopMargin} 0 6px; text-align: center; font-family: "Courier New", Courier, monospace; font-size: 18px; font-weight: 700; }
            .header-line { border: 0; border-top: 1px solid #9ca3af; margin: 0 0 14px; }
            .bill-details { margin-bottom: 14px; font-size: 13px; color: #000; }
            .detail-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; margin-bottom: 1px; }
            .detail-left { flex: 1; text-align: left; }
            .detail-right { min-width: 280px; text-align: right; }
            .detail-item { display: inline-grid; grid-template-columns: 120px 12px 1fr; align-items: baseline; }
            .detail-item .label { text-align: left; }
            .detail-item .colon { text-align: center; }
            .detail-item .value { text-align: left; }
            .detail-right .detail-item { grid-template-columns: 112px 12px 120px; justify-content: end; align-items: baseline; white-space: nowrap; }
            .detail-right .detail-item .label { text-align: right; }
            .detail-right .detail-item .colon { text-align: center; width: 12px; }
            .detail-right .detail-item .value { text-align: right; min-width: 0; white-space: nowrap; padding-left: 2px; }
            .opd-details .detail-row { justify-content: center; gap: 24px; }
            .opd-details .detail-left,
            .opd-details .detail-right { flex: 0 0 46%; max-width: 46%; min-width: 0; text-align: left; }
            .opd-details .detail-item,
            .opd-details .detail-right .detail-item { grid-template-columns: 140px 12px 1fr; justify-content: start; align-items: baseline; }
            .opd-details .detail-right .detail-item .label { text-align: left; }
            .opd-details .detail-right .detail-item .colon { text-align: center; }
            .opd-details .detail-right .detail-item .value { text-align: left; white-space: nowrap; }
            .ipd-details .detail-row { justify-content: center; gap: 24px; }
            .ipd-details .detail-left,
            .ipd-details .detail-right { flex: 0 0 46%; max-width: 46%; min-width: 0; text-align: left; }
            .ipd-details .detail-item,
            .ipd-details .detail-right .detail-item { grid-template-columns: 170px 12px 1fr; justify-content: start; }
            .ipd-details .detail-item,
            .ipd-details .detail-right .detail-item { align-items: start; white-space: normal; }
            .ipd-details .detail-right .detail-item .label { text-align: left; }
            .ipd-details .detail-right .detail-item .value { text-align: left; }
            .ipd-details .detail-item .value,
            .ipd-details .detail-right .detail-item .value { white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
            .details-bottom-line { border: 0; border-top: 1px solid #9ca3af; margin: 8px 0 10px; }
            .summary-block { margin: 10px 0 8px; font-size: 13px; color: #000; display: flex; justify-content: flex-end; }
            .summary-content { width: 380px; }
            .summary-table { width: 100%; border-collapse: collapse; }
            .summary-table td { border: 0; padding: 1px 0; font-size: 13px; line-height: 1.25; }
            .summary-table .label { width: 190px; text-align: right; font-weight: 700; }
            .summary-table .colon { width: 12px; text-align: center; font-weight: 700; }
            .summary-table .value { width: 178px; text-align: right; }
            .summary-table .summary-total-row td { font-size: 15px; font-weight: 700; }
            .summary-table .ipd-total-amount-row td { font-size: 15px; font-weight: 700; }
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
            <div class="header-image-wrap">
              <img class="header-image" src="${billHeaderImageSrc}" alt="PKD Nursing Home Header" />
            </div>
            <div class="hospital-address">77, Mahatma Gandhi Mandapam Street
Pollachi-642001.
<strong>Phone:</strong> 04259-226848
<strong>Mobile:</strong> 72005-16848</div>
          </div>
          <div class="cash-bill">${printBillHeading}</div>
          <hr class="header-line" />
          <div class="${billDetailsClass}">
            ${billDetailsHtml}
          </div>
          <hr class="details-bottom-line" />
          <table>
            <thead>
              <tr>
                <th>Sl. No.</th>
                <th>Description</th>
                <th style="text-align:right;">Qty</th>
                <th style="text-align:right;">Rate</th>
                ${showGstColumn ? `<th style="text-align:right;">GST</th>` : ""}
                <th style="text-align:right;">Discount</th>
                <th style="text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="summary-block">
            <div class="summary-content">
              <table class="summary-table">
                <tbody>
                  ${summaryRowsHtml}
                </tbody>
              </table>
            </div>
          </div>
          <hr class="summary-line" />
          <div class="billed-by"><strong>Billed By:</strong> ${escapeHtml(billedByUser)}</div>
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

    const originalTitle = document.title;
    const doPrint = () => {
      document.title = " ";
      if (iframe.contentWindow?.document) {
        iframe.contentWindow.document.title = " ";
      }
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        document.title = originalTitle;
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1000);
    };

    const images = Array.from(doc.images || []);
    if (!images.length) {
      setTimeout(doPrint, 150);
      return;
    }

    let pending = images.filter((img) => !img.complete).length;
    if (pending === 0) {
      setTimeout(doPrint, 150);
      return;
    }

    const done = () => {
      pending -= 1;
      if (pending <= 0) {
        setTimeout(doPrint, 100);
      }
    };

    images.forEach((img) => {
      if (img.complete) return;
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    });

    // Fallback: print even if image events don't fire.
    setTimeout(() => {
      if (pending > 0) {
        doPrint();
      }
    }, 1500);
  };

  const handlePrintBill = async () => {
    if (hasBillingChanges && canUpdateBill) {
      const saveAndPrint = window.confirm("Do you want to save the changes and print bill?");
      if (!saveAndPrint) return;
      const updated = await saveOrUpdateBill("update", { skipDirtyConfirm: true });
      if (!updated.ok) return;
      printBill(updated.latestBill);
      return;
    }
    printBill();
  };

  const handleAdvancePrint = () => {
    const adv = Math.max(0, Number(advanceAmount) || 0);
    if (adv <= 0) {
      toast({ title: "Invalid Advance Amount", description: "Advance Amount must be greater than 0.", variant: "destructive" });
      return;
    }
    // Explicitly bypass Print Bill save/confirm flow and print using IPD bill layout/header.
    printBill(selectedBill, { forceBillType: "IPD", advanceOnly: true, advanceAmount: adv });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Global billing hotkeys: Alt + key
      if (!(e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey)) return;

      const key = e.key.toLowerCase();
      if (key === "a" && canAddDetailRow) {
        e.preventDefault();
        addDetailRow();
        return;
      }
      if (key === "n" && canCreateBill) {
        e.preventDefault();
        void saveOrUpdateBill("create");
        return;
      }
      if (key === "c" && canCancelBill) {
        e.preventDefault();
        void cancelNewBill();
        return;
      }
      if (key === "u" && canUpdateBill) {
        e.preventDefault();
        void saveOrUpdateBill("update");
        return;
      }
      if (key === "p" && canPrintBill) {
        e.preventDefault();
        void handlePrintBill();
        return;
      }
      if (key === "d" && billingLines.length > 0) {
        e.preventDefault();
        deleteDetailRow(billingLines.length - 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    canAddDetailRow,
    canCancelBill,
    canCreateBill,
    canPrintBill,
    canUpdateBill,
    billingLines.length,
    addDetailRow,
    cancelNewBill,
    printBill,
    saveOrUpdateBill,
    handlePrintBill,
  ]);

  return (
    <DashboardLayout title="Billing" subtitle="Patient Billing">
      <div className="space-y-6">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">Patient Selection</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 gap-4">
              <div className="space-y-2">
                <Label>Patient Name - UHID</Label>
                <p className="text-xs text-muted-foreground">Search and select a patient using name or patient code.</p>
                <Input
                  ref={patientLookupRef}
                  list="billing-patient-options"
                  value={patientLookup}
                  onChange={(e) => onPatientLookupChange(e.target.value)}
                  onBlur={(e) => {
                    const resolvedCode = resolvePatientCodeFromLookup(e.currentTarget.value, patientOptions);
                    if (resolvedCode) {
                      const matched = patientOptions.find((p) => p.patient_code === resolvedCode);
                      setSelectedPatientCode(resolvedCode);
                      setPatientLookup(matched ? `${matched.name} - ${matched.patient_code}` : resolvedCode);
                      setHasBillingChanges(false);
                      return;
                    }
                    setSelectedPatientCode("");
                    setSavedBills([]);
                    setSelectedBillId(null);
                    setHasBillingChanges(false);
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
                <datalist id="billing-doctor-options">
                  {doctors.map((d) => (
                    <option key={d.id} value={d.name} />
                  ))}
                </datalist>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="space-y-1">
                    <Label>Bill No.</Label>
                    <p className="text-xs text-muted-foreground">Select an existing bill number for the selected patient.</p>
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
                      <option value={NEW_BILL_OPTION_VALUE}>New Bill</option>
                    </select>
                  </div>
                  <div className="space-y-1 flex items-end">
                    <Button
                      className="w-full"
                      onClick={() => void saveOrUpdateBill("create")}
                      disabled={!canCreateBill}
                      title="Alt+N"
                    >
                      {saving ? "Saving..." : "Create Bill"}
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">Patient Details</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-start text-sm">
              <div className="space-y-1">
              <p><span className="text-muted-foreground">UHID:</span> {selectedPatient?.patient_code || "—"}</p>
              <p><span className="text-muted-foreground">Name:</span> {selectedPatient?.name || "—"}</p>
              <p><span className="text-muted-foreground">Age/Gender:</span> {selectedPatient ? `${selectedPatient.age} / ${selectedPatient.gender}` : "—"}</p>
              <p><span className="text-muted-foreground">Mobile:</span> {selectedPatient?.mobile || "—"}</p>
              <p><span className="text-muted-foreground">Address:</span> {selectedPatient?.address || "—"}</p>
              <p><span className="text-muted-foreground">GPay:</span> {GPAY_NUMBER}</p>
              </div>
              {showPaymentQr ? (
                <div className="rounded-md border p-2 w-fit justify-self-start md:justify-self-end">
                  <p className="text-xs text-muted-foreground mb-2">UPI Payment QR (Scan & Pay)</p>
                  <img src={paymentQrUrl} alt="Payment QR Code" width={180} height={180} />
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <Card className="border-none shadow-sm">
            <CardHeader>
            <CardTitle className="text-base">Itemized Bill</CardTitle>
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
            <div className="mb-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Bill Date</Label>
                <p className="text-xs text-muted-foreground">Billing date used for bill header and record timestamp.</p>
                <Input
                  type="date"
                  value={billDate}
                  onChange={(e) => {
                    setBillDate(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  aria-label="Bill Date"
                />
              </div>
              <div className="space-y-1">
                <Label>Bill Type</Label>
                <p className="text-xs text-muted-foreground">Bill category for this bill.</p>
                <select
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={billType}
                  onChange={(e) => {
                    setBillType(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  aria-label="Bill Type"
                >
                  <option value="OPD">OPD</option>
                  <option value="IPD">IPD</option>
                  <option value="Others">Others</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Payment Mode</Label>
                <p className="text-xs text-muted-foreground">How payment is planned/received for this bill.</p>
                <select
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={paymentMode}
                  onChange={(e) => {
                    setPaymentMode(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  aria-label="Payment Mode"
                >
                  <option value="Cash">Cash</option>
                  <option value="Card">Card</option>
                  <option value="UPI">UPI</option>
                  <option value="Net Banking">Net Banking</option>
                  <option value="Insurance">Insurance</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Insurance Provider</Label>
                <p className="text-xs text-muted-foreground">Mapped to bills_master.insurance_provider.</p>
                <Input
                  value={insuranceProvider}
                  onChange={(e) => {
                    setInsuranceProvider(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  placeholder="Insurance Provider"
                  aria-label="Insurance Provider"
                  disabled={!isInsuranceMode}
                  className={!isInsuranceMode ? "bg-muted" : ""}
                />
              </div>
              <div className="space-y-1">
                <Label>Claim No.</Label>
                <p className="text-xs text-muted-foreground">Mapped to bills_master.insurance_claim_no.</p>
                <Input
                  value={insuranceClaimNo}
                  onChange={(e) => {
                    setInsuranceClaimNo(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  placeholder="Claim No."
                  aria-label="Insurance Claim Number"
                  disabled={!isInsuranceMode}
                  className={!isInsuranceMode ? "bg-muted" : ""}
                />
              </div>
              <div className="space-y-1">
                <Label>Consultant</Label>
                <p className="text-xs text-muted-foreground">Consulting doctor for this billing transaction.</p>
                <Input
                  list="billing-doctor-options"
                  value={consultantName}
                  onChange={(e) => {
                    setConsultantName(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  placeholder="Consultant"
                  aria-label="Consultant"
                />
              </div>
              <div className="space-y-1">
                <Label>Amount Paid</Label>
                <p className="text-xs text-muted-foreground">Amount already paid by patient.</p>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={paidAmount}
                  readOnly
                  disabled
                  className="bg-muted"
                  placeholder="Amount Paid"
                  aria-label="Amount Paid"
                />
              </div>
              <div className="space-y-1">
                <Label>Initial Deposit</Label>
                <p className="text-xs text-muted-foreground">Mapped to bills_master.advance_payment.</p>
                <div className="flex items-center gap-2">
                  <Input
                    ref={advanceAmountRef}
                    type="number"
                    min="0"
                    step="0.01"
                    className="w-36"
                    value={advanceAmount}
                    onChange={(e) => {
                      setAdvanceAmount(e.target.value);
                      setHasBillingChanges(true);
                    }}
                    onFocus={selectAllOnFocus}
                    placeholder="Initial Deposit"
                    aria-label="Initial Deposit"
                    disabled={disableInitialDeposit}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    title="Print"
                    aria-label="Print Advance"
                    disabled={!canPrintAdvance}
                    onClick={handleAdvancePrint}
                  >
                    <Printer className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Discount Amount</Label>
                <p className="text-xs text-muted-foreground">Additional overall bill discount.</p>
                <Input
                  ref={discountAmountRef}
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={disableAdjustments}
                  className={disableAdjustments ? "bg-muted" : ""}
                  value={extraDiscount}
                  onChange={(e) => {
                    setExtraDiscount(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onBlur={() => {
                    const isIpdBill = String(billType || "").trim().toUpperCase() === "IPD";
                    const isPaid = String(currentPaymentStatus || "").trim().toLowerCase() === "paid";
                    if (isIpdBill && !isPaid) return;
                    const discount = Number(extraDiscount) || 0;
                    const advance = Number(advanceAmount) || 0;
                    const paid = Number(paidAmount) || 0;
                    if (totalAmount - discount - advance - paid < 0) {
                      window.alert("Discount Amount cannot be greater than total payable amount.");
                      setTimeout(() => {
                        discountAmountRef.current?.focus();
                        discountAmountRef.current?.select();
                      }, 0);
                    }
                  }}
                  onFocus={selectAllOnFocus}
                  placeholder="Discount"
                  aria-label="Discount Amount"
                />
              </div>
              <div className="space-y-1">
                <Label>DR Amount Total</Label>
                <p className="text-xs text-muted-foreground">Total of DR Amount from bill detail rows (read-only).</p>
                <Input
                  value={drAmountTotalForFrame.toFixed(2)}
                  readOnly
                  disabled
                  className="bg-muted"
                  aria-label="DR Amount Total (Read Only)"
                />
              </div>
              <div className="space-y-1">
                <Label>NH Amount Total</Label>
                <p className="text-xs text-muted-foreground">Total of NH Amount from bill detail rows (read-only).</p>
                <Input
                  value={nhAmountTotalForFrame.toFixed(2)}
                  readOnly
                  disabled
                  className="bg-muted"
                  aria-label="NH Amount Total (Read Only)"
                />
              </div>
              <div className="space-y-1">
                <Label>Payment Status</Label>
                <p className="text-xs text-muted-foreground">Payment state based on bill/paid amount (read-only).</p>
                <Input value={currentPaymentStatus} readOnly disabled aria-label="Payment Status (Read Only)" className="bg-muted" />
              </div>
              <div className="space-y-1">
                <Label>Speciality</Label>
                <p className="text-xs text-muted-foreground">Mapped to bills_master.speciality.</p>
                <Input
                  value={speciality}
                  onChange={(e) => {
                    setSpeciality(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  placeholder="Speciality"
                  aria-label="Speciality"
                />
              </div>
              <div className="space-y-1">
                <Label>Notes</Label>
                <p className="text-xs text-muted-foreground">Optional remarks for billing/audit reference.</p>
                <Input
                  value={billNotes}
                  onChange={(e) => {
                    setBillNotes(e.target.value);
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  placeholder="Notes"
                  aria-label="Bill Notes"
                />
              </div>
            </div>
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading billing records...</p>
            ) : billingLines.length === 0 ? (
              <p className="text-sm text-muted-foreground">No bill details found for selected patient.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <div>Sl.no</div>
                      <div className="text-xs text-muted-foreground font-normal">Detail line number</div>
                    </TableHead>
                    <TableHead>
                      <div>Description</div>
                      <div className="text-xs text-muted-foreground font-normal">Service name from services master</div>
                    </TableHead>
                    <TableHead>
                      <div>Qty</div>
                      <div className="text-xs text-muted-foreground font-normal">Service quantity (integer)</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>Unit Price</div>
                      <div className="text-xs text-muted-foreground font-normal">Per-unit service amount</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>GST</div>
                      <div className="text-xs text-muted-foreground font-normal">Tax percentage (integer)</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>Discount</div>
                      <div className="text-xs text-muted-foreground font-normal">Line-level discount amount</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>Amount</div>
                      <div className="text-xs text-muted-foreground font-normal">Final line total</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>DR Amount</div>
                      <div className="text-xs text-muted-foreground font-normal">Doctor share amount</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>NH Amount</div>
                      <div className="text-xs text-muted-foreground font-normal">Nursing home share amount</div>
                    </TableHead>
                    <TableHead className="text-right">
                      <div>Delete</div>
                      <div className="text-xs text-muted-foreground font-normal">Remove line</div>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {billingLines.map((line, idx) => (
                    <TableRow key={idx}>
                      <TableCell>{line.line_no || idx + 1}</TableCell>
                      <TableCell>
                        <Input
                          list="billing-service-options"
                          value={line.description}
                          ref={(el) => {
                            detailDescriptionRefs.current[idx] = el;
                          }}
                          onChange={(e) => onDescriptionChange(idx, e.target.value)}
                          onFocus={selectAllOnFocus}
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
                          onFocus={selectAllOnFocus}
                          className="h-8"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unit_price}
                          onChange={(e) => updateLine(idx, { unit_price: Number(e.target.value) || 0 })}
                          onFocus={selectAllOnFocus}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          value={line.gst}
                          onChange={(e) => updateLine(idx, { gst: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
                          onFocus={selectAllOnFocus}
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
                          onFocus={selectAllOnFocus}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.amount}
                          onChange={(e) => updateLineAmount(idx, Number(e.target.value) || 0)}
                          onFocus={selectAllOnFocus}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.dr_amount ?? 0}
                          onChange={(e) => updateLineDrAmount(idx, Number(e.target.value) || 0)}
                          onFocus={selectAllOnFocus}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.nh_amount ?? 0}
                          disabled
                          onFocus={selectAllOnFocus}
                          className="h-8 text-right"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive"
                          onClick={() => {
                            const ok = window.confirm(`Delete detail row ${idx + 1}?`);
                            if (!ok) return;
                            deleteDetailRow(idx);
                          }}
                          aria-label={`Delete bill detail row ${idx + 1}`}
                          title="Delete row"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={9} className="font-semibold">Total Amount</TableCell>
                    <TableCell className="text-right font-semibold">{money(totalAmount)}</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell colSpan={9} className="font-bold text-[17px]">Total Payable</TableCell>
                    <TableCell className="text-right font-bold text-[17px]">{money(totalPayableInDetails)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            )}
            <div className="mt-3 flex justify-end">
              <div className="flex items-center gap-2">
                <Label className="mb-0 whitespace-nowrap">Payment</Label>
                <Input
                  type="text"
                  value={paymentValue}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw.trim() === "") {
                      setPaymentValue("");
                      setHasBillingChanges(true);
                      return;
                    }
                    const parsed = Number(raw);
                    if (!Number.isFinite(parsed)) return;
                    const maxPayable = Math.max(0, Number(totalPayableInDetails) || 0);
                    const clamped = Math.min(Math.max(0, parsed), maxPayable);
                    setPaymentValue(parsed > maxPayable ? maxPayable.toFixed(2) : String(clamped));
                    setHasBillingChanges(true);
                  }}
                  onFocus={selectAllOnFocus}
                  aria-label="Payment"
                  className="h-9 w-40"
                />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <Button type="button" variant="outline" onClick={addDetailRow} disabled={!canAddDetailRow} title="Alt+A">
                + Add Detail Row
              </Button>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  onClick={() => void cancelNewBill()}
                  disabled={!canCancelBill}
                  title="Alt+C"
                >
                  {cancelingBill ? "Cancelling..." : "Cancel Bill"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void saveOrUpdateBill("update")}
                  disabled={!canUpdateBill}
                  title="Alt+U"
                >
                  {saving ? "Saving..." : "Update Bill"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handlePrintBill()}
                  disabled={!canPrintBill}
                  title="Alt+P"
                >
                  Print Bill
                </Button>
                <span className="text-sm text-muted-foreground">
                  {selectedBill ? `Latest Bill: ${selectedBill.bill_no}` : "No saved bill for this patient yet"}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Saved Bills</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {savedBills.length === 0 ? (
              <p className="text-muted-foreground">No bills saved for this patient.</p>
            ) : (
              savedBills.map((b) => (
                <div
                  key={b.bill_id}
                  className={`w-full rounded border p-2 ${selectedBillId === b.bill_id ? "border-primary" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      className="flex-1 text-left"
                      onClick={() => void handleSelectSavedBill(b)}
                    >
                      <p className="font-medium">{b.bill_no}</p>
                      <p className="text-muted-foreground">
                        {formatDateDdMmYyyy(toDateOnly(b.bill_date))} · {money(Number(b.total_amount || 0))} · {b.payment_status}
                      </p>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive"
                      onClick={() => void deleteSavedBill(b)}
                      aria-label={`Delete bill ${b.bill_no}`}
                      title="Delete bill"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

      </div>
    </DashboardLayout>
  );
};

export default Billing;
