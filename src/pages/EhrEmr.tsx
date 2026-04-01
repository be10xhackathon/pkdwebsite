import { useEffect, useMemo, useRef, useState } from "react";
import { AppSidebar } from "@/components/AppSidebar";
import { DashboardLayout } from "@/components/DashboardLayout";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { apiGet, apiPost } from "@/lib/api";
import { formatDateDdMmYyyy } from "@/lib/datetime";
import { useToast } from "@/components/ui/use-toast";
import { Trash2 } from "lucide-react";

type PatientLite = {
  uhid: string;
  name: string;
  age?: number;
  gender?: string;
  mobile?: string;
  address?: string;
  location?: string;
};

type Encounter = {
  encounter_id: number;
  encounter_no: string;
  encounter_type: string;
  encounter_date: string;
  doctor_name?: string;
  chief_complaint?: string;
  diagnosis?: string;
  treatment_plan?: string;
  status?: string;
};

type DoctorOption = {
  id: number;
  name: string;
};

type EHRChart = {
  patient: PatientLite | null;
  encounters: Encounter[];
  vitals: any[];
  diagnoses: any[];
  medications: any[];
  allergies: any[];
  notes: any[];
  documents: any[];
};

const EHR_UPLOAD_PATH = "/public_html/pkdnursing/uploads/ehr/";

const getCurrentDateTimeLocal = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
};

const emptyChart: EHRChart = {
  patient: null,
  encounters: [],
  vitals: [],
  diagnoses: [],
  medications: [],
  allergies: [],
  notes: [],
  documents: [],
};

const EhrEmr = () => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [patientLookup, setPatientLookup] = useState("");
  const [selectedPatientCode, setSelectedPatientCode] = useState("");
  const [chart, setChart] = useState<EHRChart>(emptyChart);
  const [selectedEncounterId, setSelectedEncounterId] = useState<string>("");

  const [encounterForm, setEncounterForm] = useState({
    encounter_type: "IPD",
    encounter_date: getCurrentDateTimeLocal(),
    doctor_name: "",
    chief_complaint: "",
    diagnosis: "",
    treatment_plan: "",
    status: "Open",
  });
  const [vitalsForm, setVitalsForm] = useState({
    recorded_at: "",
    temperature: "",
    pulse: "",
    respiratory_rate: "",
    systolic_bp: "",
    diastolic_bp: "",
    spo2: "",
    weight_kg: "",
    height_cm: "",
    notes: "",
  });
  const [diagnosisForm, setDiagnosisForm] = useState({
    icd_code: "",
    diagnosis_text: "",
    diagnosis_type: "Provisional",
    is_primary: false,
  });
  const [medForm, setMedForm] = useState({
    medication_name: "",
    dosage: "",
    frequency: "",
    duration: "",
    route: "",
    start_date: "",
    end_date: "",
    instructions: "",
    status: "Active",
  });
  const [allergyForm, setAllergyForm] = useState({
    allergen: "",
    reaction_text: "",
    severity: "Mild",
    status: "Active",
  });
  const [noteForm, setNoteForm] = useState({
    note_type: "Progress",
    note_text: "",
  });
  const [docForm, setDocForm] = useState({
    title: "",
    doc_type: "General",
    file_name: "",
    file_url: EHR_UPLOAD_PATH,
  });
  const [selectedUploadFile, setSelectedUploadFile] = useState<File | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const patientLookupRef = useRef<HTMLInputElement | null>(null);

  const loggedInUser =
    (typeof window !== "undefined" ? ((window as any).LoggedInUser as string | undefined) : undefined) ||
    (typeof window !== "undefined" ? sessionStorage.getItem("pkd_auth_user") || "" : "") ||
    "admin";

  const encounterOptions = useMemo(
    () => chart.encounters.map((e) => ({ id: String(e.encounter_id), label: `${e.encounter_no} - ${e.encounter_type}` })),
    [chart.encounters]
  );

  const toDateTimeLocal = (value?: string) => {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const normalized = raw.replace(" ", "T");
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) {
      return normalized.length >= 16 ? normalized.slice(0, 16) : "";
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${y}-${m}-${day}T${hh}:${mm}`;
  };

  const resolvePatientCode = (value: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return "";
    const codeMatch = trimmed.match(/\b(?:PKD|PT)-\d+\b/i);
    if (codeMatch) return codeMatch[0].toUpperCase();
    const dashParts = trimmed.split(" - ");
    if (dashParts.length > 1) {
      const candidate = dashParts[dashParts.length - 1].trim();
      if (candidate) return candidate;
    }
    const byCode = patients.find((p) => p.uhid.toUpperCase() === trimmed.toUpperCase());
    if (byCode) return byCode.uhid;
    const byName = patients.find((p) => p.name.toUpperCase() === trimmed.toUpperCase());
    if (byName) return byName.uhid;
    return trimmed;
  };

  const loadPatients = async () => {
    try {
      const rows = await apiGet<any[]>("/patients?limit=2000");
      setPatients(Array.isArray(rows) ? rows : []);
    } catch (e: any) {
      toast({ title: "Failed to load patients", description: e?.message || "Unknown error", variant: "destructive" });
    }
  };

  const loadDoctors = async () => {
    try {
      const rows = await apiGet<Array<{ id?: number | string; name?: string }>>("/doctors");
      const sorted = (Array.isArray(rows) ? rows : [])
        .map((r) => ({
          id: Number(r?.id ?? 0),
          name: String(r?.name ?? "").trim(),
        }))
        .filter((r) => r.name.length > 0)
        .sort((a, b) => a.id - b.id);
      setDoctors(sorted);
      if (!encounterForm.doctor_name && sorted.length > 0) {
        setEncounterForm((prev) => ({ ...prev, doctor_name: sorted[0].name }));
      }
    } catch {
      setDoctors([]);
    }
  };

  const loadChart = async (patientCode: string) => {
    if (!patientCode) {
      setChart(emptyChart);
      setSelectedEncounterId("");
      return;
    }
    setLoading(true);
    try {
      const data = await apiGet<EHRChart>(`/ehr?uhid=${encodeURIComponent(patientCode)}`);
      setChart({
        patient: data?.patient || null,
        encounters: Array.isArray(data?.encounters) ? data.encounters : [],
        vitals: Array.isArray(data?.vitals) ? data.vitals : [],
        diagnoses: Array.isArray(data?.diagnoses) ? data.diagnoses : [],
        medications: Array.isArray(data?.medications) ? data.medications : [],
        allergies: Array.isArray(data?.allergies) ? data.allergies : [],
        notes: Array.isArray(data?.notes) ? data.notes : [],
        documents: Array.isArray(data?.documents) ? data.documents : [],
      });
      const first = data?.encounters?.[0];
      setSelectedEncounterId(first ? String(first.encounter_id) : "");
    } catch (e: any) {
      setChart(emptyChart);
      setSelectedEncounterId("");
      toast({ title: "Failed to load EHR chart", description: e?.message || "Unknown error", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPatients();
    void loadDoctors();
  }, []);

  useEffect(() => {
    patientLookupRef.current?.focus();
  }, []);

  useEffect(() => {
    void loadChart(selectedPatientCode);
  }, [selectedPatientCode]);

  const submitAction = async (action: string, payload: Record<string, unknown>, successMessage: string) => {
    const resolvedCode = resolvePatientCode(selectedPatientCode || patientLookup);
    if (!resolvedCode) {
      toast({ title: "Select patient", description: "Choose a patient first.", variant: "destructive" });
      return;
    }
    try {
      await apiPost("/ehr", {
        action,
        uhid: resolvedCode,
        patient_code: resolvedCode,
        encounter_id: selectedEncounterId ? Number(selectedEncounterId) : null,
        performed_by: loggedInUser,
        ...payload,
      });
      toast({ title: "Saved", description: successMessage });
      setSelectedPatientCode(resolvedCode);
      await loadChart(resolvedCode);
    } catch (e: any) {
      toast({ title: "Save failed", description: e?.message || "Unknown error", variant: "destructive" });
    }
  };

  const uploadDocument = async () => {
    const resolvedCode = resolvePatientCode(selectedPatientCode || patientLookup);
    if (!resolvedCode) {
      toast({ title: "Select patient", description: "Choose a patient first.", variant: "destructive" });
      return;
    }
    const fileFromInput = uploadInputRef.current?.files?.[0] || null;
    const fileToUpload = selectedUploadFile || fileFromInput;
    if (!fileToUpload) {
      toast({ title: "Select file", description: "Choose a file to upload.", variant: "destructive" });
      return;
    }

    const baseUrl = import.meta.env.BASE_URL || "/";
    const uploadUrl = `${baseUrl}api/ehr-upload.php`;
    const formData = new FormData();
    formData.append("uhid", resolvedCode);
    formData.append("patient_code", resolvedCode);
    if (selectedEncounterId) formData.append("encounter_id", selectedEncounterId);
    formData.append("title", docForm.title || fileToUpload.name);
    formData.append("doc_type", docForm.doc_type || "General");
    formData.append("performed_by", loggedInUser);
    formData.append("file", fileToUpload);

    try {
      const response = await fetch(uploadUrl, {
        method: "POST",
        body: formData,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || `Upload failed with status ${response.status}`);
      }

      setDocForm({
        title: "",
        doc_type: "General",
        file_name: "",
        file_url: EHR_UPLOAD_PATH,
      });
      setSelectedUploadFile(null);
      if (uploadInputRef.current) {
        uploadInputRef.current.value = "";
      }
      setSelectedPatientCode(resolvedCode);
      toast({ title: "Uploaded", description: "EHR document uploaded and saved." });
      await loadChart(resolvedCode);
    } catch (e: any) {
      toast({ title: "Upload failed", description: e?.message || "Unknown error", variant: "destructive" });
    }
  };

  const deleteDocument = async (documentId: number) => {
    const resolvedCode = resolvePatientCode(selectedPatientCode || patientLookup);
    if (!resolvedCode) {
      toast({ title: "Select patient", description: "Choose a patient first.", variant: "destructive" });
      return;
    }
    const ok = window.confirm("Delete this document record?");
    if (!ok) return;

    try {
      await apiPost("/ehr", {
        action: "delete_document",
        uhid: resolvedCode,
        patient_code: resolvedCode,
        document_id: documentId,
        performed_by: loggedInUser,
      });
      toast({ title: "Deleted", description: "Document deleted successfully." });
      await loadChart(resolvedCode);
    } catch (e: any) {
      toast({ title: "Delete failed", description: e?.message || "Unknown error", variant: "destructive" });
    }
  };

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />
        <SidebarInset className="flex-1">
          <DashboardLayout title="EHR/EMR" subtitle="Electronic Health Records / Electronic Medical Records">
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Patient Chart Selection</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-2 md:col-span-2">
                    <Label>Patient (UHID)</Label>
                    <Input
                      ref={patientLookupRef}
                      value={patientLookup}
                      onChange={(e) => {
                        const v = e.target.value;
                        setPatientLookup(v);
                        const code = resolvePatientCode(v);
                        if (code) setSelectedPatientCode(code);
                      }}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => setSelectedPatientCode(resolvePatientCode(patientLookup))}
                      list="ehr-patient-options"
                      placeholder="Type patient name or code"
                    />
                    <datalist id="ehr-patient-options">
                      {patients.map((p) => (
                        <option key={p.uhid} value={`${p.name} - ${p.uhid}`} />
                      ))}
                    </datalist>
                  </div>
                  <div className="space-y-2">
                    <Label>Selected UHID</Label>
                    <Input value={selectedPatientCode} readOnly disabled className="bg-muted" />
                  </div>

                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Encounters</p>
                    <p className="text-2xl font-bold">{chart.encounters.length}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Active Medications</p>
                    <p className="text-2xl font-bold">{chart.medications.filter((m) => String(m.status || "").toLowerCase() === "active").length}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Allergies</p>
                    <p className="text-2xl font-bold">{chart.allergies.length}</p>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>Patient Summary</CardTitle>
                    <Badge variant="secondary">{loading ? "Loading..." : "Live DB"}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-2 md:grid-cols-3">
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Name</p>
                    <p className="font-medium">{chart.patient?.name || "—"}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Age / Gender</p>
                    <p className="font-medium">{chart.patient ? `${chart.patient.age ?? "-"} / ${chart.patient.gender ?? "-"}` : "—"}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Mobile</p>
                    <p className="font-medium">{chart.patient?.mobile || "—"}</p>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>EHR/EMR Workflow Console</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Link to Encounter (optional for some entries)</Label>
                      <select
                        className="w-full rounded-md border px-3 py-2 text-sm bg-background"
                        value={selectedEncounterId}
                        onChange={(e) => setSelectedEncounterId(e.target.value)}
                      >
                        <option value="">No encounter selected</option>
                        {encounterOptions.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="rounded-md border p-3">
                      <p className="text-xs text-muted-foreground">Logged In User</p>
                      <p className="font-medium">{loggedInUser}</p>
                    </div>
                  </div>
                  <Separator />

                  <Tabs defaultValue="encounter">
                    <TabsList className="grid w-full grid-cols-7 bg-green-100">
                      <TabsTrigger value="encounter">Encounter</TabsTrigger>
                      <TabsTrigger value="vitals">Vitals</TabsTrigger>
                      <TabsTrigger value="diagnosis">Diagnosis</TabsTrigger>
                      <TabsTrigger value="medication">Medication</TabsTrigger>
                      <TabsTrigger value="allergy">Allergy</TabsTrigger>
                      <TabsTrigger value="notes">Notes</TabsTrigger>
                      <TabsTrigger value="documents">Documents</TabsTrigger>
                    </TabsList>

                    <TabsContent value="encounter" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1">
                          <Label>Type</Label>
                          <select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={encounterForm.encounter_type} onChange={(e) => setEncounterForm((p) => ({ ...p, encounter_type: e.target.value }))}>
                            <option>OPD</option>
                            <option>IPD</option>
                            <option>ER</option>
                            <option>Teleconsult</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label>Date/Time</Label>
                          <Input type="datetime-local" value={encounterForm.encounter_date} onChange={(e) => setEncounterForm((p) => ({ ...p, encounter_date: e.target.value }))} />
                        </div>
                        <div className="space-y-1 md:col-span-2">
                          <Label>Doctor</Label>
                          <select
                            className="w-full rounded-md border px-3 py-2 text-sm bg-background"
                            value={encounterForm.doctor_name}
                            onChange={(e) => setEncounterForm((p) => ({ ...p, doctor_name: e.target.value }))}
                          >
                            <option value="">Select doctor</option>
                            {doctors.map((doc) => (
                              <option key={`${doc.id}-${doc.name}`} value={doc.name}>
                                {doc.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1 md:col-span-2">
                          <Label>Chief Complaint</Label>
                          <Textarea value={encounterForm.chief_complaint} onChange={(e) => setEncounterForm((p) => ({ ...p, chief_complaint: e.target.value }))} />
                        </div>
                        <div className="space-y-1 md:col-span-1">
                          <Label>Diagnosis</Label>
                          <Input value={encounterForm.diagnosis} onChange={(e) => setEncounterForm((p) => ({ ...p, diagnosis: e.target.value }))} />
                        </div>
                        <div className="space-y-1 md:col-span-1">
                          <Label>Status</Label>
                          <select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={encounterForm.status} onChange={(e) => setEncounterForm((p) => ({ ...p, status: e.target.value }))}>
                            <option>Open</option>
                            <option>Closed</option>
                          </select>
                        </div>
                        <div className="space-y-1 md:col-span-4">
                          <Label>Treatment Plan</Label>
                          <Textarea value={encounterForm.treatment_plan} onChange={(e) => setEncounterForm((p) => ({ ...p, treatment_plan: e.target.value }))} />
                        </div>
                      </div>
                      <Button
                        onClick={() =>
                          void submitAction(
                            "create_encounter",
                            encounterForm,
                            "Encounter saved."
                          )
                        }
                      >
                        Save Encounter
                      </Button>
                      <div className="rounded-md border p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-sm font-medium">ehr_encounters</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (selectedPatientCode) void loadChart(selectedPatientCode);
                            }}
                          >
                            Refresh
                          </Button>
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Encounter No</TableHead>
                              <TableHead>Type</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead>Doctor</TableHead>
                              <TableHead>Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {chart.encounters.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5}>No encounter records found.</TableCell>
                              </TableRow>
                            ) : (
                              chart.encounters.map((e) => (
                                <TableRow
                                  key={e.encounter_id}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setSelectedEncounterId(String(e.encounter_id));
                                    setEncounterForm((prev) => ({
                                      ...prev,
                                      encounter_type: e.encounter_type || "OPD",
                                      encounter_date: toDateTimeLocal(e.encounter_date),
                                      doctor_name: e.doctor_name || "",
                                      chief_complaint: e.chief_complaint || "",
                                      diagnosis: e.diagnosis || "",
                                      treatment_plan: e.treatment_plan || "",
                                      status: e.status || "Open",
                                    }));
                                  }}
                                >
                                  <TableCell>{e.encounter_no}</TableCell>
                                  <TableCell>{e.encounter_type}</TableCell>
                                  <TableCell>{formatDateDdMmYyyy(e.encounter_date)}</TableCell>
                                  <TableCell>{e.doctor_name || "—"}</TableCell>
                                  <TableCell>{e.status || "—"}</TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </TabsContent>

                    <TabsContent value="vitals" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-5">
                        {[
                          ["Temperature", "temperature"],
                          ["Pulse", "pulse"],
                          ["Respiratory Rate", "respiratory_rate"],
                          ["Systolic BP", "systolic_bp"],
                          ["Diastolic BP", "diastolic_bp"],
                          ["SpO2", "spo2"],
                          ["Weight (kg)", "weight_kg"],
                          ["Height (cm)", "height_cm"],
                        ].map(([label, key]) => (
                          <div key={key} className="space-y-1">
                            <Label>{label}</Label>
                            <Input value={(vitalsForm as any)[key]} onChange={(e) => setVitalsForm((p: any) => ({ ...p, [key]: e.target.value }))} />
                          </div>
                        ))}
                        <div className="space-y-1 md:col-span-5">
                          <Label>Notes</Label>
                          <Textarea value={vitalsForm.notes} onChange={(e) => setVitalsForm((p) => ({ ...p, notes: e.target.value }))} />
                        </div>
                      </div>
                      <Button onClick={() => void submitAction("create_vital", vitalsForm, "Vitals saved.")}>Save Vitals</Button>
                      <div className="rounded-md border p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-sm font-medium">ehr_vitals</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (selectedPatientCode) void loadChart(selectedPatientCode);
                            }}
                          >
                            Refresh
                          </Button>
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Recorded At</TableHead>
                              <TableHead>Temp</TableHead>
                              <TableHead>Pulse</TableHead>
                              <TableHead>BP</TableHead>
                              <TableHead>SpO2</TableHead>
                              <TableHead>Weight</TableHead>
                              <TableHead>Height</TableHead>
                              <TableHead>BMI</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {chart.vitals.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={8}>No vital records found.</TableCell>
                              </TableRow>
                            ) : (
                              chart.vitals.map((v: any) => (
                                <TableRow
                                  key={String(v.vital_id)}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setSelectedEncounterId(v.encounter_id ? String(v.encounter_id) : "");
                                    setVitalsForm({
                                      recorded_at: String(v.recorded_at || ""),
                                      temperature: String(v.temperature ?? ""),
                                      pulse: String(v.pulse ?? ""),
                                      respiratory_rate: String(v.respiratory_rate ?? ""),
                                      systolic_bp: String(v.systolic_bp ?? ""),
                                      diastolic_bp: String(v.diastolic_bp ?? ""),
                                      spo2: String(v.spo2 ?? ""),
                                      weight_kg: String(v.weight_kg ?? ""),
                                      height_cm: String(v.height_cm ?? ""),
                                      notes: String(v.notes ?? ""),
                                    });
                                  }}
                                >
                                  <TableCell>{v.recorded_at || "—"}</TableCell>
                                  <TableCell>{v.temperature ?? "—"}</TableCell>
                                  <TableCell>{v.pulse ?? "—"}</TableCell>
                                  <TableCell>
                                    {v.systolic_bp || v.diastolic_bp
                                      ? `${v.systolic_bp ?? "-"} / ${v.diastolic_bp ?? "-"}`
                                      : "—"}
                                  </TableCell>
                                  <TableCell>{v.spo2 ?? "—"}</TableCell>
                                  <TableCell>{v.weight_kg ?? "—"}</TableCell>
                                  <TableCell>{v.height_cm ?? "—"}</TableCell>
                                  <TableCell>{v.bmi ?? "—"}</TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </TabsContent>

                    <TabsContent value="diagnosis" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1"><Label>ICD Code</Label><Input value={diagnosisForm.icd_code} onChange={(e) => setDiagnosisForm((p) => ({ ...p, icd_code: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Type</Label><select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={diagnosisForm.diagnosis_type} onChange={(e) => setDiagnosisForm((p) => ({ ...p, diagnosis_type: e.target.value }))}><option>Provisional</option><option>Final</option></select></div>
                        <div className="space-y-1"><Label>Primary</Label><select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={diagnosisForm.is_primary ? "Yes" : "No"} onChange={(e) => setDiagnosisForm((p) => ({ ...p, is_primary: e.target.value === "Yes" }))}><option>No</option><option>Yes</option></select></div>
                        <div className="space-y-1 md:col-span-4"><Label>Diagnosis</Label><Textarea value={diagnosisForm.diagnosis_text} onChange={(e) => setDiagnosisForm((p) => ({ ...p, diagnosis_text: e.target.value }))} /></div>
                      </div>
                      <Button onClick={() => void submitAction("create_diagnosis", diagnosisForm, "Diagnosis saved.")}>Save Diagnosis</Button>
                      <div className="rounded-md border p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-sm font-medium">ehr_diagnosis</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (selectedPatientCode) void loadChart(selectedPatientCode);
                            }}
                          >
                            Refresh
                          </Button>
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Noted At</TableHead>
                              <TableHead>ICD</TableHead>
                              <TableHead>Type</TableHead>
                              <TableHead>Primary</TableHead>
                              <TableHead>Diagnosis</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {chart.diagnoses.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5}>No diagnosis records found.</TableCell>
                              </TableRow>
                            ) : (
                              chart.diagnoses.map((d: any) => (
                                <TableRow
                                  key={String(d.diagnosis_id)}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setSelectedEncounterId(d.encounter_id ? String(d.encounter_id) : "");
                                    setDiagnosisForm({
                                      icd_code: String(d.icd_code || ""),
                                      diagnosis_text: String(d.diagnosis_text || ""),
                                      diagnosis_type: String(d.diagnosis_type || "Provisional"),
                                      is_primary: Number(d.is_primary || 0) === 1,
                                    });
                                  }}
                                >
                                  <TableCell>{d.noted_at || "—"}</TableCell>
                                  <TableCell>{d.icd_code || "—"}</TableCell>
                                  <TableCell>{d.diagnosis_type || "—"}</TableCell>
                                  <TableCell>{Number(d.is_primary || 0) === 1 ? "Yes" : "No"}</TableCell>
                                  <TableCell>{d.diagnosis_text || "—"}</TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </TabsContent>

                    <TabsContent value="medication" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1 md:col-span-2"><Label>Medication</Label><Input value={medForm.medication_name} onChange={(e) => setMedForm((p) => ({ ...p, medication_name: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Dosage</Label><Input value={medForm.dosage} onChange={(e) => setMedForm((p) => ({ ...p, dosage: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Frequency</Label><Input value={medForm.frequency} onChange={(e) => setMedForm((p) => ({ ...p, frequency: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Duration</Label><Input value={medForm.duration} onChange={(e) => setMedForm((p) => ({ ...p, duration: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Route</Label><Input value={medForm.route} onChange={(e) => setMedForm((p) => ({ ...p, route: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Start Date</Label><Input type="date" value={medForm.start_date} onChange={(e) => setMedForm((p) => ({ ...p, start_date: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>End Date</Label><Input type="date" value={medForm.end_date} onChange={(e) => setMedForm((p) => ({ ...p, end_date: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Status</Label><select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={medForm.status} onChange={(e) => setMedForm((p) => ({ ...p, status: e.target.value }))}><option>Active</option><option>Stopped</option><option>Completed</option></select></div>
                        <div className="space-y-1 md:col-span-4"><Label>Instructions</Label><Textarea value={medForm.instructions} onChange={(e) => setMedForm((p) => ({ ...p, instructions: e.target.value }))} /></div>
                      </div>
                      <Button onClick={() => void submitAction("create_medication", medForm, "Medication saved.")}>Save Medication</Button>
                      <div className="rounded-md border p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-sm font-medium">ehr_medication</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (selectedPatientCode) void loadChart(selectedPatientCode);
                            }}
                          >
                            Refresh
                          </Button>
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Medication</TableHead>
                              <TableHead>Dosage</TableHead>
                              <TableHead>Frequency</TableHead>
                              <TableHead>Duration</TableHead>
                              <TableHead>Route</TableHead>
                              <TableHead>Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {chart.medications.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={6}>No medication records found.</TableCell>
                              </TableRow>
                            ) : (
                              chart.medications.map((m: any) => (
                                <TableRow
                                  key={String(m.medication_id)}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setSelectedEncounterId(m.encounter_id ? String(m.encounter_id) : "");
                                    setMedForm({
                                      medication_name: String(m.medication_name || ""),
                                      dosage: String(m.dosage || ""),
                                      frequency: String(m.frequency || ""),
                                      duration: String(m.duration || ""),
                                      route: String(m.route || ""),
                                      start_date: String(m.start_date || ""),
                                      end_date: String(m.end_date || ""),
                                      instructions: String(m.instructions || ""),
                                      status: String(m.status || "Active"),
                                    });
                                  }}
                                >
                                  <TableCell>{m.medication_name || "—"}</TableCell>
                                  <TableCell>{m.dosage || "—"}</TableCell>
                                  <TableCell>{m.frequency || "—"}</TableCell>
                                  <TableCell>{m.duration || "—"}</TableCell>
                                  <TableCell>{m.route || "—"}</TableCell>
                                  <TableCell>{m.status || "—"}</TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </TabsContent>

                    <TabsContent value="allergy" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1"><Label>Allergen</Label><Input value={allergyForm.allergen} onChange={(e) => setAllergyForm((p) => ({ ...p, allergen: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Reaction</Label><Input value={allergyForm.reaction_text} onChange={(e) => setAllergyForm((p) => ({ ...p, reaction_text: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Severity</Label><select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={allergyForm.severity} onChange={(e) => setAllergyForm((p) => ({ ...p, severity: e.target.value }))}><option>Mild</option><option>Moderate</option><option>Severe</option></select></div>
                        <div className="space-y-1"><Label>Status</Label><select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={allergyForm.status} onChange={(e) => setAllergyForm((p) => ({ ...p, status: e.target.value }))}><option>Active</option><option>Resolved</option></select></div>
                      </div>
                      <Button onClick={() => void submitAction("create_allergy", allergyForm, "Allergy saved.")}>Save Allergy</Button>
                      <div className="rounded-md border p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-sm font-medium">ehr_allergies</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (selectedPatientCode) void loadChart(selectedPatientCode);
                            }}
                          >
                            Refresh
                          </Button>
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Allergen</TableHead>
                              <TableHead>Reaction</TableHead>
                              <TableHead>Severity</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead>Recorded At</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {chart.allergies.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5}>No allergy records found.</TableCell>
                              </TableRow>
                            ) : (
                              chart.allergies.map((a: any) => (
                                <TableRow
                                  key={String(a.allergy_id)}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setAllergyForm({
                                      allergen: String(a.allergen || ""),
                                      reaction_text: String(a.reaction_text || ""),
                                      severity: String(a.severity || "Mild"),
                                      status: String(a.status || "Active"),
                                    });
                                  }}
                                >
                                  <TableCell>{a.allergen || "—"}</TableCell>
                                  <TableCell>{a.reaction_text || "—"}</TableCell>
                                  <TableCell>{a.severity || "—"}</TableCell>
                                  <TableCell>{a.status || "—"}</TableCell>
                                  <TableCell>{a.recorded_at || "—"}</TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </TabsContent>

                    <TabsContent value="notes" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1"><Label>Note Type</Label><select className="w-full rounded-md border px-3 py-2 text-sm bg-background" value={noteForm.note_type} onChange={(e) => setNoteForm((p) => ({ ...p, note_type: e.target.value }))}><option>Progress</option><option>Nursing</option><option>Procedure</option><option>Discharge</option></select></div>
                        <div className="space-y-1 md:col-span-4"><Label>Note</Label><Textarea value={noteForm.note_text} onChange={(e) => setNoteForm((p) => ({ ...p, note_text: e.target.value }))} /></div>
                      </div>
                      <Button onClick={() => void submitAction("create_note", noteForm, "Clinical note saved.")}>Save Note</Button>
                      <div className="rounded-md border p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <p className="text-sm font-medium">ehr_clinical_notes</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (selectedPatientCode) void loadChart(selectedPatientCode);
                            }}
                          >
                            Refresh
                          </Button>
                        </div>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Noted At</TableHead>
                              <TableHead>Type</TableHead>
                              <TableHead>Note</TableHead>
                              <TableHead>Noted By</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {chart.notes.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={4}>No clinical notes found.</TableCell>
                              </TableRow>
                            ) : (
                              chart.notes.map((n: any) => (
                                <TableRow
                                  key={String(n.note_id)}
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setSelectedEncounterId(n.encounter_id ? String(n.encounter_id) : "");
                                    setNoteForm({
                                      note_type: String(n.note_type || "Progress"),
                                      note_text: String(n.note_text || ""),
                                    });
                                  }}
                                >
                                  <TableCell>{n.noted_at || "—"}</TableCell>
                                  <TableCell>{n.note_type || "—"}</TableCell>
                                  <TableCell>{n.note_text || "—"}</TableCell>
                                  <TableCell>{n.noted_by || "—"}</TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </TabsContent>

                    <TabsContent value="documents" className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1 md:col-span-2"><Label>Title</Label><Input value={docForm.title} onChange={(e) => setDocForm((p) => ({ ...p, title: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>Document Type</Label><Input value={docForm.doc_type} onChange={(e) => setDocForm((p) => ({ ...p, doc_type: e.target.value }))} /></div>
                        <div className="space-y-1"><Label>File Name</Label><Input value={docForm.file_name} onChange={(e) => setDocForm((p) => ({ ...p, file_name: e.target.value }))} /></div>
                        <div className="space-y-1 md:col-span-4">
                          <Label>File URL / Reference</Label>
                          <Input value={EHR_UPLOAD_PATH} readOnly disabled className="bg-muted" />
                        </div>
                        <div className="space-y-1 md:col-span-4">
                          <Label>Choose File (In-App Upload)</Label>
                          <Input
                            ref={uploadInputRef}
                            type="file"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              setSelectedUploadFile(file);
                              if (file) {
                                setDocForm((p) => ({
                                  ...p,
                                  file_name: file.name,
                                  title: p.title || file.name.replace(/\.[^.]+$/, ""),
                                }));
                              }
                            }}
                            accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.csv,.doc,.docx,.xls,.xlsx"
                          />
                          <p className="text-xs text-muted-foreground">
                            {selectedUploadFile ? `Selected: ${selectedUploadFile.name}` : "No file selected"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="secondary" onClick={() => void uploadDocument()}>
                          Upload & Save Document
                        </Button>
                      </div>
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Recent Encounter History</CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Encounter No</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Doctor</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {chart.encounters.length === 0 ? (
                        <TableRow><TableCell colSpan={5}>No encounters found.</TableCell></TableRow>
                      ) : (
                        chart.encounters.map((e) => (
                          <TableRow key={e.encounter_id}>
                            <TableCell>{e.encounter_no}</TableCell>
                            <TableCell>{e.encounter_type}</TableCell>
                            <TableCell>{formatDateDdMmYyyy(e.encounter_date)}</TableCell>
                            <TableCell>{e.doctor_name || "—"}</TableCell>
                            <TableCell>{e.status || "—"}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>
                    {`Documents List: ${
                      chart.patient?.uhid
                        ? `${chart.patient.uhid}-${chart.patient?.name || ""}`
                        : "—"
                    }`}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>File Name</TableHead>
                        <TableHead>Uploaded At</TableHead>
                        <TableHead>Uploaded By</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {chart.documents.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6}>No documents found.</TableCell>
                        </TableRow>
                      ) : (
                        chart.documents.map((d: any) => {
                          const url = String(d.file_url || "").trim();
                          const hasUrl = url.length > 0;
                          const openUrl =
                            url.startsWith("http://") || url.startsWith("https://")
                              ? url
                              : `${import.meta.env.BASE_URL}${String(url).replace(/^\/+/, "")}`;
                          const downloadUrl = `${import.meta.env.BASE_URL}api/ehr-download.php?document_id=${encodeURIComponent(
                            String(d.document_id)
                          )}`;
                          return (
                            <TableRow key={String(d.document_id)}>
                              <TableCell>{d.title || "—"}</TableCell>
                              <TableCell>{d.doc_type || "—"}</TableCell>
                              <TableCell>{d.file_name || "—"}</TableCell>
                              <TableCell>{d.uploaded_at || "—"}</TableCell>
                              <TableCell>{d.uploaded_by || "—"}</TableCell>
                              <TableCell>
                                {hasUrl ? (
                                  <div className="flex items-center gap-3">
                                    <a
                                      href={openUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-primary underline"
                                    >
                                      Open
                                    </a>
                                    <a
                                      href={downloadUrl}
                                      download={d.file_name || undefined}
                                      className="text-primary underline"
                                    >
                                      Download
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void deleteDocument(Number(d.document_id))}
                                      className="text-destructive"
                                      title="Delete document"
                                      aria-label="Delete document"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-3">
                                    <span className="text-muted-foreground">No file URL</span>
                                    <button
                                      type="button"
                                      onClick={() => void deleteDocument(Number(d.document_id))}
                                      className="text-destructive"
                                      title="Delete document"
                                      aria-label="Delete document"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>
          </DashboardLayout>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
};

export default EhrEmr;
