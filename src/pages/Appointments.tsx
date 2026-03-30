import { Dispatch, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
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
import { Search, Plus, CalendarDays, Pencil, Trash2, Stethoscope, BedDouble } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { IST_TIMEZONE, todayISOInIST } from "@/lib/datetime";
import { useLocation, useNavigate } from "react-router-dom";

type AppointmentStatus = "Confirmed" | "Pending" | "Cancelled";

interface Appointment {
  id: string;
  patient_id?: string;
  patient_name: string;
  doctor_name: string;
  location: string;
  appointment_date: string;
  appointment_time: string;
  appointment_type: string;
  status: AppointmentStatus;
}

const appointmentTypes = ["Check-up", "Follow-up", "Consultation", "Lab Review", "Surgery Prep"];
const departments = ["Cardiology", "Dermatology", "Orthopedics", "Neurology", "General Medicine", "Pediatrics", "Oncology"];
const todayISO = () => todayISOInIST();
const todayLabel = () =>
  new Intl.DateTimeFormat("en-US", { timeZone: IST_TIMEZONE, month: "long", day: "numeric", year: "numeric" }).format(new Date());
const toDateInputValue = (value: string) => {
  if (!value) return todayISO();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return todayISO();
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};
const formatDateDdMmYyyy = (value: string) => {
  const normalized = toDateInputValue(value);
  const [yyyy, mm, dd] = normalized.split("-");
  if (!yyyy || !mm || !dd) return value || "—";
  return `${dd}-${mm}-${yyyy}`;
};
const formatDateYyyyMmDd = (value: string) => {
  const normalized = toDateInputValue(value);
  const [yyyy, mm, dd] = normalized.split("-");
  if (!yyyy || !mm || !dd) return value || "—";
  return `${yyyy}-${mm}-${dd}`;
};
const formatTimeAmPm = (value: string) => {
  const text = String(value || "").trim().toUpperCase();
  if (!text) return "—";
  const m = text.match(/^(\d{1,2})(?::(\d{1,2}))?\s*(AM|PM)?$/);
  if (!m) return value || "—";
  let hour = Number(m[1] || 0);
  let minute = Number(m[2] || 0);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return value || "—";
  if (minute < 0 || minute > 59) minute = 0;
  const meridian = m[3] || "";
  if (meridian === "AM") {
    if (hour === 12) hour = 0;
  } else if (meridian === "PM") {
    if (hour < 12) hour += 12;
  }
  if (hour < 0 || hour > 23) return value || "—";
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${suffix}`;
};
const timeSortValue = (value: string) => {
  const text = String(value || "").trim().toUpperCase();
  const m = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  let hour = Number(m[1] || 0);
  const minute = Number(m[2] || 0);
  const meridian = m[3] || "";
  if (meridian === "AM") {
    if (hour === 12) hour = 0;
  } else if (meridian === "PM") {
    if (hour < 12) hour += 12;
  }
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return Number.MAX_SAFE_INTEGER;
  return hour * 60 + minute;
};

const toTimeInputValue = (value: string) => {
  const text = String(value || "").trim().toUpperCase();
  if (!text) return "";
  const hhmm24 = text.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (hhmm24) return `${hhmm24[1]}:${hhmm24[2]}`;
  const m = text.match(/^(\d{1,2})(?::([0-5]\d))?\s*(AM|PM)?$/);
  if (!m) return "";
  let hour = Number(m[1] || 0);
  const minute = Number(m[2] || 0);
  const meridian = m[3] || "";
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return "";
  if (meridian === "AM") {
    if (hour === 12) hour = 0;
  } else if (meridian === "PM") {
    if (hour < 12) hour += 12;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return "";
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

interface PatientLite {
  patientId: string;
  patientCode: string;
  name: string;
  age: number;
  gender: string;
  location: string;
  mobile: string;
}

interface PatientApiRow {
  id: string;
  uhid?: string;
  name: string;
  age?: number | string;
  gender?: string;
  location: string;
  mobile?: string;
}

interface DoctorApiRow {
  id?: string | number;
  name: string;
}

interface AppointmentApiRow {
  id: string;
  uhid?: string;
  patient_id?: string;
  patient_name: string;
  doctor_name: string;
  location: string;
  appointment_date: string;
  appointment_time: string;
  appointment_type: string;
  status: AppointmentStatus;
}
interface AppointmentApiResponse {
  rows?: AppointmentApiRow[];
}

interface OPDVisitLookup {
  uhid?: string;
  visit_date?: string;
}

interface IPDAdmissionLookup {
  uhid?: string;
  admission_date?: string;
}

const uniqueNonEmpty = (values: string[]) =>
  [...new Set(values.map((v) => v.trim()).filter(Boolean))];
const toDateOnly = (value: string | undefined) => {
  const match = (value || "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] || "";
};
const normalizeCode = (value: string | undefined) => (value || "").trim().toUpperCase();

const statusColor = (status: string) => {
  switch (status) {
    case "Confirmed": return "bg-success/10 text-success border-success/20";
    case "Pending": return "bg-warning/10 text-warning border-warning/20";
    case "Cancelled": return "bg-destructive/10 text-destructive border-destructive/20";
    default: return "";
  }
};

const Appointments = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const editSaveButtonRef = useRef<HTMLButtonElement | null>(null);
  const addSaveButtonRef = useRef<HTMLButtonElement | null>(null);
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [doctorOptions, setDoctorOptions] = useState<string[]>([]);
  const [locationOptions, setLocationOptions] = useState<string[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [opdVisitsLookup, setOpdVisitsLookup] = useState<OPDVisitLookup[]>([]);
  const [ipdAdmissionsLookup, setIpdAdmissionsLookup] = useState<IPDAdmissionLookup[]>([]);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [referencesLoaded, setReferencesLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AppointmentStatus>("all");
  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    patient_id: "",
    patient_name: "",
    doctor_name: "",
    location: "",
    date: todayISO(),
    time: "",
    type: "",
    status: "Pending" as AppointmentStatus,
  });

  const patientByName = useMemo(() => new Map(patients.map((p) => [p.name.toLowerCase(), p])), [patients]);
  const todayIso = useMemo(() => todayISO(), []);
  const opdPatientCodesToday = useMemo(
    () =>
      new Set(
        opdVisitsLookup
          .filter((row) => toDateOnly(row.visit_date) === todayIso)
          .map((row) => normalizeCode(row.uhid))
          .filter(Boolean)
      ),
    [opdVisitsLookup, todayIso]
  );
  const ipdPatientCodesToday = useMemo(
    () =>
      new Set(
        ipdAdmissionsLookup
          .filter((row) => toDateOnly(row.admission_date) === todayIso)
          .map((row) => normalizeCode(row.uhid))
          .filter(Boolean)
      ),
    [ipdAdmissionsLookup, todayIso]
  );

  const loadReferenceDataFromDb = async () => {
    const [patientResult, doctorResult, opdResult, ipdResult] = await Promise.allSettled([
      apiGet<PatientApiRow[]>("/patients"),
      apiGet<DoctorApiRow[]>("/doctors"),
      apiGet<OPDVisitLookup[] | { rows?: OPDVisitLookup[] }>("/opd-visits?limit=1000"),
      apiGet<IPDAdmissionLookup[] | { rows?: IPDAdmissionLookup[] }>("/ipd-admissions?limit=1000"),
    ]);

    if (patientResult.status === "rejected") {
      toast({
        title: "Failed to load patients",
        description: patientResult.reason?.message || "Unable to load patients",
        variant: "destructive",
      });
    } else {
      const loadedPatients = (patientResult.value || [])
        .map((p) => ({
          patientId: (p.id || "").trim(),
          patientCode: (p.uhid || p.id || "").trim(),
          name: (p.name || "").trim(),
          age: Number(p.age || 0),
          gender: String(p.gender || "").trim(),
          location: (p.location || "").trim(),
          mobile: String(p.mobile || "").trim(),
        }))
        .filter((p) => p.patientCode && p.name);
      setPatients(
        loadedPatients
      );
      setLocationOptions(uniqueNonEmpty(loadedPatients.map((p) => p.location)));
    }

    if (doctorResult.status === "rejected") {
      toast({
        title: "Failed to load doctors",
        description: doctorResult.reason?.message || "Unable to load doctors",
        variant: "destructive",
      });
    } else {
      const sortedById = [...(doctorResult.value || [])].sort((a, b) =>
        String(a?.id ?? "").localeCompare(String(b?.id ?? ""), undefined, { numeric: true, sensitivity: "base" })
      );
      setDoctorOptions(uniqueNonEmpty(sortedById.map((d) => d.name || "")));
    }

    if (opdResult.status === "fulfilled") {
      const rows = opdResult.value;
      setOpdVisitsLookup(Array.isArray(rows) ? rows : Array.isArray(rows?.rows) ? rows.rows : []);
    }
    if (ipdResult.status === "fulfilled") {
      const rows = ipdResult.value;
      setIpdAdmissionsLookup(Array.isArray(rows) ? rows : Array.isArray(rows?.rows) ? rows.rows : []);
    }

    setReferencesLoaded(true);
  };

  const loadAppointmentsFromDb = async () => {
    setLoadingAppointments(true);
    let data: AppointmentApiRow[] = [];
    try {
      const raw = await apiGet<AppointmentApiRow[] | AppointmentApiResponse>("/appointments");
      data = Array.isArray(raw) ? raw : raw?.rows || [];
    } catch {
      setAppointments([]);
      setLocationOptions([]);
      toast({
        title: "Failed to load appointments",
        description: "Check MySQL API setup and appointments table.",
        variant: "destructive",
      });
      setLoadingAppointments(false);
      return;
    }

    const mapped = (data || []).map((a) => {
      const linkedPatient = patientByName.get((a.patient_name || "").toLowerCase());
      return {
        id: a.id,
        patient_id: normalizeCode(a.uhid || a.patient_id || linkedPatient?.patientCode || linkedPatient?.patientId || ""),
        patient_name: a.patient_name || "",
        doctor_name: a.doctor_name || "",
        location: a.location || linkedPatient?.location || "",
        appointment_date: toDateInputValue(a.appointment_date || todayISO()),
        appointment_time: a.appointment_time || "",
        appointment_type: a.appointment_type || "Consultation",
        status: ((a.status as AppointmentStatus) || "Pending"),
      } as Appointment;
    }).sort((left, right) => {
      const doctorCmp = (left.doctor_name || "").localeCompare(right.doctor_name || "", undefined, { sensitivity: "base" });
      if (doctorCmp !== 0) return doctorCmp;
      const leftDate = toDateInputValue(left.appointment_date || "");
      const rightDate = toDateInputValue(right.appointment_date || "");
      if (leftDate !== rightDate) return rightDate.localeCompare(leftDate);
      return timeSortValue(left.appointment_time) - timeSortValue(right.appointment_time);
    });

    setAppointments(mapped);
    setLoadingAppointments(false);
  };

  useEffect(() => {
    void loadReferenceDataFromDb();
  }, []);

  useEffect(() => {
    if (!referencesLoaded) return;
    void loadAppointmentsFromDb();
  }, [referencesLoaded]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if ((params.get("action") || "").toLowerCase() !== "new") return;
    const patientCode = (params.get("uhid") || "").trim();
    if (patientCode && !referencesLoaded) return;
    resetForm();
    if (patientCode) {
      const selectedPatient = patients.find(
        (p) => p.patientCode.toLowerCase() === patientCode.toLowerCase() || p.patientId.toLowerCase() === patientCode.toLowerCase()
      );
      if (selectedPatient) {
        setForm((f) => ({
          ...f,
          patient_id: selectedPatient.patientCode,
          patient_name: selectedPatient.name,
          location: selectedPatient.location || "",
        }));
      }
    }
    setOpen(true);
    navigate("/appointments", { replace: true });
  }, [location.search, navigate, referencesLoaded, patients]);

  const filtered = appointments.filter((a) => {
    const appointmentDate = toDateInputValue(a.appointment_date || "");
    if (appointmentDate < todayISO()) return false;
    const q = search.toLowerCase();
    const matchesSearch =
      a.patient_name.toLowerCase().includes(q) ||
      a.doctor_name.toLowerCase().includes(q) ||
      a.location.toLowerCase().includes(q) ||
      a.appointment_type.toLowerCase().includes(q) ||
      a.status.toLowerCase().includes(q);
    const matchesStatus = statusFilter === "all" || a.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const summary = useMemo(() => {
    const activeRows = appointments.filter((a) => {
      const appointmentDate = toDateInputValue(a.appointment_date || "");
      return appointmentDate >= todayISO();
    });
    const confirmed = activeRows.filter((a) => a.status === "Confirmed").length;
    const pending = activeRows.filter((a) => a.status === "Pending").length;
    const cancelled = activeRows.filter((a) => a.status === "Cancelled").length;
    return { total: activeRows.length, confirmed, pending, cancelled };
  }, [appointments]);

  const patientOptions = useMemo(() => patients, [patients]);
  const getPatientCode = (appointment: Appointment) =>
    normalizeCode(
      appointment.patient_id ||
      patientByName.get((appointment.patient_name || "").toLowerCase())?.patientCode ||
      patientByName.get((appointment.patient_name || "").toLowerCase())?.patientId ||
      ""
    );
  const getPatientMobile = (appointment: Appointment) => {
    const code = normalizeCode(appointment.patient_id);
    if (code) {
      const byCode = patients.find(
        (p) => normalizeCode(p.patientCode) === code || normalizeCode(p.patientId) === code
      );
      if (byCode?.mobile) return byCode.mobile;
    }
    const byName = patientByName.get((appointment.patient_name || "").toLowerCase());
    return byName?.mobile || "—";
  };
  const getPatientAgeGender = (appointment: Appointment) => {
    const code = normalizeCode(appointment.patient_id);
    const byCode = code
      ? patients.find((p) => normalizeCode(p.patientCode) === code || normalizeCode(p.patientId) === code)
      : undefined;
    const byName = byCode || patientByName.get((appointment.patient_name || "").toLowerCase());
    const age = Number(byName?.age || 0);
    const gender = String(byName?.gender || "").trim();
    if (age > 0 && gender) return `${age}/${gender}`;
    if (age > 0) return `${age}/—`;
    if (gender) return `—/${gender}`;
    return "—";
  };

  const validate = () => {
    if (!form.patient_name.trim() || !form.doctor_name.trim() || !form.date || !form.time || !form.type) {
      toast({ title: "Missing fields", description: "Please fill all required appointment details.", variant: "destructive" });
      return false;
    }
    const selectedPatient = patientByName.get(form.patient_name.trim().toLowerCase());
    if (!selectedPatient) {
      toast({ title: "Invalid patient", description: "Patient name not found in Patients DB.", variant: "destructive" });
      return false;
    }
    setForm((f) => ({ ...f, patient_id: selectedPatient.patientCode, location: selectedPatient.location || "" }));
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
      location: "",
      date: todayISO(),
      time: "",
      type: "",
      status: "Pending",
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.metaKey &&
        event.key.toLowerCase() === "a"
      ) {
        event.preventDefault();
        if (submitting) return;
        setEditingId(null);
        resetForm();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting]);

  const handleAddAppointment = async () => {
    if (!validate()) return;
    const selectedPatient = patientByName.get(form.patient_name.trim().toLowerCase());
    const selectedPatientCode = normalizeCode(selectedPatient?.patientCode || selectedPatient?.patientId || "");
    const hasTodayDuplicate = appointments.some((a) => {
      const rowPatientCode = normalizeCode(getPatientCode(a));
      const rowDate = toDateInputValue(a.appointment_date || "");
      return rowPatientCode && rowPatientCode === selectedPatientCode && rowDate === todayISO();
    });
    if (hasTodayDuplicate) {
      window.alert("Duplicate appointment for this patient.");
      setOpen(false);
      resetForm();
      return;
    }

    setSubmitting(true);
    try {
      await apiPost("/appointments", {
        patient_id: selectedPatient?.patientCode || selectedPatient?.patientId || null,
        patient_name: form.patient_name.trim(),
        doctor_name: form.doctor_name.trim(),
        location: selectedPatient?.location || "",
        appointment_date: form.date,
        appointment_time: form.time.trim().toUpperCase(),
        appointment_type: form.type,
        status: form.status,
      });
    } catch (error: any) {
      setSubmitting(false);
      toast({ title: "Failed to add appointment", description: error.message, variant: "destructive" });
      return;
    }

    await loadAppointmentsFromDb();
    setSubmitting(false);
    setOpen(false);
    resetForm();
    toast({ title: "Appointment added", description: "Appointment saved to DB." });
  };

  const openEditDialog = (appointment: Appointment) => {
    setEditingId(appointment.id);
    setForm({
      patient_name: appointment.patient_name,
      patient_id: appointment.patient_id,
      doctor_name: appointment.doctor_name,
      location: appointment.location,
      date: toDateInputValue(appointment.appointment_date),
      time: appointment.appointment_time,
      type: appointment.appointment_type,
      status: appointment.status,
    });
    setEditOpen(true);
  };

  const handleEditAppointment = async () => {
    if (!editingId || !validate()) return;
    setSubmitting(true);
    const selectedPatient = patientByName.get(form.patient_name.trim().toLowerCase());
    try {
      await apiPut(`/appointments/${editingId}`, {
        patient_name: form.patient_name.trim(),
        doctor_name: form.doctor_name.trim(),
        location: selectedPatient?.location || "",
        appointment_date: form.date,
        appointment_time: form.time.trim().toUpperCase(),
        appointment_type: form.type,
        status: form.status,
      });
    } catch (error: any) {
      setSubmitting(false);
      toast({ title: "Failed to update appointment", description: error.message, variant: "destructive" });
      return;
    }

    await loadAppointmentsFromDb();
    setSubmitting(false);
    setEditOpen(false);
    setEditingId(null);
    toast({ title: "Appointment updated", description: "Changes saved to DB." });
  };

  const handleDelete = async (id: string) => {
    const target = appointments.find((a) => String(a.id) === String(id));
    const patientLabel = target?.patient_name?.trim() || "this appointment";
    const confirmed = window.confirm(`Delete appointment for ${patientLabel}?`);
    if (!confirmed) return;
    try {
      await apiDelete(`/appointments/${id}`);
    } catch (error: any) {
      toast({ title: "Failed to delete appointment", description: error.message, variant: "destructive" });
      return;
    }
    await loadAppointmentsFromDb();
    toast({ title: "Appointment removed", description: "Appointment deleted from DB." });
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
              <Input
                placeholder="Search appointments..."
                className="pl-9 w-full sm:w-72 bg-card border-border"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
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
            <Dialog
              open={open}
              onOpenChange={(isOpen) => {
                setOpen(isOpen);
                if (isOpen) {
                  resetForm();
                }
              }}
            >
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
                includeWebAppointment={false}
                patientNameDisabled={false}
                defaultTimeOnFocus="10:00"
                onStatusTabPress={() => {
                  addSaveButtonRef.current?.focus();
                }}
              />
                <DialogFooter className="gap-2 justify-end">
                  <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                  <Button ref={addSaveButtonRef} onClick={handleAddAppointment} disabled={submitting}>
                    {submitting ? "Saving..." : "Add Appointment"}
                  </Button>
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
              includeWebAppointment={true}
              patientNameDisabled={true}
              defaultTimeOnFocus={undefined}
              onStatusTabPress={() => {
                editSaveButtonRef.current?.focus();
              }}
            />
            <DialogFooter className="gap-2 justify-end">
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button ref={editSaveButtonRef} onClick={handleEditAppointment} disabled={submitting}>
                {submitting ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {loadingAppointments ? (
          <Card className="border-none shadow-sm">
            <CardContent className="p-8 text-center">
              <p className="text-sm font-medium">Loading appointments...</p>
            </CardContent>
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="border-none shadow-sm">
            <CardContent className="p-8 text-center">
              <CalendarDays className="h-6 w-6 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm font-medium">No appointments found</p>
              <p className="text-xs text-muted-foreground mt-1">Change your filters or add a new appointment.</p>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-none shadow-sm">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-sm">
                  <thead>
                    <tr className="border-b bg-green-100/70 text-left">
                      <th className="px-4 py-3 font-medium">UHID</th>
                      <th className="px-4 py-3 font-medium">Patient Name</th>
                      <th className="px-4 py-3 font-medium">Age/Gender</th>
                      <th className="px-4 py-3 font-medium">Mobile</th>
                      <th className="px-4 py-3 font-medium">Doctor Name</th>
                      <th className="px-4 py-3 font-medium">Appointment Type</th>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">Time</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="[&>tr:nth-child(odd)]:bg-sky-50 [&>tr:nth-child(even)]:bg-slate-100">
                    {filtered.map((apt) => {
                      const patientCode = getPatientCode(apt);
                      const hasPatientCode = Boolean(patientCode);
                      const hasOpdToday = hasPatientCode && opdPatientCodesToday.has(patientCode);
                      const hasIpdToday = hasPatientCode && ipdPatientCodesToday.has(patientCode);
                      return (
                      <tr key={apt.id} className="border-b last:border-b-0 hover:bg-muted/30">
                        <td className="px-4 py-3">{apt.patient_id || "—"}</td>
                        <td className="px-4 py-3 font-medium">{apt.patient_name || "—"}</td>
                        <td className="px-4 py-3">{getPatientAgeGender(apt)}</td>
                        <td className="px-4 py-3">{getPatientMobile(apt)}</td>
                        <td className="px-4 py-3">{apt.doctor_name || "—"}</td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary" className="text-xs">{apt.appointment_type}</Badge>
                        </td>
                        <td className="px-4 py-3">{formatDateYyyyMmDd(apt.appointment_date)}</td>
                        <td className="px-4 py-3">{formatTimeAmPm(apt.appointment_time)}</td>
                        <td className="px-4 py-3">
                          <Badge variant="outline" className={`text-xs ${statusColor(apt.status)}`}>{apt.status}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-start gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title={!hasPatientCode ? "UHID missing" : hasOpdToday ? "OPD visit already exists for today" : "Add OPD Visit"}
                              disabled={!hasPatientCode || hasOpdToday}
                              onClick={() =>
                                navigate(
                                  `/opd?action=new&uhid=${encodeURIComponent(patientCode)}&doctor_name=${encodeURIComponent(
                                    apt.doctor_name || ""
                                  )}`
                                )
                              }
                            >
                              <Stethoscope className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title={!hasPatientCode ? "UHID missing" : hasIpdToday ? "IPD admission already exists for today" : "Admit IPD Patient"}
                              disabled={!hasPatientCode || hasIpdToday}
                              onClick={() =>
                                navigate(
                                  `/ipd?action=new&uhid=${encodeURIComponent(patientCode)}&doctor_name=${encodeURIComponent(
                                    apt.doctor_name || ""
                                  )}`
                                )
                              }
                            >
                              <BedDouble className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditDialog(apt)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => void handleDelete(apt.id)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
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
  includeWebAppointment,
  patientNameDisabled = false,
  defaultTimeOnFocus,
  onStatusTabPress,
}: {
  form: {
    patient_id: string;
    patient_name: string;
    doctor_name: string;
    location: string;
    date: string;
    time: string;
    type: string;
    status: AppointmentStatus;
  };
  patientOptions: PatientLite[];
  doctorOptions: string[];
  includeWebAppointment: boolean;
  patientNameDisabled?: boolean;
  defaultTimeOnFocus?: string;
  onStatusTabPress?: () => void;
  setForm: Dispatch<SetStateAction<{
    patient_id: string;
    patient_name: string;
    doctor_name: string;
    location: string;
    date: string;
    time: string;
    type: string;
    status: AppointmentStatus;
  }>>;
}) => (
  ((typeOptions) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
    <div className="space-y-1.5 sm:col-span-2">
      <Label>Patient Name</Label>
      <Input
        list="patient-name-options"
        disabled={patientNameDisabled}
        value={form.patient_name}
        onChange={(e) => {
          const typedName = e.target.value;
          const selected = patientOptions.find(
            (p) => p.name.toLowerCase() === typedName.trim().toLowerCase()
          );
          setForm((f) => ({
            ...f,
            patient_name: typedName,
            patient_id: selected?.patientCode || "",
            location: selected?.location || f.location,
          }));
        }}
        placeholder="Type patient name"
      />
      <datalist id="patient-name-options">
        {patientOptions.map((p) => (
          <option key={p.patientId} value={p.name} />
        ))}
      </datalist>
    </div>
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
      <Label>Appointment Type</Label>
      <Select value={form.type} onValueChange={(value) => setForm((f) => ({ ...f, type: value }))}>
        <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
        <SelectContent>
          {typeOptions.map((type) => (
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
      <Input
        type="time"
        value={toTimeInputValue(form.time)}
        onFocus={() => {
          if (defaultTimeOnFocus) {
            setForm((f) => ({ ...f, time: toTimeInputValue(f.time) || defaultTimeOnFocus }));
          }
        }}
        onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}
      />
    </div>
    <div className="space-y-1.5 sm:col-span-2">
      <Label>Status</Label>
      <Select value={form.status} onValueChange={(value: AppointmentStatus) => setForm((f) => ({ ...f, status: value }))}>
        <SelectTrigger
          onKeyDown={(e) => {
            if (e.key === "Tab" && !e.shiftKey && onStatusTabPress) {
              e.preventDefault();
              onStatusTabPress();
            }
          }}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Confirmed">Confirmed</SelectItem>
          <SelectItem value="Pending">Pending</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
    </div>
  </div>
  ))(includeWebAppointment ? ["Web Appointment", ...appointmentTypes] : appointmentTypes)
);

export default Appointments;
