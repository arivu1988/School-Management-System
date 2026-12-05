const express = require("express");
const pool = require("../config/db");
const { authenticateToken, requireRole } = require("../middleware/auth");
const { isValidEmail } = require("../utils/validators");
const { logAudit } = require("../utils/auditLogger");
const { resolveTenant } = require("../middleware/tenant");

const router = express.Router({ mergeParams: true });
router.use(authenticateToken);
router.use(resolveTenant);

const WRITE_ROLES = ["super_admin", "school_admin", "admin"];
const allowedRelationships = ["father", "mother", "guardian", "other"];

// ---- column limits (match db/migrations/004_students.sql + live schema) ----
const LIMITS = { first_name: 100, last_name: 100, relation: 30, phone: 20, email: 200, occupation: 100 };

function isOptionalString(value) {
  return value === undefined || value === null || typeof value === "string";
}

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

function trimOrNull(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s === "" ? null : s;
}

// light phone check: at least 4 digits; allow + - ( ) . and spaces; also accept strict E.164
function isValidPhone(value) {
  if (typeof value !== "string") return false;
  const s = value.trim();
  if (/^\+[1-9]\d{1,14}$/.test(s)) return true; // E.164
  const digits = s.replace(/[\s\-().+]/g, "");
  return digits.length >= 4 && /^\d+$/.test(digits);
}

// Strict boolean: accept only real booleans; undefined -> undefined (not provided)
function parseBoolStrict(value, fieldName, res) {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value !== "boolean") {
    res.status(400).json({ success: false, message: `${fieldName} must be a boolean.` });
    return { ok: false };
  }
  return { ok: true, value };
}

// Split a display name into first/last for the parents table (first_name + last_name NOT NULL).
function splitName(fullName, firstName, lastName) {
  const hasFirst = typeof firstName === "string";
  const hasLast = typeof lastName === "string";
  if (hasFirst || hasLast) {
    const first = (hasFirst ? firstName : "").trim();
    const last = (hasLast ? lastName : "").trim();
    return { first, last };
  }
  const raw = String(fullName || "").trim().replace(/\s+/g, " ");
  if (!raw) return { first: "", last: "" };
  const parts = raw.split(" ");
  const first = parts.shift() || "";
  const last = parts.join(" ");
  return { first, last };
}

const SELECT_PARENT = `
  p.id,
  sp.student_id,
  p.first_name,
  p.last_name,
  TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) AS full_name,
  p.relation AS relationship,
  p.relation,
  p.phone,
  p.email,
  p.occupation,
  p.address,
  p.user_id,
  p.avatar_url,
  p.created_at,
  p.updated_at,
  sp.is_primary,
  sp.is_billing
`;

function tenantOf(req) {
  return req.tenantId || req.user.tenantId;
}

async function ensureStudentInTenant(client, studentId, tenantId) {
  const r = await client.query(
    `SELECT id, tenant_id FROM students WHERE id = $1 AND tenant_id = $2`,
    [studentId, tenantId]
  );
  return r.rowCount > 0 ? r.rows[0] : null;
}

// Serialize concurrent primary/billing changes per student.
async function lockStudent(client, studentId) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [String(studentId)]);
}

async function clearOtherPrimary(client, studentId, tenantId, exceptParentId = null) {
  await client.query(
    `UPDATE student_parents SET is_primary = false
      WHERE student_id = $1 AND tenant_id = $2 AND is_primary = true
        AND ($3::uuid IS NULL OR parent_id <> $3::uuid)`,
    [studentId, tenantId, exceptParentId]
  );
}

// If no link is primary anymore, promote the earliest other link. `exceptParentId` prefers another link but falls back so a student with links always has exactly one primary.
async function ensurePrimary(client, studentId, tenantId, exceptParentId = null) {
  const has = await client.query(
    `SELECT 1 FROM student_parents WHERE student_id = $1 AND tenant_id = $2 AND is_primary = true LIMIT 1`,
    [studentId, tenantId]
  );
  if (has.rowCount > 0) return;
  await client.query(
    `UPDATE student_parents SET is_primary = true
      WHERE student_id = $1 AND tenant_id = $2 AND parent_id = (
        SELECT parent_id FROM student_parents
         WHERE student_id = $1 AND tenant_id = $2
         ORDER BY (CASE WHEN $3::uuid IS NULL THEN false ELSE parent_id <> $3::uuid END) DESC NULLS LAST, parent_id LIMIT 1
      )`,
    [studentId, tenantId, exceptParentId]
  );
}

// Keep students.guardian_name in sync with the primary parent's name (ID cards etc. read it).
async function syncGuardianName(client, studentId, tenantId) {
  const r = await client.query(
    `SELECT TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) AS n
       FROM parents p
       JOIN student_parents sp ON sp.parent_id = p.id
      WHERE sp.student_id = $1 AND sp.tenant_id = $2 AND sp.is_primary = true
      LIMIT 1`,
    [studentId, tenantId]
  );
  const name = r.rows[0] && r.rows[0].n ? r.rows[0].n.trim() : null;
  if (name) {
    await client.query(
      `UPDATE students SET guardian_name = $3 WHERE id = $1 AND tenant_id = $2`,
      [studentId, tenantId, name]
    );
  }
}

function normalizeRelation(value) {
  return value.trim().toLowerCase();
}

// GET /api/students/:studentId/parents
router.get("/", async (req, res, next) => {
  const { studentId } = req.params;
  const tenantId = tenantOf(req);

  if (!isUuid(studentId)) {
    return res.status(400).json({ success: false, message: "Invalid student ID." });
  }

  try {
    const student = await ensureStudentInTenant(pool, studentId, tenantId);
    if (!student) return res.status(404).json({ success: false, message: "Student not found." });

    const result = await pool.query(
      `SELECT ${SELECT_PARENT}
       FROM student_parents sp
       JOIN parents p ON p.id = sp.parent_id
       WHERE sp.student_id = $1 AND sp.tenant_id = $2 AND p.tenant_id = $2
       ORDER BY sp.is_primary DESC, p.id`,
      [studentId, tenantId]
    );

    return res.json({ success: true, count: result.rowCount, parents: result.rows });
  } catch (error) {
    next(error);
  }
});

// POST /api/students/:studentId/parents
router.post("/", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { studentId } = req.params;
  const tenantId = tenantOf(req);
  const body = req.body || {};

  if (!isUuid(studentId)) {
    return res.status(400).json({ success: false, message: "Invalid student ID." });
  }

  const {
    fullName, full_name, firstName, first_name, lastName, last_name,
    relationship, phone, email, occupation, address,
    isPrimary, is_primary, isBilling, is_billing, userId, user_id,
  } = body;

  // ---- name ----
  if (firstName !== undefined && !isOptionalString(firstName)) return res.status(400).json({ success: false, message: "firstName must be a text value." });
  if (lastName !== undefined && !isOptionalString(lastName)) return res.status(400).json({ success: false, message: "lastName must be a text value." });
  if (first_name !== undefined && !isOptionalString(first_name)) return res.status(400).json({ success: false, message: "first_name must be a text value." });
  if (last_name !== undefined && !isOptionalString(last_name)) return res.status(400).json({ success: false, message: "last_name must be a text value." });
  const nameInput = fullName !== undefined ? fullName : full_name;
  if (nameInput !== undefined && nameInput !== null && typeof nameInput !== "string") {
    return res.status(400).json({ success: false, message: "fullName must be a text value." });
  }
  const { first, last } = splitName(
    nameInput,
    firstName !== undefined ? firstName : first_name,
    lastName !== undefined ? lastName : last_name
  );
  if (!first && !last) return res.status(400).json({ success: false, message: "Full name is required." });
  if (first.length > LIMITS.first_name) return res.status(400).json({ success: false, message: `first_name is too long (max ${LIMITS.first_name}).` });
  if (last.length > LIMITS.last_name) return res.status(400).json({ success: false, message: `last_name is too long (max ${LIMITS.last_name}).` });

  // ---- relationship ----
  if (typeof relationship !== "string" || !relationship.trim()) {
    return res.status(400).json({ success: false, message: "Relationship is required." });
  }
  const normalizedRelationship = normalizeRelation(relationship);
  if (!allowedRelationships.includes(normalizedRelationship)) {
    return res.status(400).json({ success: false, message: "Relationship must be father, mother, guardian, or other." });
  }

  // ---- optional contact ----
  if (phone !== undefined && phone !== null && typeof phone !== "string") return res.status(400).json({ success: false, message: "Phone must be a text value." });
  if (![email, occupation, address].every(isOptionalString)) return res.status(400).json({ success: false, message: "Email, occupation, and address must be text values." });
  const phoneVal = trimOrNull(phone);
  const emailVal = trimOrNull(email);
  const occupationVal = trimOrNull(occupation);
  const addressVal = trimOrNull(address);
  if (phoneVal && phoneVal.length > LIMITS.phone) return res.status(400).json({ success: false, message: `Phone is too long (max ${LIMITS.phone}).` });
  if (phoneVal && !isValidPhone(phoneVal)) return res.status(400).json({ success: false, message: "Phone must contain at least 4 digits." });
  if (emailVal) {
    if (!isValidEmail(emailVal)) return res.status(400).json({ success: false, message: "Email must be a valid email address." });
    if (emailVal.length > LIMITS.email) return res.status(400).json({ success: false, message: `Email is too long (max ${LIMITS.email}).` });
  }
  if (occupationVal && occupationVal.length > LIMITS.occupation) return res.status(400).json({ success: false, message: `Occupation is too long (max ${LIMITS.occupation}).` });

  // ---- optional linked user ----
  const uId = userId !== undefined ? userId : user_id;
  if (uId !== undefined && uId !== null && uId !== "" && !isUuid(String(uId))) return res.status(400).json({ success: false, message: "Invalid user_id." });
  const linkedUserId = (uId === undefined || uId === null || uId === "") ? null : String(uId).trim();

  // ---- strict booleans ----
  const pPrimary = parseBoolStrict(isPrimary !== undefined ? isPrimary : is_primary, "isPrimary", res); if (!pPrimary.ok) return;
  const pBilling = parseBoolStrict(isBilling !== undefined ? isBilling : is_billing, "isBilling", res); if (!pBilling.ok) return;
  const primary = pPrimary.value === undefined ? false : pPrimary.value;
  const billing = pBilling.value === undefined ? false : pBilling.value;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const student = await ensureStudentInTenant(client, studentId, tenantId);
    if (!student) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Student not found." }); }
    const studentTenantId = student.tenant_id || tenantId;

    await lockStudent(client, studentId);

    const inserted = await client.query(
      `INSERT INTO parents (tenant_id, user_id, first_name, last_name, relation, phone, email, occupation, address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [studentTenantId, linkedUserId, first, last, normalizedRelationship, phoneVal, emailVal, occupationVal, addressVal]
    );
    const parentId = inserted.rows[0].id;

    if (primary) await clearOtherPrimary(client, studentId, studentTenantId);

    await client.query(
      `INSERT INTO student_parents (student_id, parent_id, is_primary, is_billing, tenant_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (student_id, parent_id) DO UPDATE SET is_primary = EXCLUDED.is_primary, is_billing = EXCLUDED.is_billing`,
      [studentId, parentId, primary, billing, studentTenantId]
    );

    // a student with links always has exactly one primary
    await ensurePrimary(client, studentId, studentTenantId);
    await syncGuardianName(client, studentId, studentTenantId);

    const row = await client.query(`SELECT ${SELECT_PARENT} FROM student_parents sp JOIN parents p ON p.id = sp.parent_id WHERE sp.parent_id = $1`, [parentId]);
    await client.query("COMMIT");

    await logAudit(req, { action: "CREATE", entityType: "Parent", entityId: parentId, details: { student_id: studentId, relationship: normalizedRelationship, is_primary: primary, is_billing: billing } });

    return res.status(201).json({ success: true, message: "Parent or guardian added successfully.", parent: row.rows[0], data: row.rows[0] });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    if (error.code === "23503") return res.status(400).json({ success: false, message: "Invalid reference." });
    if (error.code === "23502") return res.status(400).json({ success: false, message: error.message });
    if (error.code === "23505") return res.status(409).json({ success: false, message: "A primary contact already exists for this student." });
    if (error.code === "22P02" || error.code === "22001") return res.status(400).json({ success: false, message: error.message });
    next(error);
  } finally {
    client.release();
  }
});

// POST /api/students/:studentId/parents/link-existing  (link an existing parent in the same tenant)
router.post("/link-existing", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { studentId } = req.params;
  const tenantId = tenantOf(req);
  const body = req.body || {};
  const parentId = body.parentId !== undefined ? body.parentId : body.parent_id;

  if (!isUuid(studentId)) return res.status(400).json({ success: false, message: "Invalid student ID." });
  if (parentId === undefined || parentId === null || !isUuid(String(parentId))) return res.status(400).json({ success: false, message: "Valid parentId is required." });

  const pPrimary = parseBoolStrict(body.isPrimary !== undefined ? body.isPrimary : body.is_primary, "isPrimary", res); if (!pPrimary.ok) return;
  const pBilling = parseBoolStrict(body.isBilling !== undefined ? body.isBilling : body.is_billing, "isBilling", res); if (!pBilling.ok) return;
  const primary = pPrimary.value === undefined ? false : pPrimary.value;
  const billing = pBilling.value === undefined ? false : pBilling.value;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const student = await ensureStudentInTenant(client, studentId, tenantId);
    if (!student) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Student not found." }); }
    const tid = student.tenant_id || tenantId;

    const parentRes = await client.query(`SELECT id FROM parents WHERE id = $1 AND tenant_id = $2`, [String(parentId).trim(), tid]);
    if (parentRes.rowCount === 0) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Parent not found." }); }

    await lockStudent(client, studentId);
    if (primary) await clearOtherPrimary(client, studentId, tid);
    await client.query(
      `INSERT INTO student_parents (student_id, parent_id, is_primary, is_billing, tenant_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (student_id, parent_id) DO UPDATE SET is_primary = EXCLUDED.is_primary, is_billing = EXCLUDED.is_billing`,
      [studentId, String(parentId).trim(), primary, billing, tid]
    );
    await ensurePrimary(client, studentId, tid);
    await syncGuardianName(client, studentId, tid);

    const row = await client.query(`SELECT ${SELECT_PARENT} FROM student_parents sp JOIN parents p ON p.id = sp.parent_id WHERE sp.parent_id = $1 AND sp.student_id = $2`, [String(parentId).trim(), studentId]);
    await client.query("COMMIT");
    await logAudit(req, { action: "UPDATE", entityType: "Parent", entityId: String(parentId).trim(), details: { student_id: studentId, linked_existing: true } });
    return res.status(201).json({ success: true, message: "Parent linked successfully.", parent: row.rows[0], data: row.rows[0] });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    if (error.code === "23505") return res.status(409).json({ success: false, message: "A primary contact already exists for this student." });
    next(error);
  } finally { client.release(); }
});

// PUT /api/students/:studentId/parents/:id
router.put("/:id", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { studentId, id } = req.params;
  const tenantId = tenantOf(req);
  const body = req.body || {};

  if (!isUuid(studentId)) return res.status(400).json({ success: false, message: "Invalid student ID." });
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid parent ID." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // tenant-scoped student check
    const student = await ensureStudentInTenant(client, studentId, tenantId);
    if (!student) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Student not found." }); }
    const tid = student.tenant_id || tenantId;

    // tenant-scoped parent check
    const parentTenant = await client.query(`SELECT id FROM parents WHERE id = $1 AND tenant_id = $2`, [id, tid]);
    if (parentTenant.rowCount === 0) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Parent not found." }); }

    // tenant-scoped link check
    const linkCheck = await client.query(`SELECT 1 FROM student_parents WHERE student_id = $1 AND parent_id = $2 AND tenant_id = $3`, [studentId, id, tid]);
    if (linkCheck.rowCount === 0) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Parent not found." }); }

    await lockStudent(client, studentId);

    const assignments = []; const values = [id, tid];
    const map = {
      firstName: "first_name", first_name: "first_name",
      lastName: "last_name", last_name: "last_name",
      relationship: "relation", relation: "relation",
      phone: "phone", email: "email", occupation: "occupation", address: "address",
      userId: "user_id", user_id: "user_id", avatarUrl: "avatar_url", avatar_url: "avatar_url",
    };
    const seen = new Set();

    // reject ambiguous combos (would otherwise duplicate-assign a column)
    const hasFullName = body.fullName !== undefined || body.full_name !== undefined;
    const hasFirst = body.firstName !== undefined || body.first_name !== undefined;
    const hasLast = body.lastName !== undefined || body.last_name !== undefined;
    if (hasFullName && (hasFirst || hasLast)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Provide either fullName or firstName/lastName, not both." });
    }

    for (const [k, v] of Object.entries(body)) {
      const col = map[k]; if (!col || seen.has(col)) continue;

      if (col === "relation") {
        if (typeof v !== "string" || !allowedRelationships.includes(v.trim().toLowerCase())) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Relationship must be father, mother, guardian, or other." }); }
      }
      if (col === "first_name" || col === "last_name") {
        if (typeof v !== "string" || !v.trim()) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: `${col} cannot be empty.` }); }
        if (v.trim().length > (col === "first_name" ? LIMITS.first_name : LIMITS.last_name)) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: `${col} is too long.` }); }
      }
      if (col === "phone") {
        if (v !== null && typeof v !== "string") { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Phone must be a text value." }); }
      }
      if (col === "email") {
        if (v !== null && typeof v !== "string") { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Email must be a text value." }); }
        if (typeof v === "string" && v.trim() !== "" && !isValidEmail(v.trim())) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Email must be a valid email address." }); }
      }
      if (col === "occupation") {
        if (v !== null && typeof v !== "string") { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Occupation must be a text value." }); }
      }
      if (col === "address") {
        if (v !== null && typeof v !== "string") { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Address must be a text value." }); }
      }
      if (col === "user_id") {
        if (v !== null && v !== "" && v !== undefined && !isUuid(String(v))) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Invalid user_id." }); }
      }
      if (col === "avatar_url") {
        if (v !== null && typeof v !== "string") { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "avatar_url must be a text value." }); }
      }

      seen.add(col);
      let out = typeof v === "string" ? v.trim() : v;
      if (col === "relation" && typeof out === "string") out = out.toLowerCase();
      if (col === "user_id" && (out === "" || out === undefined)) out = null;
      // normalize empties to NULL for nullable contact columns
      if ((col === "phone" || col === "email" || col === "occupation" || col === "address" || col === "avatar_url") && (out === "" || out === undefined)) out = null;
      // length guards -> 400 instead of 500 (22001)
      if (typeof out === "string") {
        const limit = LIMITS[col]; if (limit && out.length > limit) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: `${col} is too long (max ${limit}).` }); }
        if (col === "email" && out !== "" && !isValidEmail(out)) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Email must be a valid email address." }); }
        if (col === "phone" && out !== "" && !isValidPhone(out)) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Phone must contain at least 4 digits." }); }
      }
      values.push(out); assignments.push(`${col} = $${values.length}`);
    }

    // fullName convenience (only when first/last aren't explicitly provided)
    if (hasFullName) {
      const fnRaw = body.fullName !== undefined ? body.fullName : body.full_name;
      if (fnRaw !== null && typeof fnRaw !== "string") { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "fullName must be a text value." }); }
      const { first, last } = splitName(fnRaw, undefined, undefined);
      if (!first && !last) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Full name cannot be empty." }); }
      if (first.length > LIMITS.first_name || last.length > LIMITS.last_name) { await client.query("ROLLBACK"); return res.status(400).json({ success: false, message: "Name is too long." }); }
      if (first) { values.push(first); assignments.push(`first_name = $${values.length}`); }
      values.push(last); assignments.push(`last_name = $${values.length}`);
    }

    if (assignments.length > 0) {
      assignments.push(`updated_at = NOW()`);
      await client.query(`UPDATE parents SET ${assignments.join(", ")} WHERE id = $1 AND tenant_id = $2`, values);
    }

    // strict booleans for link flags
    const pPrimary = parseBoolStrict(body.isPrimary !== undefined ? body.isPrimary : body.is_primary, "isPrimary", res); if (!pPrimary.ok) { await client.query("ROLLBACK"); return; }
    const pBilling = parseBoolStrict(body.isBilling !== undefined ? body.isBilling : body.is_billing, "isBilling", res); if (!pBilling.ok) { await client.query("ROLLBACK"); return; }

    if (pPrimary.value !== undefined) {
      if (pPrimary.value) await clearOtherPrimary(client, studentId, tid, id);
      await client.query(`UPDATE student_parents SET is_primary = $1 WHERE student_id = $2 AND parent_id = $3 AND tenant_id = $4`, [pPrimary.value, studentId, id, tid]);
      // on un-primary, re-promote another link (not this one)
      await ensurePrimary(client, studentId, tid, pPrimary.value ? null : id);
    }
    if (pBilling.value !== undefined) {
      await client.query(`UPDATE student_parents SET is_billing = $1 WHERE student_id = $2 AND parent_id = $3 AND tenant_id = $4`, [pBilling.value, studentId, id, tid]);
    }

    await syncGuardianName(client, studentId, tid);

    const row = await client.query(`SELECT ${SELECT_PARENT} FROM student_parents sp JOIN parents p ON p.id = sp.parent_id WHERE sp.parent_id = $1 AND sp.student_id = $2`, [id, studentId]);
    await client.query("COMMIT");

    await logAudit(req, { action: "UPDATE", entityType: "Parent", entityId: id, details: { student_id: studentId } });
    return res.json({ success: true, message: "Parent updated successfully.", parent: row.rows[0], data: row.rows[0] });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    if (error.code === "23503") return res.status(400).json({ success: false, message: "Invalid reference." });
    if (error.code === "23502") return res.status(400).json({ success: false, message: error.message });
    if (error.code === "23505") return res.status(409).json({ success: false, message: "A primary contact already exists for this student." });
    if (error.code === "22P02" || error.code === "22001") return res.status(400).json({ success: false, message: error.message });
    next(error);
  } finally { client.release(); }
});

// DELETE /api/students/:studentId/parents/:id  (remove link; delete orphan parent)
router.delete("/:id", requireRole(...WRITE_ROLES), async (req, res, next) => {
  const { studentId, id } = req.params;
  const tenantId = tenantOf(req);
  if (!isUuid(studentId)) return res.status(400).json({ success: false, message: "Invalid student ID." });
  if (!isUuid(id)) return res.status(400).json({ success: false, message: "Invalid parent ID." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const student = await ensureStudentInTenant(client, studentId, tenantId);
    if (!student) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Student not found." }); }
    const tid = student.tenant_id || tenantId;

    await lockStudent(client, studentId);

    const wasPrimary = await client.query(`SELECT is_primary FROM student_parents WHERE student_id = $1 AND parent_id = $2 AND tenant_id = $3`, [studentId, id, tid]);
    const del = await client.query(`DELETE FROM student_parents WHERE student_id = $1 AND parent_id = $2 AND tenant_id = $3`, [studentId, id, tid]);
    if (del.rowCount === 0) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Parent not found." }); }

    // re-promote another link if we removed the primary
    if (wasPrimary.rows[0]?.is_primary) await ensurePrimary(client, studentId, tid);

    // remove orphaned parent (tenant-scoped)
    await client.query(`DELETE FROM parents p WHERE p.id = $1 AND p.tenant_id = $2 AND NOT EXISTS (SELECT 1 FROM student_parents sp WHERE sp.parent_id = p.id)`, [id, tid]);

    await syncGuardianName(client, studentId, tid);
    await client.query("COMMIT");
    await logAudit(req, { action: "DELETE", entityType: "Parent", entityId: id, details: { student_id: studentId } });
    return res.json({ success: true, message: "Parent removed successfully." });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    next(error);
  } finally { client.release(); }
});

module.exports = router;
