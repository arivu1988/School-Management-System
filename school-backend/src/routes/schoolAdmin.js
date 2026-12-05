const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const pool = require("../config/db");
const { verifyToken, requireRole } = require("../middleware/auth");
const { resolveTenant } = require("../middleware/tenant");
const { isValidId, isValidDate } = require("../utils/validators");
const { logAudit } = require("../utils/auditLogger");
const {
  buildTemplateWorkbook,
  buildSampleWorkbook,
  parseAndValidateWorkbook,
  buildErrorReportWorkbook,
  MAX_FILE_BYTES,
} = require("../services/idCard/bulkImportService");
const { normalizeStandard } = require("../services/idCard/standards");
const { savePhotoFromUrl } = require("../services/idCard/photoService");

const router = express.Router();

router.use(verifyToken, resolveTenant);

// ---------------------------------------------------------------------------
// Academic Years
// ---------------------------------------------------------------------------
const VALID_AY_STATUSES = ["Draft", "Active", "Closing", "Archived"];
const VALID_TERM_PATTERNS = ["Annual", "Semester", "Trimester", "Custom"];
const VALID_AY_TRANSITIONS = {
  Draft: ["Active"],
  Active: ["Closing"],
  Closing: ["Archived"],
  Archived: [],
};
const VALID_TERM_STATUSES = ["Active", "Closed", "Upcoming"];
const VALID_TERM_TRANSITIONS = {
  Upcoming: ["Active"],
  Active: ["Closed"],
  Closed: [],
};

function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

function toDateStr(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(val).slice(0, 10);
}

function validateAcademicYearFields({ startDate, endDate, status, termPattern, holidays }) {
  if (status !== undefined && status !== null && !VALID_AY_STATUSES.includes(status)) {
    return `Invalid status. Must be one of: ${VALID_AY_STATUSES.join(", ")}.`;
  }
  if (termPattern !== undefined && termPattern !== null && !VALID_TERM_PATTERNS.includes(termPattern)) {
    return `Invalid termPattern. Must be one of: ${VALID_TERM_PATTERNS.join(", ")}.`;
  }
  const s = startDate ? String(startDate).slice(0, 10) : null;
  const e = endDate ? String(endDate).slice(0, 10) : null;
  if (s && !isValidDate(s)) {
    return "Invalid startDate format. Expected YYYY-MM-DD.";
  }
  if (e && !isValidDate(e)) {
    return "Invalid endDate format. Expected YYYY-MM-DD.";
  }
  if (s && e && new Date(s) > new Date(e)) {
    return "Start date cannot be after End date.";
  }
  if (holidays !== undefined && holidays !== null && !Array.isArray(holidays)) {
    return "Holidays must be an array.";
  }
  if (Array.isArray(holidays)) {
    for (const h of holidays) {
      if (!h || !h.date || !String(h.name || "").trim()) {
        return "Each holiday must have a valid date and name.";
      }
      if (!isValidDate(String(h.date).slice(0, 10))) {
        return "Invalid holiday date format. Expected YYYY-MM-DD.";
      }
    }
  }
  return null;
}
const ACADEMIC_YEAR_FULL_COLS =
  "id, academic_code, name, start_date, end_date, is_current, status, term_pattern, holidays, created_at";
const ACADEMIC_YEAR_BASE_COLS =
  "id, name, start_date, end_date, is_current, created_at";

let hasExtendedAyColumns = null;
async function ensureAcademicYearColumns() {
  if (hasExtendedAyColumns !== null) return hasExtendedAyColumns;
  try {
    const res = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'academic_years'
         AND column_name IN ('status', 'academic_code', 'term_pattern', 'holidays')`
    );
    if (res.rows.length >= 4) {
      hasExtendedAyColumns = true;
    } else {
      try {
        await pool.query(`
          ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Draft';
          ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS academic_code VARCHAR(50);
          ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS term_pattern VARCHAR(30) DEFAULT 'Annual';
          ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS holidays JSONB DEFAULT '[]'::jsonb;
        `);
        hasExtendedAyColumns = true;
      } catch {
        hasExtendedAyColumns = false;
      }
    }
  } catch {
    hasExtendedAyColumns = false;
  }
  return hasExtendedAyColumns;
}

function formatAcademicYear(row) {
  return {
    ...row,
    academic_code: row.academic_code || null,
    status: row.status || (row.is_current ? 'Active' : 'Draft'),
    term_pattern: row.term_pattern || 'Annual',
    holidays: Array.isArray(row.holidays) ? row.holidays : [],
  };
}

function normalizeHolidaysJson(holidays) {
  if (holidays === undefined) return null;
  if (!Array.isArray(holidays)) return JSON.stringify([]);
  const cleaned = holidays
    .filter((h) => h && (h.date || h.name))
    .map((h, idx) => ({
      id: h.id || `H${idx}`,
      date: String(h.date || '').slice(0, 10),
      name: String(h.name || '').trim(),
      type: h.type || 'Holiday',
    }));
  return JSON.stringify(cleaned);
}

function extractAcademicCode(body) {
  const explicit = body.academicCode ?? body.academic_code ?? body.academicId ?? body.academic_id;
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '') {
    return String(explicit).trim();
  }
  if (
    body.id &&
    typeof body.id === 'string' &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id.trim())
  ) {
    return body.id.trim();
  }
  return null;
}

router.get("/academic-years", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    const hasExt = await ensureAcademicYearColumns();
    const cols = hasExt ? ACADEMIC_YEAR_FULL_COLS : ACADEMIC_YEAR_BASE_COLS;
    const result = await pool.query(
      `SELECT ${cols}
       FROM academic_years
       WHERE tenant_id = $1
       ORDER BY start_date DESC, created_at DESC`,
      [req.tenantId]
    );
    let years = result.rows;

    if (years.length === 0) {
      // Auto-provision default academic year for new tenant
      const defaultYear = await pool.query(
        hasExt
          ? `INSERT INTO academic_years (tenant_id, academic_code, name, start_date, end_date, is_current, status, term_pattern, holidays)
             VALUES ($1, 'AY2627', '2026-2027', '2026-06-01', '2027-05-31', TRUE, 'Active', 'Annual', '[]'::jsonb)
             RETURNING ${ACADEMIC_YEAR_FULL_COLS}`
          : `INSERT INTO academic_years (tenant_id, name, start_date, end_date, is_current)
             VALUES ($1, '2026-2027', '2026-06-01', '2027-05-31', TRUE)
             RETURNING ${ACADEMIC_YEAR_BASE_COLS}`,
        [req.tenantId]
      );
      years = defaultYear.rows;
    }

    res.json({ success: true, data: years.map(formatAcademicYear) });
  } catch (error) {
    next(error);
  }
});

router.get("/academic-years/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid academic year ID." });
  }
  try {
    const hasExt = await ensureAcademicYearColumns();
    const cols = hasExt ? ACADEMIC_YEAR_FULL_COLS : ACADEMIC_YEAR_BASE_COLS;
    const result = await pool.query(
      `SELECT ${cols} FROM academic_years WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Academic year not found." });
    }
    res.json({ success: true, data: formatAcademicYear(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.post("/academic-years", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { name, startDate, start_date, endDate, end_date, isCurrent, is_current, status, termPattern, term_pattern, holidays } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: "Academic year name required." });
  }

  const academicCode = extractAcademicCode(req.body);
  const sDate = startDate || start_date || '2026-06-01';
  const eDate = endDate || end_date || '2027-05-31';
  const current = Boolean(isCurrent ?? is_current);
  const yrStatus = status || (current ? 'Active' : 'Draft');
  const yrTermPattern = termPattern || term_pattern || 'Annual';

  const validationError = validateAcademicYearFields({
    startDate: sDate,
    endDate: eDate,
    status: yrStatus,
    termPattern: yrTermPattern,
    holidays,
  });
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }

  const holidaysJson = normalizeHolidaysJson(holidays) ?? '[]';

  try {
    const dupCheck = await pool.query(
      `SELECT id FROM academic_years WHERE tenant_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
      [req.tenantId, name]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(409).json({ success: false, message: "An academic year with this name already exists." });
    }

    const hasExt = await ensureAcademicYearColumns();
    if (hasExt && academicCode) {
      const codeCheck = await pool.query(
        `SELECT id FROM academic_years WHERE tenant_id = $1 AND LOWER(TRIM(academic_code)) = LOWER(TRIM($2)) LIMIT 1`,
        [req.tenantId, academicCode]
      );
      if (codeCheck.rows.length > 0) {
        return res.status(409).json({ success: false, message: "An academic year with this Academic ID already exists." });
      }
    }

    if (current) {
      await pool.query(`UPDATE academic_years SET is_current = FALSE WHERE tenant_id = $1`, [req.tenantId]);
    }

    let result;
    if (hasExt) {
      result = await pool.query(
        `INSERT INTO academic_years (tenant_id, academic_code, name, start_date, end_date, is_current, status, term_pattern, holidays)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         RETURNING ${ACADEMIC_YEAR_FULL_COLS}`,
        [req.tenantId, academicCode, name.trim(), sDate, eDate, current, yrStatus, yrTermPattern, holidaysJson]
      );
    } else {
      result = await pool.query(
        `INSERT INTO academic_years (tenant_id, name, start_date, end_date, is_current)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${ACADEMIC_YEAR_BASE_COLS}`,
        [req.tenantId, name.trim(), sDate, eDate, current]
      );
    }

    const created = formatAcademicYear({
      ...result.rows[0],
      academic_code: result.rows[0].academic_code ?? academicCode,
      status: result.rows[0].status ?? yrStatus,
      term_pattern: result.rows[0].term_pattern ?? yrTermPattern,
      holidays: result.rows[0].holidays ?? (Array.isArray(holidays) ? holidays : []),
    });

    await logAudit(req, {
      action: "CREATE",
      entityType: "AcademicYear",
      entityId: created.id,
      details: { academic_code: created.academic_code, name: created.name, status: created.status, term_pattern: created.term_pattern },
    });

    res.status(201).json({ success: true, data: created });
  } catch (error) {
    next(error);
  }
});

async function handleUpdateAcademicYear(req, res, next, requireName) {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid academic year ID." });
  }

  const { name, startDate, start_date, endDate, end_date, isCurrent, is_current, status, termPattern, term_pattern, holidays } = req.body;
  if (requireName && (!name || !name.trim())) {
    return res.status(400).json({ success: false, message: "Academic year name required." });
  }

  const academicCode = extractAcademicCode(req.body);
  const sDate = startDate || start_date;
  const eDate = endDate || end_date;
  const current = isCurrent !== undefined ? Boolean(isCurrent) : (is_current !== undefined ? Boolean(is_current) : undefined);
  const yrTermPattern = termPattern || term_pattern || undefined;

  const validationError = validateAcademicYearFields({
    startDate: sDate,
    endDate: eDate,
    status,
    termPattern: yrTermPattern,
    holidays,
  });
  if (validationError) {
    return res.status(400).json({ success: false, message: validationError });
  }

  const holidaysJson = normalizeHolidaysJson(holidays);

  try {
    const hasExt = await ensureAcademicYearColumns();
    const existingRes = await pool.query(
      `SELECT id, name, start_date, end_date, is_current${hasExt ? ", status" : ""} FROM academic_years WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Academic year not found." });
    }
    const existing = existingRes.rows[0];
    const currentStatus = existing.status || (existing.is_current ? "Active" : "Draft");

    if (currentStatus === "Archived") {
      return res.status(400).json({ success: false, message: "Archived academic years are read-only and cannot be modified." });
    }
    if (status && status !== currentStatus && !VALID_AY_TRANSITIONS[currentStatus]?.includes(status)) {
      return res.status(400).json({ success: false, message: `Invalid status transition from ${currentStatus} to ${status}.` });
    }

    const effectiveStart = sDate ? toDateStr(sDate) : toDateStr(existing.start_date);
    const effectiveEnd = eDate ? toDateStr(eDate) : toDateStr(existing.end_date);
    if (new Date(effectiveStart) > new Date(effectiveEnd)) {
      return res.status(400).json({ success: false, message: "Start date cannot be after End date." });
    }

    if (name && name.trim()) {
      const dupCheck = await pool.query(
        `SELECT id FROM academic_years WHERE tenant_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) AND id != $3 LIMIT 1`,
        [req.tenantId, name, id]
      );
      if (dupCheck.rows.length > 0) {
        return res.status(409).json({ success: false, message: "An academic year with this name already exists." });
      }
    }

    if (current === true) {
      await pool.query(`UPDATE academic_years SET is_current = FALSE WHERE tenant_id = $1 AND id != $2`, [req.tenantId, id]);
    }

    let result;
    if (hasExt) {
      result = await pool.query(
        `UPDATE academic_years
         SET name = COALESCE($1, name),
             start_date = COALESCE($2, start_date),
             end_date = COALESCE($3, end_date),
             is_current = COALESCE($4, is_current),
             status = COALESCE($5, status),
             academic_code = COALESCE($6, academic_code),
             term_pattern = COALESCE($7, term_pattern),
             holidays = COALESCE($8::jsonb, holidays)
         WHERE id = $9 AND tenant_id = $10
         RETURNING ${ACADEMIC_YEAR_FULL_COLS}`,
        [name ? name.trim() : null, sDate || null, eDate || null, current, status || null, academicCode, yrTermPattern || null, holidaysJson, id, req.tenantId]
      );
    } else {
      result = await pool.query(
        `UPDATE academic_years
         SET name = COALESCE($1, name),
             start_date = COALESCE($2, start_date),
             end_date = COALESCE($3, end_date),
             is_current = COALESCE($4, is_current)
         WHERE id = $5 AND tenant_id = $6
         RETURNING ${ACADEMIC_YEAR_BASE_COLS}`,
        [name ? name.trim() : null, sDate || null, eDate || null, current, id, req.tenantId]
      );
    }

    const updated = formatAcademicYear(result.rows[0]);
    await logAudit(req, {
      action: status && status !== currentStatus ? "STATE_CHANGE" : "UPDATE",
      entityType: "AcademicYear",
      entityId: id,
      details: { previous_status: currentStatus, new_status: updated.status, name: updated.name },
    });

    res.json({
      success: true,
      data: updated,
      message: "Academic year updated successfully.",
    });
  } catch (error) {
    next(error);
  }
}

router.put("/academic-years/:id", requireRole("super_admin", "school_admin", "admin"), (req, res, next) =>
  handleUpdateAcademicYear(req, res, next, true)
);

router.patch("/academic-years/:id", requireRole("super_admin", "school_admin", "admin"), (req, res, next) =>
  handleUpdateAcademicYear(req, res, next, false)
);

router.delete("/academic-years/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid academic year ID." });
  }
  try {
    const hasExt = await ensureAcademicYearColumns();
    const existingRes = await pool.query(
      `SELECT id, name, is_current${hasExt ? ", status" : ""} FROM academic_years WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Academic year not found." });
    }
    const existing = existingRes.rows[0];
    const currentStatus = existing.status || (existing.is_current ? "Active" : "Draft");
    if (currentStatus !== "Draft") {
      return res.status(400).json({ success: false, message: "Only Draft academic years can be deleted." });
    }

    const refCheck = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM exams WHERE academic_year_id = $1) AS exam_count,
         (SELECT COUNT(*)::INT FROM timetable_slots WHERE academic_year_id = $1) AS timetable_count,
         (SELECT COUNT(*)::INT FROM class_year_offerings WHERE academic_year_id = $1) AS offering_count`,
      [id]
    );
    const refs = refCheck.rows[0];
    if (refs.exam_count > 0 || refs.timetable_count > 0 || refs.offering_count > 0) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete academic year because it is referenced by existing exams, timetable slots, or class offerings.",
      });
    }

    await pool.query(`DELETE FROM academic_years WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, {
      action: "DELETE",
      entityType: "AcademicYear",
      entityId: id,
      details: { name: existing.name },
    });

    res.json({ success: true, message: "Academic year deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Terms
// ---------------------------------------------------------------------------
let hasExtendedTermColumns = null;
async function ensureTermsColumns() {
  if (hasExtendedTermColumns !== null) return hasExtendedTermColumns;
  try {
    const res = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'terms'
         AND column_name IN ('term_code', 'sequence', 'status', 'is_current')`
    );
    if (res.rows.length >= 4) {
      hasExtendedTermColumns = true;
    } else {
      try {
        await pool.query(`
          ALTER TABLE terms ADD COLUMN IF NOT EXISTS term_code VARCHAR(50);
          ALTER TABLE terms ADD COLUMN IF NOT EXISTS sequence INT DEFAULT 1;
          ALTER TABLE terms ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'Upcoming';
          ALTER TABLE terms ADD COLUMN IF NOT EXISTS is_current BOOLEAN DEFAULT FALSE;
        `);
        hasExtendedTermColumns = true;
      } catch {
        hasExtendedTermColumns = false;
      }
    }
  } catch {
    hasExtendedTermColumns = false;
  }
  return hasExtendedTermColumns;
}

function formatTerm(row) {
  return {
    ...row,
    term_code: row.term_code || null,
    sequence: Number(row.sequence || 1),
    status: row.status || (row.is_current ? "Active" : "Upcoming"),
    is_current: Boolean(row.is_current),
  };
}

router.get("/terms", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  const { academicYearId, academic_year_id } = req.query;
  const yearId = academicYearId || academic_year_id;
  try {
    const hasExt = await ensureTermsColumns();
    const cols = hasExt
      ? "id, academic_year_id, term_code, name, sequence, start_date, end_date, status, is_current, created_at"
      : "id, academic_year_id, name, start_date, end_date, created_at";

    const params = [req.tenantId];
    let sql = `SELECT ${cols} FROM terms WHERE tenant_id = $1`;
    if (yearId && isUuid(yearId)) {
      params.push(yearId);
      sql += ` AND academic_year_id = $2`;
    }
    sql += hasExt ? ` ORDER BY sequence ASC, start_date ASC` : ` ORDER BY start_date ASC`;

    const result = await pool.query(sql, params);
    res.json({ success: true, data: result.rows.map(formatTerm) });
  } catch (error) {
    next(error);
  }
});

router.post("/terms", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { academicYearId, academic_year_id, termCode, term_code, id: bodyId, name, sequence, startDate, start_date, endDate, end_date, status, isCurrent, is_current } = req.body;
  const yearId = academicYearId || academic_year_id;
  const sDate = startDate || start_date;
  const eDate = endDate || end_date;
  const termStatus = status || "Upcoming";
  const current = Boolean(isCurrent ?? is_current);
  const seq = Number(sequence || 1);
  const code = termCode || term_code || (bodyId && !isUuid(bodyId) ? String(bodyId).trim() : null);

  if (!yearId || !isUuid(yearId)) {
    return res.status(400).json({ success: false, message: "Valid academicYearId is required." });
  }
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: "Term name is required." });
  }
  if (!sDate || !eDate || !isValidDate(String(sDate).slice(0, 10)) || !isValidDate(String(eDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Valid startDate and endDate are required." });
  }
  if (new Date(String(sDate).slice(0, 10)) > new Date(String(eDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Start date cannot be after End date." });
  }
  if (!VALID_TERM_STATUSES.includes(termStatus)) {
    return res.status(400).json({ success: false, message: `Invalid term status. Must be one of: ${VALID_TERM_STATUSES.join(", ")}.` });
  }
  if (termStatus === "Closed") {
    return res.status(400).json({ success: false, message: "Cannot create a term directly in Closed status." });
  }
  if (current && termStatus !== "Active") {
    return res.status(400).json({ success: false, message: "Only an Active term can be marked as the current term." });
  }
  if (!Number.isInteger(seq) || seq < 1) {
    return res.status(400).json({ success: false, message: "Sequence must be a positive integer." });
  }

  try {
    const hasExtAy = await ensureAcademicYearColumns();
    const yearRes = await pool.query(
      `SELECT id, start_date, end_date, is_current${hasExtAy ? ", status" : ""} FROM academic_years WHERE id = $1 AND tenant_id = $2`,
      [yearId, req.tenantId]
    );
    if (yearRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Academic year not found." });
    }
    const ay = yearRes.rows[0];
    const ayStatus = ay.status || (ay.is_current ? "Active" : "Draft");
    if (ayStatus === "Archived") {
      return res.status(400).json({ success: false, message: "Cannot add terms to an Archived academic year." });
    }

    const ayStart = toDateStr(ay.start_date);
    const ayEnd = toDateStr(ay.end_date);
    const tStart = toDateStr(sDate);
    const tEnd = toDateStr(eDate);
    if (tStart < ayStart || tEnd > ayEnd) {
      return res.status(400).json({
        success: false,
        message: "Term dates must fall within the selected academic year's start and end dates.",
      });
    }

    const dupName = await pool.query(
      `SELECT id FROM terms WHERE tenant_id = $1 AND academic_year_id = $2 AND LOWER(TRIM(name)) = LOWER(TRIM($3)) LIMIT 1`,
      [req.tenantId, yearId, name]
    );
    if (dupName.rows.length > 0) {
      return res.status(409).json({ success: false, message: "A term with this name already exists in this academic year." });
    }

    const overlapCheck = await pool.query(
      `SELECT id, name FROM terms
       WHERE tenant_id = $1 AND academic_year_id = $2
         AND start_date <= $3 AND end_date >= $4
       LIMIT 1`,
      [req.tenantId, yearId, tEnd, tStart]
    );
    if (overlapCheck.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Term dates overlap with existing term "${overlapCheck.rows[0].name}".`,
      });
    }

    const hasExt = await ensureTermsColumns();
    if (hasExt && code) {
      const dupCode = await pool.query(
        `SELECT id FROM terms WHERE tenant_id = $1 AND academic_year_id = $2 AND LOWER(TRIM(term_code)) = LOWER(TRIM($3)) LIMIT 1`,
        [req.tenantId, yearId, code]
      );
      if (dupCode.rows.length > 0) {
        return res.status(409).json({ success: false, message: "A term with this Term ID already exists in this academic year." });
      }
    }

    if (hasExt) {
      const dupSeq = await pool.query(
        `SELECT id FROM terms WHERE tenant_id = $1 AND academic_year_id = $2 AND sequence = $3 LIMIT 1`,
        [req.tenantId, yearId, seq]
      );
      if (dupSeq.rows.length > 0) {
        return res.status(409).json({ success: false, message: `A term with sequence ${seq} already exists in this academic year.` });
      }
    }

    if (hasExt && current) {
      await pool.query(`UPDATE terms SET is_current = FALSE WHERE tenant_id = $1 AND academic_year_id = $2`, [req.tenantId, yearId]);
    }

    const result = hasExt
      ? await pool.query(
          `INSERT INTO terms (tenant_id, academic_year_id, term_code, name, sequence, start_date, end_date, status, is_current)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, academic_year_id, term_code, name, sequence, start_date, end_date, status, is_current, created_at`,
          [req.tenantId, yearId, code, name.trim(), seq, sDate, eDate, termStatus, current]
        )
      : await pool.query(
          `INSERT INTO terms (tenant_id, academic_year_id, name, start_date, end_date)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, academic_year_id, name, start_date, end_date, created_at`,
          [req.tenantId, yearId, name.trim(), sDate, eDate]
        );

    const created = formatTerm(result.rows[0]);
    await logAudit(req, {
      action: "CREATE",
      entityType: "Term",
      entityId: created.id,
      details: { academic_year_id: yearId, name: created.name, term_code: created.term_code, status: created.status },
    });
    res.status(201).json({ success: true, data: created });
  } catch (error) {
    next(error);
  }
});

async function handleUpdateTerm(req, res, next) {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid term ID." });
  }
  const { academicYearId, academic_year_id, termCode, term_code, name, sequence, startDate, start_date, endDate, end_date, status, isCurrent, is_current } = req.body;
  const yearId = academicYearId || academic_year_id;
  const sDate = startDate || start_date;
  const eDate = endDate || end_date;
  const current = isCurrent !== undefined ? Boolean(isCurrent) : (is_current !== undefined ? Boolean(is_current) : undefined);

  if (status && !VALID_TERM_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: `Invalid term status. Must be one of: ${VALID_TERM_STATUSES.join(", ")}.` });
  }
  if (sequence !== undefined && (!Number.isInteger(Number(sequence)) || Number(sequence) < 1)) {
    return res.status(400).json({ success: false, message: "Sequence must be a positive integer." });
  }
  if (sDate && !isValidDate(String(sDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Invalid startDate format. Expected YYYY-MM-DD." });
  }
  if (eDate && !isValidDate(String(eDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Invalid endDate format. Expected YYYY-MM-DD." });
  }

  try {
    const hasExt = await ensureTermsColumns();
    const hasExtAy = await ensureAcademicYearColumns();
    const existingRes = await pool.query(
      `SELECT id, academic_year_id, name, start_date, end_date${hasExt ? ", status, is_current, sequence, term_code" : ""} FROM terms WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Term not found." });
    }
    const existing = existingRes.rows[0];
    const existingStatus = existing.status || (existing.is_current ? "Active" : "Upcoming");

    if (existingStatus === "Closed") {
      return res.status(400).json({ success: false, message: "Closed terms are read-only and cannot be modified." });
    }
    if (status && status !== existingStatus && !VALID_TERM_TRANSITIONS[existingStatus]?.includes(status)) {
      return res.status(400).json({ success: false, message: `Invalid status transition from ${existingStatus} to ${status}.` });
    }

    const effectiveStatus = status || existingStatus;
    let effectiveCurrent = current !== undefined ? current : Boolean(existing.is_current);
    if (effectiveStatus === "Closed") {
      effectiveCurrent = false;
    } else if (effectiveCurrent === true && effectiveStatus !== "Active") {
      return res.status(400).json({ success: false, message: "Only an Active term can be marked as the current term." });
    }

    const targetYearId = yearId && isUuid(yearId) ? yearId : existing.academic_year_id;
    if (targetYearId !== existing.academic_year_id) {
      const refCheck = await pool.query(
        `SELECT
           (SELECT COUNT(*)::INT FROM exams WHERE term_id = $1) AS exam_count,
           (SELECT COUNT(*)::INT FROM timetable_slots WHERE term_id = $1) AS timetable_count,
           (SELECT COUNT(*)::INT FROM fee_structures WHERE term_id = $1) AS fee_count`,
        [id]
      );
      const refs = refCheck.rows[0];
      if (refs.exam_count > 0 || refs.timetable_count > 0 || refs.fee_count > 0) {
        return res.status(409).json({
          success: false,
          message: "Cannot move term to another academic year while it is referenced by exams, timetable slots, or fee structures.",
        });
      }
    }

    const effectiveStart = sDate ? toDateStr(sDate) : toDateStr(existing.start_date);
    const effectiveEnd = eDate ? toDateStr(eDate) : toDateStr(existing.end_date);
    if (new Date(effectiveStart) > new Date(effectiveEnd)) {
      return res.status(400).json({ success: false, message: "Start date cannot be after End date." });
    }

    const yearRes = await pool.query(
      `SELECT id, start_date, end_date, is_current${hasExtAy ? ", status" : ""} FROM academic_years WHERE id = $1 AND tenant_id = $2`,
      [targetYearId, req.tenantId]
    );
    if (yearRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Academic year not found." });
    }
    const ay = yearRes.rows[0];
    const ayStatus = ay.status || (ay.is_current ? "Active" : "Draft");
    if (ayStatus === "Archived") {
      return res.status(400).json({ success: false, message: "Cannot modify terms of an Archived academic year." });
    }
    if (effectiveStart < toDateStr(ay.start_date) || effectiveEnd > toDateStr(ay.end_date)) {
      return res.status(400).json({
        success: false,
        message: "Term dates must fall within the selected academic year's start and end dates.",
      });
    }

    if (name && name.trim()) {
      const dupName = await pool.query(
        `SELECT id FROM terms WHERE tenant_id = $1 AND academic_year_id = $2 AND LOWER(TRIM(name)) = LOWER(TRIM($3)) AND id != $4 LIMIT 1`,
        [req.tenantId, targetYearId, name, id]
      );
      if (dupName.rows.length > 0) {
        return res.status(409).json({ success: false, message: "A term with this name already exists in this academic year." });
      }
    }

    const overlapCheck = await pool.query(
      `SELECT id, name FROM terms
       WHERE tenant_id = $1 AND academic_year_id = $2
         AND start_date <= $3 AND end_date >= $4
         AND id != $5
       LIMIT 1`,
      [req.tenantId, targetYearId, effectiveEnd, effectiveStart, id]
    );
    if (overlapCheck.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Term dates overlap with existing term "${overlapCheck.rows[0].name}".`,
      });
    }

    const code = termCode || term_code;
    if (hasExt && code && String(code).trim()) {
      const dupCode = await pool.query(
        `SELECT id FROM terms WHERE tenant_id = $1 AND academic_year_id = $2 AND LOWER(TRIM(term_code)) = LOWER(TRIM($3)) AND id != $4 LIMIT 1`,
        [req.tenantId, targetYearId, code, id]
      );
      if (dupCode.rows.length > 0) {
        return res.status(409).json({ success: false, message: "A term with this Term ID already exists in this academic year." });
      }
    }

    if (hasExt && sequence !== undefined) {
      const dupSeq = await pool.query(
        `SELECT id FROM terms WHERE tenant_id = $1 AND academic_year_id = $2 AND sequence = $3 AND id != $4 LIMIT 1`,
        [req.tenantId, targetYearId, Number(sequence), id]
      );
      if (dupSeq.rows.length > 0) {
        return res.status(409).json({ success: false, message: `A term with sequence ${Number(sequence)} already exists in this academic year.` });
      }
    }

    if (hasExt && effectiveCurrent === true) {
      await pool.query(`UPDATE terms SET is_current = FALSE WHERE tenant_id = $1 AND academic_year_id = $2 AND id != $3`, [req.tenantId, targetYearId, id]);
    }

    const result = hasExt
      ? await pool.query(
          `UPDATE terms
           SET academic_year_id = COALESCE($1, academic_year_id),
               term_code = COALESCE($2, term_code),
               name = COALESCE($3, name),
               sequence = COALESCE($4, sequence),
               start_date = COALESCE($5, start_date),
               end_date = COALESCE($6, end_date),
               status = COALESCE($7, status),
               is_current = $8
           WHERE id = $9 AND tenant_id = $10
           RETURNING id, academic_year_id, term_code, name, sequence, start_date, end_date, status, is_current, created_at`,
          [yearId && isUuid(yearId) ? yearId : null, code ? String(code).trim() : null, name ? name.trim() : null, sequence !== undefined ? Number(sequence) : null, sDate || null, eDate || null, status || null, effectiveCurrent, id, req.tenantId]
        )
      : await pool.query(
          `UPDATE terms
           SET academic_year_id = COALESCE($1, academic_year_id),
               name = COALESCE($2, name),
               start_date = COALESCE($3, start_date),
               end_date = COALESCE($4, end_date)
           WHERE id = $5 AND tenant_id = $6
           RETURNING id, academic_year_id, name, start_date, end_date, created_at`,
          [yearId && isUuid(yearId) ? yearId : null, name ? name.trim() : null, sDate || null, eDate || null, id, req.tenantId]
        );

    const updated = formatTerm(result.rows[0]);
    await logAudit(req, {
      action: status && status !== existingStatus ? "STATE_CHANGE" : "UPDATE",
      entityType: "Term",
      entityId: id,
      details: { previous_status: existingStatus, new_status: updated.status, name: updated.name },
    });
    res.json({ success: true, data: updated, message: "Term updated successfully." });
  } catch (error) {
    next(error);
  }
}

router.put("/terms/:id", requireRole("super_admin", "school_admin", "admin"), handleUpdateTerm);
router.patch("/terms/:id", requireRole("super_admin", "school_admin", "admin"), handleUpdateTerm);

router.delete("/terms/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid term ID." });
  }
  try {
    const hasExt = await ensureTermsColumns();
    const hasExtAy = await ensureAcademicYearColumns();
    const existingRes = await pool.query(
      `SELECT t.id, t.name, t.academic_year_id${hasExt ? ", t.status, t.is_current" : ""}, ay.is_current AS ay_is_current${hasExtAy ? ", ay.status AS ay_status" : ""}
       FROM terms t
       LEFT JOIN academic_years ay ON ay.id = t.academic_year_id AND ay.tenant_id = t.tenant_id
       WHERE t.id = $1 AND t.tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Term not found." });
    }
    const existing = existingRes.rows[0];
    const ayStatus = existing.ay_status || (existing.ay_is_current ? "Active" : "Draft");
    if (ayStatus === "Archived") {
      return res.status(400).json({ success: false, message: "Cannot delete terms of an Archived academic year." });
    }
    const termStatus = existing.status || (existing.is_current ? "Active" : "Upcoming");
    if (termStatus === "Closed") {
      return res.status(400).json({ success: false, message: "Closed terms cannot be deleted." });
    }
    if (existing.is_current) {
      return res.status(400).json({ success: false, message: "Cannot delete the current active term. Close it or set another term as current first." });
    }

    const refCheck = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM exams WHERE term_id = $1) AS exam_count,
         (SELECT COUNT(*)::INT FROM timetable_slots WHERE term_id = $1) AS timetable_count,
         (SELECT COUNT(*)::INT FROM fee_structures WHERE term_id = $1) AS fee_count`,
      [id]
    );
    const refs = refCheck.rows[0];
    if (refs.exam_count > 0 || refs.timetable_count > 0 || refs.fee_count > 0) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete term because it is referenced by existing exams, timetable slots, or fee structures.",
      });
    }

    await pool.query(`DELETE FROM terms WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, {
      action: "DELETE",
      entityType: "Term",
      entityId: id,
      details: { name: existing.name },
    });
    res.json({ success: true, message: "Term deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Class Masters / School Classes
// ---------------------------------------------------------------------------
const VALID_CLASS_LEVELS = ["Primary", "Middle", "Secondary", "SrSecondary"];

router.get("/class-masters", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.name, c.short_name, c.description, c.grade_level, c.sequence, c.level, c.status, c.is_active,
              COUNT(s.id)::INTEGER AS section_count
       FROM class_masters c
       LEFT JOIN sections s ON s.class_master_id = c.id AND s.tenant_id = c.tenant_id
       WHERE c.tenant_id = $1
       GROUP BY c.id
       ORDER BY c.sequence ASC NULLS LAST, c.grade_level ASC NULLS LAST, c.name ASC`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows, classes: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/class-masters", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { name, shortName, short_name, description, gradeLevel, grade_level, sequence, level, isActive, is_active, status } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: "Class name is required." });
  }

  if (shortName !== undefined && !String(shortName).trim()) {
    return res.status(400).json({ success: false, message: "Short name cannot be empty." });
  }
  const sName = (shortName ?? short_name ?? "").trim() || null;
  const seqRaw = sequence ?? gradeLevel ?? grade_level ?? 1;
  const seq = Number(seqRaw);
  if (!Number.isInteger(seq) || seq < 1) {
    return res.status(400).json({ success: false, message: "Sequence must be a positive integer." });
  }

  const lvl = level || "Primary";
  if (!VALID_CLASS_LEVELS.includes(lvl)) {
    return res.status(400).json({ success: false, message: `Invalid level. Must be one of: ${VALID_CLASS_LEVELS.join(", ")}.` });
  }

  const active = isActive !== undefined ? Boolean(isActive) : (is_active !== undefined ? Boolean(is_active) : true);
  const cmStatus = status || (active ? "active" : "inactive");

  try {
    const dupName = await pool.query(
      `SELECT id FROM class_masters WHERE tenant_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
      [req.tenantId, name]
    );
    if (dupName.rows.length > 0) {
      return res.status(409).json({ success: false, message: "A class master with this name already exists." });
    }

    if (sName) {
      const dupShort = await pool.query(
        `SELECT id FROM class_masters WHERE tenant_id = $1 AND LOWER(TRIM(short_name)) = LOWER(TRIM($2)) LIMIT 1`,
        [req.tenantId, sName]
      );
      if (dupShort.rows.length > 0) {
        return res.status(409).json({ success: false, message: "A class master with this short name already exists." });
      }
    }

    const result = await pool.query(
      `INSERT INTO class_masters (tenant_id, name, short_name, description, grade_level, sequence, level, status, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, name, short_name, description, grade_level, sequence, level, status, is_active, created_at`,
      [req.tenantId, name.trim(), sName, description?.trim() || null, seq, seq, lvl, cmStatus, active]
    );

    const created = result.rows[0];
    await logAudit(req, {
      action: "CREATE",
      entityType: "ClassMaster",
      entityId: created.id,
      details: { name: created.name, short_name: created.short_name, level: created.level },
    });

    res.status(201).json({ success: true, data: created, class: created });
  } catch (error) {
    next(error);
  }
});

router.put("/class-masters/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid class master ID." });
  }

  const { name, shortName, short_name, description, gradeLevel, grade_level, sequence, level, isActive, is_active, status } = req.body;
  if (name !== undefined && !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Class name is required." });
  }

  const seqRaw = sequence ?? gradeLevel ?? grade_level;
  if (seqRaw !== undefined && (!Number.isInteger(Number(seqRaw)) || Number(seqRaw) < 1)) {
    return res.status(400).json({ success: false, message: "Sequence must be a positive integer." });
  }
  if (level !== undefined && !VALID_CLASS_LEVELS.includes(level)) {
    return res.status(400).json({ success: false, message: `Invalid level. Must be one of: ${VALID_CLASS_LEVELS.join(", ")}.` });
  }

  const active = isActive !== undefined ? Boolean(isActive) : (is_active !== undefined ? Boolean(is_active) : undefined);
  const cmStatus = status || (active !== undefined ? (active ? "active" : "inactive") : undefined);
  const sName = shortName !== undefined ? String(shortName).trim() : (short_name !== undefined ? String(short_name).trim() : undefined);

  try {
    const existingRes = await pool.query(`SELECT id FROM class_masters WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Class master not found." });
    }

    if (name && name.trim()) {
      const dupName = await pool.query(
        `SELECT id FROM class_masters WHERE tenant_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) AND id != $3 LIMIT 1`,
        [req.tenantId, name, id]
      );
      if (dupName.rows.length > 0) {
        return res.status(409).json({ success: false, message: "A class master with this name already exists." });
      }
    }

    if (sName) {
      const dupShort = await pool.query(
        `SELECT id FROM class_masters WHERE tenant_id = $1 AND LOWER(TRIM(short_name)) = LOWER(TRIM($2)) AND id != $3 LIMIT 1`,
        [req.tenantId, sName, id]
      );
      if (dupShort.rows.length > 0) {
        return res.status(409).json({ success: false, message: "A class master with this short name already exists." });
      }
    }

    const seqVal = seqRaw !== undefined ? Number(seqRaw) : null;
    const result = await pool.query(
      `UPDATE class_masters
       SET name = COALESCE($1, name),
           short_name = COALESCE($2, short_name),
           description = COALESCE($3, description),
           grade_level = COALESCE($4, grade_level),
           sequence = COALESCE($5, sequence),
           level = COALESCE($6, level),
           status = COALESCE($7, status),
           is_active = COALESCE($8, is_active)
       WHERE id = $9 AND tenant_id = $10
       RETURNING id, name, short_name, description, grade_level, sequence, level, status, is_active, created_at`,
      [name ? name.trim() : null, sName || null, description !== undefined ? description?.trim() || null : null, seqVal, seqVal, level || null, cmStatus || null, active, id, req.tenantId]
    );

    const updated = result.rows[0];
    await logAudit(req, {
      action: "UPDATE",
      entityType: "ClassMaster",
      entityId: id,
      details: { name: updated.name, short_name: updated.short_name, level: updated.level, is_active: updated.is_active },
    });

    res.json({ success: true, data: updated, class: updated, message: "Class master updated successfully." });
  } catch (error) {
    next(error);
  }
});

router.delete("/class-masters/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid class master ID." });
  }

  try {
    const existingRes = await pool.query(`SELECT id, name FROM class_masters WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Class master not found." });
    }

    const refCheck = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM sections WHERE class_master_id = $1 AND tenant_id = $2) AS section_count,
         (SELECT COUNT(*)::INT FROM class_year_offerings WHERE class_master_id = $1 AND tenant_id = $2) AS offering_count,
         (SELECT COUNT(*)::INT FROM subjects WHERE class_master_id = $1 AND tenant_id = $2) AS subject_count`,
      [id, req.tenantId]
    );
    const refs = refCheck.rows[0];
    if (refs.section_count > 0 || refs.offering_count > 0 || refs.subject_count > 0) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete class master because it is referenced by existing sections, year offerings, or subjects.",
      });
    }

    await pool.query(`DELETE FROM class_masters WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, {
      action: "DELETE",
      entityType: "ClassMaster",
      entityId: id,
      details: { name: existingRes.rows[0].name },
    });

    res.json({ success: true, message: "Class master deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Class-Year Offerings
// ---------------------------------------------------------------------------
let hasExtendedCyoColumns = null;
async function ensureClassYearOfferingColumns() {
  if (hasExtendedCyoColumns !== null) return hasExtendedCyoColumns;
  try {
    const res = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'class_year_offerings'
         AND column_name IN ('offering_code', 'stream', 'is_active')`
    );
    if (res.rows.length >= 3) {
      hasExtendedCyoColumns = true;
    } else {
      await pool.query(`
        ALTER TABLE class_year_offerings ADD COLUMN IF NOT EXISTS offering_code VARCHAR(60);
        ALTER TABLE class_year_offerings ADD COLUMN IF NOT EXISTS stream VARCHAR(100);
        ALTER TABLE class_year_offerings ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_cyo_unique_tenant_year_class_stream
          ON class_year_offerings (tenant_id, academic_year_id, class_master_id, COALESCE(LOWER(TRIM(stream)), ''));
      `);
      hasExtendedCyoColumns = true;
    }
  } catch {
    hasExtendedCyoColumns = false;
  }
  return hasExtendedCyoColumns;
}

function buildOfferingCode(classMaster, stream, academicYear) {
  const shortPart = (classMaster.short_name || classMaster.name || "CLS")
    .trim()
    .replace(/\s+/g, "")
    .slice(0, 8);
  const streamPart = stream ? `-${stream.trim().replace(/\s+/g, "").slice(0, 12)}` : "";
  const yearName = (academicYear.name || academicYear.academic_code || String(academicYear.id)).trim();
  const yearSuffix = yearName.slice(-4);
  return `CYO-${shortPart}${streamPart}-${yearSuffix}`;
}

router.get("/class-year-offerings", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    await ensureClassYearOfferingColumns();
    const { academicYearId } = req.query;
    const params = [req.tenantId];
    let whereExtra = "";
    if (academicYearId) {
      if (!isUuid(String(academicYearId))) {
        return res.status(400).json({ success: false, message: "Invalid academicYearId." });
      }
      params.push(String(academicYearId));
      whereExtra = `AND cyo.academic_year_id = $${params.length}`;
    }

    const result = await pool.query(
      `SELECT cyo.id, cyo.offering_code, cyo.class_master_id, cyo.academic_year_id, cyo.section_id,
              cyo.stream, COALESCE(cyo.is_active, TRUE) AS is_active, cyo.created_at,
              cm.name AS class_name, cm.short_name AS class_short_name,
              ay.name AS academic_year_name
       FROM class_year_offerings cyo
       LEFT JOIN class_masters cm ON cm.id = cyo.class_master_id
       LEFT JOIN academic_years ay ON ay.id = cyo.academic_year_id
       WHERE cyo.tenant_id = $1 ${whereExtra}
       ORDER BY ay.start_date DESC NULLS LAST, cm.sequence ASC NULLS LAST, cm.name ASC, cyo.stream ASC NULLS FIRST`,
      params
    );

    res.json({ success: true, data: result.rows, offerings: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/class-year-offerings", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { classMasterId, academicYearId, stream, offeringCode, isActive } = req.body;
  if (!isUuid(classMasterId) || !isUuid(academicYearId)) {
    return res.status(400).json({ success: false, message: "Valid classMasterId and academicYearId are required." });
  }

  const normalizedStream = typeof stream === "string" && stream.trim() ? stream.trim() : null;
  if (normalizedStream && normalizedStream.length > 100) {
    return res.status(400).json({ success: false, message: "Stream must be 100 characters or fewer." });
  }

  const active = isActive !== undefined ? Boolean(isActive) : true;

  try {
    await ensureClassYearOfferingColumns();

    const cmRes = await pool.query(
      `SELECT id, name, short_name, is_active, status FROM class_masters WHERE id = $1 AND tenant_id = $2`,
      [classMasterId, req.tenantId]
    );
    if (cmRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Class master not found." });
    }
    const cm = cmRes.rows[0];
    if (cm.is_active === false || cm.status === "inactive") {
      return res.status(400).json({ success: false, message: "Selected class master is inactive." });
    }

    const ayRes = await pool.query(
      `SELECT id, name, academic_code, status FROM academic_years WHERE id = $1 AND tenant_id = $2`,
      [academicYearId, req.tenantId]
    );
    if (ayRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Academic year not found." });
    }
    const ay = ayRes.rows[0];
    if (ay.status === "Archived") {
      return res.status(400).json({ success: false, message: "Cannot create offerings for an Archived academic year." });
    }

    const dupRes = await pool.query(
      `SELECT id FROM class_year_offerings
       WHERE tenant_id = $1 AND academic_year_id = $2 AND class_master_id = $3
         AND COALESCE(LOWER(TRIM(stream)), '') = COALESCE(LOWER(TRIM($4)), '')
       LIMIT 1`,
      [req.tenantId, academicYearId, classMasterId, normalizedStream || ""]
    );
    if (dupRes.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "An offering for this class and stream already exists in the selected academic year.",
      });
    }

    const code = (typeof offeringCode === "string" && offeringCode.trim())
      ? offeringCode.trim().slice(0, 60)
      : buildOfferingCode(cm, normalizedStream, ay);

    const insertRes = await pool.query(
      `INSERT INTO class_year_offerings (tenant_id, class_master_id, academic_year_id, offering_code, stream, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, offering_code, class_master_id, academic_year_id, stream, is_active, created_at`,
      [req.tenantId, classMasterId, academicYearId, code, normalizedStream, active]
    );

    const created = insertRes.rows[0];
    await logAudit(req, {
      action: "CREATE",
      entityType: "ClassYearOffering",
      entityId: created.id,
      details: { offering_code: created.offering_code, class_master_id: classMasterId, academic_year_id: academicYearId, stream: normalizedStream },
    });

    res.status(201).json({ success: true, data: created, offering: created });
  } catch (error) {
    next(error);
  }
});

router.post("/class-year-offerings/roll-forward", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { fromYearId, toYearId } = req.body;
  if (!isUuid(fromYearId) || !isUuid(toYearId)) {
    return res.status(400).json({ success: false, message: "Valid fromYearId and toYearId are required." });
  }
  if (fromYearId === toYearId) {
    return res.status(400).json({ success: false, message: "Source and target academic years must be different." });
  }

  try {
    await ensureClassYearOfferingColumns();

    const yearsRes = await pool.query(
      `SELECT id, name, academic_code, status FROM academic_years WHERE id = ANY($1::uuid[]) AND tenant_id = $2`,
      [[fromYearId, toYearId], req.tenantId]
    );
    const fromYear = yearsRes.rows.find((y) => y.id === fromYearId);
    const toYear = yearsRes.rows.find((y) => y.id === toYearId);
    if (!fromYear || !toYear) {
      return res.status(404).json({ success: false, message: "Source or target academic year not found." });
    }
    if (toYear.status === "Archived") {
      return res.status(400).json({ success: false, message: "Cannot roll forward offerings into an Archived academic year." });
    }

    const sourceRes = await pool.query(
      `SELECT cyo.class_master_id, cyo.stream, COALESCE(cyo.is_active, TRUE) AS is_active,
              cm.name AS class_name, cm.short_name AS class_short_name
       FROM class_year_offerings cyo
       JOIN class_masters cm ON cm.id = cyo.class_master_id
       WHERE cyo.tenant_id = $1 AND cyo.academic_year_id = $2`,
      [req.tenantId, fromYearId]
    );

    if (sourceRes.rows.length === 0) {
      return res.status(400).json({ success: false, message: "No offerings found in the source academic year to roll forward." });
    }

    const existingTargetRes = await pool.query(
      `SELECT class_master_id, COALESCE(LOWER(TRIM(stream)), '') AS norm_stream
       FROM class_year_offerings
       WHERE tenant_id = $1 AND academic_year_id = $2`,
      [req.tenantId, toYearId]
    );
    const existingKeys = new Set(existingTargetRes.rows.map((r) => `${r.class_master_id}::${r.norm_stream}`));

    const createdOfferings = [];
    let skippedCount = 0;

    for (const src of sourceRes.rows) {
      const normStream = (src.stream || "").trim().toLowerCase();
      const key = `${src.class_master_id}::${normStream}`;
      if (existingKeys.has(key)) {
        skippedCount++;
        continue;
      }
      const code = buildOfferingCode({ name: src.class_name, short_name: src.class_short_name }, src.stream, toYear);
      const ins = await pool.query(
        `INSERT INTO class_year_offerings (tenant_id, class_master_id, academic_year_id, offering_code, stream, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, offering_code, class_master_id, academic_year_id, stream, is_active, created_at`,
        [req.tenantId, src.class_master_id, toYearId, code, src.stream || null, src.is_active]
      );
      createdOfferings.push(ins.rows[0]);
      existingKeys.add(key);
    }

    await logAudit(req, {
      action: "CREATE",
      entityType: "ClassYearOffering",
      entityId: toYearId,
      details: { fromYearId, toYearId, createdCount: createdOfferings.length, skippedCount },
    });

    res.status(201).json({
      success: true,
      data: createdOfferings,
      createdCount: createdOfferings.length,
      skippedCount,
      message: `Rolled forward ${createdOfferings.length} offering(s)${skippedCount > 0 ? `, skipped ${skippedCount} existing` : ""}.`,
    });
  } catch (error) {
    next(error);
  }
});

router.put("/class-year-offerings/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid offering ID." });
  }

  const { stream, isActive } = req.body;
  const hasStream = stream !== undefined;
  const normalizedStream = hasStream && typeof stream === "string" && stream.trim() ? stream.trim() : null;
  if (normalizedStream && normalizedStream.length > 100) {
    return res.status(400).json({ success: false, message: "Stream must be 100 characters or fewer." });
  }

  try {
    await ensureClassYearOfferingColumns();

    const existingRes = await pool.query(
      `SELECT cyo.id, cyo.class_master_id, cyo.academic_year_id, cyo.stream, cyo.is_active,
              cm.name AS class_name, cm.short_name AS class_short_name,
              ay.name AS academic_year_name, ay.academic_code
       FROM class_year_offerings cyo
       LEFT JOIN class_masters cm ON cm.id = cyo.class_master_id
       LEFT JOIN academic_years ay ON ay.id = cyo.academic_year_id
       WHERE cyo.id = $1 AND cyo.tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Class-year offering not found." });
    }
    const current = existingRes.rows[0];
    const nextStream = hasStream ? normalizedStream : current.stream;
    const nextActive = isActive !== undefined ? Boolean(isActive) : current.is_active;

    if (hasStream) {
      const dupRes = await pool.query(
        `SELECT id FROM class_year_offerings
         WHERE tenant_id = $1 AND academic_year_id = $2 AND class_master_id = $3
           AND COALESCE(LOWER(TRIM(stream)), '') = COALESCE(LOWER(TRIM($4)), '')
           AND id != $5
         LIMIT 1`,
        [req.tenantId, current.academic_year_id, current.class_master_id, nextStream || "", id]
      );
      if (dupRes.rows.length > 0) {
        return res.status(409).json({
          success: false,
          message: "An offering for this class and stream already exists in the selected academic year.",
        });
      }
    }

    const nextCode = hasStream
      ? buildOfferingCode({ name: current.class_name, short_name: current.class_short_name }, nextStream, { name: current.academic_year_name, academic_code: current.academic_code, id: current.academic_year_id })
      : null;

    const updateRes = await pool.query(
      `UPDATE class_year_offerings
       SET stream = $1,
           is_active = $2,
           offering_code = COALESCE($3, offering_code)
       WHERE id = $4 AND tenant_id = $5
       RETURNING id, offering_code, class_master_id, academic_year_id, stream, is_active, created_at`,
      [nextStream, nextActive, nextCode, id, req.tenantId]
    );

    const updated = updateRes.rows[0];
    await logAudit(req, {
      action: "UPDATE",
      entityType: "ClassYearOffering",
      entityId: id,
      details: { stream: updated.stream, is_active: updated.is_active, offering_code: updated.offering_code },
    });

    res.json({ success: true, data: updated, offering: updated, message: "Offering updated successfully." });
  } catch (error) {
    next(error);
  }
});

router.delete("/class-year-offerings/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid offering ID." });
  }

  try {
    await ensureClassYearOfferingColumns();

    const existingRes = await pool.query(
      `SELECT id, offering_code, class_master_id, academic_year_id, stream FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Class-year offering not found." });
    }

    const refCheck = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM student_enrollments WHERE class_offering_id = $1) AS enrollment_count,
         (SELECT COUNT(*)::INT FROM timetable_slots WHERE class_offering_id = $1) AS timetable_count,
         (SELECT COUNT(*)::INT FROM assignments WHERE class_offering_id = $1) AS assignment_count,
         (SELECT COUNT(*)::INT FROM exam_schedules WHERE class_offering_id = $1) AS exam_count,
         (SELECT COUNT(*)::INT FROM student_attendance WHERE class_offering_id = $1) AS attendance_count`,
      [id]
    );
    const refs = refCheck.rows[0];
    if (refs.enrollment_count > 0 || refs.timetable_count > 0 || refs.assignment_count > 0 || refs.exam_count > 0 || refs.attendance_count > 0) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete offering because it is referenced by existing enrollments, timetable slots, assignments, exams, or attendance records.",
      });
    }

    await pool.query(`DELETE FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, {
      action: "DELETE",
      entityType: "ClassYearOffering",
      entityId: id,
      details: { offering_code: existingRes.rows[0].offering_code, stream: existingRes.rows[0].stream },
    });

    res.json({ success: true, message: "Class-year offering deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------
let hasExtendedSectionColumns = null;
async function ensureSectionColumns() {
  if (hasExtendedSectionColumns !== null) return hasExtendedSectionColumns;
  try {
    const res = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'sections'
         AND column_name IN ('class_year_offering_id', 'teacher_name', 'room', 'is_active')`
    );
    if (res.rows.length >= 4) {
      hasExtendedSectionColumns = true;
    } else {
      await pool.query(`
        ALTER TABLE sections ADD COLUMN IF NOT EXISTS class_year_offering_id UUID REFERENCES class_year_offerings(id) ON DELETE CASCADE;
        ALTER TABLE sections ADD COLUMN IF NOT EXISTS teacher_name VARCHAR(120);
        ALTER TABLE sections ADD COLUMN IF NOT EXISTS room VARCHAR(50);
        ALTER TABLE sections ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
      `);
      hasExtendedSectionColumns = true;
    }
  } catch {
    hasExtendedSectionColumns = false;
  }
  return hasExtendedSectionColumns;
}

router.get("/sections", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    await ensureSectionColumns();
    const { class_id, classId, classMasterId, classYearOfferingId, offeringId } = req.query;
    const targetClassId = class_id || classId || classMasterId;
    const targetOfferingId = classYearOfferingId || offeringId;

    if (targetClassId && !isUuid(targetClassId)) {
      return res.status(400).json({ success: false, message: "Invalid classId." });
    }
    if (targetOfferingId && !isUuid(targetOfferingId)) {
      return res.status(400).json({ success: false, message: "Invalid classYearOfferingId." });
    }

    let query = `
      SELECT s.id,
             s.class_master_id,
             s.class_master_id AS class_id,
             COALESCE(s.class_year_offering_id, cyo_match.id) AS class_year_offering_id,
             s.name,
             s.capacity,
             s.room,
             s.teacher_name,
             COALESCE(stu.enrolled_count, 0)::INT AS enrolled_count,
             c.name AS class_name
      FROM sections s
      JOIN class_masters c ON c.id = s.class_master_id AND c.tenant_id = s.tenant_id
      LEFT JOIN LATERAL (
        SELECT cyo.id
        FROM class_year_offerings cyo
        WHERE cyo.class_master_id = s.class_master_id AND cyo.tenant_id = s.tenant_id
        ORDER BY cyo.created_at DESC
        LIMIT 1
      ) cyo_match ON s.class_year_offering_id IS NULL
      LEFT JOIN (
        SELECT section_id, COUNT(*)::INT AS enrolled_count
        FROM students
        WHERE tenant_id = $1 AND section_id IS NOT NULL
        GROUP BY section_id
      ) stu ON stu.section_id = s.id
      WHERE s.tenant_id = $1
    `;
    const params = [req.tenantId];
    if (targetClassId) {
      params.push(targetClassId);
      query += ` AND s.class_master_id = $${params.length}`;
    }
    if (targetOfferingId) {
      params.push(targetOfferingId);
      query += ` AND COALESCE(s.class_year_offering_id, cyo_match.id) = $${params.length}`;
    }
    query += " ORDER BY c.grade_level ASC NULLS LAST, c.name, s.name";

    const result = await pool.query(query, params);

    // Override the legacy cross-year student count with a year-scoped count of
    // active enrollments so the Promotion Engine shows the same number the
    // server enforces when promoting.
    if (result.rows.length > 0) {
      try {
        const sectionIds = result.rows.map((row) => String(row.id));
        const counts = await pool.query(
          `SELECT sec.id AS section_id, COUNT(se.id)::INT AS count
             FROM sections sec
             JOIN student_enrollments se
               ON se.tenant_id = sec.tenant_id
              AND COALESCE(se.status, 'Active') = 'Active'
             JOIN students st ON st.id = se.student_id AND st.tenant_id = se.tenant_id
             LEFT JOIN class_year_offerings se_off
               ON se_off.id = se.class_offering_id AND se_off.tenant_id = se.tenant_id
             LEFT JOIN class_year_offerings own
               ON own.id = COALESCE(
                    sec.class_year_offering_id,
                    (SELECT cyo.id
                       FROM class_year_offerings cyo
                      WHERE cyo.class_master_id = sec.class_master_id
                        AND cyo.tenant_id = sec.tenant_id
                      ORDER BY cyo.created_at DESC
                      LIMIT 1)
                  )
               AND own.tenant_id = sec.tenant_id
            WHERE sec.tenant_id = $1
              AND sec.id = ANY($2::uuid[])
              AND (own.academic_year_id IS NULL OR se.academic_year_id = own.academic_year_id)
              AND (se_off.section_id = sec.id
                   OR (se_off.section_id IS NULL AND st.section_id = sec.id))
            GROUP BY sec.id`,
          [req.tenantId, sectionIds]
        );
        const bySection = new Map(counts.rows.map((row) => [String(row.section_id), Number(row.count) || 0]));
        result.rows.forEach((row) => {
          row.enrolled_count = bySection.get(String(row.id)) || 0;
        });
      } catch (countError) {
        console.error("Unable to compute year-scoped section counts:", countError.message);
      }
    }

    res.json({ success: true, data: result.rows, sections: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/sections", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { classId, classMasterId, class_id, classYearOfferingId, offeringId, name, capacity, room, teacherName, classTeacherName } = req.body || {};
  const targetClassId = classId || classMasterId || class_id;
  const targetOfferingId = classYearOfferingId || offeringId;

  if ((!targetClassId && !targetOfferingId) || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ success: false, message: "classId or classYearOfferingId and name are required." });
  }

  const trimmedName = name.trim();
  if (trimmedName.length > 50) {
    return res.status(400).json({ success: false, message: "Section name must be 50 characters or fewer." });
  }

  let capNum = 40;
  if (capacity !== undefined && capacity !== null && capacity !== "") {
    capNum = Number(capacity);
    if (!Number.isInteger(capNum) || capNum < 1) {
      return res.status(400).json({ success: false, message: "Capacity must be a positive integer." });
    }
  }

  try {
    await ensureSectionColumns();

    let resolvedClassMasterId = null;
    let resolvedOfferingId = null;

    if (targetOfferingId) {
      if (!isUuid(targetOfferingId)) {
        return res.status(400).json({ success: false, message: "Invalid classYearOfferingId." });
      }
      const cyoRes = await pool.query(
        `SELECT id, class_master_id FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`,
        [targetOfferingId, req.tenantId]
      );
      if (cyoRes.rows.length === 0) {
        return res.status(404).json({ success: false, message: "Class-year offering not found." });
      }
      resolvedOfferingId = cyoRes.rows[0].id;
      resolvedClassMasterId = cyoRes.rows[0].class_master_id;
    } else {
      if (!isUuid(targetClassId)) {
        return res.status(400).json({ success: false, message: "Invalid classId." });
      }
      const cmRes = await pool.query(
        `SELECT id FROM class_masters WHERE id = $1 AND tenant_id = $2`,
        [targetClassId, req.tenantId]
      );
      if (cmRes.rows.length === 0) {
        return res.status(404).json({ success: false, message: "Class not found." });
      }
      resolvedClassMasterId = cmRes.rows[0].id;
    }

    const dupRes = resolvedOfferingId
      ? await pool.query(
          `SELECT id FROM sections
           WHERE tenant_id = $1 AND class_year_offering_id = $2 AND LOWER(TRIM(name)) = LOWER($3)
           LIMIT 1`,
          [req.tenantId, resolvedOfferingId, trimmedName]
        )
      : await pool.query(
          `SELECT id FROM sections
           WHERE tenant_id = $1 AND class_master_id = $2 AND class_year_offering_id IS NULL AND LOWER(TRIM(name)) = LOWER($3)
           LIMIT 1`,
          [req.tenantId, resolvedClassMasterId, trimmedName]
        );

    if (dupRes.rows.length > 0) {
      return res.status(409).json({ success: false, message: "This section already exists in the selected class." });
    }

    const teacherVal = typeof (classTeacherName ?? teacherName) === "string" && (classTeacherName ?? teacherName).trim()
      ? (classTeacherName ?? teacherName).trim().slice(0, 120)
      : null;
    const roomVal = typeof room === "string" && room.trim() ? room.trim().slice(0, 50) : null;

    const result = await pool.query(
      `INSERT INTO sections (tenant_id, class_master_id, class_id, class_year_offering_id, name, capacity, room, teacher_name)
       VALUES ($1, $2, $2, $3, $4, $5, $6, $7)
       RETURNING id, class_master_id, class_master_id AS class_id, class_year_offering_id, name, capacity, room, teacher_name, created_at`,
      [req.tenantId, resolvedClassMasterId, resolvedOfferingId, trimmedName, capNum, roomVal, teacherVal]
    );

    const created = { ...result.rows[0], enrolled_count: 0 };
    await logAudit(req, {
      action: "CREATE",
      entityType: "Section",
      entityId: created.id,
      details: { name: created.name, classMasterId: resolvedClassMasterId, classYearOfferingId: resolvedOfferingId, capacity: created.capacity },
    });

    res.status(201).json({ success: true, data: created, section: created });
  } catch (error) {
    next(error);
  }
});

router.put("/sections/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid section ID." });
  }

  const { classId, classMasterId, class_id, classYearOfferingId, offeringId, name, capacity, room, teacherName, classTeacherName } = req.body || {};

  try {
    await ensureSectionColumns();

    const existingRes = await pool.query(
      `SELECT id, class_master_id, class_year_offering_id, name, capacity, room, teacher_name
       FROM sections WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Section not found." });
    }
    const existing = existingRes.rows[0];

    let nextName = existing.name;
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ success: false, message: "Section name cannot be empty." });
      }
      nextName = name.trim();
      if (nextName.length > 50) {
        return res.status(400).json({ success: false, message: "Section name must be 50 characters or fewer." });
      }
    }

    let enrolledCount = 0;
    try {
      const offeringRow = existing.class_year_offering_id
        ? await pool.query(
            `SELECT academic_year_id FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`,
            [existing.class_year_offering_id, req.tenantId]
          )
        : { rows: [] };
      const offeredYearId = offeringRow.rows[0]?.academic_year_id;
      if (offeredYearId) {
        enrolledCount = await countActiveEnrollmentsForSection(pool, req.tenantId, offeredYearId, existing.id);
      } else {
        const stuRes = await pool.query(
          `SELECT COUNT(*)::INT AS enrolled_count FROM students WHERE section_id = $1 AND tenant_id = $2`,
          [id, req.tenantId]
        );
        enrolledCount = stuRes.rows[0]?.enrolled_count || 0;
      }
    } catch (countError) {
      console.error("Unable to compute section enrollment count:", countError.message);
    }

    let nextCapacity = existing.capacity;
    if (capacity !== undefined && capacity !== null && capacity !== "") {
      const capNum = Number(capacity);
      if (!Number.isInteger(capNum) || capNum < 1) {
        return res.status(400).json({ success: false, message: "Capacity must be a positive integer." });
      }
      if (capNum < enrolledCount) {
        return res.status(400).json({
          success: false,
          message: `Capacity cannot be less than currently enrolled students (${enrolledCount}).`,
        });
      }
      nextCapacity = capNum;
    }

    let nextClassMasterId = existing.class_master_id;
    let nextOfferingId = existing.class_year_offering_id;
    const targetOfferingId = classYearOfferingId || offeringId;
    const targetClassId = classId || classMasterId || class_id;

    if (targetOfferingId) {
      if (!isUuid(targetOfferingId)) {
        return res.status(400).json({ success: false, message: "Invalid classYearOfferingId." });
      }
      const cyoRes = await pool.query(
        `SELECT id, class_master_id FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`,
        [targetOfferingId, req.tenantId]
      );
      if (cyoRes.rows.length === 0) {
        return res.status(404).json({ success: false, message: "Class-year offering not found." });
      }
      nextOfferingId = cyoRes.rows[0].id;
      nextClassMasterId = cyoRes.rows[0].class_master_id;
    } else if (targetClassId) {
      if (!isUuid(targetClassId)) {
        return res.status(400).json({ success: false, message: "Invalid classId." });
      }
      const cmRes = await pool.query(
        `SELECT id FROM class_masters WHERE id = $1 AND tenant_id = $2`,
        [targetClassId, req.tenantId]
      );
      if (cmRes.rows.length === 0) {
        return res.status(404).json({ success: false, message: "Class not found." });
      }
      nextClassMasterId = cmRes.rows[0].id;
    }

    const dupRes = nextOfferingId
      ? await pool.query(
          `SELECT id FROM sections
           WHERE tenant_id = $1 AND class_year_offering_id = $2 AND LOWER(TRIM(name)) = LOWER($3) AND id <> $4
           LIMIT 1`,
          [req.tenantId, nextOfferingId, nextName, id]
        )
      : await pool.query(
          `SELECT id FROM sections
           WHERE tenant_id = $1 AND class_master_id = $2 AND class_year_offering_id IS NULL AND LOWER(TRIM(name)) = LOWER($3) AND id <> $4
           LIMIT 1`,
          [req.tenantId, nextClassMasterId, nextName, id]
        );

    if (dupRes.rows.length > 0) {
      return res.status(409).json({ success: false, message: "This section already exists in the selected class." });
    }

    const teacherInput = classTeacherName !== undefined ? classTeacherName : teacherName;
    const nextTeacher = teacherInput !== undefined
      ? (typeof teacherInput === "string" && teacherInput.trim() ? teacherInput.trim().slice(0, 120) : null)
      : existing.teacher_name;
    const nextRoom = room !== undefined
      ? (typeof room === "string" && room.trim() ? room.trim().slice(0, 50) : null)
      : existing.room;

    const updateRes = await pool.query(
      `UPDATE sections
       SET class_master_id = $1,
           class_id = $1,
           class_year_offering_id = $2,
           name = $3,
           capacity = $4,
           room = $5,
           teacher_name = $6
       WHERE id = $7 AND tenant_id = $8
       RETURNING id, class_master_id, class_master_id AS class_id, class_year_offering_id, name, capacity, room, teacher_name, created_at`,
      [nextClassMasterId, nextOfferingId, nextName, nextCapacity, nextRoom, nextTeacher, id, req.tenantId]
    );

    const updated = { ...updateRes.rows[0], enrolled_count: enrolledCount };
    await logAudit(req, {
      action: "UPDATE",
      entityType: "Section",
      entityId: id,
      details: { name: updated.name, capacity: updated.capacity, room: updated.room, teacherName: updated.teacher_name },
    });

    res.json({ success: true, data: updated, section: updated });
  } catch (error) {
    next(error);
  }
});

router.delete("/sections/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid section ID." });
  }

  try {
    const existingRes = await pool.query(
      `SELECT id, name FROM sections WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Section not found." });
    }

    const refCheck = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM students WHERE section_id = $1 AND tenant_id = $2) AS student_count,
         (SELECT COUNT(*)::INT FROM exam_schedules WHERE section_id = $1 AND tenant_id = $2) AS exam_count`,
      [id, req.tenantId]
    );
    const refs = refCheck.rows[0];
    if (refs.student_count > 0 || refs.exam_count > 0) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete section because students or exam schedules are assigned to it.",
      });
    }

    await pool.query(`DELETE FROM sections WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, {
      action: "DELETE",
      entityType: "Section",
      entityId: id,
      details: { name: existingRes.rows[0].name },
    });

    res.json({ success: true, message: "Section deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Curriculum & Subjects
// ---------------------------------------------------------------------------
const VALID_SUBJECT_TYPES = ["Core", "Elective", "Practical", "Language", "Co-Scholastic"];
const VALID_VERSION_STATUSES = ["Draft", "Review", "Approved", "Published", "Active", "Archived"];

// Boards CRUD
router.get("/boards", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, code, name, is_active, created_at FROM boards WHERE tenant_id = $1 ORDER BY name`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/boards", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { code, name, isActive } = req.body || {};
  if (!code || !String(code).trim() || !name || !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Board code and name are required." });
  }
  try {
    const result = await pool.query(
      `INSERT INTO boards (tenant_id, code, name, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [req.tenantId, String(code).trim().toUpperCase(), String(name).trim(), isActive !== undefined ? Boolean(isActive) : true]
    );
    await logAudit(req, { action: "CREATE", entityType: "Board", entityId: result.rows[0].id, details: { code: result.rows[0].code, name: result.rows[0].name } });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A board with this code already exists." });
    }
    next(error);
  }
});

router.put("/boards/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid board ID." });
  const { code, name, isActive } = req.body || {};
  if (!code || !String(code).trim() || !name || !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Board code and name are required." });
  }
  try {
    const result = await pool.query(
      `UPDATE boards SET code = $1, name = $2, is_active = COALESCE($3, is_active)
       WHERE id = $4 AND tenant_id = $5 RETURNING *`,
      [String(code).trim().toUpperCase(), String(name).trim(), isActive !== undefined ? Boolean(isActive) : null, id, req.tenantId]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Board not found." });
    await logAudit(req, { action: "UPDATE", entityType: "Board", entityId: id, details: { code: result.rows[0].code, name: result.rows[0].name } });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A board with this code already exists." });
    }
    next(error);
  }
});

router.delete("/boards/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid board ID." });
  try {
    const existing = await pool.query(`SELECT id, name FROM boards WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (existing.rowCount === 0) return res.status(404).json({ success: false, message: "Board not found." });
    const refCheck = await pool.query(`SELECT COUNT(*)::INT AS cnt FROM curriculums WHERE board_id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (refCheck.rows[0].cnt > 0) {
      return res.status(409).json({ success: false, message: "Cannot delete board because it is referenced by existing curriculums." });
    }
    await pool.query(`DELETE FROM boards WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, { action: "DELETE", entityType: "Board", entityId: id, details: { name: existing.rows[0].name } });
    res.json({ success: true, message: "Board deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// Curriculums CRUD
router.get("/curriculums", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, board_id, name, version, is_active, created_at FROM curriculums WHERE tenant_id = $1 ORDER BY name`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/curriculums", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { boardId, name, version, isActive } = req.body || {};
  if (!name || !String(name).trim() || !version || !String(version).trim() || !isUuid(boardId)) {
    return res.status(400).json({ success: false, message: "Name, valid boardId, and version are required." });
  }
  try {
    const boardCheck = await pool.query(`SELECT id FROM boards WHERE id = $1 AND tenant_id = $2`, [boardId, req.tenantId]);
    if (boardCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Board not found." });
    const result = await pool.query(
      `INSERT INTO curriculums (tenant_id, board_id, name, version, is_active)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.tenantId, boardId, String(name).trim(), String(version).trim(), isActive !== undefined ? Boolean(isActive) : true]
    );
    await logAudit(req, { action: "CREATE", entityType: "Curriculum", entityId: result.rows[0].id, details: { name: result.rows[0].name } });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A curriculum with this name and version already exists for this board." });
    }
    next(error);
  }
});

router.put("/curriculums/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid curriculum ID." });
  const { boardId, name, version, isActive } = req.body || {};
  if (!name || !String(name).trim() || !version || !String(version).trim() || !isUuid(boardId)) {
    return res.status(400).json({ success: false, message: "Name, valid boardId, and version are required." });
  }
  try {
    const boardCheck = await pool.query(`SELECT id FROM boards WHERE id = $1 AND tenant_id = $2`, [boardId, req.tenantId]);
    if (boardCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Board not found." });
    const result = await pool.query(
      `UPDATE curriculums SET board_id = $1, name = $2, version = $3, is_active = COALESCE($4, is_active)
       WHERE id = $5 AND tenant_id = $6 RETURNING *`,
      [boardId, String(name).trim(), String(version).trim(), isActive !== undefined ? Boolean(isActive) : null, id, req.tenantId]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Curriculum not found." });
    await logAudit(req, { action: "UPDATE", entityType: "Curriculum", entityId: id, details: { name: result.rows[0].name } });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A curriculum with this name and version already exists for this board." });
    }
    next(error);
  }
});

router.delete("/curriculums/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid curriculum ID." });
  try {
    const existing = await pool.query(`SELECT id, name FROM curriculums WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (existing.rowCount === 0) return res.status(404).json({ success: false, message: "Curriculum not found." });
    const refCheck = await pool.query(`SELECT COUNT(*)::INT AS cnt FROM subject_groups WHERE curriculum_id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (refCheck.rows[0].cnt > 0) {
      return res.status(409).json({ success: false, message: "Cannot delete curriculum because it is referenced by existing subject groups." });
    }
    await pool.query(`DELETE FROM curriculums WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, { action: "DELETE", entityType: "Curriculum", entityId: id, details: { name: existing.rows[0].name } });
    res.json({ success: true, message: "Curriculum deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// Subject Groups CRUD
router.get("/subject-groups", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, curriculum_id, name, classification, max_subjects, is_active, created_at
       FROM subject_groups WHERE tenant_id = $1 ORDER BY name`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/subject-groups", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { curriculumId, name, classification, maxSubjects, isActive } = req.body || {};
  if (!name || !String(name).trim() || !isUuid(curriculumId)) {
    return res.status(400).json({ success: false, message: "Group name and valid curriculumId are required." });
  }
  const cls = classification || "Core";
  if (!VALID_SUBJECT_TYPES.includes(cls)) {
    return res.status(400).json({ success: false, message: `Invalid classification. Must be one of: ${VALID_SUBJECT_TYPES.join(", ")}.` });
  }
  const parsedMax = maxSubjects !== undefined && maxSubjects !== null && maxSubjects !== "" ? Number(maxSubjects) : null;
  if (parsedMax !== null && (!Number.isInteger(parsedMax) || parsedMax < 1)) {
    return res.status(400).json({ success: false, message: "maxSubjects must be an integer >= 1." });
  }
  try {
    const currCheck = await pool.query(`SELECT id FROM curriculums WHERE id = $1 AND tenant_id = $2`, [curriculumId, req.tenantId]);
    if (currCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Curriculum not found." });
    const result = await pool.query(
      `INSERT INTO subject_groups (tenant_id, curriculum_id, name, classification, max_subjects, is_active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.tenantId, curriculumId, String(name).trim(), cls, cls === "Elective" ? parsedMax : null, isActive !== undefined ? Boolean(isActive) : true]
    );
    await logAudit(req, { action: "CREATE", entityType: "SubjectGroup", entityId: result.rows[0].id, details: { name: result.rows[0].name } });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A subject group with this name already exists in this curriculum." });
    }
    next(error);
  }
});

router.put("/subject-groups/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid subject group ID." });
  const { curriculumId, name, classification, maxSubjects, isActive } = req.body || {};
  if (!name || !String(name).trim() || !isUuid(curriculumId)) {
    return res.status(400).json({ success: false, message: "Group name and valid curriculumId are required." });
  }
  const cls = classification || "Core";
  if (!VALID_SUBJECT_TYPES.includes(cls)) {
    return res.status(400).json({ success: false, message: `Invalid classification. Must be one of: ${VALID_SUBJECT_TYPES.join(", ")}.` });
  }
  const parsedMax = maxSubjects !== undefined && maxSubjects !== null && maxSubjects !== "" ? Number(maxSubjects) : null;
  if (parsedMax !== null && (!Number.isInteger(parsedMax) || parsedMax < 1)) {
    return res.status(400).json({ success: false, message: "maxSubjects must be an integer >= 1." });
  }
  try {
    const currCheck = await pool.query(`SELECT id FROM curriculums WHERE id = $1 AND tenant_id = $2`, [curriculumId, req.tenantId]);
    if (currCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Curriculum not found." });
    const result = await pool.query(
      `UPDATE subject_groups SET curriculum_id = $1, name = $2, classification = $3, max_subjects = $4, is_active = COALESCE($5, is_active)
       WHERE id = $6 AND tenant_id = $7 RETURNING *`,
      [curriculumId, String(name).trim(), cls, cls === "Elective" ? parsedMax : null, isActive !== undefined ? Boolean(isActive) : null, id, req.tenantId]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Subject group not found." });
    await logAudit(req, { action: "UPDATE", entityType: "SubjectGroup", entityId: id, details: { name: result.rows[0].name } });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A subject group with this name already exists in this curriculum." });
    }
    next(error);
  }
});

router.delete("/subject-groups/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid subject group ID." });
  try {
    const existing = await pool.query(`SELECT id, name FROM subject_groups WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (existing.rowCount === 0) return res.status(404).json({ success: false, message: "Subject group not found." });
    const refCheck = await pool.query(`SELECT COUNT(*)::INT AS cnt FROM subjects WHERE subject_group_id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    if (refCheck.rows[0].cnt > 0) {
      return res.status(409).json({ success: false, message: "Cannot delete subject group because it is referenced by existing subjects." });
    }
    await pool.query(`DELETE FROM subject_groups WHERE id = $1 AND tenant_id = $2`, [id, req.tenantId]);
    await logAudit(req, { action: "DELETE", entityType: "SubjectGroup", entityId: id, details: { name: existing.rows[0].name } });
    res.json({ success: true, message: "Subject group deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// Subject Versions CRUD
router.get("/subject-versions", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, subject_master_id, version, name, status, is_active, created_at
       FROM subject_versions WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/subject-versions", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { subjectMasterId, version, name, status, isActive } = req.body || {};
  if (!name || !String(name).trim() || !version || !String(version).trim() || !isUuid(subjectMasterId)) {
    return res.status(400).json({ success: false, message: "Version name, version number, and valid subjectMasterId are required." });
  }
  const verStatus = status || "Draft";
  if (!VALID_VERSION_STATUSES.includes(verStatus)) {
    return res.status(400).json({ success: false, message: `Invalid status. Must be one of: ${VALID_VERSION_STATUSES.join(", ")}.` });
  }
  try {
    const subCheck = await pool.query(`SELECT id FROM subjects WHERE id = $1 AND tenant_id = $2`, [subjectMasterId, req.tenantId]);
    if (subCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Subject master not found." });
    const result = await pool.query(
      `INSERT INTO subject_versions (tenant_id, subject_master_id, version, name, status, is_active)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.tenantId, subjectMasterId, String(version).trim(), String(name).trim(), verStatus, isActive !== undefined ? Boolean(isActive) : true]
    );
    await logAudit(req, { action: "CREATE", entityType: "SubjectVersion", entityId: result.rows[0].id, details: { name: result.rows[0].name, version: result.rows[0].version } });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "This version number already exists for the selected subject." });
    }
    next(error);
  }
});

router.put("/subject-versions/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid subject version ID." });
  const { subjectMasterId, version, name, status, isActive } = req.body || {};
  if (!name || !String(name).trim() || !version || !String(version).trim() || !isUuid(subjectMasterId)) {
    return res.status(400).json({ success: false, message: "Version name, version number, and valid subjectMasterId are required." });
  }
  const verStatus = status || "Draft";
  if (!VALID_VERSION_STATUSES.includes(verStatus)) {
    return res.status(400).json({ success: false, message: `Invalid status. Must be one of: ${VALID_VERSION_STATUSES.join(", ")}.` });
  }
  try {
    const subCheck = await pool.query(`SELECT id FROM subjects WHERE id = $1 AND tenant_id = $2`, [subjectMasterId, req.tenantId]);
    if (subCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Subject master not found." });
    const result = await pool.query(
      `UPDATE subject_versions SET subject_master_id = $1, version = $2, name = $3, status = $4, is_active = COALESCE($5, is_active)
       WHERE id = $6 AND tenant_id = $7 RETURNING *`,
      [subjectMasterId, String(version).trim(), String(name).trim(), verStatus, isActive !== undefined ? Boolean(isActive) : null, id, req.tenantId]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Subject version not found." });
    await logAudit(req, { action: "UPDATE", entityType: "SubjectVersion", entityId: id, details: { name: result.rows[0].name, status: verStatus } });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "This version number already exists for the selected subject." });
    }
    next(error);
  }
});

router.delete("/subject-versions/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid subject version ID." });
  try {
    const result = await pool.query(`DELETE FROM subject_versions WHERE id = $1 AND tenant_id = $2 RETURNING id, name`, [id, req.tenantId]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Subject version not found." });
    await logAudit(req, { action: "DELETE", entityType: "SubjectVersion", entityId: id, details: { name: result.rows[0].name } });
    res.json({ success: true, message: "Subject version deleted successfully." });
  } catch (error) {
    next(error);
  }
});

// Subject Mappings (Assignments) CRUD
router.get("/subject-mappings", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, subject_id, class_year_offering_id, section_id, teacher_id, teacher_name, created_at
       FROM subject_mappings WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/subject-mappings", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { subjectId, classYearOfferingId, sectionId, teacherId, teacherName } = req.body || {};
  if (!isUuid(subjectId) || !isUuid(classYearOfferingId)) {
    return res.status(400).json({ success: false, message: "Valid subjectId and classYearOfferingId are required." });
  }
  if (sectionId && !isUuid(sectionId)) {
    return res.status(400).json({ success: false, message: "Invalid sectionId." });
  }
  if (!teacherName || !String(teacherName).trim()) {
    return res.status(400).json({ success: false, message: "Teacher name is required." });
  }
  try {
    const [subCheck, cyoCheck] = await Promise.all([
      pool.query(`SELECT id FROM subjects WHERE id = $1 AND tenant_id = $2`, [subjectId, req.tenantId]),
      pool.query(`SELECT id FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`, [classYearOfferingId, req.tenantId]),
    ]);
    if (subCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Subject not found." });
    if (cyoCheck.rowCount === 0) return res.status(404).json({ success: false, message: "Class year offering not found." });

    const result = await pool.query(
      `INSERT INTO subject_mappings (tenant_id, subject_id, class_year_offering_id, section_id, teacher_id, teacher_name)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.tenantId, subjectId, classYearOfferingId, sectionId || null, teacherId && isUuid(teacherId) ? teacherId : null, String(teacherName).trim()]
    );
    await logAudit(req, { action: "CREATE", entityType: "SubjectMapping", entityId: result.rows[0].id, details: { subjectId, classYearOfferingId } });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.delete("/subject-mappings/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid subject mapping ID." });
  try {
    const result = await pool.query(`DELETE FROM subject_mappings WHERE id = $1 AND tenant_id = $2 RETURNING id`, [id, req.tenantId]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Subject mapping not found." });
    await logAudit(req, { action: "DELETE", entityType: "SubjectMapping", entityId: id, details: {} });
    res.json({ success: true, message: "Subject assignment deleted successfully." });
  } catch (error) {
    next(error);
  }
});

router.get("/curriculum", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT s.id, s.name, s.code, COALESCE(s.subject_code, s.code) AS subject_code,
              s.description, s.is_active, s.is_elective, s.credits, s.language, s.type,
              s.subject_group_id, s.class_master_id, c.name AS class_name, s.created_at
       FROM subjects s
       LEFT JOIN class_masters c ON c.id = s.class_master_id AND c.tenant_id = s.tenant_id
       WHERE s.tenant_id = $1
       ORDER BY s.name`,
      [req.tenantId]
    );
    res.json({ success: true, data: result.rows, subjects: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/curriculum", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { subjectCode, code, name, description, classMasterId, subjectGroupId, isElective, credits, language, type, isActive } = req.body;
  const subCode = subjectCode || code;
  if (!name || !name.trim()) return res.status(400).json({ success: false, message: "Subject name is required." });
  const parsedCredits = credits !== undefined && credits !== null ? Number(credits) : 1;
  if (Number.isNaN(parsedCredits) || parsedCredits < 0) {
    return res.status(400).json({ success: false, message: "Credits must be 0 or greater." });
  }

  try {
    const finalCode = (subCode || name.slice(0, 4)).trim().toUpperCase();
    const result = await pool.query(
      `INSERT INTO subjects (tenant_id, name, code, subject_code, description, class_master_id, subject_group_id, is_elective, credits, language, type, is_active)
       VALUES ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *, code AS subject_code`,
      [
        req.tenantId,
        name.trim(),
        finalCode,
        description?.trim() || null,
        classMasterId && isUuid(classMasterId) ? classMasterId : null,
        subjectGroupId && isUuid(subjectGroupId) ? subjectGroupId : null,
        Boolean(isElective) || type === "Elective",
        parsedCredits,
        language || 'English',
        type || 'Core',
        isActive !== undefined ? Boolean(isActive) : true
      ]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "A subject with this code or name already exists." });
    }
    next(error);
  }
});

// ---------------------------------------------------------------------------
// Enrollment & Promotions
// ---------------------------------------------------------------------------
const ENROLLMENT_STATUSES = ["Active", "Promoted", "Retained", "Graduated", "TransferredOut", "Withdrawn"];
const TERMINAL_ENROLLMENT_STATUSES = ["Graduated", "TransferredOut", "Withdrawn"];
const VALID_ENROLLMENT_TRANSITIONS = {
  Active: ["Promoted", "Retained", "Graduated", "TransferredOut", "Withdrawn"],
  Withdrawn: ["Active"],
  Promoted: [],
  Retained: [],
  Graduated: [],
  TransferredOut: [],
};

let hasExtendedEnrollmentColumns = null;
async function ensureEnrollmentColumns() {
  if (hasExtendedEnrollmentColumns !== null) return hasExtendedEnrollmentColumns;
  try {
    const res = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'student_enrollments'
         AND column_name IN ('status', 'enroll_date', 'exit_date', 'updated_at')`
    );
    if (res.rows.length >= 4) {
      hasExtendedEnrollmentColumns = true;
    } else {
      await pool.query(`
        ALTER TABLE student_enrollments ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'Active';
        ALTER TABLE student_enrollments ADD COLUMN IF NOT EXISTS enroll_date DATE NOT NULL DEFAULT CURRENT_DATE;
        ALTER TABLE student_enrollments ADD COLUMN IF NOT EXISTS exit_date DATE;
        ALTER TABLE student_enrollments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        CREATE INDEX IF NOT EXISTS idx_student_enrollments_tenant_year ON student_enrollments (tenant_id, academic_year_id);
        CREATE INDEX IF NOT EXISTS idx_student_enrollments_tenant_status ON student_enrollments (tenant_id, status);
        CREATE INDEX IF NOT EXISTS idx_student_enrollments_offering ON student_enrollments (tenant_id, class_offering_id);
      `);
      hasExtendedEnrollmentColumns = true;
    }
  } catch {
    hasExtendedEnrollmentColumns = false;
  }
  return hasExtendedEnrollmentColumns;
}

const ENROLLMENT_SELECT = `
  SELECT se.id,
         s.id AS student_uuid,
         COALESCE(s.admission_number, s.student_id) AS student_code,
         s.student_id AS student_id_code,
         s.admission_number,
         CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
         s.first_name, s.last_name,
         se.academic_year_id,
         se.class_offering_id,
         COALESCE(sec.id, cyo.section_id, s.section_id) AS section_id,
         sec.name AS section_name,
         COALESCE(cyo.class_master_id, s.class_id) AS class_master_id,
         COALESCE(cm.name, s.class_name) AS class_name,
         cyo.stream,
         se.roll_number,
         COALESCE(se.enroll_date, se.enrolled_at::date) AS enroll_date,
         se.exit_date,
         COALESCE(se.status, 'Active') AS status,
         se.enrolled_at,
         se.updated_at
  FROM student_enrollments se
  JOIN students s ON s.id = se.student_id AND s.tenant_id = se.tenant_id
  LEFT JOIN class_year_offerings cyo ON cyo.id = se.class_offering_id AND cyo.tenant_id = se.tenant_id
  LEFT JOIN sections sec ON sec.tenant_id = se.tenant_id
       AND sec.id = COALESCE(cyo.section_id, s.section_id)
  LEFT JOIN class_masters cm ON cm.id = COALESCE(cyo.class_master_id, s.class_id) AND cm.tenant_id = se.tenant_id
  LEFT JOIN academic_years ay ON ay.id = se.academic_year_id AND ay.tenant_id = se.tenant_id
`;

async function fetchEnrollmentRow(id, tenantId, client = pool) {
  const result = await client.query(
    `${ENROLLMENT_SELECT} WHERE se.id = $1 AND se.tenant_id = $2`,
    [id, tenantId]
  );
  return result.rows[0] || null;
}

async function resolveStudentForEnrollment(client, tenantId, studentId) {
  if (typeof studentId !== "string" || !studentId.trim()) return null;
  const value = studentId.trim();
  if (isUuid(value)) {
    const result = await client.query(
      `SELECT id, student_id, admission_number, first_name, last_name, class_id, section_id
       FROM students WHERE id = $1 AND tenant_id = $2`,
      [value, tenantId]
    );
    return result.rows[0] || null;
  }
  const result = await client.query(
    `SELECT id, student_id, admission_number, first_name, last_name, class_id, section_id
     FROM students
     WHERE tenant_id = $1
       AND (LOWER(student_id) = LOWER($2) OR LOWER(COALESCE(admission_number, '')) = LOWER($2))
     LIMIT 1`,
    [tenantId, value]
  );
  return result.rows[0] || null;
}

async function resolveSectionForEnrollment(client, tenantId, sectionId) {
  if (!isUuid(sectionId)) return null;
  await ensureSectionColumns();
  const result = await client.query(
    `SELECT s.id, s.class_master_id, s.name, s.capacity, s.class_year_offering_id,
            cm.name AS class_name
     FROM sections s
     LEFT JOIN class_masters cm ON cm.id = s.class_master_id AND cm.tenant_id = s.tenant_id
     WHERE s.id = $1 AND s.tenant_id = $2`,
    [sectionId, tenantId]
  );
  return result.rows[0] || null;
}

async function resolveOfferingForEnrollment(client, tenantId, section, academicYearId) {
  let yearId = academicYearId && isUuid(String(academicYearId)) ? String(academicYearId) : null;

  if (section.class_year_offering_id) {
    const linked = await client.query(
      `SELECT id, academic_year_id, class_master_id FROM class_year_offerings
       WHERE id = $1 AND tenant_id = $2`,
      [section.class_year_offering_id, tenantId]
    );
    if (linked.rows[0] && linked.rows[0].academic_year_id && (!yearId || linked.rows[0].academic_year_id === yearId)) {
      return linked.rows[0];
    }
  }

  if (!yearId) {
    const current = await client.query(
      `SELECT id FROM academic_years
       WHERE tenant_id = $1 AND is_current = TRUE
       ORDER BY start_date DESC NULLS LAST LIMIT 1`,
      [tenantId]
    );
    yearId = current.rows[0]?.id || null;
  }
  if (!yearId) return null;

  const result = await client.query(
    `SELECT id, academic_year_id, class_master_id
     FROM class_year_offerings
     WHERE tenant_id = $1 AND academic_year_id = $2 AND class_master_id = $3
       AND (section_id = $4 OR section_id IS NULL)
     ORDER BY (section_id = $4) DESC, created_at DESC
     LIMIT 1`,
    [tenantId, yearId, section.class_master_id, section.id]
  );
  return result.rows[0] || null;
}

async function assertYearEnrollable(client, tenantId, academicYearId) {
  const result = await client.query(
    `SELECT id, status FROM academic_years WHERE id = $1 AND tenant_id = $2`,
    [academicYearId, tenantId]
  );
  if (result.rows.length === 0) {
    return { error: { status: 404, message: "Academic year not found." } };
  }
  if (result.rows[0].status === "Archived") {
    return { error: { status: 400, message: "Cannot enroll students in an Archived academic year." } };
  }
  return { year: result.rows[0] };
}

async function countSectionStudents(client, tenantId, sectionId, excludeStudentId = null) {
  const params = [tenantId, sectionId];
  let extra = "";
  if (excludeStudentId) {
    params.push(excludeStudentId);
    extra = ` AND id <> $${params.length}`;
  }
  const result = await client.query(
    `SELECT COUNT(*)::INT AS count FROM students
     WHERE tenant_id = $1 AND section_id = $2 AND status = 'active'${extra}`,
    params
  );
  return result.rows[0]?.count || 0;
}

// ---------------------------------------------------------------------------
// Promotion helpers
// ---------------------------------------------------------------------------
const PROMOTION_ACTIONS = ["Promoted", "Retained", "Graduated", "TransferredOut"];
const MAX_PROMOTION_BATCH = 500;

let hasPromotionRecordsTable = null;
async function ensurePromotionRecords() {
  if (hasPromotionRecordsTable !== null) return hasPromotionRecordsTable;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS promotion_records (
        id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        enrollment_id         UUID REFERENCES student_enrollments(id) ON DELETE SET NULL,
        student_id            UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        academic_year_id      UUID REFERENCES academic_years(id),
        target_academic_year_id UUID REFERENCES academic_years(id),
        target_offering_id    UUID REFERENCES class_year_offerings(id),
        target_section_id     UUID REFERENCES sections(id),
        action                VARCHAR(20) NOT NULL
                              CHECK (action IN ('Promoted', 'Retained', 'Graduated', 'TransferredOut')),
        effective_date        DATE,
        reason                TEXT,
        certificate_no        VARCHAR(100),
        destination_school    VARCHAR(200),
        created_by            UUID,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_promotion_records_tenant_student
        ON promotion_records (tenant_id, student_id, academic_year_id);
      CREATE INDEX IF NOT EXISTS idx_promotion_records_tenant_action
        ON promotion_records (tenant_id, action, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_promotion_records_enrollment
        ON promotion_records (enrollment_id);
    `);
    hasPromotionRecordsTable = true;
  } catch (error) {
    console.error("Unable to ensure promotion_records table:", error.message);
    hasPromotionRecordsTable = false;
  }
  return hasPromotionRecordsTable;
}

function normalizeText(value, maxLength = null) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  return maxLength ? text.slice(0, maxLength) : text;
}

async function recordPromotion(client, req, {
  enrollmentId,
  studentId,
  academicYearId,
  targetAcademicYearId = null,
  targetOfferingId = null,
  targetSectionId = null,
  action,
  effectiveDate = null,
  reason = null,
  certificateNo = null,
  destinationSchool = null,
}) {
  if (!PROMOTION_ACTIONS.includes(action)) return;
  if (!(await ensurePromotionRecords())) return;
  try {
    await client.query(
      `INSERT INTO promotion_records
         (tenant_id, enrollment_id, student_id, academic_year_id, target_academic_year_id,
          target_offering_id, target_section_id, action, effective_date, reason,
          certificate_no, destination_school, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        req.tenantId,
        enrollmentId || null,
        studentId,
        academicYearId || null,
        targetAcademicYearId || null,
        targetOfferingId || null,
        targetSectionId || null,
        action,
        effectiveDate || null,
        reason || null,
        certificateNo || null,
        destinationSchool || null,
        req.user?.id ? String(req.user.id) : null,
      ]
    );
  } catch (error) {
    // Never fail a committed promotion because the audit record could not be written.
    console.error("Unable to write promotion record:", error.message);
  }
}

async function fetchOfferingContext(client, tenantId, offeringId) {
  if (!offeringId || !isUuid(String(offeringId))) return null;
  await ensureClassYearOfferingColumns();
  const result = await client.query(
    `SELECT cyo.id,
            cyo.academic_year_id,
            cyo.class_master_id,
            cyo.stream,
            cyo.is_active,
            cm.sequence AS class_sequence,
            cm.name AS class_name,
            ay.status AS year_status,
            ay.name AS year_name
       FROM class_year_offerings cyo
       JOIN class_masters cm ON cm.id = cyo.class_master_id AND cm.tenant_id = cyo.tenant_id
       LEFT JOIN academic_years ay ON ay.id = cyo.academic_year_id AND ay.tenant_id = cyo.tenant_id
      WHERE cyo.id = $1 AND cyo.tenant_id = $2`,
    [String(offeringId), tenantId]
  );
  return result.rows[0] || null;
}

async function fetchAcademicYear(client, tenantId, academicYearId) {
  if (!academicYearId || !isUuid(String(academicYearId))) return null;
  const result = await client.query(
    `SELECT id, name, start_date, end_date, status, is_current
       FROM academic_years
      WHERE id = $1 AND tenant_id = $2`,
    [String(academicYearId), tenantId]
  );
  return result.rows[0] || null;
}

/**
 * Deterministically resolve the year that follows `currentYearId`.
 * The earliest non-archived year starting after the current year ends wins.
 */
async function resolveNextAcademicYear(client, tenantId, currentYearId) {
  const current = await fetchAcademicYear(client, tenantId, currentYearId);
  if (!current) return null;
  const boundary = toDateStr(current.end_date) || toDateStr(current.start_date);
  const result = await client.query(
    `SELECT id, name, start_date, end_date, status, is_current
       FROM academic_years
      WHERE tenant_id = $1
        AND id <> $2
        AND COALESCE(status, 'Draft') <> 'Archived'
        AND start_date IS NOT NULL
        AND ($3::date IS NULL OR start_date > $3::date)
      ORDER BY start_date ASC, created_at ASC
      LIMIT 1`,
    [tenantId, String(currentYearId), boundary]
  );
  return result.rows[0] || null;
}

/**
 * Count active enrollments that belong to a section for a specific year.
 * Unlike countSectionStudents(), this is year-scoped and based on
 * student_enrollments so historical students cannot inflate the number.
 */
async function countActiveEnrollmentsForSection(client, tenantId, academicYearId, sectionId, excludeStudentId = null) {
  const params = [tenantId, String(academicYearId), String(sectionId)];
  let extra = "";
  if (excludeStudentId) {
    params.push(String(excludeStudentId));
    extra = ` AND s.id <> $${params.length}`;
  }
  const result = await client.query(
    `SELECT COUNT(*)::INT AS count
       FROM student_enrollments se
       JOIN students s ON s.id = se.student_id AND s.tenant_id = se.tenant_id
       LEFT JOIN class_year_offerings cyo ON cyo.id = se.class_offering_id AND cyo.tenant_id = se.tenant_id
      WHERE se.tenant_id = $1
        AND se.academic_year_id = $2
        AND COALESCE(se.status, 'Active') = 'Active'
        AND COALESCE(cyo.section_id, s.section_id) = $3${extra}`,
    params
  );
  return result.rows[0]?.count || 0;
}

async function resolveRetentionOffering(client, tenantId, targetYearId, classMasterId, preferredSectionId = null) {
  if (preferredSectionId) {
    const section = await resolveSectionForEnrollment(client, tenantId, String(preferredSectionId));
    if (section?.class_year_offering_id) {
      const linked = await client.query(
        `SELECT id, academic_year_id, class_master_id
           FROM class_year_offerings
          WHERE id = $1 AND tenant_id = $2`,
        [String(section.class_year_offering_id), tenantId]
      );
      if (linked.rows[0] && String(linked.rows[0].academic_year_id) === String(targetYearId)) {
        return linked.rows[0];
      }
    }
  }
  const result = await client.query(
    `SELECT id, academic_year_id, class_master_id
       FROM class_year_offerings
      WHERE tenant_id = $1
        AND academic_year_id = $2
        AND class_master_id = $3
      ORDER BY (section_id = $4) DESC NULLS LAST, created_at DESC
      LIMIT 1`,
    [tenantId, String(targetYearId), String(classMasterId), preferredSectionId ? String(preferredSectionId) : null]
  );
  return result.rows[0] || null;
}

async function rollNumberConflict(client, tenantId, academicYearId, sectionId, rollNumber, excludeEnrollmentId = null) {
  if (!rollNumber) return false;
  const params = [tenantId, academicYearId, sectionId, String(rollNumber).trim()];
  let extra = "";
  if (excludeEnrollmentId) {
    params.push(excludeEnrollmentId);
    extra = ` AND se.id <> $${params.length}`;
  }
  const result = await client.query(
    `SELECT 1
     FROM student_enrollments se
     JOIN students s ON s.id = se.student_id AND s.tenant_id = se.tenant_id
     LEFT JOIN class_year_offerings cyo ON cyo.id = se.class_offering_id AND cyo.tenant_id = se.tenant_id
     WHERE se.tenant_id = $1 AND se.academic_year_id = $2
       AND COALESCE(cyo.section_id, s.section_id) = $3
       AND COALESCE(LOWER(TRIM(se.roll_number)), '') = LOWER(TRIM($4::text))
       ${extra}
     LIMIT 1`,
    params
  );
  return result.rowCount > 0;
}

router.get("/enrollment", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    await ensureEnrollmentColumns();

    const { academicYearId, sectionId, status } = req.query;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

    if (academicYearId && !isUuid(String(academicYearId))) {
      return res.status(400).json({ success: false, message: "Invalid academicYearId." });
    }
    if (sectionId && !isUuid(String(sectionId))) {
      return res.status(400).json({ success: false, message: "Invalid sectionId." });
    }
    if (status && !ENROLLMENT_STATUSES.includes(String(status))) {
      return res.status(400).json({ success: false, message: "Invalid enrollment status." });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(1000, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));

    const where = ["se.tenant_id = $1"];
    const params = [req.tenantId];

    if (academicYearId) {
      params.push(String(academicYearId));
      where.push(`se.academic_year_id = $${params.length}`);
    }
    if (sectionId) {
      params.push(String(sectionId));
      where.push(`COALESCE(sec.id, cyo.section_id, s.section_id) = $${params.length}`);
    }
    if (status) {
      params.push(String(status));
      where.push(`COALESCE(se.status, 'Active') = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      const i = params.length;
      where.push(`(
        s.first_name ILIKE $${i} OR s.last_name ILIKE $${i}
        OR s.student_id ILIKE $${i} OR COALESCE(s.admission_number, '') ILIKE $${i}
        OR COALESCE(se.roll_number, '') ILIKE $${i}
        OR CONCAT_WS(' ', s.first_name, s.last_name) ILIKE $${i}
      )`);
    }

    const whereSql = `WHERE ${where.join(" AND ")}`;
    const countRes = await pool.query(`${ENROLLMENT_SELECT} ${whereSql}`, params);
    const total = countRes.rowCount;

    const dataRes = await pool.query(
      `${ENROLLMENT_SELECT} ${whereSql}
       ORDER BY ay.start_date DESC NULLS LAST, cm.sequence ASC NULLS LAST,
                sec.name ASC NULLS LAST, se.roll_number NULLS LAST, s.first_name ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit]
    );

    res.json({
      success: true,
      data: dataRes.rows,
      enrollments: dataRes.rows,
      count: total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    next(error);
  }
});

router.post("/enrollment", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const studentId = req.body.studentId || req.body.student_id;
  const sectionId = req.body.sectionId || req.body.section_id;
  const academicYearId = req.body.academicYearId || req.body.academic_year_id;
  const classId = req.body.classId || req.body.class_id || req.body.classMasterId || req.body.class_master_id;
  const rollNumber = req.body.rollNumber !== undefined ? req.body.rollNumber : req.body.roll_number;

  if (!studentId || !sectionId) {
    return res.status(400).json({ success: false, message: "studentId and sectionId required." });
  }
  if (!isUuid(String(sectionId))) {
    return res.status(400).json({ success: false, message: "Invalid section ID." });
  }
  if (academicYearId && !isUuid(String(academicYearId))) {
    return res.status(400).json({ success: false, message: "Invalid academic year ID." });
  }

  const client = await pool.connect();
  try {
    await ensureEnrollmentColumns();
    await ensureSectionColumns();
    await client.query("BEGIN");

    const student = await resolveStudentForEnrollment(client, req.tenantId, String(studentId));
    if (!student) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Student not found." });
    }

    const section = await resolveSectionForEnrollment(client, req.tenantId, String(sectionId));
    if (!section) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Section not found." });
    }

    if (classId && isUuid(String(classId)) && String(classId) !== section.class_master_id) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Section does not belong to the selected class." });
    }

    const offering = await resolveOfferingForEnrollment(
      client,
      req.tenantId,
      section,
      academicYearId ? String(academicYearId) : null
    );
    if (!offering) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "No class-year offering found for the selected section and academic year.",
      });
    }

    const yearCheck = await assertYearEnrollable(client, req.tenantId, offering.academic_year_id);
    if (yearCheck.error) {
      await client.query("ROLLBACK");
      return res.status(yearCheck.error.status).json({ success: false, message: yearCheck.error.message });
    }

    const existingRes = await client.query(
      `SELECT id, status FROM student_enrollments
       WHERE tenant_id = $1 AND student_id = $2 AND academic_year_id = $3`,
      [req.tenantId, student.id, offering.academic_year_id]
    );
    const existing = existingRes.rows[0];
    if (existing && existing.status !== "Withdrawn") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: `Student already has a ${existing.status} enrollment for this academic year.`,
      });
    }

    const normalizedRoll = typeof rollNumber === "string" ? rollNumber.trim() : (rollNumber ?? null);
    if (normalizedRoll && await rollNumberConflict(client, req.tenantId, offering.academic_year_id, section.id, normalizedRoll, existing?.id)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Roll number already assigned in this section." });
    }

    if (!existing) {
      const capacity = Number(section.capacity || 40);
      const enrolled = await countActiveEnrollmentsForSection(
        client,
        req.tenantId,
        offering.academic_year_id,
        section.id,
        student.id
      );
      if (enrolled >= capacity) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, message: "Section is at full capacity." });
      }
    }

    await client.query(
      `UPDATE students
       SET class_id = $1, section_id = $2,
           class_name = COALESCE($3, class_name),
           section = COALESCE($4, section),
           roll_number = COALESCE($5, roll_number),
           updated_at = NOW()
       WHERE id = $6 AND tenant_id = $7`,
      [section.class_master_id, section.id, section.class_name || null, section.name, normalizedRoll || null, student.id, req.tenantId]
    );

    let enrollmentId;
    if (existing) {
      const updated = await client.query(
        `UPDATE student_enrollments
         SET class_offering_id = $1,
             roll_number = COALESCE($2, roll_number),
             status = 'Active',
             enroll_date = CURRENT_DATE,
             exit_date = NULL,
             updated_at = NOW()
         WHERE id = $3 AND tenant_id = $4
         RETURNING id`,
        [offering.id, normalizedRoll || null, existing.id, req.tenantId]
      );
      enrollmentId = updated.rows[0].id;
    } else {
      const inserted = await client.query(
        `INSERT INTO student_enrollments
           (tenant_id, student_id, class_offering_id, academic_year_id, roll_number, status, enroll_date)
         VALUES ($1, $2, $3, $4, $5, 'Active', CURRENT_DATE)
         RETURNING id`,
        [req.tenantId, student.id, offering.id, offering.academic_year_id, normalizedRoll || null]
      );
      enrollmentId = inserted.rows[0].id;
    }

    await client.query("COMMIT");

    const row = await fetchEnrollmentRow(enrollmentId, req.tenantId);
    await logAudit(req, {
      action: existing ? "UPDATE" : "CREATE",
      entityType: "Enrollment",
      entityId: enrollmentId,
      details: {
        student_id: student.id,
        academic_year_id: offering.academic_year_id,
        section_id: section.id,
        roll_number: normalizedRoll || null,
        status: "Active",
      },
    });

    res.status(existing ? 200 : 201).json({
      success: true,
      message: existing ? "Student re-enrolled successfully." : "Student enrolled successfully.",
      data: row,
      enrollment: row,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.put("/enrollment/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid enrollment ID." });
  }

  const status = req.body.status;
  const rollNumber = req.body.rollNumber !== undefined ? req.body.rollNumber : req.body.roll_number;
  const exitDate = req.body.exitDate !== undefined ? req.body.exitDate : req.body.exit_date;
  const enrollDateInput = req.body.enrollDate !== undefined ? req.body.enrollDate : req.body.enroll_date;
  const requestedSectionId =
    req.body.targetSectionId ||
    req.body.retainSectionId ||
    req.body.sectionId ||
    req.body.section_id;
  const targetAcademicYearId = req.body.targetAcademicYearId || req.body.target_academic_year_id;
  const effectiveDate = req.body.effectiveDate || req.body.retainDate || req.body.transferDate || req.body.graduationDate;
  const reason = normalizeText(req.body.reason ?? req.body.retainReason ?? req.body.transferReason, 500);
  const certificateNo = normalizeText(req.body.certificateNo, 100);
  const destinationSchool = normalizeText(req.body.destinationSchool, 200);

  if (status !== undefined && !ENROLLMENT_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid enrollment status." });
  }
  if (exitDate && !isValidDate(String(exitDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Invalid exitDate format. Expected YYYY-MM-DD." });
  }
  if (enrollDateInput && !isValidDate(String(enrollDateInput).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Invalid enrollDate format. Expected YYYY-MM-DD." });
  }
  if (effectiveDate && !isValidDate(String(effectiveDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Invalid effectiveDate format. Expected YYYY-MM-DD." });
  }
  if (requestedSectionId && !isUuid(String(requestedSectionId))) {
    return res.status(400).json({ success: false, message: "Invalid section ID." });
  }
  if (targetAcademicYearId && !isUuid(String(targetAcademicYearId))) {
    return res.status(400).json({ success: false, message: "Invalid target academic year ID." });
  }

  const client = await pool.connect();
  try {
    await ensureEnrollmentColumns();
    await client.query("BEGIN");

    const existing = await fetchEnrollmentRow(id, req.tenantId, client);
    if (!existing) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Enrollment not found." });
    }

    const nextStatus = status !== undefined ? status : existing.status;
    const statusChanged = nextStatus !== existing.status;
    if (statusChanged) {
      const allowed = VALID_ENROLLMENT_TRANSITIONS[existing.status] || [];
      if (!allowed.includes(nextStatus)) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: `Cannot change enrollment status from ${existing.status} to ${nextStatus}.`,
        });
      }
    }

    let nextSectionId = existing.section_id;
    let nextOfferingId = existing.class_offering_id;
    let retention = null;

    // Retention: keep the student in the same class but create an Active
    // enrollment for the following academic year (a real "repeat the year").
    if (nextStatus === "Retained" && statusChanged) {
      const targetYear = targetAcademicYearId
        ? await fetchAcademicYear(client, req.tenantId, targetAcademicYearId)
        : await resolveNextAcademicYear(client, req.tenantId, existing.academic_year_id);
      if (!targetYear) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: "No next academic year is available for retention. Create or activate the next year first.",
        });
      }
      if (String(targetYear.id) === String(existing.academic_year_id)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: "Retention must target a different academic year." });
      }
      if (targetYear.status === "Archived") {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: "Cannot retain a student into an Archived academic year." });
      }

      const offering = await resolveRetentionOffering(
        client,
        req.tenantId,
        targetYear.id,
        existing.class_master_id,
        requestedSectionId ? String(requestedSectionId) : null
      );
      if (!offering) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: "No class-year offering found for the retained class in the next academic year.",
        });
      }

      let section = null;
      if (requestedSectionId) {
        const candidate = await resolveSectionForEnrollment(client, req.tenantId, String(requestedSectionId));
        if (candidate && String(candidate.class_master_id) === String(existing.class_master_id)) {
          const linkedYear = candidate.class_year_offering_id
            ? (await client.query(
                `SELECT academic_year_id FROM class_year_offerings WHERE id = $1 AND tenant_id = $2`,
                [String(candidate.class_year_offering_id), req.tenantId]
              )).rows[0]?.academic_year_id
            : null;
          if (String(linkedYear) === String(targetYear.id)) section = candidate;
        }
      }
      if (!section) {
        const fallback = await client.query(
          `SELECT s.id
             FROM sections s
             JOIN class_year_offerings cyo ON cyo.id = s.class_year_offering_id AND cyo.tenant_id = s.tenant_id
            WHERE s.tenant_id = $1
              AND s.class_master_id = $2
              AND cyo.academic_year_id = $3
              AND COALESCE(s.is_active, TRUE) = TRUE
            ORDER BY s.name ASC
            LIMIT 1`,
          [req.tenantId, existing.class_master_id, String(targetYear.id)]
        );
        if (fallback.rows[0]) {
          section = await resolveSectionForEnrollment(client, req.tenantId, String(fallback.rows[0].id));
        }
      }

      if (section) {
        const capacity = Number(section.capacity || 40);
        const enrolled = await countActiveEnrollmentsForSection(
          client,
          req.tenantId,
          targetYear.id,
          section.id,
          existing.student_uuid
        );
        if (enrolled >= capacity) {
          await client.query("ROLLBACK");
          return res.status(409).json({ success: false, message: "Target section is at full capacity." });
        }
      }

      retention = { targetYear, offering, section };
    }

    // Normal same-year section move (not used for retention).
    if (nextStatus !== "Retained" && requestedSectionId && String(requestedSectionId) !== String(existing.section_id)) {
      if (existing.status !== "Active") {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, message: "Only Active enrollments can be moved to another section." });
      }
      const targetSection = await resolveSectionForEnrollment(client, req.tenantId, String(requestedSectionId));
      if (!targetSection) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, message: "Target section not found." });
      }
      const targetOffering = await resolveOfferingForEnrollment(
        client,
        req.tenantId,
        targetSection,
        existing.academic_year_id
      );
      if (!targetOffering) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: "No offering found for the target section." });
      }
      const capacity = Number(targetSection.capacity || 40);
      const enrolled = await countActiveEnrollmentsForSection(
        client,
        req.tenantId,
        existing.academic_year_id,
        targetSection.id,
        existing.student_uuid
      );
      if (enrolled >= capacity) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, message: "Target section is at full capacity." });
      }
      nextSectionId = targetSection.id;
      nextOfferingId = targetOffering.id;
      await client.query(
        `UPDATE students
         SET class_id = $1, section_id = $2,
             class_name = COALESCE($3, class_name),
             section = $4,
             updated_at = NOW()
         WHERE id = $5 AND tenant_id = $6`,
        [targetSection.class_master_id, targetSection.id, targetSection.class_name || null, targetSection.name, existing.student_uuid, req.tenantId]
      );
    }

    const normalizedRoll = typeof rollNumber === "string" ? rollNumber.trim() : (rollNumber ?? null);
    if (normalizedRoll && await rollNumberConflict(client, req.tenantId, existing.academic_year_id, nextSectionId, normalizedRoll, id)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Roll number already assigned in this section." });
    }

    const terminal = TERMINAL_ENROLLMENT_STATUSES.includes(nextStatus);
    const exitInput = exitDate !== undefined ? exitDate : effectiveDate;
    let nextExitDate = exitInput !== undefined ? (exitInput || null) : existing.exit_date;
    if (terminal && !nextExitDate) {
      nextExitDate = effectiveDate || new Date().toISOString().slice(0, 10);
    }
    if (nextStatus === "Active") {
      nextExitDate = null;
    }
    if (statusChanged && nextStatus === "Retained" && !nextExitDate) {
      // A retained row always leaves the source year, even if no date was supplied.
      nextExitDate = effectiveDate || new Date().toISOString().slice(0, 10);
    }

    if (statusChanged && nextStatus === "Graduated" && !nextExitDate) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "graduationDate is required when graduating a student." });
    }
    if (statusChanged && nextStatus === "TransferredOut" && !destinationSchool) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "destinationSchool is required when transferring a student out." });
    }
    if (statusChanged && nextStatus === "Retained" && !reason) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "reason is required when retaining a student." });
    }

    const enrollDateStr = toDateStr(enrollDateInput || existing.enroll_date);
    const exitDateStr = toDateStr(nextExitDate);
    if (exitDateStr && enrollDateStr && exitDateStr < enrollDateStr) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "exitDate must be on or after enrollDate." });
    }

    await client.query(
      `UPDATE student_enrollments
       SET status = $1,
           roll_number = COALESCE($2, roll_number),
           exit_date = $3,
           class_offering_id = $4,
           enroll_date = COALESCE($7::date, enroll_date),
           updated_at = NOW()
       WHERE id = $5 AND tenant_id = $6`,
      [nextStatus, normalizedRoll || null, nextExitDate, nextOfferingId, id, req.tenantId, enrollDateInput ? toDateStr(enrollDateInput) : null]
    );

    let successorId = null;
    if (retention) {
      const enrollOn = toDateStr(nextExitDate) || new Date().toISOString().slice(0, 10);
      const successor = await client.query(
        `INSERT INTO student_enrollments
           (tenant_id, student_id, class_offering_id, academic_year_id, roll_number, status, enroll_date)
         VALUES ($1, $2, $3, $4, NULL, 'Active', $5::date)
         ON CONFLICT (student_id, academic_year_id)
         DO UPDATE SET class_offering_id = EXCLUDED.class_offering_id,
                       status = 'Active',
                       enroll_date = EXCLUDED.enroll_date,
                       exit_date = NULL,
                       updated_at = NOW()
         RETURNING id`,
        [req.tenantId, existing.student_uuid, retention.offering.id, retention.targetYear.id, enrollOn]
      );
      successorId = successor.rows[0]?.id || null;

      if (retention.section) {
        await client.query(
          `UPDATE students
           SET class_id = $1, section_id = $2,
               class_name = COALESCE($3, class_name),
               section = $4,
               updated_at = NOW()
           WHERE id = $5 AND tenant_id = $6`,
          [
            retention.section.class_master_id || existing.class_master_id,
            retention.section.id,
            retention.section.class_name || null,
            retention.section.name,
            existing.student_uuid,
            req.tenantId,
          ]
        );
      }
    }

    if (statusChanged && PROMOTION_ACTIONS.includes(nextStatus)) {
      await recordPromotion(client, req, {
        enrollmentId: id,
        studentId: existing.student_uuid,
        academicYearId: existing.academic_year_id,
        targetAcademicYearId: retention?.targetYear.id || null,
        targetOfferingId: retention?.offering.id || null,
        targetSectionId: retention?.section?.id || null,
        action: nextStatus,
        effectiveDate: toDateStr(nextExitDate),
        reason,
        certificateNo: nextStatus === "Graduated" ? certificateNo : null,
        destinationSchool: nextStatus === "TransferredOut" ? destinationSchool : null,
      });
    }

    await client.query("COMMIT");

    const row = await fetchEnrollmentRow(id, req.tenantId);
    await logAudit(req, {
      action: statusChanged ? "STATE_CHANGE" : "UPDATE",
      entityType: "Enrollment",
      entityId: id,
      details: {
        from_status: existing.status,
        to_status: nextStatus,
        section_id: retention?.section?.id || nextSectionId,
        roll_number: row?.roll_number || null,
        exit_date: row?.exit_date || null,
        effective_date: toDateStr(nextExitDate),
        reason: reason || null,
        certificate_no: certificateNo || null,
        destination_school: destinationSchool || null,
        target_academic_year_id: retention?.targetYear.id || null,
        target_offering_id: retention?.offering.id || null,
        successor_enrollment_id: successorId,
      },
    });

    res.json({
      success: true,
      message: "Enrollment updated successfully.",
      data: row,
      enrollment: row,
      promotion: {
        action: PROMOTION_ACTIONS.includes(nextStatus) && statusChanged ? nextStatus : null,
        successorEnrollmentId: successorId,
        targetAcademicYearId: retention?.targetYear.id || null,
        targetOfferingId: retention?.offering.id || null,
        targetSectionId: retention?.section?.id || null,
      },
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.post("/enrollment/:id/transfer", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  const targetSectionId = req.body.targetSectionId || req.body.sectionId || req.body.section_id;

  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid enrollment ID." });
  }
  if (!isUuid(String(targetSectionId || ""))) {
    return res.status(400).json({ success: false, message: "Valid targetSectionId required." });
  }

  const client = await pool.connect();
  try {
    await ensureEnrollmentColumns();
    await client.query("BEGIN");

    const existing = await fetchEnrollmentRow(id, req.tenantId, client);
    if (!existing) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Enrollment not found." });
    }
    if (existing.status !== "Active") {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Only Active enrollments can be transferred." });
    }
    if (String(targetSectionId) === String(existing.section_id)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Student is already enrolled in this section." });
    }

    const targetSection = await resolveSectionForEnrollment(client, req.tenantId, String(targetSectionId));
    if (!targetSection) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Target section not found." });
    }
    const targetOffering = await resolveOfferingForEnrollment(
      client,
      req.tenantId,
      targetSection,
      existing.academic_year_id
    );
    if (!targetOffering) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "No offering found for the target section." });
    }

    const capacity = Number(targetSection.capacity || 40);
    const enrolled = await countActiveEnrollmentsForSection(
      client,
      req.tenantId,
      existing.academic_year_id,
      targetSection.id,
      existing.student_uuid
    );
    if (enrolled >= capacity) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Target section is at full capacity." });
    }

    await client.query(
      `UPDATE student_enrollments
       SET class_offering_id = $1, updated_at = NOW()
       WHERE id = $2 AND tenant_id = $3`,
      [targetOffering.id, id, req.tenantId]
    );
    await client.query(
      `UPDATE students
       SET class_id = $1, section_id = $2,
           class_name = COALESCE($3, class_name),
           section = $4,
           updated_at = NOW()
       WHERE id = $5 AND tenant_id = $6`,
      [targetSection.class_master_id, targetSection.id, targetSection.class_name || null, targetSection.name, existing.student_uuid, req.tenantId]
    );

    await client.query("COMMIT");

    const row = await fetchEnrollmentRow(id, req.tenantId);
    await logAudit(req, {
      action: "UPDATE",
      entityType: "Enrollment",
      entityId: id,
      details: {
        action: "TRANSFER",
        from_section_id: existing.section_id,
        to_section_id: targetSection.id,
        academic_year_id: existing.academic_year_id,
      },
    });

    res.json({ success: true, message: `Student transferred to ${targetSection.name}.`, data: row, enrollment: row });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.post("/enrollment/bulk", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const {
    enrollmentIds,
    targetOfferingId,
    targetSectionId,
    effectiveDate,
    targetAcademicYearId,
    allowSequenceOverride: rawSequenceOverride,
  } = req.body;
  const allowSequenceOverride = rawSequenceOverride === true || rawSequenceOverride === "true";

  if (!Array.isArray(enrollmentIds) || enrollmentIds.length === 0) {
    return res.status(400).json({ success: false, message: "enrollmentIds array is required." });
  }
  if (enrollmentIds.length > MAX_PROMOTION_BATCH) {
    return res.status(400).json({
      success: false,
      message: `A maximum of ${MAX_PROMOTION_BATCH} enrollments can be promoted per request.`,
    });
  }
  if (!isUuid(String(targetOfferingId || "")) || !isUuid(String(targetSectionId || ""))) {
    return res.status(400).json({ success: false, message: "Valid targetOfferingId and targetSectionId required." });
  }
  if (effectiveDate && !isValidDate(String(effectiveDate).slice(0, 10))) {
    return res.status(400).json({ success: false, message: "Invalid effectiveDate format. Expected YYYY-MM-DD." });
  }
  if (targetAcademicYearId && !isUuid(String(targetAcademicYearId))) {
    return res.status(400).json({ success: false, message: "Invalid target academic year ID." });
  }

  const client = await pool.connect();
  try {
    await ensureEnrollmentColumns();
    await client.query("BEGIN");

    const section = await resolveSectionForEnrollment(client, req.tenantId, String(targetSectionId));
    if (!section) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Target section not found." });
    }

    const offering = await fetchOfferingContext(client, req.tenantId, String(targetOfferingId));
    if (!offering) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Target offering not found." });
    }

    const yearCheck = await assertYearEnrollable(client, req.tenantId, offering.academic_year_id);
    if (yearCheck.error) {
      await client.query("ROLLBACK");
      return res.status(yearCheck.error.status).json({ success: false, message: yearCheck.error.message });
    }

    if (targetAcademicYearId && String(targetAcademicYearId) !== String(offering.academic_year_id)) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "targetAcademicYearId does not match the selected offering's academic year.",
      });
    }

    if (section.class_master_id && offering.class_master_id &&
        String(section.class_master_id) !== String(offering.class_master_id)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Target section does not belong to the selected offering." });
    }
    if (section.class_year_offering_id &&
        String(section.class_year_offering_id) !== String(offering.id)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Target section does not belong to the selected offering." });
    }
    if (offering.is_active === false) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Target class-year offering is inactive." });
    }

    const today = new Date().toISOString().slice(0, 10);
    const effective = effectiveDate ? String(effectiveDate).slice(0, 10) : today;
    const capacity = Number(section.capacity || 40);
    let enrolledCount = await countActiveEnrollmentsForSection(
      client,
      req.tenantId,
      offering.academic_year_id,
      section.id
    );
    let promoted = 0;
    const skippedDetails = [];

    for (const rawId of enrollmentIds) {
      const enrollmentId = String(rawId);
      if (!isUuid(enrollmentId)) {
        skippedDetails.push({ enrollmentId, reason: "Invalid enrollment id." });
        continue;
      }

      const existing = await fetchEnrollmentRow(enrollmentId, req.tenantId, client);
      if (!existing) {
        skippedDetails.push({ enrollmentId, reason: "Enrollment not found." });
        continue;
      }
      if (existing.status !== "Active") {
        skippedDetails.push({ enrollmentId, reason: `Enrollment is ${existing.status}, not Active.` });
        continue;
      }
      if (String(existing.academic_year_id) === String(offering.academic_year_id)) {
        skippedDetails.push({ enrollmentId, reason: "Target year matches the current academic year." });
        continue;
      }

      const sourceOffering = await fetchOfferingContext(client, req.tenantId, existing.class_offering_id);
      if (!allowSequenceOverride && sourceOffering && offering.class_sequence != null && sourceOffering.class_sequence != null) {
        if (Number(offering.class_sequence) !== Number(sourceOffering.class_sequence) + 1) {
          skippedDetails.push({
            enrollmentId,
            reason: `Class must advance by one (from ${sourceOffering.class_name} to ${offering.class_name}); enable the override to allow a different target.`,
          });
          continue;
        }
      }

      if (enrolledCount >= capacity) {
        skippedDetails.push({ enrollmentId, reason: "Target section is at full capacity." });
        continue;
      }

      await client.query(
        `INSERT INTO student_enrollments
           (tenant_id, student_id, class_offering_id, academic_year_id, roll_number, status, enroll_date)
         VALUES ($1, $2, $3, $4, NULL, 'Active', $5::date)
         ON CONFLICT (student_id, academic_year_id)
         DO UPDATE SET class_offering_id = EXCLUDED.class_offering_id,
                       status = 'Active',
                       enroll_date = EXCLUDED.enroll_date,
                       exit_date = NULL,
                       updated_at = NOW()`,
        [req.tenantId, existing.student_uuid, offering.id, offering.academic_year_id, effective]
      );

      await client.query(
        `UPDATE student_enrollments
         SET status = 'Promoted', exit_date = $1, updated_at = NOW()
         WHERE id = $2 AND tenant_id = $3`,
        [effective, enrollmentId, req.tenantId]
      );

      await client.query(
        `UPDATE students
         SET class_id = $1, section_id = $2,
             class_name = COALESCE($3, class_name),
             section = $4,
             roll_number = NULL,
             updated_at = NOW()
         WHERE id = $5 AND tenant_id = $6`,
        [section.class_master_id, section.id, section.class_name || null, section.name, existing.student_uuid, req.tenantId]
      );

      await recordPromotion(client, req, {
        enrollmentId,
        studentId: existing.student_uuid,
        academicYearId: existing.academic_year_id,
        targetAcademicYearId: offering.academic_year_id,
        targetOfferingId: offering.id,
        targetSectionId: section.id,
        action: "Promoted",
        effectiveDate: effective,
      });

      promoted += 1;
      enrolledCount += 1;
    }

    await client.query("COMMIT");

    const skipped = skippedDetails.length;
    await logAudit(req, {
      action: "UPDATE",
      entityType: "Enrollment",
      entityId: offering.id,
      details: {
        action: "BULK_PROMOTE",
        target_section_id: section.id,
        target_offering_id: offering.id,
        target_academic_year_id: offering.academic_year_id,
        effective_date: effective,
        source_enrollment_ids: enrollmentIds,
        promoted,
        skipped,
        skipped_details: skippedDetails,
      },
    });

    res.json({
      success: true,
      message: promoted > 0
        ? `Promoted ${promoted} of ${enrollmentIds.length} student(s).`
        : `No students were promoted. ${skipped} skipped.`,
      promoted,
      skipped,
      skippedDetails,
      targetOfferingId: offering.id,
      targetSectionId: section.id,
      targetAcademicYearId: offering.academic_year_id,
      effectiveDate: effective,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

// Legacy endpoint retained for backwards compatibility. The Promotion Engine
// uses POST /enrollment/bulk instead. Tenant scoping, UUID validation,
// transaction safety and audit logging are enforced here as well.
router.post("/promotion", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { studentIds, toClassId, toSectionId } = req.body;
  if (!Array.isArray(studentIds) || studentIds.length === 0 || !isUuid(String(toClassId || ""))) {
    return res.status(400).json({ success: false, message: "studentIds array and a valid toClassId are required." });
  }
  if (studentIds.length > MAX_PROMOTION_BATCH) {
    return res.status(400).json({
      success: false,
      message: `A maximum of ${MAX_PROMOTION_BATCH} students can be promoted per request.`,
    });
  }
  if (toSectionId && !isUuid(String(toSectionId))) {
    return res.status(400).json({ success: false, message: "Invalid toSectionId." });
  }

  const ids = [...new Set(studentIds.filter((value) => isUuid(String(value))).map((value) => String(value)))];
  if (ids.length === 0) {
    return res.status(400).json({ success: false, message: "No valid student ids were supplied." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const classRow = await client.query(
      `SELECT id, name FROM class_masters WHERE id = $1 AND tenant_id = $2`,
      [String(toClassId), req.tenantId]
    );
    if (!classRow.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Target class not found." });
    }

    let sectionName = null;
    if (toSectionId) {
      const secRow = await client.query(
        `SELECT id, name, class_master_id FROM sections WHERE id = $1 AND tenant_id = $2`,
        [String(toSectionId), req.tenantId]
      );
      if (!secRow.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, message: "Target section not found." });
      }
      if (secRow.rows[0].class_master_id && String(secRow.rows[0].class_master_id) !== String(toClassId)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: "Target section does not belong to the selected class." });
      }
      sectionName = secRow.rows[0].name;
    }

    const result = await client.query(
      `UPDATE students
       SET class_id = $1, section_id = $2,
           class_name = $3, section = $4,
           updated_at = NOW()
       WHERE id = ANY($5::uuid[]) AND tenant_id = $6`,
      [toClassId, toSectionId || null, classRow.rows[0].name, sectionName, ids, req.tenantId]
    );

    await client.query("COMMIT");

    await logAudit(req, {
      action: "UPDATE",
      entityType: "Student",
      entityId: toClassId,
      details: {
        action: "LEGACY_PROMOTION",
        to_class_id: toClassId,
        to_section_id: toSectionId || null,
        student_ids: ids,
        promoted: result.rowCount,
        skipped: ids.length - result.rowCount,
      },
    });

    res.set("Deprecation", "true");
    res.json({
      success: true,
      message: `Successfully promoted ${result.rowCount} of ${ids.length} student(s).`,
      promoted: result.rowCount,
      skipped: ids.length - result.rowCount,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// ID Cards
// ---------------------------------------------------------------------------
const ID_CARD_SCOPES = ["Global", "Campus", "Grade", "Staff", "Visitor"];
const ID_CARD_ORIENTATIONS = ["landscape", "portrait"];
const ID_CARD_FORMATS = ["PDF", "PNG", "Excel"];
const ID_CARD_STATUSES = ["Active", "Expired", "Lost", "Revoked", "Reissued"];
const ID_CARD_STATUS_TRANSITIONS = {
  Active: ["Expired", "Lost", "Revoked"],
  Expired: ["Reissued"],
  Lost: ["Reissued", "Revoked"],
  Revoked: [],
  Reissued: ["Active", "Lost", "Revoked"],
};
const ID_CARD_MAX_BATCH = 500;
const ID_CARD_MAX_REPRINTS = 3;
const ID_CARD_MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const ID_CARD_UPLOAD_DIR = path.join(__dirname, "../../uploads/id-cards");

let idCardTablesReady = null;
async function ensureIdCardTables() {
  if (idCardTablesReady) return true;
  const migrationPath = path.join(__dirname, "../../db/migrations/027_id_cards.sql");
  const sql = fs.readFileSync(migrationPath, "utf8");
  await pool.query(sql);
  idCardTablesReady = true;
  return true;
}

let idCardBulkTablesReady = null;
async function ensureIdCardBulkTables() {
  if (idCardBulkTablesReady) return true;
  await ensureIdCardTables();
  const migrationPath = path.join(__dirname, "../../db/migrations/028_id_card_bulk_import.sql");
  const sql = fs.readFileSync(migrationPath, "utf8");
  await pool.query(sql);
  idCardBulkTablesReady = true;
  return true;
}

const bulkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
  fileFilter: (req, file, callback) => {
    const name = String(file.originalname || "");
    const mime = String(file.mimetype || "");
    const isXlsx =
      /\.xlsx$/i.test(name) ||
      mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
      mime === "application/octet-stream";
    if (!isXlsx) {
      return callback(new Error("Only .xlsx files are supported. Re-download the template and try again."));
    }
    return callback(null, true);
  },
});

function uploadSingleXlsx(req, res, next) {
  bulkUpload.single("file")(req, res, (error) => {
    if (!error) return next();
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? "The file is too large. The maximum size is 5 MB."
        : error.message || "Unable to read the uploaded file.";
    return res.status(400).json({ success: false, message });
  });
}

async function ensureClassAndSection(client, tenantId, standard, sectionName) {
  let classRes = await client.query(
    `SELECT id, name FROM class_masters
      WHERE tenant_id = $1 AND grade_level = $2
      ORDER BY created_at ASC
      LIMIT 1`,
    [tenantId, standard.grade]
  );
  if (classRes.rows.length === 0) {
    await client.query(
      `INSERT INTO class_masters (tenant_id, name, grade_level)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [tenantId, `Class ${standard.roman}`, standard.grade]
    );
    classRes = await client.query(
      `SELECT id, name FROM class_masters
        WHERE tenant_id = $1 AND grade_level = $2
        ORDER BY created_at ASC
        LIMIT 1`,
      [tenantId, standard.grade]
    );
  }
  if (classRes.rows.length === 0) {
    throw new Error(`Unable to create Class ${standard.roman}.`);
  }
  const classMaster = classRes.rows[0];

  let sectionRes = await client.query(
    `SELECT id, name FROM sections
      WHERE tenant_id = $1 AND class_master_id = $2 AND UPPER(name) = UPPER($3)
      LIMIT 1`,
    [tenantId, classMaster.id, sectionName]
  );
  if (sectionRes.rows.length === 0) {
    await client.query(
      `INSERT INTO sections (tenant_id, class_master_id, name, capacity)
       VALUES ($1, $2, $3, 40)
       ON CONFLICT DO NOTHING`,
      [tenantId, classMaster.id, sectionName]
    );
    sectionRes = await client.query(
      `SELECT id, name FROM sections
        WHERE tenant_id = $1 AND class_master_id = $2 AND UPPER(name) = UPPER($3)
        LIMIT 1`,
      [tenantId, classMaster.id, sectionName]
    );
  }
  if (sectionRes.rows.length === 0) {
    throw new Error(`Unable to create Section ${sectionName} for Class ${standard.roman}.`);
  }

  return {
    classId: classMaster.id,
    className: classMaster.name,
    sectionId: sectionRes.rows[0].id,
    sectionName: sectionRes.rows[0].name,
  };
}

async function nextStudentCode(client, schoolCode) {
  const sequence = await client.query("SELECT nextval('student_code_seq') AS value");
  const prefix =
    String(schoolCode || "SCH")
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 8)
      .toUpperCase() || "SCH";
  const year = new Date().getFullYear();
  return `STU-${prefix}-${year}-${String(sequence.rows[0].value).padStart(6, "0")}`.slice(0, 30);
}

async function insertImportedStudent(client, { tenantId, row, classInfo, schoolCode }) {
  const studentCode = row.studentCode || (await nextStudentCode(client, schoolCode));
  const result = await client.query(
    `INSERT INTO students (
       tenant_id, student_id, admission_number, first_name, last_name,
       class_name, section, class_id, section_id, roll_number,
       email, phone, emergency_contact_phone, date_of_birth, gender,
       blood_group, address, city, admission_date, status,
       guardian_name, house, bus_route, national_id
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10,
       $11, $12, $13, $14, $15,
       $16, $17, $18, $19, 'active',
       $20, $21, $22, $23
     )
     RETURNING *`,
    [
      tenantId,
      studentCode,
      row.admissionNo,
      row.firstName,
      row.lastName || "",
      classInfo.className,
      classInfo.sectionName,
      classInfo.classId,
      classInfo.sectionId,
      row.rollNumber,
      row.email || null,
      row.parentPhone || null,
      row.parentPhone || null,
      row.dob || null,
      row.gender || null,
      row.bloodGroup || null,
      row.address || null,
      row.city || null,
      row.admissionDate || new Date().toISOString().slice(0, 10),
      row.guardianName || null,
      row.house || null,
      row.busRoute || null,
      row.nationalId || null,
    ]
  );
  return result.rows[0];
}

async function issueCardsForImportedStudents(client, {
  tenantId,
  template,
  studentIds,
  exportFormat,
  notes,
  user,
  branding,
}) {
  const batchRes = await client.query(
    `INSERT INTO id_card_print_batches (
       tenant_id, template_id, template_version, printed_by, printed_by_name,
       student_count, status, school_id, section_id, export_format, notes
     ) VALUES ($1, $2, $3, $4, $5, $6, 'Completed', $7, NULL, $8, $9)
     RETURNING *`,
    [
      tenantId,
      template.id,
      template.version,
      user?.id || null,
      user?.email || user?.role || "Admin User",
      studentIds.length,
      branding.shortName || null,
      exportFormat || "PDF",
      notes || null,
    ]
  );
  const batch = batchRes.rows[0];

  const expiresAt =
    template.expiryMonths > 0
      ? new Date(Date.now() + template.expiryMonths * 30 * 24 * 60 * 60 * 1000)
      : null;

  for (const studentId of studentIds) {
    const prior = await client.query(
      `UPDATE issued_cards
          SET status = 'Reissued', last_activity_at = NOW()
        WHERE tenant_id = $1 AND student_id = $2 AND status = 'Active'
        RETURNING id`,
      [tenantId, studentId]
    );
    for (const priorCard of prior.rows) {
      await client.query(
        `INSERT INTO issued_card_events (tenant_id, card_id, event_type, from_status, to_status, reason, actor_id)
         VALUES ($1, $2, 'Reissued', 'Active', 'Reissued', 'Superseded by a new issuance', $3)`,
        [tenantId, priorCard.id, user?.id || null]
      );
    }

    const cardNumber = await nextIdCardNumber(client, branding.shortName);
    const cardRes = await client.query(
      `INSERT INTO issued_cards (
         tenant_id, student_id, template_id, batch_id, card_number, issued_at,
         expires_at, status, reprints, created_by
       ) VALUES ($1, $2, $3, $4, $5, NOW(), $6, 'Active', 0, $7)
       RETURNING *`,
      [tenantId, studentId, template.id, batch.id, cardNumber, expiresAt, user?.id || null]
    );
    await client.query(
      `INSERT INTO issued_card_events (tenant_id, card_id, event_type, to_status, actor_id)
       VALUES ($1, $2, 'Issued', 'Active', $3)`,
      [tenantId, cardRes.rows[0].id, user?.id || null]
    );
  }

  return batch;
}

function mapImportedStudentRow(row, extra = {}) {
  const classLabel = row.class_name || (row.standard ? `Class ${row.standard}` : "Class");
  const sectionName = row.section || "A";
  const name = `${row.first_name || ""} ${row.last_name || ""}`.trim() || "Student";
  return {
    id: row.id,
    studentId: row.id,
    studentCode: row.student_id || undefined,
    admissionNo: row.admission_number || undefined,
    admissionNumber: row.admission_number || undefined,
    firstName: row.first_name || "",
    lastName: row.last_name || "",
    name,
    studentName: name,
    className: classLabel,
    class: `${classLabel} - ${sectionName}`,
    standard: extra.standard || classLabel.replace(/^Class\s+/i, "").replace(/^Grade\s+/i, ""),
    section: sectionName,
    sectionId: row.section_id || undefined,
    section_id: row.section_id || undefined,
    classId: row.class_id || undefined,
    class_id: row.class_id || undefined,
    rollNumber: row.roll_number || "",
    roll_number: row.roll_number || "",
    dob: row.date_of_birth ? String(row.date_of_birth).slice(0, 10) : "",
    date_of_birth: row.date_of_birth ? String(row.date_of_birth).slice(0, 10) : "",
    gender: row.gender || "",
    bloodGroup: row.blood_group || "",
    blood_group: row.blood_group || "",
    guardianName: row.guardian_name || "",
    guardian_name: row.guardian_name || "",
    parentPhone: row.emergency_contact_phone || row.phone || "",
    emergency_contact_phone: row.emergency_contact_phone || row.phone || "",
    email: row.email || "",
    address: row.address || "",
    city: row.city || "",
    house: row.house || "",
    houseColor: row.house || "",
    busRoute: row.bus_route || "",
    bus_route: row.bus_route || "",
    photo: row.avatar_url || "",
    avatar_url: row.avatar_url || "",
    qr_code: row.student_id || row.id,
    status: row.status || "active",
  };
}

function starterTemplateElements(branding) {
  return [
    {
      id: "el_starter_logo",
      type: "image",
      x: 12, y: 10, width: 40, height: 40,
      content: "{{school.logo}}",
      style: { borderRadius: "50%" },
    },
    {
      id: "el_starter_school",
      type: "text",
      x: 58, y: 10, width: 250, height: 17,
      content: "{{school.name}}",
      style: { fontSize: "11px", fontWeight: "700", color: "#0f172a" },
    },
    {
      id: "el_starter_address",
      type: "text",
      x: 58, y: 27, width: 250, height: 14,
      content: "{{school.address}}",
      style: { fontSize: "7px", color: "#475569" },
    },
    {
      id: "el_starter_photo",
      type: "image",
      x: 14, y: 60, width: 64, height: 80,
      content: "{{student.photo}}",
      style: { borderRadius: "6px", border: "2px solid #e2e8f0" },
    },
    {
      id: "el_starter_name",
      type: "text",
      x: 88, y: 56, width: 210, height: 18,
      content: "{{student.name}}",
      style: { fontSize: "13px", fontWeight: "700", color: "#0f172a" },
    },
    {
      id: "el_starter_class",
      type: "text",
      x: 88, y: 76, width: 210, height: 12,
      content: "Class: {{student.class}}",
      style: { fontSize: "8px", color: "#334155" },
    },
    {
      id: "el_starter_roll",
      type: "text",
      x: 88, y: 89, width: 110, height: 12,
      content: "Roll No: {{student.rollNumber}}",
      style: { fontSize: "8px", color: "#334155" },
    },
    {
      id: "el_starter_admission",
      type: "text",
      x: 88, y: 102, width: 210, height: 12,
      content: "Adm No: {{student.admissionNo}}",
      style: { fontSize: "8px", color: "#334155" },
    },
    {
      id: "el_starter_blood",
      type: "text",
      x: 88, y: 115, width: 110, height: 12,
      content: "Blood: {{student.bloodGroup}}",
      style: { fontSize: "8px", color: "#334155" },
    },
    {
      id: "el_starter_dob",
      type: "text",
      x: 88, y: 128, width: 140, height: 12,
      content: "DOB: {{student.dob}}",
      style: { fontSize: "8px", color: "#334155" },
    },
    {
      id: "el_starter_contact",
      type: "text",
      x: 88, y: 141, width: 170, height: 12,
      content: "Contact: {{student.parentPhone}}",
      style: { fontSize: "8px", color: "#334155" },
    },
    {
      id: "el_starter_house",
      type: "text",
      x: 14, y: 146, width: 64, height: 12,
      content: "House: {{student.house}}",
      style: { fontSize: "7px", color: "#334155" },
    },
    {
      id: "el_starter_bus",
      type: "text",
      x: 14, y: 158, width: 64, height: 12,
      content: "Bus: {{student.busRoute}}",
      style: { fontSize: "7px", color: "#334155" },
    },
    {
      id: "el_starter_qr",
      type: "qrcode",
      x: 270, y: 140, width: 40, height: 40,
      content: "{{student.qr_code}}",
      style: { borderRadius: "4px" },
    },
    {
      id: "el_starter_barcode",
      type: "barcode",
      x: 14, y: 178, width: 130, height: 20,
      content: "{{student.admissionNo}}",
      style: {},
    },
    {
      id: "el_starter_footer",
      type: "text",
      x: 150, y: 182, width: 130, height: 12,
      content: "{{school.name}}  •  {{student.guardianName}}",
      style: { fontSize: "6px", color: "#64748b", textAlign: "right" },
    },
  ].map((element) => ({
    ...element,
  }));
}

function mapIdCardTemplateRow(row) {
  return {
    id: row.id,
    name: row.name,
    scope: row.scope,
    scopeValue: row.scope_value || undefined,
    schoolId: row.school_id || undefined,
    classId: row.class_id || undefined,
    status: row.status,
    version: Number(row.version),
    elements: Array.isArray(row.elements) ? row.elements : [],
    backElements: Array.isArray(row.back_elements) ? row.back_elements : [],
    width: Number(row.width),
    height: Number(row.height),
    orientation: row.orientation,
    hasBackSide: Boolean(row.has_back_side),
    cardStyle: row.card_style || {},
    expiryMonths: Number(row.expiry_months),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateIdCardElement(element, cardWidth, cardHeight, index, side) {
  if (!element || typeof element !== "object") {
    return `Element ${index + 1} on the ${side} side is invalid.`;
  }
  if (!["text", "image", "shape", "qrcode", "barcode"].includes(element.type)) {
    return `Element ${index + 1} on the ${side} side has an unsupported type.`;
  }
  const x = Number(element.x);
  const y = Number(element.y);
  const width = Number(element.width);
  const height = Number(element.height);
  if (![x, y, width, height].every((value) => Number.isFinite(value))) {
    return `Element ${index + 1} on the ${side} side must have numeric x, y, width, and height.`;
  }
  if (x < 0 || y < 0 || width <= 0 || height <= 0) {
    return `Element ${index + 1} on the ${side} side must have positive dimensions and non-negative coordinates.`;
  }
  if (x + width > cardWidth || y + height > cardHeight) {
    return `Element ${index + 1} on the ${side} side must stay within the card bounds.`;
  }
  if (element.content !== undefined && element.content !== null && String(element.content).length > 500) {
    return `Element ${index + 1} on the ${side} side content must be 500 characters or fewer.`;
  }
  return null;
}

function validateIdCardTemplateDefinition(definition, { requirePublishable = false } = {}) {
  const name = String(definition.name || "").trim();
  if (name.length < 3 || name.length > 100) {
    return "Template name must be between 3 and 100 characters.";
  }
  if (!ID_CARD_SCOPES.includes(definition.scope)) {
    return `Invalid scope. Must be one of: ${ID_CARD_SCOPES.join(", ")}.`;
  }
  if (!ID_CARD_ORIENTATIONS.includes(definition.orientation)) {
    return "Invalid orientation. Must be landscape or portrait.";
  }
  const width = Number(definition.width);
  const height = Number(definition.height);
  if (!Number.isInteger(width) || width < 50 || width > 2000) {
    return "Template width must be an integer between 50 and 2000.";
  }
  if (!Number.isInteger(height) || height < 50 || height > 2000) {
    return "Template height must be an integer between 50 and 2000.";
  }
  if (definition.orientation === "landscape" && width <= height) {
    return "Landscape templates must be wider than they are tall.";
  }
  if (definition.orientation === "portrait" && height <= width) {
    return "Portrait templates must be taller than they are wide.";
  }
  const expiryMonths = Number(definition.expiryMonths);
  if (!Number.isInteger(expiryMonths) || expiryMonths < 0 || expiryMonths > 120) {
    return "Expiry months must be an integer between 0 and 120.";
  }
  if (!Array.isArray(definition.elements)) {
    return "Elements must be an array.";
  }
  if (requirePublishable && definition.elements.length === 0) {
    return "Add at least one element before publishing.";
  }
  const backElements = Array.isArray(definition.backElements) ? definition.backElements : [];
  if (definition.hasBackSide && backElements.length === 0) {
    return "Add at least one element to the back side or disable the back side.";
  }
  for (let i = 0; i < definition.elements.length; i += 1) {
    const error = validateIdCardElement(definition.elements[i], width, height, i, "front");
    if (error) return error;
  }
  for (let i = 0; i < backElements.length; i += 1) {
    const error = validateIdCardElement(backElements[i], width, height, i, "back");
    if (error) return error;
  }
  if (definition.scopeValue !== undefined && definition.scopeValue !== null &&
      String(definition.scopeValue).length > 100) {
    return "Scope value must be 100 characters or fewer.";
  }
  return null;
}

function buildIdCardTemplatePayload(body, existing = {}) {
  return {
    name: body.name !== undefined ? String(body.name).trim() : (existing.name || ""),
    scope: body.scope !== undefined ? body.scope : (existing.scope || "Global"),
    scopeValue: body.scopeValue !== undefined
      ? (body.scopeValue ? String(body.scopeValue).trim() : null)
      : (existing.scopeValue ?? null),
    schoolId: body.schoolId !== undefined ? (body.schoolId || null) : (existing.schoolId ?? null),
    classId: body.classId !== undefined ? (body.classId || null) : (existing.classId ?? null),
    orientation: body.orientation !== undefined ? body.orientation : (existing.orientation || "landscape"),
    width: body.width !== undefined ? Number(body.width) : (existing.width ?? 324),
    height: body.height !== undefined ? Number(body.height) : (existing.height ?? 204),
    elements: body.elements !== undefined ? body.elements : (existing.elements || []),
    backElements: body.backElements !== undefined ? body.backElements : (existing.backElements || []),
    hasBackSide: body.hasBackSide !== undefined ? Boolean(body.hasBackSide) : Boolean(existing.hasBackSide),
    cardStyle: body.cardStyle !== undefined ? body.cardStyle : (existing.cardStyle || {}),
    expiryMonths: body.expiryMonths !== undefined ? Number(body.expiryMonths) : (existing.expiryMonths ?? 12),
  };
}

async function insertIdCardTemplate(client, tenantId, definition, userId, { status = "Draft", version = 1 } = {}) {
  const result = await client.query(
    `INSERT INTO id_card_templates (
       tenant_id, name, scope, scope_value, school_id, class_id, status, version,
       elements, back_elements, width, height, orientation, has_back_side,
       card_style, expiry_months, created_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, $14, $15::jsonb, $16, $17)
     RETURNING *`,
    [
      tenantId,
      definition.name,
      definition.scope,
      definition.scopeValue,
      definition.schoolId,
      definition.classId,
      status,
      version,
      JSON.stringify(definition.elements || []),
      JSON.stringify(definition.backElements || []),
      definition.width,
      definition.height,
      definition.orientation,
      Boolean(definition.hasBackSide),
      JSON.stringify(definition.cardStyle || {}),
      definition.expiryMonths,
      userId || null,
    ]
  );
  return result.rows[0];
}

async function updateIdCardTemplateDraft(client, id, tenantId, definition) {
  const result = await client.query(
    `UPDATE id_card_templates
        SET name = $1, scope = $2, scope_value = $3, school_id = $4, class_id = $5,
            elements = $6::jsonb, back_elements = $7::jsonb, width = $8, height = $9,
            orientation = $10, has_back_side = $11, card_style = $12::jsonb,
            expiry_months = $13, updated_at = NOW()
      WHERE id = $14 AND tenant_id = $15 AND status = 'Draft'
      RETURNING *`,
    [
      definition.name,
      definition.scope,
      definition.scopeValue,
      definition.schoolId,
      definition.classId,
      JSON.stringify(definition.elements || []),
      JSON.stringify(definition.backElements || []),
      definition.width,
      definition.height,
      definition.orientation,
      Boolean(definition.hasBackSide),
      JSON.stringify(definition.cardStyle || {}),
      definition.expiryMonths,
      id,
      tenantId,
    ]
  );
  return result.rows[0] || null;
}

async function fetchTenantBranding(tenantId, client = pool) {
  const result = await client.query(
    `SELECT id, school_code, school_name, logo_url, primary_color, secondary_color,
            tagline, address, phone, email, created_at
       FROM tenants WHERE id = $1`,
    [tenantId]
  );
  const row = result.rows[0] || {};
  const shortName = row.school_code || "SCH";
  return {
    id: row.id,
    name: row.school_name || "School",
    shortName,
    address: row.address || "",
    board: row.tagline || "CBSE",
    logoUrl: row.logo_url || "",
    logoInitials: String(shortName).replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "SCH",
    theme: {
      primaryColor: row.primary_color || "#1e3a5f",
      secondaryColor: row.secondary_color || "#c8a951",
      accentColor: "#f8fafc",
      textColor: "#ffffff",
      theme: "corporate-edge",
    },
    established: row.created_at ? new Date(row.created_at).getFullYear() : new Date().getFullYear(),
    phone: row.phone || "",
    email: row.email || "",
  };
}

const ISSUED_CARD_SELECT = `
  SELECT ic.id, ic.tenant_id, ic.student_id, ic.template_id, ic.batch_id,
         ic.card_number, ic.issued_at, ic.expires_at, ic.status, ic.reprints,
         ic.last_activity_at, ic.created_at,
         s.student_id AS student_code, s.admission_number,
         s.first_name, s.last_name, s.avatar_url, s.roll_number,
         COALESCE(s.class_name, cm.name) AS class_name,
         COALESCE(s.section, sec.name) AS section_name,
         t.name AS template_name, t.version AS template_version,
         b.export_format
    FROM issued_cards ic
    JOIN students s ON s.id = ic.student_id AND s.tenant_id = ic.tenant_id
    JOIN id_card_templates t ON t.id = ic.template_id AND t.tenant_id = ic.tenant_id
    LEFT JOIN id_card_print_batches b ON b.id = ic.batch_id AND b.tenant_id = ic.tenant_id
    LEFT JOIN class_masters cm ON cm.id = s.class_id AND cm.tenant_id = s.tenant_id
    LEFT JOIN sections sec ON sec.id = s.section_id AND sec.tenant_id = s.tenant_id
`;

function mapIssuedCardRow(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    studentCode: row.student_code || undefined,
    studentName: `${row.first_name || ""} ${row.last_name || ""}`.trim() || "Student",
    studentClass: `${row.class_name || "Class"} - ${row.section_name || "A"}`,
    className: row.class_name || "Class",
    sectionName: row.section_name || "A",
    schoolId: row.tenant_id,
    templateId: row.template_id,
    templateName: row.template_name || undefined,
    templateVersion: row.template_version !== null && row.template_version !== undefined
      ? Number(row.template_version)
      : undefined,
    batchId: row.batch_id || undefined,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    status: row.status,
    cardNumber: row.card_number,
    reprints: Number(row.reprints) || 0,
    lastActivityAt: row.last_activity_at,
    photo: row.avatar_url || undefined,
    rollNumber: row.roll_number || undefined,
    admissionNumber: row.admission_number || undefined,
    exportFormat: row.export_format || undefined,
  };
}

function mapIdCardBatchRow(row) {
  return {
    id: row.id,
    templateId: row.template_id,
    templateName: row.template_name || undefined,
    templateVersion: Number(row.template_version) || 1,
    printedBy: row.printed_by_name || "Admin User",
    printedAt: row.printed_at,
    studentCount: Number(row.student_count) || 0,
    status: row.status,
    schoolId: row.school_id || undefined,
    classId: row.section_id || undefined,
    exportFormat: row.export_format || undefined,
    notes: row.notes || undefined,
  };
}

async function expireStaleIdCards(tenantId) {
  try {
    await pool.query(
      `WITH expired AS (
         UPDATE issued_cards
            SET status = 'Expired', last_activity_at = NOW()
          WHERE tenant_id = $1 AND status = 'Active'
            AND expires_at IS NOT NULL AND expires_at < NOW()
          RETURNING id
       )
       INSERT INTO issued_card_events (tenant_id, card_id, event_type, from_status, to_status, reason)
       SELECT $1, id, 'StatusChanged', 'Active', 'Expired', 'Automatically expired'
         FROM expired`,
      [tenantId]
    );
  } catch (error) {
    console.error("Unable to expire ID cards:", error.message);
  }
}

async function nextIdCardNumber(client, schoolCode) {
  const sequence = await client.query("SELECT nextval('id_card_number_seq') AS value");
  const prefix = String(schoolCode || "SCH").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase() || "SCH";
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(sequence.rows[0].value).padStart(6, "0")}`;
}

router.get("/id-card-branding", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    await ensureIdCardTables();
    const branding = await fetchTenantBranding(req.tenantId);
    res.json({ success: true, data: branding, school: branding });
  } catch (error) {
    next(error);
  }
});

// ── Bulk upload ─────────────────────────────────────────────────────────────
router.get("/id-cards/bulk-upload/template", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    await ensureIdCardBulkTables();
    const standard = normalizeStandard(req.query.standard);
    if (!standard) {
      return res.status(400).json({ success: false, message: "A valid class (I to XII) is required." });
    }
    const section = req.query.section ? String(req.query.section).trim().toUpperCase().slice(0, 20) : null;
    const branding = await fetchTenantBranding(req.tenantId);
    const buffer = await buildTemplateWorkbook({
      schoolName: branding.name,
      schoolCode: branding.shortName,
      standard: standard.roman,
      section,
    });
    const filename = `ID_Card_Students_Class_${standard.roman}${section ? `_${section}` : ""}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

router.get("/id-cards/bulk-upload/sample", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    await ensureIdCardBulkTables();
    const standard = normalizeStandard(req.query.standard || "V");
    if (!standard) {
      return res.status(400).json({ success: false, message: "A valid class (I to XII) is required." });
    }
    const section = req.query.section ? String(req.query.section).trim().toUpperCase().slice(0, 20) : null;
    const branding = await fetchTenantBranding(req.tenantId);
    const buffer = await buildSampleWorkbook({
      schoolName: branding.name,
      schoolCode: branding.shortName,
      standard: standard.roman,
      section,
    });
    const filename = `ID_Card_Students_Sample_Class_${standard.roman}${section ? `_${section}` : ""}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

router.post("/id-cards/bulk-upload/validate", requireRole("super_admin", "school_admin", "admin"), uploadSingleXlsx, async (req, res, next) => {
  try {
    await ensureIdCardBulkTables();
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ success: false, message: "Choose an .xlsx file to validate." });
    }
    const standard = normalizeStandard(req.body?.standard);
    if (!standard) {
      return res.status(400).json({ success: false, message: "A valid class (I to XII) is required." });
    }
    const section = req.body?.section ? String(req.body.section).trim().toUpperCase().slice(0, 20) : null;

    const validation = await parseAndValidateWorkbook(req.file.buffer, {
      tenantId: req.tenantId,
      standard: standard.roman,
      section,
      query: pool.query.bind(pool),
    });

    const payload = {
      summary: validation.summary,
      students: validation.students,
      errors: validation.errors,
      duplicates: validation.duplicates,
      warnings: validation.warnings,
      standard: standard.roman,
      section,
    };

    if (validation.fileError) {
      return res.status(400).json({
        success: false,
        message: validation.fileError,
        missingHeaders: validation.missingHeaders || [],
        details: payload,
        ...payload,
      });
    }
    if (!validation.ok) {
      const summary = validation.summary;
      return res.status(422).json({
        success: false,
        message: `Validation failed. ${summary.errorCount} issue(s) found in ${summary.invalidRows} row(s). Nothing was imported.`,
        details: payload,
        ...payload,
      });
    }

    return res.json({
      success: true,
      message: `${validation.summary.validRows} student(s) validated successfully. No duplicates found.`,
      details: payload,
      ...payload,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/id-cards/bulk-upload/history", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    await ensureIdCardBulkTables();
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const result = await pool.query(
      `SELECT b.*, t.name AS template_name
         FROM id_card_import_batches b
         LEFT JOIN id_card_templates t ON t.id = b.template_id AND t.tenant_id = b.tenant_id
        WHERE b.tenant_id = $1
        ORDER BY b.created_at DESC
        LIMIT $2`,
      [req.tenantId, limit]
    );
    res.json({ success: true, count: result.rowCount, data: result.rows, imports: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/id-cards/bulk-upload/error-report", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    const { summary, errors, duplicates, warnings, standard } = req.body || {};
    if (!Array.isArray(errors) && !Array.isArray(duplicates)) {
      return res.status(400).json({ success: false, message: "Validation results are required." });
    }
    const buffer = await buildErrorReportWorkbook({
      summary: summary || {},
      errors: Array.isArray(errors) ? errors.slice(0, 2000) : [],
      duplicates: Array.isArray(duplicates) ? duplicates.slice(0, 1000) : [],
      warnings: Array.isArray(warnings) ? warnings.slice(0, 1000) : [],
      standard: standard ? String(standard).slice(0, 20) : null,
    });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="ID_Card_Upload_Errors_${Date.now()}.xlsx"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

router.post("/id-cards/bulk-upload/import", requireRole("super_admin", "school_admin", "admin"), uploadSingleXlsx, async (req, res, next) => {
  if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
    return res.status(400).json({ success: false, message: "Choose an .xlsx file to import." });
  }
  const standard = normalizeStandard(req.body?.standard);
  if (!standard) {
    return res.status(400).json({ success: false, message: "A valid class (I to XII) is required." });
  }
  const sectionFilter = req.body?.section ? String(req.body.section).trim().toUpperCase().slice(0, 20) : null;
  const templateId = String(req.body?.templateId || "");
  if (!isUuid(templateId)) {
    return res.status(400).json({ success: false, message: "A valid templateId is required." });
  }
  const exportFormat = req.body?.exportFormat ? String(req.body.exportFormat) : "PDF";
  if (!ID_CARD_FORMATS.includes(exportFormat)) {
    return res.status(400).json({ success: false, message: "Invalid exportFormat." });
  }
  const notes = req.body?.notes ? String(req.body.notes).slice(0, 500) : null;

  const client = await pool.connect();
  try {
    await ensureIdCardBulkTables();

    // Re-validate server-side. The browser is never trusted.
    const validation = await parseAndValidateWorkbook(req.file.buffer, {
      tenantId: req.tenantId,
      standard: standard.roman,
      section: sectionFilter,
      query: client.query.bind(client),
    });
    const payload = {
      summary: validation.summary,
      students: validation.students,
      errors: validation.errors,
      duplicates: validation.duplicates,
      warnings: validation.warnings,
      standard: standard.roman,
      section: sectionFilter,
    };
    if (validation.fileError) {
      return res.status(400).json({
        success: false,
        message: validation.fileError,
        missingHeaders: validation.missingHeaders || [],
        details: payload,
        ...payload,
      });
    }
    if (!validation.ok) {
      return res.status(422).json({
        success: false,
        message: `Validation failed. ${validation.summary.errorCount} issue(s) found. Nothing was imported.`,
        details: payload,
        ...payload,
      });
    }

    const templateRes = await client.query(
      `SELECT * FROM id_card_templates WHERE id = $1 AND tenant_id = $2`,
      [templateId, req.tenantId]
    );
    if (templateRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Template not found." });
    }
    const template = mapIdCardTemplateRow(templateRes.rows[0]);
    if (template.status !== "Published") {
      return res.status(409).json({ success: false, message: "Only published templates can be used to generate cards." });
    }

    const branding = await fetchTenantBranding(req.tenantId, client);
    const warnings = [...(validation.warnings || [])];

    await client.query("BEGIN");
    // Serialize concurrent imports for this tenant.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [String(req.tenantId)]);

    const sectionCache = new Map();
    const insertedStudents = [];
    for (const row of validation.students) {
      const standardInfo = normalizeStandard(row.standard) || standard;
      const sectionName = row.section || sectionFilter || "A";
      const cacheKey = `${standardInfo.roman}|${sectionName}`;
      let classInfo = sectionCache.get(cacheKey);
      if (!classInfo) {
        classInfo = await ensureClassAndSection(client, req.tenantId, standardInfo, sectionName);
        sectionCache.set(cacheKey, classInfo);
      }
      const student = await insertImportedStudent(client, {
        tenantId: req.tenantId,
        row,
        classInfo,
        schoolCode: branding.shortName,
      });
      insertedStudents.push({ row, student, standard: standardInfo.roman });
    }

    const studentIds = insertedStudents.map((entry) => entry.student.id);
    const batch = await issueCardsForImportedStudents(client, {
      tenantId: req.tenantId,
      template,
      studentIds,
      exportFormat,
      notes,
      user: req.user,
      branding,
    });

    const importBatchRes = await client.query(
      `INSERT INTO id_card_import_batches (
         tenant_id, template_id, print_batch_id, standard, section, file_name,
         row_count, student_count, card_count, status, warnings, student_ids,
         uploaded_by, uploaded_by_name
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Imported', $10::jsonb, $11::uuid[], $12, $13)
       RETURNING *`,
      [
        req.tenantId,
        template.id,
        batch.id,
        standard.roman,
        sectionFilter,
        req.file.originalname || null,
        validation.summary.totalRows,
        studentIds.length,
        studentIds.length,
        JSON.stringify(warnings),
        studentIds,
        req.user?.id || null,
        req.user?.email || req.user?.role || "Admin User",
      ]
    );

    await client.query("COMMIT");

    // Photos are best-effort and happen after the transaction so a slow CDN
    // never holds a database lock.
    for (const entry of insertedStudents) {
      if (!entry.row.photoUrl) continue;
      const avatarUrl = await savePhotoFromUrl(req.tenantId, entry.student.id, entry.row.photoUrl);
      if (avatarUrl) {
        await pool.query(
          `UPDATE students SET avatar_url = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
          [avatarUrl, entry.student.id, req.tenantId]
        );
        entry.student.avatar_url = avatarUrl;
      } else {
        warnings.push({
          message: `Row ${entry.row.row}: the Photo URL could not be copied. The card will use an initials avatar until a photo is uploaded.`,
          rows: [entry.row.row],
        });
      }
    }

    const issuedRes = await pool.query(
      `${ISSUED_CARD_SELECT} WHERE ic.tenant_id = $1 AND ic.batch_id = $2 ORDER BY ic.issued_at DESC`,
      [req.tenantId, batch.id]
    );
    const cards = issuedRes.rows.map(mapIssuedCardRow);
    const students = insertedStudents.map((entry) =>
      mapImportedStudentRow(entry.student, { standard: entry.standard })
    );

    await logAudit(req, {
      action: "BULK_IMPORT",
      entityType: "IdCardImportBatch",
      entityId: importBatchRes.rows[0].id,
      details: {
        template_id: template.id,
        template_version: template.version,
        standard: standard.roman,
        section: sectionFilter,
        students: students.length,
        cards: cards.length,
        export_format: exportFormat,
      },
    });

    return res.status(201).json({
      success: true,
      message: `${cards.length} student(s) imported and ${cards.length} ID card(s) issued.`,
      importBatch: importBatchRes.rows[0],
      batch: mapIdCardBatchRow(batch),
      students,
      cards,
      warnings,
      count: cards.length,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A duplicate value was found while saving. Nothing was imported. Re-validate the file and try again.",
      });
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post("/id-card-templates/starter", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const client = await pool.connect();
  try {
    await ensureIdCardBulkTables();
    const existing = await client.query(
      `SELECT * FROM id_card_templates
        WHERE tenant_id = $1 AND status = 'Published'
        ORDER BY updated_at DESC
        LIMIT 1`,
      [req.tenantId]
    );
    if (existing.rows.length > 0) {
      const template = mapIdCardTemplateRow(existing.rows[0]);
      return res.json({
        success: true,
        message: "A published template already exists.",
        data: template,
        template,
        created: false,
      });
    }

    const branding = await fetchTenantBranding(req.tenantId, client);
    const definition = {
      name: "Student ID Card (Starter)",
      scope: "Global",
      scopeValue: null,
      schoolId: branding.shortName,
      classId: null,
      orientation: "landscape",
      width: 324,
      height: 204,
      elements: starterTemplateElements(branding),
      backElements: [],
      hasBackSide: false,
      cardStyle: {
        backgroundColor: "#ffffff",
        theme: "corporate-edge",
        primaryColor: branding.theme.primaryColor,
        secondaryColor: branding.theme.secondaryColor,
        borderRadius: 8,
        borderWidth: 0,
        securityPattern: "none",
      },
      expiryMonths: 12,
    };
    const validationError = validateIdCardTemplateDefinition(definition, { requirePublishable: true });
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    await client.query("BEGIN");
    const created = await insertIdCardTemplate(client, req.tenantId, definition, req.user?.id, {
      status: "Published",
      version: 1,
    });
    await client.query("COMMIT");

    await logAudit(req, {
      action: "CREATE",
      entityType: "IdCardTemplate",
      entityId: created.id,
      details: { name: created.name, starter: true, status: "Published" },
    });
    const template = mapIdCardTemplateRow(created);
    return res.status(201).json({
      success: true,
      message: "Starter template created and published.",
      data: template,
      template,
      created: true,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

// ── Templates ───────────────────────────────────────────────────────────────
router.get("/id-card-templates", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    await ensureIdCardTables();
    const { scope, status } = req.query;
    const conditions = ["tenant_id = $1"];
    const params = [req.tenantId];
    if (scope) {
      if (!ID_CARD_SCOPES.includes(scope)) {
        return res.status(400).json({ success: false, message: "Invalid template scope." });
      }
      params.push(scope);
      conditions.push(`scope = $${params.length}`);
    }
    if (status) {
      if (!["Draft", "Published", "Archived"].includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid template status." });
      }
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    const result = await pool.query(
      `SELECT * FROM id_card_templates
        WHERE ${conditions.join(" AND ")}
        ORDER BY updated_at DESC, created_at DESC`,
      params
    );
    const templates = result.rows.map(mapIdCardTemplateRow);
    res.json({ success: true, count: templates.length, data: templates, templates });
  } catch (error) {
    next(error);
  }
});

router.post("/id-card-templates", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    const definition = buildIdCardTemplatePayload(req.body || {});
    if (definition.classId && !isUuid(String(definition.classId))) {
      return res.status(400).json({ success: false, message: "Invalid classId." });
    }
    const validationError = validateIdCardTemplateDefinition(definition);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    await client.query("BEGIN");
    const created = await insertIdCardTemplate(client, req.tenantId, definition, req.user?.id);
    await client.query("COMMIT");

    await logAudit(req, {
      action: "CREATE",
      entityType: "IdCardTemplate",
      entityId: created.id,
      details: { name: created.name, scope: created.scope, status: created.status, version: created.version },
    });
    const template = mapIdCardTemplateRow(created);
    res.status(201).json({ success: true, message: "Template created.", data: template, template });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.put("/id-card-templates/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid template ID." });
  }
  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    const existingRes = await client.query(
      `SELECT * FROM id_card_templates WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Template not found." });
    }
    const existing = mapIdCardTemplateRow(existingRes.rows[0]);
    if (existing.status === "Archived") {
      return res.status(409).json({ success: false, message: "Archived templates cannot be edited." });
    }

    const definition = buildIdCardTemplatePayload(req.body || {}, existing);
    if (definition.classId && !isUuid(String(definition.classId))) {
      return res.status(400).json({ success: false, message: "Invalid classId." });
    }
    const validationError = validateIdCardTemplateDefinition(definition);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    await client.query("BEGIN");
    let saved;
    let forked = false;
    if (existing.status === "Published") {
      // Published templates are immutable: fork the edit into a new draft version.
      saved = await insertIdCardTemplate(client, req.tenantId, definition, req.user?.id, {
        status: "Draft",
        version: existing.version + 1,
      });
      forked = true;
    } else {
      saved = await updateIdCardTemplateDraft(client, id, req.tenantId, definition);
    }
    await client.query("COMMIT");

    if (!saved) {
      return res.status(409).json({ success: false, message: "Only draft templates can be updated in place." });
    }

    await logAudit(req, {
      action: forked ? "VERSION_CREATE" : "UPDATE",
      entityType: "IdCardTemplate",
      entityId: saved.id,
      details: {
        name: saved.name,
        scope: saved.scope,
        status: saved.status,
        version: saved.version,
        forked_from: forked ? id : undefined,
      },
    });
    const template = mapIdCardTemplateRow(saved);
    res.status(forked ? 201 : 200).json({
      success: true,
      message: forked ? "A new draft version was created." : "Template updated.",
      data: template,
      template,
      forkedFrom: forked ? id : undefined,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.post("/id-card-templates/:id/publish", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid template ID." });
  }
  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    await client.query("BEGIN");
    const existingRes = await client.query(
      `SELECT * FROM id_card_templates WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Template not found." });
    }
    const existing = mapIdCardTemplateRow(existingRes.rows[0]);
    if (existing.status === "Archived") {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Archived templates cannot be published." });
    }
    if (existing.status === "Published") {
      await client.query("COMMIT");
      return res.json({ success: true, message: "Template is already published.", data: existing, template: existing });
    }

    const validationError = validateIdCardTemplateDefinition(existing, { requirePublishable: true });
    if (validationError) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: validationError });
    }

    // Retire the previous published version of the same name/scope.
    await client.query(
      `UPDATE id_card_templates
          SET status = 'Archived', updated_at = NOW()
        WHERE tenant_id = $1 AND id <> $2 AND status = 'Published'
          AND LOWER(name) = LOWER($3) AND scope = $4
          AND COALESCE(scope_value, '') = COALESCE($5, '')`,
      [req.tenantId, id, existing.name, existing.scope, existing.scopeValue || ""]
    );

    const published = await client.query(
      `UPDATE id_card_templates
          SET status = 'Published', updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2
        RETURNING *`,
      [id, req.tenantId]
    );
    await client.query("COMMIT");

    await logAudit(req, {
      action: "PUBLISH",
      entityType: "IdCardTemplate",
      entityId: id,
      details: { name: existing.name, scope: existing.scope, version: existing.version },
    });
    const template = mapIdCardTemplateRow(published.rows[0]);
    res.json({ success: true, message: "Template published.", data: template, template });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.post("/id-card-templates/:id/archive", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid template ID." });
  }
  try {
    await ensureIdCardTables();
    const result = await pool.query(
      `UPDATE id_card_templates
          SET status = 'Archived', updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2 AND status <> 'Archived'
        RETURNING *`,
      [id, req.tenantId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Template not found or already archived." });
    }
    await logAudit(req, {
      action: "ARCHIVE",
      entityType: "IdCardTemplate",
      entityId: id,
      details: { name: result.rows[0].name },
    });
    const template = mapIdCardTemplateRow(result.rows[0]);
    res.json({ success: true, message: "Template archived.", data: template, template });
  } catch (error) {
    next(error);
  }
});

router.post("/id-card-templates/:id/duplicate", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid template ID." });
  }
  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    const existingRes = await client.query(
      `SELECT * FROM id_card_templates WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Template not found." });
    }
    const existing = mapIdCardTemplateRow(existingRes.rows[0]);
    const definition = {
      ...existing,
      name: `${existing.name} (Copy)`.slice(0, 100),
    };
    await client.query("BEGIN");
    const created = await insertIdCardTemplate(client, req.tenantId, definition, req.user?.id, {
      status: "Draft",
      version: 1,
    });
    await client.query("COMMIT");
    await logAudit(req, {
      action: "CREATE",
      entityType: "IdCardTemplate",
      entityId: created.id,
      details: { name: created.name, duplicated_from: id },
    });
    const template = mapIdCardTemplateRow(created);
    res.status(201).json({ success: true, message: "Template duplicated.", data: template, template });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.delete("/id-card-templates/:id", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid template ID." });
  }
  try {
    await ensureIdCardTables();
    const refs = await pool.query(
      `SELECT
         (SELECT COUNT(*)::INT FROM issued_cards WHERE template_id = $1 AND tenant_id = $2) AS cards,
         (SELECT COUNT(*)::INT FROM id_card_print_batches WHERE template_id = $1 AND tenant_id = $2) AS batches`,
      [id, req.tenantId]
    );
    const { cards, batches } = refs.rows[0];
    if (Number(cards) > 0 || Number(batches) > 0) {
      return res.status(409).json({
        success: false,
        message: `Template is used by ${cards} issued card(s) and ${batches} print batch(es) and cannot be deleted. Archive it instead.`,
      });
    }
    const result = await pool.query(
      `DELETE FROM id_card_templates WHERE id = $1 AND tenant_id = $2 RETURNING id, name`,
      [id, req.tenantId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Template not found." });
    }
    await logAudit(req, {
      action: "DELETE",
      entityType: "IdCardTemplate",
      entityId: id,
      details: { name: result.rows[0].name },
    });
    res.json({ success: true, message: "Template deleted." });
  } catch (error) {
    next(error);
  }
});

// ── Eligible students (roster for generation) ───────────────────────────────
router.get("/id-cards", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    const { class_id } = req.query;
    if (class_id && !isUuid(String(class_id))) {
      return res.status(400).json({ success: false, message: "Invalid class ID." });
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 200));
    const offset = (page - 1) * limit;

    const conditions = ["s.tenant_id = $1", "s.status = 'active'"];
    const params = [req.tenantId];
    if (class_id) {
      params.push(class_id);
      conditions.push(`(s.class_id = $${params.length} OR s.section_id = $${params.length} OR cm.id = $${params.length} OR sec.id = $${params.length})`);
    }
    const where = `WHERE ${conditions.join(" AND ")}`;
    const baseFrom = `
      FROM students s
      LEFT JOIN users u ON u.id = s.user_id
      LEFT JOIN class_masters cm ON cm.id = s.class_id AND cm.tenant_id = s.tenant_id
      LEFT JOIN sections sec ON sec.id = s.section_id AND sec.tenant_id = s.tenant_id
    `;

    const countResult = await pool.query(`SELECT COUNT(*)::INT AS total ${baseFrom} ${where}`, params);
    const total = Number(countResult.rows[0]?.total) || 0;

    const dataParams = [...params, limit, offset];
    const result = await pool.query(
      `SELECT s.id, s.student_id, s.admission_number, s.first_name, s.last_name,
              s.date_of_birth, s.blood_group, s.avatar_url,
              COALESCE(s.emergency_contact_phone, s.phone, u.phone) AS emergency_contact_phone,
              COALESCE(s.class_name, cm.name) AS class_name,
              COALESCE(s.section, sec.name) AS section_name,
              COALESCE(s.class_id, cm.id) AS class_id,
              COALESCE(s.section_id, sec.id) AS section_id,
              s.roll_number
         ${baseFrom} ${where}
        ORDER BY COALESCE(s.class_name, cm.name) NULLS LAST,
                 COALESCE(s.section, sec.name) NULLS LAST,
                 s.roll_number NULLS LAST,
                 s.first_name
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams
    );

    res.json({
      success: true,
      count: result.rowCount,
      data: result.rows,
      students: result.rows,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    next(error);
  }
});

// ── Issued cards ────────────────────────────────────────────────────────────
router.get("/id-cards/issued", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    await ensureIdCardTables();
    await expireStaleIdCards(req.tenantId);

    const { status, q } = req.query;
    if (status && !ID_CARD_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid card status." });
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(1000, Math.max(1, Number.parseInt(req.query.limit, 10) || 500));
    const offset = (page - 1) * limit;

    const conditions = ["ic.tenant_id = $1"];
    const params = [req.tenantId];
    if (status) {
      params.push(status);
      conditions.push(`ic.status = $${params.length}`);
    }
    if (q && String(q).trim()) {
      params.push(`%${String(q).trim().toLowerCase()}%`);
      conditions.push(`(LOWER(ic.card_number) LIKE $${params.length}
        OR LOWER(s.first_name) LIKE $${params.length}
        OR LOWER(s.last_name) LIKE $${params.length}
        OR LOWER(COALESCE(s.class_name, cm.name)) LIKE $${params.length})`);
    }
    const where = `WHERE ${conditions.join(" AND ")}`;
    const countResult = await pool.query(
      `SELECT COUNT(*)::INT AS total
         FROM issued_cards ic
         JOIN students s ON s.id = ic.student_id AND s.tenant_id = ic.tenant_id
         LEFT JOIN class_masters cm ON cm.id = s.class_id AND cm.tenant_id = s.tenant_id
         ${where}`,
      params
    );
    const total = Number(countResult.rows[0]?.total) || 0;
    const dataParams = [...params, limit, offset];
    const result = await pool.query(
      `${ISSUED_CARD_SELECT} ${where}
       ORDER BY ic.issued_at DESC
       LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams
    );
    const cards = result.rows.map(mapIssuedCardRow);
    res.json({
      success: true,
      count: cards.length,
      data: cards,
      cards,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    next(error);
  }
});

router.get("/id-cards/batches", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  try {
    await ensureIdCardTables();
    const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 200));
    const result = await pool.query(
      `SELECT b.*, t.name AS template_name
         FROM id_card_print_batches b
         JOIN id_card_templates t ON t.id = b.template_id AND t.tenant_id = b.tenant_id
        WHERE b.tenant_id = $1
        ORDER BY b.printed_at DESC
        LIMIT $2`,
      [req.tenantId, limit]
    );
    const batches = result.rows.map(mapIdCardBatchRow);
    res.json({ success: true, count: batches.length, data: batches, batches });
  } catch (error) {
    next(error);
  }
});

router.post("/id-cards/bulk-issue", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { templateId, studentIds, exportFormat, sectionId, notes } = req.body || {};
  if (!isUuid(String(templateId || ""))) {
    return res.status(400).json({ success: false, message: "A valid templateId is required." });
  }
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    return res.status(400).json({ success: false, message: "studentIds array is required." });
  }
  const uniqueStudentIds = [...new Set(studentIds.map((value) => String(value)))];
  if (uniqueStudentIds.length > ID_CARD_MAX_BATCH) {
    return res.status(400).json({
      success: false,
      message: `A maximum of ${ID_CARD_MAX_BATCH} students can be issued per batch.`,
    });
  }
  if (!uniqueStudentIds.every((value) => isUuid(value))) {
    return res.status(400).json({ success: false, message: "Every studentId must be a valid UUID." });
  }
  if (exportFormat && !ID_CARD_FORMATS.includes(exportFormat)) {
    return res.status(400).json({ success: false, message: "Invalid exportFormat." });
  }
  if (sectionId && !isUuid(String(sectionId))) {
    return res.status(400).json({ success: false, message: "Invalid sectionId." });
  }

  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    await client.query("BEGIN");

    const templateRes = await client.query(
      `SELECT * FROM id_card_templates WHERE id = $1 AND tenant_id = $2`,
      [templateId, req.tenantId]
    );
    if (templateRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Template not found." });
    }
    const template = mapIdCardTemplateRow(templateRes.rows[0]);
    if (template.status !== "Published") {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Only published templates can be used to issue cards." });
    }

    const studentRes = await client.query(
      `SELECT id, student_id, first_name, last_name
         FROM students
        WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND status = 'active'`,
      [req.tenantId, uniqueStudentIds]
    );
    if (studentRes.rowCount !== uniqueStudentIds.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "One or more students are missing, inactive, or belong to another tenant.",
      });
    }

    const branding = await fetchTenantBranding(req.tenantId, client);
    const batchRes = await client.query(
      `INSERT INTO id_card_print_batches (
         tenant_id, template_id, template_version, printed_by, printed_by_name,
         student_count, status, school_id, section_id, export_format, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, 'Completed', $7, $8, $9, $10)
       RETURNING *`,
      [
        req.tenantId,
        template.id,
        template.version,
        req.user?.id || null,
        req.user?.email || req.user?.role || "Admin User",
        uniqueStudentIds.length,
        branding.shortName || null,
        sectionId || null,
        exportFormat || "PDF",
        notes || null,
      ]
    );
    const batch = batchRes.rows[0];

    const expiresAt = template.expiryMonths > 0
      ? new Date(Date.now() + template.expiryMonths * 30 * 24 * 60 * 60 * 1000)
      : null;

    for (const student of studentRes.rows) {
      const prior = await client.query(
        `UPDATE issued_cards
            SET status = 'Reissued', last_activity_at = NOW()
          WHERE tenant_id = $1 AND student_id = $2 AND status = 'Active'
          RETURNING id`,
        [req.tenantId, student.id]
      );
      for (const priorCard of prior.rows) {
        await client.query(
          `INSERT INTO issued_card_events (tenant_id, card_id, event_type, from_status, to_status, reason, actor_id)
           VALUES ($1, $2, 'Reissued', 'Active', 'Reissued', 'Superseded by a new issuance', $3)`,
          [req.tenantId, priorCard.id, req.user?.id || null]
        );
      }

      const cardNumber = await nextIdCardNumber(client, branding.shortName);
      const cardRes = await client.query(
        `INSERT INTO issued_cards (
           tenant_id, student_id, template_id, batch_id, card_number, issued_at,
           expires_at, status, reprints, created_by
         ) VALUES ($1, $2, $3, $4, $5, NOW(), $6, 'Active', 0, $7)
         RETURNING id`,
        [
          req.tenantId,
          student.id,
          template.id,
          batch.id,
          cardNumber,
          expiresAt,
          req.user?.id || null,
        ]
      );
      await client.query(
        `INSERT INTO issued_card_events (tenant_id, card_id, event_type, to_status, actor_id)
         VALUES ($1, $2, 'Issued', 'Active', $3)`,
        [req.tenantId, cardRes.rows[0].id, req.user?.id || null]
      );
    }

    await client.query("COMMIT");

    const issuedRes = await pool.query(
      `${ISSUED_CARD_SELECT} WHERE ic.tenant_id = $1 AND ic.batch_id = $2 ORDER BY ic.issued_at DESC`,
      [req.tenantId, batch.id]
    );
    const cards = issuedRes.rows.map(mapIssuedCardRow);

    await logAudit(req, {
      action: "ISSUE",
      entityType: "IssuedCardBatch",
      entityId: batch.id,
      details: {
        template_id: template.id,
        template_version: template.version,
        student_count: uniqueStudentIds.length,
        export_format: exportFormat || "PDF",
      },
    });

    res.status(201).json({
      success: true,
      message: `${cards.length} card(s) issued.`,
      data: { batch: mapIdCardBatchRow(batch), cards },
      batch: mapIdCardBatchRow(batch),
      cards,
      count: cards.length,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.post("/id-cards/:id/status", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  const { status, reason } = req.body || {};
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid card ID." });
  }
  if (!ID_CARD_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid card status." });
  }
  if (reason !== undefined && String(reason).length > 500) {
    return res.status(400).json({ success: false, message: "Reason must be 500 characters or fewer." });
  }
  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    await client.query("BEGIN");
    const cardRes = await client.query(
      `SELECT * FROM issued_cards WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, req.tenantId]
    );
    if (cardRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Card not found." });
    }
    const card = cardRes.rows[0];
    if (card.status === status) {
      await client.query("COMMIT");
      const mappedRes = await pool.query(`${ISSUED_CARD_SELECT} WHERE ic.id = $1 AND ic.tenant_id = $2`, [id, req.tenantId]);
      return res.json({ success: true, message: "Card status is unchanged.", data: mapIssuedCardRow(mappedRes.rows[0]), card: mapIssuedCardRow(mappedRes.rows[0]) });
    }
    const allowed = ID_CARD_STATUS_TRANSITIONS[card.status] || [];
    if (!allowed.includes(status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: `Cannot change card status from ${card.status} to ${status}.`,
      });
    }
    await client.query(
      `UPDATE issued_cards SET status = $1, last_activity_at = NOW() WHERE id = $2 AND tenant_id = $3`,
      [status, id, req.tenantId]
    );
    await client.query(
      `INSERT INTO issued_card_events (tenant_id, card_id, event_type, from_status, to_status, reason, actor_id)
       VALUES ($1, $2, 'StatusChanged', $3, $4, $5, $6)`,
      [req.tenantId, id, card.status, status, reason ? String(reason) : null, req.user?.id || null]
    );
    await client.query("COMMIT");

    await logAudit(req, {
      action: "STATE_CHANGE",
      entityType: "IssuedCard",
      entityId: id,
      details: { from_status: card.status, to_status: status, reason: reason || null },
    });
    const mappedRes = await pool.query(`${ISSUED_CARD_SELECT} WHERE ic.id = $1 AND ic.tenant_id = $2`, [id, req.tenantId]);
    const mapped = mapIssuedCardRow(mappedRes.rows[0]);
    res.json({ success: true, message: `Card marked ${status}.`, data: mapped, card: mapped });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

router.post("/id-cards/:id/reprint", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return res.status(400).json({ success: false, message: "Invalid card ID." });
  }
  const client = await pool.connect();
  try {
    await ensureIdCardTables();
    await client.query("BEGIN");
    const cardRes = await client.query(
      `SELECT * FROM issued_cards WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, req.tenantId]
    );
    if (cardRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Card not found." });
    }
    const card = cardRes.rows[0];
    if (card.status === "Revoked") {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "A revoked card cannot be reprinted. Reissue it instead." });
    }
    if (Number(card.reprints) >= ID_CARD_MAX_REPRINTS) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: `This card has reached the maximum of ${ID_CARD_MAX_REPRINTS} reprints.`,
      });
    }
    await client.query(
      `UPDATE issued_cards SET reprints = reprints + 1, last_activity_at = NOW()
        WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    await client.query(
      `INSERT INTO issued_card_events (tenant_id, card_id, event_type, from_status, to_status, reason, actor_id)
       VALUES ($1, $2, 'Reprinted', $3, $3, $4, $5)`,
      [req.tenantId, id, card.status, "Reprint requested", req.user?.id || null]
    );
    await client.query("COMMIT");

    await logAudit(req, {
      action: "REPRINT",
      entityType: "IssuedCard",
      entityId: id,
      details: { status: card.status, reprints: Number(card.reprints) + 1 },
    });
    const mappedRes = await pool.query(`${ISSUED_CARD_SELECT} WHERE ic.id = $1 AND ic.tenant_id = $2`, [id, req.tenantId]);
    const mapped = mapIssuedCardRow(mappedRes.rows[0]);
    res.json({ success: true, message: "Reprint recorded.", data: mapped, card: mapped });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally {
    client.release();
  }
});

// ── Student photo ───────────────────────────────────────────────────────────
router.get("/id-cards/students/:studentId/photo", requireRole("super_admin", "school_admin", "admin", "teacher"), async (req, res, next) => {
  try {
    const { studentId } = req.params;
    if (!isUuid(studentId)) {
      return res.status(400).json({ success: false, message: "Invalid student ID." });
    }
    const owns = await pool.query(
      `SELECT 1 FROM students WHERE id = $1 AND tenant_id = $2`,
      [studentId, req.tenantId]
    );
    if (owns.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Student not found." });
    }
    for (const extension of ["jpg", "png", "webp"]) {
      const filePath = path.join(ID_CARD_UPLOAD_DIR, String(req.tenantId), `${studentId}.${extension}`);
      if (fs.existsSync(filePath)) {
        return res.sendFile(filePath);
      }
    }
    return res.status(404).json({ success: false, message: "Photo not found." });
  } catch (error) {
    next(error);
  }
});

router.post("/id-cards/students/:studentId/photo", requireRole("super_admin", "school_admin", "admin"), async (req, res, next) => {
  const { studentId } = req.params;
  const { dataUrl } = req.body || {};
  if (!isUuid(studentId)) {
    return res.status(400).json({ success: false, message: "Invalid student ID." });
  }
  if (typeof dataUrl !== "string" || !dataUrl.trim()) {
    return res.status(400).json({ success: false, message: "dataUrl is required." });
  }
  const match = /^data:(image\/(jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) {
    return res.status(400).json({ success: false, message: "Photo must be a JPEG, PNG, or WebP data URL." });
  }
  const mime = match[1].toLowerCase();
  const extension = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  const buffer = Buffer.from(match[3].replace(/\s/g, ""), "base64");
  if (buffer.length === 0) {
    return res.status(400).json({ success: false, message: "Photo is empty." });
  }
  if (buffer.length > ID_CARD_MAX_PHOTO_BYTES) {
    return res.status(413).json({ success: false, message: "Photo must be 2 MB or smaller." });
  }
  try {
    await ensureIdCardTables();
    const owns = await pool.query(
      `SELECT id FROM students WHERE id = $1 AND tenant_id = $2`,
      [studentId, req.tenantId]
    );
    if (owns.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Student not found." });
    }
    const folder = path.join(ID_CARD_UPLOAD_DIR, String(req.tenantId));
    fs.mkdirSync(folder, { recursive: true });
    for (const oldExtension of ["jpg", "png", "webp"]) {
      const oldPath = path.join(folder, `${studentId}.${oldExtension}`);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    const filePath = path.join(folder, `${studentId}.${extension}`);
    fs.writeFileSync(filePath, buffer);
    const avatarUrl = `/api/admin/id-cards/students/${studentId}/photo?v=${Date.now()}`;
    await pool.query(
      `UPDATE students SET avatar_url = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
      [avatarUrl, studentId, req.tenantId]
    );
    const activeCard = await pool.query(
      `SELECT id FROM issued_cards WHERE student_id = $1 AND tenant_id = $2 AND status = 'Active' LIMIT 1`,
      [studentId, req.tenantId]
    );
    if (activeCard.rows[0]) {
      await pool.query(
        `INSERT INTO issued_card_events (tenant_id, card_id, event_type, to_status, reason, actor_id)
         VALUES ($1, $2, 'PhotoUpdated', 'Active', 'Student photo updated', $3)`,
        [req.tenantId, activeCard.rows[0].id, req.user?.id || null]
      );
    }
    await logAudit(req, {
      action: "UPDATE",
      entityType: "StudentPhoto",
      entityId: studentId,
      details: { bytes: buffer.length, mime },
    });
    res.json({ success: true, message: "Photo updated.", avatarUrl });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
