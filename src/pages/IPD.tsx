import { useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Search, Plus, BedDouble, AlertTriangle, UserCheck, Users, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";

interface IPDAdmission {
  id: string;
  patient_id: string;
  patient_name: string;
  age: number;
  gender: string;
  contact: string | null;
  ward: string;
  bed_number: string | null;
  diagnosis: string | null;
  treating_doctor: string;
  department: string;
  admission_date: string;
  expected_discharge: string | null;
  status: string;
  notes: string | null;
}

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

const fetchAdmissions = async (): Promise<IPDAdmission[]> => {
  const { data, error } = await supabase
    .from("ipd_admissions")
    .select("*")
    .order("admission_date", { ascending: false });
  if (error) throw error;
  return data as unknown as IPDAdmission[];
};

const emptyForm = {
  patient_id: "", patient_name: "", age: "", gender: "Male", contact: "", ward: "General",
  bed_number: "", diagnosis: "", treating_doctor: "", department: "General Medicine",
  expected_discharge: "", status: "Admitted", notes: "",
};

const IPD = () => {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: admissions = [], isLoading } = useQuery({
    queryKey: ["ipd_admissions"],
    queryFn: fetchAdmissions,
  });

  const addMutation = useMutation({
    mutationFn: async (admission: Omit<IPDAdmission, "id" | "admission_date">) => {
      const { error } = await supabase.from("ipd_admissions").insert([admission] as any);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ipd_admissions"] });
      toast({ title: "Patient admitted", description: "New IPD admission recorded." });
      closeDialog();
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<Omit<IPDAdmission, "id" | "admission_date">>) => {
      const { error } = await supabase.from("ipd_admissions").update(data as any).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ipd_admissions"] });
      toast({ title: "Patient updated", description: "IPD record updated successfully." });
      closeDialog();
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const [form, setForm] = useState(emptyForm);

  const closeDialog = () => {
    setOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const openEdit = (a: IPDAdmission) => {
    setEditingId(a.id);
    setForm({
      patient_id: a.patient_id,
      patient_name: a.patient_name,
      age: String(a.age),
      gender: a.gender,
      contact: a.contact || "",
      ward: a.ward,
      bed_number: a.bed_number || "",
      diagnosis: a.diagnosis || "",
      treating_doctor: a.treating_doctor,
      department: a.department,
      expected_discharge: a.expected_discharge || "",
      status: a.status,
      notes: a.notes || "",
    });
    setOpen(true);
  };

  const handleSubmit = () => {
    if (!form.patient_name || !form.treating_doctor || !form.age) {
      toast({ title: "Missing fields", description: "Name, age & doctor are required.", variant: "destructive" });
      return;
    }
    const payload = {
      patient_id: form.patient_id,
      patient_name: form.patient_name,
      age: parseInt(form.age),
      gender: form.gender,
      contact: form.contact || null,
      ward: form.ward,
      bed_number: form.bed_number || null,
      diagnosis: form.diagnosis || null,
      treating_doctor: form.treating_doctor,
      department: form.department,
      expected_discharge: form.expected_discharge || null,
      status: form.status,
      notes: form.notes || null,
    };
    if (editingId) {
      updateMutation.mutate({ id: editingId, ...payload });
    } else {
      addMutation.mutate(payload);
    }
  };

  const filtered = admissions.filter((a) => {
    const q = search.toLowerCase();
    return (
      a.patient_name.toLowerCase().includes(q) ||
      a.treating_doctor.toLowerCase().includes(q) ||
      a.ward.toLowerCase().includes(q) ||
      a.department.toLowerCase().includes(q) ||
      a.status.toLowerCase().includes(q) ||
      (a.bed_number && a.bed_number.toLowerCase().includes(q))
    );
  });

  const totalAdmitted = admissions.filter((a) => a.status === "Admitted").length;
  const totalCritical = admissions.filter((a) => a.status === "Critical").length;
  const totalDischarged = admissions.filter((a) => a.status === "Discharged").length;

  return (
    <DashboardLayout title="IPD" subtitle="Inpatient Department">
      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardContent className="flex items-center gap-4 p-4">
            <div className="rounded-full bg-blue-100 dark:bg-blue-900/30 p-3"><Users className="h-5 w-5 text-blue-600" /></div>
            <div><p className="text-sm text-muted-foreground">Total Patients</p><p className="text-2xl font-bold">{admissions.length}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 p-4">
            <div className="rounded-full bg-green-100 dark:bg-green-900/30 p-3"><BedDouble className="h-5 w-5 text-green-600" /></div>
            <div><p className="text-sm text-muted-foreground">Admitted</p><p className="text-2xl font-bold">{totalAdmitted}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 p-4">
            <div className="rounded-full bg-red-100 dark:bg-red-900/30 p-3"><AlertTriangle className="h-5 w-5 text-red-600" /></div>
            <div><p className="text-sm text-muted-foreground">Critical</p><p className="text-2xl font-bold">{totalCritical}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 p-4">
            <div className="rounded-full bg-emerald-100 dark:bg-emerald-900/30 p-3"><UserCheck className="h-5 w-5 text-emerald-600" /></div>
            <div><p className="text-sm text-muted-foreground">Discharged</p><p className="text-2xl font-bold">{totalDischarged}</p></div>
          </CardContent>
        </Card>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4 items-start sm:items-center justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search patients, ward, doctor..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Dialog open={open} onOpenChange={(v) => { if (!v) closeDialog(); else { setEditingId(null); setForm(emptyForm); setOpen(true); } }}>
          <DialogTrigger asChild>
            <Button><Plus className="h-4 w-4 mr-1" /> Admit Patient</Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editingId ? "Edit IPD Patient" : "New IPD Admission"}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Patient ID</Label><Input value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })} placeholder="e.g. P-001" /></div>
              <div className="col-span-2"><Label>Patient Name *</Label><Input value={form.patient_name} onChange={(e) => setForm({ ...form, patient_name: e.target.value })} /></div>
              <div><Label>Age *</Label><Input type="number" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} /></div>
              <div><Label>Gender</Label>
                <Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="Male">Male</SelectItem><SelectItem value="Female">Female</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent>
                </Select>
              </div>
              <div><Label>Contact</Label><Input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></div>
              <div><Label>Ward</Label>
                <Select value={form.ward} onValueChange={(v) => setForm({ ...form, ward: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="General">General</SelectItem><SelectItem value="ICU">ICU</SelectItem><SelectItem value="Private">Private</SelectItem><SelectItem value="Maternity">Maternity</SelectItem></SelectContent>
                </Select>
              </div>
              <div><Label>Bed Number</Label><Input value={form.bed_number} onChange={(e) => setForm({ ...form, bed_number: e.target.value })} /></div>
              <div><Label>Department</Label>
                <Select value={form.department} onValueChange={(v) => setForm({ ...form, department: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["General Medicine","Cardiology","Pulmonology","Neurology","Orthopedics","General Surgery","Urology","Obstetrics","Pediatrics"].map((d) => (
                      <SelectItem key={d} value={d}>{d}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2"><Label>Treating Doctor *</Label><Input value={form.treating_doctor} onChange={(e) => setForm({ ...form, treating_doctor: e.target.value })} /></div>
              <div className="col-span-2"><Label>Diagnosis</Label><Input value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} /></div>
              <div><Label>Expected Discharge</Label><Input type="date" value={form.expected_discharge} onChange={(e) => setForm({ ...form, expected_discharge: e.target.value })} /></div>
              <div><Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="Admitted">Admitted</SelectItem><SelectItem value="Critical">Critical</SelectItem><SelectItem value="Discharged">Discharged</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="col-span-2"><Label>Notes</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} /></div>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={handleSubmit} disabled={addMutation.isPending || updateMutation.isPending}>
                {(addMutation.isPending || updateMutation.isPending) ? "Saving..." : editingId ? "Update Patient" : "Admit Patient"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-3">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground">No admissions found</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Patient ID</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Age/Gender</TableHead>
                  <TableHead>Ward / Bed</TableHead>
                  <TableHead>Diagnosis</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Admitted</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{a.patient_id || "—"}</TableCell>
                    <TableCell className="font-medium">{a.patient_name}</TableCell>
                    <TableCell>{a.age} / {a.gender.charAt(0)}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className={wardColor(a.ward)}>{a.ward}</Badge>
                      {a.bed_number && <span className="ml-1 text-xs text-muted-foreground">{a.bed_number}</span>}
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate">{a.diagnosis || "—"}</TableCell>
                    <TableCell>{a.treating_doctor}</TableCell>
                    <TableCell>{format(new Date(a.admission_date), "dd MMM yyyy")}</TableCell>
                    <TableCell><Badge className={statusColor(a.status)}>{a.status}</Badge></TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(a)}><Pencil className="h-4 w-4" /></Button>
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
