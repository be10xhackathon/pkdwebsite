import { Dispatch, SetStateAction, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Plus, Clock, User, Stethoscope, CalendarDays, Pencil, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";

type AppointmentStatus = "Confirmed" | "Pending" | "Cancelled";

interface Appointment {
  id: string;
  patient_id: string;
  patient_name: string;
  doctor_name: string;
  department: string;
  appointment_date: string;
  appointment_time: string;
  appointment_type: string;
  status: AppointmentStatus;
}

const STORAGE_KEY = "pkd_appointments_v1";
const PATIENTS_STORAGE_KEY = "pkd_patients_v1";
const appointmentTypes = ["Check-up", "Follow-up", "Consultation", "Lab Review", "Surgery Prep"];
const departments = ["Cardiology", "Dermatology", "Orthopedics", "Neurology", "General Medicine", "Pediatrics", "Oncology"];
const DOCTORS_STORAGE_KEY = "pkd_doctors_v1";
const todayISO = () => new Date().toISOString().split("T")[0];
const todayLabel = () => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(new Date());

interface PatientLite {
  patientId: string;
  patientCode?: string;
  name: string;
  department: string;
}

const defaultAppointments = (): Appointment[] => {
  return [];
};

const loadPatients = (): PatientLite[] => {
  try {
    const raw = localStorage.getItem(PATIENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<PatientLite>>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((p) => ({
        patientId: (p.patientId || (p.patientCode ? p.patientCode.replace(/^PT-/, "PID-") : "")).trim(),
        patientCode: p.patientCode,
        name: (p.name || "").trim(),
        department: (p.department || "").trim(),
      }))
      .filter((p) => p.patientId && p.name);
  } catch {
    return [];
  }
};

const loadAppointments = (patients: PatientLite[]): Appointment[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultAppointments();
    const parsed = JSON.parse(raw) as Array<Partial<Appointment>>;
    if (!Array.isArray(parsed)) return defaultAppointments();

    const byId = new Map(patients.map((p) => [p.patientId, p]));
    const byName = new Map(patients.map((p) => [p.name.toLowerCase(), p]));

    const normalized = parsed
      .map((a) => {
        const record = {
          id: (a.id || crypto.randomUUID()).trim(),
          patient_id: (a.patient_id || "").trim(),
          patient_name: (a.patient_name || "").trim(),
          doctor_name: (a.doctor_name || "").trim(),
          department: (a.department || "").trim(),
          appointment_date: (a.appointment_date || todayISO()).trim(),
          appointment_time: (a.appointment_time || "").trim(),
          appointment_type: (a.appointment_type || "Consultation").trim(),
          status: ((a.status as AppointmentStatus) || "Pending"),
        } as Appointment;

        let linkedPatient = record.patient_id ? byId.get(record.patient_id) : undefined;
        if (!linkedPatient && record.patient_name) {
          linkedPatient = byName.get(record.patient_name.toLowerCase());
        }
        if (!linkedPatient) return null;

        return {
          ...record,
          patient_id: linkedPatient.patientId,
          patient_name: linkedPatient.name,
          department: record.department || linkedPatient.department,
        } as Appointment;
      })
      .filter((a): a is Appointment => a !== null);

    if (normalized.length !== parsed.length) {
      saveAppointments(normalized);
      toast({
        title: "Appointments synchronized",
        description: `${parsed.length - normalized.length} mismatching record(s) removed.`,
      });
    }

    return normalized;
  } catch {
    return defaultAppointments();
  }
};

const saveAppointments = (appointments: Appointment[]) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appointments));
};

const uniqueNonEmpty = (values: string[]) =>
  [...new Set(values.map((v) => v.trim()).filter(Boolean))];

const loadDoctorNamesFromDoctorsDb = () => {
  try {
    const raw = localStorage.getItem(DOCTORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<{ name?: string }>;
    if (!Array.isArray(parsed)) return [];
    return uniqueNonEmpty(parsed.map((p) => p.name ?? ""));
  } catch {
    return [];
  }
};

const statusColor = (status: string) => {
  switch (status) {
    case "Confirmed": return "bg-success/10 text-success border-success/20";
    case "Pending": return "bg-warning/10 text-warning border-warning/20";
    case "Cancelled": return "bg-destructive/10 text-destructive border-destructive/20";
    default: return "";
  }
};

const Appointments = () => {
  const [patients] = useState<PatientLite[]>(loadPatients);
  const [appointments, setAppointments] = useState<Appointment[]>(() => loadAppointments(patients));
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AppointmentStatus>("all");
  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    patient_id: "",
    patient_name: "",
    doctor_name: "",
    department: "",
    date: todayISO(),
    time: "",
    type: "",
    status: "Pending" as AppointmentStatus,
  });

  const filtered = appointments.filter((a) => {
    const q = search.toLowerCase();
    const matchesSearch =
      a.patient_name.toLowerCase().includes(q) ||
      a.doctor_name.toLowerCase().includes(q) ||
      a.department.toLowerCase().includes(q) ||
      a.appointment_type.toLowerCase().includes(q) ||
      a.status.toLowerCase().includes(q);
    const matchesStatus = statusFilter === "all" || a.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const summary = useMemo(() => {
    const confirmed = appointments.filter((a) => a.status === "Confirmed").length;
    const pending = appointments.filter((a) => a.status === "Pending").length;
    const cancelled = appointments.filter((a) => a.status === "Cancelled").length;
    return { total: appointments.length, confirmed, pending, cancelled };
  }, [appointments]);

  const patientOptions = useMemo(
    () => patients,
    [patients]
  );
  const doctorOptions = useMemo(
    () => loadDoctorNamesFromDoctorsDb(),
    [open, editOpen, appointments.length]
  );

  const validate = () => {
    if (!form.patient_id || !form.patient_name.trim() || !form.doctor_name.trim() || !form.department || !form.date || !form.time || !form.type) {
      toast({ title: "Missing fields", description: "Please fill all required appointment details.", variant: "destructive" });
      return false;
    }
    if (!patients.some((p) => p.patientId === form.patient_id)) {
      toast({ title: "Invalid PatientID", description: "PatientID not found in Patients DB.", variant: "destructive" });
      return false;
    }
    const doctorValid = doctorOptions.some((d) => d.toLowerCase() === form.doctor_name.trim().toLowerCase());
    if (!doctorValid) {
      toast({ title: "Error", description: "Doctor's name is invalid. Please retry.", variant: "destructive" });
      return false;
    }
    return true;
  };

  const resetForm = () => {
    setForm({
      patient_id: "",
      patient_name: "",
      doctor_name: "",
      department: "",
      date: todayISO(),
      time: "",
      type: "",
      status: "Pending",
    });
  };

  const handleAddAppointment = () => {
    if (!validate()) return;
    const next = [
      {
        id: crypto.randomUUID(),
        patient_id: form.patient_id,
        patient_name: form.patient_name.trim(),
        doctor_name: form.doctor_name.trim(),
        department: form.department,
        appointment_date: form.date,
        appointment_time: form.time.trim().toUpperCase(),
        appointment_type: form.type,
        status: form.status,
      },
      ...appointments,
    ];
    setAppointments(next);
    saveAppointments(next);
    setOpen(false);
    resetForm();
    toast({ title: "Appointment added", description: "Appointment saved." });
  };

  const openEditDialog = (appointment: Appointment) => {
    setEditingId(appointment.id);
    setForm({
      patient_name: appointment.patient_name,
      patient_id: appointment.patient_id,
      doctor_name: appointment.doctor_name,
      department: appointment.department,
      date: appointment.appointment_date,
      time: appointment.appointment_time,
      type: appointment.appointment_type,
      status: appointment.status,
    });
    setEditOpen(true);
  };

  const handleEditAppointment = () => {
    if (!editingId || !validate()) return;
    const next = appointments.map((a) =>
      a.id === editingId
        ? {
            ...a,
            patient_name: form.patient_name.trim(),
            patient_id: form.patient_id,
            doctor_name: form.doctor_name.trim(),
            department: form.department,
            appointment_date: form.date,
            appointment_time: form.time.trim().toUpperCase(),
            appointment_type: form.type,
            status: form.status,
          }
        : a
    );
    setAppointments(next);
    saveAppointments(next);
    setEditOpen(false);
    setEditingId(null);
    toast({ title: "Appointment updated", description: "Changes saved successfully." });
  };

  const handleDelete = (id: string) => {
    const next = appointments.filter((a) => a.id !== id);
    setAppointments(next);
    saveAppointments(next);
    toast({ title: "Appointment removed", description: "Appointment deleted." });
  };

  return (
    <DashboardLayout title="Appointments" subtitle={`Today's schedule — ${todayLabel()}`}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card className="border-none shadow-sm"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Total</p><p className="text-xl font-semibold">{summary.total}</p></CardContent></Card>
          <Card className="border-none shadow-sm"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Confirmed</p><p className="text-xl font-semibold text-success">{summary.confirmed}</p></CardContent></Card>
          <Card className="border-none shadow-sm"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Pending</p><p className="text-xl font-semibold text-warning">{summary.pending}</p></CardContent></Card>
          <Card className="border-none shadow-sm"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Cancelled</p><p className="text-xl font-semibold text-destructive">{summary.cancelled}</p></CardContent></Card>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input placeholder="Search appointments..." className="pl-9 w-full sm:w-72 bg-card border-border" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={(value: "all" | AppointmentStatus) => setStatusFilter(value)}>
              <SelectTrigger className="w-full sm:w-44 bg-card border-border"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Confirmed">Confirmed</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="sm:ml-auto">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button size="sm"><Plus className="mr-2 h-4 w-4" /> New Appointment</Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-lg">
              <DialogHeader><DialogTitle>Add New Appointment</DialogTitle></DialogHeader>
              <AppointmentForm
                form={form}
                setForm={setForm}
                patientOptions={patientOptions}
                doctorOptions={doctorOptions}
                mode="add"
              />
                <DialogFooter className="gap-2 justify-end">
                  <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                  <Button onClick={handleAddAppointment}>Add Appointment</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader><DialogTitle>Edit Appointment</DialogTitle></DialogHeader>
            <AppointmentForm
              form={form}
              setForm={setForm}
              patientOptions={patientOptions}
              doctorOptions={doctorOptions}
              mode="edit"
            />
            <DialogFooter className="gap-2 justify-end">
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={handleEditAppointment}>Save Changes</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {filtered.length === 0 ? (
          <Card className="border-none shadow-sm">
            <CardContent className="p-8 text-center">
              <CalendarDays className="h-6 w-6 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm font-medium">No appointments found</p>
              <p className="text-xs text-muted-foreground mt-1">Change your filters or add a new appointment.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((apt) => (
              <Card key={apt.id} className="border-none shadow-sm hover:shadow-md transition-shadow">
                <CardContent className="p-5">
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className={`text-xs ${statusColor(apt.status)}`}>{apt.status}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-xs">{apt.appointment_type}</Badge>
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditDialog(apt)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDelete(apt.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-medium">{apt.patient_name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Stethoscope className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm text-muted-foreground">{apt.doctor_name} - {apt.department}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm text-muted-foreground">{apt.patient_id} · {apt.appointment_date} at {apt.appointment_time}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};

const AppointmentForm = ({
  form,
  setForm,
  patientOptions,
  doctorOptions,
  mode,
}: {
  mode: "add" | "edit";
  form: {
    patient_id: string;
    patient_name: string;
    doctor_name: string;
    department: string;
    date: string;
    time: string;
    type: string;
    status: AppointmentStatus;
  };
  patientOptions: PatientLite[];
  doctorOptions: string[];
  setForm: Dispatch<SetStateAction<{
    patient_id: string;
    patient_name: string;
    doctor_name: string;
    department: string;
    date: string;
    time: string;
    type: string;
    status: AppointmentStatus;
  }>>;
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
    <div className="space-y-1.5 sm:col-span-2">
      <Label>Patient Name</Label>
      <Select
        value={form.patient_id}
        onValueChange={(value) => {
          const selected = patientOptions.find((p) => p.patientId === value);
          if (!selected) return;
          setForm((f) => ({
            ...f,
            patient_id: selected.patientId,
            patient_name: selected.name,
            department: f.department || selected.department,
          }));
        }}
      >
        <SelectTrigger><SelectValue placeholder="Select patient" /></SelectTrigger>
        <SelectContent>
          {patientOptions.map((p) => (
            <SelectItem key={p.patientId} value={p.patientId}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
    {mode === "add" ? (
      <></>
    ) : (
      <></>
    )}
    <div className="space-y-1.5">
      <Label>Doctor Name</Label>
      <Input
        list="doctor-name-options"
        value={form.doctor_name}
        onChange={(e) => setForm((f) => ({ ...f, doctor_name: e.target.value }))}
        placeholder="Select doctor name"
      />
      <datalist id="doctor-name-options">
        {doctorOptions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
    <div className="space-y-1.5">
      <Label>Department</Label>
      <Select value={form.department} onValueChange={(value) => setForm((f) => ({ ...f, department: value }))}>
        <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
        <SelectContent>
          {departments.map((dept) => (
            <SelectItem key={dept} value={dept}>{dept}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5">
      <Label>Appointment Type</Label>
      <Select value={form.type} onValueChange={(value) => setForm((f) => ({ ...f, type: value }))}>
        <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
        <SelectContent>
          {appointmentTypes.map((type) => (
            <SelectItem key={type} value={type}>{type}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5">
      <Label>Date</Label>
      <Input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label>Time</Label>
      <Input value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} placeholder="e.g. 09:30 AM" />
    </div>
    <div className="space-y-1.5 sm:col-span-2">
      <Label>Status</Label>
      <Select value={form.status} onValueChange={(value: AppointmentStatus) => setForm((f) => ({ ...f, status: value }))}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="Confirmed">Confirmed</SelectItem>
          <SelectItem value="Pending">Pending</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
    </div>
  </div>
);

export default Appointments;
