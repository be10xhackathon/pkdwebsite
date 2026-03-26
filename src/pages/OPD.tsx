import { useEffect, useMemo, useRef, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Plus, Stethoscope, Clock3, UserRound, Pencil, IndianRupee, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { useLocation, useNavigate } from "react-router-dom";
import { nowInIST, todayISOInIST } from "@/lib/datetime";

interface PatientLite {
  patientId: string;
  patientCode: string;
  name: string;
  age: number;
  gender: string;
  mobile: string;
  location: string;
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
interface DoctorApiRow {
  id?: string | number;
  name: string;
}
interface DoctorLite {
  id: string;
  name: string;
}

interface OPDVisit {
  id: string;
  uhid: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  doctor_name: string;
  location: string;
  visit_date: string;
  visit_time: string;
  token_no: string;
  status: "Waiting" | "In Consultation" | "Completed";
  payment_status?: string;
}

const todayIso = () => todayISOInIST();

const emptyForm = {
  uhid: "",
  patient_id: "",
  patient_name: "",
  age: "",
  gender: "Male",
  doctor_name: "",
  location: "General Medicine",
  visit_date: todayIso(),
  visit_time: "",
  token_no: "",
  status: "Waiting" as OPDVisit["status"],
};

const normalizeDate = (value?: string) => {
  if (!value) return todayIso();
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : todayIso();
};

const currentTimeInput = () => {
  const now = nowInIST();
  const hours24 = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${hours24}:${minutes}`;
};

const normalizeTimeInput = (value?: string) => {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const hhmm = raw.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (hhmm) return `${hhmm[1]}:${hhmm[2]}`;
  const compact12 = raw.match(/^(\d{1,2}):([0-5]\d)\s*([AP]M)$/i);
  if (compact12) {
    let hour = Number(compact12[1]);
    const minute = compact12[2];
    const suffix = compact12[3].toUpperCase();
    if (hour < 1 || hour > 12) return "";
    if (suffix === "AM" && hour === 12) hour = 0;
    if (suffix === "PM" && hour !== 12) hour += 12;
    return `${String(hour).padStart(2, "0")}:${minute}`;
  }
  return "";
};

const nextTokenFromVisits = (visits: OPDVisit[], visitDate: string) => {
  const numericTokens = visits
    .filter((v) => normalizeDate(v.visit_date) === visitDate)
    .map((v) => Number.parseInt(String(v.token_no || "").trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  const maxNo = numericTokens.length > 0 ? Math.max(...numericTokens) : 0;
  const next = maxNo > 0 ? (maxNo + 1) : 1;
  return String(next).padStart(3, "0");
};

const statusColor = (status: OPDVisit["status"]) => {
  switch (status) {
    case "Waiting":
      return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300";
    case "In Consultation":
      return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300";
    case "Completed":
      return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
    default:
      return "bg-muted text-muted-foreground";
  }
};

const paymentStatusColor = (status?: string) => {
  const s = String(status || "").trim().toLowerCase();
  if (s === "paid") return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
  if (s === "partially paid" || s === "partial") return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300";
  return "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300";
};

const OPD = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [doctors, setDoctors] = useState<DoctorLite[]>([]);
  const [doctorOptions, setDoctorOptions] = useState<string[]>([]);
  const [visits, setVisits] = useState<OPDVisit[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [prefilledPatientLocked, setPrefilledPatientLocked] = useState(false);
  const [patientLookup, setPatientLookup] = useState("");
  const [form, setForm] = useState(emptyForm);
  const submitButtonRef = useRef<HTMLButtonElement | null>(null);
  const launchPrefillHandledRef = useRef(false);

  const patientOptions = useMemo(
    () => patients.filter((p) => p.patientCode && p.name).sort((a, b) => a.name.localeCompare(b.name)),
    [patients]
  );

  const filtered = visits.filter((v) => {
    const q = search.toLowerCase();
    return (
      v.uhid.toLowerCase().includes(q) ||
      v.patient_name.toLowerCase().includes(q) ||
      v.doctor_name.toLowerCase().includes(q) ||
      v.location.toLowerCase().includes(q) ||
      v.token_no.toLowerCase().includes(q) ||
      v.status.toLowerCase().includes(q)
    );
  });

  const loadPatients = async () => {
    const rows = await apiGet<PatientApiRow[]>("/patients");
    setPatients(
      (rows || []).map((p) => ({
        patientId: p.id,
        patientCode: p.uhid || "",
        name: p.name || "",
        age: Number(p.age || 0),
        gender: p.gender || "Male",
        mobile: p.mobile || "",
        location: p.location || "",
      }))
    );
  };

  const loadVisits = async () => {
    setLoadingVisits(true);
    try {
      const rows = await apiGet<OPDVisit[]>("/opd-visits");
      setVisits(
        (rows || []).map((v) => ({
          ...v,
          visit_date: normalizeDate(v.visit_date),
          uhid: v.uhid || "",
          patient_id: v.patient_id || "",
          token_no: v.token_no || "",
          payment_status: (v as any).payment_status || "Unpaid",
        }))
      );
    } catch (error: any) {
      toast({ title: "Failed to load OPD visits", description: error?.message || "Unable to load opd_visits table.", variant: "destructive" });
    } finally {
      setLoadingVisits(false);
    }
  };

  const loadDoctors = async () => {
    const rows = await apiGet<DoctorApiRow[]>("/doctors");
    const sortedById = [...(rows || [])].sort((a, b) =>
      String(a?.id ?? "").localeCompare(String(b?.id ?? ""), undefined, { numeric: true, sensitivity: "base" })
    );
    const doctorList: DoctorLite[] = [];
    const seenDoctorId = new Set<string>();
    const seen = new Set<string>();
    const names: string[] = [];
    for (const row of sortedById) {
      const id = String(row?.id ?? "").trim();
      const name = (row?.name || "").trim();
      if (!name) continue;
      if (id && !seenDoctorId.has(id)) {
        doctorList.push({ id, name });
        seenDoctorId.add(id);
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
  };

  useEffect(() => {
    const init = async () => {
      try {
        await loadPatients();
        await loadDoctors();
        await loadVisits();
      } catch (error: any) {
        toast({ title: "Failed to load OPD data", description: error?.message || "Unable to load OPD module.", variant: "destructive" });
      }
    };
    void init();
  }, []);

  const closeDialog = () => {
    setOpen(false);
    setEditingId(null);
    setPrefilledPatientLocked(false);
    setPatientLookup("");
    setForm(emptyForm);
  };

  const fetchNextToken = async (visitDate: string) => {
    try {
      const res = await apiGet<{ token_no?: string }>(`/opd-visits?action=next_token&visit_date=${encodeURIComponent(visitDate)}`);
      const token = String(res?.token_no || "").trim();
      if (token) return token;
    } catch {
      // Fall back to client-side calculation from loaded visits.
    }
    return nextTokenFromVisits(visits, visitDate);
  };

  const openNewDialog = async () => {
    const visitDate = todayIso();
    const token = await fetchNextToken(visitDate);
    setEditingId(null);
    setPrefilledPatientLocked(false);
    setPatientLookup("");
    setForm({ ...emptyForm, visit_date: visitDate, token_no: token });
    setOpen(true);
  };

  const openNewDialogForPatient = async (patient: PatientLite, doctorName?: string) => {
    const visitDate = todayIso();
    const token = await fetchNextToken(visitDate);
    setEditingId(null);
    setPrefilledPatientLocked(true);
    setPatientLookup(getPatientOptionLabel(patient));
    setForm({
      ...emptyForm,
      uhid: patient.patientCode,
      patient_id: patient.patientId,
      patient_name: patient.name,
      age: String(patient.age || ""),
      gender: patient.gender || "Male",
      doctor_name: (doctorName || "").trim(),
      location: patient.location || "General Medicine",
      visit_date: visitDate,
      token_no: token,
    });
    setOpen(true);
  };

  const getPatientOptionLabel = (p: PatientLite) => `${p.name} - ${p.patientCode}`;

  const findPatientFromLookup = (value: string) => {
    const key = value.trim().toLowerCase();
    if (!key) return undefined;
    return patientOptions.find((p) => {
      return (
        getPatientOptionLabel(p).toLowerCase() === key ||
        p.name.trim().toLowerCase() === key ||
        p.patientCode.trim().toLowerCase() === key
      );
    });
  };

  const onPatientLookupChange = (value: string) => {
    setPatientLookup(value);
    const p = findPatientFromLookup(value);
    if (!p) return;
    setForm((f) => ({
      ...f,
      uhid: p.patientCode,
      patient_id: p.patientId,
      patient_name: p.name,
      age: String(p.age),
      gender: p.gender || "Male",
      location: p.location || f.location,
    }));
  };

  const handleSubmit = async () => {
    if (!form.uhid || !form.patient_name || !form.doctor_name || !form.visit_time) {
      toast({ title: "Missing fields", description: "UHID, patient name, doctor and time are required.", variant: "destructive" });
      return;
    }
    if (!patientOptions.some((p) => p.patientCode === form.uhid)) {
      toast({ title: "Invalid UHID", description: "UHID not found in Patients table.", variant: "destructive" });
      return;
    }
    if (!editingId) {
      const hasTodayDuplicate = visits.some((v) => {
        const existingUhid = String(v.uhid || "").trim();
        return existingUhid === form.uhid.trim() && normalizeDate(v.visit_date) === todayIso();
      });
      if (hasTodayDuplicate) {
        window.alert("Duplicate OPD visit for this patient.");
        closeDialog();
        return;
      }
    }

    const effectiveToken = form.token_no.trim() || (await fetchNextToken(form.visit_date || todayIso()));

    const payload = {
      uhid: form.uhid,
      patient_id: form.patient_id,
      patient_name: form.patient_name.trim(),
      age: Number.parseInt(form.age, 10),
      gender: form.gender,
      doctor_name: form.doctor_name.trim(),
      location: form.location,
      visit_date: form.visit_date,
      visit_time: normalizeTimeInput(form.visit_time) || form.visit_time.trim(),
      token_no: effectiveToken,
      status: form.status,
    };

    setSubmitting(true);
    try {
      if (editingId) {
        await apiPut(`/opd-visits/${editingId}`, payload);
      } else {
        await apiPost("/opd-visits", payload);
      }
      await loadVisits();
      toast({ title: editingId ? "Visit updated" : "Visit added", description: editingId ? "OPD record updated." : "New OPD visit recorded." });
      closeDialog();
    } catch (error: any) {
      toast({ title: "Save failed", description: error?.message || "Unable to save OPD visit.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (v: OPDVisit) => {
    setEditingId(v.id);
    setPrefilledPatientLocked(false);
    const matched = patients.find((p) => {
      const code = (p.patientCode || "").trim().toLowerCase();
      const pid = (p.patientId || "").trim().toLowerCase();
      const name = (p.name || "").trim().toLowerCase();
      const visitCode = (v.uhid || "").trim().toLowerCase();
      const visitId = (v.patient_id || "").trim().toLowerCase();
      const visitName = (v.patient_name || "").trim().toLowerCase();
      return (code && code === visitCode) || (pid && pid === visitId) || (name && name === visitName);
    });
    const safeGender = matched?.gender || v.gender || "Male";
    const safeAge = matched ? String(matched.age || "") : (Number.isFinite(v.age) && v.age > 0 ? String(v.age) : "");
    setPatientLookup(matched ? getPatientOptionLabel(matched) : `${v.patient_name} - ${v.uhid}`);
    setForm({
      uhid: v.uhid,
      patient_id: v.patient_id,
      patient_name: v.patient_name,
      age: safeAge,
      gender: safeGender,
      doctor_name: v.doctor_name,
      location: v.location,
      visit_date: normalizeDate(v.visit_date),
      visit_time: normalizeTimeInput(v.visit_time),
      token_no: v.token_no,
      status: v.status,
    });
    setOpen(true);
  };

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
    void openNewDialogForPatient(patient, doctorName);
  }, [location.search, patientOptions]);

  const handleDelete = async (visit: OPDVisit) => {
    const ok = window.confirm(`Delete OPD visit for ${visit.patient_name} (${visit.uhid})?`);
    if (!ok) return;
    try {
      await apiDelete(`/opd-visits/${visit.id}`);
      await loadVisits();
      toast({ title: "Visit deleted", description: "OPD visit removed successfully." });
    } catch (error: any) {
      toast({ title: "Delete failed", description: error?.message || "Unable to delete OPD visit.", variant: "destructive" });
    }
  };

  const doctorWiseStats = useMemo(() => {
    const sourceDoctors = doctors.length
      ? doctors
      : doctorOptions.map((name) => ({ id: name, name }));
    return sourceDoctors.map((doc) => {
      const doctorVisits = visits.filter(
        (v) => (v.doctor_name || "").trim().toLowerCase() === (doc.name || "").trim().toLowerCase()
      );
      return {
        id: doc.id || doc.name,
        name: doc.name,
        waiting: doctorVisits.filter((v) => v.status === "Waiting").length,
        inConsultation: doctorVisits.filter((v) => v.status === "In Consultation").length,
        completed: doctorVisits.filter((v) => v.status === "Completed").length,
      };
    });
  }, [doctors, doctorOptions, visits]);

  return (
    <DashboardLayout title="OPD" subtitle="Outpatient Department">
      <div className="mb-6">
        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}
        >
          {doctorWiseStats.map((doctor) => (
            <Card key={doctor.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-base">{doctor.name}</div>
                  <div className="text-sm text-muted-foreground">
                    Total - {doctor.waiting + doctor.inConsultation + doctor.completed}
                  </div>
                </div>
                <div className="space-y-1 text-sm">
                  <div className="flex items-center justify-between gap-3"><span>Waiting</span><span className="font-medium">{doctor.waiting}</span></div>
                  <div className="flex items-center justify-between gap-3"><span>In Consultation</span><span className="font-medium">{doctor.inConsultation}</span></div>
                  <div className="flex items-center justify-between gap-3"><span>Completed</span><span className="font-medium">{doctor.completed}</span></div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4 items-start sm:items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search UHID, token, doctor..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : closeDialog())}>
          <DialogTrigger asChild>
            <Button onClick={() => void openNewDialog()}><Plus className="h-4 w-4 mr-1" /> Add OPD Visit</Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editingId ? "Edit OPD Visit" : "New OPD Visit"}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Label>Patient (UHID) *</Label>
                <Input
                  list="opd-patient-options"
                  disabled={Boolean(editingId) || prefilledPatientLocked}
                  value={patientLookup}
                  onChange={(e) => onPatientLookupChange(e.target.value)}
                  placeholder="Type patient name or UHID"
                />
                <datalist id="opd-patient-options">
                  {patientOptions.map((p) => (
                    <option key={p.patientId} value={getPatientOptionLabel(p)} />
                  ))}
                </datalist>
              </div>
              <div><Label>Token No</Label><Input value={form.token_no} onChange={(e) => setForm({ ...form, token_no: e.target.value })} placeholder="Auto if empty" /></div>
              <div className="col-span-2">
                <Label>Doctor Name *</Label>
                <Input
                  list="opd-doctor-options"
                  value={form.doctor_name}
                  onChange={(e) => setForm({ ...form, doctor_name: e.target.value })}
                  placeholder="Type doctor name"
                />
                <datalist id="opd-doctor-options">
                  {doctorOptions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <div><Label>Visit Date</Label><Input type="date" value={form.visit_date} onChange={(e) => setForm({ ...form, visit_date: e.target.value })} /></div>
              <div>
                <Label>Visit Time *</Label>
                <Input
                  type="time"
                  value={form.visit_time}
                  onFocus={() => {
                    if (!normalizeTimeInput(form.visit_time)) {
                      setForm((f) => ({ ...f, visit_time: currentTimeInput() }));
                    }
                  }}
                  onChange={(e) => setForm({ ...form, visit_time: e.target.value })}
                />
              </div>
              <div>
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(v: OPDVisit["status"]) => setForm({ ...form, status: v })}>
                  <SelectTrigger
                    onKeyDown={(e) => {
                      if (e.key === "Tab" && !e.shiftKey) {
                        e.preventDefault();
                        submitButtonRef.current?.focus();
                      }
                    }}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Waiting">Waiting</SelectItem>
                    <SelectItem value="In Consultation">In Consultation</SelectItem>
                    <SelectItem value="Completed">Completed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button ref={submitButtonRef} onClick={() => void handleSubmit()} disabled={submitting}>{submitting ? "Saving..." : editingId ? "Update Visit" : "Add Visit"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardContent className="p-0">
          {loadingVisits ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">Loading OPD visits...</div>
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">No OPD visits found</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>OPD ID</TableHead>
                  <TableHead>UHID</TableHead>
                  <TableHead>Token</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Date/Time</TableHead>
                  <TableHead>OPD Status</TableHead>
                  <TableHead>Payment Status</TableHead>
                  <TableHead className="w-28">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>{v.id}</TableCell>
                    <TableCell>{v.uhid}</TableCell>
                    <TableCell>{v.token_no}</TableCell>
                    <TableCell>{v.patient_name}</TableCell>
                    <TableCell>{v.doctor_name}</TableCell>
                    <TableCell>{v.location}</TableCell>
                    <TableCell>{v.visit_date} · {v.visit_time}</TableCell>
                    <TableCell><Badge className={statusColor(v.status)}>{v.status}</Badge></TableCell>
                    <TableCell><Badge className={paymentStatusColor(v.payment_status)}>{v.payment_status || "Unpaid"}</Badge></TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Billing"
                          onClick={() => navigate(`/billing?uhid=${encodeURIComponent(v.uhid)}`)}
                        >
                          <IndianRupee className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(v)} title="Edit">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => void handleDelete(v)} title="Delete">
                          <Trash2 className="h-4 w-4 text-destructive" />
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

export default OPD;
