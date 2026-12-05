const express = require("express");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const pool = require("../config/db");
const { verifyToken, requireRole } = require("../middleware/auth");
const { resolveTenant } = require("../middleware/tenant");
const { isValidId } = require("../utils/validators");
const { logAudit } = require("../utils/auditLogger");

const router = express.Router();
router.use(verifyToken, resolveTenant);

// ---------------------------------------------------------------------------
// Shared constants & helpers
// ---------------------------------------------------------------------------
const STAFF_STATUSES = ["active", "inactive", "on_leave", "terminated"];
const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract", "temporary"];

// Staff-like roles may read the directory; only admins/HR may write.
const STAFF_READ_ROLES = [
  "super_admin",
  "school_admin",
  "admin",
  "hr_manager",
  "teacher",
  "librarian",
  "hostel_warden",
  "transport_manager",
  "accountant",
];
const STAFF_WRITE_ROLES = ["super_admin", "school_admin", "admin", "hr_manager"];
const STAFF_DELETE_ROLES = ["super_admin", "school_admin", "admin"];

// Staff attendance write roles (read uses STAFF_READ_ROLES).
const ATTENDANCE_WRITE_ROLES = ["super_admin", "school_admin", "admin", "hr_manager"];
const ATTENDANCE_DELETE_ROLES = ["super_admin", "school_admin", "admin"];

// Canonical attendance statuses (mirror the `attendance_status` enum).
const ATTENDANCE_STATUSES = ["present", "absent", "late", "half_day", "excused"];

// Per-endpoint rate limit for attendance writes (SEC-07).
const attendanceWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many attendance requests, please slow down." },
});

// Map a UI title-case status to the canonical lowercase enum value.
function normalizeAttendanceStatus(value, fallback = null) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  return String(value).trim().toLowerCase().replace(/\s+/g, "_");
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeStatus(value, fallback = "active") {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  return String(value).trim().toLowerCase().replace(/\s+/g, "_");
}

// `is_active` = still employed (on leave is still employed; inactive/terminated are not).
function isEmployedStatus(status) {
  return status === "active" || status === "on_leave";
}

function normalizeEmploymentType(value, fallback = "full_time") {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  return String(value).trim().toLowerCase().replace(/\s+/g, "_");
}

// ---------------------------------------------------------------------------
// Leave helpers (shared by the /api/hr/leave routes below)
// ---------------------------------------------------------------------------
const LEAVE_TYPES = ["casual", "sick", "earned", "unpaid", "other"];
const PAID_LEAVE_TYPES = ["casual", "sick", "earned"];
const LEAVE_STATUSES = ["pending", "approved", "rejected", "cancelled"];

function inclusiveDays(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  return Math.round((end - start) / 86400000) + 1;
}

function optionalString(value, { max = 255, field = "value" } = {}) {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== "string") {
    return { error: `${field} must be a string` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { value: null };
  if (trimmed.length > max) {
    return { error: `${field} must be at most ${max} characters` };
  }
  return { value: trimmed };
}

function requiredString(value, { max = 100, field = "value" } = {}) {
  if (typeof value !== "string" || !value.trim()) {
    return { error: `${field} is required` };
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    return { error: `${field} must be at most ${max} characters` };
  }
  return { value: trimmed };
}

function validateEmail(value) {
  const parsed = optionalString(value, { max: 200, field: "email" });
  if (parsed.error) return parsed;
  if (parsed.value === null) return { value: null };
  if (!EMAIL_PATTERN.test(parsed.value)) {
    return { error: "Invalid email address" };
  }
  return { value: parsed.value.toLowerCase() };
}

function validatePhone(value) {
  const parsed = optionalString(value, { max: 20, field: "phone" });
  if (parsed.error) return parsed;
  if (parsed.value === null) return { value: null };
  const digits = parsed.value.replace(/\D/g, "");
  if (!/^[+()\-\s.\d]+$/.test(parsed.value) || digits.length < 7 || digits.length > 15) {
    return { error: "Phone must contain 7-15 digits and valid phone characters" };
  }
  return { value: parsed.value };
}

function validateDate(value, { field = "joiningDate", fallback = null } = {}) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return { value: fallback };
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { error: `${field} must use YYYY-MM-DD format` };
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return { error: `Invalid ${field}` };
  }
  return { value };
}

// Strict timestamp validation. Requires ISO-8601 `YYYY-MM-DD[T ]HH:mm...`;
// rejects empty-but-present values and ambiguous strings like "08:00 AM".
function validateTimestamp(value, { field = "timestamp" } = {}) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return { value: null };
  }
  if (typeof value !== "string") {
    return { error: `${field} must be a valid timestamp` };
  }
  const trimmed = value.trim();
  // Must begin with a calendar date and contain a time; rejects "08:00 AM".
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed)) {
    return { error: `${field} must be a valid ISO timestamp` };
  }
  if (Number.isNaN(new Date(trimmed).getTime())) {
    return { error: `${field} must be a valid timestamp` };
  }
  return { value: trimmed };
}

// Timestamps ordering helper (nulls allowed).
function timestampOrderError(checkIn, checkOut) {
  if (checkIn && checkOut && new Date(checkOut).getTime() < new Date(checkIn).getTime()) {
    return "check_out cannot be before check_in";
  }
  return null;
}

function validateSalary({ salaryPaise, salary }) {
  if (salaryPaise !== undefined && salaryPaise !== null && salaryPaise !== "") {
    const paise = Number(salaryPaise);
    if (!Number.isSafeInteger(paise) || paise < 0) {
      return { error: "salaryPaise must be a non-negative integer" };
    }
    return { paise, salary: paise / 100 };
  }
  if (salary !== undefined && salary !== null && salary !== "") {
    const amount = Number(salary);
    if (!Number.isFinite(amount) || amount < 0) {
      return { error: "salary must be a non-negative number" };
    }
    const paise = Math.round(amount * 100);
    return { paise, salary: paise / 100 };
  }
  return { paise: 0, salary: 0 };
}

function generateEmployeeNumber() {
  return `EMP-${crypto.randomUUID().split("-")[0].toUpperCase()}`;
}

function validateEmployeeNumber(value) {
  return requiredString(value, { max: 50, field: "employeeNumber" });
}

function staffSelectColumns() {
  return `id, staff_id, employee_number, first_name, last_name, email, phone,
          department, designation, employment_type, joining_date,
          salary, salary_paise, status, is_active, created_at, updated_at`;
}

// pg returns DATE columns as local-midnight Date objects; JSON serialization can
// shift them to the prior day in positive timezones. Normalise to YYYY-MM-DD.
function toDateOnly(value) {
  if (value === null || value === undefined || value === "") return null;

  if (typeof value === "string") {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return null;
    value = parsed;
  }

  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  return null;
}

function normalizeStaffRow(row) {
  if (!row) return row;
  return { ...row, joining_date: toDateOnly(row.joining_date) };
}

function normalizeLeaveRow(row) {
  if (!row) return row;
  const fromDate = toDateOnly(row.from_date);
  const toDate = toDateOnly(row.to_date);
  return {
    ...row,
    from_date: fromDate,
    to_date: toDate,
    // Backwards-compatible aliases for clients that still read start/end.
    start_date: fromDate,
    end_date: toDate,
  };
}

function respondUniqueViolation(error, res) {
  if (error.code !== "23505") return false;

  const constraint = error.constraint || "";
  let message = "A staff member with these details already exists.";

  if (constraint.includes("employee_number") || constraint.includes("staff_id")) {
    message = "Employee number already exists for this school";
  } else if (constraint.includes("email")) {
    message = "A staff member with this email already exists";
  }

  res.status(409).json({ success: false, message });
  return true;
}

// ---------------------------------------------------------------------------
// 1. STAFF DIRECTORY & CRUD
// ---------------------------------------------------------------------------

// GET /api/hr/staff or /api/hr
router.get(["/", "/staff"], requireRole(...STAFF_READ_ROLES), async (req, res, next) => {
  try {
    const rawStatus = req.query.status === undefined ? "all" : normalizeStatus(req.query.status);
    if (rawStatus !== "all" && !STAFF_STATUSES.includes(rawStatus)) {
      return res.status(400).json({ success: false, message: "Invalid status filter" });
    }

    const department = optionalString(req.query.department, {
      max: 100,
      field: "department",
    });
    if (department.error) {
      return res.status(400).json({ success: false, message: department.error });
    }

    const search = optionalString(req.query.search, { max: 100, field: "search" });
    if (search.error) {
      return res.status(400).json({ success: false, message: search.error });
    }

    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);

    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({ success: false, message: "page must be an integer >= 1" });
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ success: false, message: "limit must be an integer between 1 and 100" });
    }

    const offset = (page - 1) * limit;
    const conditions = ["tenant_id = $1"];
    const params = [req.tenantId];

    if (rawStatus !== "all") {
      params.push(rawStatus);
      conditions.push(`status = $${params.length}`);
    }

    if (department.value) {
      params.push(department.value);
      conditions.push(`department = $${params.length}`);
    }

    if (search.value) {
      params.push(`%${search.value}%`);
      const idx = params.length;
      conditions.push(`(
        first_name ILIKE $${idx} OR
        last_name ILIKE $${idx} OR
        employee_number ILIKE $${idx} OR
        staff_id ILIKE $${idx} OR
        email ILIKE $${idx} OR
        department ILIKE $${idx}
      )`);
    }

    const whereClause = conditions.join(" AND ");

    const listParams = [...params, limit, offset];
    const result = await pool.query(
      `SELECT ${staffSelectColumns()}
       FROM staff
       WHERE ${whereClause}
       ORDER BY first_name, last_name, id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams
    );

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM staff WHERE ${whereClause}`,
      params
    );

    const total = countResult.rows[0]?.total || 0;

    return res.json({
      success: true,
      data: result.rows.map(normalizeStaffRow),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/hr/staff or /api/hr
router.post(
  ["/", "/staff"],
  requireRole(...STAFF_WRITE_ROLES),
  async (req, res, next) => {
    try {
      const firstName = requiredString(req.body.firstName, {
        max: 100,
        field: "firstName",
      });
      if (firstName.error) {
        return res.status(400).json({ success: false, message: firstName.error });
      }

      const lastName = optionalString(req.body.lastName, {
        max: 100,
        field: "lastName",
      });
      if (lastName.error) {
        return res.status(400).json({ success: false, message: lastName.error });
      }

      const email = validateEmail(req.body.email);
      if (email.error) {
        return res.status(400).json({ success: false, message: email.error });
      }

      const phone = validatePhone(req.body.phone);
      if (phone.error) {
        return res.status(400).json({ success: false, message: phone.error });
      }

      const department = optionalString(req.body.department, {
        max: 100,
        field: "department",
      });
      if (department.error) {
        return res.status(400).json({ success: false, message: department.error });
      }

      const designation = optionalString(req.body.designation, {
        max: 100,
        field: "designation",
      });
      if (designation.error) {
        return res.status(400).json({ success: false, message: designation.error });
      }

      const status = normalizeStatus(req.body.status);
      if (!STAFF_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Status must be active, inactive, on_leave, or terminated",
        });
      }

      const employmentType = normalizeEmploymentType(req.body.employmentType);
      if (!EMPLOYMENT_TYPES.includes(employmentType)) {
        return res.status(400).json({ success: false, message: "Invalid employmentType" });
      }

      const joiningDate = validateDate(req.body.joiningDate, {
        fallback: new Date().toISOString().slice(0, 10),
      });
      if (joiningDate.error) {
        return res.status(400).json({ success: false, message: joiningDate.error });
      }

      const salary = validateSalary({
        salaryPaise: req.body.salaryPaise,
        salary: req.body.salary,
      });
      if (salary.error) {
        return res.status(400).json({ success: false, message: salary.error });
      }

      const suppliedEmployeeNumber = req.body.employeeNumber ?? req.body.employeeCode;
      let employeeNumber;
      if (suppliedEmployeeNumber !== undefined && suppliedEmployeeNumber !== null && suppliedEmployeeNumber !== "") {
        const parsed = validateEmployeeNumber(suppliedEmployeeNumber);
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        employeeNumber = parsed.value;
      } else {
        employeeNumber = generateEmployeeNumber();
      }

      const result = await pool.query(
        `INSERT INTO staff (
           tenant_id, staff_id, employee_number, first_name, last_name, email, phone,
           department, designation, employment_type, joining_date,
           salary, salary_paise, status, is_active
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14, $15
         )
         RETURNING *`,
        [
          req.tenantId,
          employeeNumber,
          employeeNumber,
          firstName.value,
          lastName.value,
          email.value,
          phone.value,
          department.value,
          designation.value,
          employmentType,
          joiningDate.value,
          salary.salary,
          salary.paise,
          status,
          isEmployedStatus(status),
        ]
      );

      const staff = normalizeStaffRow(result.rows[0]);

      await logAudit(req, {
        action: "CREATE",
        entityType: "staff",
        entityId: staff.id,
        details: {
          employeeNumber: staff.employee_number,
          name: `${staff.first_name} ${staff.last_name || ""}`.trim(),
          department: staff.department,
          designation: staff.designation,
          status: staff.status,
        },
      });

      return res.status(201).json({
        success: true,
        message: "Staff member created successfully",
        data: staff,
        staff,
      });
    } catch (error) {
      if (respondUniqueViolation(error, res)) return;
      next(error);
    }
  }
);

// GET /api/hr/staff/:id (and legacy /api/hr/:id â€” registered at the bottom)
const getStaffById = async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: "Invalid staff ID." });
  }

  try {
    const result = await pool.query(
      `SELECT ${staffSelectColumns()}
       FROM staff
       WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Staff not found." });
    }
    const staff = normalizeStaffRow(result.rows[0]);
    return res.json({ success: true, data: staff, staff });
  } catch (error) {
    next(error);
  }
};

router.get("/staff/:id", requireRole(...STAFF_READ_ROLES), getStaffById);

// PUT /api/hr/staff/:id or /api/staff/:id
router.put(
  ["/staff/:id", "/:id"],
  requireRole(...STAFF_WRITE_ROLES),
  async (req, res, next) => {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: "Invalid staff ID." });
    }

    try {
      const updates = [];
      const values = [];
      const push = (column, value) => {
        values.push(value);
        updates.push(`${column} = $${values.length}`);
      };

      if ("firstName" in req.body) {
        const parsed = requiredString(req.body.firstName, {
          max: 100,
          field: "firstName",
        });
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("first_name", parsed.value);
      }

      if ("lastName" in req.body) {
        const parsed = optionalString(req.body.lastName, {
          max: 100,
          field: "lastName",
        });
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("last_name", parsed.value);
      }

      if ("email" in req.body) {
        const parsed = validateEmail(req.body.email);
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("email", parsed.value);
      }

      if ("phone" in req.body) {
        const parsed = validatePhone(req.body.phone);
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("phone", parsed.value);
      }

      if ("department" in req.body) {
        const parsed = optionalString(req.body.department, {
          max: 100,
          field: "department",
        });
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("department", parsed.value);
      }

      if ("designation" in req.body) {
        const parsed = optionalString(req.body.designation, {
          max: 100,
          field: "designation",
        });
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("designation", parsed.value);
      }

      if ("employmentType" in req.body) {
        const employmentType = normalizeEmploymentType(req.body.employmentType, null);
        if (!EMPLOYMENT_TYPES.includes(employmentType)) {
          return res.status(400).json({ success: false, message: "Invalid employmentType" });
        }
        push("employment_type", employmentType);
      }

      if ("joiningDate" in req.body) {
        const parsed = validateDate(req.body.joiningDate);
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("joining_date", parsed.value);
      }

      if ("salaryPaise" in req.body || "salary" in req.body) {
        const parsed = validateSalary({
          salaryPaise: req.body.salaryPaise,
          salary: req.body.salary,
        });
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        push("salary_paise", parsed.paise);
        push("salary", parsed.salary);
      }

      if ("status" in req.body) {
        const status = normalizeStatus(req.body.status, null);
        if (!STAFF_STATUSES.includes(status)) {
          return res.status(400).json({
            success: false,
            message: "Status must be active, inactive, on_leave, or terminated",
          });
        }
        push("status", status);
        push("is_active", isEmployedStatus(status));
      }

      const employeeNumberField = req.body.employeeNumber ?? req.body.employeeCode;
      if (employeeNumberField !== undefined) {
        const parsed = validateEmployeeNumber(employeeNumberField);
        if (parsed.error) {
          return res.status(400).json({ success: false, message: parsed.error });
        }
        // Keep the legacy staff_id code aligned with the employee number.
        push("employee_number", parsed.value);
        push("staff_id", parsed.value);
      }

      if (updates.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Provide at least one valid field to update",
        });
      }

      values.push(id, req.tenantId);
      const result = await pool.query(
        `UPDATE staff
         SET ${updates.join(", ")}, updated_at = NOW()
         WHERE id = $${values.length - 1} AND tenant_id = $${values.length}
         RETURNING *`,
        values
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ success: false, message: "Staff not found." });
      }

      const staff = normalizeStaffRow(result.rows[0]);

      await logAudit(req, {
        action: "UPDATE",
        entityType: "staff",
        entityId: staff.id,
        details: {
          changes: Object.keys(req.body).filter((key) =>
            [
              "firstName",
              "lastName",
              "email",
              "phone",
              "department",
              "designation",
              "employmentType",
              "joiningDate",
              "salary",
              "salaryPaise",
              "status",
              "employeeNumber",
              "employeeCode",
            ].includes(key)
          ),
        },
      });

      return res.json({
        success: true,
        message: "Staff updated successfully.",
        data: staff,
        staff,
      });
    } catch (error) {
      if (respondUniqueViolation(error, res)) return;
      next(error);
    }
  }
);

// DELETE /api/hr/staff/:id â€” soft delete (retain payroll/leave history)
router.delete(
  ["/staff/:id", "/:id"],
  requireRole(...STAFF_DELETE_ROLES),
  async (req, res, next) => {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: "Invalid staff ID." });
    }

    try {
      const result = await pool.query(
        `UPDATE staff
         SET status = 'inactive', is_active = FALSE, updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, employee_number, first_name, last_name, status, is_active`,
        [id, req.tenantId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ success: false, message: "Staff not found." });
      }

      await logAudit(req, {
        action: "DELETE",
        entityType: "staff",
        entityId: id,
        details: {
          employeeNumber: result.rows[0].employee_number,
          name: `${result.rows[0].first_name} ${result.rows[0].last_name || ""}`.trim(),
          softDelete: true,
        },
      });

      return res.json({
        success: true,
        message: "Staff marked as inactive.",
        data: result.rows[0],
      });
    } catch (error) {
      next(error);
    }
  }
);

// ---------------------------------------------------------------------------
// 2. LEAVE MANAGEMENT
// ---------------------------------------------------------------------------

// GET /api/hr/leave (registered before /:id so it is not shadowed)
router.get("/leave", requireRole(...STAFF_READ_ROLES), async (req, res, next) => {
  try {
    const { status, staffId } = req.query;

    if (status && !LEAVE_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid leave status filter" });
    }
    if (staffId && !isValidId(staffId)) {
      return res.status(400).json({ success: false, message: "Invalid staff ID." });
    }

    let query = `
      SELECT lr.*, s.first_name, s.last_name, s.employee_number, s.department
      FROM staff_leave_requests lr
      JOIN staff s ON s.id = lr.staff_id AND s.tenant_id = lr.tenant_id
      WHERE lr.tenant_id = $1
    `;
    const params = [req.tenantId];

    if (status) {
      query += ` AND lr.status = $${params.length + 1}`;
      params.push(status);
    }
    if (staffId) {
      query += ` AND lr.staff_id = $${params.length + 1}`;
      params.push(staffId);
    }

    query += " ORDER BY lr.created_at DESC";

    const result = await pool.query(query, params);
    res.json({
      success: true,
      count: result.rowCount,
      data: result.rows.map(normalizeLeaveRow),
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/hr/leave
router.post("/leave", requireRole(...STAFF_READ_ROLES), async (req, res, next) => {
  try {
    // Accept both canonical (fromDate/toDate) and legacy (startDate/endDate) names.
    const fromDate = req.body.fromDate ?? req.body.startDate;
    const toDate = req.body.toDate ?? req.body.endDate;
    const leaveType =
      typeof req.body.leaveType === "string"
        ? req.body.leaveType.trim().toLowerCase()
        : req.body.leaveType;
    const reason =
      typeof req.body.reason === "string" ? req.body.reason.trim() : req.body.reason;

    const parsedFrom = validateDate(fromDate, { field: "fromDate" });
    if (parsedFrom.error || !parsedFrom.value) {
      return res.status(400).json({
        success: false,
        message: parsedFrom.error || "fromDate and toDate are required.",
      });
    }

    const parsedTo = validateDate(toDate, { field: "toDate" });
    if (parsedTo.error || !parsedTo.value) {
      return res.status(400).json({
        success: false,
        message: parsedTo.error || "fromDate and toDate are required.",
      });
    }

    if (parsedTo.value < parsedFrom.value) {
      return res.status(400).json({
        success: false,
        message: "toDate cannot be before fromDate",
      });
    }

    if (!LEAVE_TYPES.includes(leaveType)) {
      return res.status(400).json({
        success: false,
        message: `leaveType must be one of: ${LEAVE_TYPES.join(", ")}`,
      });
    }

    if (typeof reason !== "string" || !reason || reason.length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Reason is required and must not exceed 2000 characters",
      });
    }

    const staffId = req.body.staffId;
    if (!isValidId(staffId)) {
      return res.status(400).json({
        success: false,
        message: "A valid staffId is required",
      });
    }

    const staffRes = await pool.query(
      `SELECT id, status FROM staff WHERE id = $1 AND tenant_id = $2`,
      [staffId, req.tenantId]
    );

    if (staffRes.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Staff member not found",
      });
    }

    if (String(staffRes.rows[0].status || "").toLowerCase() === "terminated") {
      return res.status(409).json({
        success: false,
        message: "Terminated staff cannot submit leave requests",
      });
    }

    const overlap = await pool.query(
      `SELECT id
       FROM staff_leave_requests
       WHERE tenant_id = $1
         AND staff_id = $2
         AND status IN ('pending', 'approved')
         AND from_date <= $4::date
         AND to_date >= $3::date
       LIMIT 1`,
      [req.tenantId, staffId, parsedFrom.value, parsedTo.value]
    );

    if (overlap.rowCount > 0) {
      return res.status(409).json({
        success: false,
        message:
          "This request overlaps an existing pending or approved leave request",
      });
    }

    const days = inclusiveDays(parsedFrom.value, parsedTo.value);

    const result = await pool.query(
      `INSERT INTO staff_leave_requests (
         tenant_id, staff_id, leave_type, from_date, to_date, days_count, reason, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
       RETURNING *`,
      [
        req.tenantId,
        staffId,
        leaveType,
        parsedFrom.value,
        parsedTo.value,
        days,
        reason,
      ]
    );

    await logAudit(req, {
      action: "CREATE",
      entityType: "staff_leave_request",
      entityId: result.rows[0].id,
      details: {
        staffId,
        leaveType,
        fromDate: parsedFrom.value,
        toDate: parsedTo.value,
      },
    });

    res.status(201).json({
      success: true,
      message: "Leave request submitted.",
      data: normalizeLeaveRow(result.rows[0]),
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/hr/leave/:id/approve
router.put(
  "/leave/:id/approve",
  requireRole(...STAFF_WRITE_ROLES),
  async (req, res, next) => {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: "Invalid leave ID." });
    }

    const reviewComment = req.body?.reviewComment;
    if (
      reviewComment !== undefined &&
      (typeof reviewComment !== "string" || reviewComment.length > 2000)
    ) {
      return res.status(400).json({
        success: false,
        message: "reviewComment must be a string of at most 2000 characters",
      });
    }

    const client = await pool.connect();
    let inTransaction = false;

    try {
      await client.query("BEGIN");
      inTransaction = true;

      const requestResult = await client.query(
        `SELECT *
         FROM staff_leave_requests
         WHERE id = $1 AND tenant_id = $2
         FOR UPDATE`,
        [id, req.tenantId]
      );

      if (requestResult.rowCount === 0) {
        await client.query("ROLLBACK");
        inTransaction = false;
        return res.status(404).json({ success: false, message: "Leave request not found." });
      }

      const leave = requestResult.rows[0];

      if (leave.status !== "pending") {
        await client.query("ROLLBACK");
        inTransaction = false;
        return res.status(409).json({
          success: false,
          message: "Only pending leave requests can be approved",
        });
      }

      const startDate = toDateOnly(leave.from_date);
      const endDate = toDateOnly(leave.to_date);
      const leaveType = String(leave.leave_type || "").toLowerCase();

      if (PAID_LEAVE_TYPES.includes(leaveType)) {
        const firstYear = Number(startDate.slice(0, 4));
        const lastYear = Number(endDate.slice(0, 4));

        for (let year = firstYear; year <= lastYear; year++) {
          const yearStart = `${year}-01-01`;
          const yearEnd = `${year}-12-31`;
          const segmentStart = startDate > yearStart ? startDate : yearStart;
          const segmentEnd = endDate < yearEnd ? endDate : yearEnd;
          const days = inclusiveDays(segmentStart, segmentEnd);

          const balanceResult = await client.query(
            `SELECT *
             FROM staff_leave_balances
             WHERE tenant_id = $1
               AND staff_id = $2
               AND leave_year = $3
               AND leave_type = $4
             FOR UPDATE`,
            [req.tenantId, leave.staff_id, year, leaveType]
          );

          if (balanceResult.rowCount === 0) {
            await client.query("ROLLBACK");
            inTransaction = false;
            return res.status(409).json({
              success: false,
              message: `No ${leaveType} allowance is configured for ${year}`,
            });
          }

          const balance = balanceResult.rows[0];
          const remaining =
            Number(balance.allocated_days) - Number(balance.used_days);

          if (remaining < days) {
            await client.query("ROLLBACK");
            inTransaction = false;
            return res.status(409).json({
              success: false,
              message: `Insufficient ${leaveType} leave balance for ${year}`,
              remainingDays: remaining,
              requestedDays: days,
            });
          }

          const updatedBalance = await client.query(
            `UPDATE staff_leave_balances
             SET used_days = used_days + $1,
                 updated_at = NOW()
             WHERE id = $2
               AND used_days + $1 <= allocated_days
             RETURNING id`,
            [days, balance.id]
          );

          if (updatedBalance.rowCount === 0) {
            throw new Error("Leave balance changed during approval");
          }
        }
      }

      const result = await client.query(
        `UPDATE staff_leave_requests
         SET status = 'approved',
             approved_by = $1,
             approved_at = NOW(),
             reviewed_by = $1,
             reviewed_at = NOW(),
             review_comment = $2,
             updated_at = NOW()
         WHERE id = $3 AND tenant_id = $4
         RETURNING *`,
        [req.user.id, reviewComment?.trim() || null, id, req.tenantId]
      );

      // GAP-14: auto-mark attendance 'excused' for approved leave days (up to today).
      try {
        await client.query(
          `INSERT INTO staff_attendance (tenant_id, staff_id, date, status, marked_by)
           SELECT $1, $2, gs::date, 'excused', $4
           FROM generate_series($3::date, $5::date, interval '1 day') gs
           WHERE gs::date <= CURRENT_DATE
           ON CONFLICT (staff_id, date)
           DO UPDATE SET status = 'excused', marked_by = EXCLUDED.marked_by`,
          [req.tenantId, leave.staff_id, startDate, req.user.id, endDate]
        );
      } catch { /* attendance table optional; ignore */ }

      await client.query("COMMIT");
      inTransaction = false;

      await logAudit(req, {
        action: "APPROVE",
        entityType: "staff_leave_request",
        entityId: id,
        details: {
          staffId: leave.staff_id,
          leaveType,
          fromDate: startDate,
          toDate: endDate,
          reviewComment: reviewComment?.trim() || null,
        },
      });

      res.json({
        success: true,
        message: "Leave request approved.",
        data: normalizeLeaveRow(result.rows[0]),
      });
    } catch (error) {
      if (inTransaction) {
        await client.query("ROLLBACK");
      }
      next(error);
    } finally {
      client.release();
    }
  }
);

// PUT /api/hr/leave/:id/reject
router.put(
  "/leave/:id/reject",
  requireRole(...STAFF_WRITE_ROLES),
  async (req, res, next) => {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: "Invalid leave ID." });
    }

    const comment = req.body?.reviewComment ?? req.body?.reason;
    if (
      comment !== undefined &&
      (typeof comment !== "string" || comment.length > 2000)
    ) {
      return res.status(400).json({
        success: false,
        message: "reviewComment must be a string of at most 2000 characters",
      });
    }

    try {
      const result = await pool.query(
        `UPDATE staff_leave_requests
         SET status = 'rejected',
             rejection_reason = $1,
             review_comment = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             updated_at = NOW()
         WHERE id = $3
           AND tenant_id = $4
           AND status = 'pending'
         RETURNING *`,
        [comment?.trim() || null, req.user.id, id, req.tenantId]
      );

      if (result.rowCount === 0) {
        return res.status(409).json({
          success: false,
          message: "Pending leave request not found or already processed",
        });
      }

      await logAudit(req, {
        action: "REJECT",
        entityType: "staff_leave_request",
        entityId: id,
        details: {
          staffId: result.rows[0].staff_id,
          leaveType: result.rows[0].leave_type,
          reviewComment: comment?.trim() || null,
        },
      });

      res.json({
        success: true,
        message: "Leave request rejected.",
        data: normalizeLeaveRow(result.rows[0]),
      });
    } catch (error) {
      next(error);
    }
  }
);

// ---------------------------------------------------------------------------
// 3. STAFF ATTENDANCE
// ---------------------------------------------------------------------------

// GET /api/hr/attendance (registered before /:id so it is not shadowed)
// Returns active staff LEFT JOINed with staff_attendance for the selected date.
// Unmarked staff have has_attendance=false; NOTHING is fabricated.
router.get("/attendance", requireRole(...STAFF_READ_ROLES), async (req, res, next) => {
  const rawDate = req.query.date === undefined || req.query.date === null || req.query.date === ""
    ? new Date().toISOString().slice(0, 10)
    : req.query.date;

  const parsedDate = validateDate(rawDate, { field: "date" });
  if (parsedDate.error) {
    return res.status(400).json({ success: false, message: "date must use YYYY-MM-DD format" });
  }
  const date = parsedDate.value;

  try {
    const result = await pool.query(
      `SELECT s.id AS staff_id, s.employee_number, s.first_name, s.last_name,
              s.department, s.designation, s.status AS staff_status,
              sa.id, sa.id AS attendance_id, sa.tenant_id,
              to_char(sa.date, 'YYYY-MM-DD') AS attendance_date, sa.status AS status,
              sa.check_in, sa.check_out, sa.remarks, sa.marked_by,
              sa.created_at, sa.updated_at,
              (sa.id IS NOT NULL) AS has_attendance
       FROM staff s
       LEFT JOIN staff_attendance sa
         ON sa.staff_id = s.id
        AND sa.tenant_id = $1
        AND sa.date = $2::date
       WHERE s.tenant_id = $1 AND s.status = 'active'
       ORDER BY s.department, s.first_name, s.id`,
      [req.tenantId, date]
    );
    const recordedCount = result.rows.reduce(
      (n, r) => n + (r.has_attendance ? 1 : 0),
      0
    );
    res.json({
      success: true,
      date,
      count: result.rowCount,
      recordedCount,
      data: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/hr/attendance/mark (registered before /attendance/:id)
// Bulk upsert attendance for a date. Body:
//   { "date": "YYYY-MM-DD",
//     "records": [ { "staffId": uuid, "status": "present|absent|late|half_day|excused",
//                    "checkIn"?: iso, "checkOut"?: iso, "notes"?: string } ] }
router.post("/attendance/mark", attendanceWriteLimiter, requireRole(...ATTENDANCE_WRITE_ROLES), async (req, res, next) => {
  const body = req.body || {};

  const rawDate = body.date === undefined || body.date === null || body.date === ""
    ? new Date().toISOString().slice(0, 10)
    : body.date;
  const parsedDate = validateDate(rawDate, { field: "date" });
  if (parsedDate.error) {
    return res.status(400).json({ success: false, message: "date must use YYYY-MM-DD format" });
  }
  const date = parsedDate.value;

  // GAP-07: no future-dated attendance.
  const today = new Date().toISOString().slice(0, 10);
  if (date > today) {
    return res.status(400).json({ success: false, message: "Cannot mark attendance for a future date" });
  }

  const records = body.records;
  if (!Array.isArray(records) || records.length === 0) {
    return res.status(400).json({ success: false, message: "records must be a non-empty array" });
  }
  if (records.length > 500) {
    return res.status(400).json({ success: false, message: "records must contain at most 500 entries" });
  }

  // Validate every row before touching the database.
  const normalized = [];
  for (let i = 0; i < records.length; i += 1) {
    const r = records[i] || {};
    const prefix = `records[${i}]`;

    const staffId = r.staffId ?? r.staff_id;
    if (!isValidId(staffId)) {
      return res.status(400).json({ success: false, message: `${prefix}.staffId is invalid` });
    }

    const status = normalizeAttendanceStatus(r.status, "present");
    if (!ATTENDANCE_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `${prefix}.status must be one of ${ATTENDANCE_STATUSES.join(", ")}`,
      });
    }

    const checkIn = validateTimestamp(r.checkIn ?? r.check_in, { field: `${prefix}.checkIn` });
    if (checkIn.error) return res.status(400).json({ success: false, message: checkIn.error });

    const checkOut = validateTimestamp(r.checkOut ?? r.check_out, { field: `${prefix}.checkOut` });
    if (checkOut.error) return res.status(400).json({ success: false, message: checkOut.error });

    // Check-in/check-out semantics derived from status.
    const nonAttended = status === "absent" || status === "excused";
    let effectiveCheckIn = checkIn.value;
    let effectiveCheckOut = checkOut.value;
    if (nonAttended) {
      effectiveCheckIn = null;
      effectiveCheckOut = null;
    } else if (!effectiveCheckIn) {
      // Default attendance check-in to 08:00 on the selected date.
      effectiveCheckIn = `${date}T08:00:00`;
    }

    const orderErr = timestampOrderError(effectiveCheckIn, effectiveCheckOut);
    if (orderErr) return res.status(400).json({ success: false, message: orderErr });

    const remarks = optionalString(r.notes ?? r.remarks, { max: 1000, field: `${prefix}.notes` });
    if (remarks.error) return res.status(400).json({ success: false, message: remarks.error });

    normalized.push({
      staffId: String(staffId).trim(),
      status,
      checkIn: effectiveCheckIn,
      checkOut: effectiveCheckOut,
      remarks: remarks.value,
    });
  }

  // Reject duplicate staffIds inside the payload (would clobber each other).
  const seen = new Set();
  for (const n of normalized) {
    if (seen.has(n.staffId)) {
      return res.status(400).json({ success: false, message: `duplicate staffId in records: ${n.staffId}` });
    }
    seen.add(n.staffId);
  }

  const markedBy = req.user?.id ? String(req.user.id) : null;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Validate each staff member belongs to this tenant and is not removed.
    for (const n of normalized) {
      const staffRes = await client.query(
        `SELECT id, status, user_id, to_char(joining_date, 'YYYY-MM-DD') AS joining_date FROM staff
         WHERE id = $1 AND tenant_id = $2`,
        [n.staffId, req.tenantId]
      );
      if (staffRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, message: `Staff member not found: ${n.staffId}` });
      }
      const staff = staffRes.rows[0];
      if (["inactive", "terminated"].includes(staff.status)) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          success: false,
          message: `Cannot mark attendance for ${staff.status} staff member: ${n.staffId}`,
        });
      }
      // GAP-10: no attendance before joining date.
      if (staff.joining_date) {
        const joinIso = String(staff.joining_date).slice(0, 10);
        if (date < joinIso) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            success: false,
            message: `Cannot mark attendance before joining date (${joinIso}) for staff member: ${n.staffId}`,
          });
        }
      }
      // GAP-07: block marking attendance on a declared holiday (non-working day).
      const holiday = await client.query(
        `SELECT 1 FROM school_calendar
         WHERE tenant_id = $1 AND holiday_date = $2::date AND is_working_day = FALSE LIMIT 1`,
        [req.tenantId, date]
      );
      if (holiday.rowCount > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, message: `Cannot mark attendance on a holiday: ${date}` });
      }
      // GAP-14: block marking present/late/half-day while staff has approved leave on this date.
      // GAP-14: absence notification (best-effort; never blocks attendance).
      // (stored on `staff` later in the upsert loop; we notify after upsert.)

      if (["present", "late", "half_day"].includes(n.status)) {
        const leave = await client.query(
          `SELECT 1 FROM staff_leave_requests
           WHERE tenant_id = $1 AND staff_id = $2 AND status = 'approved'
             AND from_date <= $3::date AND to_date >= $3::date LIMIT 1`,
          [req.tenantId, n.staffId, date]
        );
        if (leave.rowCount > 0) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            success: false,
            message: `Cannot mark ${n.status} on ${date}: staff member has approved leave`,
          });
        }
      }
    }

    const saved = [];
    for (const n of normalized) {
      const res2 = await client.query(
        `INSERT INTO staff_attendance (
           tenant_id, staff_id, date, status, check_in, check_out, remarks, marked_by
         )
         VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
         ON CONFLICT (staff_id, date)
         DO UPDATE SET
           status = EXCLUDED.status,
           check_in = EXCLUDED.check_in,
           check_out = EXCLUDED.check_out,
           remarks = EXCLUDED.remarks,
           marked_by = EXCLUDED.marked_by,
           tenant_id = EXCLUDED.tenant_id
         RETURNING id, tenant_id, staff_id, date, check_in, check_out, status::text AS status, biometric_id, remarks, marked_by, created_at, updated_at, to_char(date, 'YYYY-MM-DD') AS attendance_date`,
        [req.tenantId, n.staffId, date, n.status, n.checkIn, n.checkOut, n.remarks, markedBy]
      );
      saved.push(res2.rows[0]);

      // GAP-14: notify staff on absence / half-day (best-effort; never blocks).
      if (n.status === "absent" || n.status === "half_day") {
        try {
          const staffUser = await client.query(
            `SELECT user_id FROM staff WHERE id = $1 AND tenant_id = $2`,
            [n.staffId, req.tenantId]
          );
          await client.query(
            `INSERT INTO notifications (tenant_id, user_id, title, body, type, is_read, action_url)
             VALUES ($1, $2, $3, $4, 'attendance', FALSE, '/hr/attendance')`,
            [
              req.tenantId,
              staffUser.rows[0]?.user_id || null,
              `Attendance: ${n.status === "absent" ? "Absent" : "Half Day"} on ${date}`,
              `You were marked ${n.status === "absent" ? "absent" : "half day"} for ${date}.`,
            ]
          );
        } catch { /* notifications table may not exist; ignore */ }
      }
    }

    await client.query("COMMIT");

    await logAudit(req, {
      action: "UPSERT",
      entityType: "staff_attendance",
      entityId: null,
      details: {
        date,
        count: saved.length,
        staffIds: normalized.map((n) => n.staffId),
      },
    });

    res.status(201).json({
      success: true,
      message: `Attendance saved for ${saved.length} staff member(s).`,
      date,
      data: saved,
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch (e) { /* ignore */ }
    next(error);
  } finally {
    client.release();
  }
});

// PATCH /api/hr/attendance/:id â€” update a single attendance record (tenant-scoped).
// POST /api/hr/attendance/biometric — device punch ingestion (GAP-14).
router.post("/attendance/biometric", attendanceWriteLimiter, requireRole(...ATTENDANCE_WRITE_ROLES), async (req, res, next) => {
  try {
    const body = req.body || {};
    const staffId = body.staffId ?? body.staff_id;
    const biometricId = body.biometricId ?? body.biometric_id;
    const timestamp = body.timestamp ?? body.time ?? new Date().toISOString();
    const direction = String(body.direction ?? body.type ?? "in").toLowerCase();

    const parsedTs = validateTimestamp(timestamp, { field: "timestamp" });
    if (parsedTs.error) return res.status(400).json({ success: false, message: parsedTs.error });

    const when = new Date(parsedTs.value);
    const date = when.toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    if (date > today) return res.status(400).json({ success: false, message: "Cannot record a future punch" });

    let staffRow;
    if (staffId && isValidId(staffId)) {
      const r = await pool.query(`SELECT id, status FROM staff WHERE id = $1 AND tenant_id = $2`, [String(staffId).trim(), req.tenantId]);
      staffRow = r.rows[0];
    } else if (biometricId) {
      const r = await pool.query(`SELECT id, status FROM staff WHERE tenant_id = $1 AND employee_number = $2`, [req.tenantId, String(biometricId).trim()]);
      staffRow = r.rows[0];
    }
    if (!staffRow) return res.status(404).json({ success: false, message: "Staff member not found for biometric punch" });
    if (["inactive", "terminated"].includes(staffRow.status)) return res.status(409).json({ success: false, message: `Cannot record punch for ${staffRow.status} staff member` });

    const isOut = direction === "out" || direction === "checkout" || direction === "check_out";
    const isoTs = when.toISOString();
    const markedBy = req.user?.id ? String(req.user.id) : null;

    const result = await pool.query(
      `INSERT INTO staff_attendance (tenant_id, staff_id, date, status, check_in, check_out, biometric_id, marked_by)
       VALUES ($1, $2, $3::date, 'present', $4, $5, $6, $7)
       ON CONFLICT (staff_id, date)
       DO UPDATE SET
         status = 'present',
         check_in = COALESCE(staff_attendance.check_in, EXCLUDED.check_in),
         check_out = CASE WHEN $8::boolean THEN EXCLUDED.check_out ELSE staff_attendance.check_out END,
         biometric_id = COALESCE(EXCLUDED.biometric_id, staff_attendance.biometric_id),
         marked_by = EXCLUDED.marked_by
       RETURNING *, to_char(date, 'YYYY-MM-DD') AS attendance_date`,
      [req.tenantId, staffRow.id, date, isOut ? null : isoTs, isOut ? isoTs : null, biometricId ? String(biometricId).trim() : null, markedBy, isOut]
    );

    res.status(201).json({ success: true, message: "Biometric punch recorded.", data: result.rows[0] });
  } catch (error) { next(error); }
});

router.patch("/attendance/:id", attendanceWriteLimiter, requireRole(...ATTENDANCE_WRITE_ROLES), async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: "Invalid attendance ID." });
  }

  const body = req.body || {};
  try {
    const existing = await pool.query(
      `SELECT *, to_char(date, 'YYYY-MM-DD') AS date_iso
       FROM staff_attendance WHERE id = $1 AND tenant_id = $2`,
      [id, req.tenantId]
    );
    if (existing.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Attendance record not found." });
    }
    const current = existing.rows[0];

    const updates = [];
    const values = [];
    const push = (column, value) => {
      values.push(value);
      updates.push(`${column} = $${values.length}`);
    };

    const hasCheckInKey = "checkIn" in body || "check_in" in body;
    const hasCheckOutKey = "checkOut" in body || "check_out" in body;

    // 1. Status.
    let nextStatus = current.status;
    if ("status" in body) {
      const status = normalizeAttendanceStatus(body.status, null);
      if (!ATTENDANCE_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `status must be one of ${ATTENDANCE_STATUSES.join(", ")}`,
        });
      }
      nextStatus = status;
      push("status", status);
    }

    // 2. Explicit check-in / check-out overrides.
    let nextCheckIn = current.check_in;
    let nextCheckOut = current.check_out;

    if (hasCheckInKey) {
      const parsed = validateTimestamp(body.checkIn ?? body.check_in, { field: "checkIn" });
      if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
      nextCheckIn = parsed.value;
    }
    if (hasCheckOutKey) {
      const parsed = validateTimestamp(body.checkOut ?? body.check_out, { field: "checkOut" });
      if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
      nextCheckOut = parsed.value;
    }

    // 3. Status-driven defaults ONLY when status is changing or check keys are set,
    //    and no explicit check-in/out was supplied.
    const statusChanged = "status" in body;
    const nonAttended = nextStatus === "absent" || nextStatus === "excused";
    if (statusChanged || hasCheckInKey || hasCheckOutKey) {
      if (!hasCheckInKey && !hasCheckOutKey) {
        if (nonAttended) {
          nextCheckIn = null;
          nextCheckOut = null;
        } else if (!nextCheckIn) {
          nextCheckIn = `${current.date_iso}T08:00:00`;
        }
      } else if (nonAttended) {
        if (!hasCheckInKey) nextCheckIn = null;
        if (!hasCheckOutKey) nextCheckOut = null;
      }
    }

    // Apply check-in/out changes that differ from current persisted values.
    const curIn = current.check_in ? new Date(current.check_in).getTime() : null;
    const curOut = current.check_out ? new Date(current.check_out).getTime() : null;
    const newIn = nextCheckIn ? new Date(nextCheckIn).getTime() : null;
    const newOut = nextCheckOut ? new Date(nextCheckOut).getTime() : null;

    if (hasCheckInKey || curIn !== newIn) push("check_in", nextCheckIn);
    if (hasCheckOutKey || curOut !== newOut) push("check_out", nextCheckOut);

    // 4. Ordering.
    const orderErr = timestampOrderError(nextCheckIn, nextCheckOut);
    if (orderErr) return res.status(400).json({ success: false, message: orderErr });

    if ("notes" in body || "remarks" in body) {
      const parsed = optionalString(body.notes ?? body.remarks, { max: 1000, field: "notes" });
      if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
      push("remarks", parsed.value);
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: "Provide at least one valid field to update" });
    }

    push("marked_by", req.user?.id ? String(req.user.id) : null);

    values.push(id, req.tenantId);
    const result = await pool.query(
      `UPDATE staff_attendance
       SET ${updates.join(", ")}
       WHERE id = $${values.length - 1} AND tenant_id = $${values.length}
       RETURNING id, tenant_id, staff_id, date, check_in, check_out, status::text AS status, biometric_id, remarks, marked_by, created_at, updated_at, to_char(date, 'YYYY-MM-DD') AS attendance_date`,
      values
    );

    await logAudit(req, {
      action: "UPDATE",
      entityType: "staff_attendance",
      entityId: id,
      details: { changes: Object.keys(body).filter((k) =>
        ["status", "checkIn", "checkOut", "check_in", "check_out", "notes", "remarks"].includes(k)) },
    });

    res.json({ success: true, message: "Attendance updated.", data: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/hr/attendance/:id â€” remove a mark (admins only, audited).
router.delete("/attendance/:id", attendanceWriteLimiter, requireRole(...ATTENDANCE_DELETE_ROLES), async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: "Invalid attendance ID." });
  }
  try {
    const result = await pool.query(
      `DELETE FROM staff_attendance WHERE id = $1 AND tenant_id = $2 RETURNING *`,
      [id, req.tenantId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Attendance record not found." });
    }
    await logAudit(req, {
      action: "DELETE",
      entityType: "staff_attendance",
      entityId: id,
      details: { date: result.rows[0].date, staffId: result.rows[0].staff_id },
    });
    res.json({ success: true, message: "Attendance record removed.", data: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

// GET /api/hr/attendance/summary?date=YYYY-MM-DD â€” counts for a date.
router.get("/attendance/summary", requireRole(...STAFF_READ_ROLES), async (req, res, next) => {
  const rawDate = req.query.date === undefined || req.query.date === null || req.query.date === ""
    ? new Date().toISOString().slice(0, 10)
    : req.query.date;
  const parsedDate = validateDate(rawDate, { field: "date" });
  if (parsedDate.error) {
    return res.status(400).json({ success: false, message: "date must use YYYY-MM-DD format" });
  }
  try {
    const result = await pool.query(
      `SELECT sa.status::text AS status, COUNT(*)::int AS count
       FROM staff_attendance sa
       WHERE sa.tenant_id = $1 AND sa.date = $2::date
       GROUP BY sa.status`,
      [req.tenantId, parsedDate.value]
    );
    const summary = { present: 0, absent: 0, late: 0, half_day: 0, excused: 0 };
    for (const row of result.rows) {
      if (row.status in summary) summary[row.status] = row.count;
    }
    res.json({ success: true, date: parsedDate.value, summary });
  } catch (error) {
    next(error);
  }
});

// GET /api/hr/attendance/staff/:staffId?from=&to= â€” per-staff history.
router.get("/attendance/staff/:staffId", requireRole(...STAFF_READ_ROLES), async (req, res, next) => {
  const { staffId } = req.params;
  if (!isValidId(staffId)) {
    return res.status(400).json({ success: false, message: "Invalid staff ID." });
  }

  const fromRaw = req.query.from;
  const toRaw = req.query.to;
  let from = null;
  let to = null;
  if (fromRaw !== undefined && fromRaw !== null && fromRaw !== "") {
    const p = validateDate(fromRaw, { field: "from" });
    if (p.error) return res.status(400).json({ success: false, message: "from must use YYYY-MM-DD format" });
    from = p.value;
  }
  if (toRaw !== undefined && toRaw !== null && toRaw !== "") {
    const p = validateDate(toRaw, { field: "to" });
    if (p.error) return res.status(400).json({ success: false, message: "to must use YYYY-MM-DD format" });
    to = p.value;
  }
  if (from && to && new Date(to) < new Date(from)) {
    return res.status(400).json({ success: false, message: "to cannot be before from" });
  }

  try {
    const params = [req.tenantId, staffId];
    const conds = ["sa.tenant_id = $1", "sa.staff_id = $2"];
    if (from) { params.push(from); conds.push(`sa.date >= $${params.length}::date`); }
    if (to) { params.push(to); conds.push(`sa.date <= $${params.length}::date`); }

    const result = await pool.query(
      `SELECT sa.* FROM staff_attendance sa
       WHERE ${conds.join(" AND ")}
       ORDER BY sa.date DESC`,
      params
    );
    res.json({ success: true, staffId, count: result.rowCount, data: result.rows });
  } catch (error) {
    next(error);
  }
});

// GET /api/hr/:id (compatibility route â€” registered after /leave and /attendance
// so those static paths are not shadowed by the dynamic segment).
router.get("/:id", requireRole(...STAFF_READ_ROLES), getStaffById);

// Attach staff and leave sub-routers for modular compatibility
try {
  const staffRouter = require("../services/staffRouter");
  router.staffRouter = staffRouter;
} catch (e) {
  console.warn("Could not load staffRouter:", e.message);
}

try {
  const leaveRouter = require("../services/leaveRouter");
  router.leaveRouter = leaveRouter;
} catch (e) {
  console.warn("Could not load leaveRouter:", e.message);
}

module.exports = router;


