const { randomBytes } = require("node:crypto");
const PDFDocument = require("pdfkit");
const pool = require("../config/db");

const sources = ["Website", "Referral", "Walk-in", "School Fair", "Social Media", "WhatsApp", "Google Ads", "Assistant"];
const transitions = {
  inquiry: ["submitted", "withdrawn", "rejected"],
  submitted: ["under_review", "shortlisted", "interview_scheduled", "approved", "rejected", "withdrawn", "waitlisted"],
  under_review: ["submitted", "shortlisted", "interview_scheduled", "approved", "rejected", "withdrawn", "waitlisted"],
  shortlisted: ["under_review", "interview_scheduled", "approved", "rejected", "withdrawn", "waitlisted"],
  interview_scheduled: ["under_review", "approved", "rejected", "withdrawn", "waitlisted"],
  approved: ["under_review", "rejected", "withdrawn"],
  waitlisted: ["under_review", "interview_scheduled", "approved", "rejected", "withdrawn"],
  rejected: ["under_review"],
  withdrawn: ["under_review"],
  enrolled: [],
};

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function validId(value) {
  return typeof value === "string" && (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ||
    (/^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n));
}

function text(value, label, max, required = false) {
  if (value != null && typeof value !== "string") fail(400, `${label} must be text.`);
  const trimmed = value?.trim() || "";
  if (required && !trimmed) fail(400, `${label} is required.`);
  if (trimmed.length > max || trimmed.includes("\0")) fail(400, `${label} must contain at most ${max} valid characters.`);
  return trimmed || null;
}

function date(value, label, direction) {
  const input = text(value, label, 10, true);
  const parsed = new Date(`${input}T00:00:00.000Z`);
  const today = new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== input ||
      (direction === "birth" && (input > today || Number(input.slice(0, 4)) < 1900)) ||
      (direction === "future" && input < today)) {
    fail(400, `${label} must be a valid ${direction === "future" ? "current or future" : "birth"} date.`);
  }
  return input;
}

const fields = {
  firstName: ["first_name", 100], lastName: ["last_name", 100],
  dateOfBirth: ["date_of_birth", 10], gender: ["gender", 10],
  className: ["applying_class_name", 100], sectionName: ["applying_section_name", 50],
  academicYear: ["academic_year", 50], parentName: ["parent_name", 200],
  parentRelationship: ["parent_relationship", 50], parentPhone: ["parent_phone", 20],
  parentEmail: ["parent_email", 200], email: ["email", 200], phone: ["phone", 20],
  address: ["address", 3000], previousSchool: ["previous_school", 300],
  previousGrade: ["previous_grade", 100], source: ["source", 50],
  notes: ["notes", 3000], reviewNotes: ["review_notes", 3000],
  assignedTo: ["assigned_to", 64],
};

function applicationFields(body, mode) {
  const input = { ...body, className: body.appliedClass ?? body.className };
  const required = mode === "inquiry" ? ["firstName", "parentName", "parentPhone"] :
    ["firstName", "dateOfBirth", "gender", "className", "parentName", "parentPhone"];
  const values = {};
  for (const [key, [column, max]] of Object.entries(fields)) {
    if (input[key] === undefined && (mode === "edit" || !required.includes(key))) continue;
    const value = text(input[key], key, max, required.includes(key) && mode !== "edit");
    if (mode === "edit" && key === "firstName" && !value) fail(400, "First name is required.");
    if (value && ["parentPhone", "phone"].includes(key) &&
        (!/^\+?[\d ().-]+$/.test(value) || !/^\d{7,15}$/.test(value.replace(/\D/g, "")))) fail(400, "Enter a valid phone number.");
    if (value && ["parentEmail", "email"].includes(key) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail(400, "Enter a valid email address.");
    if (key === "gender" && value && !["male", "female", "other"].includes(value.toLowerCase())) fail(400, "Invalid gender.");
    if (key === "source" && value && !sources.includes(value)) fail(400, "Invalid inquiry source.");
    if (key === "assignedTo" && value && !validId(value)) fail(400, "Invalid assignee.");
    values[column] = key === "dateOfBirth" && value ? date(value, "Date of birth", "birth") :
      key === "gender" ? value?.toLowerCase() || null : key === "lastName" ? value || "" : value;
  }
  if (mode !== "edit") {
    values.last_name ??= "";
    values.parent_relationship ??= "Parent";
    values.source ??= "Website";
  }
  if (body.documentsSubmitted !== undefined) {
    if (!Array.isArray(body.documentsSubmitted) || body.documentsSubmitted.length > 20 ||
        JSON.stringify(body.documentsSubmitted).length > 10000) fail(400, "Invalid document metadata.");
    values.documents_submitted = JSON.stringify(body.documentsSubmitted);
  }
  return values;
}

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getApplication(db, tenant, id, lock = false) {
  const result = await db.query(
    `SELECT *, date_of_birth::text AS date_of_birth, interview_date::date::text AS interview_date
     FROM admission_applications WHERE tenant_id = $1 AND id::text = $2${lock ? " FOR UPDATE" : ""}`,
    [tenant, id],
  );
  if (!result.rows.length) fail(404, "Admission application not found.");
  return result.rows[0];
}

async function saveFields(db, tenant, id, values) {
  const entries = Object.entries(values);
  if (!entries.length) return getApplication(db, tenant, id);
  const assignments = entries.map(([key], index) => `${key} = $${index + 3}`);
  const result = await db.query(
    `UPDATE admission_applications SET ${assignments.join(", ")} WHERE tenant_id = $1 AND id = $2
     RETURNING *, date_of_birth::text AS date_of_birth, interview_date::date::text AS interview_date`,
    [tenant, id, ...entries.map(([, value]) => value)],
  );
  return result.rows[0];
}

async function statusChange(db, tenant, application, status, userId, fields = {}) {
  if (application.status === "enrolled" || application.admitted_student_id ||
      (status !== application.status && !transitions[application.status]?.includes(status))) {
    fail(409, `Cannot move from ${application.status} to ${status}.`);
  }
  if (application.status === "inquiry" && status === "submitted" &&
      (!application.date_of_birth || !application.gender || !application.applying_class_name)) {
    fail(400, "Add the applicant’s date of birth, gender, and class before submitting this inquiry.");
  }
  if (status === "approved") await assertNoPendingDocuments(db, application.id);
  const decision = ["approved", "rejected"].includes(status);
  return saveFields(db, tenant, application.id, {
    ...fields,
    status,
    reviewed_by: userId,
    reviewed_at: new Date(),
    decision_date: decision ? (status === application.status && application.decision_date) || new Date() : null,
  });
}

async function resolveApplicationFields(db, tenant, values, previous, requireMatch = false) {
  if (values.assigned_to) {
    const result = await db.query(
      `SELECT id FROM users WHERE tenant_id = $1 AND id::text = $2 AND is_active
       AND role::text IN ('super_admin', 'school_admin', 'admin')`, [tenant, values.assigned_to],
    );
    if (!result.rows.length) fail(400, "Assignee is not an active school administrator.");
  }
  if ("applying_class_name" in values) {
    const row = (await db.query(
      `SELECT id, name FROM class_masters WHERE tenant_id = $1 AND lower(name) = lower($2) AND is_active LIMIT 1`,
      [tenant, values.applying_class_name],
    )).rows[0];
    if (requireMatch && !row) fail(400, "Select an available class.");
    values.class_id = row?.id || null;
    if (row) values.applying_class_name = row.name;
  }
  if (!previous || "academic_year" in values) {
    const year = values.academic_year;
    const row = (await db.query(
      `SELECT id, name FROM academic_years WHERE tenant_id = $1 AND lower(coalesce(status, '')) <> 'archived'
       AND (($2::text IS NULL AND is_current) OR lower(name) = lower($2))
       ORDER BY start_date DESC LIMIT 1`, [tenant, year || null],
    )).rows[0];
    if (requireMatch && !row) fail(400, "Select an available academic year.");
    const now = new Date().getFullYear();
    values.academic_year = row?.name || year || `${now}-${now + 1}`;
    values.academic_year_id = row?.id || null;
  }
  const sectionClassId = "class_id" in values ? values.class_id : previous?.class_id;
  if (values.applying_section_name && sectionClassId) {
    const row = (await db.query(
      `SELECT name FROM sections WHERE tenant_id = $1 AND coalesce(class_id, class_master_id) = $2
       AND lower(name) = lower($3) AND is_active LIMIT 1`,
      [tenant, sectionClassId, values.applying_section_name],
    )).rows[0];
    if (!row) fail(400, "Select a section that belongs to the applicant’s class.");
    values.applying_section_name = row.name;
  }
}

const documentKinds = { birthCert: "Birth certificate", idProof: "Identity proof", reportCard: "Report card" };
const documentColumns = "id, application_id, kind, file_name, mime_type, octet_length(content) AS size, status, review_notes, reviewed_at, created_at";
async function assertNoPendingDocuments(db, applicationId) {
  const { rows } = await db.query("SELECT kind, status FROM admission_documents WHERE application_id = $1", [applicationId]);
  if (rows.length && (!rows.every(row => row.status === "verified") ||
      !["birthCert", "idProof"].every(kind => rows.some(row => row.kind === kind)))) {
    fail(409, "Verify all uploaded documents, including the required birth certificate and identity proof.");
  }
}

function validateDocument(kind, file) {
  if (!Object.hasOwn(documentKinds, kind) || !file) fail(400, "Select a supported document.");
  const limit = kind === "reportCard" ? 10 : 5;
  if (!file.size || file.size > limit * 1024 * 1024) fail(400, `${documentKinds[kind]} must be within ${limit} MB.`);
  const signatures = {
    "application/pdf": Buffer.from("%PDF-"),
    "image/jpeg": Buffer.from([0xff, 0xd8, 0xff]),
    "image/png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  };
  const signature = signatures[file.mimetype];
  if (!Buffer.isBuffer(signature) || !file.buffer.subarray(0, signature.length).equals(signature) ||
      (kind === "reportCard" && file.mimetype !== "application/pdf")) fail(400, "Invalid document file type.");
  const fileName = text(file.originalname, "File name", 255, true);
  return [kind, fileName, file.mimetype, file.buffer];
}

async function saveDocument(db, app, file) {
  if (app.status === "enrolled") fail(409, "Enrolled applications are read-only.");
  const result = await db.query(
    `INSERT INTO admission_documents (application_id, kind, file_name, mime_type, content)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (application_id, kind) DO UPDATE
       SET file_name = excluded.file_name, mime_type = excluded.mime_type, content = excluded.content,
           status = 'pending', review_notes = NULL, reviewed_by = NULL, reviewed_at = NULL, created_at = NOW()
     RETURNING ${documentColumns}`, [app.id, ...file],
  );
  return result.rows[0];
}

async function feeSchedule(db, tenant, classId, yearId, yearName) {
  if (!classId || !yearId) return [];
  return (await db.query(
    `SELECT fs.id, coalesce(fs.name, fc.name, 'School fee') AS name,
            coalesce((to_jsonb(fs)->>'amount_paise')::bigint, round(fs.amount * 100)::bigint) AS amount_paise,
            fs.due_date::text
     FROM fee_structures fs
     LEFT JOIN fee_categories fc ON fc.id = fs.category_id AND fc.tenant_id = fs.tenant_id
     WHERE fs.tenant_id = $1 AND fs.is_active
       AND coalesce(fs.class_master_id::text, to_jsonb(fs)->>'class_id') = $2::text
       AND (fs.academic_year_id = $3 OR (fs.academic_year_id IS NULL AND
         (to_jsonb(fs)->>'academic_year' = $4 OR
           (left(to_jsonb(fs)->>'academic_year', 4) = left($4, 4) AND right(to_jsonb(fs)->>'academic_year', 2) = right($4, 2)))))
       AND coalesce((to_jsonb(fs)->>'amount_paise')::bigint, round(fs.amount * 100)::bigint) > 0
     ORDER BY fs.due_date NULLS LAST, fs.name`, [tenant, classId, yearId, yearName],
  )).rows;
}

async function enroll(db, tenant, app, userId, body) {
  if (app.status === "enrolled" || app.admitted_student_id) fail(400, "This applicant has already been enrolled.");
  if (app.status !== "approved") fail(409, "Only approved applications can be enrolled.");
  if (!app.date_of_birth || !app.gender || !app.applying_class_name) fail(400, "Complete applicant details before enrolling.");
  await assertNoPendingDocuments(db, app.id);
  const sectionName = text(body.section, "Section", 50) || app.applying_section_name;
  const roll = text(body.rollNumber, "Roll number", 20);
  const admissionNumber = text(body.customAdmissionNumber, "Admission number", 50) || `STU-${randomBytes(12).toString("hex").toUpperCase()}`;
  const studentUserId = text(body.studentUserId, "Student account", 64);
  if (studentUserId && !validId(studentUserId)) fail(400, "Invalid student account.");
  if (studentUserId) {
    const account = (await db.query(
      `SELECT id FROM users WHERE tenant_id = $1 AND id::text = $2 AND role::text = 'student' AND is_active FOR UPDATE`,
      [tenant, studentUserId],
    )).rows[0];
    if (!account) fail(400, "Select an active student account in this school.");
    if ((await db.query("SELECT 1 FROM students WHERE tenant_id = $1 AND user_id = $2 UNION ALL SELECT 1 FROM student_users WHERE tenant_id = $1 AND user_id = $2", [tenant, account.id])).rowCount) {
      fail(409, "This student account is already linked.");
    }
  }
  const placement = (await db.query(
    `SELECT c.id AS class_id, c.name AS class_name, y.id AS year_id, y.name AS year_name,
            s.id AS section_id, s.name AS section_name, o.id AS offering_id
     FROM class_year_offerings o
     JOIN class_masters c ON c.id = o.class_master_id AND c.tenant_id = o.tenant_id AND c.is_active
     JOIN academic_years y ON y.id = o.academic_year_id AND y.tenant_id = o.tenant_id AND lower(coalesce(y.status, '')) <> 'archived'
     JOIN sections s ON s.tenant_id = o.tenant_id AND coalesce(s.class_id, s.class_master_id) = c.id
       AND (o.section_id = s.id OR (o.section_id IS NULL AND
         (to_jsonb(s)->>'class_year_offering_id' IS NULL OR to_jsonb(s)->>'class_year_offering_id' = o.id::text)))
       AND s.is_active
     WHERE o.tenant_id = $1 AND o.is_active
       AND (CASE WHEN $2::text IS NULL THEN lower(c.name) = lower($3) ELSE c.id::text = $2 END)
       AND (CASE WHEN $4::text IS NULL THEN lower(y.name) = lower($5)
             OR (left(y.name, 4) = left($5, 4) AND right(y.name, 2) = right($5, 2)) ELSE y.id::text = $4 END)
       AND ($6::text IS NULL OR lower(s.name) = lower($6))
     ORDER BY (s.name = 'A') DESC, s.name, (o.section_id IS NOT NULL) DESC, o.id LIMIT 1 FOR UPDATE OF s`,
    [tenant, app.class_id, app.applying_class_name, app.academic_year_id, app.academic_year, sectionName || null],
  )).rows[0];
  if (!placement) fail(400, "Configure an active class offering and section for this academic year before enrolling.");
  if (roll && (await db.query(
    `SELECT 1 FROM student_enrollments se JOIN students s ON s.id = se.student_id AND s.tenant_id = se.tenant_id
     JOIN class_year_offerings o ON o.id = se.class_offering_id AND o.tenant_id = se.tenant_id
     WHERE se.tenant_id = $1 AND se.academic_year_id = $2 AND coalesce(o.section_id,s.section_id) = $3
       AND se.roll_number = $4 AND se.status = 'Active'`, [tenant, placement.year_id, placement.section_id, roll],
  )).rowCount) fail(409, "This roll number is already used in the selected section.");
  const student = (await db.query(
    `INSERT INTO students (tenant_id, user_id, student_id, admission_number, first_name, last_name,
      date_of_birth, gender, class_name, section, class_id, section_id, roll_number, email, phone,
      address, guardian_name, status, admission_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'active',CURRENT_DATE)
     RETURNING *, date_of_birth::text AS date_of_birth, admission_date::text AS admission_date`,
    [tenant, studentUserId, `SID-${randomBytes(12).toString("hex")}`, admissionNumber, app.first_name, app.last_name,
      app.date_of_birth, app.gender, placement.class_name, placement.section_name, placement.class_id, placement.section_id,
      roll, app.email, app.phone, app.address, app.parent_name],
  )).rows[0];
  if (studentUserId) {
    await db.query("INSERT INTO student_users (tenant_id,user_id,student_id) VALUES ($1,$2,$3)", [tenant, studentUserId, student.id]);
  }
  const enrollment = (await db.query(
    `INSERT INTO student_enrollments (tenant_id, student_id, class_offering_id, academic_year_id, roll_number, status, enroll_date)
     VALUES ($1,$2,$3,$4,$5,'Active',CURRENT_DATE) RETURNING *`,
    [tenant, student.id, placement.offering_id, placement.year_id, roll],
  )).rows[0];
  if (app.parent_name) {
    const [first, ...rest] = app.parent_name.trim().split(/\s+/);
    const parentName = [first.slice(0, 100), rest.join(" ").slice(0, 100)];
    const relation = app.parent_relationship?.toLowerCase();
    const parentKey = `${tenant}:${app.parent_phone || ""}:${parentName.join(" ").toLowerCase()}`;
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [parentKey]);
    const existing = app.parent_phone && (await db.query(
      `SELECT id FROM parents WHERE tenant_id = $1 AND phone = $2 AND lower(first_name) = lower($3)
       AND lower(last_name) = lower($4) AND lower(email) IS NOT DISTINCT FROM lower($5) ORDER BY id LIMIT 1`,
      [tenant, app.parent_phone, ...parentName, app.parent_email],
    )).rows[0];
    const parent = existing || (await db.query(
      `INSERT INTO parents (tenant_id, first_name, last_name, relation, phone, email, address)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [tenant, ...parentName, ["father", "mother", "guardian", "other"].includes(relation) ? relation : "guardian",
        app.parent_phone, app.parent_email, app.address],
    )).rows[0];
    await db.query(`INSERT INTO student_parents (tenant_id,student_id,parent_id,is_primary,is_billing) VALUES ($1,$2,$3,true,true)`,
      [tenant, student.id, parent.id]);
  }
  const savedOffer = (await db.query(
    "SELECT snapshot FROM admission_offers WHERE application_id = $1", [app.id],
  )).rows[0]?.snapshot;
  const schedule = await feeSchedule(db, tenant, placement.class_id, placement.year_id, placement.year_name);
  const fees = savedOffer?.className === placement.class_name && savedOffer.year === placement.year_name
    ? savedOffer.fees : schedule;
  for (const fee of fees) {
    await db.query(
      `INSERT INTO student_fee_assignments (tenant_id,student_id,fee_structure_id,amount_paise,due_date,status,notes)
       VALUES ($1,$2,$3,$4,$5,'active',$6)`, [tenant, student.id, fee.id, fee.amount_paise, fee.due_date, app.application_number],
    );
  }
  const application = await saveFields(db, tenant, app.id, {
    status: "enrolled", admitted_student_id: student.id, applying_section_name: placement.section_name,
    class_id: placement.class_id, academic_year_id: placement.year_id, academic_year: placement.year_name,
    reviewed_by: userId, reviewed_at: new Date(), decision_date: new Date(),
  });
  return { student, application, enrollment, fees_assigned: fees.length };
}

async function sendEmail({ to, subject, message, key, attachment }) {
  if (!process.env.RESEND_API_KEY || !process.env.ADMISSIONS_EMAIL_FROM) fail(503, "Admissions email is not configured.");
  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({
        from: process.env.ADMISSIONS_EMAIL_FROM, to: [to], subject, text: message,
        ...(attachment && { attachments: [attachment] }),
      }),
    });
  } catch {
    fail(502, "The admissions email provider could not be reached.");
  }
  if (!response.ok) fail(502, "The admissions email provider did not accept the message.");
}

function offerPdf(offer) {
  const { snapshot } = offer;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 55 });
    const chunks = [];
    doc.on("data", chunk => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(23).text(snapshot.school);
    doc.fontSize(18).text("Admission Offer").moveDown();
    doc.fontSize(11).text(`Reference: ${offer.reference}`).text(`Academic year: ${snapshot.year}`).moveDown()
      .text(`Dear ${snapshot.parent || "Parent/Guardian"},`).moveDown()
      .text(`We are pleased to offer ${snapshot.student} a place in ${snapshot.className}.`).moveDown();
    for (const fee of snapshot.fees) doc.text(`${fee.name}: INR ${(Number(fee.amount_paise) / 100).toFixed(2)}`);
    if (snapshot.fees.length) doc.text(`Total: INR ${(Number(snapshot.totalPaise) / 100).toFixed(2)}`);
    doc.moveDown().text("Please contact the admissions office to complete enrollment.");
    doc.end();
  });
}

module.exports = {
  sources, transitions, fail, validId, text, date, applicationFields, transaction, getApplication,
  saveFields, statusChange, resolveApplicationFields, documentKinds, documentColumns, validateDocument,
  saveDocument, assertNoPendingDocuments, feeSchedule, enroll, sendEmail, offerPdf,
};
