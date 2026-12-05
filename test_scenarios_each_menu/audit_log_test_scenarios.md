# Audit Log — test and validation scenarios

**Menu:** System Admin → Audit Log (`/admin/audit-log`). **Status:** test plan based on source inspection; the cases below have not been executed. Use the persisted event, not the visible row count, as evidence that an operation was audited.

## 1. What is under test?

| Layer | Current behavior and source |
|---|---|
| React | [AuditLog.tsx](../school-frontend/src/features/admin/components/audit/AuditLog.tsx) displays Action, Details (entity and ID) and Date (local time and actor). Search, action selection, sorting and 10-row pagination operate in memory. There is no detail dialog, export button or statistics panel on this screen. |
| Zustand | [academicStore.ts](../school-frontend/src/features/admin/store/academicStore.ts) requests `GET /api/audit/logs?limit=50` alongside other academic data using `Promise.allSettled`. A successful array replaces `auditLog`; a failed request or unexpected envelope preserves the previous array. Some academic operations also prepend local `AUD-…` entries. |
| Express | [Mounts](../school-backend/src/app.js) and [audit routes](../school-backend/src/routes/audit.js) expose tenant-scoped list, detail, statistics and JSON export. Authentication is required. Neither the audit read handlers nor the [frontend route](../school-frontend/src/app/router.tsx) has an audit-specific role restriction. Test access against the school's approved role policy. |
| Writers | [School Admin](../school-backend/src/routes/schoolAdmin.js) and other modules call [logAudit](../school-backend/src/utils/auditLogger.js). It tries the modern insert, then a legacy insert on error. It logs a final failure without throwing it to the business operation. |
| PostgreSQL | [002_users.sql](../school-backend/db/migrations/002_users.sql) defines UUID keys, legacy JSONB fields, `INET` and `TIMESTAMPTZ`; [025_audit_logs_columns.sql](../school-backend/db/migrations/025_audit_logs_columns.sql) adds actor email/role, JSONB `details`, `status` and indexes. Inspect the actual schema before interpreting failures. |

**Important distinctions:** the menu shows at most the newest 50 events, even if the API reports thousands. All actions other than exact `CREATE`, `UPDATE` and `DELETE` display as `StateChange`. The server returns `details`, but the table renders `field`/`oldValue`/`newValue`, which the API mapper does not populate. Thus a visible badge is not proof of the raw action, status or change payload.

## 2. Setup and evidence

1. Use a QA database with the deployed migrations, a read-only SQL connection, two tenants A/B, an admin in each, and an ordinary A user. Obtain sessions through the normal login flow. Record build, migrations, approved reader roles, browser locale/time zone and DB time zone.
2. Use synthetic data only. Prepare an empty tenant or empty mocked response, and stable lists of 1, 10, 11, 50 and 51 events. For export use 501. Use distinct timestamps except in the tie test. Prepare `CREATE`, `UPDATE`, `DELETE`, `STATE_CHANGE`, `ISSUE`, and `SUCCESS`/`WARNING`/`FAILURE` examples. Use response fixtures for malformed data; do not corrupt a shared database.
3. Give each business test a marker such as `QA-AUD-<run>-<case>`. Record tenant, authenticated actor, business entity type/ID, start time and returned business ID. A marker in `details` alone is **not** searchable in the menu.
4. For each case record ID, actual result, pass/fail/blocked, HTTP status, sanitized response and relevant SQL row IDs. For UI cases capture the table and request in the Network panel. Compare timestamps as instants. Keep credentials and real student data out of evidence.

**Reading the tables:** setup/test data are in the second column; perform the numbered steps in order. “Current” is an implementation observation, not acceptance of a defect. Where current and expected differ, record both. Cases using fixture-only shapes validate resilience rather than a supported production input.

## 3. Positive menu and store scenarios

| ID | Setup / test data | Steps | Expected result |
|---|---|---|---|
| UI-01 | A admin; one known event | 1. Open Audit Log from the sidebar. 2. Reload its URL. 3. Follow the School Admin breadcrumb and return. | Both entry points render the same tenant's event; breadcrumb goes to `/admin/academic-years`. Network shows the audit list with `limit=50`. |
| UI-02 | Three events out of order in a fixture | 1. Mount the screen. 2. Compare each row with the API mapper and sort by instant independently. | Default is newest first, with entity, entity ID, action badge, local time and actor on the correct row. |
| UI-03 | Distinct entity, ID, action and email substrings | 1. Try a mixed-case substring of each in turn. 2. Try a value found only in details. 3. Clear search. | First four match case-insensitively; details-only text does not; clearing restores loaded rows. No list request per keystroke. |
| UI-04 | All four displayed action categories | 1. Select each action. 2. Combine with a matching and a nonmatching search. 3. Select All Actions, then clear search. | Exact badge category AND text query apply; options close after selection; count and page reflect the intersection. |
| UI-05 | Two pages; different entity names, actions and dates | 1. On page 2 click Action twice. 2. Repeat for Details and Date. | First click ascending, second descending; page resets to 1. Details sorts by entity, Date by instant, not formatted date text. |
| UI-06 | 0, 1, 10, 11, then 50 rows | 1. Load each set. 2. Use page numbers, Previous and Next to traverse. 3. Search or filter from the last page. | Empty: “No audit entries found”, no footer. At 1/10: correct range, no page buttons. At 11: page 2 shows 11–11. At 50: five pages, no duplicate/missing IDs; end arrows disabled appropriately. Filtering resets to page 1. |
| UI-07 | 51 distinct events; oldest has a unique entity ID | 1. Search that ID on the menu. 2. Retrieve page 2 of the API with `limit=50`. | UI finds nothing; API returns event 51, `total=51`. Document as a history/discoverability limit, not data loss. |
| UI-08 | Two overlapping mounts; audit read succeeds, another academic read fails | 1. Delay the batch. 2. Mount twice while in flight. 3. Release responses, then navigate away and back after completion. | One in-flight academic batch is shared. An unrelated rejection alone does not discard a valid audit result; later mount can fetch fresh data. |

## 4. Negative, access and recovery scenarios

| ID | Setup / test data | Steps | Expected result / gap to check |
|---|---|---|---|
| NEG-01 | Signed out; expired session without viable refresh | 1. Open the protected URL. 2. Call all four reads directly without credentials. 3. Repeat with the expired session in a production-configured QA environment. | No audit data; API `401`; UI requires login. Test production configuration separately because [auth middleware](../school-backend/src/middleware/auth.js) handles verification failures differently outside production. |
| NEG-02 | Approved role matrix; admin, teacher, parent/student sessions | 1. Check sidebar visibility. 2. Open the URL directly with each role. 3. Call list/detail/stats/export. | Every surface must honor the approved policy. Hidden navigation is not authorization. If admin-only, any ordinary user receiving rows, counts or exports is a failure; current audit routes only require authenticated tenant context. |
| NEG-03 | A/B admins; known B-only event and counts | 1. As A query list and export, then stats. 2. Request B's event ID. 3. Repeat with B and A reversed. | Only own rows and aggregates; foreign detail returns the same `404` as a nonexistent UUID. Supplying another tenant as a list query parameter must not change scope. |
| NEG-04 | Cold store, then populated A store | 1. Simulate audit timeout/500 on mount. 2. Repeat with previous rows and with a `200` malformed envelope. 3. Restore service and remount. | Current fallback is empty on cold start or previous rows on warm failure; recovery replaces rows. Flag a misleading empty/current display without an error or freshness indication. A successful empty array must clear previous rows. |
| NEG-05 | Same browser; A then B login; delayed A fetch | 1. Load A. 2. Sign out and in as B. 3. Delay or fail B's fetch and release any pending A response. | A data must never flash, persist or overwrite B data, including during failure. Capture store and response sequence if it does. |
| NEG-06 | Page 5 of 50 rows | 1. While still mounted, refresh store data to 2 rows without changing filters. 2. Inspect page, range and controls. | Valid page and rows remain accessible. Flag an empty body or “Showing 41 to 2”; current page resets on user filter/sort, not on list shrink. |
| NEG-07 | Empty search, spaces, punctuation, long text and non-Latin names | 1. Enter each in search. 2. Try surrounding a known value with spaces. 3. Clear. | Literal case-insensitive substring behavior; UI does not trim. No crash, layout lock or stale count. Empty restores all; whitespace is different from an empty query. |
| NEG-08 | Narrow viewport; keyboard-only use | 1. Tab to search/filter. 2. Select actions, toggle sort, traverse pages and inspect long IDs. | All functions should be operable with visible focus and legible values. Check clickable `div` options and `th` headers in particular; record inaccessible controls rather than assuming keyboard support. |
| NEG-09 | Offline A admin; uncommitted academic-year rename | 1. Disconnect before the save. 2. Inspect local history. 3. Reconnect, reload and compare SQL. | Local `AUD-…`/`admin` rows are not durable evidence. No persistent success event for an uncommitted rename; flag any presentation of a local fallback as a confirmed change. |

## 5. API contracts and input boundaries

Use an authenticated QA API client. Examples below are **GET** requests relative to the application origin; substitute actual IDs and URL-encode query values.

```http
GET /api/audit/logs?page=1&limit=10&action=create&entityType=Term&status=success
GET /api/audit/logs?startDate=2026-09-01T00:00:00Z&endDate=2026-09-30T23:59:59Z
GET /api/audit/logs/<audit-event-uuid>
GET /api/audit/stats
GET /api/audit/export
```

| ID | Setup / test data | Steps | Expected result / gap to check |
|---|---|---|---|
| API-01 | 26 stable tenant events | 1. List without parameters. 2. Request page 2 then page 3. 3. Compare `/api/audit-logs` with `/api/audit/logs`. | `success`, `data[]`, `pagination.{page,limit,total,totalPages}`. Default 25; pages contain 25/1/0, total remains 26. Newest first; same list contract on both mounts. |
| API-02 | `limit=0,-1,101,abc`; `page=0,-2,abc,2.5` tested separately | 1. Send each value. 2. Inspect returned metadata and row count. | Current parser: limits 25/1/100/25 respectively; pages 1/1/1/2. Empty tenant reports `totalPages=0`. Record whether permissive parsing meets contract. |
| API-03 | Mixed actions/statuses and entity names | 1. Combine lower-case action/status with exact `entityType`. 2. Change entity casing. 3. Use an unknown action. | Action/status normalized to uppercase; entity type exact; filters combine with AND. Nonmatching values yield `200`, empty data and filtered total 0. |
| API-04 | Two known actors with UUIDs | 1. Filter by actor UUID. 2. Compare returned IDs/count to SQL. 3. Repeat with invalid text and a positive numeric ID. | Required: a valid actor filter must not broaden the result. Current validator accepts only positive digits, silently ignoring UUIDs; numeric comparison against a UUID column can error. Record ignored filter and any 5xx separately. |
| API-05 | Unique email/details text; UUID entity IDs | 1. Search a mixed-case, space-padded marker. 2. Search part of the entity ID. 3. Compare whitespace-only and literal `%`/`_` with UI. | Intended API search trims and uses `ILIKE` on email, entity ID and JSON text; blank ignored, `%`/`_` are SQL pattern wildcards. Base `entity_id` is UUID and the query does not cast it to text: check for a DB operator error on **any nonblank search**. |
| API-06 | Events at and just outside both endpoints | 1. Supply exact UTC instants, then equivalent offsets. 2. Reverse dates. 3. Send a malformed date and a date-only end. | Both boundaries inclusive; equivalent instants select same rows. Reversed range currently produces no matches. Date-only means midnight in DB session time, not end-of-day. Invalid dates should produce a clear client error; flag a DB-driven 5xx. |
| API-07 | Own valid event, unused valid UUID, malformed ID | 1. Read each detail URL. 2. Compare the first response and raw DB row. | Own: `200`, single `data` object. Unknown: `404`. Invalid UUID should be rejected cleanly; current handler passes it to SQL without format validation. Use the **event** ID, not the entity ID. |
| API-08 | Known event mix, >10 entity types, events inside/outside 14 days | 1. Read stats. 2. Compare summary, entity groups and daily counts with DB-04. 3. Repeat empty. | Summary counts tenant history; top 10 entity groups by count; daily activity uses rolling 14 days, ascending populated dates only. PostgreSQL count values may be strings. Empty summary zero; group arrays empty. `status_change_count` counts `STATUS_CHANGE`, not school-admin `STATE_CHANGE`. |
| API-09 | 0, 500, 501 rows with distinct times | 1. Export each set. 2. Compare `count`, row order and IDs to SQL. 3. Add a list-only filter. | JSON `{success,count,data}`; 0/500/500 rows. Latest 500 for the tenant; export does not apply list filters. No CSV/PDF or client download is promised by this endpoint. |
| API-10 | Existing event; authenticated tenant | 1. Read list/detail/stats/export twice. 2. Compare audit count before and after. 3. Check API contract for updating/deleting audit rows. | Reading history must not create audit events. No audit-row edit/delete handler in this router; do not confuse the separate security-session operations with audit-row mutation. |

## 6. Field-level validation: raw event → store → row

For each case, **1)** obtain the stated fixture or business event, **2)** inspect detail JSON and SQL where persisted, **3)** compare the mapped store entry and the rendered row. Use a mocked API response for missing/invalid values that ordinary writers cannot produce.

| ID | Field / test values | Expected across layers |
|---|---|---|
| FL-01 | `id`, `tenant_id`, `entity_id`; two events for the same entity; null entity ID | Audit UUIDs distinct and stable; tenant matches the session; repeated entity ID is valid and distinct from the event ID. UI key uses `String(id)`; absent entity ID shows `—`. Tenant ID is not a visible column. |
| FL-02 | `action`: `CREATE`, `UPDATE`, `DELETE`, `STATE_CHANGE`, `STATUS_CHANGE`, `ISSUE`, lower-case fixture | First three map to Create/Update/Delete; everything else to StateChange. Verify raw action via detail and category via filter. A reprint/issue must remain distinguishable in raw history. |
| FL-03 | `entity_type`: `AcademicYear`, `IssuedCard`, absent; Unicode business values | Preserve exact entity type/case; missing type displays `System`. Entity ID shown as text. Verify non-ASCII values survive JSON round trip. |
| FL-04 | `user_id`, `user_email`, `user_role`: both populated, role only, neither, multiple roles | DB actor UUID corresponds to originating user. UI chooses email → role → `User`; logger joins multiple roles with `, `. Fallback label does not establish actor identity. |
| FL-05 | `created_at`: known offset, DST boundary, same instant, missing/invalid timestamp fixture | SQL `TIMESTAMPTZ` and API describe the same instant; browser uses its locale. Missing date currently becomes fetch time and invalid text can display `Invalid Date`; flag invented/misleading chronology. |
| FL-06 | `details`: object, `{}`, string, null; legacy `old_value`/`new_value`; local field change | API preserves stored JSON; mapper serializes objects or falls back to action/entity text. API-mapped details are not rendered by the table. Compare local status delta with the same row after reload; do not assume legacy fields are mapped or a before/after diff is retained. |
| FL-07 | `status`: omitted, `SUCCESS`, `WARNING`, `FAILURE`; custom fixture value | Modern logger defaults to `SUCCESS`; raw status and filter/stats must agree. Status and action are independent; no status indicator on this menu. Do not infer success from `Create` badge. Check custom values against deployed constraints. |
| FL-08 | `ip_address`, `user_agent`: valid IPv4/IPv6, absent metadata, long user-agent | Compare raw event to controlled request metadata: first forwarded address, then socket/IP fallback; `INET` typed, agent text or null. Neither appears in UI. Check trusted proxy configuration before treating the address as actor identity. |
| FL-09 | Lengths: action 100/101, entity type 50/51, email 200/201, role 100/101, status 20/21 | In an isolated logger/DB integration fixture, try at-limit and over-limit values. Check actual schema first. At-limit values round-trip; overflow is not silently truncated. Inspect modern vs legacy columns and server log: fallback may drop email/role/status or both inserts may fail. |
| FL-10 | Synthetic names/details with quotes, `&`, literal `<QA>`, nested JSON; photo update payload | Preserve text/JSON without interpreting it as markup. Where a string is displayed it remains text. Inspect list/detail/export for accidental credentials, image bytes or unnecessary personal data; photo audit needs only metadata. |

## 7. Cross-module scenarios: prove the write, then prove the read

**Repeat for every row:** 1. Note start time and current SQL count for the test tenant and entity. 2. Perform the listed operation from its menu using valid synthetic prerequisites; record the response and resulting business ID(s). 3. Query SQL and API detail by the **persisted audit ID**; compare actor, tenant, raw action, entity and payload. 4. Reopen Audit Log immediately and search by entity ID; compare the displayed category with FL-02. For older rows use API pagination. Unless a batch is specified, expect one durable event per successful audited operation.

| ID | Origin and operation / test data | Specific expected evidence |
|---|---|---|
| XM-01 | [Academic Years](academic_year_test_scenarios.md): create a draft, rename it, perform an allowed status transition; delete a separate unused draft | `AcademicYear`: `CREATE`, `UPDATE`, `STATE_CHANGE`, `DELETE` with matching IDs. Transition details carry `previous_status`/`new_status`. Local `AUD-…` rows must reconcile with server UUIDs after reload. |
| XM-02 | [Terms](terms_test_scenarios.md): create under a test year, change name, transition status; delete an eligible test term | `Term` and term ID; create includes `academic_year_id` and `term_code`; status transition uses `STATE_CHANGE`; ordinary edit `UPDATE`. Deleting must not erase its history. |
| XM-03 | Class Masters → [Year Offerings](class_year_offerings_test_scenarios.md): create/edit a master, add/edit an offering, remove unused records in dependency order | `ClassMaster` and `ClassYearOffering` events are distinct. Offering creation payload links master/year; delete retains identifying details. A blocked dependency deletion produces no success delete. |
| XM-04 | Year Offerings: roll forward into a year with one existing offering | Summary `CREATE`/`ClassYearOffering`, entity ID **target year**, `fromYearId`, `toYearId`, `createdCount`, `skippedCount` reconcile with actual offerings. Do not expect one event per skipped row. |
| XM-05 | [Sections](sections_test_scenarios.md): create a section under an offering, change capacity/room, delete an unused section | `Section` ID stable; create links offering/master, update includes new capacity/room, delete records section name. Read-only visits do not emit equivalent writes. |
| XM-06 | [Curriculum Setup](curriculum_setup_test_scenarios.md): create board → curriculum → group → subject version; assign/remove a subject mapping; edit/delete eligible fixtures | Match `Board`, `Curriculum`, `SubjectGroup`, `SubjectVersion`, `SubjectMapping` to their own IDs. Mapping create carries `subjectId` and `classYearOfferingId`; removal `DELETE` may have `{}` details. |
| XM-07 | [Enrollment](enrollment_manager_test_scenarios.md): add a student enrollment, change roll/status, then transfer an eligible enrollment | `Enrollment`: create vs update-existing uses the returned enrollment ID; status change is `STATE_CHANGE`; transfer is `UPDATE` with `details.action=TRANSFER`. Compare source/destination to the actual enrollment, not just displayed action. |
| XM-08 | [Promotion](promotion_engine_test_scenarios.md): bulk-promote a mixed eligible/skipped roster and compare outcomes | `UPDATE`/`Enrollment`, entity ID **target offering**, `details.action=BULK_PROMOTE`; reconcile affected students with response and `promotion_records`. A summary event is not evidence that every selected student advanced. |
| XM-09 | [ID Cards](id_card_management_test_scenarios.md): create template, publish, edit published version, archive eligible version | `IdCardTemplate`: `CREATE`, `PUBLISH`, `VERSION_CREATE` when forked (otherwise `UPDATE`), `ARCHIVE`; check version IDs rather than assuming the original ID throughout. |
| XM-10 | ID Cards: import a small batch, issue a separate batch, change one issued card's status and reprint it | Match `BULK_IMPORT`/`IdCardImportBatch`, `ISSUE`/`IssuedCardBatch`, `STATE_CHANGE` and `REPRINT`/`IssuedCard`; reprint count increments in details. Distinguish batch IDs from individual card IDs. |
| XM-11 | ID Cards: upload a synthetic student photo; separately preview or download an already-rendered card without issuing a batch | Upload creates `UPDATE`/`StudentPhoto` keyed by student with `bytes` and `mime`. Browser-only capture/download has no audit writer of its own. If issuance was also called, reconcile that independent batch event. |
| XM-12 | Dashboard recent activity: create a known recent event; use a fixture for a warning/failure | Compare dashboard API's newest eight audit IDs with menu/API. Dashboard query joins current user data and projects literal `success`; report differences from stored actor/status. Other tenants must not appear. |
| XM-13 | Security sessions: with a disposable QA session, revoke it using the supported admin flow; repeat for the now-missing session | First successful revoke: `SECURITY_EVENT`/`session`, `details.action=revoke_session`, revoked user ID. Missing session returns `404`; no second success. Menu groups the first event under StateChange. |
| XM-14 | Negative/retry: submit a duplicate board code; retry a previously successful create with same code; issue two distinct valid edits concurrently | Rejected duplicate returns `409` and no extra success create. Each committed edit retains its actor and payload; order by evidence, not screen position. A `FAILURE` row is not required unless the writer explicitly emits one. |
| XM-15 | No-writer baseline: use search/sort in Audit Log, view an ID-card template list, or open a photo already uploaded | Compare SQL before/after for the specific operation. These reads have no corresponding mutation writer. If policy requires read/view auditing, record a coverage gap separately from missed writes. |

## 8. Database validation and reconciliation

Use **pgAdmin Query Tool** or `psql` with read-only access to the QA database. First run this lookup and identify the event for your test operation:

```sql
SELECT tenant_id, id AS audit_event_id, entity_id, entity_type, action, created_at
FROM audit_logs
ORDER BY created_at DESC NULLS LAST, id DESC
LIMIT 20;
```

Copy `tenant_id`, `audit_event_id`, and `entity_id` from the matching row into the three quoted values below. The all-zero UUIDs are valid examples and normally match nothing. For an event without an entity ID, skip the entity-history query. Run the whole block in the same query window; `SET LOCAL` lasts only for this transaction.

```sql
BEGIN TRANSACTION READ ONLY;
SET LOCAL audit_check.tenant = '00000000-0000-0000-0000-000000000000';
SET LOCAL audit_check.event  = '00000000-0000-0000-0000-000000000000';
SET LOCAL audit_check.entity = '00000000-0000-0000-0000-000000000000';
SHOW TIME ZONE;
SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = current_schema() AND table_name = 'audit_logs'
ORDER BY ordinal_position;
SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = current_schema() AND tablename = 'audit_logs';

SELECT * FROM audit_logs
WHERE tenant_id = current_setting('audit_check.tenant')::uuid
  AND id = current_setting('audit_check.event')::uuid;
SELECT id, user_id, action, entity_type, entity_id, details, status, created_at
FROM audit_logs WHERE tenant_id = current_setting('audit_check.tenant')::uuid
  AND entity_id = current_setting('audit_check.entity')::uuid
ORDER BY created_at DESC NULLS LAST, id DESC;
SELECT count(*) AS tenant_total FROM audit_logs WHERE tenant_id = current_setting('audit_check.tenant')::uuid;
SELECT action, status, count(*) FROM audit_logs WHERE tenant_id = current_setting('audit_check.tenant')::uuid
GROUP BY action, status ORDER BY action, status;
SELECT entity_type, count(*) FROM audit_logs WHERE tenant_id = current_setting('audit_check.tenant')::uuid
GROUP BY entity_type ORDER BY count(*) DESC LIMIT 10;
SELECT created_at::date AS day, count(*) FROM audit_logs
WHERE tenant_id = current_setting('audit_check.tenant')::uuid AND created_at >= now() - interval '14 days'
GROUP BY day ORDER BY day;
ROLLBACK;
```

| ID | Setup / test data | Steps | Expected result / gap to check |
|---|---|---|---|
| DB-01 | Migrated database | 1. Run metadata queries. 2. Compare types/defaults and tenant/user foreign keys to migrations. 3. Inspect indexes on tenant, user, date and entity. | Correct schema for modern reads/writes; `action` required; status default does not imply a status enum. Capture drift before interpreting test failures. |
| DB-02 | Modern and legacy QA schemas or equivalent logger fixtures | 1. Log a valid synthetic event via the writer in each. 2. Read columns present in each schema. 3. Try list, search and stats. | Modern stores `details`/actor/status; legacy fallback stores `module`/`new_value`. Successful fallback does not guarantee that modern search/stats work on old columns. On upgraded legacy rows check whether default `{}`/`SUCCESS` obscures old payload or unknown status. |
| DB-03 | Isolated integration fixture with audit writes unavailable; no tenant case separately | 1. Simulate both insert attempts failing. 2. Perform an audited operation. 3. Compare business result, SQL count and server log. 4. Invoke logger fixture without a tenant. | Business operation can succeed with no audit row; final error logged. Without tenant, logger returns without inserting. Report missing durable history; do not mark business success as audit success. |
| DB-04 | Stable tenant fixtures incl. outside 14-day window and both spellings of state change | 1. Run aggregate SQL above. 2. Compare all stats fields and filtered list total. 3. Repeat in empty tenant. | Count over same population and timezone. Raw actions reconcile individually; note `STATE_CHANGE` omission in status-change summary. Tied entity frequencies need not have identical top-ten ordering. |
| DB-05 | Two equal timestamps at page boundary; second run with an intervening insert | 1. Read adjacent pages and compare unique IDs to SQL in a quiet fixture. 2. Repeat with new event between requests. | No loss/duplication in stable data is the acceptance target. API orders only by `created_at`; ties lack a deterministic secondary key. Offset paging with concurrent writes can shift results; label the cause. |
| DB-06 | Existing QA history for a deleted business entity | 1. Read history before/after eligible deletion. 2. Re-login and re-read by audit UUID. 3. Inspect effective grants/triggers for intended DB service/read-only roles. | Past rows survive entity deletion and application restart. Read-only role cannot change history. Absence of a UI edit button does not establish DB-level immutability; document actual protections versus policy. |
| DB-07 | Production-sized synthetic dataset | 1. Measure list page 1, a deep page, nonblank search, stats and capped export. 2. Inspect `EXPLAIN (ANALYZE, BUFFERS)` for representative read-only queries in QA. | Correct counts, tenant isolation and bounded list/export sizes under load. Compare timings with the team's SLA; record dataset, plan, latency and failures rather than inventing a threshold. |

## 9. Run order and completion criteria

1. Start with DB-01, UI-01, XM-01 and API-07 to prove one complete write/read path. Continue with NEG-01–05 before treating the menu as suitable for administrative use.
2. Run the remaining UI, API, field, producer and DB cases. Use distinct fixtures for destructive lifecycle steps. Report mock-only, legacy-only and policy-dependent cases separately.
3. Reconcile discrepancies by **tenant + audit UUID + business entity ID + time window**. Classify them as business operation not committed, missing durable event, event outside the latest 50, API filtering failure, mapping/display mismatch or access-policy violation.
4. Treat foreign-tenant disclosure, unauthorized access under the approved policy, wrong actor/entity, and missing or misleading durable success history as priority findings. Record each unresolved result with case ID, evidence and owner; this plan itself is not a passing test report.
