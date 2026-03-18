import { useEffect, useMemo, useState } from "react";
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

interface AppointmentRow {
  id: string;
  patient_code?: string;
  patient_id?: string;
  patient_name: string;
  doctor_name: string;
  appointment_date: string;
  appointment_time: string;
  appointment_type: string;
  status: string;
}

interface OPDRow {
  id: string;
  patient_code: string;
  patient_id: string;
  patient_name: string;
  doctor_name: string;
  visit_date: string;
  visit_time: string;
  token_no: string;
  status: string;
}

interface IPDRow {
  id: string;
  patient_code?: string;
  patient_id: string;
  patient_name: string;
  ward: string;
  bed_number: string;
  diagnosis: string;
  treating_doctor: string;
  admission_date: string;
  expected_discharge?: string;
  status: string;
}

interface ServiceRow {
  service_id: number;
  service_code: string;
  service_name: string;
  category: string;
  fee_amount: string | number;
}

type BillLine = {
  service_id: number;
  service_code: string;
  service_name: string;
  category: string;
  description: string;
  qty: number;
  qtyLabel: string;
  rate: number;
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
  line_total: string | number;
};

type BillMasterRow = {
  bill_id: number;
  bill_no: string;
  patient_code: string;
  patient_name?: string;
  bill_type: string;
  bill_date: string;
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
  const end = toDateOnly(endText) || toDateOnly(new Date().toISOString());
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

const Billing = () => {
  const location = useLocation();
  const queryPatientCode = new URLSearchParams(location.search).get("patient_code") || "";

  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [opdVisits, setOpdVisits] = useState<OPDRow[]>([]);
  const [ipdAdmissions, setIpdAdmissions] = useState<IPDRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [savedBills, setSavedBills] = useState<BillMasterRow[]>([]);
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadIssues, setLoadIssues] = useState<LoadIssue[]>([]);
  const [patientLookup, setPatientLookup] = useState(queryPatientCode);
  const [selectedPatientCode, setSelectedPatientCode] = useState(queryPatientCode);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const sources = [
          { key: "patients", path: "/patients" },
          { key: "appointments", path: "/appointments" },
          { key: "opd-visits", path: "/opd-visits" },
          { key: "ipd-admissions", path: "/ipd-admissions" },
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
        const appointmentsResp = getData(1) as AppointmentRow[];
        const opdResp = getData(2) as OPDRow[];
        const ipdResp = getData(3) as IPDRow[];
        const servicesResp = getData(4) as ServiceRow[];

        setPatients(patientsResp);
        setAppointments(appointmentsResp);
        setOpdVisits(opdResp);
        setIpdAdmissions(ipdResp);
        setServices(servicesResp);
        setLoadIssues(issues);

        if (!queryPatientCode && patientsResp?.length) {
          const firstCode = patientsResp[0].patient_code;
          setSelectedPatientCode(firstCode);
          setPatientLookup(firstCode);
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
      if (!selectedPatientCode) {
        setSavedBills([]);
        setSelectedBillId(null);
        return;
      }
      try {
        const rows = await apiGet<BillMasterRow[]>(`/bills?patient_code=${encodeURIComponent(selectedPatientCode)}`);
        const safeRows = Array.isArray(rows) ? rows : [];
        setSavedBills(safeRows);
        setSelectedBillId((safeRows.length ? safeRows[0].bill_id : null) ?? null);
      } catch {
        setSavedBills([]);
        setSelectedBillId(null);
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

  const selectedOpdVisits = useMemo(
    () => opdVisits.filter((v) => v.patient_code === selectedPatientCode),
    [opdVisits, selectedPatientCode]
  );
  const selectedIpdAdmissions = useMemo(
    () => ipdAdmissions.filter((a) => (a.patient_code || "") === selectedPatientCode),
    [ipdAdmissions, selectedPatientCode]
  );
  const selectedAppointments = useMemo(
    () =>
      appointments.filter((a) => {
        if ((a.patient_code || "") === selectedPatientCode) return true;
        return selectedPatient ? a.patient_name?.trim().toLowerCase() === selectedPatient.name.trim().toLowerCase() : false;
      }),
    [appointments, selectedPatientCode, selectedPatient]
  );

  const billingLines = useMemo(() => {
    const lines: BillLine[] = [];

    if (selectedOpdVisits.length > 0) {
      const consultationService = findService(
        services,
        (s) => (s.category || "").toLowerCase() === "consultation" || s.service_name.toLowerCase().includes("consultation")
      );
      const consultationRate = findRate(
        services,
        (s) => (s.category || "").toLowerCase() === "consultation" || s.service_name.toLowerCase().includes("consultation"),
        500
      );
      lines.push({
        service_id: consultationService?.service_id || 0,
        service_code: consultationService?.service_code || "CONSULT",
        service_name: consultationService?.service_name || "Consultation",
        category: consultationService?.category || "Consultation",
        description: "OPD Consultation Charges",
        qty: selectedOpdVisits.length,
        qtyLabel: `${selectedOpdVisits.length}`,
        rate: consultationRate,
        amount: selectedOpdVisits.length * consultationRate,
      });
    }

    if (selectedAppointments.length > 0) {
      const specialistService = findService(services, (s) => s.service_name.toLowerCase().includes("specialist consultation"));
      const specialistRate = findRate(
        services,
        (s) => s.service_name.toLowerCase().includes("specialist consultation"),
        800
      );
      lines.push({
        service_id: specialistService?.service_id || 0,
        service_code: specialistService?.service_code || "APPOINT",
        service_name: specialistService?.service_name || "Appointment Charges",
        category: specialistService?.category || "Consultation",
        description: "Appointment Charges",
        qty: selectedAppointments.length,
        qtyLabel: `${selectedAppointments.length}`,
        rate: specialistRate,
        amount: selectedAppointments.length * specialistRate,
      });
    }

    const generalBedService = findService(services, (s) => s.service_name.toLowerCase().includes("inpatient bed charges (general)"));
    const privateBedService = findService(services, (s) => s.service_name.toLowerCase().includes("inpatient bed charges (private)"));
    const generalBedRate = findRate(
      services,
      (s) => s.service_name.toLowerCase().includes("inpatient bed charges (general)"),
      2200
    );
    const privateBedRate = findRate(
      services,
      (s) => s.service_name.toLowerCase().includes("inpatient bed charges (private)"),
      4500
    );

    selectedIpdAdmissions.forEach((ipd) => {
      const days = dayDiffInclusive(ipd.admission_date, ipd.expected_discharge);
      const isPrivate = (ipd.ward || "").toLowerCase() === "private";
      const rate = isPrivate ? privateBedRate : generalBedRate;
      const bedService = isPrivate ? privateBedService : generalBedService;
      lines.push({
        service_id: bedService?.service_id || 0,
        service_code: bedService?.service_code || (isPrivate ? "IPD-PRIV" : "IPD-GEN"),
        service_name: bedService?.service_name || (isPrivate ? "Inpatient Bed Charges (Private)" : "Inpatient Bed Charges (General)"),
        category: bedService?.category || "Inpatient",
        description: `IPD Bed Charges (${ipd.ward || "General"})`,
        qty: days,
        qtyLabel: `${days} day(s)`,
        rate,
        amount: days * rate,
      });
    });

    return lines;
  }, [selectedOpdVisits, selectedAppointments, selectedIpdAdmissions, services]);

  const totalAmount = useMemo(() => billingLines.reduce((sum, line) => sum + line.amount, 0), [billingLines]);

  const onPatientLookupChange = (value: string) => {
    setPatientLookup(value);
    const typed = value.trim().toLowerCase();
    const matched = patientOptions.find((p) => {
      const label = `${p.name} - ${p.patient_code}`.toLowerCase();
      return label === typed || p.patient_code.toLowerCase() === typed || p.name.toLowerCase() === typed;
    });
    if (matched) {
      setSelectedPatientCode(matched.patient_code);
    }
  };

  const selectedBill = useMemo(
    () => savedBills.find((b) => b.bill_id === selectedBillId) || savedBills[0] || null,
    [savedBills, selectedBillId]
  );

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

    const payload = {
      patient_code: selectedPatientCode,
      bill_type: selectedIpdAdmissions.length ? "IPD" : "OPD",
      payment_status: "Unpaid",
      paid_amount: 0,
      details: billingLines.map((line) => ({
        service_id: line.service_id,
        service_code: line.service_code,
        service_name: line.service_name,
        category: line.category,
        qty: line.qty,
        unit_price: line.rate,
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
    const patientName = selectedPatient?.name || "Unknown";
    const patientCode = selectedPatientCode || "-";
    const billNo = selectedBill?.bill_no || "Preview";
    const billDate = toDateOnly(selectedBill?.bill_date) || toDateOnly(new Date().toISOString());

    const rows = selectedBill?.details?.length
      ? selectedBill.details.map((d, idx) => ({
          line: idx + 1,
          description: d.service_name || d.service_code || "Service",
          qty: Number(d.qty || 0),
          rate: Number(d.unit_price || 0),
          amount: Number(d.line_total || 0),
        }))
      : billingLines.map((line, idx) => ({
          line: idx + 1,
          description: line.description,
          qty: Number(line.qty || 0),
          rate: Number(line.rate || 0),
          amount: Number(line.amount || 0),
        }));

    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    const rowsHtml = rows
      .map(
        (r) => `
          <tr>
            <td>${r.line}</td>
            <td>${r.description}</td>
            <td style="text-align:right;">${r.qty}</td>
            <td style="text-align:right;">${money(r.rate)}</td>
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
            body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
            h1 { margin: 0 0 8px; font-size: 20px; }
            .meta { margin-bottom: 16px; font-size: 13px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th, td { border: 1px solid #ccc; padding: 8px; font-size: 13px; }
            th { background: #f5f5f5; text-align: left; }
            tbody tr:nth-child(odd) { background: #e0f2fe; }
            tbody tr:nth-child(even) { background: #e5e7eb; }
            .total { margin-top: 12px; text-align: right; font-weight: bold; }
          </style>
        </head>
        <body>
          <h1>PKD Hospital Management System</h1>
          <div class="meta">
            <div><strong>Bill No:</strong> ${billNo}</div>
            <div><strong>Date:</strong> ${billDate}</div>
            <div><strong>Patient:</strong> ${patientName} - ${patientCode}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Description</th>
                <th style="text-align:right;">Qty</th>
                <th style="text-align:right;">Rate</th>
                <th style="text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="total">Total: ${money(total)}</div>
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
    <DashboardLayout title="Billing" subtitle="Patient billing from live DB records">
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
                placeholder="Type patient name or code"
              />
              <datalist id="billing-patient-options">
                {patientOptions.map((p) => (
                  <option key={p.patient_code} value={`${p.name} - ${p.patient_code}`} />
                ))}
              </datalist>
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
              <p className="text-sm text-muted-foreground">No billable records found for selected patient.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Description</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {billingLines.map((line, idx) => (
                    <TableRow key={`${line.description}-${idx}`}>
                      <TableCell>{line.description}</TableCell>
                      <TableCell>{line.qtyLabel}</TableCell>
                      <TableCell className="text-right">{money(line.rate)}</TableCell>
                      <TableCell className="text-right">{money(line.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} className="font-semibold">Total Payable</TableCell>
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

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">OPD Visits</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {selectedOpdVisits.length === 0 ? <p className="text-muted-foreground">No OPD visits.</p> : selectedOpdVisits.map((v) => (
                <div key={v.id} className="rounded border p-2">
                  <p>{toDateOnly(v.visit_date)} {v.visit_time}</p>
                  <p className="text-muted-foreground">{v.doctor_name} · Token {v.token_no}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">IPD Admissions</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {selectedIpdAdmissions.length === 0 ? <p className="text-muted-foreground">No IPD admissions.</p> : selectedIpdAdmissions.map((a) => (
                <div key={a.id} className="rounded border p-2">
                  <p>{toDateOnly(a.admission_date)} to {toDateOnly(a.expected_discharge) || "Current"}</p>
                  <p className="text-muted-foreground">{a.ward} · Bed {a.bed_number || "—"} · {a.treating_doctor}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader><CardTitle className="text-base">Appointments</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {selectedAppointments.length === 0 ? <p className="text-muted-foreground">No appointments.</p> : selectedAppointments.map((a) => (
                <div key={a.id} className="rounded border p-2">
                  <p>{toDateOnly(a.appointment_date)} {a.appointment_time}</p>
                  <p className="text-muted-foreground">{a.appointment_type} · {a.doctor_name}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default Billing;
