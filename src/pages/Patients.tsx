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
import { Search, Plus, Pencil, Trash2, CalendarPlus } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UserRound, BedDouble, Stethoscope, UserCheck } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { toTenDigitPhone } from "@/lib/phone";
import { todayISOInIST } from "@/lib/datetime";
import { useNavigate } from "react-router-dom";

type PatientStatus = "Admitted" | "Outpatient" | "Discharged";
type PatientGender = "Male" | "Female" | "Other";

interface Patient {
  id: string;
  uhid: string;
  name: string;
  age: number;
  gender: PatientGender;
  mobile: string;
  location: string;
  status: PatientStatus;
  registered_date: string;
  initials: string;
}

interface OPDVisitLookup {
  uhid?: string;
  visit_date?: string;
}

interface IPDAdmissionLookup {
  uhid?: string;
  admission_date?: string;
}

interface AppointmentLookup {
  uhid?: string;
  appointment_date?: string;
}

const statusColor = (status: string) => {
  switch (status) {
    case "Admitted":
      return "bg-info/10 text-info border-info/20";
    case "Outpatient":
      return "bg-success/10 text-success border-success/20";
    case "Discharged":
      return "bg-muted text-muted-foreground border-border";
    default:
      return "";
  }
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return parts
      .slice(1)
      .map((part) => (part || "").slice(0, 1))
      .join("")
      .toUpperCase();
  }
  return (parts[0] || "NA").slice(0, 2).toUpperCase();
};

const fetchPatients = async (): Promise<Patient[]> => {
  return apiGet<Patient[]>("/patients");
};

const Patients = () => {
  const navigate = useNavigate();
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
    location: "",
    status: "Outpatient" as PatientStatus,
    registeredDate: todayISOInIST(),
  });

  const queryClient = useQueryClient();
  const { data: patients = [], isLoading } = useQuery({
    queryKey: ["patients"],
    queryFn: fetchPatients,
  });
  const { data: opdVisitsLookup = [] } = useQuery({
    queryKey: ["patients-opd-lookup"],
    queryFn: async () => {
      const data = await apiGet<OPDVisitLookup[] | { rows?: OPDVisitLookup[] }>("/opd-visits?limit=1000");
      return Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
    },
  });
  const { data: ipdAdmissionsLookup = [] } = useQuery({
    queryKey: ["patients-ipd-lookup"],
    queryFn: async () => {
      const data = await apiGet<IPDAdmissionLookup[] | { rows?: IPDAdmissionLookup[] }>("/ipd-admissions?limit=1000");
      return Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
    },
  });
  const { data: appointmentsLookup = [] } = useQuery({
    queryKey: ["patients-appointments-lookup"],
    queryFn: async () => {
      const data = await apiGet<AppointmentLookup[] | { rows?: AppointmentLookup[] }>("/appointments");
      return Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
    },
  });

  const addMutation = useMutation({
    mutationFn: async (payload: {
      uhid: string;
      name: string;
      age: number;
      gender: PatientGender;
      mobile: string;
      location: string;
      status: PatientStatus;
      registered_date: string;
      initials: string;
    }) => apiPost("/patients", payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      setAddOpen(false);
      resetForm();
      toast({ title: "Patient added", description: "Patient has been saved." });
    },
    onError: (error: any) => {
      toast({ title: "Save failed", description: error?.message || "Unable to add patient.", variant: "destructive" });
    },
  });

  const editMutation = useMutation({
    mutationFn: async (payload: {
      id: string;
      name: string;
      age: number;
      gender: PatientGender;
      mobile: string;
      location: string;
      status: PatientStatus;
      registered_date: string;
      initials: string;
    }) => apiPut(`/patients/${payload.id}`, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      setEditOpen(false);
      setEditingId(null);
      toast({ title: "Patient updated", description: "Changes saved successfully." });
    },
    onError: (error: any) => {
      toast({ title: "Save failed", description: error?.message || "Unable to update patient.", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiDelete(`/patients/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      toast({ title: "Patient removed", description: "Patient has been deleted." });
    },
    onError: (error: any) => {
      toast({ title: "Delete failed", description: error?.message || "Unable to delete patient.", variant: "destructive" });
    },
  });

  const nextPatientCode = useMemo(() => {
    const maxCode = patients.reduce((max, p) => {
      const match = (p.uhid || "").match(/(\d+)$/);
      const numeric = match ? Number.parseInt(match[1], 10) : NaN;
      return Number.isNaN(numeric) ? max : Math.max(max, numeric);
    }, 0);
    return `PKD-${String(maxCode + 1).padStart(4, "0")}`;
  }, [patients]);

  const locationOptions = useMemo(
    () =>
      [...new Set(patients.map((p) => (p.location || "").trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [patients]
  );
  const todayIso = useMemo(() => todayISOInIST(), []);
  const toDateOnly = (value: string | undefined) => {
    const match = (value || "").match(/^(\d{4}-\d{2}-\d{2})/);
    return match?.[1] || "";
  };
  const opdPatientCodesToday = useMemo(
    () =>
      new Set(
        opdVisitsLookup
          .filter((row) => toDateOnly(row.visit_date) === todayIso)
          .map((row) => (row.uhid || "").trim())
          .filter(Boolean)
      ),
    [opdVisitsLookup, todayIso]
  );
  const ipdPatientCodesToday = useMemo(
    () =>
      new Set(
        ipdAdmissionsLookup
          .filter((row) => toDateOnly(row.admission_date) === todayIso)
          .map((row) => (row.uhid || "").trim())
          .filter(Boolean)
      ),
    [ipdAdmissionsLookup, todayIso]
  );
  const appointmentPatientCodesToday = useMemo(
    () =>
      new Set(
        appointmentsLookup
          .filter((row) => toDateOnly(row.appointment_date) === todayIso)
          .map((row) => (row.uhid || "").trim())
          .filter(Boolean)
      ),
    [appointmentsLookup, todayIso]
  );

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return patients.filter((p) => {
      const matchesSearch =
        (p.name || "").toLowerCase().includes(q) ||
        (p.uhid || "").toLowerCase().includes(q) ||
        (p.location || "").toLowerCase().includes(q) ||
        (p.mobile || "").toLowerCase().includes(q) ||
        (p.status || "").toLowerCase().includes(q);
      const matchesStatus = statusFilter === "all" || p.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [patients, search, statusFilter]);

  const totalPatients = patients.length;
  const admittedCount = patients.filter((p) => p.status === "Admitted").length;
  const outpatientCount = patients.filter((p) => p.status === "Outpatient").length;
  const dischargedCount = patients.filter((p) => p.status === "Discharged").length;

  const resetForm = () => {
    setForm({
      name: "",
      age: "",
      gender: "Male",
      phone: "",
      location: "",
      status: "Outpatient",
      registeredDate: todayISOInIST(),
    });
  };

  const validateForm = () => {
    if (!form.name.trim() || !form.age || !form.location.trim() || !form.registeredDate) {
      toast({ title: "Missing fields", description: "Please fill all required fields.", variant: "destructive" });
      return false;
    }
    const age = Number.parseInt(form.age, 10);
    if (Number.isNaN(age) || age <= 0) {
      toast({ title: "Invalid age", description: "Enter a valid age.", variant: "destructive" });
      return false;
    }
    return true;
  };

  const handleAddPatient = () => {
    if (!validateForm()) return;
    addMutation.mutate({
      uhid: nextPatientCode,
      name: form.name.trim(),
      age: Number.parseInt(form.age, 10),
      gender: form.gender,
      mobile: form.phone.trim(),
      location: form.location.trim(),
      status: form.status,
      registered_date: form.registeredDate,
      initials: getInitials(form.name),
    });
  };

  const openEdit = (patient: Patient) => {
    setEditingId(patient.id);
    setForm({
      name: patient.name || "",
      age: String(patient.age || ""),
      gender: patient.gender || "Male",
      phone: patient.mobile || "",
      location: patient.location || "",
      status: patient.status || "Outpatient",
      registeredDate: patient.registered_date || todayISOInIST(),
    });
    setEditOpen(true);
  };

  const handleSaveEdit = () => {
    if (!editingId || !validateForm()) return;
    editMutation.mutate({
      id: editingId,
      name: form.name.trim(),
      age: Number.parseInt(form.age, 10),
      gender: form.gender,
      mobile: form.phone.trim(),
      location: form.location.trim(),
      status: form.status,
      registered_date: form.registeredDate,
      initials: getInitials(form.name),
    });
  };

  const handleDelete = (id: string, name: string, uhid: string) => {
    const patientCode = (uhid || "").trim();
    const hasTodayAppointment = appointmentPatientCodesToday.has(patientCode);
    const hasTodayOpd = opdPatientCodesToday.has(patientCode);
    const hasTodayIpd = ipdPatientCodesToday.has(patientCode);
    const hasTodayLinkedRecords = hasTodayAppointment || hasTodayOpd || hasTodayIpd;
    const ok = hasTodayLinkedRecords
      ? window.confirm(
          `Appointments, OPD, or IPD records exist for today for ${name}. ` +
            `All the Appointments, OPD, IPD records will be deleted along with patient record. Continue?`
        )
      : window.confirm(`Delete ${name}? This action cannot be undone.`);
    if (!ok) return;
    deleteMutation.mutate(id);
  };


  return (
    <DashboardLayout title="Patients" subtitle="Manage patient records">
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="flex items-center gap-4 p-4">
              <div className="rounded-full bg-primary/10 p-3">
                <UserRound className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Patients</p>
                <p className="text-2xl font-bold">{totalPatients}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-4 p-4">
              <div className="rounded-full bg-blue-100 dark:bg-blue-900/30 p-3">
                <BedDouble className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Admitted</p>
                <p className="text-2xl font-bold">{admittedCount}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-4 p-4">
              <div className="rounded-full bg-green-100 dark:bg-green-900/30 p-3">
                <Stethoscope className="h-5 w-5 text-green-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Outpatient</p>
                <p className="text-2xl font-bold">{outpatientCount}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-4 p-4">
              <div className="rounded-full bg-muted p-3">
                <UserCheck className="h-5 w-5 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Discharged</p>
                <p className="text-2xl font-bold">{dischargedCount}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search patients..."
                className="pl-9 w-full sm:w-72 bg-card border-border"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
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
          <Dialog
            open={addOpen}
            onOpenChange={(open) => {
              setAddOpen(open);
              if (open) resetForm();
            }}
          >
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="mr-2 h-4 w-4" /> Add Patient
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>
                  Add New Patient ({nextPatientCode})
                </DialogTitle>
              </DialogHeader>
              <PatientForm
                form={form}
                setForm={setForm}
                locationOptions={locationOptions}
                submitOnRegisteredDateEnter
                onRegisteredDateEnter={() => {
                  void handleAddPatient();
                }}
              />
              <DialogFooter className="gap-2">
                <DialogClose asChild>
                  <Button variant="outline">Cancel</Button>
                </DialogClose>
                <Button onClick={handleAddPatient} disabled={addMutation.isPending}>
                  {addMutation.isPending ? "Saving..." : "Add Patient"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Edit Patient</DialogTitle>
            </DialogHeader>
            <PatientForm
              form={form}
              setForm={setForm}
              locationOptions={locationOptions}
              submitOnRegisteredDateEnter
              onRegisteredDateEnter={() => {
                void handleSaveEdit();
              }}
            />
            <DialogFooter className="gap-2">
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button onClick={handleSaveEdit} disabled={editMutation.isPending}>
                {editMutation.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>


        <Card className="border-none shadow-sm">
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-4 grid grid-cols-1 gap-2">
                {[...Array(8)].map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-green-100/70">
                    <TableHead>UHID</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead className="hidden md:table-cell">Age/Gender</TableHead>
                    <TableHead className="hidden lg:table-cell">Phone</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden md:table-cell">Date</TableHead>
                    <TableHead className="w-[220px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((patient) => {
                    const patientCode = (patient.uhid || "").trim();
                    const hasOpdToday = opdPatientCodesToday.has(patientCode);
                    const hasIpdToday = ipdPatientCodesToday.has(patientCode);
                    const hasAppointmentToday = appointmentPatientCodesToday.has(patientCode);
                    return (
                    <TableRow key={patient.id} className="hover:bg-muted/30">
                      <TableCell className="text-sm">{patient.uhid}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                              {patient.initials || getInitials(patient.name)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-medium text-sm">{patient.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                        {patient.age} / {patient.gender}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">
                        {patient.mobile || "—"}
                      </TableCell>
                      <TableCell className="text-sm">{patient.location || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={`text-xs ${statusColor(patient.status)}`}>
                          {patient.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                        {patient.registered_date}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1 flex-nowrap">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title={hasOpdToday ? "OPD visit already exists for today" : "Add OPD Visit"}
                            disabled={hasOpdToday}
                            onClick={() => navigate(`/opd?action=new&uhid=${encodeURIComponent(patientCode)}`)}
                          >
                            <Stethoscope className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title={hasIpdToday ? "IPD admission already exists for today" : "Admit IPD Patient"}
                            disabled={hasIpdToday}
                            onClick={() => navigate(`/ipd?action=new&uhid=${encodeURIComponent(patientCode)}`)}
                          >
                            <BedDouble className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title={hasAppointmentToday ? "Appointment already exists for today" : "New Appointment"}
                            disabled={hasAppointmentToday}
                            onClick={() =>
                              navigate(`/appointments?action=new&uhid=${encodeURIComponent(patientCode)}`)
                            }
                          >
                            <CalendarPlus className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(patient)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            onClick={() => handleDelete(patient.id, patient.name, patient.uhid)}
                            disabled={deleteMutation.isPending}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

const PatientForm = ({
  form,
  setForm,
  locationOptions,
  nameDisabled = false,
  submitOnRegisteredDateEnter = false,
  onRegisteredDateEnter,
}: {
  form: {
    name: string;
    age: string;
    gender: PatientGender;
    phone: string;
    location: string;
    status: PatientStatus;
    registeredDate: string;
  };
  setForm: Dispatch<
    SetStateAction<{
      name: string;
      age: string;
      gender: PatientGender;
      phone: string;
      location: string;
      status: PatientStatus;
      registeredDate: string;
    }>
  >;
  locationOptions: string[];
  nameDisabled?: boolean;
  submitOnRegisteredDateEnter?: boolean;
  onRegisteredDateEnter?: () => void;
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
    <div className="space-y-1.5">
      <Label htmlFor="patient-name">Name</Label>
      <Input
        id="patient-name"
        disabled={nameDisabled}
        value={form.name}
        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
      />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="patient-age">Age</Label>
      <Input
        id="patient-age"
        type="number"
        min={0}
        value={form.age}
        onChange={(e) => setForm((f) => ({ ...f, age: e.target.value }))}
      />
    </div>
    <div className="space-y-1.5">
      <Label>Gender</Label>
      <Select value={form.gender} onValueChange={(v: PatientGender) => setForm((f) => ({ ...f, gender: v }))}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Male">Male</SelectItem>
          <SelectItem value="Female">Female</SelectItem>
          <SelectItem value="Other">Other</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="patient-phone">Phone</Label>
      <Input
        id="patient-phone"
        type="text"
        inputMode="numeric"
        pattern="[0-9]{10}"
        maxLength={10}
        value={form.phone}
        onChange={(e) => setForm((f) => ({ ...f, phone: toTenDigitPhone(e.target.value) }))}
      />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="patient-location">Location</Label>
      <Input
        id="patient-location"
        list="patient-location-options"
        value={form.location}
        onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
        placeholder="Type location"
      />
      <datalist id="patient-location-options">
        {locationOptions.map((loc) => (
          <option key={loc} value={loc} />
        ))}
      </datalist>
    </div>
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="patient-date">Registered Date</Label>
      <Input
        id="patient-date"
        type="date"
        value={form.registeredDate}
        onKeyDown={(e) => {
          if (submitOnRegisteredDateEnter && e.key === "Enter") {
            e.preventDefault();
            onRegisteredDateEnter?.();
          }
        }}
        onChange={(e) => setForm((f) => ({ ...f, registeredDate: e.target.value }))}
      />
    </div>
  </div>
);

export default Patients;
