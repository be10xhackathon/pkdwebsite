import { DashboardLayout } from "@/components/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Users, BedDouble, Stethoscope } from "lucide-react";

const departments = [
  { name: "Cardiology", head: "Dr. Sarah Smith", doctors: 12, patients: 87, beds: 40, available: 8 },
  { name: "Neurology", head: "Dr. David Garcia", doctors: 9, patients: 54, beds: 30, available: 12 },
  { name: "Orthopedics", head: "Dr. Angela Lee", doctors: 8, patients: 43, beds: 25, available: 6 },
  { name: "Oncology", head: "Dr. Maria Jones", doctors: 10, patients: 61, beds: 35, available: 4 },
  { name: "Pediatrics", head: "Dr. James Kim", doctors: 11, patients: 72, beds: 30, available: 10 },
  { name: "Dermatology", head: "Dr. Raj Patel", doctors: 6, patients: 38, beds: 15, available: 7 },
  { name: "Pulmonology", head: "Dr. Lisa Chen", doctors: 7, patients: 46, beds: 20, available: 5 },
  { name: "Surgery", head: "Dr. Robert Adams", doctors: 14, patients: 33, beds: 20, available: 3 },
];

const Departments = () => (
  <DashboardLayout title="Departments" subtitle="Hospital department overview">
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {departments.map((dept) => (
        <Card key={dept.name} className="border-none shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-semibold text-foreground">{dept.name}</h3>
                <p className="text-xs text-muted-foreground">{dept.head}</p>
              </div>
              <Badge variant="outline" className={dept.available > 5 ? "bg-success/10 text-success border-success/20" : "bg-warning/10 text-warning border-warning/20"}>
                {dept.available} beds free
              </Badge>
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
  </DashboardLayout>
);

export default Departments;
