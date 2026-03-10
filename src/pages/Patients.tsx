import { Dispatch, SetStateAction, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { Search, Plus, Pencil, Trash2 } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { PATIENTS_STORAGE_KEY, syncIpdOpdWithPatients } from "@/lib/recordSync";

type PatientStatus = "Admitted" | "Outpatient" | "Discharged";
type PatientGender = "Male" | "Female" | "Other";

interface Patient {
  id: string;
  patientId: string;
  patientCode: string;
  name: string;
  age: number;
  gender: PatientGender;
  phone: string;
  department: string;
  status: PatientStatus;
  registeredDate: string;
  initials: string;
}

const STORAGE_KEY = PATIENTS_STORAGE_KEY;
const departments = [
  "Cardiology",
  "Orthopedics",
  "Neurology",
  "Pediatrics",
  "Oncology",
  "Dermatology",
  "Pulmonology",
  "General Medicine",
];

const defaultPatients: Patient[] = [
  { id: "1", patientId: "PID-3001", patientCode: "PT-3001", name: "Rajesh Kumar", age: 45, gender: "Male", phone: "9876543001", department: "Cardiology", status: "Admitted", registeredDate: "2026-03-01", initials: "RK" },
  { id: "2", patientId: "PID-3002", patientCode: "PT-3002", name: "Priya Sharma", age: 32, gender: "Female", phone: "9876543002", department: "Neurology", status: "Outpatient", registeredDate: "2026-03-01", initials: "PS" },
  { id: "3", patientId: "PID-3003", patientCode: "PT-3003", name: "Arun Selvam", age: 58, gender: "Male", phone: "9876543003", department: "Orthopedics", status: "Admitted", registeredDate: "2026-03-02", initials: "AS" },
  { id: "4", patientId: "PID-3004", patientCode: "PT-3004", name: "Meena Lakshmi", age: 27, gender: "Female", phone: "9876543004", department: "Dermatology", status: "Outpatient", registeredDate: "2026-03-02", initials: "ML" },
  { id: "5", patientId: "PID-3005", patientCode: "PT-3005", name: "Karthik Rajan", age: 41, gender: "Male", phone: "9876543005", department: "Pulmonology", status: "Discharged", registeredDate: "2026-03-03", initials: "KR" },
  { id: "6", patientId: "PID-3006", patientCode: "PT-3006", name: "Divya Nair", age: 35, gender: "Female", phone: "9876543006", department: "Pediatrics", status: "Outpatient", registeredDate: "2026-03-03", initials: "DN" },
  { id: "7", patientId: "PID-3007", patientCode: "PT-3007", name: "Suresh Babu", age: 62, gender: "Male", phone: "9876543007", department: "General Medicine", status: "Admitted", registeredDate: "2026-03-04", initials: "SB" },
  { id: "8", patientId: "PID-3008", patientCode: "PT-3008", name: "Kavitha Sundaram", age: 29, gender: "Female", phone: "9876543008", department: "Oncology", status: "Outpatient", registeredDate: "2026-03-04", initials: "KS" },
  { id: "9", patientId: "PID-3009", patientCode: "PT-3009", name: "Murugan Pillai", age: 53, gender: "Male", phone: "9876543009", department: "Cardiology", status: "Discharged", registeredDate: "2026-03-05", initials: "MP" },
  { id: "10", patientId: "PID-3010", patientCode: "PT-3010", name: "Lakshmi Devi", age: 44, gender: "Female", phone: "9876543010", department: "Neurology", status: "Admitted", registeredDate: "2026-03-05", initials: "LD" },
  { id: "11", patientId: "PID-3011", patientCode: "PT-3011", name: "Vijay Anand", age: 37, gender: "Male", phone: "9876543011", department: "Orthopedics", status: "Outpatient", registeredDate: "2026-03-06", initials: "VA" },
  { id: "12", patientId: "PID-3012", patientCode: "PT-3012", name: "Sangeetha Rani", age: 31, gender: "Female", phone: "9876543012", department: "Dermatology", status: "Outpatient", registeredDate: "2026-03-06", initials: "SR" },
  { id: "13", patientId: "PID-3013", patientCode: "PT-3013", name: "Ganesh Moorthy", age: 49, gender: "Male", phone: "9876543013", department: "Pulmonology", status: "Admitted", registeredDate: "2026-03-07", initials: "GM" },
  { id: "14", patientId: "PID-3014", patientCode: "PT-3014", name: "Revathi Kumari", age: 26, gender: "Female", phone: "9876543014", department: "Pediatrics", status: "Outpatient", registeredDate: "2026-03-07", initials: "RK" },
  { id: "15", patientId: "PID-3015", patientCode: "PT-3015", name: "Balaji Venkat", age: 55, gender: "Male", phone: "9876543015", department: "General Medicine", status: "Discharged", registeredDate: "2026-03-08", initials: "BV" },
  { id: "16", patientId: "PID-3016", patientCode: "PT-3016", name: "Anitha Jayaram", age: 38, gender: "Female", phone: "9876543016", department: "Oncology", status: "Admitted", registeredDate: "2026-03-08", initials: "AJ" },
  { id: "17", patientId: "PID-3017", patientCode: "PT-3017", name: "Senthil Nathan", age: 46, gender: "Male", phone: "9876543017", department: "Cardiology", status: "Outpatient", registeredDate: "2026-03-09", initials: "SN" },
  { id: "18", patientId: "PID-3018", patientCode: "PT-3018", name: "Padma Priya", age: 33, gender: "Female", phone: "9876543018", department: "Neurology", status: "Outpatient", registeredDate: "2026-03-09", initials: "PP" },
  { id: "19", patientId: "PID-3019", patientCode: "PT-3019", name: "Hariharan Iyer", age: 60, gender: "Male", phone: "9876543019", department: "Orthopedics", status: "Admitted", registeredDate: "2026-03-10", initials: "HI" },
  { id: "20", patientId: "PID-3020", patientCode: "PT-3020", name: "Janani Krishnan", age: 24, gender: "Female", phone: "9876543020", department: "General Medicine", status: "Outpatient", registeredDate: "2026-03-10", initials: "JK" },
];

const statusColor = (status: string) => {
  switch (status) {
    case "Admitted": return "bg-info/10 text-info border-info/20";
    case "Outpatient": return "bg-success/10 text-success border-success/20";
    case "Discharged": return "bg-muted text-muted-foreground border-border";
    default: return "";
  }
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
};

const loadPatients = (): Patient[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPatients;
    const parsed = JSON.parse(raw) as Array<Partial<Patient>>;
    if (!Array.isArray(parsed)) return defaultPatients;
    return parsed.map((p) => ({
      ...p,
      id: p.id || crypto.randomUUID(),
      patientCode: p.patientCode || "PT-0000",
      patientId: p.patientId || (p.patientCode ? p.patientCode.replace(/^PT-/, "PID-") : "PID-0000"),
      name: p.name || "",
      age: Number(p.age || 0),
      gender: (p.gender as Patient["gender"]) || "Male",
      phone: p.phone || "",
      department: p.department || "",
      status: (p.status as Patient["status"]) || "Outpatient",
      registeredDate: p.registeredDate || new Date().toISOString().split("T")[0],
      initials: p.initials || getInitials(p.name || "NA"),
    }));
  } catch {
    return defaultPatients;
  }
};

const savePatients = (patients: Patient[]) => {
  const syncResult = syncIpdOpdWithPatients(patients);
  if (syncResult.ipdRemoved > 0 || syncResult.opdRemoved > 0) {
    toast({
      title: "IPD/OPD sync completed",
      description: `${syncResult.ipdRemoved} IPD and ${syncResult.opdRemoved} OPD orphan record(s) removed.`,
    });
  }
};

const normalizePhone = (phone: string) => phone.replace(/\D/g, "");

const Patients = () => {
  // Clear all patients on first load
  if (typeof window !== 'undefined') {
    localStorage.removeItem(STORAGE_KEY);
  }
  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | PatientStatus>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    age: "",
    gender: "Male" as PatientGender,
    phone: "",
    department: "",
    status: "Outpatient" as PatientStatus,
    registeredDate: new Date().toISOString().split("T")[0],
  });

  const nextPatientCode = useMemo(() => {
    const maxCode = patients.reduce((max, p) => {
      const numeric = Number.parseInt(p.patientCode.replace("PT-", ""), 10);
      return Number.isNaN(numeric) ? max : Math.max(max, numeric);
    }, 2839);
    return `PT-${maxCode + 1}`;
  }, [patients]);
  const nextPatientId = useMemo(() => nextPatientCode.replace(/^PT-/, "PID-"), [nextPatientCode]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return patients.filter((p) => {
      const matchesSearch =
        p.name.toLowerCase().includes(q) ||
        p.patientId.toLowerCase().includes(q) ||
        p.patientCode.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.status.toLowerCase().includes(q);
      const matchesStatus = statusFilter === "all" || p.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [patients, search, statusFilter]);

  const resetForm = () => {
    setForm({
      name: "",
      age: "",
      gender: "Male",
      phone: "",
      department: "",
      status: "Outpatient",
      registeredDate: new Date().toISOString().split("T")[0],
    });
  };

  const validateForm = (currentId?: string) => {
    if (!form.name.trim() || !form.age || !form.department || !form.registeredDate) {
      toast({ title: "Missing fields", description: "Please fill all required fields.", variant: "destructive" });
      return false;
    }
    const age = Number.parseInt(form.age, 10);
    if (Number.isNaN(age) || age <= 0) {
      toast({ title: "Invalid age", description: "Enter a valid age.", variant: "destructive" });
      return false;
    }
    const phoneKey = normalizePhone(form.phone);
    if (phoneKey) {
      const duplicate = patients.some((p) => p.id !== currentId && normalizePhone(p.phone) === phoneKey);
      if (duplicate) {
        toast({ title: "Error", description: "Phone no. is already exists.", variant: "destructive" });
        return false;
      }
    }
    return true;
  };

  const handleAddPatient = () => {
    if (!validateForm()) return;
    const created: Patient = {
      id: crypto.randomUUID(),
      patientId: nextPatientId,
      patientCode: nextPatientCode,
      name: form.name.trim(),
      age: Number.parseInt(form.age, 10),
      gender: form.gender,
      phone: form.phone.trim(),
      department: form.department,
      status: form.status,
      registeredDate: form.registeredDate,
      initials: getInitials(form.name),
    };
    const next = [created, ...patients];
    setPatients(next);
    savePatients(next);
    setAddOpen(false);
    resetForm();
    toast({ title: "Patient added", description: "Patient has been saved." });
  };

  const openEdit = (patient: Patient) => {
    setEditingId(patient.id);
    setForm({
      name: patient.name,
      age: String(patient.age),
      gender: patient.gender,
      phone: patient.phone,
      department: patient.department,
      status: patient.status,
      registeredDate: patient.registeredDate,
    });
    setEditOpen(true);
  };

  const handleSaveEdit = () => {
    if (!editingId || !validateForm(editingId)) return;
    const updated = patients.map((p) =>
      p.id === editingId
        ? {
            ...p,
            name: form.name.trim(),
            age: Number.parseInt(form.age, 10),
            gender: form.gender,
            phone: form.phone.trim(),
            department: form.department,
            status: form.status,
            registeredDate: form.registeredDate,
            initials: getInitials(form.name),
          }
        : p
    );
    setPatients(updated);
    savePatients(updated);
    setEditOpen(false);
    setEditingId(null);
    toast({ title: "Patient updated", description: "Changes saved successfully." });
  };

  const handleDelete = (id: string) => {
    const next = patients.filter((p) => p.id !== id);
    setPatients(next);
    savePatients(next);
    toast({ title: "Patient removed", description: "Patient has been deleted." });
  };

  return (
    <DashboardLayout title="Patients" subtitle="Manage patient records">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input placeholder="Search patients..." className="pl-9 w-full sm:w-72 bg-card border-border" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={(v: "all" | PatientStatus) => setStatusFilter(v)}>
              <SelectTrigger className="w-full sm:w-44 bg-card border-border">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Admitted">Admitted</SelectItem>
                <SelectItem value="Outpatient">Outpatient</SelectItem>
                <SelectItem value="Discharged">Discharged</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button size="sm"><Plus className="mr-2 h-4 w-4" /> Add Patient</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader><DialogTitle>Add New Patient ({nextPatientCode})</DialogTitle></DialogHeader>
              <PatientForm form={form} setForm={setForm} />
              <DialogFooter className="gap-2">
                <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                <Button onClick={handleAddPatient}>Add Patient</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader><DialogTitle>Edit Patient</DialogTitle></DialogHeader>
            <PatientForm form={form} setForm={setForm} />
            <DialogFooter className="gap-2">
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={handleSaveEdit}>Save Changes</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Card className="border-none shadow-sm">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead>Patient</TableHead>
                  <TableHead>Patient ID</TableHead>
                  <TableHead>ID</TableHead>
                  <TableHead className="hidden md:table-cell">Age/Gender</TableHead>
                  <TableHead className="hidden lg:table-cell">Phone</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Date</TableHead>
                  <TableHead className="w-20">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((patient) => (
                  <TableRow key={patient.id} className="hover:bg-muted/30">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-8 w-8">
                          <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                            {patient.initials}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-medium text-sm">{patient.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{patient.patientId}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{patient.patientCode}</TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{patient.age} / {patient.gender}</TableCell>
                    <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">{patient.phone || "—"}</TableCell>
                    <TableCell className="text-sm">{patient.department}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`text-xs ${statusColor(patient.status)}`}>
                        {patient.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{patient.registeredDate}</TableCell>
                    <TableCell>
                      <div className="flex items-center">
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(patient)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDelete(patient.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

const PatientForm = ({
  form,
  setForm,
}: {
  form: {
    name: string;
    age: string;
    gender: PatientGender;
    phone: string;
    department: string;
    status: PatientStatus;
    registeredDate: string;
  };
  setForm: Dispatch<SetStateAction<{
    name: string;
    age: string;
    gender: PatientGender;
    phone: string;
    department: string;
    status: PatientStatus;
    registeredDate: string;
  }>>;
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
    <div className="space-y-1.5">
      <Label htmlFor="patient-name">Name</Label>
      <Input id="patient-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="patient-age">Age</Label>
      <Input id="patient-age" type="number" min={0} value={form.age} onChange={(e) => setForm((f) => ({ ...f, age: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label>Gender</Label>
      <Select value={form.gender} onValueChange={(v: PatientGender) => setForm((f) => ({ ...f, gender: v }))}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="Male">Male</SelectItem>
          <SelectItem value="Female">Female</SelectItem>
          <SelectItem value="Other">Other</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="patient-phone">Phone</Label>
      <Input id="patient-phone" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label>Department</Label>
      <Select value={form.department} onValueChange={(v) => setForm((f) => ({ ...f, department: v }))}>
        <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
        <SelectContent>
          {departments.map((dept) => (
            <SelectItem key={dept} value={dept}>{dept}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5">
      <Label>Status</Label>
      <Select value={form.status} onValueChange={(v: PatientStatus) => setForm((f) => ({ ...f, status: v }))}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="Admitted">Admitted</SelectItem>
          <SelectItem value="Outpatient">Outpatient</SelectItem>
          <SelectItem value="Discharged">Discharged</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="patient-date">Registered Date</Label>
      <Input id="patient-date" type="date" value={form.registeredDate} onChange={(e) => setForm((f) => ({ ...f, registeredDate: e.target.value }))} />
    </div>
  </div>
);

export default Patients;
