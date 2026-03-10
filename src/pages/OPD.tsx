import { useMemo, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Plus, Stethoscope, Clock3, UserRound, Pencil } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { OPD_STORAGE_KEY, PATIENTS_STORAGE_KEY, syncIpdOpdWithPatients } from "@/lib/recordSync";

interface PatientLite {
  patientId: string;
  patientCode?: string;
  name: string;
  age: number;
  gender: string;
  phone: string;
  department: string;
}

interface OPDVisit {
  id: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  doctor_name: string;
  department: string;
  visit_date: string;
  visit_time: string;
  token_no: string;
  status: "Waiting" | "In Consultation" | "Completed";
}

const emptyForm = {
  patient_id: "",
  patient_name: "",
  age: "",
  gender: "Male",
  doctor_name: "",
  department: "General Medicine",
  visit_date: new Date().toISOString().split("T")[0],
  visit_time: "",
  token_no: "",
  status: "Waiting" as OPDVisit["status"],
};

const loadPatients = (): PatientLite[] => {
  try {
    const raw = localStorage.getItem(PATIENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<PatientLite>>;
    return Array.isArray(parsed)
      ? parsed.map((p) => ({
          patientId: p.patientId || (p.patientCode ? p.patientCode.replace(/^PT-/, "PID-") : ""),
          patientCode: p.patientCode,
          name: p.name || "",
          age: Number(p.age || 0),
          gender: p.gender || "Male",
          phone: p.phone || "",
          department: p.department || "",
        }))
      : [];
  } catch {
    return [];
  }
};

const loadOpd = (patients: PatientLite[]): OPDVisit[] => {
  try {
    const sync = syncIpdOpdWithPatients(patients);
    const raw = localStorage.getItem(OPD_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as OPDVisit[]) : [];
    if (sync.opdRemoved > 0) {
      toast({ title: "OPD sync", description: `${sync.opdRemoved} OPD record(s) removed due to missing PatientID.` });
    }
    return Array.isArray(parsed)
      ? parsed.filter((r) => sync.patients.some((p) => p.patientId === r.patient_id))
      : [];
  } catch {
    return [];
  }
};

const saveOpd = (records: OPDVisit[]) => {
  localStorage.setItem(OPD_STORAGE_KEY, JSON.stringify(records));
};

const statusColor = (status: OPDVisit["status"]) => {
  switch (status) {
    case "Waiting": return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300";
    case "In Consultation": return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300";
    case "Completed": return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
    default: return "bg-muted text-muted-foreground";
  }
};

const OPD = () => {
  const [patients] = useState<PatientLite[]>(loadPatients);
  const [visits, setVisits] = useState<OPDVisit[]>(() => loadOpd(patients));
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  const patientOptions = useMemo(
    () => patients.filter((p) => p.patientId && p.name).sort((a, b) => a.name.localeCompare(b.name)),
    [patients]
  );

  const filtered = visits.filter((v) => {
    const q = search.toLowerCase();
    return (
      v.patient_id.toLowerCase().includes(q) ||
      v.patient_name.toLowerCase().includes(q) ||
      v.doctor_name.toLowerCase().includes(q) ||
      v.department.toLowerCase().includes(q) ||
      v.token_no.toLowerCase().includes(q) ||
      v.status.toLowerCase().includes(q)
    );
  });

  const closeDialog = () => {
    setOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const onPatientIdSelect = (pid: string) => {
    const p = patientOptions.find((x) => x.patientId === pid);
    if (!p) return;
    setForm((f) => ({
      ...f,
      patient_id: p.patientId,
      patient_name: p.name,
      age: String(p.age),
      gender: p.gender || "Male",
      department: p.department || f.department,
    }));
  };

  const handleSubmit = () => {
    if (!form.patient_id || !form.patient_name || !form.doctor_name || !form.visit_time) {
      toast({ title: "Missing fields", description: "PatientID, patient name, doctor and time are required.", variant: "destructive" });
      return;
    }
    if (!patients.some((p) => p.patientId === form.patient_id)) {
      toast({ title: "Invalid PatientID", description: "PatientID not found in Patients table.", variant: "destructive" });
      return;
    }
    const payload: OPDVisit = {
      id: editingId || crypto.randomUUID(),
      patient_id: form.patient_id,
      patient_name: form.patient_name.trim(),
      age: Number.parseInt(form.age, 10),
      gender: form.gender,
      doctor_name: form.doctor_name.trim(),
      department: form.department,
      visit_date: form.visit_date,
      visit_time: form.visit_time.trim().toUpperCase(),
      token_no: form.token_no.trim() || `TK-${Date.now().toString().slice(-4)}`,
      status: form.status,
    };
    const next = editingId ? visits.map((v) => (v.id === editingId ? payload : v)) : [payload, ...visits];
    setVisits(next);
    saveOpd(next);
    toast({ title: editingId ? "Visit updated" : "Visit added", description: editingId ? "OPD record updated." : "New OPD visit recorded." });
    closeDialog();
  };

  const openEdit = (v: OPDVisit) => {
    setEditingId(v.id);
    setForm({
      patient_id: v.patient_id,
      patient_name: v.patient_name,
      age: String(v.age),
      gender: v.gender,
      doctor_name: v.doctor_name,
      department: v.department,
      visit_date: v.visit_date,
      visit_time: v.visit_time,
      token_no: v.token_no,
      status: v.status,
    });
    setOpen(true);
  };

  const waitingCount = visits.filter((v) => v.status === "Waiting").length;
  const inConsultationCount = visits.filter((v) => v.status === "In Consultation").length;
  const completedCount = visits.filter((v) => v.status === "Completed").length;

  return (
    <DashboardLayout title="OPD" subtitle="Outpatient Department">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <Card><CardContent className="flex items-center gap-3 p-4"><Clock3 className="h-5 w-5 text-yellow-600" /><div><p className="text-sm text-muted-foreground">Waiting</p><p className="text-2xl font-bold">{waitingCount}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><Stethoscope className="h-5 w-5 text-blue-600" /><div><p className="text-sm text-muted-foreground">In Consultation</p><p className="text-2xl font-bold">{inConsultationCount}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><UserRound className="h-5 w-5 text-green-600" /><div><p className="text-sm text-muted-foreground">Completed</p><p className="text-2xl font-bold">{completedCount}</p></div></CardContent></Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4 items-start sm:items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search PatientID, token, doctor..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : closeDialog())}>
          <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-1" /> Add OPD Visit</Button></DialogTrigger>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editingId ? "Edit OPD Visit" : "New OPD Visit"}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>PatientID *</Label>
                <Select value={form.patient_id} onValueChange={onPatientIdSelect}>
                  <SelectTrigger><SelectValue placeholder="Select PatientID" /></SelectTrigger>
                  <SelectContent>{patientOptions.map((p) => <SelectItem key={p.patientId} value={p.patientId}>{p.patientId} - {p.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Token No</Label><Input value={form.token_no} onChange={(e) => setForm({ ...form, token_no: e.target.value })} placeholder="Auto if empty" /></div>
              <div className="col-span-2"><Label>Patient Name *</Label><Input value={form.patient_name} onChange={(e) => setForm({ ...form, patient_name: e.target.value })} /></div>
              <div><Label>Age</Label><Input type="number" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} /></div>
              <div><Label>Gender</Label><Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Male">Male</SelectItem><SelectItem value="Female">Female</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent></Select></div>
              <div className="col-span-2"><Label>Doctor Name *</Label><Input value={form.doctor_name} onChange={(e) => setForm({ ...form, doctor_name: e.target.value })} /></div>
              <div><Label>Department</Label><Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} /></div>
              <div><Label>Visit Date</Label><Input type="date" value={form.visit_date} onChange={(e) => setForm({ ...form, visit_date: e.target.value })} /></div>
              <div><Label>Visit Time *</Label><Input value={form.visit_time} onChange={(e) => setForm({ ...form, visit_time: e.target.value })} placeholder="e.g. 10:30 AM" /></div>
              <div><Label>Status</Label><Select value={form.status} onValueChange={(v: OPDVisit["status"]) => setForm({ ...form, status: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Waiting">Waiting</SelectItem><SelectItem value="In Consultation">In Consultation</SelectItem><SelectItem value="Completed">Completed</SelectItem></SelectContent></Select></div>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={handleSubmit}>{editingId ? "Update Visit" : "Add Visit"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">No OPD visits found</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PatientID</TableHead>
                  <TableHead>Token</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Date/Time</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{v.patient_id}</TableCell>
                    <TableCell>{v.token_no}</TableCell>
                    <TableCell>{v.patient_name}</TableCell>
                    <TableCell>{v.doctor_name}</TableCell>
                    <TableCell>{v.department}</TableCell>
                    <TableCell>{v.visit_date} · {v.visit_time}</TableCell>
                    <TableCell><Badge className={statusColor(v.status)}>{v.status}</Badge></TableCell>
                    <TableCell><Button variant="ghost" size="icon" onClick={() => openEdit(v)}><Pencil className="h-4 w-4" /></Button></TableCell>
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
