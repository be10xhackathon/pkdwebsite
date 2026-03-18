import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { StatsCard } from "@/components/StatsCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Users, CalendarDays, Stethoscope, ArrowRight, Pencil, BedDouble } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { apiGet } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";

type PatientStatus = "Admitted" | "Outpatient" | "Discharged";
type AppointmentStatus = "Confirmed" | "Pending" | "Cancelled";

interface Patient {
  id: string;
  patientCode: string;
  name: string;
  age: number;
  gender: string;
  phone: string;
  department: string;
  status: PatientStatus;
  registeredDate: string;
  initials: string;
}

interface Appointment {
  id: string;
  patient_name: string;
  doctor_name: string;
  department: string;
  appointment_date: string;
  appointment_time: string;
  appointment_type: string;
  status: AppointmentStatus;
}

interface Department {
  id: string;
  name: string;
  head: string;
  doctors: number;
  patients: number;
  beds: number;
  available: number;
}

interface PatientCountRow {
  id: string;
  patient_code?: string;
}

interface OPDCountRow {
  id: string;
  patient_code?: string;
  patient_id?: string;
}

interface IPDCountRow {
  id: string;
  patient_code?: string;
  patient_id?: string;
}

const PATIENTS_KEY = "pkd_patients_v1";
const APPOINTMENTS_KEY = "pkd_appointments_v1";
const DEPARTMENTS_KEY = "pkd_departments_v1";

const safeJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const safeArrayJson = <T,>(key: string): T[] => {
  const parsed = safeJson<unknown>(key, []);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
};

const saveJson = (key: string, data: unknown) => {
  localStorage.setItem(key, JSON.stringify(data));
};

const timeToMinutes = (value: string) => {
  const m = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return Number.MAX_SAFE_INTEGER;
  let hours = Number.parseInt(m[1], 10);
  const mins = Number.parseInt(m[2], 10);
  const meridiem = m[3].toUpperCase();
  if (meridiem === "PM" && hours !== 12) hours += 12;
  if (meridiem === "AM" && hours === 12) hours = 0;
  return hours * 60 + mins;
};

const safeDateText = (value: unknown) => (typeof value === "string" ? value : "");
const toDateOnly = (value: unknown) => {
  const text = safeDateText(value);
  const match = text.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : "";
};

const statusColor = (status: string) => {
  switch (status) {
    case "Admitted": return "bg-info/10 text-info border-info/20";
    case "Outpatient": return "bg-success/10 text-success border-success/20";
    case "Discharged": return "bg-muted text-muted-foreground border-border";
    default: return "";
  }
};

const appointmentStatusColor = (status: string) => {
  switch (status) {
    case "Confirmed": return "bg-success/10 text-success border-success/20";
    case "Pending": return "bg-warning/10 text-warning border-warning/20";
    case "Cancelled": return "bg-destructive/10 text-destructive border-destructive/20";
    default: return "";
  }
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return parts[0]?.slice(0, 2).toUpperCase() || "NA";
};

const Index = () => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [editPatientOpen, setEditPatientOpen] = useState(false);
  const [editingPatientId, setEditingPatientId] = useState<string | null>(null);
  const [patientForm, setPatientForm] = useState({ name: "", department: "", status: "Outpatient" as PatientStatus });

  const [editAppointmentOpen, setEditAppointmentOpen] = useState(false);
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null);
  const [appointmentForm, setAppointmentForm] = useState({
    patient_name: "",
    doctor_name: "",
    department: "",
    appointment_date: new Date().toISOString().split("T")[0],
    appointment_time: "",
    appointment_type: "Consultation",
    status: "Pending" as AppointmentStatus,
  });

  const { data: patientRows = [] } = useQuery({
    queryKey: ["dashboard-patient-count"],
    queryFn: () => apiGet<PatientCountRow[]>("/patients"),
  });
  const { data: opdRows = [] } = useQuery({
    queryKey: ["dashboard-opd-count"],
    queryFn: () => apiGet<OPDCountRow[]>("/opd-visits"),
  });
  const { data: ipdRows = [] } = useQuery({
    queryKey: ["dashboard-ipd-count"],
    queryFn: () => apiGet<IPDCountRow[]>("/ipd-admissions"),
  });

  useEffect(() => {
    const loadDashboardLists = async () => {
      try {
        const [patientApiRows, appointmentApiRows] = await Promise.all([
          apiGet<any[]>("/patients"),
          apiGet<any[]>("/appointments"),
        ]);

        const normalizedPatients = (Array.isArray(patientApiRows) ? patientApiRows : []).map((row: any) => ({
          id: String(row.id ?? ""),
          patientCode: String(row.patient_code ?? row.patientCode ?? ""),
          name: String(row.name ?? ""),
          age: Number(row.age ?? 0),
          gender: String(row.gender ?? ""),
          phone: String(row.mobile ?? row.phone ?? ""),
          department: String(row.location ?? row.department ?? ""),
          status: (String(row.status ?? "Outpatient") as PatientStatus),
          registeredDate: toDateOnly(row.registered_date ?? row.registeredDate),
          initials: String(row.initials ?? getInitials(String(row.name ?? ""))),
        }));

        const normalizedAppointments = (Array.isArray(appointmentApiRows) ? appointmentApiRows : []).map((row: any) => ({
          id: String(row.id ?? ""),
          patient_name: String(row.patient_name ?? ""),
          doctor_name: String(row.doctor_name ?? ""),
          department: String(row.department ?? row.location ?? ""),
          appointment_date: toDateOnly(row.appointment_date),
          appointment_time: String(row.appointment_time ?? ""),
          appointment_type: String(row.appointment_type ?? ""),
          status: (String(row.status ?? "Pending") as AppointmentStatus),
        }));

        setPatients(normalizedPatients);
        setAppointments(normalizedAppointments);
        setDepartments([]);
        saveJson(PATIENTS_KEY, normalizedPatients);
        saveJson(APPOINTMENTS_KEY, normalizedAppointments);
        saveJson(DEPARTMENTS_KEY, []);
      } catch (error: any) {
        toast({
          title: "Failed to load dashboard data",
          description: error?.message || "Unable to fetch dashboard lists from API.",
          variant: "destructive",
        });
      }
    };

    void loadDashboardLists();
  }, []);

  const today = new Date().toISOString().split("T")[0];
  const todayAppointments = appointments.filter((a) => a.appointment_date === today);

  const patientsToday = patientRows.filter((row: any) => toDateOnly(row.registered_date) === today);
  const totalPatientsTodayCount = patientsToday.length;
  const patientsTodayAdmitted = patientsToday.filter((row: any) => row.status === "Admitted").length;
  const patientsTodayOutpatient = patientsToday.filter((row: any) => row.status === "Outpatient").length;
  const patientsTodayDischarged = patientsToday.filter((row: any) => row.status === "Discharged").length;

  const opdTodayRows = opdRows.filter((row: any) => toDateOnly(row.visit_date) === today);
  const opdPatientsTodayCount = new Set(
    opdTodayRows.map((row) => (row.patient_code || row.patient_id || "").trim()).filter(Boolean)
  ).size;
  const opdWaitingCount = opdTodayRows.filter((row: any) => row.status === "Waiting").length;
  const opdConsultationCount = opdTodayRows.filter((row: any) => row.status === "In Consultation").length;
  const opdCompletedCount = opdTodayRows.filter((row: any) => row.status === "Completed").length;

  const ipdTodayRows = ipdRows.filter((row: any) => toDateOnly(row.admission_date) === today);
  const ipdPatientsTodayCount = new Set(
    ipdTodayRows.map((row) => (row.patient_code || row.patient_id || "").trim()).filter(Boolean)
  ).size;
  const ipdAdmittedCount = ipdTodayRows.filter((row: any) => row.status === "Admitted").length;
  const ipdCriticalCount = ipdTodayRows.filter((row: any) => row.status === "Critical").length;
  const ipdDischargedCount = ipdTodayRows.filter((row: any) => row.status === "Discharged").length;

  const stats = [
    {
      title: "Total Patients Today",
      value: String(totalPatientsTodayCount),
      change: `Admitted ${patientsTodayAdmitted} · OPD ${patientsTodayOutpatient} · Discharged ${patientsTodayDischarged}`,
      changeType: "neutral" as const,
      icon: Users,
      iconBg: "bg-primary/10 text-primary",
    },
    {
      title: "OPD Patients Today",
      value: String(opdPatientsTodayCount),
      change: `Waiting ${opdWaitingCount} · In Consultation ${opdConsultationCount} · Completed ${opdCompletedCount}`,
      changeType: "neutral" as const,
      icon: Stethoscope,
      iconBg: "bg-info/10 text-info",
    },
    {
      title: "IPD Patients Today",
      value: String(ipdPatientsTodayCount),
      change: `Admitted ${ipdAdmittedCount} · Critical ${ipdCriticalCount} · Discharged ${ipdDischargedCount}`,
      changeType: "neutral" as const,
      icon: BedDouble,
      iconBg: "bg-success/10 text-success",
    },
  ];

  const recentPatients = useMemo(
    () =>
      [...patients]
        .sort((a, b) => safeDateText(b.registeredDate).localeCompare(safeDateText(a.registeredDate)))
        .slice(0, 5),
    [patients]
  );

  const upcomingAppointments = useMemo(
    () =>
      [...appointments]
        .sort((a, b) => {
          const dateCmp = safeDateText(a.appointment_date).localeCompare(safeDateText(b.appointment_date));
          if (dateCmp !== 0) return dateCmp;
          return timeToMinutes(safeDateText(a.appointment_time)) - timeToMinutes(safeDateText(b.appointment_time));
        })
        .slice(0, 5),
    [appointments]
  );

  const openPatientEdit = (patient: Patient) => {
    setEditingPatientId(patient.id);
    setPatientForm({
      name: patient.name,
      department: patient.department,
      status: patient.status,
    });
    setEditPatientOpen(true);
  };

  const savePatientEdit = () => {
    if (!editingPatientId || !patientForm.name.trim() || !patientForm.department) {
      toast({ title: "Missing fields", description: "Name and department are required.", variant: "destructive" });
      return;
    }
    const updated = patients.map((p) =>
      p.id === editingPatientId
        ? {
            ...p,
            name: patientForm.name.trim(),
            department: patientForm.department,
            status: patientForm.status,
            initials: getInitials(patientForm.name),
          }
        : p
    );
    setPatients(updated);
    saveJson(PATIENTS_KEY, updated);
    setEditPatientOpen(false);
    setEditingPatientId(null);
    toast({ title: "Patient updated", description: "Dashboard and Patients module are in sync." });
  };

  const openAppointmentEdit = (apt: Appointment) => {
    setEditingAppointmentId(apt.id);
    setAppointmentForm({
      patient_name: apt.patient_name,
      doctor_name: apt.doctor_name,
      department: apt.department,
      appointment_date: apt.appointment_date,
      appointment_time: apt.appointment_time,
      appointment_type: apt.appointment_type,
      status: apt.status,
    });
    setEditAppointmentOpen(true);
  };

  const saveAppointmentEdit = () => {
    if (!editingAppointmentId || !appointmentForm.patient_name.trim() || !appointmentForm.doctor_name.trim() || !appointmentForm.department || !appointmentForm.appointment_time.trim()) {
      toast({ title: "Missing fields", description: "Fill all required appointment fields.", variant: "destructive" });
      return;
    }
    const updated = appointments.map((a) =>
      a.id === editingAppointmentId
        ? {
            ...a,
            patient_name: appointmentForm.patient_name.trim(),
            doctor_name: appointmentForm.doctor_name.trim(),
            department: appointmentForm.department,
            appointment_date: appointmentForm.appointment_date,
            appointment_time: appointmentForm.appointment_time.trim().toUpperCase(),
            appointment_type: appointmentForm.appointment_type,
            status: appointmentForm.status,
          }
        : a
    );
    setAppointments(updated);
    saveJson(APPOINTMENTS_KEY, updated);
    setEditAppointmentOpen(false);
    setEditingAppointmentId(null);
    toast({ title: "Appointment updated", description: "Dashboard and Appointments module are in sync." });
  };

  return (
    <DashboardLayout title="Dashboard" subtitle="Welcome back, Leela Maria">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {stats.map((stat) => (
            <StatsCard key={stat.title} {...stat} />
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border-none shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base font-semibold">Recent Patients</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/patients" className="text-xs text-primary">
                  View All <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {recentPatients.length === 0 ? (
                <p className="text-sm text-muted-foreground">No patient records yet.</p>
              ) : recentPatients.map((patient) => (
                <div key={patient.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                        {patient.initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-sm font-medium text-foreground">{patient.name}</p>
                      <p className="text-xs text-muted-foreground">{patient.patientCode} · {patient.department}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openPatientEdit(patient)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Badge variant="outline" className={`text-xs ${statusColor(patient.status)}`}>
                      {patient.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base font-semibold">Upcoming Appointments</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/appointments" className="text-xs text-primary">
                  View All <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {upcomingAppointments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No appointments yet.</p>
              ) : upcomingAppointments.map((apt) => (
                <div key={apt.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground text-xs font-bold">
                      {apt.appointment_time.split(":")[0]}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{apt.patient_name}</p>
                      <p className="text-xs text-muted-foreground">{apt.doctor_name} · {apt.appointment_time}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openAppointmentEdit(apt)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Badge variant="outline" className={`text-xs ${appointmentStatusColor(apt.status)}`}>
                      {apt.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={editPatientOpen} onOpenChange={setEditPatientOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit Patient</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={patientForm.name} onChange={(e) => setPatientForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Input value={patientForm.department} onChange={(e) => setPatientForm((f) => ({ ...f, department: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={patientForm.status} onValueChange={(v: PatientStatus) => setPatientForm((f) => ({ ...f, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Admitted">Admitted</SelectItem>
                  <SelectItem value="Outpatient">Outpatient</SelectItem>
                  <SelectItem value="Discharged">Discharged</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button onClick={savePatientEdit}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editAppointmentOpen} onOpenChange={setEditAppointmentOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Edit Appointment</DialogTitle></DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
            <div className="space-y-1.5">
              <Label>Patient Name</Label>
              <Input value={appointmentForm.patient_name} onChange={(e) => setAppointmentForm((f) => ({ ...f, patient_name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Doctor Name</Label>
              <Input value={appointmentForm.doctor_name} onChange={(e) => setAppointmentForm((f) => ({ ...f, doctor_name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Input value={appointmentForm.department} onChange={(e) => setAppointmentForm((f) => ({ ...f, department: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Input value={appointmentForm.appointment_type} onChange={(e) => setAppointmentForm((f) => ({ ...f, appointment_type: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" value={appointmentForm.appointment_date} onChange={(e) => setAppointmentForm((f) => ({ ...f, appointment_date: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Time</Label>
              <Input value={appointmentForm.appointment_time} onChange={(e) => setAppointmentForm((f) => ({ ...f, appointment_time: e.target.value }))} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Status</Label>
              <Select value={appointmentForm.status} onValueChange={(v: AppointmentStatus) => setAppointmentForm((f) => ({ ...f, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Confirmed">Confirmed</SelectItem>
                  <SelectItem value="Pending">Pending</SelectItem>
                  <SelectItem value="Cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button onClick={saveAppointmentEdit}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
};

export default Index;
