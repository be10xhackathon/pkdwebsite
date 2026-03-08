import { useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Plus, Mail, Phone, Star } from "lucide-react";
import { toast } from "@/hooks/use-toast";

interface Doctor {
  name: string;
  specialty: string;
  dept: string;
  phone: string;
  email: string;
  patients: number;
  rating: number;
  status: string;
  initials: string;
}

const initialDoctors: Doctor[] = [
  { name: "Dr. Sangamithra G", specialty: "MBBS, M.S, MCh., DrNB (Plastic Surgery)", dept: "Plastic Surgery", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "SG" },
  { name: "Dr. V.S. Jayalakshmi", specialty: "MD., DGO.", dept: "Obstetrics & Gynaecology", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "VJ" },
  { name: "Dr. Kousik", specialty: "MS., ENT.", dept: "ENT", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "DK" },
  { name: "Dr. Jayakumar", specialty: "MBBS.", dept: "General Medicine", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "DJ" },
];

const departments = [
  "General Medicine",
  "Plastic Surgery",
  "Obstetrics & Gynaecology",
  "ENT",
  "Cardiology",
  "Orthopedics",
  "Neurology",
  "Pediatrics",
  "Oncology",
  "Dermatology",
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

const Doctors = () => {
  const [doctors, setDoctors] = useState<Doctor[]>(initialDoctors);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", specialty: "", dept: "", phone: "", email: "" });

  const handleAdd = () => {
    const trimmedName = form.name.trim();
    const trimmedSpecialty = form.specialty.trim();
    if (!trimmedName || !trimmedSpecialty || !form.dept) {
      toast({ title: "Missing fields", description: "Please fill in Name, Qualification, and Department.", variant: "destructive" });
      return;
    }
    const fullName = trimmedName.startsWith("Dr.") ? trimmedName : `Dr. ${trimmedName}`;
    const newDoctor: Doctor = {
      name: fullName,
      specialty: trimmedSpecialty,
      dept: form.dept,
      phone: form.phone.trim(),
      email: form.email.trim(),
      patients: 0,
      rating: 0,
      status: "Available",
      initials: getInitials(fullName),
    };
    setDoctors((prev) => [...prev, newDoctor]);
    setForm({ name: "", specialty: "", dept: "", phone: "", email: "" });
    setOpen(false);
    toast({ title: "Doctor added", description: `${fullName} has been added successfully.` });
  };

  return (
    <DashboardLayout title="Doctors" subtitle="Medical staff directory">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search doctors..." className="pl-9 w-full sm:w-72 bg-card border-border" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="mr-2 h-4 w-4" /> Add Doctor
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Add New Doctor</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label htmlFor="doc-name">Name <span className="text-destructive">*</span></Label>
                  <Input id="doc-name" placeholder="e.g. Ramesh Kumar" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-spec">Qualification <span className="text-destructive">*</span></Label>
                  <Input id="doc-spec" placeholder="e.g. MBBS, MS" maxLength={150} value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Department <span className="text-destructive">*</span></Label>
                  <Select value={form.dept} onValueChange={(v) => setForm({ ...form, dept: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                    <SelectContent>
                      {departments.map((d) => (
                        <SelectItem key={d} value={d}>{d}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-phone">Phone</Label>
                    <Input id="doc-phone" placeholder="Phone number" maxLength={15} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="doc-email">Email</Label>
                    <Input id="doc-email" type="email" placeholder="Email address" maxLength={100} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </div>
                </div>
              </div>
              <DialogFooter className="gap-2">
                <DialogClose asChild>
                  <Button variant="outline">Cancel</Button>
                </DialogClose>
                <Button onClick={handleAdd}>Add Doctor</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctors.filter((d) => {
            const q = search.toLowerCase();
            return d.name.toLowerCase().includes(q) || d.specialty.toLowerCase().includes(q) || d.dept.toLowerCase().includes(q);
          }).map((doctor, idx) => (
            <Card key={`${doctor.name}-${idx}`} className="border-none shadow-sm hover:shadow-md transition-shadow">
              <CardContent className="p-5">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-12 w-12">
                      <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                        {doctor.initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="font-semibold text-sm">{doctor.name}</p>
                      <p className="text-xs text-muted-foreground">{doctor.specialty}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className={`text-xs ${statusColor(doctor.status)}`}>
                    {doctor.status}
                  </Badge>
                </div>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5" /> {doctor.phone || "—"}
                  </div>
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5" /> {doctor.email || "—"}
                  </div>
                </div>
                <div className="flex items-center justify-between mt-4 pt-3 border-t">
                  <span className="text-xs text-muted-foreground">{doctor.patients} patients</span>
                  <div className="flex items-center gap-1">
                    <Star className="h-3.5 w-3.5 fill-warning text-warning" />
                    <span className="text-xs font-medium">{doctor.rating}</span>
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

export default Doctors;
