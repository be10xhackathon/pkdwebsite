export const PATIENTS_STORAGE_KEY = "pkd_patients_v1";
export const IPD_STORAGE_KEY = "pkd_ipd_v1";
export const OPD_STORAGE_KEY = "pkd_opd_v1";

export interface PatientRecord {
  id?: string;
  patientId?: string;
  patientCode?: string;
}

export interface AdmissionRecord {
  patient_id: string;
}

const loadJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const saveJson = (key: string, value: unknown) => {
  localStorage.setItem(key, JSON.stringify(value));
};

export const ensurePatientIds = <T extends PatientRecord>(patients: T[]): T[] =>
  patients.map((p) => ({
    ...p,
    patientId: (p.patientId || p.patientCode || "").trim(),
  }));

export const pruneAdmissionsByPatientIds = <T extends AdmissionRecord>(
  records: T[],
  validPatientIds: Set<string>
): T[] => records.filter((r) => validPatientIds.has((r.patient_id || "").trim()));

export const syncIpdOpdWithPatients = (patientsInput: PatientRecord[]) => {
  const patients = ensurePatientIds(patientsInput);
  const validIds = new Set(patients.map((p) => (p.patientId || "").trim()).filter(Boolean));

  const ipd = loadJson<AdmissionRecord[]>(IPD_STORAGE_KEY, []);
  const opd = loadJson<AdmissionRecord[]>(OPD_STORAGE_KEY, []);

  const nextIpd = pruneAdmissionsByPatientIds(ipd, validIds);
  const nextOpd = pruneAdmissionsByPatientIds(opd, validIds);

  saveJson(PATIENTS_STORAGE_KEY, patients);
  saveJson(IPD_STORAGE_KEY, nextIpd);
  saveJson(OPD_STORAGE_KEY, nextOpd);

  return {
    patients,
    ipdRemoved: ipd.length - nextIpd.length,
    opdRemoved: opd.length - nextOpd.length,
  };
};

