const express = require("express");
const pool = require("../config/db");
const { requireRole } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");
const {
  managementRoles, isUuid, canManageAssignments, isStudent, requireTenant, getStudentIdForUser,
  currentEnrollment, courseAudience, courseJoins, courseStudentFilter,
} = require("../utils/lms");

const router = express.Router();
const manage = requireRole(...managementRoles);
const statuses = ["draft", "published", "closed"];
const maxTextLength = 10000;
const maxUrlLength = 2048;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function text(value, field, limit = maxTextLength) {
  if (value == null) return null;
  if (typeof value !== "string" || value.includes("\0")) fail(400, `${field} must be text.`);
  const trimmed = value.trim();
  if ([...trimmed].length > limit) fail(400, `${field} must be ≤ ${limit} characters.`);
  return trimmed || null;
}

function attachment(value) {
  const url = text(value, "Attachment URL", maxUrlLength);
  if (!url) return null;
  try {
    if (["http:", "https:"].includes(new URL(url).protocol) && /^https?:\/\//i.test(url)) return url;
  } catch {
    // Report invalid or unsupported URLs as field errors.
  }
  fail(400, "Attachment URL must be an HTTP or HTTPS URL.");
}

function marks(value) {
  if (!["string", "number"].includes(typeof value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value).trim())) return NaN;
  return Number(value);
}

function dueDate(value) {
  const format = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/;
  if (typeof value === "string" && format.test(value) && !value.startsWith("0000")) {
    const day = value.slice(0, 10);
    const timestamp = Date.parse(day);
    if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day && Number.isFinite(Date.parse(value))) {
      return value.length === 10 ? `${value}T00:00:00Z` : value;
    }
  }
  fail(400, "Due date must be a valid ISO date (YYYY-MM-DD) or timestamp with a timezone.");
}

function assignmentFields(body, creating) {
  const fields = {};
  const missingRequired = ["courseId", "title", "dueDate"].some((key) => {
    const value = body[key];
    return (creating || key in body) && (value == null || (typeof value === "string" && !value.trim()));
  });
  if (missingRequired) {
    fail(400, "courseId, title, and dueDate are required.");
  }
  if (creating || "courseId" in body) {
    if (!isUuid(body.courseId)) fail(400, "Invalid courseId.");
    fields.course_id = body.courseId.toLowerCase();
  }
  if (creating || "title" in body) fields.title = text(body.title, "Title", 200);
  if (creating || "dueDate" in body) fields.due_date = dueDate(body.dueDate);
  if (creating || "maxMarks" in body) {
    fields.max_marks = "maxMarks" in body ? marks(body.maxMarks) : 100;
    if (!(fields.max_marks > 0 && fields.max_marks <= 9999.99)) {
      fail(400, "Total marks must be between 0.01 and 9999.99 with up to two decimal places.");
    }
  }
  if (creating || "description" in body) fields.description = text(body.description, "Description");
  if (creating || "attachmentUrl" in body) fields.attachment_url = attachment(body.attachmentUrl);
  if (creating || "status" in body) {
    fields.status = "status" in body ? body.status : "published";
    if (!statuses.includes(fields.status)) fail(400, "Invalid assignment status.");
  }
  if (!Object.keys(fields).length) fail(400, "Provide at least one assignment field to update.");
  return fields;
}

function assignmentHandler(handler) {
  return async (req, res, next) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    try {
      if (req.params.id && !isUuid(req.params.id)) fail(400, "Invalid ID.");
      await handler(req, res, tenantId);
    } catch (error) {
      if ([400, 403, 404, 409].includes(error.status)) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      next(error);
    }
  };
}

async function transaction(work) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const row = await work(db);
    await db.query("COMMIT");
    return row;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

async function checkCourse(db, tenantId, courseId) {
  const course = await db.query("SELECT id FROM lms_courses WHERE tenant_id = $1 AND id = $2 FOR KEY SHARE", [tenantId, courseId]);
  if (!course.rowCount) fail(404, "Course not found.");
}

const assignmentColumns = `a.*, c.title AS course_title, c.course_code,
  subj.name AS subject_name, cm.name AS class_name,
  NULLIF(TRIM(CONCAT_WS(' ', teacher.first_name, teacher.last_name)), '') AS teacher_name`;
const assignmentFrom = `FROM lms_assignments a
  JOIN lms_courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
  ${courseJoins}`;

router.get("/assignments", assignmentHandler(async (req, res, tenantId) => {
  const { courseId, status = "published" } = req.query;
  if (courseId !== undefined && !isUuid(courseId)) fail(400, "Invalid courseId.");
  if (status !== "all" && !statuses.includes(status)) fail(400, "Invalid assignment status.");
  const staff = canManageAssignments(req);
  const studentId = !staff && isStudent(req) ? await getStudentIdForUser(req) : null;
  if (!staff && !studentId) fail(403, "No linked student record or assignment management access.");
  const params = [tenantId, status === "all" ? null : status, studentId, courseId ?? null];
  const result = await pool.query(
    `SELECT ${assignmentColumns},
       (SELECT COUNT(*)::int FROM students s ${currentEnrollment} WHERE ${courseAudience}) AS total_students,
       stats.submission_count, stats.graded_count,
       (own.id IS NOT NULL) AS submitted, own.status AS submission_status,
       own.marks_obtained, own.feedback, own.submission_text, own.attachment_url AS submission_attachment_url
     ${assignmentFrom}
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS submission_count, COUNT(*) FILTER (WHERE status = 'graded')::int AS graded_count
       FROM lms_submissions WHERE assignment_id = a.id AND tenant_id = a.tenant_id
     ) stats ON TRUE
     LEFT JOIN lms_submissions own ON own.tenant_id = a.tenant_id AND own.assignment_id = a.id AND own.student_id = $3
     WHERE a.tenant_id = $1 AND ($2::text IS NULL OR a.status = $2)
       AND ($4::uuid IS NULL OR a.course_id = $4)
       AND ($3::uuid IS NULL OR (a.status IN ('published', 'closed') AND c.status = 'published' AND ${courseStudentFilter}))
     ORDER BY a.due_date ASC NULLS LAST, a.id`,
    params
  );
  res.json({ success: true, data: result.rows });
}));

router.post("/assignments", manage, assignmentHandler(async (req, res, tenantId) => {
  const fields = assignmentFields(req.body || {}, true);
  const data = await transaction(async (db) => {
    await checkCourse(db, tenantId, fields.course_id);
    const result = await db.query(
      `INSERT INTO lms_assignments (tenant_id, course_id, title, due_date, max_marks, description, attachment_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [tenantId, fields.course_id, fields.title, fields.due_date, fields.max_marks, fields.description, fields.attachment_url, fields.status]
    );
    return result.rows[0];
  });
  await logAudit(req, {
    action: "CREATE", entityType: "lms_assignment", entityId: data.id,
    details: { courseId: data.course_id, title: data.title, dueDate: data.due_date },
  });
  res.status(201).json({ success: true, message: "Assignment created successfully.", data });
}));

router.get("/assignments/:id", assignmentHandler(async (req, res, tenantId) => {
  const staff = canManageAssignments(req);
  const studentId = !staff && isStudent(req) ? await getStudentIdForUser(req) : null;
  if (!staff && !studentId) fail(403, "No linked student record or assignment management access.");
  const result = await pool.query(
    `SELECT ${assignmentColumns}, COALESCE((
       SELECT json_agg(submission ORDER BY submission.submitted_at DESC, submission.id)
       FROM (
         SELECT sub.*, s.admission_number, s.first_name, s.last_name,
           COALESCE(enrolled_class.name, s.class_name) AS class_name,
           COALESCE(enrollment.section, s.section) AS section,
           COALESCE(enrollment.roll_number, s.roll_number) AS roll_number
         FROM lms_submissions sub
         JOIN students s ON s.tenant_id = sub.tenant_id AND s.id = sub.student_id
         ${currentEnrollment}
         LEFT JOIN class_masters enrolled_class ON enrolled_class.tenant_id = s.tenant_id
           AND enrolled_class.id = COALESCE(enrollment.class_master_id, s.class_id)
         WHERE sub.tenant_id = a.tenant_id AND sub.assignment_id = a.id AND ($3::uuid IS NULL OR sub.student_id = $3)
       ) submission
     ), '[]'::json) AS submissions
     ${assignmentFrom}
     WHERE a.tenant_id = $1 AND a.id = $2
       AND ($3::uuid IS NULL OR (a.status IN ('published', 'closed') AND c.status = 'published' AND ${courseStudentFilter}))`,
    [tenantId, req.params.id, studentId]
  );
  if (!result.rowCount) fail(404, "Assignment not found.");
  res.json({ success: true, data: result.rows[0] });
}));

router.put("/assignments/:id", manage, assignmentHandler(async (req, res, tenantId) => {
  const fields = assignmentFields(req.body || {}, false);
  const { id } = req.params;
  const data = await transaction(async (db) => {
    if (fields.course_id) await checkCourse(db, tenantId, fields.course_id);
    const current = await db.query("SELECT * FROM lms_assignments WHERE tenant_id = $1 AND id = $2 FOR UPDATE", [tenantId, id]);
    if (!current.rowCount) fail(404, "Assignment not found.");
    const moving = fields.course_id && fields.course_id !== current.rows[0].course_id;
    if (moving || fields.max_marks !== undefined) {
      const { rows: [stats] } = await db.query(
        `SELECT COUNT(*)::int AS count, MAX(marks_obtained) AS highest_marks
         FROM lms_submissions WHERE tenant_id = $1 AND assignment_id = $2`, [tenantId, id]
      );
      if (moving && stats.count) fail(409, "An assignment with submissions cannot be moved to another course.");
      if (fields.max_marks < Number(stats.highest_marks)) fail(409, "Total marks cannot be lower than a recorded grade.");
    }
    const updates = Object.entries(fields);
    const result = await db.query(
      `UPDATE lms_assignments SET ${updates.map(([column], index) => `${column} = $${index + 3}`).join(", ")}
       WHERE tenant_id = $1 AND id = $2 RETURNING *`,
      [tenantId, id, ...updates.map(([, value]) => value)]
    );
    return result.rows[0];
  });
  await logAudit(req, {
    action: "UPDATE", entityType: "lms_assignment", entityId: id,
    details: { courseId: data.course_id, title: data.title, status: data.status },
  });
  res.json({ success: true, message: "Assignment updated successfully.", data });
}));

router.delete("/assignments/:id", manage, assignmentHandler(async (req, res, tenantId) => {
  const result = await pool.query(
    "DELETE FROM lms_assignments WHERE tenant_id = $1 AND id = $2 RETURNING id, course_id, title",
    [tenantId, req.params.id]
  );
  if (!result.rowCount) fail(404, "Assignment not found.");
  const data = result.rows[0];
  await logAudit(req, {
    action: "DELETE", entityType: "lms_assignment", entityId: data.id,
    details: { courseId: data.course_id, title: data.title },
  });
  res.json({ success: true, message: "Assignment deleted successfully.", data });
}));

router.post("/assignments/:id/submit", assignmentHandler(async (req, res, tenantId) => {
  const studentId = isStudent(req) ? await getStudentIdForUser(req) : null;
  if (!studentId) fail(403, "Only logged-in students can submit assignments.");
  const { id } = req.params;
  const submissionText = text(req.body?.submissionText, "Submission text");
  const attachmentUrl = attachment(req.body?.attachmentUrl);
  const { data, isLate } = await transaction(async (db) => {
    const result = await db.query(
      `SELECT a.status, COALESCE(a.due_date < clock_timestamp(), false) AS is_late
       ${assignmentFrom}
       WHERE a.tenant_id = $1 AND a.id = $2 AND a.status IN ('published', 'closed')
         AND c.status = 'published' AND ${courseStudentFilter}
       FOR UPDATE OF a`,
      [tenantId, id, studentId]
    );
    if (!result.rowCount) fail(404, "Assignment not found.");
    if (result.rows[0].status === "closed") fail(409, "This assignment is closed.");
    const isLate = result.rows[0].is_late;
    const submission = await db.query(
      `INSERT INTO lms_submissions (tenant_id, assignment_id, student_id, submission_text, attachment_url, status, submitted_at)
       VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())
       ON CONFLICT (tenant_id, assignment_id, student_id) DO UPDATE
         SET submission_text = EXCLUDED.submission_text, attachment_url = EXCLUDED.attachment_url,
           status = 'resubmitted', submitted_at = EXCLUDED.submitted_at,
           marks_obtained = NULL, feedback = NULL, graded_at = NULL
       RETURNING *`,
      [tenantId, id, studentId, submissionText, attachmentUrl, isLate ? "late" : "submitted"]
    );
    return { data: submission.rows[0], isLate };
  }).catch((error) => {
    if (error.code === "23503") fail(404, "Assignment or student no longer exists.");
    throw error;
  });
  await logAudit(req, {
    action: "CREATE", entityType: "lms_submission", entityId: data.id,
    details: { assignmentId: id, studentId, isLate },
  });
  res.json({ success: true, message: "Assignment submitted successfully.", data });
}));

router.post("/submissions/:id/grade", manage, assignmentHandler(async (req, res, tenantId) => {
  const { id } = req.params;
  const marksObtained = marks(req.body?.marksObtained);
  if (!Number.isFinite(marksObtained)) fail(400, "Valid non-negative marksObtained is required.");
  const feedback = text(req.body?.feedback, "Feedback");
  const data = await transaction(async (db) => {
    const result = await db.query(
      `SELECT COALESCE(a.max_marks, 100) AS max_marks
       FROM lms_submissions sub
       JOIN lms_assignments a ON a.tenant_id = sub.tenant_id AND a.id = sub.assignment_id
       WHERE sub.tenant_id = $1 AND sub.id = $2 FOR UPDATE OF a`,
      [tenantId, id]
    );
    if (!result.rowCount) fail(404, "Submission not found.");
    const max = Number(result.rows[0].max_marks);
    if (marksObtained > max || marksObtained > 9999.99) fail(400, `Marks cannot exceed max_marks (${max}).`);
    const updated = await db.query(
      `UPDATE lms_submissions SET marks_obtained = $3, feedback = $4, status = 'graded', graded_at = NOW()
       WHERE tenant_id = $1 AND id = $2 RETURNING *`,
      [tenantId, id, marksObtained, feedback]
    );
    if (!updated.rowCount) fail(404, "Submission not found.");
    return updated.rows[0];
  });
  await logAudit(req, {
    action: "UPDATE", entityType: "lms_grade", entityId: id,
    details: { assignmentId: data.assignment_id, studentId: data.student_id, marksObtained, feedback },
  });
  res.json({ success: true, message: "Submission graded successfully.", data });
}));

module.exports = router;
