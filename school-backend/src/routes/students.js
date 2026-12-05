const express = require("express");
const pool = require("../config/db");
const { authenticateToken, requireRole } = require("../middleware/auth");
const { resolveTenant } = require("../middleware/tenant");
const { isValidId, isValidDate } = require("../utils/validators");
const { logAudit } = require("../utils/auditLogger");
const { v4: uuidv4 } = require("uuid");
const parentsRoutes = require("./parents");

const router = express.Router({ mergeParams: true });
router.use(authenticateToken);
router.use(resolveTenant);

// student_status enum (lowercase)
const STUDENT_STATUSES = ["active", "transferred", "graduated", "withdrawn", "inactive"];
const STUDENT_GENDERS = ["male", "female", "other"];

// roles allowed to mutate student records
const WRITE_ROLES = ["super_admin", "school_admin", "admin"];

router.use("/:studentId/parents", parentsRoutes);

function isValidStudentStatus(value) {
  return typeof value === "string" && STUDENT_STATUSES.includes(value);
}

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

function normalizeStatus(value) {
  return String(value).trim().toLowerCase();
}

function normalizeGender(value) {
  return String(value).trim().toLowerCase();
}

function trimOrNull(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s === "" ? null : s;
}

function generateStudentId() {
  // globally unique, collision-resistant (students_student_id_key is global UNIQUE)
  return `STU-${uuidv4()}`;
}

function tenantOf(req) {
  return req.tenantId || req.user.tenantId;
}

// ---------------------------------------------------------------------------
// GET /api/students
// ---------------------------------------------------------------------------
router.get("/", async (req, res, next) => {
  try {
    const { class_id, section_id, status, search } = req.query;
    const tenantId = tenantOf(req);

    const baseWhere = [`s.tenant_id = $1`];
    const params = [tenantId];

    if (status) {
      baseWhere.push(`s.status = $${params.length + 1}`);
      params.push(normalizeStatus(status));
    }
    if (class_id) {
      baseWhere.push(`(s.class_id = $${params.length + 1} OR cm.id = $${params.length + 1})`);
      params.push(class_id);
    }
    if (section_id) {
      baseWhere.push(`(s.section_id = $${params.length + 1} OR sec.id = $${params.length + 1})`);
      params.push(section_id);
    }
    if (search && String(search).trim()) {
      const term = `%${String(search).trim().toLowerCase()}%`;
      const n = params.length + 1;
      baseWhere.push(`(
        LOWER(s.first_name) LIKE $${n} OR
        LOWER(s.last_name) LIKE $${n} OR
        LOWER(COALESCE(s.admission_number, '')) LIKE $${n} OR
        LOWER(s.student_id) LIKE $${n} OR
        LOWER(COALESCE(s.email, '')) LIKE $${n} OR
        LOWER(COALESCE(s.class_name, '')) LIKE $${n} OR
        LOWER(COALESCE(s.section, '')) LIKE $${n}
      )`);
      params.push(term);
    }
    const whereSql = `WHERE ${baseWhere.join(" AND ")}`;

    const joins = `
      FROM students s
      LEFT JOIN users u ON u.id = s.user_id
      LEFT JOIN LATERAL (
        SELECT se.* FROM student_enrollments se
        WHERE se.student_id = s.id AND se.tenant_id = s.tenant_id
        ORDER BY se.enrolled_at DESC NULLS LAST
        LIMIT 1
      ) se ON true
      LEFT JOIN class_year_offerings cyo ON cyo.id = se.class_offering_id
      LEFT JOIN class_masters cm ON cm.id = COALESCE(s.class_id, cyo.class_master_id)
      LEFT JOIN sections sec ON sec.id = COALESCE(s.section_id, cyo.section_id)
    `;

    // server-side pagination (optional; defaults return all when not requested)
    const paginate = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = paginate ? Math.min(1000, Math.max(1, Number.parseInt(req.query.limit, 10) || 100)) : null;

    const countRes = await pool.query(`SELECT COUNT(DISTINCT s.id)::int AS n ${joins} ${whereSql}`, params);
    const total = countRes.rows[0].n;

    let dataSql = `
      SELECT
        s.id,
        s.student_id,
        s.admission_number,
        s.first_name,
        s.last_name,
        s.date_of_birth,
        s.gender,
        s.blood_group,
        s.avatar_url,
        s.address,
        s.city,
        s.state,
        s.country,
        s.pin_code,
        s.national_id,
        s.nationality,
        s.title,
        s.status,
        s.admission_date,
        s.user_id,
        s.class_id,
        s.section_id,
        s.class_name,
        s.section,
        s.roll_number,
        s.email,
        s.phone,
        s.created_at,
        s.updated_at,
        COALESCE(s.class_name, cm.name) AS class_name_resolved,
        COALESCE(s.class_name, cm.name) AS class_name,
        COALESCE(s.section, sec.name) AS section,
        COALESCE(s.roll_number, se.roll_number) AS roll_number,
        COALESCE(s.email, u.email) AS email,
        COALESCE(s.phone, u.phone) AS phone,
        COALESCE(s.class_id, cm.id) AS class_id,
        COALESCE(s.section_id, sec.id) AS section_id
      ${joins}
      ${whereSql}
      ORDER BY s.created_at DESC
    `;
    // rename to avoid duplicate output keys; keep COALESCE results
    dataSql = dataSql.replace("COALESCE(s.class_name, cm.name) AS class_name_resolved,", "");

    const dataParams = [...params];
    if (limit !== null) {
      dataSql += ` LIMIT $${dataParams.length + 1} OFFSET $${dataParams.length + 2}`;
      dataParams.push(limit, (page - 1) * limit);
    }

    const result = await pool.query(dataSql, dataParams);

    res.json({
      success: true,
      count: result.rowCount,
      total,
      page: limit !== null ? page : 1,
      limit: limit !== null ? limit : total,
      totalPages: limit !== null ? Math.max(1, Math.ceil(total / limit)) : 1,
      students: result.rows,
      data: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// POST /api/students
// ---------------------------------------------------------------------------
router.post("/", requireRole(...WRITE_ROLES), async (req, res, next) => {
  try {
    const b = req.body || {};
    const admNo = b.admissionNumber !== undefined ? b.admissionNumber : b.admission_number;
    const fName = b.firstName !== undefined ? b.firstName : b.first_name;
    const lName = b.lastName !== undefined ? b.lastName : b.last_name;
    const dob = b.dateOfBirth !== undefined ? b.dateOfBirth : b.date_of_birth;
    const cName = b.className !== undefined ? b.className : b.class_name;
    const sName = b.section;
    const rNo = b.rollNumber !== undefined ? b.rollNumber : b.roll_number;
    const cId = b.classId !== undefined ? b.classId : b.class_id;
    const sId = b.sectionId !== undefined ? b.sectionId : b.section_id;
    const bGroup = b.bloodGroup !== undefined ? b.bloodGroup : b.blood_group;
    const nId = b.nationalId !== undefined ? b.nationalId : b.national_id;
    const admDate = b.admissionDate !== undefined ? b.admissionDate : b.admission_date;
    const pinC = b.pinCode !== undefined ? b.pinCode : b.pin_code;
    const ecPhone = b.emergencyContactPhone !== undefined ? b.emergencyContactPhone : b.emergency_contact_phone;
    const avUrl = b.avatarUrl !== undefined ? b.avatarUrl : b.avatar_url;
    const uId = b.userId !== undefined ? b.userId : b.user_id;
    const { title, nationality, city, state, country, address, email, phone, status } = b;

    // ---- validation ----
    if (typeof admNo !== "string" || !admNo.trim()) {
      return res.status(400).json({ success: false, message: "Admission number is required." });
    }
    if (typeof fName !== "string" || !fName.trim()) {
      return res.status(400).json({ success: false, message: "First name is required." });
    }
    if (typeof lName !== "string" || !lName.trim()) {
      return res.status(400).json({ success: false, message: "Last name is required." });
    }

    let genderVal = null;
    if (b.gender !== undefined && b.gender !== null && b.gender !== "") {
      if (typeof b.gender !== "string") return res.status(400).json({ success: false, message: "Gender must be a string." });
      const g = normalizeGender(b.gender);
      if (!STUDENT_GENDERS.includes(g)) return res.status(400).json({ success: false, message: "Gender must be one of: male, female, other." });
      genderVal = g;
    }

    let dobVal = null;
    if (dob !== undefined && dob !== null && dob !== "") {
      if (typeof dob !== "string" || !isValidDate(dob.slice(0, 10))) return res.status(400).json({ success: false, message: "date_of_birth must be a valid date (YYYY-MM-DD)." });
      dobVal = dob.slice(0, 10);
    }

    let admDateVal = null;
    if (admDate !== undefined && admDate !== null && admDate !== "") {
      if (typeof admDate !== "string" || !isValidDate(admDate.slice(0, 10))) return res.status(400).json({ success: false, message: "admission_date must be a valid date (YYYY-MM-DD)." });
      admDateVal = admDate.slice(0, 10);
    }

    if (cId !== undefined && cId !== null && cId !== "" && !isUuid(String(cId))) return res.status(400).json({ success: false, message: "Invalid class_id." });
    if (sId !== undefined && sId !== null && sId !== "" && !isUuid(String(sId))) return res.status(400).json({ success: false, message: "Invalid section_id." });
    if (uId !== undefined && uId !== null && uId !== "" && !isUuid(String(uId))) return res.status(400).json({ success: false, message: "Invalid user_id." });
    if (bGroup !== undefined && bGroup !== null && bGroup !== "" && (typeof bGroup !== "string" || String(bGroup).trim().length > 5)) return res.status(400).json({ success: false, message: "blood_group must be a string of at most 5 characters." });

    let statusVal = "active";
    if (status !== undefined && status !== null && status !== "") {
      if (typeof status !== "string" || !isValidStudentStatus(normalizeStatus(status))) return res.status(400).json({ success: false, message: `status must be one of: ${STUDENT_STATUSES.join(", ")}.` });
      statusVal = normalizeStatus(status);
    }

    const tooLong = (v, n) => typeof v === "string" && v.trim().length > n;
    if (tooLong(admNo, 50)) return res.status(400).json({ success: false, message: "admission_number is too long (max 50)." });
    if (tooLong(fName, 100)) return res.status(400).json({ success: false, message: "first_name is too long (max 100)." });
    if (tooLong(lName, 100)) return res.status(400).json({ success: false, message: "last_name is too long (max 100)." });
    if (tooLong(cName, 100)) return res.status(400).json({ success: false, message: "class_name is too long (max 100)." });
    if (tooLong(sName, 50)) return res.status(400).json({ success: false, message: "section is too long (max 50)." });
    if (tooLong(rNo, 50)) return res.status(400).json({ success: false, message: "roll_number is too long (max 50)." });
    if (tooLong(email, 200)) return res.status(400).json({ success: false, message: "email is too long (max 200)." });
    if (tooLong(phone, 50)) return res.status(400).json({ success: false, message: "phone is too long (max 50)." });

    const generatedStudentId = generateStudentId();
    const tenantId = tenantOf(req);

    const result = await pool.query(
      `INSERT INTO students (
         tenant_id, student_id, admission_number, first_name, last_name,
         date_of_birth, gender, class_name, section, class_id, section_id,
         roll_number, email, phone, address, blood_group, national_id,
         admission_date, city, state, country, pin_code, emergency_contact_phone,
         avatar_url, user_id, title, nationality, status
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,COALESCE($18,CURRENT_DATE),$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)
       RETURNING *`,
      [
        tenantId,
        generatedStudentId,
        admNo.trim(),
        fName.trim(),
        lName.trim(),
        dobVal,
        genderVal,
        trimOrNull(cName),
        trimOrNull(sName),
        (cId === undefined || cId === null || cId === "") ? null : cId,
        (sId === undefined || sId === null || sId === "") ? null : sId,
        trimOrNull(rNo),
        trimOrNull(email),
        trimOrNull(phone),
        trimOrNull(address),
        trimOrNull(bGroup),
        trimOrNull(nId),
        admDateVal,
        trimOrNull(city),
        trimOrNull(state),
        trimOrNull(country),
        trimOrNull(pinC),
        trimOrNull(ecPhone),
        trimOrNull(avUrl),
        (uId === undefined || uId === null || uId === "") ? null : uId,
        trimOrNull(title),
        trimOrNull(nationality),
        statusVal
      ]
    );

    const student = result.rows[0];

    await logAudit(req, { action: "CREATE", entityType: "Student", entityId: student.id, details: { student_id: student.student_id, admission_number: student.admission_number } });

    return res.status(201).json({ success: true, message: "Student created successfully.", student, data: student });
  } catch (error) {
    if (error.code === "23505") return conflict(res, error);
    if (error.code === "23503") return res.status(400).json({ success: false, message: "Invalid reference (class_id, section_id, or user_id)." });
    if (error.code === "22P02" || error.code === "22001") return res.status(400).json({ success: false, message: error.message });
    next(error);
  }
});

// ---------------------------------------------------------------------------
// GET /api/students/:id   (accepts students.id UUID or students.student_id)
// ---------------------------------------------------------------------------
router.get("/:id", async (req, res, next) => {
  const { id } = req.params;
  const tenantId = tenantOf(req);

  // allow numeric/UUID id OR student_id (STU-...)
  if (!isValidId(id) && !(typeof id === "string" && id.startsWith("STU-"))) {
    return res.status(400).json({ success: false, message: "Invalid student ID." });
  }

  try {
    const result = await pool.query(
      `SELECT s.*,
              COALESCE(s.class_name, cm.name) AS class_name,
              COALESCE(s.section, sec.name) AS section
       FROM students s
       LEFT JOIN class_masters cm ON cm.id = s.class_id
       LEFT JOIN sections sec ON sec.id = s.section_id
       WHERE (s.id::text = $1 OR s.student_id = $1) AND s.tenant_id = $2`,
      [String(id), tenantId]
    );

    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Student not found." });
    return res.json({ success: true, student: result.rows[0], data: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

// ---------------------------------------------------------------------------
// PUT /api/students/:id
// ---------------------------------------------------------------------------
const fieldsMap = {
  admissionNumber: "admission_number", admission_number: "admission_number",
  firstName: "first_name", first_name: "first_name",
  lastName: "last_name", last_name: "last_name",
  dateOfBirth: "date_of_birth", date_of_birth: "date_of_birth",
  gender: "gender",
  className: "class_name", class_name: "class_name",
  classId: "class_id", class_id: "class_id",
  section: "section", sectionId: "section_id", section_id: "section_id",
  rollNumber: "roll_number", roll_number: "roll_number",
  email: "email", phone: "phone", address: "address", status: "status",
  bloodGroup: "blood_group", blood_group: "blood_group",
  nationalId: "national_id", national_id: "national_id",
  admissionDate: "admission_date", admission_date: "admission_date",
  city: "city", state: "state", country: "country",
  pinCode: "pin_code", pin_code: "pin_code",
  emergencyContactPhone: "emergency_contact_phone", emergency_contact_phone: "emergency_contact_phone",
  avatarUrl: "avatar_url", avatar_url: "avatar_url",
  userId: "user_id", user_id: "user_id",
  guardianName: "guardian_name", guardian_name: "guardian_name",
  house: "house", busRoute: "bus_route", bus_route: "bus_route",
  title: "title", nationality: "nationality"
};

router.put("/:id", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const tenantId = tenantOf(req);

  if (!isValidId(id)) return res.status(400).json({ success: false, message: "Invalid student ID." });

  try {
    const assignments = [];
    const values = [id, tenantId];
    const seen = new Set();

    for (const [key, val] of Object.entries(body)) {
      const col = fieldsMap[key];
      if (!col || seen.has(col)) continue;

      if (col === "first_name") {
        if (typeof val !== "string" || !val.trim()) return res.status(400).json({ success: false, message: "First name cannot be empty." });
        if (val.trim().length > 100) return res.status(400).json({ success: false, message: "first_name is too long (max 100)." });
      }
      if (col === "last_name") {
        if (typeof val !== "string" || !val.trim()) return res.status(400).json({ success: false, message: "Last name cannot be empty." });
        if (val.trim().length > 100) return res.status(400).json({ success: false, message: "last_name is too long (max 100)." });
      }
      if (col === "admission_number") {
        if (val === null) { /* clears */ }
        else if (typeof val === "string") { if (val.trim().length > 50) return res.status(400).json({ success: false, message: "admission_number is too long (max 50)." }); }
        else return res.status(400).json({ success: false, message: "admission_number must be a string or null." });
      }
      if (col === "date_of_birth" || col === "admission_date") {
        if (val !== null && val !== undefined && val !== "" && (typeof val !== "string" || !isValidDate(val.slice(0, 10)))) {
          return res.status(400).json({ success: false, message: `${col} must be a valid date (YYYY-MM-DD).` });
        }
      }
      if (col === "gender") {
        if (val !== null && val !== undefined && val !== "") {
          if (typeof val !== "string") return res.status(400).json({ success: false, message: "Gender must be a string." });
          if (!STUDENT_GENDERS.includes(normalizeGender(val))) return res.status(400).json({ success: false, message: "Gender must be one of: male, female, other." });
        }
      }
      if (col === "status") {
        if (typeof val !== "string" || !isValidStudentStatus(normalizeStatus(val))) return res.status(400).json({ success: false, message: `status must be one of: ${STUDENT_STATUSES.join(", ")}.` });
      }
      if (col === "blood_group") {
        if (val !== null && val !== undefined && val !== "" && (typeof val !== "string" || val.trim().length > 5)) return res.status(400).json({ success: false, message: "blood_group must be a string of at most 5 characters." });
      }
      if (col === "class_id" || col === "section_id" || col === "user_id") {
        if (val !== null && val !== undefined && val !== "" && !isUuid(String(val))) return res.status(400).json({ success: false, message: `Invalid ${col}.` });
      }

      seen.add(col);

      let outVal = val;
      if (typeof outVal === "string") outVal = outVal.trim();
      if (col === "gender") outVal = (outVal === null || outVal === "" || outVal === undefined) ? null : normalizeGender(outVal);
      if (col === "status" && typeof outVal === "string") outVal = normalizeStatus(outVal);
      if (col === "admission_number") outVal = (outVal === null || outVal === "" || outVal === undefined) ? null : outVal;
      if ((col === "class_id" || col === "section_id" || col === "user_id" || col === "date_of_birth" || col === "admission_date" || col === "gender" || col === "blood_group" || col === "national_id" || col === "nationality" || col === "title") && (outVal === "" || outVal === undefined)) outVal = null;
      if (col === "date_of_birth" || col === "admission_date") outVal = (outVal === null || outVal === "") ? null : outVal.slice(0, 10);

      values.push(outVal);
      assignments.push(`${col} = $${values.length}`);
    }

    if (assignments.length === 0) return res.status(400).json({ success: false, message: "No valid fields to update." });
    assignments.push("updated_at = NOW()");

    const result = await pool.query(`UPDATE students SET ${assignments.join(", ")} WHERE id = $1 AND tenant_id = $2 RETURNING *`, values);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Student not found." });

    await logAudit(req, { action: "UPDATE", entityType: "Student", entityId: id, details: { updated_fields: Array.from(seen) } });
    return res.json({ success: true, message: "Student updated successfully.", student: result.rows[0], data: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") return conflict(res, error);
    if (error.code === "23503") return res.status(400).json({ success: false, message: "Invalid reference (class_id, section_id, or user_id)." });
    if (error.code === "22P02" || error.code === "22001" || error.code === "23502") return res.status(400).json({ success: false, message: error.message });
    next(error);
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/students/:id/status
// ---------------------------------------------------------------------------
router.patch("/:id/status", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const tenantId = tenantOf(req);

  if (!isValidId(id)) return res.status(400).json({ success: false, message: "Invalid student ID." });

  let nextStatus = "active";
  if (status !== undefined && status !== null && status !== "") {
    if (typeof status !== "string" || !isValidStudentStatus(normalizeStatus(status))) return res.status(400).json({ success: false, message: `status must be one of: ${STUDENT_STATUSES.join(", ")}.` });
    nextStatus = normalizeStatus(status);
  }

  try {
    const result = await pool.query(`UPDATE students SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 RETURNING *`, [nextStatus, id, tenantId]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Student not found." });
    await logAudit(req, { action: "STATUS_CHANGE", entityType: "Student", entityId: id, details: { status: nextStatus } });
    return res.json({ success: true, message: `Student marked ${nextStatus}.`, student: result.rows[0], data: result.rows[0] });
  } catch (error) { next(error); }
});

// ---------------------------------------------------------------------------
// DELETE /api/students/:id  (soft delete -> withdrawn); restore via PATCH
// ---------------------------------------------------------------------------
router.delete("/:id", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { id } = req.params;
  const tenantId = tenantOf(req);
  if (!isValidId(id)) return res.status(400).json({ success: false, message: "Invalid student ID." });

  try {
    const result = await pool.query(`UPDATE students SET status = 'withdrawn', updated_at = NOW() WHERE id = $1 AND tenant_id = $2 RETURNING id, admission_number, first_name, last_name, status`, [id, tenantId]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Student not found." });
    await logAudit(req, { action: "ARCHIVE", entityType: "Student", entityId: id, details: { status: "withdrawn" } });
    return res.json({ success: true, message: "Student archived successfully.", student: result.rows[0] });
  } catch (error) { next(error); }
});

// restore a soft-deleted student
router.patch("/:id/restore", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { id } = req.params;
  const tenantId = tenantOf(req);
  if (!isValidId(id)) return res.status(400).json({ success: false, message: "Invalid student ID." });
  try {
    const result = await pool.query(`UPDATE students SET status='active', updated_at=NOW() WHERE id=$1 AND tenant_id=$2 RETURNING *`, [id, tenantId]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: "Student not found." });
    await logAudit(req, { action: "RESTORE", entityType: "Student", entityId: id, details: { status: "active" } });
    return res.json({ success: true, message: "Student restored successfully.", student: result.rows[0], data: result.rows[0] });
  } catch (error) { next(error); }
});

function conflict(res, error) {
  const constraint = error.constraint || "";
  if (constraint === "students_student_id_key") return res.status(409).json({ success: false, message: "student_id conflict; please retry." });
  if (constraint === "uq_students_tenant_admission") return res.status(409).json({ success: false, message: "This admission number already exists for this school." });
  if (constraint === "students_pkey") return res.status(409).json({ success: false, message: "Student id conflict." });
  return res.status(409).json({ success: false, message: "Unique constraint conflict." });
}

module.exports = router;
