const express = require("express");
const pool = require("../config/db");
const { authenticateToken, requireRole } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");
const assignmentRoutes = require("./lmsAssignments");
const {
  managementRoles, isUuid, canManageAssignments, isStudent, requireTenant, getStudentIdForUser,
  courseJoins, courseStudentFilter, currentEnrollment, courseAudience,
} = require("../utils/lms");

const router = express.Router();
const manage = requireRole(...managementRoles);
const courseFields = `c.*, c.course_code AS code, cm.name AS class_name, subj.name AS subject_name,
  teacher.first_name AS teacher_first_name, teacher.last_name AS teacher_last_name,
  NULLIF(TRIM(CONCAT_WS(' ', teacher.first_name, teacher.last_name)), '') AS teacher_name`;

router.use(authenticateToken);
router.use(assignmentRoutes);

function route(handler) {
  return async (req, res, next) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    try {
      if (req.params.id && !isUuid(req.params.id)) return respondError(res, 400, "Invalid ID.");
      await handler(req, res, tenantId);
    } catch (error) {
      next(error);
    }
  };
}

function respondError(res, status, message) {
  return res.status(status).json({ success: false, message });
}

async function listCourses(req, res, tenantId) {
  const { classId, teacherId, status = "published", search } = req.query;
  if ([classId, teacherId].some((id) => id !== undefined && !isUuid(id))) {
    return respondError(res, 400, "Invalid class or teacher ID.");
  }
  if (!["published", "draft", "archived", "all"].includes(status) || (search !== undefined && typeof search !== "string")) {
    return respondError(res, 400, "Invalid course status or search.");
  }
  const staff = canManageAssignments(req);
  const student = !staff && isStudent(req);
  const studentId = student ? await getStudentIdForUser(req) : null;
  if (student && !studentId) return res.json({ success: true, count: 0, data: [] });
  const result = await pool.query(
    `SELECT ${courseFields},
       (SELECT COUNT(*)::int FROM lms_lessons l WHERE l.tenant_id = c.tenant_id AND l.course_id = c.id) AS lesson_count,
       (SELECT COUNT(*)::int FROM lms_materials m WHERE m.tenant_id = c.tenant_id AND m.course_id = c.id) AS material_count,
       (SELECT COUNT(*)::int FROM lms_assignments a WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
         AND ($7::boolean OR a.status = 'published')) AS assignment_count,
       (SELECT COUNT(*)::int FROM lms_assessments a WHERE a.tenant_id = c.tenant_id AND a.course_id = c.id
         AND ($7::boolean OR a.status = 'published')) AS assessment_count,
       (SELECT COUNT(*)::int FROM students s ${currentEnrollment} WHERE ${courseAudience}) AS enrolled_count
     FROM lms_courses c ${courseJoins}
     WHERE c.tenant_id = $1 AND ($2::text IS NULL OR c.status = $2)
       AND ($3::uuid IS NULL OR ${courseStudentFilter})
       AND ($4::uuid IS NULL OR c.class_master_id = $4)
       AND ($5::uuid IS NULL OR c.teacher_id = $5)
       AND ($6::text IS NULL OR c.title ILIKE $6 OR c.course_code ILIKE $6)
     ORDER BY c.title, c.id`,
    [tenantId, staff ? (status === "all" ? null : status) : "published", studentId, classId ?? null, teacherId ?? null,
      search?.trim() ? `%${search.trim()}%` : null, staff]
  );
  res.json({ success: true, count: result.rowCount, data: result.rows });
}

router.get("/courses", route(listCourses));
router.get("/my-courses", route(listCourses));

router.get("/courses/:id", route(async (req, res, tenantId) => {
  const { id } = req.params;
  const staff = canManageAssignments(req);
  const student = !staff && isStudent(req);
  const studentId = student ? await getStudentIdForUser(req) : null;
  if (student && !studentId) return respondError(res, 404, "Course not found.");
  const course = await pool.query(
    `SELECT ${courseFields} FROM lms_courses c ${courseJoins}
     WHERE c.tenant_id = $1 AND c.id = $2 AND ($4::boolean OR c.status = 'published')
       AND ($3::uuid IS NULL OR ${courseStudentFilter})`,
    [tenantId, id, studentId, staff]
  );
  if (!course.rowCount) return respondError(res, 404, "Course not found.");
  const [lessons, materials, assignments, assessments] = await Promise.all([
    pool.query("SELECT *, lesson_order AS lesson_number FROM lms_lessons WHERE tenant_id = $1 AND course_id = $2 ORDER BY lesson_order, id", [tenantId, id]),
    pool.query("SELECT *, file_type AS material_type FROM lms_materials WHERE tenant_id = $1 AND course_id = $2 ORDER BY id DESC", [tenantId, id]),
    pool.query(`SELECT * FROM lms_assignments WHERE tenant_id = $1 AND course_id = $2
      AND ($3 OR status = 'published') ORDER BY due_date ASC NULLS LAST, id`, [tenantId, id, staff]),
    pool.query(`SELECT id, course_id, title, description, due_date, total_marks, status
      FROM lms_assessments WHERE tenant_id = $1 AND course_id = $2
      AND ($3 OR status = 'published') ORDER BY due_date ASC NULLS LAST, id`, [tenantId, id, staff]),
  ]);
  res.json({
    success: true,
    data: { ...course.rows[0], lessons: lessons.rows, materials: materials.rows, assignments: assignments.rows, assessments: assessments.rows },
  });
}));

async function saveCourse(req, res, tenantId) {
  const { id } = req.params;
  const { code, title, description, classId, subjectId, teacherId, academicTerm, status } = req.body || {};
  if ((!id || code !== undefined) && (typeof code !== "string" || !code.trim() || code.trim().length > 50)) {
    return respondError(res, 400, "Course code is required and must be at most 50 characters.");
  }
  if ((!id || title !== undefined) && (typeof title !== "string" || !title.trim() || title.trim().length > 200)) {
    return respondError(res, 400, "Course title is required and must be at most 200 characters.");
  }
  if ([description, academicTerm].some((value) => value != null && typeof value !== "string")
      || (status !== undefined && !["published", "draft", "archived"].includes(status))) {
    return respondError(res, 400, "Invalid course details.");
  }
  const refs = [[classId, "class_masters", "Class"], [subjectId, "subjects", "Subject"], [teacherId, "users", "Teacher"]];
  for (const [value, table, label] of refs) {
    if (value == null || value === "") continue;
    if (!isUuid(value)) return respondError(res, 400, `Invalid ${label.toLowerCase()} ID.`);
    const row = await pool.query(`SELECT id FROM ${table} WHERE tenant_id = $1 AND id = $2`, [tenantId, value]);
    if (!row.rowCount) return respondError(res, 404, `${label} not found.`);
  }
  const values = [code?.trim().toUpperCase() || null, title?.trim() || null, description?.trim() || null,
    classId || null, subjectId || null, teacherId || null, academicTerm?.trim() || null, status || null, tenantId];
  try {
    const result = id
      ? await pool.query(`UPDATE lms_courses SET course_code = COALESCE($1, course_code), title = COALESCE($2, title),
          description = CASE WHEN $11 THEN $3 ELSE description END,
          class_master_id = CASE WHEN $12 THEN $4 ELSE class_master_id END,
          subject_id = CASE WHEN $13 THEN $5 ELSE subject_id END, teacher_id = COALESCE($6, teacher_id),
          academic_term = COALESCE($7, academic_term), status = COALESCE($8, status), updated_at = NOW()
          WHERE tenant_id = $9 AND id = $10 RETURNING *, course_code AS code`,
        [...values, id, description !== undefined, classId !== undefined, subjectId !== undefined])
      : await pool.query(`INSERT INTO lms_courses
          (course_code, title, description, class_master_id, subject_id, teacher_id, academic_term, status, tenant_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, 'published'), $9) RETURNING *, course_code AS code`, values);
    if (!result.rowCount) return respondError(res, 404, "Course not found.");
    const data = result.rows[0];
    await logAudit(req, { action: id ? "UPDATE" : "CREATE", entityType: "lms_course", entityId: data.id, details: { code: data.code, title: data.title } });
    res.status(id ? 200 : 201).json({ success: true, message: id ? "Course updated." : "Course created successfully.", data });
  } catch (error) {
    if (error.code === "23505") return respondError(res, 409, "A course with this code already exists.");
    if (error.code === "23503") return respondError(res, 409, "A linked class, subject, or teacher no longer exists.");
    throw error;
  }
}

router.post("/courses", manage, route(saveCourse));
router.put("/courses/:id", manage, route(saveCourse));
router.delete("/courses/:id", manage, route(async (req, res, tenantId) => {
  const result = await pool.query("DELETE FROM lms_courses WHERE tenant_id = $1 AND id = $2 RETURNING id, title", [tenantId, req.params.id]);
  if (!result.rowCount) return respondError(res, 404, "Course not found.");
  const data = result.rows[0];
  await logAudit(req, { action: "DELETE", entityType: "lms_course", entityId: data.id, details: { title: data.title } });
  res.json({ success: true, message: "Course deleted.", data });
}));

router.post("/courses/:id/lessons", manage, route(async (req, res, tenantId) => {
  const { lessonNumber = 1, title, description, contentBody, videoUrl } = req.body;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 200) return respondError(res, 400, "A valid lesson title is required.");
  const result = await pool.query(
    `INSERT INTO lms_lessons (tenant_id, course_id, lesson_order, title, content, video_url)
     SELECT tenant_id, id, $3, $4, $5, $6 FROM lms_courses WHERE tenant_id = $1 AND id = $2
     RETURNING *, lesson_order AS lesson_number`,
    [tenantId, req.params.id, parseInt(lessonNumber, 10) || 1, title.trim(), contentBody || description || null, videoUrl || null]
  );
  if (!result.rowCount) return respondError(res, 404, "Course not found.");
  res.status(201).json({ success: true, message: "Lesson added successfully.", data: result.rows[0] });
}));

router.post("/courses/:id/materials", manage, route(async (req, res, tenantId) => {
  const { title, materialType = "document", fileUrl } = req.body;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 200
      || typeof fileUrl !== "string" || !fileUrl.trim() || typeof materialType !== "string" || materialType.length > 50) {
    return respondError(res, 400, "A valid material title and fileUrl are required.");
  }
  const result = await pool.query(
    `INSERT INTO lms_materials (tenant_id, course_id, title, file_type, file_url)
     SELECT tenant_id, id, $3, $4, $5 FROM lms_courses WHERE tenant_id = $1 AND id = $2
     RETURNING *, file_type AS material_type`,
    [tenantId, req.params.id, title.trim(), materialType, fileUrl.trim()]
  );
  if (!result.rowCount) return respondError(res, 404, "Course not found.");
  res.status(201).json({ success: true, message: "Material uploaded successfully.", data: result.rows[0] });
}));

for (const [path, table, label, action] of [
  ["/lessons/:id", "lms_lessons", "Lesson", "deleted"],
  ["/materials/:id", "lms_materials", "Material", "removed"],
]) {
  router.delete(path, manage, route(async (req, res, tenantId) => {
    const result = await pool.query(`DELETE FROM ${table} WHERE tenant_id = $1 AND id = $2 RETURNING id`, [tenantId, req.params.id]);
    if (!result.rowCount) return respondError(res, 404, `${label} not found.`);
    res.json({ success: true, message: `${label} ${action}.` });
  }));
}

module.exports = router;
