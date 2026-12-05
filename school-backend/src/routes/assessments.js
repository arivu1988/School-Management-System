const express = require("express");
const pool = require("../config/db");
const { authenticateToken, requireRole } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");
const {
  managementRoles, isUuid, canManageAssignments, isStudent, getStudentIdForUser, courseJoins, courseStudentFilter,
} = require("../utils/lms");

const router = express.Router();

router.use(authenticateToken);

function tenantIdOf(req) {
  return req.user?.tenantId;
}

const assessmentStudentScope = `a.status = 'published' AND (
  a.course_id IS NULL OR (c.status = 'published' AND ${courseStudentFilter})
)`;

// GET /api/assessments or /api/lms/assessments
// List all online assessments
router.get("/", async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  if (!tenantId) {
    return res.status(401).json({ success: false, message: "Tenant authentication required." });
  }

  try {
    const { course_id, status } = req.query;
    if (course_id !== undefined && !isUuid(course_id)) {
      return res.status(400).json({ success: false, message: "Invalid course ID." });
    }
    const staff = canManageAssignments(req);
    const studentId = !staff && isStudent(req) ? await getStudentIdForUser(req) : null;
    if (!staff && !studentId) return res.status(403).json({ success: false, message: "Assessment access denied." });
    const query = `
      SELECT ${staff ? "a.*" : "a.id, a.course_id, a.title, a.description, a.due_date, a.total_marks, a.time_limit_mins, a.status"},
             c.title AS course_title,
             u.first_name AS teacher_first_name, u.last_name AS teacher_last_name,
             (SELECT COUNT(*) FROM lms_assessment_submissions s WHERE s.tenant_id = a.tenant_id AND s.assessment_id = a.id) AS submission_count
      FROM lms_assessments a
      LEFT JOIN lms_courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
      ${courseJoins}
      LEFT JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.teacher_id
      WHERE a.tenant_id = $1 AND ($2::uuid IS NULL OR a.course_id = $2)
        AND ($3::uuid IS NULL OR (${assessmentStudentScope}))
        AND ($4::text IS NULL OR a.status = $4)
      ORDER BY a.id DESC
    `;
    if (status !== undefined && typeof status !== "string") {
      return res.status(400).json({ success: false, message: "Invalid assessment status." });
    }
    const result = await pool.query(query, [tenantId, course_id ?? null, studentId, status ?? null]);
    return res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
      assessments: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/assessments/:id
// Get assessment detail with questions
router.get("/:id", async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  const { id } = req.params;

  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid assessment ID." });
  }

  try {
    const staff = canManageAssignments(req);
    const studentId = !staff && isStudent(req) ? await getStudentIdForUser(req) : null;
    if (!staff && !studentId) return res.status(403).json({ success: false, message: "Assessment access denied." });
    const result = await pool.query(
      `SELECT a.*, c.title AS course_title,
              u.first_name AS teacher_first_name, u.last_name AS teacher_last_name
       FROM lms_assessments a
       LEFT JOIN lms_courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
       ${courseJoins}
       LEFT JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.teacher_id
       WHERE a.tenant_id = $1 AND a.id = $2 AND ($3::uuid IS NULL OR (${assessmentStudentScope}))`,
      [tenantId, id, studentId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Assessment not found." });
    }

    const data = result.rows[0];
    if (!staff && Array.isArray(data.questions)) {
      data.questions = data.questions.map(({ id: questionId, text, question, type, options, marks }) => ({
        id: questionId, text, question, type, options, marks,
      }));
    }
    return res.json({
      success: true,
      data,
      assessment: data,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/assessments
// Create online assessment
router.post("/", requireRole(...managementRoles), async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  const {
    course_id,
    title,
    description,
    total_marks = 100,
    passing_marks = 40,
    due_date,
    time_limit_mins = 60,
    questions = [],
    status = "published",
  } = req.body;

  if (!title || typeof title !== "string" || !title.trim()) {
    return res.status(400).json({ success: false, message: "Assessment title is required." });
  }
  if (course_id && !isUuid(course_id)) {
    return res.status(400).json({ success: false, message: "Invalid course ID." });
  }

  try {
    if (course_id) {
      const course = await pool.query("SELECT id FROM lms_courses WHERE tenant_id = $1 AND id = $2", [tenantId, course_id]);
      if (!course.rowCount) return res.status(404).json({ success: false, message: "Course not found." });
    }
    const result = await pool.query(
      `INSERT INTO lms_assessments
         (tenant_id, course_id, title, description, teacher_id, total_marks,
          passing_marks, due_date, time_limit_mins, questions, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        tenantId,
        course_id || null,
        title.trim(),
        description?.trim() || null,
        req.user.id,
        parseFloat(total_marks) || 100,
        parseFloat(passing_marks) || 40,
        due_date || null,
        parseInt(time_limit_mins) || 60,
        JSON.stringify(questions),
        status || "published",
      ]
    );

    await logAudit(req, {
      action: "CREATE",
      entityType: "assessment",
      entityId: result.rows[0].id,
      details: { title },
    });

    return res.status(201).json({
      success: true,
      message: "Assessment created successfully.",
      data: result.rows[0],
      assessment: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/assessments/:id
// Update assessment
router.put("/:id", requireRole(...managementRoles), async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  const { id } = req.params;

  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid assessment ID." });
  }

  const {
    title,
    description,
    total_marks,
    passing_marks,
    due_date,
    time_limit_mins,
    questions,
    status,
  } = req.body;

  try {
    const result = await pool.query(
      `UPDATE lms_assessments
       SET
         title = COALESCE($1, title),
         description = COALESCE($2, description),
         total_marks = COALESCE($3, total_marks),
         passing_marks = COALESCE($4, passing_marks),
         due_date = COALESCE($5, due_date),
         time_limit_mins = COALESCE($6, time_limit_mins),
         questions = COALESCE($7, questions),
         status = COALESCE($8, status)
       WHERE tenant_id = $9 AND id = $10
       RETURNING *`,
      [
        title?.trim() || null,
        description !== undefined ? description : null,
        total_marks ? parseFloat(total_marks) : null,
        passing_marks ? parseFloat(passing_marks) : null,
        due_date || null,
        time_limit_mins ? parseInt(time_limit_mins) : null,
        questions ? JSON.stringify(questions) : null,
        status || null,
        tenantId,
        id,
      ]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Assessment not found." });
    }

    return res.json({
      success: true,
      message: "Assessment updated successfully.",
      data: result.rows[0],
      assessment: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/assessments/:id
router.delete("/:id", requireRole("super_admin", "school_admin"), async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  const { id } = req.params;

  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid assessment ID." });
  }

  try {
    const result = await pool.query(
      `DELETE FROM lms_assessments WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [tenantId, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Assessment not found." });
    }

    return res.json({
      success: true,
      message: "Assessment deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/assessments/:id/submit
// Student submits assessment answers
router.post("/:id/submit", async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  const { id } = req.params;
  const { answers } = req.body;

  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid assessment ID." });
  }

  try {
    const studentId = isStudent(req) ? await getStudentIdForUser(req) : null;
    if (!studentId) {
      return res.status(403).json({ success: false, message: "Only logged-in students can submit assessments." });
    }
    const assessRes = await pool.query(
      `SELECT a.id FROM lms_assessments a
       LEFT JOIN lms_courses c ON c.tenant_id = a.tenant_id AND c.id = a.course_id
       ${courseJoins}
       WHERE a.tenant_id = $1 AND a.id = $2 AND (${assessmentStudentScope})`,
      [tenantId, id, studentId]
    );

    if (assessRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Assessment not found." });
    }

    const result = await pool.query(
      `INSERT INTO lms_assessment_submissions
         (tenant_id, assessment_id, student_id, answers, status, submitted_at)
       VALUES ($1, $2, $3, $4, 'submitted', NOW())
       RETURNING *`,
      [
        tenantId,
        id,
        studentId,
        JSON.stringify(answers || {}),
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Assessment submitted successfully.",
      data: result.rows[0],
      submission: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/assessments/:id/submissions
// View student submissions for an assessment
router.get("/:id/submissions", requireRole(...managementRoles), async (req, res, next) => {
  const tenantId = tenantIdOf(req);
  const { id } = req.params;

  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid assessment ID." });
  }

  try {
    const result = await pool.query(
      `SELECT s.*, st.first_name AS student_first_name, st.last_name AS student_last_name,
              st.student_id AS student_code
       FROM lms_assessment_submissions s
       LEFT JOIN students st ON st.tenant_id = s.tenant_id AND st.id = s.student_id
       WHERE s.tenant_id = $1 AND s.assessment_id = $2
       ORDER BY s.submitted_at DESC`,
      [tenantId, id]
    );

    return res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
      submissions: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
