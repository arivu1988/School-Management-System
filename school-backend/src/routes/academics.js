const express = require("express");
const pool = require("../config/db");
const { authenticateToken } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");
const { isValidId } = require("../utils/validators");

const router = express.Router();

router.use(authenticateToken);

// -------------------------------------------------------------
// CLASSES
// -------------------------------------------------------------

// POST /api/academics/classes or /api/classes
router.post(["/", "/classes"], async (req, res, next) => {
  const { name, description, gradeLevel, grade_level } = req.body || {};

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({
      success: false,
      message: "Class name is required.",
    });
  }

  try {
    const gl = Number(gradeLevel || grade_level || 1);
    const result = await pool.query(
      `INSERT INTO class_masters (
         tenant_id,
         name,
         description,
         grade_level
       )
       VALUES ($1, $2, $3, $4)
       RETURNING id, tenant_id, name, description, grade_level, status, created_at`,
      [
        req.user.tenantId,
        name.trim(),
        description?.trim() || null,
        gl
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Class created successfully.",
      class: result.rows[0],
      data: result.rows[0]
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A class with this name already exists in your school.",
      });
    }
    next(error);
  }
});

// GET /api/academics/classes or /api/classes
router.get(["/", "/classes"], async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         c.id,
         c.name,
         c.description,
         c.status,
         c.grade_level,
         c.created_at,
         COUNT(s.id)::INTEGER AS section_count
       FROM class_masters c
       LEFT JOIN sections s
         ON s.class_master_id = c.id
        AND s.tenant_id = c.tenant_id
       WHERE c.tenant_id = $1
       GROUP BY c.id
       ORDER BY c.grade_level ASC NULLS LAST, c.name`,
      [req.user.tenantId]
    );

    return res.json({
      success: true,
      count: result.rowCount,
      classes: result.rows,
      data: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// -------------------------------------------------------------
// SECTIONS
// -------------------------------------------------------------

// POST /api/academics/classes/:classId/sections or /api/classes/:classId/sections
router.post(["/:classId/sections", "/classes/:classId/sections"], async (req, res, next) => {
  const { classId } = req.params;
  const { name, capacity, room } = req.body || {};

  if (!isValidId(classId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid class ID.",
    });
  }

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({
      success: false,
      message: "Section name is required.",
    });
  }

  let capNum = 40;
  if (capacity !== undefined && capacity !== null && capacity !== "") {
    capNum = Number(capacity);
    if (!Number.isInteger(capNum) || capNum < 1) {
      return res.status(400).json({
        success: false,
        message: "Capacity must be a positive integer.",
      });
    }
  }

  try {
    const dupCheck = await pool.query(
      `SELECT id FROM sections
       WHERE tenant_id = $1 AND class_master_id = $2 AND LOWER(TRIM(name)) = LOWER($3)
       LIMIT 1`,
      [req.user.tenantId, classId, name.trim()]
    );
    if (dupCheck.rowCount > 0) {
      return res.status(409).json({
        success: false,
        message: "This section already exists in the selected class.",
      });
    }

    const result = await pool.query(
      `INSERT INTO sections (
         tenant_id,
         class_master_id,
         class_id,
         name,
         capacity,
         room
       )
       SELECT
         c.tenant_id,
         c.id,
         c.id,
         $3,
         $4,
         $5
       FROM class_masters c
       WHERE c.id = $1
         AND c.tenant_id = $2
       RETURNING id, class_master_id, class_master_id AS class_id, name, capacity, room, created_at`,
      [classId, req.user.tenantId, name.trim(), capNum, room || null]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Class not found.",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Section created successfully.",
      section: result.rows[0],
      data: result.rows[0]
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "This section already exists in the selected class.",
      });
    }
    next(error);
  }
});

// GET /api/academics/classes/:classId/sections or /api/classes/:classId/sections
router.get(["/:classId/sections", "/classes/:classId/sections"], async (req, res, next) => {
  const { classId } = req.params;

  if (!isValidId(classId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid class ID.",
    });
  }

  try {
    const classResult = await pool.query(
      `SELECT id, name, status, grade_level
       FROM class_masters
       WHERE id = $1 AND tenant_id = $2`,
      [classId, req.user.tenantId]
    );

    if (classResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Class not found.",
      });
    }

    const result = await pool.query(
      `SELECT id, class_master_id, class_master_id AS class_id, name, capacity, room, created_at
       FROM sections
       WHERE class_master_id = $1 AND tenant_id = $2
       ORDER BY name`,
      [classId, req.user.tenantId]
    );

    return res.json({
      success: true,
      class: classResult.rows[0],
      count: result.rowCount,
      sections: result.rows,
      data: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// -------------------------------------------------------------
// SUBJECTS
// -------------------------------------------------------------

// GET /api/academics/subjects
router.get("/subjects", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT s.id, COALESCE(s.subject_code, s.code) AS subject_code, s.code, s.name,
              s.description, s.is_active, s.is_elective, s.credits, s.language, s.type,
              s.subject_group_id, s.class_master_id, c.name AS class_name, s.created_at
       FROM subjects s
       LEFT JOIN class_masters c ON c.id = s.class_master_id AND c.tenant_id = s.tenant_id
       WHERE s.tenant_id = $1
       ORDER BY s.name`,
      [req.user.tenantId]
    );

    return res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
      subjects: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/academics/subjects
router.post("/subjects", async (req, res, next) => {
  const { subjectCode, code, name, description, classMasterId, subjectGroupId, isElective, credits, language, type, isActive } = req.body || {};
  const finalCode = (subjectCode || code || (name ? name.slice(0, 4) : '')).trim().toUpperCase();

  if (!finalCode) {
    return res.status(400).json({ success: false, message: "Subject code is required." });
  }

  if (!name || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ success: false, message: "Subject name is required." });
  }

  const parsedCredits = credits !== undefined && credits !== null ? Number(credits) : 1;
  if (Number.isNaN(parsedCredits) || parsedCredits < 0) {
    return res.status(400).json({ success: false, message: "Credits must be 0 or greater." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO subjects (tenant_id, code, subject_code, name, description, class_master_id, subject_group_id, is_elective, credits, language, type, is_active)
       VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, code, COALESCE(subject_code, code) AS subject_code, name, description, is_active, is_elective, credits, language, type, subject_group_id, created_at`,
      [
        req.user.tenantId,
        finalCode,
        name.trim(),
        description?.trim() || null,
        classMasterId && isValidId(classMasterId) ? classMasterId : null,
        subjectGroupId && isValidId(subjectGroupId) ? subjectGroupId : null,
        Boolean(isElective) || type === "Elective",
        parsedCredits,
        language || 'English',
        type || 'Core',
        isActive !== undefined ? Boolean(isActive) : true
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Subject created successfully.",
      data: result.rows[0],
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A subject with this code or name already exists.",
      });
    }
    next(error);
  }
});

// PUT /api/academics/subjects/:id
router.put("/subjects/:id", async (req, res, next) => {
  const { id } = req.params;
  const { name, description, isActive, is_active, subjectCode, code, subjectGroupId, type, credits, language, isElective } = req.body || {};

  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: "Invalid subject ID." });
  }

  if (credits !== undefined && credits !== null) {
    const parsedCredits = Number(credits);
    if (Number.isNaN(parsedCredits) || parsedCredits < 0) {
      return res.status(400).json({ success: false, message: "Credits must be 0 or greater." });
    }
  }

  try {
    const existing = await pool.query(
      "SELECT * FROM subjects WHERE id = $1 AND tenant_id = $2",
      [id, req.user.tenantId]
    );
    if (existing.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Subject not found." });
    }

    const row = existing.rows[0];
    const updatedName = typeof name === "string" && name.trim() ? name.trim() : row.name;
    const updatedDesc = description !== undefined ? description : row.description;
    const activeVal = isActive !== undefined ? isActive : is_active;
    const updatedActive = typeof activeVal === "boolean" ? activeVal : row.is_active;
    const updatedCode = (subjectCode || code || row.code || '').trim().toUpperCase();
    const updatedGroupId = subjectGroupId !== undefined ? (subjectGroupId && isValidId(subjectGroupId) ? subjectGroupId : null) : row.subject_group_id;
    const updatedType = type || row.type || 'Core';
    const updatedCredits = credits !== undefined && credits !== null ? Number(credits) : row.credits;
    const updatedLanguage = language || row.language || 'English';
    const updatedElective = isElective !== undefined ? Boolean(isElective) : (updatedType === 'Elective');

    const result = await pool.query(
      `UPDATE subjects
       SET name = $1, description = $2, is_active = $3, code = $4, subject_code = $4,
           subject_group_id = $5, type = $6, credits = $7, language = $8, is_elective = $9
       WHERE id = $10 AND tenant_id = $11
       RETURNING id, code, COALESCE(subject_code, code) AS subject_code, name, description, is_active, is_elective, credits, language, type, subject_group_id, created_at`,
      [updatedName, updatedDesc, updatedActive, updatedCode, updatedGroupId, updatedType, updatedCredits, updatedLanguage, updatedElective, id, req.user.tenantId]
    );

    return res.json({
      success: true,
      message: "Subject updated successfully.",
      data: result.rows[0],
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A subject with this code or name already exists.",
      });
    }
    next(error);
  }
});

// DELETE /api/academics/subjects/:id
router.delete("/subjects/:id", async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: "Invalid subject ID." });
  }

  try {
    const existing = await pool.query("SELECT id, name FROM subjects WHERE id = $1 AND tenant_id = $2", [id, req.user.tenantId]);
    if (existing.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Subject not found." });
    }

    const refCheck = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM timetable_slots WHERE subject_id = $1 AND tenant_id = $2) AS timetable_count,
         (SELECT COUNT(*)::INT FROM assignments WHERE subject_id = $1 AND tenant_id = $2) AS assignment_count,
         (SELECT COUNT(*)::INT FROM lms_courses WHERE subject_id = $1 AND tenant_id = $2) AS lms_course_count,
         (SELECT COUNT(*)::INT FROM exam_schedules WHERE subject_id = $1) AS exam_count,
         (SELECT COUNT(*)::INT FROM learning_outcomes WHERE subject_id = $1 AND tenant_id = $2) AS outcome_count,
         (SELECT COUNT(*)::INT FROM electives WHERE subject_id = $1 AND tenant_id = $2) AS elective_count`,
      [id, req.user.tenantId]
    );
    const refs = refCheck.rows[0];
    const mappingsTable = await pool.query("SELECT to_regclass('subject_mappings') AS name");
    if (mappingsTable.rows[0].name) {
      const mappings = await pool.query(
        "SELECT COUNT(*)::int AS count FROM subject_mappings WHERE subject_id = $1 AND tenant_id = $2",
        [id, req.user.tenantId]
      );
      refs.mapping_count = mappings.rows[0].count;
    }
    if (
      refs.timetable_count > 0 ||
      refs.assignment_count > 0 ||
      refs.lms_course_count > 0 ||
      refs.exam_count > 0 ||
      refs.mapping_count > 0 ||
      refs.outcome_count > 0 ||
      refs.elective_count > 0
    ) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete subject because it is referenced by timetable slots, exams, assignments, LMS courses, or mappings.",
      });
    }

    await pool.query("DELETE FROM subjects WHERE id = $1 AND tenant_id = $2", [id, req.user.tenantId]);
    return res.json({ success: true, message: "Subject deleted successfully." });
  } catch (error) {
    if (error.code === "23503") {
      return res.status(409).json({ success: false, message: "Cannot delete subject because it is still in use." });
    }
    next(error);
  }
});

module.exports = router;
