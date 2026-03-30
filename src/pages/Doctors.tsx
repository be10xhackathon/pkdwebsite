import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Search, Plus, Mail, Phone, Star, Pencil, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { isValidTenDigitPhone, toTenDigitPhone } from "@/lib/phone";
import { isValidEmailId } from "@/lib/email";

interface Doctor {
  id: string;
  name: string;
  specialty: string;
  department: string;
  mobile: string;
  email: string;
  patients: number;
  rating: number;
  status: string;
  initials: string;
}

interface AppointmentRecord {
  id: string;
  doctor_name: string;
  patient_name: string;
}
interface AppointmentListResponse {
  rows?: AppointmentRecord[];
}

const departments = [
  "General Medicine", "Plastic Surgery", "Obstetrics & Gynaecology", "ENT",
  "Cardiology", "Orthopedics", "Neurology", "Pediatrics", "Oncology", "Dermatology",
];

const statusColor = (status: string) => {
  switch (status) {
    case "Available": return "bg-success/10 text-success border-success/20";
    case "In Surgery": return "bg-warning/10 text-warning border-warning/20";
    case "On Leave": return "bg-muted text-muted-foreground border-border";
    default: return "";
  }
};

const getInitials = (name: string) => {
  const parts = name.replace(/^Dr\.?\s*/i, "").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return parts[0].substring(0, 2).toUpperCase();
};

const DOCTORS_STORAGE_KEY = "pkd_doctors_v1";

const fetchDoctors = async (): Promise<Doctor[]> => {
  return apiGet<Doctor[]>("/doctors");
};

const isAdminLoginType = () => {
  const fromGlobal =
    typeof window !== "undefined" && typeof (window as any).LoginType === "string"
      ? String((window as any).LoginType)
      : "";
  const fromSession =
    typeof window !== "undefined"
      ? String(sessionStorage.getItem("pkd_auth_login_type") || "")
      : "";
  const loginType = (fromGlobal || fromSession).trim().toLowerCase();
  return loginType === "admin";
};

const Doctors = () => {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", specialty: "", department: "", mobile: "", email: "" });
  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", specialty: "", department: "", mobile: "", email: "", status: "Available" });
  const queryClient = useQueryClient();
  const [canEditDoctors, setCanEditDoctors] = useState<boolean>(() => isAdminLoginType());

  useEffect(() => {
    setCanEditDoctors(isAdminLoginType());
  }, []);

  const { data: doctors = [], isLoading } = useQuery({
    queryKey: ["doctors"],
    queryFn: fetchDoctors,
  });
  const { data: appointments = [] } = useQuery({
    queryKey: ["appointments-doctor-count"],
    queryFn: async () => {
      const raw = await apiGet<AppointmentRecord[] | AppointmentListResponse>("/appointments");
      return Array.isArray(raw) ? raw : raw?.rows || [];
    },
  });

  const addMutation = useMutation({
    mutationFn: async (doc: Omit<Doctor, "id">) => {
      await apiPost("/doctors", doc);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["doctors"] });
      toast({ title: "Doctor added", description: "Doctor has been added successfully." });
      setOpen(false);
      setForm({ name: "", specialty: "", department: "", mobile: "", email: "" });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });
  useEffect(() => {
    if (!doctors.length) return;
    const doctorCache = doctors.map((d) => ({ name: d.name }));
    localStorage.setItem(DOCTORS_STORAGE_KEY, JSON.stringify(doctorCache));
  }, [doctors]);

  const editMutation = useMutation({
    mutationFn: async (doc: { id: string; name: string; specialty: string; department: string; mobile: string; email: string; status: string }) => {
      await apiPut(`/doctors/${doc.id}`, {
        name: doc.name,
        specialty: doc.specialty,
        department: doc.department,
        mobile: doc.mobile,
        email: doc.email,
        status: doc.status,
        initials: getInitials(doc.name),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["doctors"] });
      toast({ title: "Doctor updated", description: "Doctor details have been updated." });
      setEditOpen(false);
      setEditingId(null);
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiDelete(`/doctors/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["doctors"] });
      toast({ title: "Doctor deleted", description: "Doctor has been removed." });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const handleAdd = () => {
    if (!canEditDoctors) return;
    const trimmedName = form.name.trim();
    const trimmedSpecialty = form.specialty.trim();
    if (!trimmedName || !trimmedSpecialty || !form.department) {
      toast({ title: "Missing fields", description: "Please fill in Name, Qualification, and Department.", variant: "destructive" });
      return;
    }
    const mobile = form.mobile.trim();
    if (mobile && !isValidTenDigitPhone(mobile)) {
      toast({ title: "Error", description: "Invalid Phone/Mobile No.", variant: "destructive" });
      return;
    }
    const email = form.email.trim();
    if (email && !isValidEmailId(email)) {
      toast({ title: "Error", description: "Invalid emailID.", variant: "destructive" });
      return;
    }
    const fullName = trimmedName.startsWith("Dr.") ? trimmedName : `Dr. ${trimmedName}`;
    addMutation.mutate({
      name: fullName,
      specialty: trimmedSpecialty,
      department: form.department,
      mobile,
      email,
      patients: 0,
      rating: 0,
      status: "Available",
      initials: getInitials(fullName),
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
        if (!canEditDoctors || addMutation.isPending) return;
        setForm({ name: "", specialty: "", department: "", mobile: "", email: "" });
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEditDoctors, addMutation.isPending]);

  const openEditDialog = (doctor: Doctor) => {
    if (!canEditDoctors) return;
    setEditingId(doctor.id);
    setEditForm({
      name: doctor.name,
      specialty: doctor.specialty,
      department: doctor.department,
      mobile: doctor.mobile ?? "",
      email: doctor.email ?? "",
      status: doctor.status || "Available",
    });
    setEditOpen(true);
  };

  const handleEdit = () => {
    if (!canEditDoctors) return;
    if (!editingId) return;
    const trimmedName = editForm.name.trim();
    const trimmedSpecialty = editForm.specialty.trim();
    if (!trimmedName || !trimmedSpecialty || !editForm.department) {
      toast({ title: "Missing fields", description: "Please fill in Name, Qualification, and Department.", variant: "destructive" });
      return;
    }
    const mobile = editForm.mobile.trim();
    if (mobile && !isValidTenDigitPhone(mobile)) {
      toast({ title: "Error", description: "Invalid Phone/Mobile No.", variant: "destructive" });
      return;
    }
    const email = editForm.email.trim();
    if (email && !isValidEmailId(email)) {
      toast({ title: "Error", description: "Invalid emailID.", variant: "destructive" });
      return;
    }
    const fullName = trimmedName.startsWith("Dr.") ? trimmedName : `Dr. ${trimmedName}`;
    editMutation.mutate({
      id: editingId,
      name: fullName,
      specialty: trimmedSpecialty,
      department: editForm.department,
      mobile,
      email,
      status: editForm.status,
    });
  };

  const handleDelete = (doctor: Doctor) => {
    if (!canEditDoctors) return;
    const ok = window.confirm(`Delete ${doctor.name}? This action cannot be undone.`);
    if (!ok) return;
    deleteMutation.mutate(doctor.id);
  };

  const filtered = useMemo(
    () =>
      doctors
        .filter((d) => {
          const q = search.toLowerCase();
          return (
            d.name.toLowerCase().includes(q) ||
            d.specialty.toLowerCase().includes(q) ||
            d.department.toLowerCase().includes(q)
          );
        })
        .sort((a, b) =>
          String(a.id || "").localeCompare(String(b.id || ""), undefined, {
            numeric: true,
            sensitivity: "base",
          })
        ),
    [doctors, search]
  );

  const patientsByDoctor = useMemo(() => {
    const map = new Map<string, Set<string>>();
    appointments.forEach((apt) => {
      const doctor = apt.doctor_name?.trim();
      const patient = apt.patient_name?.trim();
      if (!doctor || !patient) return;
      if (!map.has(doctor)) map.set(doctor, new Set<string>());
      map.get(doctor)!.add(patient);
    });
    return map;
  }, [appointments]);

  return (
    <DashboardLayout title="Doctors" subtitle="Medical staff directory">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search doctors..."
              disabled={!canEditDoctors}
              className="pl-9 w-full sm:w-72 bg-card border-border"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Dialog open={open} onOpenChange={(v) => setOpen(canEditDoctors ? v : false)}>
            <DialogTrigger asChild>
              <Button size="sm" disabled={!canEditDoctors}><Plus className="mr-2 h-4 w-4" /> Add Doctor</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader><DialogTitle>Add New Doctor</DialogTitle></DialogHeader>
              <div className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label htmlFor="doc-name">Name <span className="text-destructive">*</span></Label>
                  <Input disabled={!canEditDoctors} id="doc-name" placeholder="e.g. Ramesh Kumar" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-spec">Qualification <span className="text-destructive">*</span></Label>
                  <Input disabled={!canEditDoctors} id="doc-spec" placeholder="e.g. MBBS, MS" maxLength={150} value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Department <span className="text-destructive">*</span></Label>
                  <Select value={form.department} onValueChange={(v) => setForm({ ...form, department: v })} disabled={!canEditDoctors}>
                    <SelectTrigger disabled={!canEditDoctors}><SelectValue placeholder="Select department" /></SelectTrigger>
                    <SelectContent>{departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-mobile">Mobile</Label>
                    <Input
                      id="doc-mobile"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{10}"
                      disabled={!canEditDoctors}
                      placeholder="Mobile number"
                      maxLength={10}
                      value={form.mobile}
                      onChange={(e) => setForm({ ...form, mobile: toTenDigitPhone(e.target.value) })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-email">Email</Label>
                    <Input
                      id="doc-email"
                      type="email"
                      disabled={!canEditDoctors}
                      placeholder="Email address"
                      maxLength={100}
                      value={form.email}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAdd();
                        }
                      }}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <DialogFooter className="gap-2">
                <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                <Button onClick={handleAdd} disabled={!canEditDoctors || addMutation.isPending}>{addMutation.isPending ? "Saving..." : "Add Doctor"}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <Dialog open={editOpen} onOpenChange={(v) => setEditOpen(canEditDoctors ? v : false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Edit Doctor</DialogTitle></DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-doc-name">Name <span className="text-destructive">*</span></Label>
                <Input disabled={!canEditDoctors} id="edit-doc-name" maxLength={100} value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-doc-spec">Qualification <span className="text-destructive">*</span></Label>
                <Input disabled={!canEditDoctors} id="edit-doc-spec" maxLength={150} value={editForm.specialty} onChange={(e) => setEditForm({ ...editForm, specialty: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Department <span className="text-destructive">*</span></Label>
                <Select value={editForm.department} onValueChange={(v) => setEditForm({ ...editForm, department: v })} disabled={!canEditDoctors}>
                  <SelectTrigger disabled={!canEditDoctors}><SelectValue placeholder="Select department" /></SelectTrigger>
                  <SelectContent>{departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select value={editForm.status} onValueChange={(v) => setEditForm({ ...editForm, status: v })} disabled={!canEditDoctors}>
                  <SelectTrigger disabled={!canEditDoctors}><SelectValue placeholder="Select status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Available">Available</SelectItem>
                    <SelectItem value="In Surgery">In Surgery</SelectItem>
                    <SelectItem value="On Leave">On Leave</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-doc-mobile">Mobile</Label>
                  <Input
                    id="edit-doc-mobile"
                    type="text"
                    inputMode="numeric"
                    disabled={!canEditDoctors}
                    pattern="[0-9]{10}"
                    maxLength={10}
                    value={editForm.mobile}
                    onChange={(e) => setEditForm({ ...editForm, mobile: toTenDigitPhone(e.target.value) })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-doc-email">Email</Label>
                  <Input
                    id="edit-doc-email"
                    type="email"
                    disabled={!canEditDoctors}
                    maxLength={100}
                    value={editForm.email}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleEdit();
                      }
                    }}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  />
                </div>
              </div>
            </div>
            <DialogFooter className="gap-2">
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={handleEdit} disabled={!canEditDoctors || editMutation.isPending}>{editMutation.isPending ? "Saving..." : "Save Changes"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-48 w-full rounded-lg" />)}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((doctor) => (
              <Card key={doctor.id} className="border-none shadow-sm hover:shadow-md transition-shadow">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <Avatar className="h-12 w-12">
                        <AvatarFallback className="bg-primary/10 text-primary font-semibold">{doctor.initials}</AvatarFallback>
                      </Avatar>
                      <div>
                        <p className="font-semibold text-sm">{doctor.name}</p>
                        <p className="text-xs text-muted-foreground">{doctor.specialty}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditDialog(doctor)} disabled={!canEditDoctors}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => handleDelete(doctor)}
                        disabled={!canEditDoctors || deleteMutation.isPending}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                      <Badge variant="outline" className={`text-xs ${statusColor(doctor.status)}`}>{doctor.status}</Badge>
                    </div>
                  </div>
                  <div className="space-y-2 text-sm text-muted-foreground">
                    <div className="flex items-center gap-2"><Phone className="h-3.5 w-3.5" /> {doctor.mobile || "—"}</div>
                    <div className="flex items-center gap-2"><Mail className="h-3.5 w-3.5" /> {doctor.email || "—"}</div>
                  </div>
                  <div className="flex items-center justify-between mt-4 pt-3 border-t">
                    <span className="text-xs text-muted-foreground">
                      {patientsByDoctor.get(doctor.name)?.size ?? 0} patients
                    </span>
                    <div className="flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 fill-warning text-warning" />
                      <span className="text-xs font-medium">{doctor.rating}</span>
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

export default Doctors;
