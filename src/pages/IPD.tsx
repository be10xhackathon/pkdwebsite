import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Plus, Pencil, Home, Trash2, IndianRupee, Printer } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { isValidTenDigitPhone, toTenDigitPhone } from "@/lib/phone";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { useLocation, useNavigate } from "react-router-dom";
import { nowInIST, todayISOInIST } from "@/lib/datetime";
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
  uhid?: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  contact: string;
  ward: string;
  room_type: string;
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
  id?: string | number;
  name: string;
}
interface DoctorLite {
  id: string;
  name: string;
}
interface ServiceApiRow {
  service_name?: string;
  category?: string;
}
interface PatientApiRow {
  id: string;
  uhid?: string;
  name: string;
  age: number;
  gender: string;
  mobile?: string;
  location?: string;
}
interface IPDAdmissionApiRow {
  id: string;
  uhid?: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  contact?: string;
  ward: string;
  room_type?: string;
  bed_number?: string;
  diagnosis?: string;
  treating_doctor: string;
  address?: string;
  location?: string;
  admission_date: string;
  expected_discharge?: string;
  dischaged_date?: string;
  discharged_date?: string;
  status: string;
  payment_status?: string;
  notes?: string;
}

const emptyForm = {
  uhid: "",
  patient_id: "",
  patient_name: "",
  contact: "",
  ward: "General",
  room_type: "General",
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

const formatDateTime12NoSeconds = (value: Date) => {
  const yyyy = value.getFullYear();
  const mm = String(value.getMonth() + 1).padStart(2, "0");
  const dd = String(value.getDate()).padStart(2, "0");
  const hour24 = value.getHours();
  const hour12 = hour24 % 12 || 12;
  const hh = String(hour12).padStart(2, "0");
  const mi = String(value.getMinutes()).padStart(2, "0");
  const ampm = hour24 >= 12 ? "PM" : "AM";
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} ${ampm}`;
};

const formatDateTimeLocal = (value: Date) => {
  const yyyy = value.getFullYear();
  const mm = String(value.getMonth() + 1).padStart(2, "0");
  const dd = String(value.getDate()).padStart(2, "0");
  const hh = String(value.getHours()).padStart(2, "0");
  const mi = String(value.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
};

const paymentStatusColor = (status?: string) => {
  const s = String(status || "").trim().toLowerCase();
  if (s === "paid") return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
  if (s === "partially paid" || s === "partial") return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300";
  return "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300";
};
const formatAgeGender = (age?: number, gender?: string) => {
  const safeAge = Number(age || 0);
  const safeGender = String(gender || "").trim();
  if (safeAge > 0 && safeGender) return `${safeAge}/${safeGender}`;
  if (safeAge > 0) return `${safeAge}/—`;
  if (safeGender) return `—/${safeGender}`;
  return "—";
};

const getAdmissionMobile = (admission: IPDAdmission, patients: PatientLite[]) => {
  const byContact = String(admission.contact || "").trim();
  if (byContact) return byContact;
  const code = String(admission.uhid || "").trim().toLowerCase();
  const pid = String(admission.patient_id || "").trim().toLowerCase();
  const name = String(admission.patient_name || "").trim().toLowerCase();
  const patient = patients.find((p) => {
    const pCode = String(p.patientCode || "").trim().toLowerCase();
    const pId = String(p.patientId || "").trim().toLowerCase();
    const pName = String(p.name || "").trim().toLowerCase();
    return (code && pCode === code) || (pid && pId === pid) || (name && pName === name);
  });
  return String(patient?.mobile || "").trim() || "—";
};

const parseDateTime = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dtLocal = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T([0-1]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (dtLocal) {
    const year = Number(dtLocal[1]);
    const month = Number(dtLocal[2]);
    const day = Number(dtLocal[3]);
    const d = new Date(
      year,
      month - 1,
      day,
      Number(dtLocal[4]),
      Number(dtLocal[5]),
      Number(dtLocal[6] || 0)
    );
    if (Number.isNaN(d.getTime())) return null;
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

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
    const year = Number(dt24[1]);
    const month = Number(dt24[2]);
    const day = Number(dt24[3]);
    const d = new Date(
      year,
      month - 1,
      day,
      Number(dt24[4]),
      Number(dt24[5]),
      Number(dt24[6])
    );
    if (Number.isNaN(d.getTime())) return null;
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

  const dt24NoSec = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})\s+([0-1]\d|2[0-3]):([0-5]\d)$/);
  if (dt24NoSec) {
    const year = Number(dt24NoSec[1]);
    const month = Number(dt24NoSec[2]);
    const day = Number(dt24NoSec[3]);
    const d = new Date(
      year,
      month - 1,
      day,
      Number(dt24NoSec[4]),
      Number(dt24NoSec[5]),
      0
    );
    if (Number.isNaN(d.getTime())) return null;
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const d = new Date(year, month - 1, day, 0, 0, 0);
    if (Number.isNaN(d.getTime())) return null;
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }
  return null;
};

const normalizeDateTime = (value: string | undefined) => {
  if (!value) return "";
  const parsed = parseDateTime(String(value));
  return parsed ? formatDateTime12(parsed) : "";
};

const formatDateTimeForTable = (value: string | undefined) => {
  if (!value) return "—";
  const parsed = parseDateTime(String(value));
  return parsed ? formatDateTime12NoSeconds(parsed) : String(value);
};

const normalizeDateTimeInput = (value: string | undefined) => {
  if (!value) return "";
  const parsed = parseDateTime(String(value));
  return parsed ? formatDateTimeLocal(parsed) : "";
};

const toBackendDateTime = (value: string | undefined) => {
  const parsed = parseDateTime(String(value || ""));
  return parsed ? formatDateTime12(parsed) : String(value || "").trim();
};

const isValidDateTime = (value: string) => Boolean(parseDateTime(value));
const dateOnly = (value: string | undefined) => {
  const match = String(value || "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] || "";
};

const nowDateTime12 = () => formatDateTime12(nowInIST());
const nowDateTimeLocal = () => formatDateTimeLocal(nowInIST());

const plusDaysDateTime12 = (days: number) => {
  const date = nowInIST();
  date.setDate(date.getDate() + days);
  return formatDateTime12(date);
};
const plusDaysDateTimeLocal = (days: number) => {
  const date = nowInIST();
  date.setDate(date.getDate() + days);
  return formatDateTimeLocal(date);
};

const escapeHtml = (value: string | number | undefined | null) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const IPD = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [doctors, setDoctors] = useState<DoctorLite[]>([]);
  const [doctorOptions, setDoctorOptions] = useState<string[]>([]);
  const [roomTypeOptions, setRoomTypeOptions] = useState<string[]>([]);
  const [admissions, setAdmissions] = useState<IPDAdmission[]>([]);
  const [loadingAdmissions, setLoadingAdmissions] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [prefilledPatientLocked, setPrefilledPatientLocked] = useState(false);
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
    setPrefilledPatientLocked(false);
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
      uhid: first.patientCode || first.patientId,
      patient_id: first.patientId,
      patient_name: first.name,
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
      room_type: f.room_type?.trim() ? f.room_type : (roomTypeOptions[0] || "General"),
      admission_date: isValidDateTime(f.admission_date) ? f.admission_date : nowDateTimeLocal(),
      expected_discharge: isValidDateTime(f.expected_discharge) ? f.expected_discharge : plusDaysDateTimeLocal(2),
    }));
  }, [open, editingId, roomTypeOptions]);

  useEffect(() => {
    if (launchPrefillHandledRef.current) return;
    if (!patientOptions.length) return;
    const params = new URLSearchParams(location.search);
    const action = (params.get("action") || "").trim().toLowerCase();
    const patientCode = (params.get("uhid") || "").trim().toLowerCase();
    const doctorName = (params.get("doctor_name") || "").trim();
    if (action !== "new" || !patientCode) return;

    const patient = patientOptions.find((p) => (p.patientCode || "").trim().toLowerCase() === patientCode);
    if (!patient) return;

    launchPrefillHandledRef.current = true;
    setEditingId(null);
    setPrefilledPatientLocked(true);
    setPatientLookup(getPatientOptionLabel(patient));
    setForm({
      ...emptyForm,
      uhid: patient.patientCode || patient.patientId,
      patient_id: patient.patientId,
      patient_name: patient.name,
      contact: toTenDigitPhone(patient.mobile || ""),
      location: patient.location || "General Medicine",
      treating_doctor: doctorName,
      admission_date: nowDateTimeLocal(),
      expected_discharge: plusDaysDateTimeLocal(2),
    });
    setOpen(true);
  }, [location.search, patientOptions]);

  useEffect(() => {
    const loadReferenceData = async () => {
      try {
        const [patientRows, doctorRows, serviceRows] = await Promise.all([
          apiGet<PatientApiRow[]>("/patients"),
          apiGet<DoctorApiRow[]>("/doctors"),
          apiGet<ServiceApiRow[]>("/services"),
        ]);

        const mappedPatients = (patientRows || []).map((p) => ({
          patientId: p.id,
          patientCode: p.uhid || "",
          name: p.name || "",
          age: Number(p.age || 0),
          gender: p.gender || "Male",
          mobile: p.mobile || "",
          address: (p as any).address || "",
          location: p.location || "",
        }));
        setPatients(mappedPatients);

        const sortedById = [...(doctorRows || [])].sort((a, b) =>
          String(a?.id ?? "").localeCompare(String(b?.id ?? ""), undefined, { numeric: true, sensitivity: "base" })
        );
        const doctorList: DoctorLite[] = [];
        const seenDoctorIds = new Set<string>();
        const seen = new Set<string>();
        const names: string[] = [];
        for (const row of sortedById) {
          const id = String(row?.id ?? "").trim();
          const name = (row?.name || "").trim();
          if (!name) continue;
          if (id && !seenDoctorIds.has(id)) {
            doctorList.push({ id, name });
            seenDoctorIds.add(id);
          } else if (!id) {
            doctorList.push({ id: name, name });
          }
          const key = name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          names.push(name);
        }
        setDoctors(doctorList);
        setDoctorOptions(names);
        localStorage.setItem(DOCTORS_STORAGE_KEY, JSON.stringify(names.map((name) => ({ name }))));

        const roomTypes = [
          ...new Set(
            (serviceRows || [])
              .filter((s) => (s.category || "").trim().toLowerCase() === "room charges")
              .map((s) => (s.service_name || "").trim())
              .filter(Boolean)
          ),
        ];
        setRoomTypeOptions(roomTypes);
      } catch (error: any) {
        toast({
          title: "Failed to load reference data",
          description: error?.message || "Unable to load patients/doctors from DB.",
          variant: "destructive",
        });
        setDoctors([]);
        setDoctorOptions(loadDoctors());
        setRoomTypeOptions([]);
      }
    };

    const loadIpdFromDb = async () => {
      setLoadingAdmissions(true);
      try {
        const rows = await apiGet<IPDAdmissionApiRow[]>("/ipd-admissions");
        const mapped = (rows || []).map((r) => ({
          id: r.id,
          uhid: r.uhid || "",
          patient_id: r.patient_id || "",
          patient_name: r.patient_name || "",
          age: Number(r.age || 0),
          gender: r.gender || "Male",
          contact: r.contact || "",
          ward: r.ward || "General",
          room_type: (r as any).room_type || "General",
          bed_number: r.bed_number || "",
          diagnosis: r.diagnosis || "",
          treating_doctor: r.treating_doctor || "",
          address: (r as any).address || "",
          location: r.location || "",
          admission_date: normalizeDateTime(r.admission_date) || nowDateTime12(),
          expected_discharge: normalizeDateTime((r as any).dischaged_date || (r as any).discharged_date || r.expected_discharge),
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
        setPrefilledPatientLocked(false);
        setPatientLookup("");
        setForm({ ...emptyForm });
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting]);

  const refreshAdmissions = async () => {
    setLoadingAdmissions(true);
    try {
      const rows = await apiGet<IPDAdmissionApiRow[]>("/ipd-admissions");
      const mapped = (rows || []).map((r) => ({
        id: r.id,
        uhid: r.uhid || "",
        patient_id: r.patient_id || "",
        patient_name: r.patient_name || "",
        age: Number(r.age || 0),
        gender: r.gender || "Male",
        contact: r.contact || "",
        ward: r.ward || "General",
        room_type: (r as any).room_type || "General",
        bed_number: r.bed_number || "",
        diagnosis: r.diagnosis || "",
        treating_doctor: r.treating_doctor || "",
        address: (r as any).address || "",
        location: r.location || "",
        admission_date: normalizeDateTime(r.admission_date) || nowDateTime12(),
        expected_discharge: normalizeDateTime((r as any).dischaged_date || (r as any).discharged_date || r.expected_discharge),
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
    if (!form.patient_id || !form.patient_name || !form.treating_doctor) {
      toast({ title: "Missing fields", description: "UHID, name and doctor are required.", variant: "destructive" });
      return;
    }
    if (!form.uhid && !patients.some((p) => p.patientId === form.patient_id)) {
      toast({ title: "Invalid Patient", description: "Patient not found in Patients table.", variant: "destructive" });
      return;
    }
    if (form.contact.trim() && !isValidTenDigitPhone(form.contact)) {
      toast({ title: "Error", description: "Invalid Phone/Mobile No.", variant: "destructive" });
      return;
    }
    const admissionDateValue = isValidDateTime(form.admission_date) ? form.admission_date : nowDateTimeLocal();
    const expectedDischargeValue = isValidDateTime(form.expected_discharge) ? form.expected_discharge : plusDaysDateTimeLocal(2);
    if (!editingId) {
      const today = todayISOInIST();
      const targetUhid = form.uhid.trim();
      const hasTodayDuplicate = admissions.some((a) => {
        const existingUhid = String(a.uhid || "").trim();
        return existingUhid === targetUhid && dateOnly(a.admission_date) === today;
      });
      if (hasTodayDuplicate) {
        window.alert("Duplicate IPD admission for this patient.");
        closeDialog();
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        uhid: form.uhid.trim(),
        patient_id: form.patient_id.trim(),
        patient_name: form.patient_name.trim(),
        contact: form.contact.trim(),
        ward: form.ward,
        room_type: form.room_type,
        bed_number: form.bed_number.trim(),
        diagnosis: form.diagnosis.trim(),
        treating_doctor: form.treating_doctor.trim(),
        location: form.location,
        admission_date: toBackendDateTime(admissionDateValue),
        expected_discharge: expectedDischargeValue ? toBackendDateTime(expectedDischargeValue) : null,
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

  const handleNotesEnterSubmit = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (editingId) return;
    if (event.key !== "Enter" || event.shiftKey || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    void handleSubmit();
  };

  const openEdit = (a: IPDAdmission) => {
    setPrefilledPatientLocked(false);
    setEditingId(a.id);
    const matchedPatient = patientOptions.find((p) => p.patientId === a.patient_id);
    setPatientLookup(matchedPatient ? getPatientOptionLabel(matchedPatient) : `${a.patient_name} - ${a.patient_id}`);
    setForm({
      uhid: a.uhid || matchedPatient?.patientCode || "",
      patient_id: a.patient_id,
      patient_name: a.patient_name,
      contact: a.contact,
      ward: a.ward,
      room_type: (a as any).room_type || "General",
      bed_number: a.bed_number,
      diagnosis: a.diagnosis,
      treating_doctor: a.treating_doctor,
      location: a.location,
      expected_discharge: normalizeDateTimeInput(a.expected_discharge),
      admission_date: normalizeDateTimeInput(a.admission_date),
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
        uhid: admission.uhid || "",
        patient_id: admission.patient_id,
        patient_name: admission.patient_name,
        age: admission.age,
        gender: admission.gender,
        contact: admission.contact,
        ward: admission.ward,
        room_type: (admission as any).room_type || "General",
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

  const handlePrintAdmission = (admission: IPDAdmission) => {
    const logoSrc = `${window.location.origin}${import.meta.env.BASE_URL}bill.jpeg`;
    const printHtml = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>IPD Admission Print - ${escapeHtml(admission.id)}</title>
    <style>
      @page { size: A4 landscape; margin: 12mm; }
      body { font-family: "Courier New", Courier, monospace; color: #111827; margin: 0; }
      .sheet { max-width: 800px; margin: 0 auto; }
      .bill-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
      .header-image-wrap { width: 50%; min-width: 50%; text-align: left; }
      .header-image { display: block; width: 100%; height: auto; object-fit: contain; }
      .hospital-address { margin: 0; font-size: 13px; line-height: 1.4; text-align: right; color: #6b7280; white-space: pre-line; }
      .hospital-address strong { font-weight: 700; }
      .bill-title { margin: 2px 0 6px; text-align: center; font-size: 22px; font-weight: 700; }
      .header-line { border: 0; border-top: 1px solid #9ca3af; margin: 0 0 12px; }
      table { width: 100%; border-collapse: collapse; font-size: 14px; }
      td { border: 1px solid #d1d5db; padding: 8px 10px; vertical-align: top; }
      .kv-table { table-layout: fixed; }
      .kv-table td.label { width: 24%; background: #f0fdf4; font-weight: 700; white-space: nowrap; }
      .kv-table td.colon { width: 3%; text-align: center; font-weight: 700; background: #f0fdf4; }
      .kv-table td.value { width: 73%; word-break: break-word; }
      .wellwish { margin-top: 22px; text-align: center; font-size: 22px; font-weight: 700; color: #111827; letter-spacing: 0.2px; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="bill-header">
        <div class="header-image-wrap">
          <img class="header-image" src="${logoSrc}" alt="PKD Nursing Home Header" />
        </div>
        <div class="hospital-address">77, Mahatma Gandhi Mandapam Street
Pollachi-642001.

<strong>Phone:</strong> 04259-226848
<strong>Mobile:</strong> 72005-16848</div>
      </div>
      <div class="bill-title">Admission form</div>
      <hr class="header-line" />
      <table class="kv-table">
        <tbody>
          <tr><td class="label">IPD ID</td><td class="colon">:</td><td class="value">${escapeHtml(admission.id)}</td></tr>
          <tr><td class="label">UHID</td><td class="colon">:</td><td class="value">${escapeHtml(admission.uhid || admission.patient_id)}</td></tr>
          <tr><td class="label">Patient Name</td><td class="colon">:</td><td class="value">${escapeHtml(admission.patient_name)}</td></tr>
          <tr><td class="label">Age/Gender</td><td class="colon">:</td><td class="value">${escapeHtml(`${admission.age || "-"} / ${admission.gender || "-"}`)}</td></tr>
          <tr><td class="label">Contact</td><td class="colon">:</td><td class="value">${escapeHtml(admission.contact || "-")}</td></tr>
          <tr><td class="label">Address</td><td class="colon">:</td><td class="value">${escapeHtml(admission.address || admission.location || "-")}</td></tr>
          <tr><td class="label">Treating Doctor</td><td class="colon">:</td><td class="value">${escapeHtml(admission.treating_doctor)}</td></tr>
          <tr><td class="label">Ward</td><td class="colon">:</td><td class="value">${escapeHtml(admission.ward)}</td></tr>
          <tr><td class="label">Room Type</td><td class="colon">:</td><td class="value">${escapeHtml(admission.room_type || "-")}</td></tr>
          <tr><td class="label">Bed Number</td><td class="colon">:</td><td class="value">${escapeHtml(admission.bed_number || "-")}</td></tr>
          <tr><td class="label">Admission Date</td><td class="colon">:</td><td class="value">${escapeHtml(admission.admission_date || "-")}</td></tr>
          <tr><td class="label">Discharge Date</td><td class="colon">:</td><td class="value">${escapeHtml(admission.expected_discharge || "-")}</td></tr>
          <tr><td class="label">Status</td><td class="colon">:</td><td class="value">${escapeHtml(admission.status)}</td></tr>
        </tbody>
      </table>
      <div class="wellwish">Get well soon</div>
    </div>
    <script>
      window.addEventListener("load", function () {
        window.focus();
        window.print();
      });
    </script>
  </body>
</html>`;
    // Print through a hidden iframe to avoid blank popup windows.
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1200);
    };

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      cleanup();
      toast({ title: "Print failed", description: "Unable to open print preview.", variant: "destructive" });
      return;
    }

    doc.open();
    doc.write(printHtml);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        toast({ title: "Print failed", description: "Unable to print IPD admission details.", variant: "destructive" });
      } finally {
        cleanup();
      }
    }, 100);
  };

  const filtered = admissions.filter((a) => {
    const q = search.toLowerCase();
    return (
      (a.uhid || "").toLowerCase().includes(q) ||
      a.patient_id.toLowerCase().includes(q) ||
      a.patient_name.toLowerCase().includes(q) ||
      a.treating_doctor.toLowerCase().includes(q) ||
      a.ward.toLowerCase().includes(q) ||
      (a.address || "").toLowerCase().includes(q) ||
      a.location.toLowerCase().includes(q) ||
      a.status.toLowerCase().includes(q)
    );
  });

  const ipdDoctorSummary = useMemo(() => {
    const today = todayISOInIST();
    const todayDate = new Date(`${today}T00:00:00`);
    const thirtyDaysAgo = new Date(todayDate);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
    const isWithinLast30Days = (value?: string) => {
      const d = dateOnly(value);
      if (!d) return false;
      const dt = new Date(`${d}T00:00:00`);
      return dt >= thirtyDaysAgo && dt <= todayDate;
    };
    const sourceDoctors = doctors.length ? doctors : doctorOptions.map((name) => ({ id: name, name }));
    return sourceDoctors.map((doc) => {
      const docName = String(doc.name || "").trim().toLowerCase();
      const doctorAdmissions = admissions.filter(
        (a) => String(a.treating_doctor || "").trim().toLowerCase() === docName
      );
      const totalAdmissionsLast30Days = doctorAdmissions.filter((a) => isWithinLast30Days(a.admission_date)).length;
      const admittedToday = doctorAdmissions.filter((a) => dateOnly(a.admission_date) === today).length;
      const dischargedToday = doctorAdmissions.filter((a) => {
        const status = String(a.status || "").trim().toLowerCase();
        const dischargeDate = dateOnly(a.expected_discharge);
        return status === "discharged" && dischargeDate === today;
      }).length;

      return {
        id: doc.id || doc.name,
        name: doc.name,
        total: totalAdmissionsLast30Days + dischargedToday,
        totalAdmissionsLast30Days,
        admittedToday,
        dischargedToday,
      };
    });
  }, [admissions, doctors, doctorOptions]);

  return (
    <DashboardLayout title="IPD" subtitle="Inpatient Department">
      <div className="mb-6">
        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}
        >
          {ipdDoctorSummary.map((doctor) => (
            <Card key={doctor.id}>
              <CardContent className="p-4 space-y-2">
                <div className="font-semibold text-base">{doctor.name}</div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>Total</span><span className="font-medium">{doctor.total}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>Total Admissions</span><span className="font-medium">{doctor.totalAdmissionsLast30Days}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>Admitted Today</span><span className="font-medium">{doctor.admittedToday}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>Discharged Today</span><span className="font-medium">{doctor.dischargedToday}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4 items-start sm:items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search UHID, patient, ward..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : closeDialog())}>
          <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> Admit Patient</Button></DialogTrigger>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editingId ? "Edit IPD Patient" : "New IPD Admission"}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Label>Patient (UHID) *</Label>
                <Input
                  ref={patientLookupInputRef}
                  list="ipd-patient-options"
                  disabled={prefilledPatientLocked || !!editingId}
                  value={patientLookup}
                  onChange={(e) => {
                    const typed = e.target.value;
                    setPatientLookup(typed);
                    const selected = findPatientFromLookup(typed);
                    if (!selected) {
                      setForm((f) => ({ ...f, uhid: "", patient_id: "", patient_name: typed }));
                      return;
                    }
                    setForm((f) => ({
                      ...f,
                      uhid: selected.patientCode || selected.patientId,
                      patient_id: selected.patientId,
                      patient_name: selected.name,
                      contact: toTenDigitPhone(selected.mobile || ""),
                      location: selected.location || f.location,
                    }));
                  }}
                  placeholder="Type patient name or UHID"
                />
                <datalist id="ipd-patient-options">
                  {patientOptions.map((p) => (
                    <option key={p.patientId} value={getPatientOptionLabel(p)} />
                  ))}
                </datalist>
              </div>
              <div><Label>Ward</Label><Select value={form.ward} onValueChange={(v) => setForm({ ...form, ward: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="General">General</SelectItem><SelectItem value="ICU">ICU</SelectItem><SelectItem value="Private">Private</SelectItem><SelectItem value="Maternity">Maternity</SelectItem></SelectContent></Select></div>
              <div>
                <Label>Room Type</Label>
                <Select value={form.room_type} onValueChange={(v) => setForm({ ...form, room_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {roomTypeOptions.map((name) => (
                      <SelectItem key={name} value={name}>{name}</SelectItem>
                    ))}
                    {!roomTypeOptions.some((x) => x === form.room_type) && (
                      <SelectItem value={form.room_type || "General"}>{form.room_type || "General"}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div><Label>Bed Number</Label><Input value={form.bed_number} onChange={(e) => setForm({ ...form, bed_number: e.target.value })} /></div>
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
                  <TableHead>UHID</TableHead>
                  <TableHead>IPD ID</TableHead>
                  <TableHead>Patient Name</TableHead>
                  <TableHead>Age/Gender</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead>Ward / Bed</TableHead>
                  <TableHead>Diagnosis</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Admitted</TableHead>
                  <TableHead>Discharged</TableHead>
                  <TableHead>IPD Status</TableHead>
                  <TableHead>Payment Status</TableHead>
                  <TableHead className="w-28">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{a.uhid || "—"}</TableCell>
                    <TableCell>{a.id || "—"}</TableCell>
                    <TableCell className="font-medium">{a.patient_name}</TableCell>
                    <TableCell>{formatAgeGender(a.age, a.gender)}</TableCell>
                    <TableCell>{getAdmissionMobile(a, patients)}</TableCell>
                    <TableCell><Badge variant="secondary" className={wardColor(a.ward)}>{a.ward}</Badge>{a.bed_number && <span className="ml-1 text-xs text-muted-foreground">{a.bed_number}</span>}</TableCell>
                    <TableCell className="max-w-[180px] truncate">{a.diagnosis || "—"}</TableCell>
                    <TableCell>{a.treating_doctor}</TableCell>
                    <TableCell>{formatDateTimeForTable(a.admission_date)}</TableCell>
                    <TableCell>{formatDateTimeForTable(a.expected_discharge)}</TableCell>
                    <TableCell>
                      <Badge className={statusColor(a.status)}>{a.status}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={paymentStatusColor(a.payment_status)}>{a.payment_status || "Unpaid"}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            if (!a.uhid) {
                              toast({
                                title: "Billing unavailable",
                                description: "UHID is missing for this IPD record.",
                                variant: "destructive",
                              });
                              return;
                            }
                            navigate(`/billing?uhid=${encodeURIComponent(a.uhid)}`);
                          }}
                          disabled={submitting}
                          title="Billing"
                        >
                          <IndianRupee className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handlePrintAdmission(a)}
                          disabled={submitting}
                          title="Print Admission"
                        >
                          <Printer className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => void handleDischarge(a)}
                          disabled={submitting || a.status === "Discharged"}
                          title="Discharge"
                        >
                          <Home className="h-4 w-4" />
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
