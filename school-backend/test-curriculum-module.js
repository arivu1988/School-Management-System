require("dotenv").config();
const jwt = require("jsonwebtoken");
const http = require("http");
const app = require("./src/app");
const pool = require("./src/config/db");

let server;
let baseUrl;
let adminToken;
let teacherToken;
let studentToken;
let tenantId;
let adminUserId;

function request(method, reqPath, body = null, tokenToUse = adminToken) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const reqHeaders = {
      "Content-Type": "application/json",
    };
    if (tenantId) {
      reqHeaders["X-Tenant-ID"] = tenantId;
    }
    if (tokenToUse) {
      reqHeaders["Authorization"] = `Bearer ${tokenToUse}`;
    }

    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: reqHeaders,
    };

    const req = http.request(options, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const buffer = Buffer.concat(chunks);
        let parsedBody;
        try {
          parsedBody = JSON.parse(buffer.toString("utf8"));
        } catch {
          parsedBody = buffer.toString("utf8");
        }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: parsedBody,
        });
      });
    });

    req.on("error", reject);
    if (body !== null) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runCurriculumTestSuite() {
  console.log("==========================================================");
  console.log("STARTING CURRICULUM SETUP MODULE TEST SUITE");
  console.log("==========================================================");

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Ephemeral test server running at ${baseUrl}`);

  const adminUserRes = await pool.query("SELECT id, tenant_id, email FROM users LIMIT 1");
  assert(adminUserRes.rowCount > 0, "No user found in users table");
  adminUserId = String(adminUserRes.rows[0].id);
  tenantId = String(adminUserRes.rows[0].tenant_id);

  const jwtSecret = process.env.JWT_SECRET || "REPLACE_WITH_A_LONG_RANDOM_SECRET_KEY_FOR_TESTS";
  adminToken = jwt.sign({ sub: adminUserId, tenantId, roles: ["school_admin", "admin"], tokenType: "access" }, jwtSecret, { expiresIn: "1h" });
  teacherToken = jwt.sign({ sub: adminUserId, tenantId, roles: ["teacher"], tokenType: "access" }, jwtSecret, { expiresIn: "1h" });
  studentToken = jwt.sign({ sub: adminUserId, tenantId, roles: ["student"], tokenType: "access" }, jwtSecret, { expiresIn: "1h" });

  // Track created IDs for cleanup
  const suffix = Date.now().toString().slice(-6);
  let boardId;
  let curriculumId;
  let subjectGroupId;
  let subjectId;
  let fallbackSubjectId;
  let subjectVersionId;
  let subjectMappingId;
  let createdTempOffering = false;
  let offeringId;

  try {
    // Ensure a class_year_offering exists for Subject Mapping tests
    const cyoRes = await pool.query("SELECT id FROM class_year_offerings WHERE tenant_id = $1 LIMIT 1", [tenantId]);
    if (cyoRes.rowCount > 0) {
      offeringId = cyoRes.rows[0].id;
    } else {
      const ayRes = await pool.query("SELECT id FROM academic_years WHERE tenant_id = $1 LIMIT 1", [tenantId]);
      const cmRes = await pool.query("SELECT id FROM class_masters WHERE tenant_id = $1 LIMIT 1", [tenantId]);
      if (ayRes.rowCount > 0 && cmRes.rowCount > 0) {
        const ins = await pool.query(
          `INSERT INTO class_year_offerings (tenant_id, academic_year_id, class_master_id, is_active)
           VALUES ($1, $2, $3, true) RETURNING id`,
          [tenantId, ayRes.rows[0].id, cmRes.rows[0].id]
        );
        offeringId = ins.rows[0].id;
        createdTempOffering = true;
      }
    }

    // ---------------------------------------------------------
    // POSITIVE TEST CASES
    // ---------------------------------------------------------
    console.log("\n--- Running Positive Test Cases ---");

    // POS-01: GET all curriculum setup endpoints
    for (const ep of [
      "/api/admin/boards",
      "/api/admin/curriculums",
      "/api/admin/subject-groups",
      "/api/admin/subject-versions",
      "/api/admin/subject-mappings",
      "/api/admin/curriculum",
      "/api/academics/subjects",
    ]) {
      const res = await request("GET", ep);
      assert(res.status === 200 && res.body?.success === true, `POS-01 failed for ${ep}: ${res.status}`);
    }
    console.log("✓ POS-01: All GET endpoints returned 200 OK");

    // POS-02: Create & Update Board
    const bCreate = await request("POST", "/api/admin/boards", {
      code: `TSTB${suffix}`,
      name: `Test Board ${suffix}`,
      isActive: true,
    });
    assert(bCreate.status === 201 && bCreate.body?.data?.id, `POS-02 create board failed: ${JSON.stringify(bCreate.body)}`);
    boardId = bCreate.body.data.id;

    const bUpdate = await request("PUT", `/api/admin/boards/${boardId}`, {
      code: `TSTB${suffix}`,
      name: `Updated Board ${suffix}`,
      isActive: false,
    });
    assert(bUpdate.status === 200 && bUpdate.body?.data?.name === `Updated Board ${suffix}`, "POS-02 update board failed");
    console.log("✓ POS-02: Board Create & Update passed");

    // POS-03: Create & Update Curriculum
    const cCreate = await request("POST", "/api/admin/curriculums", {
      boardId,
      name: `Test Curriculum ${suffix}`,
      version: "1.0",
      isActive: true,
    });
    assert(cCreate.status === 201 && cCreate.body?.data?.id, `POS-03 create curriculum failed: ${JSON.stringify(cCreate.body)}`);
    curriculumId = cCreate.body.data.id;

    const cUpdate = await request("PUT", `/api/admin/curriculums/${curriculumId}`, {
      boardId,
      name: `Test Curriculum ${suffix}`,
      version: "1.1",
      isActive: true,
    });
    assert(cUpdate.status === 200 && cUpdate.body?.data?.version === "1.1", "POS-03 update curriculum failed");
    console.log("✓ POS-03: Curriculum Create & Update passed");

    // POS-04: Create & Update Subject Group (Elective -> Core)
    const sgCreate = await request("POST", "/api/admin/subject-groups", {
      curriculumId,
      name: `Elective Group ${suffix}`,
      classification: "Elective",
      maxSubjects: 2,
      isActive: true,
    });
    assert(sgCreate.status === 201 && Number(sgCreate.body?.data?.max_subjects) === 2, `POS-04 create group failed: ${JSON.stringify(sgCreate.body)}`);
    subjectGroupId = sgCreate.body.data.id;

    const sgUpdate = await request("PUT", `/api/admin/subject-groups/${subjectGroupId}`, {
      curriculumId,
      name: `Core Group ${suffix}`,
      classification: "Core",
      isActive: true,
    });
    assert(sgUpdate.status === 200 && sgUpdate.body?.data?.max_subjects === null, "POS-04 update group failed");
    console.log("✓ POS-04: Subject Group Create & Update passed");

    // POS-05: Create & Update Subject Master (with fractional credits 4.5)
    const subCreate = await request("POST", "/api/academics/subjects", {
      subjectCode: `MTH${suffix}`,
      name: `Test Math ${suffix}`,
      subjectGroupId,
      type: "Core",
      credits: 4.5,
      language: "English",
      isActive: true,
    });
    assert(subCreate.status === 201 && Number(subCreate.body?.data?.credits) === 4.5, `POS-05 create subject failed: ${JSON.stringify(subCreate.body)}`);
    subjectId = subCreate.body.data.id;

    const subUpdate = await request("PUT", `/api/academics/subjects/${subjectId}`, {
      subjectCode: `MTH${suffix}`,
      name: `Updated Math ${suffix}`,
      credits: 5,
      type: "Practical",
      isActive: true,
    });
    assert(subUpdate.status === 200 && subUpdate.body?.data?.type === "Practical", "POS-05 update subject failed");
    console.log("✓ POS-05: Subject Master Create (decimal credits) & Update passed");

    // POS-06: Auto-generated subject code fallback on POST /api/admin/curriculum
    const fallbackRes = await request("POST", "/api/admin/curriculum", {
      name: `BiolTest${suffix}`,
      credits: 3,
    });
    assert(fallbackRes.status === 201 && fallbackRes.body?.data?.code === "BIOL", `POS-06 fallback code failed: ${JSON.stringify(fallbackRes.body)}`);
    fallbackSubjectId = fallbackRes.body.data.id;
    console.log("✓ POS-06: Auto-generated subject code fallback passed");

    // POS-07: Subject Version Create & Lifecycle Update
    const svCreate = await request("POST", "/api/admin/subject-versions", {
      subjectMasterId: subjectId,
      version: "1.0",
      name: `Math Basic ${suffix}`,
      status: "Draft",
      isActive: true,
    });
    assert(svCreate.status === 201 && svCreate.body?.data?.status === "Draft", `POS-07 create version failed: ${JSON.stringify(svCreate.body)}`);
    subjectVersionId = svCreate.body.data.id;

    const svUpdate = await request("PUT", `/api/admin/subject-versions/${subjectVersionId}`, {
      subjectMasterId: subjectId,
      version: "1.0",
      name: `Math Basic ${suffix}`,
      status: "Published",
      isActive: true,
    });
    assert(svUpdate.status === 200 && svUpdate.body?.data?.status === "Published", "POS-07 update version status failed");
    console.log("✓ POS-07: Subject Version Create & Status Lifecycle Update passed");

    // POS-08: Subject Mapping Create
    if (offeringId) {
      const smCreate = await request("POST", "/api/admin/subject-mappings", {
        subjectId,
        classYearOfferingId: offeringId,
        teacherName: "Mr. Test Teacher",
      });
      assert(smCreate.status === 201 && smCreate.body?.data?.id, `POS-08 create mapping failed: ${JSON.stringify(smCreate.body)}`);
      subjectMappingId = smCreate.body.data.id;
      console.log("✓ POS-08: Subject Mapping Create passed");
    } else {
      console.log("⚠ POS-08 skipped (no class_year_offerings in DB)");
    }

    // ---------------------------------------------------------
    // NEGATIVE TEST CASES
    // ---------------------------------------------------------
    console.log("\n--- Running Negative Test Cases ---");

    // NEG-01: Unauthenticated & Unauthorized roles
    const noAuth = await request("GET", "/api/admin/boards", null, null);
    assert(noAuth.status === 401, `NEG-01 expected 401 without token, got ${noAuth.status}`);

    const stuPost = await request("POST", "/api/admin/boards", { code: "X", name: "X" }, studentToken);
    assert(stuPost.status === 403, `NEG-01 expected 403 for student, got ${stuPost.status}`);

    const tchPost = await request("POST", "/api/admin/boards", { code: "X", name: "X" }, teacherToken);
    assert(tchPost.status === 403, `NEG-01 expected 403 for teacher, got ${tchPost.status}`);
    console.log("✓ NEG-01: Auth (401) & Role Guards (403) passed");

    // NEG-02: Missing required fields & field-level validation failures
    assert((await request("POST", "/api/admin/boards", { code: "   ", name: "" })).status === 400, "NEG-02 board empty fields");
    assert((await request("POST", "/api/admin/curriculums", { boardId: "bad-uuid", name: "C", version: "1" })).status === 400, "NEG-02 curriculum bad boardId");
    assert((await request("POST", "/api/admin/subject-groups", { curriculumId, name: "G", classification: "InvalidType" })).status === 400, "NEG-02 group bad classification");
    assert((await request("POST", "/api/admin/subject-groups", { curriculumId, name: "G", classification: "Elective", maxSubjects: 0 })).status === 400, "NEG-02 group maxSubjects 0");
    assert((await request("POST", "/api/academics/subjects", { code: "ABC", name: "   " })).status === 400, "NEG-02 subject empty name");
    assert((await request("POST", "/api/academics/subjects", { code: "ABC", name: "Valid", credits: -1 })).status === 400, "NEG-02 subject negative credits");
    assert((await request("POST", "/api/admin/subject-versions", { subjectMasterId: subjectId, version: "2.0", name: "V", status: "BadStatus" })).status === 400, "NEG-02 version bad status");
    if (offeringId) {
      assert((await request("POST", "/api/admin/subject-mappings", { subjectId, classYearOfferingId: offeringId, teacherName: "   " })).status === 400, "NEG-02 mapping empty teacherName");
    }
    console.log("✓ NEG-02: Field-level & required field validations (400) passed");

    // NEG-03: Duplicate conflicts (409)
    assert((await request("POST", "/api/admin/boards", { code: `tstb${suffix}`, name: "Dup Board" })).status === 409, "NEG-03 duplicate board code");
    assert((await request("POST", "/api/admin/curriculums", { boardId, name: `Test Curriculum ${suffix}`, version: "1.1" })).status === 409, "NEG-03 duplicate curriculum");
    assert((await request("POST", "/api/admin/subject-groups", { curriculumId, name: `Core Group ${suffix}`, classification: "Core" })).status === 409, "NEG-03 duplicate subject group");
    assert((await request("POST", "/api/admin/subject-versions", { subjectMasterId: subjectId, version: "1.0", name: "Dup Ver" })).status === 409, "NEG-03 duplicate subject version");
    console.log("✓ NEG-03: Duplicate conflict checks (409) passed");

    // NEG-04: Invalid UUID (400) & Non-existent UUID (404)
    const fakeUuid = "11111111-1111-4111-8111-111111111111";
    assert((await request("PUT", "/api/admin/boards/not-a-uuid", { code: "A", name: "B" })).status === 400, "NEG-04 board invalid UUID");
    assert((await request("DELETE", `/api/admin/boards/${fakeUuid}`)).status === 404, "NEG-04 board not found");
    assert((await request("PUT", `/api/academics/subjects/${fakeUuid}`, { name: "X" })).status === 404, "NEG-04 subject not found");
    assert((await request("DELETE", `/api/admin/subject-mappings/${fakeUuid}`)).status === 404, "NEG-04 mapping not found");
    console.log("✓ NEG-04: Invalid UUID (400) & Not Found (404) checks passed");

    // NEG-05: Referential integrity delete guards (409)
    assert((await request("DELETE", `/api/admin/boards/${boardId}`)).status === 409, "NEG-05 cannot delete board with curriculums");
    assert((await request("DELETE", `/api/admin/curriculums/${curriculumId}`)).status === 409, "NEG-05 cannot delete curriculum with groups");
    assert((await request("DELETE", `/api/admin/subject-groups/${subjectGroupId}`)).status === 409, "NEG-05 cannot delete group with subjects");
    if (subjectMappingId) {
      assert((await request("DELETE", `/api/academics/subjects/${subjectId}`)).status === 409, "NEG-05 cannot delete subject with mappings");
    }
    console.log("✓ NEG-05: Referential integrity delete guards (409) passed");

    // ---------------------------------------------------------
    // CLEANUP (Reverse dependency order via DELETE APIs)
    // ---------------------------------------------------------
    console.log("\n--- Cleaning up test data ---");
    if (subjectMappingId) assert((await request("DELETE", `/api/admin/subject-mappings/${subjectMappingId}`)).status === 200, "Cleanup mapping");
    if (subjectVersionId) assert((await request("DELETE", `/api/admin/subject-versions/${subjectVersionId}`)).status === 200, "Cleanup version");
    if (subjectId) assert((await request("DELETE", `/api/academics/subjects/${subjectId}`)).status === 200, "Cleanup subject");
    if (fallbackSubjectId) assert((await request("DELETE", `/api/academics/subjects/${fallbackSubjectId}`)).status === 200, "Cleanup fallback subject");
    if (subjectGroupId) assert((await request("DELETE", `/api/admin/subject-groups/${subjectGroupId}`)).status === 200, "Cleanup group");
    if (curriculumId) assert((await request("DELETE", `/api/admin/curriculums/${curriculumId}`)).status === 200, "Cleanup curriculum");
    if (boardId) assert((await request("DELETE", `/api/admin/boards/${boardId}`)).status === 200, "Cleanup board");
    if (createdTempOffering && offeringId) {
      await pool.query("DELETE FROM class_year_offerings WHERE id = $1", [offeringId]);
    }

    console.log("==========================================================");
    console.log("ALL CURRICULUM SETUP POSITIVE & NEGATIVE TESTS PASSED!");
    console.log("==========================================================");
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  }
}

runCurriculumTestSuite().catch((err) => {
  console.error("❌ TEST SUITE FAILED:", err);
  process.exit(1);
});
