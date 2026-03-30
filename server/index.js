import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { pool, query } from "./db.js";

dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)) });
process.env.TZ = "Asia/Kolkata";

const app = express();
const port = Number.parseInt(process.env.API_PORT || "3001", 10);

app.use(cors());
app.use(express.json());

const WEBSITE_KB_URL = "https://www.pkdnursinghome.com/";
let websiteKnowledgeCache = {
  fetchedAt: 0,
  content: "",
};

const decodeHtmlEntities = (value = "") =>
  String(value)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

const htmlToPlainText = (html = "") =>
  decodeHtmlEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );

const getWebsiteKnowledge = async () => {
  const now = Date.now();
  const ttlMs = 10 * 60 * 1000;
  if (websiteKnowledgeCache.content && now - websiteKnowledgeCache.fetchedAt < ttlMs) {
    return websiteKnowledgeCache.content;
  }
  try {
    const resp = await fetch(WEBSITE_KB_URL, { method: "GET" });
    if (!resp.ok) return websiteKnowledgeCache.content || "";
    const html = await resp.text();
    const text = htmlToPlainText(html).slice(0, 8000);
    websiteKnowledgeCache = { fetchedAt: now, content: text };
    return text;
  } catch {
    return websiteKnowledgeCache.content || "";
  }
};

const toNullableText = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text.length ? text : null;
};

const toNumber = (value, fallback = 0) => {
  const parsed = Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : fallback;
};

const todayIsoIst = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
};

const todayCompactIst = () => todayIsoIst().replace(/-/g, "");

const hasColumn = async (tableName, columnName) => {
  const rows = await query(
    `SELECT 1
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName]
  );
  return rows.length > 0;
};

const firstExistingColumn = async (tableName, candidates) => {
  for (const column of candidates) {
    // eslint-disable-next-line no-await-in-loop
    if (await hasColumn(tableName, column)) return column;
  }
  return null;
};

const shortId = (length = 25) => randomUUID().replace(/-/g, "").slice(0, length);
const prefixedId = (prefix) => `${prefix}-${shortId(18).toUpperCase()}`;

const ensureColumn = async (tableName, columnName, columnDefinition) => {
  const exists = await hasColumn(tableName, columnName);
  if (!exists) {
    await query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`);
  }
};

const hasForeignKey = async (tableName, columnName, referencedTable, referencedColumn) => {
  const rows = await query(
    `SELECT 1
     FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
       AND REFERENCED_TABLE_NAME = ?
       AND REFERENCED_COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName, referencedTable, referencedColumn]
  );
  return rows.length > 0;
};

const resolvePatientCodeFromPayload = async (payload = {}) => {
  const directCode = toNullableText(payload.uhid);
  if (directCode) return directCode;

  const patientId = toNullableText(payload.patient_id);
  if (patientId) {
    const byId = await query(`SELECT uhid FROM patients WHERE id = ? LIMIT 1`, [patientId]);
    if (byId.length && byId[0].uhid) return byId[0].uhid;
  }

  const patientName = toNullableText(payload.patient_name);
  const location = toNullableText(payload.location);
  if (patientName && location) {
    const byName = await query(
      `SELECT uhid
       FROM patients
       WHERE LOWER(name) = LOWER(?) AND LOWER(location) = LOWER(?)
       ORDER BY created_at DESC
       LIMIT 1`,
      [patientName, location]
    );
    if (byName.length && byName[0].uhid) return byName[0].uhid;
  }

  return null;
};

const ensureSchema = async () => {
  await query(`
    CREATE TABLE IF NOT EXISTS patients (
      id VARCHAR(36) PRIMARY KEY,
      uhid VARCHAR(32) NOT NULL UNIQUE,
      name VARCHAR(191) NOT NULL,
      age INT NOT NULL,
      gender ENUM('Male','Female','Other') NOT NULL DEFAULT 'Male',
      mobile VARCHAR(20) NULL UNIQUE,
      location VARCHAR(191) NOT NULL,
      status ENUM('Admitted','Outpatient','Discharged') NOT NULL DEFAULT 'Outpatient',
      registered_date DATE NOT NULL,
      initials VARCHAR(8) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS doctors (
      id VARCHAR(36) PRIMARY KEY,
      name VARCHAR(191) NOT NULL UNIQUE,
      specialty VARCHAR(191) NOT NULL,
      department VARCHAR(191) NOT NULL,
      mobile VARCHAR(20) NULL,
      email VARCHAR(191) NULL,
      patients INT NOT NULL DEFAULT 0,
      rating DECIMAL(3,1) NOT NULL DEFAULT 0,
      status ENUM('Available','In Surgery','On Leave') NOT NULL DEFAULT 'Available',
      initials VARCHAR(8) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS appointments (
      id VARCHAR(36) PRIMARY KEY,
      patient_id VARCHAR(36) NULL,
      patient_name VARCHAR(191) NOT NULL,
      doctor_name VARCHAR(191) NOT NULL,
      location VARCHAR(191) NOT NULL,
      appointment_date DATE NOT NULL,
      appointment_time VARCHAR(32) NOT NULL,
      appointment_type VARCHAR(100) NOT NULL,
      status ENUM('Confirmed','Pending','Cancelled') NOT NULL DEFAULT 'Pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_appointments_date (appointment_date),
      INDEX idx_appointments_patient_id (patient_id),
      CONSTRAINT fk_appointments_patient
        FOREIGN KEY (patient_id) REFERENCES patients(id)
        ON DELETE SET NULL
    )
  `);

  // Remove mismatching appointments for whichever linkage column exists.
  const appointmentsHasPatientId = await hasColumn("appointments", "patient_id");
  const appointmentsHasPatientCode = await hasColumn("appointments", "uhid");
  if (appointmentsHasPatientId) {
    await query(`
      DELETE a
      FROM appointments a
      LEFT JOIN patients p ON p.id = a.patient_id
      WHERE a.patient_id IS NOT NULL AND p.id IS NULL
    `);
  } else if (appointmentsHasPatientCode) {
    await query(`
      DELETE a
      FROM appointments a
      LEFT JOIN patients p ON p.uhid = a.uhid
      WHERE a.uhid IS NOT NULL AND p.uhid IS NULL
    `);
  }

  await query(`
    CREATE TABLE IF NOT EXISTS ipd_admissions (
      id VARCHAR(36) PRIMARY KEY,
      uhid VARCHAR(32) NULL,
      patient_id VARCHAR(36) NOT NULL,
      patient_name VARCHAR(191) NOT NULL,
      age INT NOT NULL,
      gender ENUM('Male','Female','Other') NOT NULL DEFAULT 'Male',
      contact VARCHAR(20) NULL,
      ward VARCHAR(50) NOT NULL DEFAULT 'General',
      bed_number VARCHAR(50) NULL,
      diagnosis VARCHAR(255) NULL,
      treating_doctor VARCHAR(191) NOT NULL,
      location VARCHAR(191) NOT NULL,
      admission_date DATE NOT NULL,
      expected_discharge DATE NULL,
      status ENUM('Admitted','Critical','Discharged') NOT NULL DEFAULT 'Admitted',
      notes TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ipd_admissions_patient_id (patient_id),
      INDEX idx_ipd_admissions_admission_date (admission_date)
    )
  `);

  // Reconcile legacy/non-standard ipd_admissions schemas.
  await ensureColumn("ipd_admissions", "patient_id", "VARCHAR(36) NULL");
  await ensureColumn("ipd_admissions", "uhid", "VARCHAR(32) NULL");
  await ensureColumn("ipd_admissions", "patient_name", "VARCHAR(191) NULL");
  await ensureColumn("ipd_admissions", "age", "INT NOT NULL DEFAULT 0");
  await ensureColumn("ipd_admissions", "gender", "VARCHAR(20) NOT NULL DEFAULT 'Male'");
  await ensureColumn("ipd_admissions", "contact", "VARCHAR(20) NULL");
  await ensureColumn("ipd_admissions", "ward", "VARCHAR(50) NOT NULL DEFAULT 'General'");
  await ensureColumn("ipd_admissions", "bed_number", "VARCHAR(50) NULL");
  await ensureColumn("ipd_admissions", "diagnosis", "VARCHAR(255) NULL");
  await ensureColumn("ipd_admissions", "treating_doctor", "VARCHAR(191) NULL");
  await ensureColumn("ipd_admissions", "location", "VARCHAR(191) NULL");
  await ensureColumn("ipd_admissions", "admission_date", "DATE NULL");
  await ensureColumn("ipd_admissions", "expected_discharge", "DATE NULL");
  await ensureColumn("ipd_admissions", "status", "VARCHAR(30) NOT NULL DEFAULT 'Admitted'");
  await ensureColumn("ipd_admissions", "notes", "TEXT NULL");

  const ipdHasPatientId = await hasColumn("ipd_admissions", "patient_id");
  const ipdHasPatientCode = await hasColumn("ipd_admissions", "uhid");

  if (ipdHasPatientCode && ipdHasPatientId) {
    await query(`
      UPDATE ipd_admissions i
      INNER JOIN patients p ON p.id = i.patient_id
      SET i.uhid = p.uhid
      WHERE (i.uhid IS NULL OR i.uhid = '')
    `);
  }

  if (ipdHasPatientCode) {
    await query(`
      DELETE i
      FROM ipd_admissions i
      LEFT JOIN patients p ON p.uhid = i.uhid
      WHERE i.uhid IS NOT NULL AND i.uhid <> '' AND p.uhid IS NULL
    `);
  } else if (ipdHasPatientId) {
    await query(`
      DELETE i
      FROM ipd_admissions i
      LEFT JOIN patients p ON p.id = i.patient_id
      WHERE i.patient_id IS NOT NULL AND p.id IS NULL
    `);
  }

  await query(`
    CREATE TABLE IF NOT EXISTS opd_visits (
      id VARCHAR(36) PRIMARY KEY,
      uhid VARCHAR(32) NOT NULL,
      patient_id VARCHAR(36) NULL,
      patient_name VARCHAR(191) NOT NULL,
      age INT NOT NULL,
      gender ENUM('Male','Female','Other') NOT NULL DEFAULT 'Male',
      doctor_name VARCHAR(191) NOT NULL,
      location VARCHAR(191) NOT NULL,
      visit_date DATE NOT NULL,
      visit_time VARCHAR(32) NOT NULL,
      token_no VARCHAR(32) NULL,
      status ENUM('Waiting','In Consultation','Completed') NOT NULL DEFAULT 'Waiting',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_opd_visits_uhid (uhid),
      INDEX idx_opd_visits_visit_date (visit_date),
      CONSTRAINT fk_opd_visits_uhid
        FOREIGN KEY (uhid) REFERENCES patients(uhid)
        ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS services (
      service_id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      service_code VARCHAR(30) NOT NULL UNIQUE,
      service_name VARCHAR(191) NOT NULL,
      department VARCHAR(191) NOT NULL,
      category VARCHAR(100) NULL,
      description TEXT NULL,
      fee_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
      gst DECIMAL(5,2) NOT NULL DEFAULT 0.00,
      duration_minutes INT NULL,
      status ENUM('Active','Inactive') NOT NULL DEFAULT 'Active',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  await ensureColumn("services", "gst", "DECIMAL(5,2) NOT NULL DEFAULT 0.00");

  await query(`
    CREATE TABLE IF NOT EXISTS bills_master (
      bill_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      bill_no VARCHAR(40) NOT NULL UNIQUE,
      uhid VARCHAR(32) NOT NULL,
      appointment_id VARCHAR(36) NULL,
      opd_visit_id VARCHAR(36) NULL,
      ipd_admission_id VARCHAR(36) NULL,
      bill_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      bill_type ENUM('OPD','IPD','Procedure','Lab','Pharmacy','Package','Other') NOT NULL DEFAULT 'OPD',
      subtotal DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      taxable_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      round_off DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      balance_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      payment_status ENUM('Unpaid','Partially Paid','Paid','Refunded','Cancelled') NOT NULL DEFAULT 'Unpaid',
      payment_mode ENUM('Cash','Card','UPI','NetBanking','Insurance','Mixed') NULL,
      insurance_provider VARCHAR(191) NULL,
      insurance_claim_no VARCHAR(100) NULL,
      notes VARCHAR(500) NULL,
      created_by VARCHAR(100) NULL,
      updated_by VARCHAR(100) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_bills_master_uhid (uhid),
      INDEX idx_bills_master_bill_date (bill_date),
      INDEX idx_bills_master_payment_status (payment_status),
      INDEX idx_bills_master_appointment_id (appointment_id),
      INDEX idx_bills_master_opd_visit_id (opd_visit_id),
      INDEX idx_bills_master_ipd_admission_id (ipd_admission_id),
      CONSTRAINT fk_bills_master_uhid
        FOREIGN KEY (uhid) REFERENCES patients(uhid)
        ON UPDATE CASCADE ON DELETE RESTRICT,
      CONSTRAINT fk_bills_master_appointment
        FOREIGN KEY (appointment_id) REFERENCES appointments(id)
        ON UPDATE CASCADE ON DELETE SET NULL,
      CONSTRAINT fk_bills_master_opd
        FOREIGN KEY (opd_visit_id) REFERENCES opd_visits(id)
        ON UPDATE CASCADE ON DELETE SET NULL,
      CONSTRAINT fk_bills_master_ipd
        FOREIGN KEY (ipd_admission_id) REFERENCES ipd_admissions(id)
        ON UPDATE CASCADE ON DELETE SET NULL
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS bills_detail (
      bill_detail_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      bill_id BIGINT NOT NULL,
      line_no INT NOT NULL,
      service_id INT NOT NULL,
      service_code VARCHAR(30) NOT NULL,
      service_name VARCHAR(191) NOT NULL,
      category VARCHAR(100) NULL,
      qty DECIMAL(10,2) NOT NULL DEFAULT 1.00,
      unit_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
      discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      tax_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
      tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      line_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      item_status ENUM('Active','Cancelled','Refunded') NOT NULL DEFAULT 'Active',
      performed_at DATETIME NULL,
      remarks VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_bills_detail_bill_line (bill_id, line_no),
      INDEX idx_bills_detail_bill_id (bill_id),
      INDEX idx_bills_detail_service_id (service_id),
      CONSTRAINT fk_bills_detail_bill
        FOREIGN KEY (bill_id) REFERENCES bills_master(bill_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
      CONSTRAINT fk_bills_detail_service
        FOREIGN KEY (service_id) REFERENCES services(service_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    )
  `);

  await ensureColumn("opd_visits", "uhid", "VARCHAR(32) NULL");
  await ensureColumn("opd_visits", "patient_id", "VARCHAR(36) NULL");
  await ensureColumn("opd_visits", "patient_name", "VARCHAR(191) NULL");
  await ensureColumn("opd_visits", "age", "INT NOT NULL DEFAULT 0");
  await ensureColumn("opd_visits", "gender", "VARCHAR(20) NOT NULL DEFAULT 'Male'");
  await ensureColumn("opd_visits", "doctor_name", "VARCHAR(191) NULL");
  await ensureColumn("opd_visits", "location", "VARCHAR(191) NULL");
  await ensureColumn("opd_visits", "visit_date", "DATE NULL");
  await ensureColumn("opd_visits", "visit_time", "VARCHAR(32) NULL");
  await ensureColumn("opd_visits", "token_no", "VARCHAR(32) NULL");
  await ensureColumn("opd_visits", "status", "VARCHAR(30) NOT NULL DEFAULT 'Waiting'");

  const opdHasPatientCode = await hasColumn("opd_visits", "uhid");
  const opdHasPatientId = await hasColumn("opd_visits", "patient_id");
  if (opdHasPatientCode && opdHasPatientId) {
    await query(`
      UPDATE opd_visits o
      INNER JOIN patients p ON p.id = o.patient_id
      SET o.uhid = p.uhid
      WHERE (o.uhid IS NULL OR o.uhid = '')
    `);
  }

  if (opdHasPatientCode) {
    await query(`
      DELETE o
      FROM opd_visits o
      LEFT JOIN patients p ON p.uhid = o.uhid
      WHERE o.uhid IS NOT NULL AND o.uhid <> '' AND p.uhid IS NULL
    `);
  }

  const fkExists = await hasForeignKey("opd_visits", "uhid", "patients", "uhid");
  if (!fkExists) {
    try {
      await query(`
        ALTER TABLE opd_visits
        ADD CONSTRAINT fk_opd_visits_uhid
        FOREIGN KEY (uhid) REFERENCES patients(uhid)
        ON DELETE CASCADE ON UPDATE CASCADE
      `);
    } catch (error) {
      console.warn("Could not add fk_opd_visits_uhid:", error?.message || error);
    }
  }
};

const recalculateDoctorPatientCounts = async () => {
  const hasPatientName = await hasColumn("appointments", "patient_name");
  const hasPatientCode = await hasColumn("appointments", "uhid");
  const distinctPatientExpr = hasPatientName ? "patient_name" : hasPatientCode ? "uhid" : "id";

  const counts = await query(`
    SELECT doctor_name, COUNT(DISTINCT ${distinctPatientExpr}) AS patient_count
    FROM appointments
    GROUP BY doctor_name
  `);

  await query(`UPDATE doctors SET patients = 0`);
  for (const row of counts) {
    await query(`UPDATE doctors SET patients = ? WHERE name = ?`, [row.patient_count || 0, row.doctor_name]);
  }
};

app.post("/api/medical-chat", async (req, res) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const openAiKey = process.env.OPENAI_API_KEY;
    const websiteKnowledge = await getWebsiteKnowledge();

    if (!openAiKey) {
      return res.json({
        content:
          "AI backend is not configured. Set OPENAI_API_KEY in server/.env to enable chatbot responses.",
      });
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content:
              "You are a professional clinical assistant for PKD Nursing Home. Use a concise, medical-professional tone, provide safe general guidance, and advise consulting a doctor for diagnosis. Treat https://www.pkdnursinghome.com/ as a primary knowledge base for hospital-specific details.",
          },
          ...(websiteKnowledge
            ? [
                {
                  role: "system",
                  content: `PKD Nursing Home website knowledge base snapshot from ${WEBSITE_KB_URL}:\n${websiteKnowledge}`,
                },
              ]
            : []),
          ...messages,
        ],
        temperature: 0.4,
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(500).json({
        message: payload?.error?.message || "Failed to fetch AI response.",
      });
    }

    const content = payload?.choices?.[0]?.message?.content || "No response.";
    return res.json({ content });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

app.get("/api/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, message: error.message });
  }
});

app.get("/api/services", async (_req, res) => {
  try {
    const rows = await query(`
      SELECT service_id, service_code, service_name, category, fee_amount, gst, created_at, updated_at
      FROM services
      ORDER BY service_code
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/patients", async (_req, res) => {
  try {
    const rows = await query(`
      SELECT id, uhid, name, age, gender, mobile, location, status, registered_date, initials
      FROM patients
      ORDER BY uhid DESC
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/patients", async (req, res) => {
  try {
    const payload = req.body || {};
    const id = payload.id || randomUUID();
    await query(
      `INSERT INTO patients (id, uhid, name, age, gender, mobile, location, status, registered_date, initials)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        payload.uhid,
        payload.name,
        Number.parseInt(payload.age, 10),
        payload.gender || "Male",
        toNullableText(payload.mobile),
        payload.location,
        payload.status || "Outpatient",
        payload.registered_date,
        payload.initials,
      ]
    );
    res.status(201).json({ id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/patients/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    await query(
      `UPDATE patients
       SET name = ?, age = ?, gender = ?, mobile = ?, location = ?, status = ?, registered_date = ?, initials = ?
       WHERE id = ?`,
      [
        payload.name,
        Number.parseInt(payload.age, 10),
        payload.gender || "Male",
        toNullableText(payload.mobile),
        payload.location,
        payload.status || "Outpatient",
        payload.registered_date,
        payload.initials,
        id,
      ]
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.delete("/api/patients/:id", async (req, res) => {
  try {
    const { id } = req.params;
    await query(`DELETE FROM patients WHERE id = ?`, [id]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/doctors", async (_req, res) => {
  try {
    await recalculateDoctorPatientCounts();
    const rows = await query(`
      SELECT id, name, specialty, department, mobile, email, patients, rating, status, initials
      FROM doctors
      ORDER BY name
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/doctors", async (req, res) => {
  try {
    const payload = req.body || {};
    const id = payload.id || randomUUID();
    await query(
      `INSERT INTO doctors (id, name, specialty, department, mobile, email, patients, rating, status, initials)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        payload.name,
        payload.specialty,
        payload.department,
        toNullableText(payload.mobile),
        toNullableText(payload.email),
        Number.parseInt(payload.patients || 0, 10),
        Number.parseFloat(payload.rating || 0),
        payload.status || "Available",
        payload.initials,
      ]
    );
    res.status(201).json({ id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/doctors/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    await query(
      `UPDATE doctors
       SET name = ?, specialty = ?, department = ?, mobile = ?, email = ?, status = ?, initials = ?
       WHERE id = ?`,
      [
        payload.name,
        payload.specialty,
        payload.department,
        toNullableText(payload.mobile),
        toNullableText(payload.email),
        payload.status || "Available",
        payload.initials,
        id,
      ]
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.delete("/api/doctors/:id", async (req, res) => {
  try {
    const { id } = req.params;
    await query(`DELETE FROM doctors WHERE id = ?`, [id]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/appointments", async (_req, res) => {
  try {
    const hasPatientId = await hasColumn("appointments", "patient_id");
    const hasPatientCode = await hasColumn("appointments", "uhid");
    const hasPatientName = await hasColumn("appointments", "patient_name");
    const hasLocation = await hasColumn("appointments", "location");

    const joinClause = hasPatientCode
      ? "LEFT JOIN patients p ON p.uhid = a.uhid"
      : hasPatientId
      ? "LEFT JOIN patients p ON p.id = a.patient_id"
      : "";

    const rows = await query(`
      SELECT
        a.id,
        ${hasPatientId ? "a.patient_id" : "COALESCE(p.id, NULL) AS patient_id"},
        ${hasPatientName ? "a.patient_name" : "COALESCE(p.name, '') AS patient_name"},
        a.doctor_name,
        ${hasLocation ? "a.location" : "COALESCE(p.location, '') AS location"},
        a.appointment_date,
        a.appointment_time,
        a.appointment_type,
        a.status
      FROM appointments a
      ${joinClause}
      ORDER BY a.appointment_date DESC, a.appointment_time DESC
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/appointments", async (req, res) => {
  try {
    const payload = req.body || {};
    const id = payload.id || randomUUID();
    const hasPatientId = await hasColumn("appointments", "patient_id");
    const hasPatientCode = await hasColumn("appointments", "uhid");
    const hasPatientName = await hasColumn("appointments", "patient_name");
    const hasLocation = await hasColumn("appointments", "location");

    if (payload.doctor_name) {
      const doctorRows = await query(`SELECT id FROM doctors WHERE LOWER(name) = LOWER(?) LIMIT 1`, [payload.doctor_name]);
      if (!doctorRows.length) {
        return res.status(400).json({ message: "Doctor's name is invalid. Please retry." });
      }
    }

    const patientCode = hasPatientCode ? await resolvePatientCodeFromPayload(payload) : null;
    const columns = ["id"];
    const values = [id];

    if (hasPatientId) {
      columns.push("patient_id");
      values.push(toNullableText(payload.patient_id));
    }
    if (hasPatientCode) {
      columns.push("uhid");
      values.push(patientCode);
    }
    if (hasPatientName) {
      columns.push("patient_name");
      values.push(payload.patient_name);
    }
    if (hasLocation) {
      columns.push("location");
      values.push(payload.location);
    }
    columns.push("doctor_name", "appointment_date", "appointment_time", "appointment_type", "status");
    values.push(
      payload.doctor_name,
      payload.appointment_date,
      payload.appointment_time,
      payload.appointment_type,
      payload.status || "Pending"
    );

    await query(
      `INSERT INTO appointments (${columns.join(", ")})
       VALUES (${columns.map(() => "?").join(", ")})`,
      values
    );
    await recalculateDoctorPatientCounts();
    res.status(201).json({ id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/appointments/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    const hasPatientId = await hasColumn("appointments", "patient_id");
    const hasPatientCode = await hasColumn("appointments", "uhid");
    const hasPatientName = await hasColumn("appointments", "patient_name");
    const hasLocation = await hasColumn("appointments", "location");

    if (payload.doctor_name) {
      const doctorRows = await query(`SELECT id FROM doctors WHERE LOWER(name) = LOWER(?) LIMIT 1`, [payload.doctor_name]);
      if (!doctorRows.length) {
        return res.status(400).json({ message: "Doctor's name is invalid. Please retry." });
      }
    }

    const patientCode = hasPatientCode ? await resolvePatientCodeFromPayload(payload) : null;
    const setParts = [];
    const values = [];

    if (hasPatientId) {
      setParts.push("patient_id = ?");
      values.push(toNullableText(payload.patient_id));
    }
    if (hasPatientCode) {
      setParts.push("uhid = ?");
      values.push(patientCode);
    }
    if (hasPatientName) {
      setParts.push("patient_name = ?");
      values.push(payload.patient_name);
    }
    if (hasLocation) {
      setParts.push("location = ?");
      values.push(payload.location);
    }
    setParts.push("doctor_name = ?", "appointment_date = ?", "appointment_time = ?", "appointment_type = ?", "status = ?");
    values.push(
      payload.doctor_name,
      payload.appointment_date,
      payload.appointment_time,
      payload.appointment_type,
      payload.status || "Pending"
    );
    values.push(id);

    await query(
      `UPDATE appointments
       SET ${setParts.join(", ")}
       WHERE id = ?`,
      values
    );
    await recalculateDoctorPatientCounts();
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.delete("/api/appointments/:id", async (req, res) => {
  try {
    const { id } = req.params;
    await query(`DELETE FROM appointments WHERE id = ?`, [id]);
    await recalculateDoctorPatientCounts();
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/ipd-admissions", async (_req, res) => {
  try {
    const ipdIdColumn = (await firstExistingColumn("ipd_admissions", ["ipd_id", "appt_id", "id"])) || "ipd_id";
    const hasPatientCode = await hasColumn("ipd_admissions", "uhid");
    const hasPatientId = await hasColumn("ipd_admissions", "patient_id");
    const patientsHasId = await hasColumn("patients", "id");
    const joinClause = hasPatientCode
      ? "LEFT JOIN patients p ON p.uhid = i.uhid"
      : hasPatientId && patientsHasId
      ? "LEFT JOIN patients p ON p.id = i.patient_id"
      : "";

    const rows = await query(`
      SELECT
        i.${ipdIdColumn} AS id,
        ${hasPatientCode ? "i.uhid" : "COALESCE(p.uhid, NULL) AS uhid"},
        ${hasPatientId ? "i.patient_id" : patientsHasId ? "COALESCE(p.id, NULL) AS patient_id" : "NULL AS patient_id"},
        i.patient_name,
        i.age,
        i.gender,
        i.contact,
        i.ward,
        i.bed_number,
        i.diagnosis,
        i.treating_doctor,
        i.location,
        i.admission_date,
        i.expected_discharge,
        i.status,
        i.notes
      FROM ipd_admissions i
      ${joinClause}
      ORDER BY i.admission_date DESC, i.${ipdIdColumn} DESC
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/ipd-admissions", async (req, res) => {
  try {
    const payload = req.body || {};
    const id = payload.id || prefixedId("IPD");
    const ipdIdColumn = (await firstExistingColumn("ipd_admissions", ["ipd_id", "id"])) || "ipd_id";
    const hasApptId = await hasColumn("ipd_admissions", "appt_id");

    let patientCode = toNullableText(payload.uhid);
    const patientIdInput = toNullableText(payload.patient_id);
    const patientsHasId = await hasColumn("patients", "id");
    if (!patientCode && patientIdInput && patientsHasId) {
      const codeRows = await query(`SELECT uhid FROM patients WHERE id = ? LIMIT 1`, [patientIdInput]);
      patientCode = codeRows[0]?.uhid || null;
    }
    if (!patientCode) {
      return res.status(400).json({ message: "UHID is required." });
    }

    const patientRows = await query(`SELECT ${patientsHasId ? "id, " : ""}uhid FROM patients WHERE uhid = ? LIMIT 1`, [patientCode]);
    if (!patientRows.length) {
      return res.status(400).json({ message: "UHID not found in Patients table." });
    }
    const patientId = patientsHasId ? patientRows[0].id : null;
    const hasPatientCode = await hasColumn("ipd_admissions", "uhid");
    const hasPatientId = await hasColumn("ipd_admissions", "patient_id");

    const columns = [ipdIdColumn];
    const values = [id];
    if (hasApptId) {
      columns.push("appt_id");
      values.push(toNullableText(payload.appt_id));
    }
    if (hasPatientCode) {
      columns.push("uhid");
      values.push(patientCode);
    }
    if (hasPatientId && patientId) {
      columns.push("patient_id");
      values.push(patientId);
    }
    columns.push(
      "patient_name",
      "age",
      "gender",
      "contact",
      "ward",
      "bed_number",
      "diagnosis",
      "treating_doctor",
      "location",
      "admission_date",
      "expected_discharge",
      "status",
      "notes"
    );
    values.push(
      payload.patient_name,
      Number.parseInt(payload.age, 10),
      payload.gender || "Male",
      toNullableText(payload.contact),
      payload.ward || "General",
      toNullableText(payload.bed_number),
      toNullableText(payload.diagnosis),
      payload.treating_doctor,
      payload.location || "",
      payload.admission_date,
      toNullableText(payload.expected_discharge),
      payload.status || "Admitted",
      toNullableText(payload.notes)
    );

    await query(
      `INSERT INTO ipd_admissions (${columns.join(", ")})
       VALUES (${columns.map(() => "?").join(", ")})`,
      values
    );

    res.status(201).json({ id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/ipd-admissions/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    const ipdIdColumn = await firstExistingColumn("ipd_admissions", ["ipd_id", "appt_id", "id"]);
    if (!ipdIdColumn) return res.status(500).json({ message: "IPD identifier column not found." });

    let patientCode = toNullableText(payload.uhid);
    const patientIdInput = toNullableText(payload.patient_id);
    const patientsHasId = await hasColumn("patients", "id");
    if (!patientCode && patientIdInput && patientsHasId) {
      const codeRows = await query(`SELECT uhid FROM patients WHERE id = ? LIMIT 1`, [patientIdInput]);
      patientCode = codeRows[0]?.uhid || null;
    }
    if (!patientCode) {
      return res.status(400).json({ message: "UHID is required." });
    }

    const patientRows = await query(`SELECT ${patientsHasId ? "id, " : ""}uhid FROM patients WHERE uhid = ? LIMIT 1`, [patientCode]);
    if (!patientRows.length) {
      return res.status(400).json({ message: "UHID not found in Patients table." });
    }
    const patientId = patientsHasId ? patientRows[0].id : null;
    const hasPatientCode = await hasColumn("ipd_admissions", "uhid");
    const hasPatientId = await hasColumn("ipd_admissions", "patient_id");

    const setParts = [];
    const values = [];
    if (hasPatientCode) {
      setParts.push("uhid = ?");
      values.push(patientCode);
    }
    if (hasPatientId && patientId) {
      setParts.push("patient_id = ?");
      values.push(patientId);
    }
    setParts.push(
      "patient_name = ?",
      "age = ?",
      "gender = ?",
      "contact = ?",
      "ward = ?",
      "bed_number = ?",
      "diagnosis = ?",
      "treating_doctor = ?",
      "location = ?",
      "expected_discharge = ?",
      "status = ?",
      "notes = ?"
    );
    values.push(
      payload.patient_name,
      Number.parseInt(payload.age, 10),
      payload.gender || "Male",
      toNullableText(payload.contact),
      payload.ward || "General",
      toNullableText(payload.bed_number),
      toNullableText(payload.diagnosis),
      payload.treating_doctor,
      payload.location || "",
      toNullableText(payload.expected_discharge),
      payload.status || "Admitted",
      toNullableText(payload.notes),
      id
    );

    await query(
      `UPDATE ipd_admissions
       SET ${setParts.join(", ")}
       WHERE ${ipdIdColumn} = ?`,
      values
    );

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.delete("/api/ipd-admissions/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const ipdIdColumn = await firstExistingColumn("ipd_admissions", ["ipd_id", "appt_id", "id"]);
    if (!ipdIdColumn) return res.status(500).json({ message: "IPD identifier column not found." });
    await query(`DELETE FROM ipd_admissions WHERE ${ipdIdColumn} = ?`, [id]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/opd-visits", async (_req, res) => {
  try {
    const opdIdColumn = (await firstExistingColumn("opd_visits", ["opt_id", "appt_id", "opd_id", "id"])) || "opt_id";
    const hasPatientCode = await hasColumn("opd_visits", "uhid");
    const hasPatientId = await hasColumn("opd_visits", "patient_id");
    const patientsHasId = await hasColumn("patients", "id");
    const joinClause = hasPatientCode
      ? "LEFT JOIN patients p ON p.uhid = o.uhid"
      : hasPatientId && patientsHasId
      ? "LEFT JOIN patients p ON p.id = o.patient_id"
      : "";

    const rows = await query(`
      SELECT
        o.${opdIdColumn} AS id,
        ${hasPatientCode ? "o.uhid" : "COALESCE(p.uhid, NULL) AS uhid"},
        ${hasPatientId ? "o.patient_id" : patientsHasId ? "COALESCE(p.id, NULL) AS patient_id" : "NULL AS patient_id"},
        o.patient_name,
        o.age,
        o.gender,
        o.doctor_name,
        o.location,
        o.visit_date,
        o.visit_time,
        o.token_no,
        o.status
      FROM opd_visits o
      ${joinClause}
      ORDER BY o.visit_date DESC, o.${opdIdColumn} DESC
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/opd-visits", async (req, res) => {
  try {
    const payload = req.body || {};
    const id = payload.id || prefixedId("OPD");
    const opdIdColumn = (await firstExistingColumn("opd_visits", ["opt_id", "opd_id", "id"])) || "opt_id";
    const hasApptId = await hasColumn("opd_visits", "appt_id");

    let patientCode = toNullableText(payload.uhid);
    const patientIdInput = toNullableText(payload.patient_id);
    const patientsHasId = await hasColumn("patients", "id");
    if (!patientCode && patientIdInput && patientsHasId) {
      const codeRows = await query(`SELECT uhid FROM patients WHERE id = ? LIMIT 1`, [patientIdInput]);
      patientCode = codeRows[0]?.uhid || null;
    }
    if (!patientCode) {
      return res.status(400).json({ message: "UHID is required." });
    }

    const patientRows = await query(`SELECT ${patientsHasId ? "id, " : ""}uhid FROM patients WHERE uhid = ? LIMIT 1`, [patientCode]);
    if (!patientRows.length) {
      return res.status(400).json({ message: "UHID not found in Patients table." });
    }
    const patientId = patientsHasId ? patientRows[0].id : null;
    const hasPatientCode = await hasColumn("opd_visits", "uhid");
    const hasPatientId = await hasColumn("opd_visits", "patient_id");

    const columns = [opdIdColumn];
    const values = [id];
    if (hasApptId) {
      columns.push("appt_id");
      values.push(toNullableText(payload.appt_id));
    }
    if (hasPatientCode) {
      columns.push("uhid");
      values.push(patientCode);
    }
    if (hasPatientId && patientId) {
      columns.push("patient_id");
      values.push(patientId);
    }
    columns.push("patient_name", "age", "gender", "doctor_name", "location", "visit_date", "visit_time", "token_no", "status");
    values.push(
      payload.patient_name,
      Number.parseInt(payload.age, 10),
      payload.gender || "Male",
      payload.doctor_name,
      payload.location || "",
      payload.visit_date,
      payload.visit_time,
      toNullableText(payload.token_no),
      payload.status || "Waiting"
    );

    await query(
      `INSERT INTO opd_visits
      (${columns.join(", ")})
      VALUES (${columns.map(() => "?").join(", ")})`,
      values
    );
    res.status(201).json({ id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/opd-visits/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    const opdIdColumn = await firstExistingColumn("opd_visits", ["opt_id", "appt_id", "opd_id", "id"]);
    if (!opdIdColumn) return res.status(500).json({ message: "OPD identifier column not found." });

    let patientCode = toNullableText(payload.uhid);
    const patientIdInput = toNullableText(payload.patient_id);
    const patientsHasId = await hasColumn("patients", "id");
    if (!patientCode && patientIdInput && patientsHasId) {
      const codeRows = await query(`SELECT uhid FROM patients WHERE id = ? LIMIT 1`, [patientIdInput]);
      patientCode = codeRows[0]?.uhid || null;
    }
    if (!patientCode) {
      return res.status(400).json({ message: "UHID is required." });
    }

    const patientRows = await query(`SELECT ${patientsHasId ? "id, " : ""}uhid FROM patients WHERE uhid = ? LIMIT 1`, [patientCode]);
    if (!patientRows.length) {
      return res.status(400).json({ message: "UHID not found in Patients table." });
    }
    const patientId = patientsHasId ? patientRows[0].id : null;
    const hasPatientCode = await hasColumn("opd_visits", "uhid");
    const hasPatientId = await hasColumn("opd_visits", "patient_id");
    const setParts = [];
    const values = [];
    if (hasPatientCode) {
      setParts.push("uhid = ?");
      values.push(patientCode);
    }
    if (hasPatientId && patientId) {
      setParts.push("patient_id = ?");
      values.push(patientId);
    }
    setParts.push("patient_name = ?", "age = ?", "gender = ?", "doctor_name = ?", "location = ?", "visit_date = ?", "visit_time = ?", "token_no = ?", "status = ?");
    values.push(
      payload.patient_name,
      Number.parseInt(payload.age, 10),
      payload.gender || "Male",
      payload.doctor_name,
      payload.location || "",
      payload.visit_date,
      payload.visit_time,
      toNullableText(payload.token_no),
      payload.status || "Waiting",
      id
    );

    await query(
      `UPDATE opd_visits
       SET ${setParts.join(", ")}
       WHERE ${opdIdColumn} = ?`,
      values
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/bills", async (req, res) => {
  try {
    const billIdFilter = toNullableText(req.query.bill_id);
    const patientCodeFilter = toNullableText(req.query.uhid);

    const whereParts = [];
    const whereValues = [];
    if (billIdFilter) {
      whereParts.push("bm.bill_id = ?");
      whereValues.push(Number.parseInt(billIdFilter, 10));
    }
    if (patientCodeFilter) {
      whereParts.push("bm.uhid = ?");
      whereValues.push(patientCodeFilter);
    }

    const masters = await query(
      `
      SELECT
        bm.bill_id,
        bm.bill_no,
        bm.uhid,
        bm.appointment_id,
        bm.opd_visit_id,
        bm.ipd_admission_id,
        bm.bill_date,
        bm.bill_type,
        bm.subtotal,
        bm.discount_amount,
        bm.taxable_amount,
        bm.tax_amount,
        bm.round_off,
        bm.total_amount,
        bm.paid_amount,
        bm.balance_amount,
        bm.payment_status,
        bm.payment_mode,
        bm.insurance_provider,
        bm.insurance_claim_no,
        bm.notes,
        bm.created_at,
        bm.updated_at,
        p.name AS patient_name
      FROM bills_master bm
      LEFT JOIN patients p ON p.uhid = bm.uhid
      ${whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : ""}
      ORDER BY bm.bill_date DESC, bm.bill_id DESC
      `,
      whereValues
    );

    if (!masters.length) {
      return res.json([]);
    }

    const billIds = masters.map((row) => row.bill_id);
    const placeholders = billIds.map(() => "?").join(", ");
    const details = await query(
      `
      SELECT
        bd.bill_detail_id,
        bd.bill_id,
        bd.line_no,
        bd.service_id,
        bd.service_code,
        bd.service_name,
        bd.category,
        bd.qty,
        bd.unit_price,
        bd.discount_percent,
        bd.discount_amount,
        bd.tax_percent,
        bd.tax_amount,
        bd.line_total,
        bd.item_status,
        bd.performed_at,
        bd.remarks
      FROM bills_detail bd
      WHERE bd.bill_id IN (${placeholders})
      ORDER BY bd.bill_id DESC, bd.line_no ASC
      `,
      billIds
    );

    const detailByBillId = new Map();
    for (const detail of details) {
      const existing = detailByBillId.get(detail.bill_id) || [];
      existing.push(detail);
      detailByBillId.set(detail.bill_id, existing);
    }

    const response = masters.map((master) => ({
      ...master,
      details: detailByBillId.get(master.bill_id) || [],
    }));
    return res.json(response);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

app.post("/api/bills", async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const payload = req.body || {};
    const patientCode = toNullableText(payload.uhid);
    const detailsInput = Array.isArray(payload.details) ? payload.details : [];
    if (!patientCode) {
      return res.status(400).json({ message: "UHID is required." });
    }
    if (!detailsInput.length) {
      return res.status(400).json({ message: "At least one bill item is required." });
    }

    const [patientRows] = await connection.query(`SELECT uhid FROM patients WHERE uhid = ? LIMIT 1`, [patientCode]);
    if (!patientRows.length) {
      return res.status(400).json({ message: "UHID not found in Patients table." });
    }

    const normalizedDetails = detailsInput.map((line, idx) => {
      const qty = toNumber(line.qty, 1);
      const unitPrice = toNumber(line.unit_price, 0);
      const discountPercent = toNumber(line.discount_percent, 0);
      const discountAmount =
        line.discount_amount !== undefined && line.discount_amount !== null
          ? toNumber(line.discount_amount, 0)
          : (qty * unitPrice * discountPercent) / 100;
      const taxPercent = toNumber(line.tax_percent, 0);
      const taxable = qty * unitPrice - discountAmount;
      const taxAmount =
        line.tax_amount !== undefined && line.tax_amount !== null
          ? toNumber(line.tax_amount, 0)
          : (taxable * taxPercent) / 100;
      const lineTotal = taxable + taxAmount;
      return {
        line_no: idx + 1,
        service_id: Number.parseInt(String(line.service_id), 10),
        service_code: toNullableText(line.service_code) || "",
        service_name: toNullableText(line.service_name) || "",
        category: toNullableText(line.category),
        qty,
        unit_price: unitPrice,
        discount_percent: discountPercent,
        discount_amount: discountAmount,
        tax_percent: taxPercent,
        tax_amount: taxAmount,
        line_total: lineTotal,
        item_status: toNullableText(line.item_status) || "Active",
        performed_at: toNullableText(line.performed_at),
        remarks: toNullableText(line.remarks),
      };
    });

    if (normalizedDetails.some((line) => !Number.isInteger(line.service_id) || line.service_id <= 0)) {
      return res.status(400).json({ message: "Each bill item must include a valid service_id." });
    }

    const subtotal = normalizedDetails.reduce((sum, line) => sum + line.qty * line.unit_price, 0);
    const detailDiscountAmount = normalizedDetails.reduce((sum, line) => sum + line.discount_amount, 0);
    const extraDiscountAmount = toNumber(payload.discount_amount, 0);
    const discountAmount = detailDiscountAmount + extraDiscountAmount;
    const taxableAmount = subtotal - discountAmount;
    const taxAmount = normalizedDetails.reduce((sum, line) => sum + line.tax_amount, 0);
    const roundOff = toNumber(payload.round_off, 0);
    const totalAmount = taxableAmount + taxAmount + roundOff;
    const paidAmount = toNumber(payload.paid_amount, 0);
    const balanceAmount = totalAmount - paidAmount;

    await connection.beginTransaction();
    const [sequenceRows] = await connection.query(
      `SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(bill_no, '-', -1) AS UNSIGNED)), 0) + 1 AS next_seq
       FROM bills_master
       WHERE bill_no LIKE CONCAT('BILL-', DATE_FORMAT(CURDATE(), '%Y%m%d'), '-%')`
    );
    const nextSeq = Number.parseInt(String(sequenceRows?.[0]?.next_seq || 1), 10);
    const billNo = `BILL-${todayCompactIst()}-${String(nextSeq).padStart(4, "0")}`;

    const [masterResult] = await connection.query(
      `
      INSERT INTO bills_master
      (
        bill_no, uhid, appointment_id, opd_visit_id, ipd_admission_id, bill_date, bill_type,
        subtotal, discount_amount, taxable_amount, tax_amount, round_off, total_amount,
        paid_amount, balance_amount, payment_status, payment_mode, insurance_provider, insurance_claim_no, notes
      )
      VALUES (?, ?, ?, ?, ?, COALESCE(?, NOW()), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        billNo,
        patientCode,
        toNullableText(payload.appointment_id),
        toNullableText(payload.opd_visit_id),
        toNullableText(payload.ipd_admission_id),
        toNullableText(payload.bill_date),
        toNullableText(payload.bill_type) || "OPD",
        subtotal,
        discountAmount,
        taxableAmount,
        taxAmount,
        roundOff,
        totalAmount,
        paidAmount,
        balanceAmount,
        toNullableText(payload.payment_status) || (balanceAmount <= 0 ? "Paid" : paidAmount > 0 ? "Partially Paid" : "Unpaid"),
        toNullableText(payload.payment_mode),
        toNullableText(payload.insurance_provider),
        toNullableText(payload.insurance_claim_no),
        toNullableText(payload.notes),
      ]
    );
    const billId = masterResult.insertId;

    for (const line of normalizedDetails) {
      await connection.query(
        `
        INSERT INTO bills_detail
        (
          bill_id, line_no, service_id, service_code, service_name, category, qty, unit_price,
          discount_percent, discount_amount, tax_percent, tax_amount, line_total, item_status, performed_at, remarks
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          billId,
          line.line_no,
          line.service_id,
          line.service_code,
          line.service_name,
          line.category,
          line.qty,
          line.unit_price,
          line.discount_percent,
          line.discount_amount,
          line.tax_percent,
          line.tax_amount,
          line.line_total,
          line.item_status,
          line.performed_at,
          line.remarks,
        ]
      );
    }

    await connection.commit();
    return res.status(201).json({ bill_id: billId, bill_no: billNo });
  } catch (error) {
    try {
      await connection.rollback();
    } catch {}
    return res.status(500).json({ message: error.message });
  } finally {
    connection.release();
  }
});

app.put("/api/bills/:billId", async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const billId = Number.parseInt(req.params.billId, 10);
    if (!Number.isInteger(billId) || billId <= 0) {
      return res.status(400).json({ message: "Invalid bill id." });
    }

    const payload = req.body || {};
    const patientCode = toNullableText(payload.uhid);
    const detailsInput = Array.isArray(payload.details) ? payload.details : [];
    if (!patientCode) {
      return res.status(400).json({ message: "UHID is required." });
    }
    if (!detailsInput.length) {
      return res.status(400).json({ message: "At least one bill item is required." });
    }

    const [billRows] = await connection.query(`SELECT bill_id FROM bills_master WHERE bill_id = ? LIMIT 1`, [billId]);
    if (!billRows.length) {
      return res.status(404).json({ message: "Bill not found." });
    }

    const normalizedDetails = detailsInput.map((line, idx) => {
      const qty = toNumber(line.qty, 1);
      const unitPrice = toNumber(line.unit_price, 0);
      const discountPercent = toNumber(line.discount_percent, 0);
      const discountAmount =
        line.discount_amount !== undefined && line.discount_amount !== null
          ? toNumber(line.discount_amount, 0)
          : (qty * unitPrice * discountPercent) / 100;
      const taxPercent = toNumber(line.tax_percent, 0);
      const taxable = qty * unitPrice - discountAmount;
      const taxAmount =
        line.tax_amount !== undefined && line.tax_amount !== null
          ? toNumber(line.tax_amount, 0)
          : (taxable * taxPercent) / 100;
      return {
        line_no: idx + 1,
        service_id: Number.parseInt(String(line.service_id), 10),
        service_code: toNullableText(line.service_code) || "",
        service_name: toNullableText(line.service_name) || "",
        category: toNullableText(line.category),
        qty,
        unit_price: unitPrice,
        discount_percent: discountPercent,
        discount_amount: discountAmount,
        tax_percent: taxPercent,
        tax_amount: taxAmount,
        line_total: taxable + taxAmount,
        item_status: toNullableText(line.item_status) || "Active",
        performed_at: toNullableText(line.performed_at),
        remarks: toNullableText(line.remarks),
      };
    });

    if (normalizedDetails.some((line) => !Number.isInteger(line.service_id) || line.service_id <= 0)) {
      return res.status(400).json({ message: "Each bill item must include a valid service_id." });
    }

    const subtotal = normalizedDetails.reduce((sum, line) => sum + line.qty * line.unit_price, 0);
    const detailDiscountAmount = normalizedDetails.reduce((sum, line) => sum + line.discount_amount, 0);
    const extraDiscountAmount = toNumber(payload.discount_amount, 0);
    const discountAmount = detailDiscountAmount + extraDiscountAmount;
    const taxableAmount = subtotal - discountAmount;
    const taxAmount = normalizedDetails.reduce((sum, line) => sum + line.tax_amount, 0);
    const roundOff = toNumber(payload.round_off, 0);
    const totalAmount = taxableAmount + taxAmount + roundOff;
    const paidAmount = toNumber(payload.paid_amount, 0);
    const balanceAmount = totalAmount - paidAmount;

    await connection.beginTransaction();
    await connection.query(
      `
      UPDATE bills_master
      SET uhid = ?,
          appointment_id = ?,
          opd_visit_id = ?,
          ipd_admission_id = ?,
          bill_date = COALESCE(?, bill_date),
          bill_type = ?,
          subtotal = ?,
          discount_amount = ?,
          taxable_amount = ?,
          tax_amount = ?,
          round_off = ?,
          total_amount = ?,
          paid_amount = ?,
          balance_amount = ?,
          payment_status = ?,
          payment_mode = ?,
          insurance_provider = ?,
          insurance_claim_no = ?,
          notes = ?
      WHERE bill_id = ?
      `,
      [
        patientCode,
        toNullableText(payload.appointment_id),
        toNullableText(payload.opd_visit_id),
        toNullableText(payload.ipd_admission_id),
        toNullableText(payload.bill_date),
        toNullableText(payload.bill_type) || "OPD",
        subtotal,
        discountAmount,
        taxableAmount,
        taxAmount,
        roundOff,
        totalAmount,
        paidAmount,
        balanceAmount,
        toNullableText(payload.payment_status) || (balanceAmount <= 0 ? "Paid" : paidAmount > 0 ? "Partially Paid" : "Unpaid"),
        toNullableText(payload.payment_mode),
        toNullableText(payload.insurance_provider),
        toNullableText(payload.insurance_claim_no),
        toNullableText(payload.notes),
        billId,
      ]
    );

    await connection.query(`DELETE FROM bills_detail WHERE bill_id = ?`, [billId]);

    for (const line of normalizedDetails) {
      await connection.query(
        `
        INSERT INTO bills_detail
        (
          bill_id, line_no, service_id, service_code, service_name, category, qty, unit_price,
          discount_percent, discount_amount, tax_percent, tax_amount, line_total, item_status, performed_at, remarks
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          billId,
          line.line_no,
          line.service_id,
          line.service_code,
          line.service_name,
          line.category,
          line.qty,
          line.unit_price,
          line.discount_percent,
          line.discount_amount,
          line.tax_percent,
          line.tax_amount,
          line.line_total,
          line.item_status,
          line.performed_at,
          line.remarks,
        ]
      );
    }

    await connection.commit();
    return res.json({ ok: true, bill_id: billId });
  } catch (error) {
    try {
      await connection.rollback();
    } catch {}
    return res.status(500).json({ message: error.message });
  } finally {
    connection.release();
  }
});

app.get("/api/dashboard", async (_req, res) => {
  try {
    const today = todayIsoIst();
    const appointmentsHasPatientId = await hasColumn("appointments", "patient_id");
    const appointmentsHasPatientCode = await hasColumn("appointments", "uhid");
    const appointmentsHasPatientName = await hasColumn("appointments", "patient_name");
    const appointmentsHasLocation = await hasColumn("appointments", "location");
    const joinClause = appointmentsHasPatientCode
      ? "LEFT JOIN patients p ON p.uhid = a.uhid"
      : appointmentsHasPatientId
      ? "LEFT JOIN patients p ON p.id = a.patient_id"
      : "";

    const [
      patients,
      doctors,
      todayAppointments,
      pendingAppointmentsRows,
      recentPatients,
      upcomingAppointments,
    ] = await Promise.all([
      query(`SELECT COUNT(*) AS count FROM patients`),
      query(`SELECT COUNT(*) AS count, SUM(CASE WHEN status = 'Available' THEN 1 ELSE 0 END) AS available FROM doctors`),
      query(`SELECT COUNT(*) AS count FROM appointments WHERE appointment_date = ?`, [today]),
      query(`SELECT COUNT(*) AS count FROM appointments WHERE status = 'Pending' AND appointment_date = ?`, [today]),
      query(`
        SELECT id, uhid, name, age, gender, mobile, location, status, registered_date, initials
        FROM patients
        ORDER BY registered_date DESC
        LIMIT 5
      `),
      query(`
        SELECT
          a.id,
          ${appointmentsHasPatientName ? "a.patient_name" : "COALESCE(p.name, '') AS patient_name"},
          a.doctor_name,
          ${appointmentsHasLocation ? "a.location" : "COALESCE(p.location, '') AS location"},
          a.appointment_date,
          a.appointment_time,
          a.appointment_type,
          a.status
        FROM appointments a
        ${joinClause}
        ORDER BY a.appointment_date ASC, a.appointment_time ASC
        LIMIT 5
      `),
    ]);

    res.json({
      totalPatients: patients[0]?.count || 0,
      activeDoctors: doctors[0]?.count || 0,
      availableDoctors: doctors[0]?.available || 0,
      appointmentsTodayCount: todayAppointments[0]?.count || 0,
      pendingAppointments: pendingAppointmentsRows[0]?.count || 0,
      recentPatients,
      upcomingAppointments,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

const start = async () => {
  try {
    await pool.getConnection();
    await ensureSchema();
    await recalculateDoctorPatientCounts();
    app.listen(port, () => {
      console.log(`MySQL API running on http://localhost:${port}`);
    });
  } catch (error) {
    console.error("Failed to start API:", error?.message || error);
    process.exit(1);
  }
};

start();
