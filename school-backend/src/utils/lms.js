const pool = require("../config/db");

const managementRoles = ["super_admin", "school_admin", "admin", "teacher"];

function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function canManageAssignments(req) {
  return (req.user.roles || [req.user.role]).some((role) => managementRoles.includes(role));
}

function isStudent(req) {
  return (req.user.roles || [req.user.role]).includes("student");
}

function requireTenant(req, res) {
  const tenantId = req.user?.tenantId;
  if (!tenantId) res.status(401).json({ success: false, message: "Tenant authentication required." });
  return tenantId;
}

async function getStudentIdForUser(req) {
  const result = await pool.query(
    `SELECT s.id
     FROM students s
     JOIN users u ON u.tenant_id = s.tenant_id AND u.id = $2
     LEFT JOIN student_users su ON su.tenant_id = s.tenant_id AND su.user_id = u.id AND su.student_id = s.id
     WHERE s.tenant_id = $1 AND (su.id IS NOT NULL OR s.user_id = u.id OR LOWER(s.email) = LOWER(u.email))
     ORDER BY (su.id IS NOT NULL) DESC, (s.user_id IS NOT DISTINCT FROM u.id) DESC, s.id
     LIMIT 1`,
    [req.user.tenantId, req.user.id]
  );
  return result.rows[0]?.id || null;
}

// Fall back to the roster's class fields for students without a current enrollment.
// These fragments expect course/class/student aliases c, cm and s.
const currentEnrollment = `
  LEFT JOIN LATERAL (
    SELECT o.class_master_id, sc.name AS section, e.roll_number
    FROM student_enrollments e
    JOIN academic_years y ON y.id = e.academic_year_id AND y.tenant_id = e.tenant_id AND y.is_current
    JOIN class_year_offerings o ON o.id = e.class_offering_id AND o.tenant_id = e.tenant_id
    LEFT JOIN sections sc ON sc.id = o.section_id AND sc.tenant_id = e.tenant_id
    WHERE e.student_id = s.id AND e.tenant_id = s.tenant_id
      AND COALESCE(to_jsonb(e)->>'status', 'Active') = 'Active'
    ORDER BY e.enrolled_at DESC NULLS LAST, e.id
    LIMIT 1
  ) enrollment ON TRUE`;

const courseAudience = `
  s.tenant_id = c.tenant_id AND s.status = 'active' AND (
    c.class_master_id IS NULL
    OR COALESCE(enrollment.class_master_id, s.class_id) = c.class_master_id
    OR (enrollment.class_master_id IS NULL AND s.class_id IS NULL
        AND LOWER(TRIM(s.class_name)) = LOWER(TRIM(cm.name)))
  )`;

const courseJoins = `
  LEFT JOIN class_masters cm ON cm.tenant_id = c.tenant_id AND cm.id = c.class_master_id
  LEFT JOIN subjects subj ON subj.tenant_id = c.tenant_id AND subj.id = c.subject_id
  LEFT JOIN users teacher ON teacher.tenant_id = c.tenant_id AND teacher.id = c.teacher_id`;

const courseStudentFilter = `
  EXISTS (SELECT 1 FROM students s ${currentEnrollment} WHERE s.id = $3 AND ${courseAudience})`;

module.exports = {
  managementRoles, isUuid, canManageAssignments, isStudent, requireTenant, getStudentIdForUser,
  currentEnrollment, courseAudience, courseJoins, courseStudentFilter,
};
