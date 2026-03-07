import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Plus, Mail, Phone, Star } from "lucide-react";

const doctors = [
  { name: "Dr. Sarah Smith", specialty: "Cardiologist", dept: "Cardiology", phone: "(555) 111-2222", email: "smith@medcore.com", patients: 42, rating: 4.9, status: "Available", initials: "SS" },
  { name: "Dr. Raj Patel", specialty: "Dermatologist", dept: "Dermatology", phone: "(555) 222-3333", email: "patel@medcore.com", patients: 38, rating: 4.8, status: "In Surgery", initials: "RP" },
  { name: "Dr. Angela Lee", specialty: "Orthopedic Surgeon", dept: "Orthopedics", phone: "(555) 333-4444", email: "lee@medcore.com", patients: 35, rating: 4.7, status: "Available", initials: "AL" },
  { name: "Dr. James Kim", specialty: "General Surgeon", dept: "Surgery", phone: "(555) 444-5555", email: "kim@medcore.com", patients: 29, rating: 4.9, status: "On Leave", initials: "JK" },
  { name: "Dr. Maria Jones", specialty: "Cardiologist", dept: "Cardiology", phone: "(555) 555-6666", email: "jones@medcore.com", patients: 45, rating: 4.6, status: "Available", initials: "MJ" },
  { name: "Dr. David Garcia", specialty: "Neurologist", dept: "Neurology", phone: "(555) 666-7777", email: "garcia@medcore.com", patients: 31, rating: 4.8, status: "Available", initials: "DG" },
];

const statusColor = (status: string) => {
  switch (status) {
    case "Available": return "bg-success/10 text-success border-success/20";
    case "In Surgery": return "bg-warning/10 text-warning border-warning/20";
    case "On Leave": return "bg-muted text-muted-foreground border-border";
    default: return "";
  }
};

const Doctors = () => {
  return (
    <DashboardLayout title="Doctors" subtitle="Medical staff directory">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search doctors..." className="pl-9 w-full sm:w-72 bg-card border-border" />
          </div>
          <Button size="sm">
            <Plus className="mr-2 h-4 w-4" /> Add Doctor
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctors.map((doctor) => (
            <Card key={doctor.name} className="border-none shadow-sm hover:shadow-md transition-shadow">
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
                    <Phone className="h-3.5 w-3.5" /> {doctor.phone}
                  </div>
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5" /> {doctor.email}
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
