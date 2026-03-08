import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Plus, Mail, Phone, Star } from "lucide-react";

const doctors = [
  { name: "Dr. Sangamithra G", specialty: "MBBS, M.S, MCh., DrNB (Plastic Surgery)", dept: "Plastic Surgery", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "SG" },
  { name: "Dr. V.S. Jayalakshmi", specialty: "MD., DGO.", dept: "Obstetrics & Gynaecology", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "VJ" },
  { name: "Dr. Kousik", specialty: "MS., ENT.", dept: "ENT", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "DK" },
  { name: "Dr. Jayakumar", specialty: "MBBS.", dept: "General Medicine", phone: "", email: "", patients: 0, rating: 0, status: "Available", initials: "DJ" },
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
