import { useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Plus, Filter } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const patients = [
  { id: "PT-2847", name: "Sarah Johnson", age: 45, gender: "Female", phone: "(555) 123-4567", dept: "Cardiology", status: "Admitted", date: "2026-03-06", initials: "SJ" },
  { id: "PT-2846", name: "Michael Chen", age: 32, gender: "Male", phone: "(555) 234-5678", dept: "Orthopedics", status: "Outpatient", date: "2026-03-06", initials: "MC" },
  { id: "PT-2845", name: "Emily Davis", age: 28, gender: "Female", phone: "(555) 345-6789", dept: "Neurology", status: "Discharged", date: "2026-03-05", initials: "ED" },
  { id: "PT-2844", name: "James Wilson", age: 67, gender: "Male", phone: "(555) 456-7890", dept: "Pediatrics", status: "Admitted", date: "2026-03-05", initials: "JW" },
  { id: "PT-2843", name: "Maria Garcia", age: 54, gender: "Female", phone: "(555) 567-8901", dept: "Oncology", status: "Outpatient", date: "2026-03-04", initials: "MG" },
  { id: "PT-2842", name: "Thomas Lee", age: 39, gender: "Male", phone: "(555) 678-9012", dept: "Dermatology", status: "Discharged", date: "2026-03-04", initials: "TL" },
  { id: "PT-2841", name: "Anna Martinez", age: 51, gender: "Female", phone: "(555) 789-0123", dept: "Cardiology", status: "Admitted", date: "2026-03-03", initials: "AM" },
  { id: "PT-2840", name: "Robert Brown", age: 73, gender: "Male", phone: "(555) 890-1234", dept: "Pulmonology", status: "Admitted", date: "2026-03-03", initials: "RB" },
];

const statusColor = (status: string) => {
  switch (status) {
    case "Admitted": return "bg-info/10 text-info border-info/20";
    case "Outpatient": return "bg-success/10 text-success border-success/20";
    case "Discharged": return "bg-muted text-muted-foreground border-border";
    default: return "";
  }
};

const Patients = () => {
  const [search, setSearch] = useState("");
  const filtered = patients.filter((p) => {
    const q = search.toLowerCase();
    return p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.dept.toLowerCase().includes(q) || p.status.toLowerCase().includes(q);
  });

  return (
    <DashboardLayout title="Patients" subtitle="Manage patient records">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search patients..." className="pl-9 w-full sm:w-72 bg-card border-border" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm">
              <Filter className="mr-2 h-4 w-4" /> Filter
            </Button>
            <Button size="sm">
              <Plus className="mr-2 h-4 w-4" /> Add Patient
            </Button>
          </div>
        </div>

        <Card className="border-none shadow-sm">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead>Patient</TableHead>
                  <TableHead>ID</TableHead>
                  <TableHead className="hidden md:table-cell">Age/Gender</TableHead>
                  <TableHead className="hidden lg:table-cell">Phone</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {patients.map((patient) => (
                  <TableRow key={patient.id} className="hover:bg-muted/30 cursor-pointer">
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
                    <TableCell className="text-muted-foreground text-sm">{patient.id}</TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{patient.age} / {patient.gender}</TableCell>
                    <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">{patient.phone}</TableCell>
                    <TableCell className="text-sm">{patient.dept}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`text-xs ${statusColor(patient.status)}`}>
                        {patient.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{patient.date}</TableCell>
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

export default Patients;
