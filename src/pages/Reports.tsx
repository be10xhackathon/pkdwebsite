import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { apiGet } from "@/lib/api";
import { nowInIST, todayISOInIST } from "@/lib/datetime";

type IpdAdmissionRow = {
  admission_date?: string;
  status?: string;
  treating_doctor?: string;
};
type OpdVisitRow = {
  uhid?: string;
  visit_date?: string;
  visit_type?: string;
  doctor_name?: string;
};
type AppointmentRow = {
  appointment_date?: string;
  doctor_name?: string;
};
type DoctorRow = {
  id?: string | number;
  name?: string;
};
type BillRow = {
  bill_no?: string;
  uhid?: string;
  patient_name?: string;
  visit_type?: string;
  bill_type?: string;
  bill_date?: string;
  consultant?: string;
  payment_status?: string;
  total_amount?: string | number;
  paid_amount?: string | number;
  balance_amount?: string | number;
  dr_total?: string | number;
  dr_toal?: string | number;
  nh_total?: string | number;
};

const COLORS = [
  "hsl(187, 60%, 42%)",
  "hsl(210, 80%, 55%)",
  "hsl(152, 55%, 45%)",
  "hsl(38, 92%, 50%)",
  "hsl(0, 72%, 51%)",
];

const toDateOnly = (value?: string) => {
  const m = String(value || "").match(/^(\d{4}-\d{2}-\d{2})/);
  return m?.[1] || "";
};

const monthKey = (value?: string) => {
  const m = String(value || "").match(/^(\d{4})-(\d{2})-\d{2}/);
  return m ? `${m[1]}-${m[2]}` : "";
};

const monthLabel = (key: string) => {
  const [y, m] = key.split("-");
  const dt = new Date(Number(y), Number(m) - 1, 1);
  return dt.toLocaleString("en-US", { month: "short" });
};

const doctorSortNumber = (id?: string | number) => {
  const raw = String(id ?? "").trim();
  if (!raw) return Number.MAX_SAFE_INTEGER;
  const numeric = Number(raw);
  if (Number.isFinite(numeric)) return numeric;
  const match = raw.match(/(\d+)/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
};

const lastMonthKeys = (count: number) => {
  const out: string[] = [];
  const base = nowInIST();
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
};

const Reports = () => {
  const [rows, setRows] = useState<IpdAdmissionRow[]>([]);
  const [opdRows, setOpdRows] = useState<OpdVisitRow[]>([]);
  const [appointmentRows, setAppointmentRows] = useState<AppointmentRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [billingDoctorFilter, setBillingDoctorFilter] = useState<string>("ALL");
  const [billingBillTypeFilter, setBillingBillTypeFilter] = useState<string>("ALL");
  const [billingDateFilter, setBillingDateFilter] = useState<string>(todayISOInIST());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [ipdData, opdData, appointmentData, doctorsData, billsData] = await Promise.all([
          apiGet<IpdAdmissionRow[] | { rows?: IpdAdmissionRow[] }>("/ipd-admissions?limit=3000"),
          apiGet<OpdVisitRow[] | { rows?: OpdVisitRow[] }>("/opd-visits?limit=3000"),
          apiGet<AppointmentRow[] | { rows?: AppointmentRow[] }>("/appointments"),
          apiGet<DoctorRow[] | { rows?: DoctorRow[] }>("/doctors"),
          apiGet<BillRow[] | { rows?: BillRow[] }>("/bills"),
        ]);
        const normalizedIpd = Array.isArray(ipdData) ? ipdData : Array.isArray(ipdData?.rows) ? ipdData.rows : [];
        const normalizedOpd = Array.isArray(opdData) ? opdData : Array.isArray(opdData?.rows) ? opdData.rows : [];
        const normalizedAppointments = Array.isArray(appointmentData)
          ? appointmentData
          : Array.isArray(appointmentData?.rows)
            ? appointmentData.rows
            : [];
        const normalizedDoctors = Array.isArray(doctorsData)
          ? doctorsData
          : Array.isArray(doctorsData?.rows)
            ? doctorsData.rows
            : [];
        const normalizedBills = Array.isArray(billsData)
          ? billsData
          : Array.isArray(billsData?.rows)
            ? billsData.rows
            : [];
        setRows(normalizedIpd);
        setOpdRows(normalizedOpd);
        setAppointmentRows(normalizedAppointments);
        setDoctors(normalizedDoctors);
        setBills(normalizedBills);
      } catch {
        setRows([]);
        setOpdRows([]);
        setAppointmentRows([]);
        setDoctors([]);
        setBills([]);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const metrics = useMemo(() => {
    const today = todayISOInIST();
    const keys = lastMonthKeys(6);
    const monthWise = keys.map((k) => {
      const totalNotDischarged = rows.filter((r) => {
        const mk = monthKey(r.admission_date);
        const isDischarged = String(r.status || "").trim().toLowerCase() === "discharged";
        return mk === k && !isDischarged;
      }).length;
      return {
        month: monthLabel(k),
        patients: totalNotDischarged,
      };
    });

    const currentMonthKey = keys[keys.length - 1] || "";
    const monthwiseTotalAdmissionsNotDischarged = rows.filter((r) => {
      const mk = monthKey(r.admission_date);
      const isDischarged = String(r.status || "").trim().toLowerCase() === "discharged";
      return mk === currentMonthKey && !isDischarged;
    }).length;
    const totalAdmissionToday = rows.filter((r) => toDateOnly(r.admission_date) === today).length;
    const totalOpdToday = opdRows.filter((r) => toDateOnly(r.visit_date) === today).length;
    const totalAppointmentsToday = appointmentRows.filter((r) => toDateOnly(r.appointment_date) === today).length;
    const totalDischargedToday = rows.filter((r) => {
      const isDischarged = String(r.status || "").trim().toLowerCase() === "discharged";
      return isDischarged && toDateOnly(r.admission_date) === today;
    }).length;

    return {
      monthWise,
      monthwiseTotalAdmissionsNotDischarged,
      totalAdmissionToday,
      totalOpdToday,
      totalAppointmentsToday,
      totalDischargedToday,
    };
  }, [rows, opdRows, appointmentRows]);

  const doctorWiseDonut = useMemo(() => {
    const today = todayISOInIST();
    const doctorNames = doctors
      .map((d) => ({ name: String(d.name || "").trim(), sortNo: doctorSortNumber(d.id), idRaw: String(d.id ?? "") }))
      .filter((d) => d.name)
      .sort((a, b) => (a.sortNo - b.sortNo) || a.idRaw.localeCompare(b.idRaw) || a.name.localeCompare(b.name))
      .map((d) => d.name)
      .filter((name, idx, arr) => arr.indexOf(name) === idx);

    const items = doctorNames.map((name) => {
      const key = name.toLowerCase();
      const opdCount = opdRows.filter(
        (r) => toDateOnly(r.visit_date) === today && String(r.doctor_name || "").trim().toLowerCase() === key
      ).length;
      const appointmentCount = appointmentRows.filter(
        (r) => toDateOnly(r.appointment_date) === today && String(r.doctor_name || "").trim().toLowerCase() === key
      ).length;
      const ipdCount = rows.filter(
        (r) => toDateOnly(r.admission_date) === today && String(r.treating_doctor || "").trim().toLowerCase() === key
      ).length;
      return { name, value: opdCount + appointmentCount + ipdCount };
    });

    const nonZero = items.filter((x) => x.value > 0);
    return (nonZero.length > 0 ? nonZero : items).slice(0, 12);
  }, [doctors, opdRows, appointmentRows, rows]);

  const billingDoctorOptions = useMemo(() => {
    const fromDoctors = doctors
      .map((d) => ({ name: String(d.name || "").trim(), sortNo: doctorSortNumber(d.id), idRaw: String(d.id ?? "") }))
      .filter((d) => d.name)
      .sort((a, b) => (a.sortNo - b.sortNo) || a.idRaw.localeCompare(b.idRaw) || a.name.localeCompare(b.name))
      .map((d) => d.name);

    const fromBills = bills
      .map((b) => String(b.consultant || "").trim())
      .filter(Boolean);

    const unique = Array.from(new Set([...fromDoctors, ...fromBills]));
    return unique;
  }, [doctors, bills]);

  const filteredBillingRows = useMemo(() => {
    const selectedDoctor = billingDoctorFilter.trim().toLowerCase();
    const selectedBillType = billingBillTypeFilter.trim().toUpperCase();
    return bills
      .filter((b) => {
        const billDate = toDateOnly(b.bill_date);
        const doctor = String(b.consultant || "").trim().toLowerCase();
        const billType = String(b.bill_type || "").trim().toUpperCase();
        const dateOk = !billingDateFilter || billDate === billingDateFilter;
        const doctorOk = selectedDoctor === "all" || doctor === selectedDoctor;
        const billTypeOk = selectedBillType === "ALL" || billType === selectedBillType;
        return dateOk && doctorOk && billTypeOk;
      })
      .sort((a, b) => {
        return String(a.bill_no || "").localeCompare(String(b.bill_no || ""), undefined, { numeric: true, sensitivity: "base" });
      });
  }, [bills, billingDateFilter, billingDoctorFilter, billingBillTypeFilter]);

  const billingTotals = useMemo(() => {
    return filteredBillingRows.reduce(
      (acc, b) => {
        const totalAmount = Number(b.total_amount ?? 0);
        const doctorShare = Number(b.dr_total ?? b.dr_toal ?? 0);
        const nursingHomeShare = Number(b.nh_total ?? 0);
        acc.totalAmount += Number.isFinite(totalAmount) ? totalAmount : 0;
        acc.doctorShare += Number.isFinite(doctorShare) ? doctorShare : 0;
        acc.nursingHomeShare += Number.isFinite(nursingHomeShare) ? nursingHomeShare : 0;
        return acc;
      },
      { totalAmount: 0, doctorShare: 0, nursingHomeShare: 0 }
    );
  }, [filteredBillingRows]);

  return (
    <DashboardLayout title="Reports" subtitle="Analytics and insights">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Monthly Patient Admissions</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
              <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2">
                <div className="text-xs text-sky-800">Total Admission Today</div>
                <div className="text-lg font-semibold text-sky-900">{metrics.totalAdmissionToday}</div>
              </div>
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
                <div className="text-xs text-emerald-800">OPD Today</div>
                <div className="text-lg font-semibold text-emerald-900">{metrics.totalOpdToday}</div>
              </div>
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                <div className="text-xs text-amber-800">Appointments Today</div>
                <div className="text-lg font-semibold text-amber-900">{metrics.totalAppointmentsToday}</div>
              </div>
              <div className="rounded-md border border-violet-200 bg-violet-50 px-3 py-2">
                <div className="text-xs text-violet-800">Discharged Today</div>
                <div className="text-lg font-semibold text-violet-900">{metrics.totalDischargedToday}</div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <div className="rounded-md border bg-muted/20 px-3 py-2">
                <div className="text-xs text-muted-foreground">Monthwise Total Admissions (not Discharged)</div>
                <div className="text-lg font-semibold">{metrics.monthwiseTotalAdmissionsNotDischarged}</div>
              </div>
              <div className="rounded-md border bg-muted/20 px-3 py-2">
                <div className="text-xs text-muted-foreground">Total Admission Today</div>
                <div className="text-lg font-semibold">{metrics.totalAdmissionToday}</div>
              </div>
            </div>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={metrics.monthWise}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(200, 20%, 90%)" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="patients" fill="hsl(187, 60%, 42%)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            {loading && <div className="mt-2 text-xs text-muted-foreground">Loading admissions...</div>}
          </CardContent>
        </Card>

        <Card className="border-none shadow-sm">
          <CardHeader><CardTitle className="text-base">Patients by Doctors</CardTitle></CardHeader>
          <CardContent className="flex items-center justify-center">
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie data={doctorWiseDonut} cx="50%" cy="50%" innerRadius={60} outerRadius={100} dataKey="value" label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                  {doctorWiseDonut.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
      <Card className="border-none shadow-sm mt-6">
        <CardHeader>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <CardTitle className="text-base whitespace-nowrap">Billing Dashboard</CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:ml-4">
              <div className="flex items-center gap-2">
                <label className="text-sm text-muted-foreground">Doctor</label>
                <select
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={billingDoctorFilter}
                  onChange={(e) => setBillingDoctorFilter(e.target.value)}
                >
                  <option value="ALL">All Doctors</option>
                  {billingDoctorOptions.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-muted-foreground">Bill Type</label>
                <select
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={billingBillTypeFilter}
                  onChange={(e) => setBillingBillTypeFilter(e.target.value)}
                >
                  <option value="ALL">All</option>
                  <option value="OPD">OPD</option>
                  <option value="IPD">IPD</option>
                  <option value="OTHERS">Others</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-muted-foreground">Date</label>
                <input
                  type="date"
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={billingDateFilter}
                  onChange={(e) => setBillingDateFilter(e.target.value)}
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-green-100/70 text-left">
                  <th className="px-3 py-2 font-medium">Bill No</th>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">UHID</th>
                  <th className="px-3 py-2 font-medium">Patient Name</th>
                  <th className="px-3 py-2 font-medium">Visit Type</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Total Amount</th>
                  <th className="px-3 py-2 font-medium">Doctor&apos;s Share</th>
                  <th className="px-3 py-2 font-medium">Nursing Home Share</th>
                </tr>
              </thead>
              <tbody className="[&>tr:nth-child(odd)]:bg-sky-50 [&>tr:nth-child(even)]:bg-slate-100">
                {filteredBillingRows.map((b, idx) => {
                  const totalAmount = Number(b.total_amount ?? 0);
                  const doctorShare = Number(b.dr_total ?? b.dr_toal ?? 0);
                  const nursingHomeShare = Number(b.nh_total ?? 0);
                  const billType = String(b.bill_type || "").trim().toUpperCase();
                  const billDate = toDateOnly(b.bill_date);
                  const billUhid = String(b.uhid || "").trim().toLowerCase();
                  const billDoctor = String(b.consultant || "").trim().toLowerCase();
                  const matchedOpdVisitType =
                    billType === "OPD"
                      ? String(
                          opdRows.find((v) => {
                            const vUhid = String(v.uhid || "").trim().toLowerCase();
                            const vDate = toDateOnly(v.visit_date);
                            const vDoctor = String(v.doctor_name || "").trim().toLowerCase();
                            return vUhid === billUhid && vDate === billDate && (!billDoctor || vDoctor === billDoctor);
                          })?.visit_type || ""
                        ).trim()
                      : "";
                  const visitType = String(
                    matchedOpdVisitType || b.visit_type || (billType === "OPD" ? "Consultation" : b.bill_type) || "-"
                  );
                  return (
                  <tr key={`${b.bill_no || "bill"}-${idx}`} className="border-b">
                    <td className="px-3 py-2">{String(b.bill_no || "-")}</td>
                    <td className="px-3 py-2">{String(b.bill_date || "-")}</td>
                    <td className="px-3 py-2">{String(b.uhid || "-")}</td>
                    <td className="px-3 py-2">{String(b.patient_name || "-")}</td>
                    <td className="px-3 py-2">{visitType}</td>
                    <td className="px-3 py-2">{String(b.payment_status || "-")}</td>
                    <td className="px-3 py-2">₹{(Number.isFinite(totalAmount) ? totalAmount : 0).toFixed(2)}</td>
                    <td className="px-3 py-2">₹{(Number.isFinite(doctorShare) ? doctorShare : 0).toFixed(2)}</td>
                    <td className="px-3 py-2">₹{(Number.isFinite(nursingHomeShare) ? nursingHomeShare : 0).toFixed(2)}</td>
                  </tr>
                )})}
                {filteredBillingRows.length > 0 && (
                  <tr className="border-t-2 bg-emerald-50 font-bold">
                    <td className="px-3 py-2" colSpan={6}>TOTAL</td>
                    <td className="px-3 py-2">₹{billingTotals.totalAmount.toFixed(2)}</td>
                    <td className="px-3 py-2">₹{billingTotals.doctorShare.toFixed(2)}</td>
                    <td className="px-3 py-2">₹{billingTotals.nursingHomeShare.toFixed(2)}</td>
                  </tr>
                )}
                {filteredBillingRows.length === 0 && (
                  <tr>
                    <td className="px-3 py-2 text-muted-foreground" colSpan={9}>No bills available for selected filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </DashboardLayout>
  );
};

export default Reports;
