// Run with: node --test test-audit-log.js (requires a migrated PostgreSQL DB).
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const pool = require("./src/config/db");
const router = require("./src/routes/audit");

test("Audit Log: full history, identity, filtering and permissions", async (t) => {
  const client = await pool.connect();
  t.after(async () => {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  });
  await client.query("BEGIN");
  await client.query("CREATE TEMP TABLE audit_logs (LIKE public.audit_logs INCLUDING DEFAULTS) ON COMMIT DROP");
  t.mock.method(pool, "query", client.query.bind(client));
  const tenant = randomUUID();
  const otherTenant = randomUUID();
  const actor = randomUUID();
  const otherActor = randomUUID();
  const entity = randomUUID();
  await client.query(`
    INSERT INTO audit_logs(tenant_id, user_id, entity_id, entity_type, action, details, created_at)
    SELECT $1, $2, $3, 'IssuedCard', CASE WHEN n=1 THEN 'REPRINT' ELSE 'STATE_CHANGE' END,
           jsonb_build_object('sequence', n), now() + n * interval '1 second'
    FROM generate_series(1, 51) n`, [tenant, actor, entity]);
  const foreign = await client.query(
    `INSERT INTO audit_logs(tenant_id, user_id, action) VALUES ($1, $2, 'DELETE') RETURNING id`,
    [otherTenant, otherActor]
  );
  await client.query("INSERT INTO audit_logs(tenant_id, user_id, action) VALUES ($1,$2,'UPDATE')", [tenant, otherActor]);
  const app = express();
  app.use("/api/audit", router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  process.env.JWT_SECRET = randomUUID();
  const token = role => jwt.sign({ sub: actor, tenantId: tenant, roles: [role], tokenType: "access" }, process.env.JWT_SECRET);
  async function get(path, role = "school_admin", expected = 200) {
    const headers = role ? { Authorization: `Bearer ${token(role)}` } : {};
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/audit${path}`, { headers });
    assert.equal(response.status, expected, path);
    return response.json();
  }

  const first = await get("/logs?limit=50");
  assert.equal(first.pagination.total, 52);
  assert.equal(first.data.length, 50);
  const second = await get("/logs?limit=50&page=2");
  assert.equal(second.data.length, 2);
  assert.equal(new Set([...first.data, ...second.data].map(row => row.id)).size, 52);
  const filtered = await get(`/logs?search=${entity.slice(0, 12)}&action=reprint&userId=${actor}`);
  assert.equal(filtered.pagination.total, 1);
  assert.equal(filtered.data[0].details.sequence, 1);
  assert.equal((await get(`/logs/${filtered.data[0].id}`)).data.action, "REPRINT");
  assert.equal((await get("/logs?search=IssuedCard")).pagination.total, 51);
  assert.equal((await get("/logs?search=%25")).pagination.total, 0);
  assert.equal((await get(`/logs?userId=${otherActor}`)).pagination.total, 1);
  assert.equal((await get("/logs?sort=action&direction=asc")).data[0].action, "REPRINT");
  assert.deepEqual((await get("/actions")).data, ["REPRINT", "STATE_CHANGE", "UPDATE"]);
  assert.deepEqual((await get("/filters")).data, {
    actions: ["REPRINT", "STATE_CHANGE", "UPDATE"],
    entityTypes: ["IssuedCard"],
  });
  assert.equal(Number((await get("/stats")).data.summary.status_change_count), 50);
  assert.equal((await get("/export")).count, 52);
  assert.equal((await get("/my-activity", "teacher")).data.every(row => row.action === "STATE_CHANGE"), true);
  await get(`/logs/${foreign.rows[0].id}`, "admin", 404);
  for (const path of ["/logs", `/logs/${filtered.data[0].id}`, "/actions", "/stats", "/export"]) {
    await get(path, "teacher", 403);
    await get(path, null, 401);
  }
  for (const path of ["/logs/not-an-id", "/logs?userId=0", "/logs?sort=bad", "/logs?startDate=invalid"]) {
    await get(path, "admin", 400);
  }
});
