const express = require("express");
const pool = require("../config/db");
const { authenticateToken } = require("../middleware/auth");
const { logAudit } = require("../utils/auditLogger");
const { isValidId } = require("../utils/validators");

const router = express.Router();

router.use(authenticateToken);

// -------------------------------------------------------------
// EXAMINATIONS
// -------------------------------------------------------------

// GET /api/exams
router.get("/", async (req, res, next) => {
  try {
    const { status, academicYear } = req.query;
    let query = `
      SELECT e.id, e.name, e.exam_type, e.start_date, e.end_date,
             (CASE 
                WHEN e.end_date < CURRENT_DATE THEN 'completed' 
                WHEN e.start_date > CURRENT_DATE THEN 'scheduled' 
                ELSE 'ongoing' 
              END) AS status,
             e.created_at,
             e.academic_year_id, e.term_id,
             COALESCE(ay.name, '2026-2027') AS academic_year,
             COALESCE(t.name, 'Term 1') AS term,
             COUNT(es.id)::INTEGER AS schedules_count
      FROM exams e
      LEFT JOIN academic_years ay ON ay.id = e.academic_year_id AND ay.tenant_id = e.tenant_id
      LEFT JOIN terms t ON t.id = e.term_id AND t.tenant_id = e.tenant_id
      LEFT JOIN exam_schedules es ON (es.exam_id = e.id OR es.examination_id = e.id)
      WHERE e.tenant_id = $1
    `;
    const params = [req.user.tenantId];

    if (status) {
      query += ` AND (CASE WHEN e.end_date < CURRENT_DATE THEN 'completed' WHEN e.start_date > CURRENT_DATE THEN 'scheduled' ELSE 'ongoing' END) = $${params.length + 1}`;
      params.push(status);
    }
    if (academicYear) {
      query += ` AND ay.name = $${params.length + 1}`;
      params.push(academicYear);
    }

    query += " GROUP BY e.id, ay.name, t.name ORDER BY e.start_date DESC NULLS LAST, e.created_at DESC";

    const result = await pool.query(query, params);

    return res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
      exams: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/exams
router.post("/", async (req, res, next) => {
  const { name, academicYear, academicYearId, term, termId, examType, startDate, endDate, status = "draft" } = req.body || {};

  if (!name || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ success: false, message: "Exam name is required." });
  }

  try {
    // Resolve academic_year_id
    let ayId = academicYearId || null;
    if (!ayId && academicYear) {
      const ayRow = await pool.query(
        `SELECT id FROM academic_years WHERE tenant_id = $1 AND (name = $2 OR id::text = $2) LIMIT 1`,
        [req.user.tenantId, academicYear]
      );
      if (ayRow.rowCount > 0) ayId = ayRow.rows[0].id;
    }

    // Resolve term_id
    let tId = termId || null;
    if (!tId && term) {
      const tRow = await pool.query(
        `SELECT id, academic_year_id, status FROM terms WHERE tenant_id = $1 AND (name = $2 OR id::text = $2 OR term_code = $2) LIMIT 1`,
        [req.user.tenantId, term]
      );
      if (tRow.rowCount > 0) {
        if (tRow.rows[0].status === "Closed") {
          return res.status(400).json({ success: false, message: "Cannot schedule an exam in a Closed term." });
        }
        if (ayId && tRow.rows[0].academic_year_id && String(tRow.rows[0].academic_year_id) !== String(ayId)) {
          return res.status(400).json({ success: false, message: "Selected term does not belong to the selected academic year." });
        }
        tId = tRow.rows[0].id;
      }
    } else if (tId) {
      const tRow = await pool.query(
        `SELECT id, academic_year_id, status FROM terms WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
        [req.user.tenantId, tId]
      );
      if (tRow.rowCount === 0) {
        return res.status(404).json({ success: false, message: "Selected term not found." });
      }
      if (tRow.rows[0].status === "Closed") {
        return res.status(400).json({ success: false, message: "Cannot schedule an exam in a Closed term." });
      }
      if (ayId && tRow.rows[0].academic_year_id && String(tRow.rows[0].academic_year_id) !== String(ayId)) {
        return res.status(400).json({ success: false, message: "Selected term does not belong to the selected academic year." });
      }
    }

    const result = await pool.query(
      `INSERT INTO exams (tenant_id, name, exam_type, academic_year_id, term_id, start_date, end_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, name, exam_type, academic_year_id, term_id, start_date, end_date, created_at`,
      [
        req.user.tenantId,
        name.trim(),
        examType || 'Term Exam',
        ayId,
        tId,
        startDate || null,
        endDate || null,
        req.user.id || null
      ]
    );

    const created = result.rows[0];

    await logAudit(req, {
      action: "CREATE",
      entity: "EXAM",
      entityId: String(created.id),
      details: { name, academicYear },
    });

    return res.status(201).json({
      success: true,
      message: "Examination created successfully.",
      data: {
        ...created,
        academic_year: academicYear || '2026-2027',
        term: term || 'Term 1',
        status: status || 'scheduled'
      },
      exam: created
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "An exam with this name already exists for this academic year." });
    }
    next(error);
  }
});

// GET /api/exams/:id
router.get("/:id", async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) return res.status(400).json({ success: false, message: "Invalid exam ID." });

  try {
    const examRes = await pool.query(
      `SELECT e.*, ay.name AS academic_year, t.name AS term
       FROM exams e
       LEFT JOIN academic_years ay ON ay.id = e.academic_year_id AND ay.tenant_id = e.tenant_id
       LEFT JOIN terms t ON t.id = e.term_id AND t.tenant_id = e.tenant_id
       WHERE e.id = $1 AND e.tenant_id = $2`,
      [id, req.user.tenantId]
    );

    if (examRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Examination not found." });
    }

    const schedulesRes = await pool.query(
      `SELECT es.*, s.name AS subject_name, COALESCE(s.subject_code, s.code) AS subject_code,
              cm.name AS class_name, sec.name AS section_name
       FROM exam_schedules es
       LEFT JOIN subjects s ON s.id = es.subject_id AND s.tenant_id = $2
       LEFT JOIN class_masters cm ON cm.id = es.class_id AND cm.tenant_id = $2
       LEFT JOIN sections sec ON sec.id = es.section_id AND sec.tenant_id = $2
       WHERE (es.exam_id = $1 OR es.examination_id = $1)
       ORDER BY es.exam_date, es.start_time`,
      [id, req.user.tenantId]
    );

    return res.json({
      success: true,
      data: {
        ...examRes.rows[0],
        schedules: schedulesRes.rows,
      },
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/exams/:id/schedules
router.post("/:id/schedules", async (req, res, next) => {
  const { id } = req.params;
  const { subjectId, classId, sectionId, examDate, startTime, durationMinutes = 180, maxMarks = 100, passMarks = 40, roomNumber } = req.body || {};

  if (!isValidId(id) || !isValidId(subjectId)) {
    return res.status(400).json({ success: false, message: "Valid exam ID and subject ID are required." });
  }

  if (!examDate) {
    return res.status(400).json({ success: false, message: "Exam date is required." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO exam_schedules (
         exam_id, examination_id, tenant_id, subject_id, class_id, section_id,
         exam_date, start_time, duration_minutes, max_marks, pass_marks, room_number
       )
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        id, req.user.tenantId, subjectId, classId || null, sectionId || null,
        examDate, startTime || null, Number(durationMinutes || 180),
        Number(maxMarks || 100), Number(passMarks || 40), roomNumber || null
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Exam paper scheduled successfully.",
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/exams/marks
router.post("/marks", async (req, res, next) => {
  const { examScheduleId, studentId, marksObtained, isAbsent = false, remarks, grade } = req.body || {};

  if (!isValidId(examScheduleId) || !isValidId(studentId)) {
    return res.status(400).json({ success: false, message: "Valid examScheduleId and studentId are required." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO exam_results (exam_schedule_id, student_id, marks_obtained, is_absent, remarks, grade)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (exam_schedule_id, student_id)
       DO UPDATE SET marks_obtained = EXCLUDED.marks_obtained,
                     is_absent = EXCLUDED.is_absent,
                     remarks = EXCLUDED.remarks,
                     grade = EXCLUDED.grade
       RETURNING *`,
      [
        examScheduleId, studentId,
        isAbsent ? null : Number(marksObtained || 0),
        Boolean(isAbsent), remarks || null, grade || null
      ]
    );

    return res.status(200).json({
      success: true,
      message: "Marks recorded successfully.",
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/exams/schedules/:scheduleId/marks
router.get("/schedules/:scheduleId/marks", async (req, res, next) => {
  const { scheduleId } = req.params;

  if (!isValidId(scheduleId)) {
    return res.status(400).json({ success: false, message: "Invalid schedule ID." });
  }

  try {
    const result = await pool.query(
      `SELECT er.*, s.first_name, s.last_name, s.admission_number, s.roll_number
       FROM exam_results er
       JOIN students s ON s.id = er.student_id AND s.tenant_id = $2
       WHERE er.exam_schedule_id = $1
       ORDER BY s.roll_number NULLS LAST, s.first_name`,
      [scheduleId, req.user.tenantId]
    );

    return res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
