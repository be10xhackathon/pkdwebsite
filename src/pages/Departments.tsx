import { Dispatch, SetStateAction, useState } from "react";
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
import { toast } from "@/hooks/use-toast";
import { Users, BedDouble, Stethoscope, Plus, Pencil, Trash2 } from "lucide-react";

interface Department {
  id: string;
  name: string;
  head: string;
  doctors: number;
  patients: number;
  beds: number;
  available: number;
}

const STORAGE_KEY = "pkd_departments_v1";
const defaultDepartments: Department[] = [
  { id: "1", name: "Cardiology", head: "Dr. Sarah Smith", doctors: 12, patients: 87, beds: 40, available: 8 },
  { id: "2", name: "Neurology", head: "Dr. David Garcia", doctors: 9, patients: 54, beds: 30, available: 12 },
  { id: "3", name: "Orthopedics", head: "Dr. Angela Lee", doctors: 8, patients: 43, beds: 25, available: 6 },
];

const loadDepartments = (): Department[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultDepartments;
    const parsed = JSON.parse(raw) as Department[];
    return Array.isArray(parsed) ? parsed : defaultDepartments;
  } catch {
    return defaultDepartments;
  }
};

const saveDepartments = (departments: Department[]) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(departments));
};

const Departments = () => {
  const [departments, setDepartments] = useState<Department[]>(loadDepartments);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    head: "",
    doctors: "0",
    patients: "0",
    beds: "0",
    available: "0",
  });

  const resetForm = () => {
    setForm({ name: "", head: "", doctors: "0", patients: "0", beds: "0", available: "0" });
  };

  const validate = () => {
    if (!form.name.trim() || !form.head.trim()) {
      toast({ title: "Missing fields", description: "Name and Head are required.", variant: "destructive" });
      return false;
    }
    if ([form.doctors, form.patients, form.beds, form.available].some((v) => Number.parseInt(v, 10) < 0 || Number.isNaN(Number.parseInt(v, 10)))) {
      toast({ title: "Invalid values", description: "Counts must be non-negative numbers.", variant: "destructive" });
      return false;
    }
    if (Number.parseInt(form.available, 10) > Number.parseInt(form.beds, 10)) {
      toast({ title: "Invalid beds", description: "Available beds cannot exceed total beds.", variant: "destructive" });
      return false;
    }
    return true;
  };

  const createDepartmentFromForm = (id: string): Department => ({
    id,
    name: form.name.trim(),
    head: form.head.trim(),
    doctors: Number.parseInt(form.doctors, 10),
    patients: Number.parseInt(form.patients, 10),
    beds: Number.parseInt(form.beds, 10),
    available: Number.parseInt(form.available, 10),
  });

  const handleAdd = () => {
    if (!validate()) return;
    const next = [{ ...createDepartmentFromForm(crypto.randomUUID()) }, ...departments];
    setDepartments(next);
    saveDepartments(next);
    setAddOpen(false);
    resetForm();
    toast({ title: "Department added", description: "Department has been created." });
  };

  const openEdit = (dept: Department) => {
    setEditingId(dept.id);
    setForm({
      name: dept.name,
      head: dept.head,
      doctors: String(dept.doctors),
      patients: String(dept.patients),
      beds: String(dept.beds),
      available: String(dept.available),
    });
    setEditOpen(true);
  };

  const handleEdit = () => {
    if (!editingId || !validate()) return;
    const next = departments.map((dept) => (dept.id === editingId ? createDepartmentFromForm(editingId) : dept));
    setDepartments(next);
    saveDepartments(next);
    setEditOpen(false);
    setEditingId(null);
    toast({ title: "Department updated", description: "Department details have been updated." });
  };

  const handleDelete = (id: string) => {
    const next = departments.filter((dept) => dept.id !== id);
    setDepartments(next);
    saveDepartments(next);
    toast({ title: "Department removed", description: "Department has been deleted." });
  };

  return (
    <DashboardLayout title="Departments" subtitle="Hospital department overview">
      <div className="space-y-4">
        <div className="flex justify-end">
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4 mr-2" />
                Add Department
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader><DialogTitle>Add New Department</DialogTitle></DialogHeader>
              <DepartmentForm form={form} setForm={setForm} />
              <DialogFooter className="gap-2">
                <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                <Button onClick={handleAdd}>Add Department</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader><DialogTitle>Edit Department</DialogTitle></DialogHeader>
            <DepartmentForm form={form} setForm={setForm} />
            <DialogFooter className="gap-2">
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <Button onClick={handleEdit}>Save Changes</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((dept) => (
            <Card key={dept.id} className="border-none shadow-sm hover:shadow-md transition-shadow">
              <CardContent className="p-5 space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-semibold text-foreground">{dept.name}</h3>
                    <p className="text-xs text-muted-foreground">{dept.head}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(dept)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDelete(dept.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                    <Badge variant="outline" className={dept.available > 5 ? "bg-success/10 text-success border-success/20" : "bg-warning/10 text-warning border-warning/20"}>
                      {dept.available} beds free
                    </Badge>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 pt-2 border-t">
                  <div className="flex flex-col items-center gap-1">
                    <Stethoscope className="h-4 w-4 text-muted-foreground" />
                    <span className="text-lg font-bold">{dept.doctors}</span>
                    <span className="text-xs text-muted-foreground">Doctors</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span className="text-lg font-bold">{dept.patients}</span>
                    <span className="text-xs text-muted-foreground">Patients</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <BedDouble className="h-4 w-4 text-muted-foreground" />
                    <span className="text-lg font-bold">{dept.beds}</span>
                    <span className="text-xs text-muted-foreground">Beds</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
};

const DepartmentForm = ({
  form,
  setForm,
}: {
  form: {
    name: string;
    head: string;
    doctors: string;
    patients: string;
    beds: string;
    available: string;
  };
  setForm: Dispatch<SetStateAction<{
    name: string;
    head: string;
    doctors: string;
    patients: string;
    beds: string;
    available: string;
  }>>;
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="dept-name">Department Name</Label>
      <Input id="dept-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
    </div>
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="dept-head">Department Head</Label>
      <Input id="dept-head" value={form.head} onChange={(e) => setForm((f) => ({ ...f, head: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="dept-doctors">Doctors</Label>
      <Input id="dept-doctors" type="number" min={0} value={form.doctors} onChange={(e) => setForm((f) => ({ ...f, doctors: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="dept-patients">Patients</Label>
      <Input id="dept-patients" type="number" min={0} value={form.patients} onChange={(e) => setForm((f) => ({ ...f, patients: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="dept-beds">Beds</Label>
      <Input id="dept-beds" type="number" min={0} value={form.beds} onChange={(e) => setForm((f) => ({ ...f, beds: e.target.value }))} />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="dept-available">Available Beds</Label>
      <Input id="dept-available" type="number" min={0} value={form.available} onChange={(e) => setForm((f) => ({ ...f, available: e.target.value }))} />
    </div>
  </div>
);

export default Departments;
