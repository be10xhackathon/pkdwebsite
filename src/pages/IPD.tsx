import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Plus, BedDouble, AlertTriangle, UserCheck, Users, Pencil, Check, Trash2, Receipt } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { isValidTenDigitPhone, toTenDigitPhone } from "@/lib/phone";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { useLocation, useNavigate } from "react-router-dom";
import { nowInIST } from "@/lib/datetime";
const DOCTORS_STORAGE_KEY = "pkd_doctors_v1";

interface PatientLite {
  patientId: string;
  patientCode?: string;
  name: string;
  age: number;
  gender: string;
  mobile: string;
  address?: string;
  location: string;
}

interface IPDAdmission {
  id: string;
  patient_code?: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  contact: string;
  ward: string;
  bed_number: string;
  diagnosis: string;
  treating_doctor: string;
  address?: string;
  location: string;
  admission_date: string;
  expected_discharge: string;
  status: string;
  payment_status?: string;
  notes: string;
}
interface DoctorApiRow {
  name: string;
}
interface PatientApiRow {
  id: string;
  patient_code?: string;
  name: string;
  age: number;
  gender: string;
  mobile?: string;
  location?: string;
}
interface IPDAdmissionApiRow {
  id: string;
  patient_code?: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  contact?: string;
  ward: string;
  bed_number?: string;
  diagnosis?: string;
  treating_doctor: string;
  address?: string;
  location?: string;
  admission_date: string;
  expected_discharge?: string;
  status: string;
  payment_status?: string;
  notes?: string;
}

const emptyForm = {
  patient_code: "",
  patient_id: "",
  patient_name: "",
  age: "",
  gender: "Male",
  contact: "",
  ward: "General",
  bed_number: "",
  diagnosis: "",
  treating_doctor: "",
  location: "General Medicine",
  admission_date: "",
  expected_discharge: "",
  status: "Admitted",
  notes: "",
};

const statusColor = (status: string) => {
  switch (status) {
    case "Admitted": return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300";
    case "Critical": return "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300";
    case "Discharged": return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
    default: return "bg-muted text-muted-foreground";
  }
};

const wardColor = (ward: string) => {
  switch (ward) {
    case "ICU": return "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300";
    case "General": return "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300";
    case "Private": return "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300";
    case "Maternity": return "bg-pink-100 text-pink-800 dark:bg-pink-900/30 dark:text-pink-300";
    default: return "bg-muted text-muted-foreground";
  }
};

const loadDoctors = (): string[] => {
  try {
    const raw = localStorage.getItem(DOCTORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<{ name?: string }>;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map((d) => (d?.name || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
};

const formatDateTime12 = (value: Date) => {
  const yyyy = value.getFullYear();
  const mm = String(value.getMonth() + 1).padStart(2, "0");
  const dd = String(value.getDate()).padStart(2, "0");
  const hour24 = value.getHours();
  const hour12 = hour24 % 12 || 12;
  const hh = String(hour12).padStart(2, "0");
  const mi = String(value.getMinutes()).padStart(2, "0");
  const ss = String(value.getSeconds()).padStart(2, "0");
  const ampm = hour24 >= 12 ? "PM" : "AM";
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} ${ampm}`;
};

const paymentStatusColor = (status?: string) => {
  const s = String(status || "").trim().toLowerCase();
  if (s === "paid") return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
  if (s === "partially paid" || s === "partial") return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300";
  return "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300";
};

const parseDateTime = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dt12 = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):([0-5]\d):([0-5]\d)\s*(AM|PM)$/i);
  if (dt12) {
    const year = Number(dt12[1]);
    const month = Number(dt12[2]);
    const day = Number(dt12[3]);
    let hour = Number(dt12[4]);
    const minute = Number(dt12[5]);
    const second = Number(dt12[6]);
    const ampm = dt12[7].toUpperCase();
    if (hour < 1 || hour > 12) return null;
    if (ampm === "AM" && hour === 12) hour = 0;
    if (ampm === "PM" && hour !== 12) hour += 12;
    const d = new Date(year, month - 1, day, hour, minute, second);
    if (Number.isNaN(d.getTime())) return null;
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

  const dt24 = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})\s+([0-1]\d|2[0-3]):([0-5]\d):([0-5]\d)$/);
  if (dt24) {
    const d = new Date(
      Number(dt24[1]),
      Number(dt24[2]) - 1,
      Number(dt24[3]),
      Number(dt24[4]),
      Number(dt24[5]),
      Number(dt24[6])
    );
    if (Number.isNaN(d.getTime())) return null;
    return d;
  }

  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const d = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 0, 0, 0);
    if (Number.isNaN(d.getTime())) return null;
    return d;
  }
  return null;
};

const normalizeDateTime = (value: string | undefined) => {
  if (!value) return "";
  const parsed = parseDateTime(String(value));
  return parsed ? formatDateTime12(parsed) : "";
};

const isValidDateTime = (value: string) => Boolean(parseDateTime(value));

const nowDateTime12 = () => formatDateTime12(nowInIST());

const plusDaysDateTime12 = (days: number) => {
  const date = nowInIST();
  date.setDate(date.getDate() + days);
  return formatDateTime12(date);
};

const IPD = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [doctorOptions, setDoctorOptions] = useState<string[]>([]);
  const [admissions, setAdmissions] = useState<IPDAdmission[]>([]);
  const [loadingAdmissions, setLoadingAdmissions] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [patientLookup, setPatientLookup] = useState("");
  const [form, setForm] = useState(emptyForm);
  const patientLookupInputRef = useRef<HTMLInputElement | null>(null);
  const launchPrefillHandledRef = useRef(false);

  const patientOptions = useMemo(
    () => patients.filter((p) => p.patientId && p.name).sort((a, b) => a.name.localeCompare(b.name)),
    [patients]
  );

  const closeDialog = () => {
    setOpen(false);
    setEditingId(null);
    setPatientLookup("");
    setForm(emptyForm);
  };

  const getPatientOptionLabel = (p: PatientLite) => `${p.name} - ${p.patientCode || p.patientId}`;

  const findPatientFromLookup = (value: string) => {
    const key = value.trim().toLowerCase();
    if (!key) return undefined;
    return patientOptions.find((p) => {
      const code = (p.patientCode || p.patientId || "").trim().toLowerCase();
      return (
        getPatientOptionLabel(p).toLowerCase() === key ||
        p.name.trim().toLowerCase() === key ||
        code === key
      );
    });
  };

  useEffect(() => {
    if (!open || !editingId || patientOptions.length === 0) return;

    // Edit dialog requirement: focus Patient field and select first list item.
    const first = patientOptions[0];
    const firstLabel = getPatientOptionLabel(first);
    setPatientLookup(firstLabel);
    setForm((f) => ({
      ...f,
      patient_code: first.patientCode || first.patientId,
      patient_id: first.patientId,
      patient_name: first.name,
      age: String(first.age),
      gender: first.gender || "Male",
      contact: toTenDigitPhone(first.mobile || ""),
      location: first.location || f.location,
    }));

    setTimeout(() => {
      patientLookupInputRef.current?.focus();
      patientLookupInputRef.current?.select();
    }, 0);
  }, [open, editingId, patientOptions]);

  useEffect(() => {
    if (!open || editingId) return;
    setForm((f) => ({
      ...f,
      admission_date: isValidDateTime(f.admission_date) ? f.admission_date : nowDateTime12(),
      expected_discharge: isValidDateTime(f.expected_discharge) ? f.expected_discharge : plusDaysDateTime12(2),
    }));
  }, [open, editingId]);

  useEffect(() => {
    if (launchPrefillHandledRef.current) return;
    if (!patientOptions.length) return;
    const params = new URLSearchParams(location.search);
    const action = (params.get("action") || "").trim().toLowerCase();
    const patientCode = (params.get("patient_code") || "").trim().toLowerCase();
    if (action !== "new" || !patientCode) return;

    const patient = patientOptions.find((p) => (p.patientCode || "").trim().toLowerCase() === patientCode);
    if (!patient) return;

    launchPrefillHandledRef.current = true;
    setEditingId(null);
    setPatientLookup(getPatientOptionLabel(patient));
    setForm({
      ...emptyForm,
      patient_code: patient.patientCode || patient.patientId,
      patient_id: patient.patientId,
      patient_name: patient.name,
      age: String(patient.age || ""),
      gender: patient.gender || "Male",
      contact: toTenDigitPhone(patient.mobile || ""),
      location: patient.location || "General Medicine",
      admission_date: nowDateTime12(),
      expected_discharge: plusDaysDateTime12(2),
    });
    setOpen(true);
  }, [location.search, patientOptions]);

  useEffect(() => {
    const loadReferenceData = async () => {
      try {
        const [patientRows, doctorRows] = await Promise.all([
          apiGet<PatientApiRow[]>("/patients"),
          apiGet<DoctorApiRow[]>("/doctors"),
        ]);

        const mappedPatients = (patientRows || []).map((p) => ({
          patientId: p.id,
          patientCode: p.patient_code || "",
          name: p.name || "",
          age: Number(p.age || 0),
          gender: p.gender || "Male",
          mobile: p.mobile || "",
          address: (p as any).address || "",
          location: p.location || "",
        }));
        setPatients(mappedPatients);

        const names = [...new Set((doctorRows || []).map((d) => (d?.name || "").trim()).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b));
        setDoctorOptions(names);
        localStorage.setItem(DOCTORS_STORAGE_KEY, JSON.stringify(names.map((name) => ({ name }))));
      } catch (error: any) {
        toast({
          title: "Failed to load reference data",
          description: error?.message || "Unable to load patients/doctors from DB.",
          variant: "destructive",
        });
        setDoctorOptions(loadDoctors());
      }
    };

    const loadIpdFromDb = async () => {
      setLoadingAdmissions(true);
      try {
        const rows = await apiGet<IPDAdmissionApiRow[]>("/ipd-admissions");
        const mapped = (rows || []).map((r) => ({
          id: r.id,
          patient_code: r.patient_code || "",
          patient_id: r.patient_id || "",
          patient_name: r.patient_name || "",
          age: Number(r.age || 0),
          gender: r.gender || "Male",
          contact: r.contact || "",
          ward: r.ward || "General",
          bed_number: r.bed_number || "",
          diagnosis: r.diagnosis || "",
          treating_doctor: r.treating_doctor || "",
          address: (r as any).address || "",
          location: r.location || "",
          admission_date: normalizeDateTime(r.admission_date) || nowDateTime12(),
          expected_discharge: normalizeDateTime(r.expected_discharge),
          status: r.status || "Admitted",
          payment_status: r.payment_status || "Unpaid",
          notes: r.notes || "",
        })) as IPDAdmission[];
        setAdmissions(mapped);
      } catch (error: any) {
        toast({
          title: "Failed to load IPD admissions",
          description: error?.message || "Unable to load ipd_admissions table.",
          variant: "destructive",
        });
      } finally {
        setLoadingAdmissions(false);
      }
    };

    void loadReferenceData();
    void loadIpdFromDb();
  }, []);

  const refreshAdmissions = async () => {
    setLoadingAdmissions(true);
    try {
      const rows = await apiGet<IPDAdmissionApiRow[]>("/ipd-admissions");
      const mapped = (rows || []).map((r) => ({
        id: r.id,
        patient_code: r.patient_code || "",
        patient_id: r.patient_id || "",
        patient_name: r.patient_name || "",
        age: Number(r.age || 0),
        gender: r.gender || "Male",
        contact: r.contact || "",
        ward: r.ward || "General",
        bed_number: r.bed_number || "",
        diagnosis: r.diagnosis || "",
        treating_doctor: r.treating_doctor || "",
        address: (r as any).address || "",
        location: r.location || "",
        admission_date: normalizeDateTime(r.admission_date) || nowDateTime12(),
        expected_discharge: normalizeDateTime(r.expected_discharge),
        status: r.status || "Admitted",
        payment_status: r.payment_status || "Unpaid",
        notes: r.notes || "",
      })) as IPDAdmission[];
      setAdmissions(mapped);
    } catch (error: any) {
      toast({
        title: "Failed to refresh IPD admissions",
        description: error?.message || "Unable to refresh ipd_admissions table.",
        variant: "destructive",
      });
    } finally {
      setLoadingAdmissions(false);
    }
  };

  const handleSubmit = async () => {
    if (!form.patient_id || !form.patient_name || !form.treating_doctor || !form.age) {
      toast({ title: "Missing fields", description: "Patient ID, name, age and doctor are required.", variant: "destructive" });
      return;
    }
    if (!form.patient_code && !patients.some((p) => p.patientId === form.patient_id)) {
      toast({ title: "Invalid Patient", description: "Patient not found in Patients table.", variant: "destructive" });
      return;
    }
    if (form.contact.trim() && !isValidTenDigitPhone(form.contact)) {
      toast({ title: "Error", description: "Invalid Phone/Mobile No.", variant: "destructive" });
      return;
    }
    if (!isValidDateTime(form.admission_date)) {
      toast({ title: "Error", description: "Admission Date must be in yyyy-mm-dd hh:mm:ss AM/PM format.", variant: "destructive" });
      return;
    }
    if (!isValidDateTime(form.expected_discharge)) {
      toast({ title: "Error", description: "Expected Discharge must be in yyyy-mm-dd hh:mm:ss AM/PM format.", variant: "destructive" });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        patient_code: form.patient_code.trim(),
        patient_id: form.patient_id.trim(),
        patient_name: form.patient_name.trim(),
        age: Number.parseInt(form.age, 10),
        gender: form.gender,
        contact: form.contact.trim(),
        ward: form.ward,
        bed_number: form.bed_number.trim(),
        diagnosis: form.diagnosis.trim(),
        treating_doctor: form.treating_doctor.trim(),
        location: form.location,
        admission_date: form.admission_date.trim(),
        expected_discharge: form.expected_discharge || null,
        status: form.status,
        notes: form.notes.trim(),
      };

      if (editingId) {
        await apiPut(`/ipd-admissions/${editingId}`, payload);
      } else {
        await apiPost("/ipd-admissions", payload);
      }

      await refreshAdmissions();
      toast({ title: editingId ? "Patient updated" : "Patient admitted", description: editingId ? "IPD record updated." : "New IPD admission recorded." });
      closeDialog();
    } catch (error: any) {
      toast({ title: "Save failed", description: error?.message || "Unable to save IPD admission.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNotesEnterSubmit = (event: KeyboardEvent<HTMLInputElement>) => {
    if (editingId) return;
    if (event.key !== "Enter" || event.shiftKey || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    void handleSubmit();
  };

  const openEdit = (a: IPDAdmission) => {
    setEditingId(a.id);
    const matchedPatient = patientOptions.find((p) => p.patientId === a.patient_id);
    setPatientLookup(matchedPatient ? getPatientOptionLabel(matchedPatient) : `${a.patient_name} - ${a.patient_id}`);
    setForm({
      patient_code: a.patient_code || matchedPatient?.patientCode || "",
      patient_id: a.patient_id,
      patient_name: a.patient_name,
      age: String(a.age),
      gender: a.gender,
      contact: a.contact,
      ward: a.ward,
      bed_number: a.bed_number,
      diagnosis: a.diagnosis,
      treating_doctor: a.treating_doctor,
      location: a.location,
      expected_discharge: normalizeDateTime(a.expected_discharge),
      admission_date: normalizeDateTime(a.admission_date),
      status: a.status,
      notes: a.notes,
    });
    setOpen(true);
  };

  const handleDischarge = async (admission: IPDAdmission) => {
    if (admission.status === "Discharged") {
      toast({ title: "Already discharged", description: "This patient is already discharged." });
      return;
    }
    const confirmed = window.confirm(`Discharge ${admission.patient_name}?`);
    if (!confirmed) return;

    setSubmitting(true);
    try {
      await apiPut(`/ipd-admissions/${admission.id}`, {
        patient_code: admission.patient_code || "",
        patient_id: admission.patient_id,
        patient_name: admission.patient_name,
        age: admission.age,
        gender: admission.gender,
        contact: admission.contact,
        ward: admission.ward,
        bed_number: admission.bed_number,
        diagnosis: admission.diagnosis,
        treating_doctor: admission.treating_doctor,
        location: admission.location,
        expected_discharge: admission.expected_discharge || nowDateTime12(),
        status: "Discharged",
        notes: admission.notes,
      });
      await refreshAdmissions();
      toast({ title: "Patient discharged", description: "IPD status updated to Discharged." });
    } catch (error: any) {
      toast({ title: "Discharge failed", description: error?.message || "Unable to discharge patient.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (admission: IPDAdmission) => {
    const confirmed = window.confirm(`Delete IPD record for ${admission.patient_name}?`);
    if (!confirmed) return;

    setSubmitting(true);
    try {
      await apiDelete(`/ipd-admissions/${admission.id}`);
      await refreshAdmissions();
      toast({ title: "Record deleted", description: "IPD admission record removed." });
    } catch (error: any) {
      toast({ title: "Delete failed", description: error?.message || "Unable to delete IPD record.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = admissions.filter((a) => {
    const q = search.toLowerCase();
    return (
      (a.patient_code || "").toLowerCase().includes(q) ||
      a.patient_id.toLowerCase().includes(q) ||
      a.patient_name.toLowerCase().includes(q) ||
      a.treating_doctor.toLowerCase().includes(q) ||
      a.ward.toLowerCase().includes(q) ||
      (a.address || "").toLowerCase().includes(q) ||
      a.location.toLowerCase().includes(q) ||
      a.status.toLowerCase().includes(q)
    );
  });

  const totalAdmitted = admissions.filter((a) => a.status === "Admitted").length;
  const totalCritical = admissions.filter((a) => a.status === "Critical").length;
  const totalDischarged = admissions.filter((a) => a.status === "Discharged").length;

  return (
    <DashboardLayout title="IPD" subtitle="Inpatient Department">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card><CardContent className="flex items-center gap-4 p-4"><div className="rounded-full bg-blue-100 dark:bg-blue-900/30 p-3"><Users className="h-5 w-5 text-blue-600" /></div><div><p className="text-sm text-muted-foreground">Total Patients</p><p className="text-2xl font-bold">{admissions.length}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-4 p-4"><div className="rounded-full bg-green-100 dark:bg-green-900/30 p-3"><BedDouble className="h-5 w-5 text-green-600" /></div><div><p className="text-sm text-muted-foreground">Admitted</p><p className="text-2xl font-bold">{totalAdmitted}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-4 p-4"><div className="rounded-full bg-red-100 dark:bg-red-900/30 p-3"><AlertTriangle className="h-5 w-5 text-red-600" /></div><div><p className="text-sm text-muted-foreground">Critical</p><p className="text-2xl font-bold">{totalCritical}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-4 p-4"><div className="rounded-full bg-emerald-100 dark:bg-emerald-900/30 p-3"><UserCheck className="h-5 w-5 text-emerald-600" /></div><div><p className="text-sm text-muted-foreground">Discharged</p><p className="text-2xl font-bold">{totalDischarged}</p></div></CardContent></Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4 items-start sm:items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search PatientID, patient, ward..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : closeDialog())}>
          <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> Admit Patient</Button></DialogTrigger>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editingId ? "Edit IPD Patient" : "New IPD Admission"}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Label>Patient (Name - Code) *</Label>
                <Input
                  ref={patientLookupInputRef}
                  list="ipd-patient-options"
                  value={patientLookup}
                  onChange={(e) => {
                    const typed = e.target.value;
                    setPatientLookup(typed);
                    const selected = findPatientFromLookup(typed);
                    if (!selected) {
                      setForm((f) => ({ ...f, patient_code: "", patient_id: "", patient_name: typed }));
                      return;
                    }
                    setForm((f) => ({
                      ...f,
                      patient_code: selected.patientCode || selected.patientId,
                      patient_id: selected.patientId,
                      patient_name: selected.name,
                      age: String(selected.age),
                      gender: selected.gender || "Male",
                      contact: toTenDigitPhone(selected.mobile || ""),
                      location: selected.location || f.location,
                    }));
                  }}
                  placeholder="Type patient name or patient code"
                />
                <datalist id="ipd-patient-options">
                  {patientOptions.map((p) => (
                    <option key={p.patientId} value={getPatientOptionLabel(p)} />
                  ))}
                </datalist>
              </div>
              <div><Label>Age *</Label><Input type="number" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} /></div>
              <div><Label>Gender</Label><Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Male">Male</SelectItem><SelectItem value="Female">Female</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent></Select></div>
              <div>
                <Label>Mobile</Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  value={form.contact}
                  onChange={(e) => setForm({ ...form, contact: toTenDigitPhone(e.target.value) })}
                />
              </div>
              <div><Label>Ward</Label><Select value={form.ward} onValueChange={(v) => setForm({ ...form, ward: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="General">General</SelectItem><SelectItem value="ICU">ICU</SelectItem><SelectItem value="Private">Private</SelectItem><SelectItem value="Maternity">Maternity</SelectItem></SelectContent></Select></div>
              <div><Label>Bed Number</Label><Input value={form.bed_number} onChange={(e) => setForm({ ...form, bed_number: e.target.value })} /></div>
              <div><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
              <div className="col-span-2">
                <Label>Treating Doctor *</Label>
                <Input
                  list="ipd-doctor-options"
                  value={form.treating_doctor}
                  onChange={(e) => setForm({ ...form, treating_doctor: e.target.value })}
                  placeholder="Type doctor name"
                />
                <datalist id="ipd-doctor-options">
                  {doctorOptions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <div className="col-span-2"><Label>Diagnosis</Label><Input value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} /></div>
              <div>
                <Label>Admission Date *</Label>
                <Input
                  value={form.admission_date}
                  placeholder="yyyy-mm-dd hh:mm:ss AM/PM"
                  onFocus={() => {
                    if (!isValidDateTime(form.admission_date)) {
                      setForm((f) => ({ ...f, admission_date: nowDateTime12() }));
                    }
                  }}
                  onChange={(e) => setForm({ ...form, admission_date: e.target.value })}
                />
              </div>
              <div>
                <Label>Expected Discharge *</Label>
                <Input
                  value={form.expected_discharge}
                  placeholder="yyyy-mm-dd hh:mm:ss AM/PM"
                  onFocus={() => {
                    if (!isValidDateTime(form.expected_discharge)) {
                      setForm((f) => ({ ...f, expected_discharge: plusDaysDateTime12(2) }));
                    }
                  }}
                  onChange={(e) => setForm({ ...form, expected_discharge: e.target.value })}
                />
              </div>
              <div><Label>Status</Label><Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Admitted">Admitted</SelectItem><SelectItem value="Critical">Critical</SelectItem><SelectItem value="Discharged">Discharged</SelectItem></SelectContent></Select></div>
              <div className="col-span-2">
                <Label>Notes</Label>
                <Input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  onKeyDown={handleNotesEnterSubmit}
                />
              </div>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={() => void handleSubmit()} disabled={submitting}>
                {submitting ? "Saving..." : editingId ? "Update Patient" : "Admit Patient"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardContent className="p-0">
          {loadingAdmissions ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">Loading admissions...</div>
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">No admissions found</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>IPD ID</TableHead>
                  <TableHead>Patient Code</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Age/Gender</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Ward / Bed</TableHead>
                  <TableHead>Diagnosis</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Admitted</TableHead>
                  <TableHead>Discharged</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-28"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{a.id || "—"}</TableCell>
                    <TableCell>{a.patient_code || "—"}</TableCell>
                    <TableCell className="font-medium">{a.patient_name}</TableCell>
                    <TableCell>{a.age} / {a.gender.charAt(0)}</TableCell>
                    <TableCell>{a.address || "—"}</TableCell>
                    <TableCell><Badge variant="secondary" className={wardColor(a.ward)}>{a.ward}</Badge>{a.bed_number && <span className="ml-1 text-xs text-muted-foreground">{a.bed_number}</span>}</TableCell>
                    <TableCell className="max-w-[180px] truncate">{a.diagnosis || "—"}</TableCell>
                    <TableCell>{a.treating_doctor}</TableCell>
                    <TableCell>{a.admission_date}</TableCell>
                    <TableCell>{a.expected_discharge || "—"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Badge className={statusColor(a.status)}>{a.status}</Badge>
                        <Badge className={paymentStatusColor(a.payment_status)}>{a.payment_status || "Unpaid"}</Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            if (!a.patient_code) {
                              toast({
                                title: "Billing unavailable",
                                description: "Patient Code is missing for this IPD record.",
                                variant: "destructive",
                              });
                              return;
                            }
                            navigate(`/billing?patient_code=${encodeURIComponent(a.patient_code)}`);
                          }}
                          disabled={submitting}
                          title="Billing"
                        >
                          <Receipt className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => void handleDischarge(a)}
                          disabled={submitting || a.status === "Discharged"}
                          title="Discharge"
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(a)} disabled={submitting} title="Edit">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => void handleDelete(a)}
                          disabled={submitting}
                          className="text-destructive hover:text-destructive"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </DashboardLayout>
  );
};

export default IPD;
