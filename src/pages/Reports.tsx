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
  visit_date?: string;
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
  bill_type?: string;
  bill_date?: string;
  consultant?: string;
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

  const doctorSummary = useMemo(() => {
    const today = todayISOInIST();
    const doctorwiseOpdTotal = opdRows.filter(
      (r) => toDateOnly(r.visit_date) === today && String(r.doctor_name || "").trim() !== ""
    ).length;
    const doctorwiseIpdTotal = rows.filter(
      (r) => toDateOnly(r.admission_date) === today && String(r.treating_doctor || "").trim() !== ""
    ).length;

    const billsToday = bills.filter((b) => toDateOnly(b.bill_date) === today);
    const doctorShareFromBills = (type: "OPD" | "IPD") =>
      billsToday
        .filter((b) => String(b.bill_type || "").trim().toUpperCase() === type)
        .reduce((sum, b) => {
          const v = Number(b.dr_total ?? b.dr_toal ?? 0);
          return sum + (Number.isFinite(v) ? v : 0);
        }, 0);
    const nursingHomeShareFromBills = (type: "OPD" | "IPD") =>
      billsToday
        .filter((b) => String(b.bill_type || "").trim().toUpperCase() === type)
        .reduce((sum, b) => {
          const v = Number(b.nh_total ?? 0);
          return sum + (Number.isFinite(v) ? v : 0);
        }, 0);
    const totalDoctorShareAllBills = billsToday.reduce((sum, b) => {
      const v = Number(b.dr_total ?? b.dr_toal ?? 0);
      return sum + (Number.isFinite(v) ? v : 0);
    }, 0);
    const totalNursingHomeShareAllBills = billsToday.reduce((sum, b) => {
      const v = Number(b.nh_total ?? 0);
      return sum + (Number.isFinite(v) ? v : 0);
    }, 0);

    return {
      doctorwiseOpdTotal,
      doctorwiseIpdTotal,
      opdDoctorShare: doctorShareFromBills("OPD"),
      ipdDoctorShare: doctorShareFromBills("IPD"),
      opdNursingHomeShare: nursingHomeShareFromBills("OPD"),
      ipdNursingHomeShare: nursingHomeShareFromBills("IPD"),
      totalDoctorShareAllBills,
      totalNursingHomeShareAllBills,
    };
  }, [opdRows, rows, bills]);

  const doctorWiseSummaryRows = useMemo(() => {
    const today = todayISOInIST();
    const doctorNames = doctors
      .map((d) => ({ name: String(d.name || "").trim(), sortNo: doctorSortNumber(d.id), idRaw: String(d.id ?? "") }))
      .filter((d) => d.name)
      .sort((a, b) => (a.sortNo - b.sortNo) || a.idRaw.localeCompare(b.idRaw) || a.name.localeCompare(b.name))
      .map((d) => d.name)
      .filter((name, idx, arr) => arr.indexOf(name) === idx);

    return doctorNames.map((doctorName) => {
      const key = doctorName.toLowerCase();
      const opdTotal = opdRows.filter(
        (r) => toDateOnly(r.visit_date) === today && String(r.doctor_name || "").trim().toLowerCase() === key
      ).length;
      const ipdTotal = rows.filter(
        (r) => toDateOnly(r.admission_date) === today && String(r.treating_doctor || "").trim().toLowerCase() === key
      ).length;
      const doctorShare = bills
        .filter((b) => toDateOnly(b.bill_date) === today)
        .filter((b) => String(b.consultant || "").trim().toLowerCase() === key)
        .reduce((sum, b) => {
          const v = Number(b.dr_total ?? b.dr_toal ?? 0);
          return sum + (Number.isFinite(v) ? v : 0);
        }, 0);
      const nursingHomeShare = bills
        .filter((b) => toDateOnly(b.bill_date) === today)
        .filter((b) => String(b.consultant || "").trim().toLowerCase() === key)
        .reduce((sum, b) => {
          const v = Number(b.nh_total ?? 0);
          return sum + (Number.isFinite(v) ? v : 0);
        }, 0);

      return {
        doctorName,
        opdTotal,
        ipdTotal,
        doctorShare,
        nursingHomeShare,
      };
    });
  }, [doctors, opdRows, rows, bills]);

  const doctorNamesCaption = useMemo(
    () => (doctorWiseSummaryRows.length ? doctorWiseSummaryRows.map((r) => r.doctorName).join(", ") : "—"),
    [doctorWiseSummaryRows]
  );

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
        <CardHeader><CardTitle className="text-base">Billing Dashboard</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
            <div className="rounded-md border bg-muted/20 px-3 py-2 text-sm">
              <span className="font-medium">Nuring Home:</span>{" "}
              <span>₹{doctorSummary.totalNursingHomeShareAllBills.toFixed(2)}</span>
            </div>
            <div className="rounded-md border bg-muted/20 px-3 py-2 text-sm">
              <span className="font-medium">Doctor&apos;s Name:</span>{" "}
              <span>{doctorNamesCaption}</span>
            </div>
          </div>
          <div className="overflow-x-auto mb-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-green-100/70 text-left">
                  <th className="px-3 py-2 font-medium">Doctor&apos;s Name</th>
                  <th className="px-3 py-2 font-medium">Doctorwise OPD Total</th>
                  <th className="px-3 py-2 font-medium">Doctorwise IPD Total</th>
                  <th className="px-3 py-2 font-medium">Doctor&apos;s Share</th>
                  <th className="px-3 py-2 font-medium">Nursing Home Share</th>
                </tr>
              </thead>
              <tbody className="[&>tr:nth-child(odd)]:bg-sky-50 [&>tr:nth-child(even)]:bg-slate-100">
                {doctorWiseSummaryRows.map((r) => (
                  <tr key={r.doctorName} className="border-b">
                    <td className="px-3 py-2">{r.doctorName}</td>
                    <td className="px-3 py-2">{r.opdTotal}</td>
                    <td className="px-3 py-2">{r.ipdTotal}</td>
                    <td className="px-3 py-2">₹{r.doctorShare.toFixed(2)}</td>
                    <td className="px-3 py-2">₹{r.nursingHomeShare.toFixed(2)}</td>
                  </tr>
                ))}
                {doctorWiseSummaryRows.length === 0 && (
                  <tr>
                    <td className="px-3 py-2 text-muted-foreground" colSpan={5}>No doctor data available.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-md border bg-sky-50 px-3 py-2">
                <span className="text-sm">Doctorwise OPD Total:</span>
                <span className="font-semibold">{doctorSummary.doctorwiseOpdTotal}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border bg-emerald-50 px-3 py-2">
                <span className="text-sm">Doctor&apos;s Share:</span>
                <span className="font-semibold">₹{doctorSummary.totalDoctorShareAllBills.toFixed(2)}</span>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-md border bg-violet-50 px-3 py-2">
                <span className="text-sm">Doctorwise IPD Total:</span>
                <span className="font-semibold">{doctorSummary.doctorwiseIpdTotal}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border bg-amber-50 px-3 py-2">
                <span className="text-sm">Nursing Home Share:</span>
                <span className="font-semibold">₹{doctorSummary.totalNursingHomeShareAllBills.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </DashboardLayout>
  );
};

export default Reports;
