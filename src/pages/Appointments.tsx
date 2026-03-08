import { useState } from "react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Plus, Clock, User, Stethoscope } from "lucide-react";

const appointments = [
  { id: 1, patient: "Robert Brown", doctor: "Dr. Smith", dept: "Cardiology", date: "2026-03-07", time: "09:00 AM", type: "Check-up", status: "Confirmed" },
  { id: 2, patient: "Lisa Anderson", doctor: "Dr. Patel", dept: "Dermatology", date: "2026-03-07", time: "09:30 AM", type: "Follow-up", status: "Confirmed" },
  { id: 3, patient: "David Martinez", doctor: "Dr. Lee", dept: "Orthopedics", date: "2026-03-07", time: "10:00 AM", type: "Consultation", status: "Pending" },
  { id: 4, patient: "Jennifer Taylor", doctor: "Dr. Kim", dept: "Surgery", date: "2026-03-07", time: "10:30 AM", type: "Surgery Prep", status: "Confirmed" },
  { id: 5, patient: "William Thomas", doctor: "Dr. Jones", dept: "Cardiology", date: "2026-03-07", time: "11:00 AM", type: "Lab Review", status: "Pending" },
  { id: 6, patient: "Patricia White", doctor: "Dr. Garcia", dept: "Neurology", date: "2026-03-07", time: "11:30 AM", type: "Check-up", status: "Cancelled" },
  { id: 7, patient: "Christopher Harris", doctor: "Dr. Patel", dept: "Dermatology", date: "2026-03-07", time: "01:00 PM", type: "Follow-up", status: "Confirmed" },
  { id: 8, patient: "Susan Clark", doctor: "Dr. Smith", dept: "Cardiology", date: "2026-03-07", time: "02:00 PM", type: "Consultation", status: "Pending" },
];

const statusColor = (status: string) => {
  switch (status) {
    case "Confirmed": return "bg-success/10 text-success border-success/20";
    case "Pending": return "bg-warning/10 text-warning border-warning/20";
    case "Cancelled": return "bg-destructive/10 text-destructive border-destructive/20";
    default: return "";
  }
};

const Appointments = () => {
  const [search, setSearch] = useState("");
  const filtered = appointments.filter((a) => {
    const q = search.toLowerCase();
    return a.patient.toLowerCase().includes(q) || a.doctor.toLowerCase().includes(q) || a.dept.toLowerCase().includes(q) || a.type.toLowerCase().includes(q) || a.status.toLowerCase().includes(q);
  });

  return (
    <DashboardLayout title="Appointments" subtitle="Today's schedule — March 7, 2026">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search appointments..." className="pl-9 w-full sm:w-72 bg-card border-border" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button size="sm">
            <Plus className="mr-2 h-4 w-4" /> New Appointment
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {appointments.map((apt) => (
            <Card key={apt.id} className="border-none shadow-sm hover:shadow-md transition-shadow cursor-pointer">
              <CardContent className="p-5">
                <div className="flex justify-between items-start mb-3">
                  <Badge variant="outline" className={`text-xs ${statusColor(apt.status)}`}>
                    {apt.status}
                  </Badge>
                  <Badge variant="secondary" className="text-xs">{apt.type}</Badge>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">{apt.patient}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Stethoscope className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{apt.doctor} — {apt.dept}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{apt.time}</span>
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

export default Appointments;
