import { DashboardLayout } from "@/components/DashboardLayout";
import { StatsCard } from "@/components/StatsCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Users, CalendarDays, Stethoscope, IndianRupee, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";

const stats = [
  { title: "Total Patients", value: "2,847", change: "+12% from last month", changeType: "positive" as const, icon: Users, iconBg: "bg-primary/10 text-primary" },
  { title: "Appointments Today", value: "48", change: "6 pending confirmation", changeType: "neutral" as const, icon: CalendarDays, iconBg: "bg-info/10 text-info" },
  { title: "Active Doctors", value: "124", change: "+3 new this month", changeType: "positive" as const, icon: Stethoscope, iconBg: "bg-success/10 text-success" },
  { title: "Revenue (MTD)", value: "₹284K", change: "+8.2% from last month", changeType: "positive" as const, icon: IndianRupee, iconBg: "bg-warning/10 text-warning" },
];

const recentPatients = [
  { name: "Sarah Johnson", id: "PT-2847", dept: "Cardiology", status: "Admitted", initials: "SJ" },
  { name: "Michael Chen", id: "PT-2846", dept: "Orthopedics", status: "Outpatient", initials: "MC" },
  { name: "Emily Davis", id: "PT-2845", dept: "Neurology", status: "Discharged", initials: "ED" },
  { name: "James Wilson", id: "PT-2844", dept: "Pediatrics", status: "Admitted", initials: "JW" },
  { name: "Maria Garcia", id: "PT-2843", dept: "Oncology", status: "Outpatient", initials: "MG" },
];

const upcomingAppointments = [
  { patient: "Robert Brown", doctor: "Dr. Smith", time: "09:00 AM", type: "Check-up" },
  { patient: "Lisa Anderson", doctor: "Dr. Patel", time: "09:30 AM", type: "Follow-up" },
  { patient: "David Martinez", doctor: "Dr. Lee", time: "10:00 AM", type: "Consultation" },
  { patient: "Jennifer Taylor", doctor: "Dr. Kim", time: "10:30 AM", type: "Surgery Prep" },
  { patient: "William Thomas", doctor: "Dr. Jones", time: "11:00 AM", type: "Lab Review" },
];

const statusColor = (status: string) => {
  switch (status) {
    case "Admitted": return "bg-info/10 text-info border-info/20";
    case "Outpatient": return "bg-success/10 text-success border-success/20";
    case "Discharged": return "bg-muted text-muted-foreground border-border";
    default: return "";
  }
};

const Index = () => {
  return (
    <DashboardLayout title="Dashboard" subtitle="Welcome back, Dr. Richards">
      <div className="space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map((stat) => (
            <StatsCard key={stat.title} {...stat} />
          ))}
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Recent Patients */}
          <Card className="border-none shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base font-semibold">Recent Patients</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/patients" className="text-xs text-primary">
                  View All <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {recentPatients.map((patient) => (
                <div key={patient.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                        {patient.initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-sm font-medium text-foreground">{patient.name}</p>
                      <p className="text-xs text-muted-foreground">{patient.id} · {patient.dept}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className={`text-xs ${statusColor(patient.status)}`}>
                    {patient.status}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Upcoming Appointments */}
          <Card className="border-none shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base font-semibold">Upcoming Appointments</CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/appointments" className="text-xs text-primary">
                  View All <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {upcomingAppointments.map((apt, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground text-xs font-bold">
                      {apt.time.split(":")[0]}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{apt.patient}</p>
                      <p className="text-xs text-muted-foreground">{apt.doctor} · {apt.time}</p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-xs">
                    {apt.type}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default Index;
