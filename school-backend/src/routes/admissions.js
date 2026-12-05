const { randomInt } = require("node:crypto");
const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const pool = require("../config/db");
const { authenticateToken, requireRole } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");
const {
  sources, transitions, fail, validId, text, date, applicationFields, transaction, getApplication,
  saveFields, statusChange, resolveApplicationFields, documentKinds, documentColumns, validateDocument,
  saveDocument, assertNoPendingDocuments, feeSchedule, enroll, sendEmail, offerPdf,
} = require("../services/admissions");

const router = express.Router();
const adminRoles = ["super_admin", "school_admin", "admin"];
const upload = multer({ limits: { files: 3, fields: 30, fileSize: 10 * 1024 * 1024, fieldSize: 10000, parts: 34 } });
const applicationUpload = upload.fields(Object.keys(documentKinds).map(name => ({ name, maxCount: 1 })));
const intakeLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 15, standardHeaders: "draft-7", legacyHeaders: false });

router.param("id", (req, res, next, id) => {
  if (!validId(id)) return next(Object.assign(new Error("Invalid application ID format."), { status: 400 }));
  req.params.id = id.toLowerCase();
  next();
});

function bodyOf(req) {
  if (req.body == null) return {};
  if (typeof req.body !== "object" || Array.isArray(req.body)) fail(400, "Expected an object.");
  return req.body;
}

function audit(req, action, id, details, entityType = "admission_application") {
  return logAudit(req, { action, entityType, entityId: id, details });
}

async function options(tenant) {
  const [classes, years, sections] = await Promise.all([
    pool.query("SELECT id, name FROM class_masters WHERE tenant_id = $1 AND is_active ORDER BY grade_level, name", [tenant]),
    pool.query(`SELECT id, name, is_current FROM academic_years WHERE tenant_id = $1
                AND lower(coalesce(status, '')) <> 'archived' ORDER BY is_current DESC NULLS LAST, start_date DESC`, [tenant]),
    pool.query(`SELECT id, name, coalesce(class_id, class_master_id) AS class_id
                FROM sections WHERE tenant_id = $1 AND is_active ORDER BY name`, [tenant]),
  ]);
  return { classes: classes.rows, years: years.rows, sections: sections.rows };
}

async function publicSchool(req, res, next) {
  const code = text(req.params.code, "School code", 100, true);
  const row = (await pool.query(
    `SELECT id, school_name FROM tenants t WHERE (lower(school_code) = lower($1) OR to_jsonb(t)->>'slug' = lower($1))
     AND lower(coalesce(to_jsonb(t)->>'status', 'active')) = 'active'
     AND lower(coalesce(to_jsonb(t)->>'plan_status', 'active')) <> 'suspended'
     AND (to_jsonb(t)->'enabled_modules' IS NULL OR to_jsonb(t)->'enabled_modules' = 'null'::jsonb
       OR to_jsonb(t)->'enabled_modules' ? 'admissions')
     ORDER BY (lower(school_code) = lower($1)) DESC LIMIT 1`, [code],
  )).rows[0];
  if (!row) fail(404, "School admissions not found.");
  req.school = row;
  req.tenantId = row.id;
  next();
}

async function confirmApplication(tenant, id) {
  return transaction(async db => {
    const app = await getApplication(db, tenant, String(id), true);
    if (!app.parent_email) return "not_requested";
    if (app.confirmation_sent_at) return "sent";
    await sendEmail({
      to: app.parent_email, key: `admissions-confirm/${id}`,
      subject: `Application received: ${app.application_number}`,
      message: `Your admission application ${app.application_number} has been received. Keep this reference for follow-up.`,
    });
    await saveFields(db, tenant, id, { confirmation_sent_at: new Date() });
    return "sent";
  });
}

async function createApplication(req, res) {
  const tenant = req.school?.id || req.user.tenantId;
  const body = bodyOf(req);
  const inquiry = !req.school && body.status === "inquiry";
  if (body.status && body.status !== "submitted" && !inquiry) fail(400, "Invalid initial application status.");
  const files = Object.entries(req.files || {}).map(([kind, [file]]) => validateDocument(kind, file));
  if ((req.school || req.is("multipart/form-data")) && !inquiry && (!req.files?.birthCert || !req.files?.idProof)) {
    fail(400, "Birth certificate and identity proof are required.");
  }
  const values = applicationFields(body, inquiry ? "inquiry" : "submit");
  const key = req.get("Idempotency-Key");
  if (key && !/^[a-zA-Z0-9_-]{16,64}$/.test(key)) fail(400, "Invalid submission key.");
  const submissionKey = key ? `${req.user?.id || "public"}:${key}` : null;
  if (req.school) {
    values.source = "Website";
    for (const field of ["assigned_to", "notes", "review_notes", "documents_submitted"]) delete values[field];
  }
  const { app, created } = await transaction(async db => {
    if (submissionKey) {
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`admissions:${tenant}:${submissionKey}`]);
      const existing = (await db.query(
        "SELECT * FROM admission_applications WHERE tenant_id = $1 AND submission_key = $2", [tenant, submissionKey],
      )).rows[0];
      if (existing) return { app: await getApplication(db, tenant, String(existing.id)), created: false };
    }
    await resolveApplicationFields(db, tenant, values, null, Boolean(req.school));
    Object.assign(values, {
      tenant_id: tenant, application_number: null, status: inquiry ? "inquiry" : "submitted",
      created_by: req.user?.id || null, submission_key: submissionKey,
    });
    const columns = Object.keys(values);
    for (let attempt = 0; attempt < 3; attempt++) {
      const sequence = (await db.query("SELECT nextval('admission_application_number_seq') AS value")).rows[0].value;
      values.application_number = `ADM-${new Date().getFullYear()}-${String(sequence).padStart(5, "0")}-${randomInt(1000, 10000)}`;
      const result = await db.query(
        `INSERT INTO admission_applications (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})
         ON CONFLICT (application_number) DO NOTHING
         RETURNING *, date_of_birth::text AS date_of_birth, interview_date::date::text AS interview_date`,
        Object.values(values),
      );
      if (!result.rows.length) continue;
      for (const file of files) await saveDocument(db, result.rows[0], file);
      return { app: result.rows[0], created: true };
    }
    fail(409, "Could not allocate an application number. Please retry.");
  });
  if (created) await audit(req, "CREATE", app.id, { status: app.status, source: app.source, tenantId: tenant });
  let confirmation = "not_requested";
  if (!inquiry && app.parent_email && (req.school || req.is("multipart/form-data"))) {
    try {
      confirmation = await confirmApplication(tenant, app.id);
    } catch (error) {
      confirmation = error.status === 503 ? "not_configured" : "failed";
    }
  }
  res.status(created ? 201 : 200).json({
    success: true, confirmation,
    message: inquiry ? "Inquiry created." : "Admission application submitted successfully.",
    data: req.school ? { application_number: app.application_number } : app,
  });
}

router.get("/public/:code/options", publicSchool, async (req, res) => {
  res.json({ success: true, data: { ...(await options(req.school.id)), school: req.school.school_name } });
});
router.post("/public/:code/applications", intakeLimit, publicSchool, applicationUpload, createApplication);

router.use(authenticateToken, requireRole(...adminRoles));
router.use((req, res, next) => {
  req.tenant = req.user.tenantId;
  if (!validId(req.tenant) || !validId(req.user.id)) return res.status(401).json({ success: false, message: "Invalid tenant session." });
  res.set("Cache-Control", "private, no-store");
  next();
});

router.get("/options", async (req, res) => {
  const [metadata, assignees, school] = await Promise.all([
    options(req.tenant),
    pool.query(`SELECT id, coalesce(nullif(trim(concat_ws(' ', first_name, last_name)), ''), email) AS name
                FROM users WHERE tenant_id = $1 AND is_active AND role::text = ANY($2) ORDER BY name`, [req.tenant, adminRoles]),
    pool.query("SELECT school_code FROM tenants WHERE id = $1", [req.tenant]),
  ]);
  res.json({ success: true, data: { ...metadata, assignees: assignees.rows, schoolCode: school.rows[0]?.school_code, sources, transitions } });
});

router.get("/student-accounts", async (req, res) => {
  const email = text(req.query.email, "Student account email", 200, true);
  const { rows } = await pool.query(
    `SELECT u.id, u.email FROM users u WHERE u.tenant_id = $1 AND u.role::text = 'student'
     AND u.is_active AND lower(u.email) = lower($2)
     AND NOT EXISTS (SELECT 1 FROM students s WHERE s.tenant_id = u.tenant_id AND s.user_id = u.id)
     AND NOT EXISTS (SELECT 1 FROM student_users s WHERE s.tenant_id = u.tenant_id AND s.user_id = u.id)
     ORDER BY u.id LIMIT 1`, [req.tenant, email],
  );
  res.json({ success: true, data: rows[0] || null });
});

router.get("/stats", async (req, res) => {
  const [stats, classes] = await Promise.all([
    pool.query(
      `SELECT count(*) AS total_applications, count(*) FILTER (WHERE status = 'inquiry') AS inquiry_count,
        count(*) FILTER (WHERE status = 'submitted') AS submitted_count,
        count(*) FILTER (WHERE status = 'under_review') AS under_review_count,
        count(*) FILTER (WHERE status = 'shortlisted') AS shortlisted_count,
        count(*) FILTER (WHERE status = 'interview_scheduled') AS interview_scheduled_count,
        count(*) FILTER (WHERE status = 'approved') AS approved_count,
        count(*) FILTER (WHERE status = 'rejected') AS rejected_count,
        count(*) FILTER (WHERE status = 'enrolled') AS enrolled_count,
        count(*) FILTER (WHERE status = 'waitlisted') AS waitlisted_count,
        count(*) FILTER (WHERE status = 'withdrawn') AS withdrawn_count,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days') AS this_week,
        count(*) FILTER (WHERE status = 'approved' OR EXISTS
          (SELECT 1 FROM admission_offers o WHERE o.application_id = a.id)) AS offers_count
       FROM admission_applications a WHERE tenant_id = $1`, [req.tenant],
    ),
    pool.query(`SELECT coalesce(applying_class_name, 'Unassigned') AS class_name, count(*) AS count
                FROM admission_applications WHERE tenant_id = $1 GROUP BY applying_class_name ORDER BY count DESC`, [req.tenant]),
  ]);
  res.json({ success: true, data: { summary: stats.rows[0], byClass: classes.rows } });
});

function filterApplications(req) {
  const params = [req.tenant];
  const conditions = ["a.tenant_id = $1"];
  const exactFilters = { status: "status", academicYear: "academic_year", source: "source" };
  for (const [key, column] of Object.entries(exactFilters)) {
    if (typeof req.query[key] === "string" && req.query[key]) {
      params.push(req.query[key]);
      conditions.push(`${key === "source" ? "coalesce(a.source, 'Website')" : `a.${column}`} = $${params.length}`);
    }
  }
  for (const [key, expression] of [
    ["className", "a.applying_class_name"],
    ["search", "concat_ws(' ', a.application_number, a.first_name, a.last_name, a.parent_name, a.parent_phone, a.id::text)"],
  ]) {
    const value = req.query[key];
    if (typeof value === "string" && value.trim()) {
      params.push(`%${value.trim().replace(/[\\%_]/g, "\\$&")}%`);
      conditions.push(`${expression} ILIKE $${params.length}`);
    }
  }
  return { params, where: conditions.join(" AND ") };
}

router.get("/applications", async (req, res) => {
  const { params, where } = filterApplications(req);
  const page = Math.min(1_000_000_000, Math.max(1, parseInt(req.query.page, 10) || 1));
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const count = await pool.query(`SELECT count(*) FROM admission_applications a WHERE ${where}`, params);
  const total = Number(count.rows[0].count);
  const result = await pool.query(
    `SELECT a.*, a.date_of_birth::text AS date_of_birth, a.interview_date::date::text AS interview_date,
       (SELECT count(*)::int FROM admission_documents d WHERE d.application_id = a.id) AS document_count,
       (SELECT reference FROM admission_offers o WHERE o.application_id = a.id) AS offer_reference
     FROM admission_applications a WHERE ${where} ORDER BY created_at DESC NULLS LAST, id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, (page - 1) * limit],
  );
  res.json({ success: true, data: result.rows, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
});

router.get("/export", async (req, res) => {
  const { params, where } = filterApplications(req);
  const { rows } = await pool.query(
    `SELECT a.application_number, a.first_name, a.last_name, a.applying_class_name, a.academic_year,
            a.parent_name, a.parent_phone, a.parent_email, a.source, a.status
     FROM admission_applications a WHERE ${where} ORDER BY created_at DESC NULLS LAST, id DESC`, params,
  );
  const cell = value => {
    const input = String(value ?? "");
    return `"${(/^[\s]*[=+\-@]/.test(input) || /^[\r\n\t]/.test(input) ? `'${input}` : input).replace(/"/g, '""')}"`;
  };
  await audit(req, "EXPORT", null, { count: rows.length });
  res.type("text/csv").attachment("admissions.csv").send(
    ["Reference,First name,Last name,Class,Academic year,Guardian,Phone,Email,Source,Status",
      ...rows.map(row => Object.values(row).map(cell).join(","))].join("\r\n"),
  );
});

router.post("/applications", applicationUpload, createApplication);
router.get("/applications/:id", async (req, res) => {
  const result = await pool.query(
    `SELECT a.*, a.date_of_birth::text AS date_of_birth, a.interview_date::date::text AS interview_date,
       s.admission_number AS admitted_student_admission_number,
       s.first_name AS student_first_name, s.last_name AS student_last_name
     FROM admission_applications a LEFT JOIN students s ON s.id = a.admitted_student_id AND s.tenant_id = a.tenant_id
     WHERE a.tenant_id = $1 AND a.id::text = $2`, [req.tenant, req.params.id],
  );
  if (!result.rows.length) fail(404, "Admission application not found.");
  res.json({ success: true, data: result.rows[0] });
});

router.put("/applications/:id", async (req, res) => {
  const values = applicationFields(bodyOf(req), "edit");
  const app = await transaction(async db => {
    const existing = await getApplication(db, req.tenant, req.params.id, true);
    if (existing.status === "enrolled" || existing.admitted_student_id) fail(409, "Enrolled applications are read-only.");
    const required = existing.status === "inquiry" ? ["parent_name", "parent_phone"] :
      ["parent_name", "parent_phone", "date_of_birth", "gender", "applying_class_name"];
    if (required.some(field => field in values && !values[field])) fail(400, "Required applicant fields cannot be cleared.");
    await resolveApplicationFields(db, req.tenant, values, existing);
    const updated = await saveFields(db, req.tenant, existing.id, values);
    if (values.assigned_to && String(existing.assigned_to) !== String(values.assigned_to)) {
      await db.query(
        `INSERT INTO notifications (tenant_id,user_id,title,body,type,action_url)
         VALUES ($1,$2,'Admission application assigned',$3,'admissions','/admissions')`,
        [req.tenant, values.assigned_to, `Application ${existing.application_number} was assigned to you.`],
      );
    }
    return updated;
  });
  await audit(req, "UPDATE", app.id, { fields: Object.keys(values) });
  res.json({ success: true, message: "Admission application updated successfully.", data: app });
});

router.patch("/applications/:id/status", async (req, res) => {
  const { status, expectedStatus, reviewNotes, decisionRemarks } = bodyOf(req);
  if (typeof status !== "string" || !Object.hasOwn(transitions, status) || status === "enrolled") fail(400, "Invalid status. Enrollment requires the enroll endpoint.");
  const result = await transaction(async db => {
    const app = await getApplication(db, req.tenant, req.params.id, true);
    if (status === "interview_scheduled" && !app.interview_date) fail(400, "Schedule an interview date before moving to this stage.");
    if (expectedStatus && expectedStatus !== app.status && status !== app.status) fail(409, "The application stage changed. Refresh and retry.");
    const fields = {};
    if (reviewNotes !== undefined) fields.review_notes = text(reviewNotes, "Review notes", 3000);
    if (decisionRemarks !== undefined) fields.decision_remarks = text(decisionRemarks, "Decision remarks", 3000);
    return statusChange(db, req.tenant, app, status, req.user.id, fields);
  });
  await audit(req, "STATUS_CHANGE", result.id, { status });
  res.json({ success: true, message: "Application stage updated.", data: result });
});

router.post("/applications/:id/interview", async (req, res) => {
  const { interviewDate, interviewNotes } = bodyOf(req);
  const interview = date(interviewDate, "Interview date", "future");
  const application = await transaction(async db => {
    const app = await getApplication(db, req.tenant, req.params.id, true);
    const values = { interview_date: interview };
    if (interviewNotes !== undefined) values.interview_notes = text(interviewNotes, "Interview notes", 3000);
    return statusChange(db, req.tenant, app, "interview_scheduled", req.user.id, values);
  });
  await audit(req, "UPDATE", application.id, { action: "schedule_interview", interviewDate: interview });
  res.json({ success: true, message: "Interview scheduled successfully.", data: application });
});

router.post("/applications/:id/enroll", async (req, res) => {
  const data = await transaction(async db => enroll(
    db, req.tenant, await getApplication(db, req.tenant, req.params.id, true), req.user.id, bodyOf(req),
  ));
  await audit(req, "ENROLL", data.student.id, { applicationId: data.application.id, enrollmentId: data.enrollment.id }, "student");
  res.status(201).json({ success: true, message: "Student successfully enrolled from application.", data });
});

router.delete("/applications/:id", async (req, res) => {
  const result = await pool.query(
    `DELETE FROM admission_applications WHERE tenant_id = $1 AND id::text = $2
       AND status <> 'enrolled' AND admitted_student_id IS NULL RETURNING id`, [req.tenant, req.params.id],
  );
  if (!result.rowCount) fail(404, "Application not found or cannot be deleted once enrolled.");
  await audit(req, "DELETE", result.rows[0].id);
  res.json({ success: true, message: "Admission application removed." });
});

router.post("/applications/:id/confirmation", async (req, res) => {
  const confirmation = await confirmApplication(req.tenant, req.params.id);
  res.json({ success: true, confirmation });
});

router.get("/documents", async (req, res) => {
  const { params, where } = filterApplications(req);
  const status = req.query.documentStatus;
  let filter = "";
  if (["pending", "verified", "rejected"].includes(status)) {
    params.push(status);
    filter = ` AND d.status = $${params.length}`;
  }
  const page = Math.min(1_000_000_000, Math.max(1, parseInt(req.query.page, 10) || 1));
  const result = await pool.query(
    `SELECT d.id, d.application_id, d.kind, d.file_name, d.status, d.review_notes, d.created_at,
            a.application_number, a.first_name, a.last_name, a.applying_class_name,
            a.status AS application_status, count(*) OVER() AS total
     FROM admission_documents d JOIN admission_applications a ON a.id = d.application_id
     WHERE ${where}${filter} ORDER BY d.created_at DESC, d.id DESC LIMIT 30 OFFSET $${params.length + 1}`,
    [...params, (page - 1) * 30],
  );
  res.json({ success: true, data: result.rows, pagination: { page, totalPages: Math.ceil(Number(result.rows[0]?.total || 0) / 30) } });
});

router.get(["/:id/documents", "/applications/:id/documents"], async (req, res) => {
  const app = await getApplication(pool, req.tenant, req.params.id);
  const { rows } = await pool.query(`SELECT ${documentColumns} FROM admission_documents WHERE application_id = $1 ORDER BY kind`, [app.id]);
  res.json({ success: true, applicationId: app.id, applicationNumber: app.application_number, count: rows.length, data: rows });
});

router.post("/applications/:id/documents", upload.single("file"), async (req, res) => {
  const file = validateDocument(bodyOf(req).kind, req.file);
  const data = await transaction(async db => {
    const app = await getApplication(db, req.tenant, req.params.id, true);
    const document = await saveDocument(db, app, file);
    if (app.status === "approved" || app.status === "rejected") {
      await statusChange(db, req.tenant, app, "under_review", req.user.id);
    }
    return document;
  });
  await audit(req, "UPDATE", data.application_id, { document: data.kind, action: "upload_document" });
  res.status(201).json({ success: true, data });
});

router.get("/applications/:id/documents/:documentId", async (req, res) => {
  const { documentId } = req.params;
  if (!validId(documentId)) fail(400, "Invalid document ID.");
  const doc = (await pool.query(
    `SELECT d.file_name, d.mime_type, d.content FROM admission_documents d
     JOIN admission_applications a ON a.id = d.application_id
     WHERE a.tenant_id = $1 AND a.id::text = $2 AND d.id::text = $3`, [req.tenant, req.params.id, documentId.toLowerCase()],
  )).rows[0];
  if (!doc) fail(404, "Document not found.");
  res.set("Cache-Control", "private, no-store").attachment(doc.file_name).type(doc.mime_type).send(doc.content);
});

router.patch("/applications/:id/documents/:documentId", async (req, res) => {
  const { documentId } = req.params;
  if (!validId(documentId)) fail(400, "Invalid document ID.");
  const { status, reviewNotes } = bodyOf(req);
  if (!["verified", "rejected"].includes(status)) fail(400, "Invalid document decision.");
  const notes = text(reviewNotes, "Document review notes", 3000);
  const data = await transaction(async db => {
    const app = await getApplication(db, req.tenant, req.params.id, true);
    if (app.status === "enrolled" || app.admitted_student_id) fail(409, "Enrolled applications are read-only.");
    const document = (await db.query(
      `UPDATE admission_documents SET status = $3, review_notes = $4, reviewed_by = $5, reviewed_at = now()
       WHERE application_id = $1 AND id::text = $2 RETURNING ${documentColumns}`,
      [app.id, documentId.toLowerCase(), status, notes, req.user.id],
    )).rows[0];
    if (!document) fail(404, "Document not found.");
    const { rows } = await db.query("SELECT kind, status FROM admission_documents WHERE application_id = $1", [app.id]);
    const complete = rows.every(row => row.status === "verified") && ["birthCert", "idProof"].every(kind => rows.some(row => row.kind === kind));
    const nextStatus = complete ? "approved" : status === "rejected" ? "rejected" : null;
    let application = app;
    if (nextStatus && (transitions[app.status]?.includes(nextStatus) || nextStatus === app.status)) {
      application = await statusChange(db, req.tenant, app, nextStatus, req.user.id);
    }
    return { document, application };
  });
  await audit(req, "UPDATE", data.application.id, { document: data.document.kind, status, applicationStatus: data.application.status });
  res.json({ success: true, data });
});

router.get("/applications/:id/offer", async (req, res) => {
  const app = await getApplication(pool, req.tenant, req.params.id);
  const offer = (await pool.query("SELECT * FROM admission_offers WHERE application_id = $1", [app.id])).rows[0];
  const fees = offer?.snapshot.fees || await feeSchedule(pool, req.tenant, app.class_id, app.academic_year_id, app.academic_year);
  res.json({ success: true, data: { offer: offer || null, fees } });
});

router.post("/applications/:id/offer", async (req, res) => {
  const data = await transaction(async db => {
    let app = await getApplication(db, req.tenant, req.params.id, true);
    let offer = (await db.query("SELECT * FROM admission_offers WHERE application_id = $1", [app.id])).rows[0];
    if (app.status !== "approved") app = await statusChange(db, req.tenant, app, "approved", req.user.id);
    else await assertNoPendingDocuments(db, app.id);
    if (!app.applying_class_name || !app.academic_year) fail(400, "Set the class and academic year before generating an offer.");
    if (!offer || !offer.sent_at) {
      const fees = await feeSchedule(db, req.tenant, app.class_id, app.academic_year_id, app.academic_year);
      const school = (await db.query("SELECT school_name FROM tenants WHERE id = $1", [req.tenant])).rows[0].school_name;
      const snapshot = {
        school, fees, totalPaise: fees.reduce((sum, fee) => sum + Number(fee.amount_paise), 0),
        student: [app.first_name, app.last_name].filter(Boolean).join(" "), parent: app.parent_name,
        className: app.applying_class_name, year: app.academic_year, email: app.parent_email,
      };
      offer = (await db.query(
        `INSERT INTO admission_offers (application_id, reference, snapshot) VALUES ($1, $2, $3)
         ON CONFLICT (application_id) DO UPDATE SET snapshot = excluded.snapshot RETURNING *`,
        [app.id, `OFF-${app.application_number}`, snapshot],
      )).rows[0];
    }
    return { offer, application: app };
  });
  await audit(req, "UPDATE", data.application.id, { action: "generate_offer", reference: data.offer.reference });
  res.json({ success: true, data });
});

router.get("/applications/:id/offer/pdf", async (req, res) => {
  const app = await getApplication(pool, req.tenant, req.params.id);
  const offer = (await pool.query("SELECT * FROM admission_offers WHERE application_id = $1", [app.id])).rows[0];
  if (!offer) fail(404, "Generate an offer first.");
  res.set("Cache-Control", "private, no-store").attachment(`${offer.reference}.pdf`).type("application/pdf").send(await offerPdf(offer));
});

router.post("/applications/:id/offer/send", async (req, res) => {
  const offer = await transaction(async db => {
    const app = await getApplication(db, req.tenant, req.params.id, true);
    if (app.status !== "approved") fail(409, "Only approved applications can be emailed an offer.");
    const saved = (await db.query("SELECT * FROM admission_offers WHERE application_id = $1", [app.id])).rows[0];
    if (!saved) fail(404, "Generate an offer first.");
    if (saved.sent_at) return saved;
    if (!saved.snapshot.email) fail(400, "Add a guardian email and regenerate the offer first.");
    const pdf = await offerPdf(saved);
    await sendEmail({
      to: saved.snapshot.email, key: `admissions-offer/${app.id}`, subject: `Admission offer ${saved.reference}`,
      message: "Please find your admission offer attached.", attachment: { filename: `${saved.reference}.pdf`, content: pdf.toString("base64") },
    });
    return (await db.query("UPDATE admission_offers SET sent_at = now() WHERE application_id = $1 RETURNING *", [app.id])).rows[0];
  });
  await audit(req, "UPDATE", offer.application_id, { action: "email_offer", reference: offer.reference });
  res.json({ success: true, data: offer });
});

router.post("/assistant", async (req, res) => {
  const question = text(bodyOf(req).message, "Question", 500, true);
  const { classes, years } = await options(req.tenant);
  const current = years.find(year => year.is_current);
  const facts = [
    `Available classes: ${classes.map(item => item.name).join(", ") || "none configured"}.`,
    `Current academic year: ${current?.name || "not configured"}.`,
    "The application form collects applicant and guardian details, a birth certificate, identity proof and an optional report card.",
    "Fees depend on the school's active fee schedule. Staff can check the Offer Generator; applicants can ask the admissions office.",
  ];
  let reply = /fee|cost|tuition/i.test(question) ? facts[3] :
    /class|grade|year/i.test(question) ? facts.slice(0, 2).join(" ") :
      /apply|admission|document/i.test(question) ? facts[2] :
        "I can help with classes, fees, documents, and the application process. You can also register an inquiry below.";
  let mode = "faq";
  if (process.env.OPENAI_API_KEY && process.env.ADMISSIONS_AI_MODEL) {
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.ADMISSIONS_AI_MODEL, max_completion_tokens: 250,
          messages: [
            { role: "system", content: `Briefly answer admissions questions using only these school facts. Do not infer deadlines, guarantees or fee amounts; refer unknowns to the admissions office. ${facts.join(" ")}` },
            { role: "user", content: question },
          ],
        }),
      });
      const answer = response.ok && (await response.json()).choices?.[0]?.message?.content?.trim();
      if (answer) {
        reply = answer;
        mode = "ai";
      }
    } catch {
      // The tenant-specific FAQ remains available when the provider is down.
    }
  }
  res.json({ success: true, data: { reply, mode } });
});

router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: "Document upload exceeds the file or field limits." });
  }
  if (err.code === "23505") return res.status(409).json({ success: false, message: "A record with this admission number or account already exists." });
  if (["22P02", "22001", "22007", "23502", "23503", "23514"].includes(err.code)) {
    return res.status(400).json({ success: false, message: "One or more admissions fields are invalid." });
  }
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ success: false, message: err.message });
  next(err);
});

module.exports = router;
