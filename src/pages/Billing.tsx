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
import { toast } from "@/hooks/use-toast";
import { apiGet } from "@/lib/api";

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
  description: string;
  qty: string;
  rate: number;
  amount: number;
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

const Billing = () => {
  const location = useLocation();
  const queryPatientCode = new URLSearchParams(location.search).get("patient_code") || "";

  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [opdVisits, setOpdVisits] = useState<OPDRow[]>([]);
  const [ipdAdmissions, setIpdAdmissions] = useState<IPDRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [patientLookup, setPatientLookup] = useState(queryPatientCode);
  const [selectedPatientCode, setSelectedPatientCode] = useState(queryPatientCode);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [patientsResp, appointmentsResp, opdResp, ipdResp, servicesResp] = await Promise.all([
          apiGet<PatientRow[]>("/patients"),
          apiGet<AppointmentRow[]>("/appointments"),
          apiGet<OPDRow[]>("/opd-visits"),
          apiGet<IPDRow[]>("/ipd-admissions"),
          apiGet<ServiceRow[]>("/services"),
        ]);

        setPatients(patientsResp || []);
        setAppointments(appointmentsResp || []);
        setOpdVisits(opdResp || []);
        setIpdAdmissions(ipdResp || []);
        setServices(servicesResp || []);

        if (!queryPatientCode && patientsResp?.length) {
          const firstCode = patientsResp[0].patient_code;
          setSelectedPatientCode(firstCode);
          setPatientLookup(firstCode);
        }
      } catch (error: any) {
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

  const patientOptions = useMemo(
    () => patients.filter((p) => p.patient_code && p.name).sort((a, b) => a.name.localeCompare(b.name)),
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
      const consultationRate = findRate(
        services,
        (s) => (s.category || "").toLowerCase() === "consultation" || s.service_name.toLowerCase().includes("consultation"),
        500
      );
      lines.push({
        description: "OPD Consultation Charges",
        qty: `${selectedOpdVisits.length}`,
        rate: consultationRate,
        amount: selectedOpdVisits.length * consultationRate,
      });
    }

    if (selectedAppointments.length > 0) {
      const specialistRate = findRate(
        services,
        (s) => s.service_name.toLowerCase().includes("specialist consultation"),
        800
      );
      lines.push({
        description: "Appointment Charges",
        qty: `${selectedAppointments.length}`,
        rate: specialistRate,
        amount: selectedAppointments.length * specialistRate,
      });
    }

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
      lines.push({
        description: `IPD Bed Charges (${ipd.ward || "General"})`,
        qty: `${days} day(s)`,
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
          <CardHeader><CardTitle className="text-base">Itemized Bill (DB-Driven)</CardTitle></CardHeader>
          <CardContent>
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
                      <TableCell>{line.qty}</TableCell>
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
