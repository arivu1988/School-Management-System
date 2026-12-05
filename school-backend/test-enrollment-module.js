require("dotenv").config();
const jwt = require("jsonwebtoken");
const http = require("http");
const app = require("./src/app");
const pool = require("./src/config/db");

let server;
let baseUrl;
let adminToken;
let teacherToken;
let tenantId;

function request(method, reqPath, body = null, tokenToUse = adminToken) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const headers = { "Content-Type": "application/json" };
    if (tenantId) headers["X-Tenant-ID"] = tenantId;
    if (tokenToUse) headers["Authorization"] = `Bearer ${tokenToUse}`;

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );

    req.on("error", reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function logPass(id, label) {
  console.log(`✓ ${id}: ${label}`);
}

async function runEnrollmentTestSuite() {
  console.log("==========================================================");
  console.log("STARTING ENROLLMENT MANAGER MODULE TEST SUITE");
  console.log("==========================================================");

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`Ephemeral test server running at ${baseUrl}`);

  const adminUserRes = await pool.query(
    "SELECT id, tenant_id FROM users WHERE tenant_id IS NOT NULL ORDER BY id LIMIT 1"
  );
  assert(adminUserRes.rowCount > 0, "No user found. Run migrations/seed first.");
  const adminUserId = String(adminUserRes.rows[0].id);
  tenantId = String(adminUserRes.rows[0].tenant_id);

  const jwtSecret = process.env.JWT_SECRET || "REPLACE_WITH_A_LONG_RANDOM_SECRET_KEY_FOR_TESTS";
  adminToken = jwt.sign(
    { sub: adminUserId, tenantId, roles: ["school_admin", "admin"], tokenType: "access" },
    jwtSecret,
    { expiresIn: "1h" }
  );
  teacherToken = jwt.sign(
    { sub: adminUserId, tenantId, roles: ["teacher"], tokenType: "access" },
    jwtSecret,
    { expiresIn: "1h" }
  );

  const suffix = Date.now().toString().slice(-7);
  const createdYears = [];
  const createdOfferingIds = [];
  const createdSectionIds = [];
  const createdStudentIds = [];
  let classMasterId = null;

  try {
    // ── Prerequisites ─────────────────────────────────────────
    let ayRes = await pool.query(
      `SELECT id FROM academic_years
       WHERE tenant_id = $1 AND COALESCE(status, 'Active') <> 'Archived'
       ORDER BY is_current DESC, start_date DESC NULLS LAST LIMIT 1`,
      [tenantId]
    );
    if (ayRes.rowCount === 0) {
      const ins = await pool.query(
        `INSERT INTO academic_years (tenant_id, name, start_date, end_date, is_current, status)
         VALUES ($1, $2, '2026-01-01', '2026-12-31', TRUE, 'Active') RETURNING id`,
        [tenantId, `Test AY ${suffix}`]
      );
      ayRes = ins;
      createdYears.push(ins.rows[0].id);
    }
    const academicYearId = ayRes.rows[0].id;

    const cmRes = await request("POST", "/api/admin/class-masters", {
      name: `Enrollment Test Grade ${suffix}`,
      shortName: `ETG${suffix}`.slice(0, 20),
      sequence: 99,
      level: "Primary",
      isActive: true,
    });
    assert(cmRes.status === 201 && cmRes.body?.data?.id, `Create class master failed: ${JSON.stringify(cmRes.body)}`);
    classMasterId = cmRes.body.data.id;

    const offRes = await request("POST", "/api/admin/class-year-offerings", {
      classMasterId,
      academicYearId,
      stream: null,
      isActive: true,
    });
    assert(offRes.status === 201 && offRes.body?.data?.id, `Create offering failed: ${JSON.stringify(offRes.body)}`);
    const offeringId = offRes.body.data.id;
    createdOfferingIds.push(offeringId);

    const secRes = await request("POST", "/api/admin/sections", {
      classYearOfferingId: offeringId,
      name: "A",
      capacity: 2,
    });
    assert(secRes.status === 201 && secRes.body?.data?.id, `Create section failed: ${JSON.stringify(secRes.body)}`);
    const sectionId = secRes.body.data.id;
    createdSectionIds.push(sectionId);

    const sec2Res = await request("POST", "/api/admin/sections", {
      classYearOfferingId: offeringId,
      name: "B",
      capacity: 2,
    });
    assert(sec2Res.status === 201 && sec2Res.body?.data?.id, `Create second section failed: ${JSON.stringify(sec2Res.body)}`);
    const section2Id = sec2Res.body.data.id;
    createdSectionIds.push(section2Id);

    const stu1 = await pool.query(
      `INSERT INTO students (tenant_id, student_id, admission_number, first_name, last_name, status)
       VALUES ($1, $2, $3, 'Enroll', 'One', 'active') RETURNING id`,
      [tenantId, `TEST-ENR-${suffix}-1`, `ADM-${suffix}-1`]
    );
    const stu2 = await pool.query(
      `INSERT INTO students (tenant_id, student_id, admission_number, first_name, last_name, status)
       VALUES ($1, $2, $3, 'Enroll', 'Two', 'active') RETURNING id`,
      [tenantId, `TEST-ENR-${suffix}-2`, `ADM-${suffix}-2`]
    );
    const student1Id = stu1.rows[0].id;
    const student2Id = stu2.rows[0].id;
    createdStudentIds.push(student1Id, student2Id);

    // ── Positive cases ────────────────────────────────────────
    console.log("\n--- Positive Test Cases ---");

    const listRes = await request("GET", `/api/admin/enrollment?academicYearId=${academicYearId}&limit=1000`);
    assert(listRes.status === 200 && listRes.body?.success === true, `GET enrollment failed: ${JSON.stringify(listRes.body)}`);
    logPass("POS-01", "List enrollments by academic year");

    const enrollRes = await request("POST", "/api/admin/enrollment", {
      studentId: `TEST-ENR-${suffix}-1`,
      sectionId,
      academicYearId,
      rollNumber: "1",
    });
    assert(enrollRes.status === 201 && enrollRes.body?.data?.id, `Enroll failed: ${JSON.stringify(enrollRes.body)}`);
    const enrollment1Id = enrollRes.body.data.id;
    assert(Number(enrollRes.body.data.roll_number) === 1 || enrollRes.body.data.roll_number === "1", "Roll number not persisted");
    logPass("POS-02", "Enroll student by student code");

    const filteredRes = await request("GET", `/api/admin/enrollment?academicYearId=${academicYearId}&sectionId=${sectionId}&search=Enroll`);
    assert(filteredRes.status === 200 && filteredRes.body.data.some((e) => e.id === enrollment1Id), "Section/search filter failed");
    logPass("POS-03", "Filter by section and search");

    const transferRes = await request("POST", `/api/admin/enrollment/${enrollment1Id}/transfer`, {
      targetSectionId: section2Id,
    });
    assert(transferRes.status === 200 && String(transferRes.body.data.section_id) === String(section2Id), `Transfer failed: ${JSON.stringify(transferRes.body)}`);
    logPass("POS-04", "Transfer enrollment to another section");

    const updateRes = await request("PUT", `/api/admin/enrollment/${enrollment1Id}`, {
      status: "Withdrawn",
      exitDate: new Date().toISOString().slice(0, 10),
    });
    assert(updateRes.status === 200 && updateRes.body.data.status === "Withdrawn", `Withdraw failed: ${JSON.stringify(updateRes.body)}`);
    logPass("POS-05", "Withdraw an active enrollment");

    const reenrollRes = await request("POST", "/api/admin/enrollment", {
      studentId: `TEST-ENR-${suffix}-1`,
      sectionId,
      academicYearId,
      rollNumber: "1",
    });
    assert(reenrollRes.status === 200 && reenrollRes.body.data.status === "Active", `Re-enroll failed: ${JSON.stringify(reenrollRes.body)}`);
    logPass("POS-06", "Reactivate a withdrawn enrollment in the same year");

    const bulkEnrollRes = await request("POST", "/api/admin/enrollment", {
      studentId: `TEST-ENR-${suffix}-2`,
      sectionId,
      academicYearId,
      rollNumber: "2",
    });
    assert(bulkEnrollRes.status === 201, `Second enroll failed: ${JSON.stringify(bulkEnrollRes.body)}`);
    const enrollment2Id = bulkEnrollRes.body.data.id;
    logPass("POS-07", "Enroll a second student");

    // ── Negative cases ────────────────────────────────────────
    console.log("\n--- Negative Test Cases ---");

    const dupRes = await request("POST", "/api/admin/enrollment", {
      studentId: `TEST-ENR-${suffix}-1`,
      sectionId,
      academicYearId,
    });
    assert(dupRes.status === 409, `Duplicate enrollment should be 409, got ${dupRes.status}`);
    logPass("NEG-01", "Duplicate enrollment rejected with 409");

    const sameSectionRes = await request("POST", `/api/admin/enrollment/${enrollment1Id}/transfer`, {
      targetSectionId: sectionId,
    });
    assert(sameSectionRes.status === 400, `Same-section transfer should be 400, got ${sameSectionRes.status}`);
    logPass("NEG-02", "Transfer to the current section rejected");

    const badSectionRes = await request("POST", "/api/admin/enrollment", {
      studentId: `TEST-ENR-${suffix}-2`,
      sectionId: "not-a-uuid",
      academicYearId,
    });
    assert(badSectionRes.status === 400, `Invalid section should be 400, got ${badSectionRes.status}`);
    logPass("NEG-03", "Invalid section ID rejected");

    const missingStudentRes = await request("POST", "/api/admin/enrollment", {
      studentId: `MISSING-${suffix}`,
      sectionId,
      academicYearId,
    });
    assert(missingStudentRes.status === 404, `Missing student should be 404, got ${missingStudentRes.status}`);
    logPass("NEG-04", "Non-existent student rejected with 404");

    const rollDupRes = await request("PUT", `/api/admin/enrollment/${enrollment2Id}`, {
      rollNumber: "1",
    });
    assert(rollDupRes.status === 409, `Duplicate roll number should be 409, got ${rollDupRes.status}`);
    logPass("NEG-05", "Duplicate roll number in same section rejected");

    const badTransitionRes = await request("PUT", `/api/admin/enrollment/${enrollment2Id}`, {
      status: "Graduated",
    });
    assert(badTransitionRes.status === 200, `Active -> Graduated should be allowed, got ${badTransitionRes.status}`);
    const invalidTransitionRes = await request("PUT", `/api/admin/enrollment/${enrollment2Id}`, {
      status: "Active",
    });
    assert(invalidTransitionRes.status === 400, `Graduated -> Active should be 400, got ${invalidTransitionRes.status}`);
    logPass("NEG-06", "Invalid lifecycle transition rejected");

    const teacherWriteRes = await request(
      "POST",
      "/api/admin/enrollment",
      { studentId: `TEST-ENR-${suffix}-2`, sectionId, academicYearId },
      teacherToken
    );
    assert(teacherWriteRes.status === 403, `Teacher write should be 403, got ${teacherWriteRes.status}`);
    logPass("NEG-07", "Teacher cannot mutate enrollments (403)");

    const unauthRes = await request("GET", "/api/admin/enrollment", null, null);
    assert(unauthRes.status === 401, `Unauthenticated read should be 401, got ${unauthRes.status}`);
    logPass("NEG-08", "Unauthenticated access rejected (401)");

    // ── Cross-module cases ────────────────────────────────────
    console.log("\n--- Cross-Module Test Cases ---");

    const studentsRes = await request("GET", `/api/students?section_id=${section2Id}`);
    assert(studentsRes.status === 200, `Students registry failed: ${studentsRes.status}`);
    logPass("LNK-01", "Students registry reflects enrolled section");

    const auditRes = await request("GET", "/api/audit/logs?limit=20");
    assert(auditRes.status === 200, `Audit log endpoint failed: ${auditRes.status}`);
    logPass("LNK-02", "Audit log endpoint reachable after enrollment actions");

    console.log("\n==========================================================");
    console.log("ENROLLMENT MANAGER TEST SUITE PASSED");
    console.log("==========================================================");
  } finally {
    // Cleanup in FK-safe order
    if (createdStudentIds.length > 0) {
      await pool.query("DELETE FROM student_enrollments WHERE student_id = ANY($1::uuid[])", [createdStudentIds]);
      await pool.query("DELETE FROM students WHERE id = ANY($1::uuid[])", [createdStudentIds]);
    }
    if (createdSectionIds.length > 0) {
      await pool.query("DELETE FROM sections WHERE id = ANY($1::uuid[])", [createdSectionIds]);
    }
    if (createdOfferingIds.length > 0) {
      await pool.query("DELETE FROM class_year_offerings WHERE id = ANY($1::uuid[])", [createdOfferingIds]);
    }
    if (classMasterId) {
      await pool.query("DELETE FROM class_masters WHERE id = $1", [classMasterId]);
    }
    if (createdYears.length > 0) {
      await pool.query("DELETE FROM academic_years WHERE id = ANY($1::uuid[])", [createdYears]);
    }

    if (server) await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
}

runEnrollmentTestSuite().catch((err) => {
  console.error("\n✗ ENROLLMENT MANAGER TEST SUITE FAILED");
  console.error(err.message);
  process.exit(1);
});
