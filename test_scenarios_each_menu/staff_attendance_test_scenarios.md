# Staff Attendance Module — Comprehensive Test & Validation Scenarios

This document covers **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, **Boundary/Concurrency/Timezone Scenarios**, **Linkable (Cross-Module) Scenarios**, **Database/Data-Integrity Scenarios**, and **RBAC/Security** for the **Staff Attendance** feature across the **Frontend (React + Zustand)**, **Backend (Express + PostgreSQL)**, and **Database (`staff_attendance`, `staff`, `attendance_status`)**.

> **Scope note (important):** This document began as an analysis of a **read + local-state mock** (no persistence, fabricated `Present`). A remediation has since been **implemented** (see **Implementation status** below). Scenarios distinguish:
>
> - **Current build** — what the original code did (a defect) vs what now ships.
> - **Intended / post-fix** — the contract the feature must satisfy.
>
> Every gap is tracked in **Section 9 (Current Codebase Gaps & Remediation)**.
>
> ### Implementation status (remediation applied)
>
> - **Migration `031_staff_attendance_alignment.sql`** (idempotent; applied & verified on PostgreSQL 18): `attendance_status + half_day`; FK `staff_attendance.staff_id → staff(id) ON DELETE CASCADE` (was `users(id)`); `marked_by`, `created_at`, `updated_at`; `check_out >= check_in`; `(tenant_id,date)`, `(tenant_id,staff_id,date)`, `(marked_by)` indexes; `updated_at` trigger.
> - **Backend `hr.js`**: `GET /api/hr/attendance` now `LEFT JOIN staff_attendance` for the **selected date** (nothing fabricated, strict calendar date, `has_attendance`, `recordedCount`); **`POST /api/hr/attendance/mark`** bulk transactional upsert (`ON CONFLICT`, check-in auto/8:00, clear-on-absent, strict ISO timestamps, `half_day`, tenant + inactive/terminated guards, `marked_by`, audit); **`PATCH /api/hr/attendance/:id`** with status-transition semantics; **`DELETE /api/hr/attendance/:id`**; **`GET /api/hr/attendance/summary`**; **`GET /api/hr/attendance/staff/:staffId`**; write role `super_admin/school_admin/admin/hr_manager`. End-to-end smoke-tested.
> - **Frontend `hrStore.ts`**: `markAttendance` → `POST /hr/attendance/mark`, `updateAttendance` → `PATCH /hr/attendance/:id`, `fetchAttendance(date)`, no `Math.random()` IDs, no fabricated `Present`, `excused→Excused`, `half_day→Half Day`, real `remarks`, backend status mapping. `unmarked` staff are not turned into `Present`.
> - **Frontend `StaffAttendance.tsx`**: local (not UTC) today; refetch on date; page reset on filter/search/date; `Half Day` button; time formatting; `Excused` badge; no `08:00 AM`.
> - **RBAC**: `/hr/attendance` wrapped in `RoleGate` (`super_admin`, `school_admin`, `admin`, `hr_manager`).

---

## 1. Module Reference & Attendance Lifecycle

### 1.1 UI Route, Menu & Access

- **Route**: `/hr/attendance` → `StaffAttendance` lazy-loaded in [router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx) and mounted with `wrap(...)`.
- **Menu label**: `Staff Attendance` under the **HR & STAFF** group in [RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx).
- **Sidebar variants**: the HR group is repeated for the admin layout, the admin/HR variant, and the `hr_manager` case (three separate blocks).
- **Dashboard shortcut**: `{ label: 'Staff Attendance', path: '/hr/attendance' }` in [roleDashboardConfig.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/dashboard/data/roleDashboardConfig.ts).
- **Page title / subtitle**: `Staff Attendance` / `Manage daily attendance and timesheets for staff members.`
- **Route guard**: **None.** Unlike `/hr/staff` (wrapped in `RoleGate` for `super_admin`, `school_admin`, `admin`, `hr_manager`), `/hr/attendance` is reachable by any authenticated user who can render the layout. This is a security gap → **SEC-01**.
- **Sibling HR items**: Staff Directory (`/hr/staff`), Leave Management (`/hr/leave`), Payroll (`/hr/payroll`).

### 1.2 Zustand Store

[hrStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts)

| Item | Detail |
|---|---|
| State | `staffList: Staff[]`, `attendanceRecords: AttendanceRecord[]`, `isLoading`, `error` |
| Fetch | `fetchHRData()` → `Promise.allSettled([GET /hr/staff?status=all&limit=100, GET /hr/leave, GET /hr/attendance])` |
| Staff limit | Hard-coded `limit: 100`; no follow-up page fetch |
| Attendance read | `GET /hr/attendance` **+ `fetchAttendance(date)` sends `date`** (after remediation) |
| Mark | `markAttendance(records)` → `POST /hr/attendance/mark`, server-returned record, **no `Math.random()`** (after remediation) |
| Update | `updateAttendance(id, patch)` → `PATCH /hr/attendance/:id`, server-returned record (after remediation) |
| Local IDs | Server-issued attendance UUIDs (was `Math.random()`, now removed) |
| Mapper | `mapAttendanceRow()` maps a real attendance row; **no fabricated `Present`**; `half_day`→`Half Day`, `excused`→`Excused`; `remarks`→`notes` (after remediation) |
| Date | Local calendar date, **not** UTC `toISOString()` (after remediation) |
| Error surface | Only `staffRes` rejection populates `error`; nothing in the UI renders it |

**UI component internals** ([StaffAttendance.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffAttendance.tsx)):

- `selectedDate` defaults to `new Date().toISOString().split('T')[0]` (**UTC**, not local time).
- Date input is a native `<input type="date">` with no `min`, `max`, `required`, or holiday/weekend rule.
- Search matches **staff name only** (case-insensitive), not employee number, role, email, or phone.
- Department filter options are derived from the **unfiltered** `staffList` (includes inactive staff).
- Active rows exclude only `status === 'Inactive'`; `On Leave` staff remain markable.
- Sortable columns: **Staff Member**, **Department**, **Status**, **Check In**, **Check Out** (asc/desc toggle).
- Status/check-in/check-out sorting pulls values from `currentRecords` (today/selected-date records).
- Client pagination: `itemsPerPage = 10`; page is **not reset** when search/filter/date changes.
- Quick Mark buttons: **Present**, **Absent**, **Late** only. `Half Day` exists in the type union and handler signature but has **no button**.
- Marking sets `checkIn = '08:00 AM'` for `Present`/`Late`/`Half Day` (a display string, not an ISO timestamp).
- No check-in/check-out editing, no notes/remarks editing, no bulk mark, no export.
- No loading spinner, no error banner, no success toast, no confirmation dialog.
- `handleMarkStatus` is fire-and-forget: no `try/catch`, no `await`.

### 1.3 Backend API Surface (current)

[hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js), mounted at `/api/hr`; `/api/staff` aliases the same router.

| # | Endpoint | Verb | Auth / Roles | Used by UI | Behavior (current build) |
|---|---|---|---|---|---|
| A1 | `/api/hr/attendance` | GET | `verifyToken` + `resolveTenant`; roles: `super_admin`, `school_admin`, `admin`, `hr_manager`, `teacher`, `librarian`, `hostel_warden`, `transport_manager`, `accountant` | **Yes** | **`?date` honored**; active staff `LEFT JOIN staff_attendance` for that date; returns `has_attendance`, `attendance_id`, `status`, `check_in`, `check_out`, `remarks`, `marked_by`, `attendance_date`; **nothing fabricated**; `recordedCount`; strict calendar-date `400`; no pagination |
| A2 | `/api/hr/attendance/mark` | POST | `super_admin`, `school_admin`, `admin`, `hr_manager` | **Yes** | Bulk transactional upsert `{ date, records:[{staffId,status,checkIn?,checkOut?,notes?}] }`; `ON CONFLICT (staff_id,date)`; `present/absent/late/half_day/excused`; check-in auto `08:00` & clear-on-absent; strict ISO timestamps; `check_out>=check_in`; tenant + inactive/terminated guards; `marked_by`; audit; `201` |
| A3 | `/api/hr/attendance/:id` | PATCH | `super_admin`, `school_admin`, `admin`, `hr_manager` | **Yes** | Update status/check-in/out/notes; status-transition semantics; tenant-scoped; `404`; audit |
| A4 | `/api/hr/attendance/:id` | DELETE | `super_admin`, `school_admin`, `admin` | No (store has no delete) | Remove a mark; tenant-scoped; `404`; audit |
| A5 | `/api/hr/attendance/summary` | GET | `STAFF_READ_ROLES` | No | `{ present,absent,late,half_day,excused }` counts for a date |
| A6 | `/api/hr/attendance/staff/:staffId` | GET | `STAFF_READ_ROLES` | No | Per-staff history `?from&to`; tenant-scoped; `400`/`404` |

- **Date handling**: strict `validateDate()` round-trip; rejects impossible dates (`2026-02-30`) and bad formats → `400`. (Original bug: `new Date()` accepted `2026-02-30`.)
- **Audit**: attendance create/update/delete now call `logAudit` (`entityType: staff_attendance`).
- **`marked_by`** attribution; **`created_at`/`updated_at`**.
- **Still not done**: no check-out UI, no leave auto-marking, no payroll LOP, no `excused` UI, no >100-staff paging, no holiday calendar (see Section 9; non-blocking).

### Original (pre-remediation) API state

The original `GET /api/hr/attendance` validated but ignored `?date`, returned only active staff, and there were **no** POST/PATCH/DELETE endpoints; `staff_attendance` was referenced only in schema files. See Section 9.

### 1.4 Database Tables

**`staff_attendance`** — defined in [006_attendance.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/006_attendance.sql) + [031_staff_attendance_alignment.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/031_staff_attendance_alignment.sql) and [pgadmin_full_schema.sql](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql).

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | `uuid_generate_v4()` |
| `tenant_id` | UUID → `tenants(id)` ON DELETE CASCADE | Tenant scope |
| `staff_id` | UUID → **`staff(id)`** ON DELETE CASCADE | **FK corrected** in migration 031 (was `users(id)`); matches UI `staff.id` |
| `date` | DATE NOT NULL | Attendance day |
| `check_in` | TIMESTAMPTZ | Real timestamp; `08:00 AM` rejected; ordering enforced |
| `check_out` | TIMESTAMPTZ | `CHECK (check_out IS NULL OR check_in IS NULL OR check_out >= check_in)` |
| `status` | `attendance_status` default `present` | Enum now `present`, `absent`, `late`, `excused`, **`half_day`** |
| `biometric_id` | VARCHAR(50) | Optional |
| `remarks` | TEXT | Maps to `notes` in the UI; `≤1000` at API |
| `marked_by` | UUID → `users(id)` ON DELETE SET NULL | Attribution (added 031) |
| `created_at` / `updated_at` | TIMESTAMPTZ | Added 031; `updated_at` trigger |
| `UNIQUE(staff_id, date)` | | Upsert target |

**`staff`** — [008_hr.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/008_hr.sql) + [029_staff_directory_alignment.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/029_staff_directory_alignment.sql).

- `id` UUID PK (the value the UI and `/api/hr/staff` return).
- `user_id` UUID → `users(id)` (nullable, **not** the same as `staff.id`).
- `employee_number`, `first_name`, `last_name`, `department`, `designation`, `status`, `is_active`, `joining_date`, `salary`, `salary_paise`.
- `staff_attendance.staff_id → staff(id)` (migration 031); no longer references `users(id)`. `marked_by → users(id)`. `staff.user_id → users(id)` remains nullable/unrelated.

**Enum**: `attendance_status AS ENUM ('present', 'absent', 'late', 'excused', 'half_day')`.

**Indexes**: `idx_staff_attendance_date`, `idx_staff_attendance_tenant_date (tenant_id,date)`, `idx_staff_attendance_tenant_staff_date (tenant_id,staff_id,date)`, `idx_staff_attendance_marked_by`, `uq_staff_tenant_pk ON staff(tenant_id,id)`.

### 1.5 Intended Status Lifecycle & Data Flow

```
                 ┌────────── edit / re-mark ──────────┐
                 ▼                                    │
[Not Marked] ── mark ──> Present / Absent / Late / Half Day
                 │                                    │
                 └── late arrival ──> Late            │
                 └── partial day ──> Half Day          │
                 └── leave approved ──> On Leave/Absent (cross-module)
```

Intended write flow:

```
StaffAttendance UI
  → hrStore.markAttendance()/updateAttendance()
    → POST/PATCH /api/hr/attendance
      → tenant-scoped INSERT ... ON CONFLICT (staff_id, date) DO UPDATE
        → staff_attendance (+ audit log + optional payroll signal)
```

Current write flow (after remediation):

```
StaffAttendance UI
  → hrStore.markAttendance()/updateAttendance()
    → POST /api/hr/attendance/mark | PATCH /api/hr/attendance/:id
      → tenant-scoped INSERT ... ON CONFLICT (staff_id, date) DO UPDATE | UPDATE
        → staff_attendance (+ audit log)
```

Original (pre-remediation) write flow: `markAttendance`/`updateAttendance` only mutated an in-memory array (lost on reload).

---

## 2. Positive Scenarios

### POS-01: Load the Staff Attendance Console
- **Precondition**: Authenticated admin/HR user; tenant has active staff; backend reachable.
- **Steps**:
  1. Navigate to `/hr/attendance`.
  2. Component mounts and calls `fetchHRData()`.
- **Expected (current build)**:
  - `GET /api/hr/staff?status=all&limit=100` → `200`.
  - `GET /api/hr/attendance` → `200 { success: true, date, count, data: [...] }`.
  - Table renders 10 rows per page with columns **Staff Member**, **Department**, **Status**, **Check In**, **Check Out**, **Quick Mark**.
  - Row avatar shows the staff initial; role shown under the name.
  - No console errors.
- **Expected (post-fix)**:
  - `GET /api/hr/attendance?date=<selectedDate>` returns staff **plus** their stored status/check-in/check-out.
  - Unmarked staff show `Not Marked`, **not** a fabricated `Present`.

### POS-02: Default Date Is Today
- **Steps**: Open the page without touching the date input.
- **Expected**: Date control shows the current local calendar date; records for that date render.
- **Actual risk**: `toISOString()` uses UTC. For IST (UTC+5:30) users between 00:00 and 05:29 local time, the control shows **yesterday** → **TZ-01**.

### POS-03: Search Staff by Name
- **Steps**: Type `pri` in **Search staff by name...**; then clear it.
- **Expected**:
  - Case-insensitive substring match on `staff.name`.
  - Works with department filter and sort active.
  - Clearing restores the full list.
  - Non-matching term shows `No staff members found matching your search.`
- **Actual**: Works, but only name is searchable; `employee_number`, role, email are ignored → **FLD-07**.

### POS-04: Filter by Department
- **Steps**: Open the department dropdown; choose a department; then `All Departments`.
- **Expected**:
  - Only active staff in the selected department render.
  - Dropdown is populated with `All` + unique departments.
  - `All Departments` restores everyone.
- **Actual risk**: Options are built from `staffList` **before** the inactive filter, so a department containing only inactive staff is selectable and yields an empty table → **NEG-15**.

### POS-05: Combine Search + Department Filter
- **Steps**: Select `Science`, then type a name that exists in another department.
- **Expected**: Intersection of both filters; empty state when no match.
- **Actual**: Works logically, but page number is not reset → **NEG-13**.

### POS-06: Sort Each Column
- **Steps**: Click **Staff Member**, **Department**, **Status**, **Check In**, **Check Out** twice each.
- **Expected**:
  - First click ascending, second descending.
  - Arrow flips between `ChevronUp` and `ChevronDown` and turns amber for the active column.
  - Status/check-in/check-out sort against the selected date's records; unmarked (`''`) sorts first ascending.
  - Sorting composes with search + department filter.
- **Actual risk**: comparator is string-based on mixed types; `undefined`, `''`, and time strings (`08:00 AM` vs `09:30 AM`) can order incorrectly → **FLD-10**.

### POS-07: Paginate Staff
- **Precondition**: More than 10 active staff match the filters.
- **Steps**: Use page numbers, Previous, Next.
- **Expected**:
  - 10 rows per page.
  - Footer reads `Showing X to Y of Z entries`.
  - Previous disabled on page 1; Next disabled on the last page.
  - Footer hidden when `totalPages <= 1`.
- **Actual**: Works, but page is not reset on filter/search/date change → **NEG-13**.

### POS-08: Mark an Unmarked Staff Member Present (intended)
- **Precondition**: Staff has no record for the selected date.
- **Steps**: Click the green check (title `Mark Present`).
- **Expected (current build)**:
  - Row badge becomes `Present`; Check In shows `08:00 AM`; button highlights emerald.
- **Expected (post-fix)**:
  - `POST /api/hr/attendance/mark` returns `201` with the saved record.
  - Row persists after `F5`.
  - `staff_attendance` has one row for `(staff_id, date)` with `status='present'`, `check_in` set, `marked_by` set.
- **Actual**: UI-only; refresh loses it → **GAP-01**.

### POS-09: Mark Absent
- **Steps**: Click the red x (`Mark Absent`).
- **Expected**: Badge `Absent`, rose styling, no check-in; persisted.
- **Actual**: UI-only; if a record already exists, the previous `checkIn` is **retained** → **NEG-11**.

### POS-10: Mark Late
- **Steps**: Click the amber clock (`Mark Late`).
- **Expected**: Badge `Late`, amber styling, check-in recorded, persisted.
- **Actual**: UI-only.

### POS-11: Change an Existing Status
- **Precondition**: Staff already marked for the selected date.
- **Steps**: From `Present`, click `Absent`, then `Late`, then `Present` again.
- **Expected**:
  - Each click updates the same `(staff_id, date)` row (upsert, no duplicate).
  - Check-in rules: Present/Late ensure a check-in; Absent clears check-in; Half Day records partial.
  - Only one record per staff per day.
- **Actual**: `updateAttendance` merges `{ status }` only; check-in is never cleared/set on transitions → **NEG-11**.

### POS-12: Check-In Auto-Population
- **Steps**: Mark Present or Late for a previously unmarked staff member.
- **Expected**: `checkIn` displays a time; backend stores a real timestamp (`YYYY-MM-DDTHH:mm:ss+offset`), not the literal `08:00 AM`.
- **Actual**: Stores the string `08:00 AM` client-side; nothing reaches PostgreSQL → **DB-08**.

### POS-13: Switch Dates
- **Steps**: Mark a few staff today, choose yesterday, then return to today.
- **Expected (current build)**: Today's selections reappear from in-memory state; yesterday shows all `Not Marked`.
- **Expected (post-fix)**:
  - Each date loads its own persisted records.
  - Returning to a date restores exactly the saved statuses.
  - No cross-date bleed.
- **Actual**: `selectedDate` only filters the in-memory array; `GET /hr/attendance` is never re-called with the date → **GAP-03**.

### POS-14: Empty State
- **Precondition**: Search/filter yields zero rows.
- **Steps**: Type a non-existent name.
- **Expected**: Centered `No staff members found matching your search.`; pagination hidden.
- **Actual**: Works when `filteredStaff.length === 0`. But if the page index is stale, the table can be blank **while** `filteredStaff.length > 0` and no empty message appears → **NEG-13**.

### POS-15: Inactive Staff Hidden
- **Precondition**: One staff has `status='Inactive'`.
- **Steps**: Load the page and search for that staff.
- **Expected**: Inactive staff never appear and cannot be marked.
- **Actual**: Correct on the frontend (`staff.status !== 'Inactive'`), and the API also returns only active staff.

### POS-16: On-Leave Staff Visibility
- **Precondition**: Staff `status='on_leave'`.
- **Steps**: Load the page.
- **Expected (current build)**: Staff appears (only `Inactive` is excluded) with `Not Marked` because `/hr/attendance` omits non-active staff.
- **Expected (post-fix)**: On-leave staff either show `On Leave` (auto-derived from approved leave) or are excluded from marking, per policy → **LNK-02**.

### POS-17: Tenant-Scoped Read
- **Precondition**: Tenant A and Tenant B each have staff.
- **Steps**: Authenticate as Tenant A and load the page.
- **Expected**: Only Tenant A staff and records are returned; no client-supplied `tenant_id` can broaden scope.
- **Actual**: `GET /hr/attendance` filters `s.tenant_id = $1` from the resolved token — correct for reads. Writes do not exist yet.

### POS-18: Persistence After Refresh (expected)
- **Steps**: Mark several staff, then hard refresh (`F5`).
- **Expected**: Statuses and times reload from PostgreSQL.
- **Actual**: All marks vanish and every active staff reverts to `Present` for today (fabricated mapping) → **GAP-01/GAP-02**.

### POS-19: Bulk Mark (expected)
- **Precondition**: 20 unmarked staff.
- **Steps**: Select all and `Mark Present` in one action.
- **Expected**: Single bulk request, atomic upsert, partial-failure reporting.
- **Actual**: No multi-select or bulk endpoint → **GAP-08**.

### POS-20: Date Boundary Across Timezones
- **Steps**: Set the OS clock to 00:15 IST (+05:30) and load the page; repeat at 23:50 IST.
- **Expected**: Selected date equals the local calendar day at both times; backend stores the same day.
- **Actual**: UTC date via `toISOString()` can differ by one day → **TZ-01**.

### POS-21: 100-Staff Boundary
- **Precondition**: Tenant has exactly 100 active staff, then 101.
- **Steps**: Load the page and count entries.
- **Expected**: All staff are reachable (server pagination or full fetch).
- **Actual**: `GET /hr/staff?limit=100` caps the store; the 101st staff never appears → **NEG-16**.

### POS-22: `GET /api/hr/attendance` Contract (current)
- **Steps**: `GET /api/hr/attendance?date=2026-12-04`.
- **Expected (current build)**:
  - `200 { success: true, date: "2026-12-04", count: N, data: [{ staff_id, employee_number, first_name, last_name, department }] }`.
  - `date` is echoed only; the payload is identical for every valid date.
- **Expected (post-fix)**: Payload includes `status`, `check_in`, `check_out`, `remarks`, `marked_by`, and the response varies by date.

---

## 3. Negative Scenarios

### NEG-01: Unauthenticated Access
- **Steps**: Call `GET /api/hr/attendance` with no token/cookie; open `/hr/attendance` in a private window.
- **Expected**:
  - API → `401 { success: false, message: "Authentication required." }`.
  - UI redirects to `/login` (axios 401 interceptor on refresh failure).
- **Actual**: Middleware enforces auth; UI route is unguarded but the data call fails → **SEC-01**.

### NEG-02: Insufficient Role
- **Steps**: As `student`, `parent`, or `accountant`, call `GET /api/hr/attendance`.
- **Expected**:
  - `403 Insufficient permissions.` for roles outside `STAFF_READ_ROLES`.
  - UI hides HR menu for disallowed roles.
- **Actual**: `student`/`parent` are blocked server-side; `accountant` is allowed. No write endpoints exist to test `403` on.

### NEG-03: Cross-Tenant Access (IDOR)
- **Steps**: As Tenant A, request `?date=...` and (once implemented) `PATCH /api/hr/attendance/:id` using a Tenant B record ID.
- **Expected**: `404` (not `403`) for foreign IDs; list stays tenant-scoped.
- **Actual**: Reads safe; no write path to verify → **SEC-04**.

### NEG-04: Invalid Date Format
- **Steps**: Call `GET /api/hr/attendance?date=12/04/2026`, `2026-1-1`, `abc`, `null`, `2026-13-01`.
- **Expected**: `400 date must use YYYY-MM-DD format`; no 500.
- **Actual**: Regex catches most; `2026-13-01` → `Invalid Date` → `400`. Pass.

### NEG-05: Impossible Calendar Date
- **Steps**: `GET /api/hr/attendance?date=2026-02-30` and `2026-04-31`.
- **Expected**: `400` (strict calendar validation).
- **Actual**: `new Date('2026-02-30')` rolls over to March 2 and passes → **GAP-06**.

### NEG-06: Empty / Blank Date (UI)
- **Steps**: Clear the date input (native date inputs can emit `''`).
- **Expected**: Fall back to today or show a validation message; no silent empty table.
- **Actual**: `selectedDate=''` → `currentRecords` empty → every row shows `Not Marked`; no message → **GAP-07**.

### NEG-07: Future / Far-Past Date
- **Steps**: Select `2099-01-01` and `1900-01-01`; mark staff.
- **Expected**: Policy decision — either block future dates and dates before joining date, or explicitly allow with a warning.
- **Actual**: Both accepted; marks allowed locally for any date → **FLD-01**.

### NEG-08: Invalid / Missing Staff ID
- **Steps (post-fix API)**: `POST /api/hr/attendance/mark` with `staffId` absent, `0`, `-1`, `1.5`, `"abc"`, or a non-UUID.
- **Expected**: `400` with a clear `staffId` error; nothing inserted.
- **Actual**: No endpoint → `404`. Cannot validate today → **BLOCKED**.

### NEG-09: Non-Existent / Foreign Staff
- **Steps**: Use a well-formed UUID that does not exist, or one from another tenant.
- **Expected**: `404 Staff member not found` (do not leak existence).
- **Actual**: No endpoint → **BLOCKED**.

### NEG-10: Inactive / Terminated Staff Marking
- **Steps**: Force a request for an `inactive`/`terminated` staff member.
- **Expected**: `409 Cannot mark attendance for inactive/terminated staff`.
- **Actual**: UI hides inactive staff, but there is no server-side guard (no write API) → **GAP-10**.

### NEG-11: Stale Check-In on Status Change
- **Precondition**: Staff marked `Present` (check-in `08:00 AM`).
- **Steps**: Click `Absent`, then `Late`; inspect Check In.
- **Expected**:
  - `Absent` clears check-in.
  - `Late` sets/keeps a valid check-in.
  - `Present` with no prior check-in sets one.
- **Actual**: `updateAttendance` merges only `{ status }`; `08:00 AM` remains on `Absent` → **GAP-05**.

### NEG-12: Double-Click / Rapid Re-Mark
- **Steps**: Double-click `Present`, then quickly `Absent`.
- **Expected**: Idempotent upsert; one row per `(staff_id, date)`; last write wins with an audit entry.
- **Actual**: Local appends are guarded by `find`, so no duplicates locally, but there is no server idempotency → **CON-01**.

### NEG-13: Stale Page Index
- **Precondition**: 30+ staff; go to page 3.
- **Steps**: Type a search that yields < 10 results.
- **Expected**: Page resets to 1 and rows render.
- **Actual**: `currentPage` stays 3, the slice is empty, `filteredStaff.length > 0`, so **no empty-state message** appears → blank table. **GAP-04**.

### NEG-14: Special / Long Search Input
- **Steps**: Search `<script>alert(1)</script>`, `%`, `_`, emoji, 10,000 characters.
- **Expected**: Rendered as text (React escapes), no crash, input capped.
- **Actual**: React escapes; no length cap or debounce → **FLD-07**.

### NEG-15: Department With Only Inactive Staff
- **Steps**: Select a department whose members are all inactive.
- **Expected**: The option is absent, or selecting it shows the empty state.
- **Actual**: Option exists (derived pre-filter); table is blank with the empty message. Minor UX defect → **GAP-09**.

### NEG-16: >100 Staff Truncation
- **Steps**: Seed 150 active staff; load the page.
- **Expected**: All staff reachable via pagination/search.
- **Actual**: Store fetches only 100; remaining staff are invisible with no warning → **GAP-11**.

### NEG-17: API Failure / Partial Failure
- **Steps**: Stop the backend; or return `500` for `/hr/attendance` only.
- **Expected**: Error banner + retry; staff list still usable.
- **Actual**: `Promise.allSettled` keeps old state; `error` is set only for `staffRes`; the UI renders **nothing** (no spinner/banner) → **GAP-12**.

### NEG-18: Malformed / Oversized Payload (post-fix)
- **Steps**: `POST` invalid JSON, `status: "HALF_DAY"`, `checkIn: "not-a-time"`, 10 MB body.
- **Expected**: `400` validation, body-size limit, no 500.
- **Actual**: Endpoint absent → **BLOCKED**; still assert the global JSON error handler returns `400`.

### NEG-19: Marking Without Selected Date
- **Steps**: Clear the date, then mark a staff member.
- **Expected**: Blocked with `Select a valid date`.
- **Actual**: Creates an in-memory record with `date: ''` that is unreachable by any date filter → orphan local state → **GAP-07**.

### NEG-20: Reload / Logout Loses Marks
- **Steps**: Mark staff, navigate to Staff Directory, return; then log out and back in.
- **Expected**: Marks persist across navigation and sessions.
- **Actual**: Navigation within the SPA retains Zustand state only until reload; logout clears it. Nothing in PostgreSQL → **GAP-01**.

### NEG-21: Two Admins / Two Tabs
- **Steps**: Open two tabs, mark the same staff differently in each.
- **Expected**: Optimistic update + refetch/conflict resolution; audit records both attempts.
- **Actual**: Each tab has its own memory; no synchronization → **CON-02**.

### NEG-22: SQL Injection via Date / (future) Fields
- **Steps**: `?date=2026-12-04' OR '1'='1`; future `status`/`remarks` payloads with quotes.
- **Expected**: Parameterized queries only; `400` on invalid enum.
- **Actual**: Reads use `$1` binding and a regex pre-check; injection fails closed. Writes unverified → **SEC-05**.

### NEG-23: Duplicate Record via Race (post-fix)
- **Steps**: Fire two concurrent marks for the same `(staff_id, date)`.
- **Expected**: `ON CONFLICT (staff_id, date) DO UPDATE`; one row.
- **Actual**: No DB write path; unique constraint exists but is untested by the app → **DB-06**.

### NEG-24: `Half Day` via API / Direct Enum
- **Steps**: Send `status: "half_day"` (post-fix), or `INSERT ... 'half_day'` directly.
- **Expected**: Accepted and round-trips as `Half Day`.
- **Actual**: Enum lacks `half_day`; direct insert fails `invalid input value for enum` → **DB-04**.

---

## 4. Field-Level Validation Matrix

| # | Field | Control / Source | Allowed values | Validation rule (expected) | Current behavior | Severity |
|---|---|---|---|---|---|---|
| FLD-01 | `selectedDate` | Date input | Valid calendar date `YYYY-MM-DD` | Required; real date; no future (policy); not before joining date | Any date incl. impossible/future; empty allowed | High |
| FLD-02 | `date` (API) | Query param | `YYYY-MM-DD` | Strict round-trip validation | Regex + loose `Date`; `2026-02-30` passes | Medium |
| FLD-03 | `staffId` | Row action / API | UUID of an active staff in tenant | Required; exists; same tenant; active | No write API; frontend trusts row | High |
| FLD-04 | `status` | Quick Mark / API | `present`, `absent`, `late`, `half_day` (and `excused` if exposed) | Enum, case-normalized | UI uses Title Case; DB enum lacks `half_day`; no API | Critical |
| FLD-05 | `checkIn` | Auto / API | ISO timestamp `YYYY-MM-DDTHH:mm:ss±hh:mm` | Valid time; <= checkOut | Literal `08:00 AM` string | High |
| FLD-06 | `checkOut` | (no UI) / API | ISO timestamp | Valid; >= checkIn | Not supported | High |
| FLD-07 | `searchTerm` | Search box | 0–100 chars | Trim; case-insensitive; name + employee no. + role | Name only; no max/debounce | Low |
| FLD-08 | `departmentFilter` | Select | `All` or an existing department | Must exist in tenant | Built from unfiltered list | Low |
| FLD-09 | `remarks` / `notes` | (no UI) / API | 0–1000 chars | Trim; length cap; optional | Not supported | Medium |
| FLD-10 | Sort keys | Header click | `name`, `department`, `status`, `checkIn`, `checkOut` | Deterministic, null-last, time-aware | String compare; mixed types | Low |
| FLD-11 | `page` | Pagination | Integer ≥ 1, ≤ totalPages | Clamp/reset on filter change | Not reset | Medium |
| FLD-12 | `limit` (fetch) | Store | 1–100 | Server pagination for >100 | Hard cap 100, no paging | High |
| FLD-13 | `status` filter (staff list) | API | `all`, `active`, `inactive`, `on_leave`, `terminated` | Enum | `all` used by UI | — |
| FLD-14 | `markedBy` | Auth context | Current user UUID | Server-derived; never client-supplied | Column absent | High |
| FLD-15 | `tenantId` | Auth context | Resolved tenant UUID | Server-derived; never trusted from body | Reads safe; writes absent | Critical |
| FLD-16 | `biometricId` | Integration | ≤50 chars | Optional; unique per device policy | Unused | Low |
| FLD-17 | Duplicate `(staff, date)` | Upsert | Exactly one row | Unique + `ON CONFLICT` | Never exercised | High |
| FLD-18 | `checkOut >= checkIn` | DB/API | Boolean | Reject inverted times | No constraint | Medium |
| FLD-19 | Timezone | Date/time fields | Store UTC, display local | Explicit conversion | UTC `toISOString()` + `08:00 AM` | High |
| FLD-20 | Bulk payload | (post-fix) | 1–500 records | Validate every row; atomic or partial report | Unsupported | Medium |

---

## 5. Boundary, Concurrency & Timezone Scenarios

### BND-01: Staff Count Boundaries
- **Matrix**: 0, 1, 9, 10, 11, 99, 100, 101.
- **Expected**: Correct pagination/footer at each; 0 → empty state; 101 → all reachable.
- **Actual**: 101+ truncated at fetch → **GAP-11**.

### BND-02: Page Boundaries
- **Steps**: On the last page, click Next; on page 1, click Previous; click every numbered page.
- **Expected**: Buttons disable correctly; no blank page; page count = `ceil(filtered/10)`.
- **Actual**: Works until filters change (stale page) → **NEG-13**.

### BND-03: Date Boundaries
- **Steps**: First day of month, last day of month, leap day `2028-02-29`, year boundary `2026-12-31` → `2027-01-01`.
- **Expected**: No off-by-one; records keyed by exact local day.
- **Actual**: UTC drift near midnight → **TZ-01**.

### BND-04: Long Names / Unicode
- **Steps**: 100-char names, emoji, Devanagari, RTL text.
- **Expected**: No layout break; search works; DB `VARCHAR(100)` truncation prevented at API.
- **Actual**: Names come from staff API (validated ≤100 each); UI may overflow.

### CON-01: Same Staff, Rapid Clicks
- **Steps**: Programmatically click Present/Absent 20× in 2 seconds.
- **Expected**: Debounce or idempotent upsert; final state deterministic.
- **Actual**: Local merges are synchronous; no server race yet → **NEG-12**.

### CON-02: Multi-Tab / Multi-Admin
- **Steps**: Two sessions mark the same staff/date differently.
- **Expected**: Last-write-wins with audit + refresh on focus; or version conflict (`409`).
- **Actual**: Independent memory; divergence invisible → **NEG-21**.

### CON-03: Concurrent Bulk + Single Mark
- **Steps (post-fix)**: Bulk mark all Present while another admin marks one Absent.
- **Expected**: Deterministic ordering; audit trail preserves both.
- **Actual**: Unsupported → **BLOCKED**.

### TZ-01: UTC vs Local Day
- **Steps**: At 00:15 and 23:50 IST, compare the date shown, the date stored, and `SELECT CURRENT_DATE`.
- **Expected**: All three agree on the local business day; store explicit timezone or `DATE` in local day.
- **Actual**: `new Date().toISOString()` uses UTC → can be ±1 day; backend default also UTC → **GAP-13**.

### TZ-02: Check-In Timestamp Ambiguity
- **Steps**: Mark Present at 08:00 local; inspect what would be stored.
- **Expected**: `2026-12-04T08:00:00+05:30` (or UTC equivalent).
- **Actual**: `'08:00 AM'` string; PostgreSQL `TIMESTAMPTZ` would interpret it against the DB session timezone → **DB-08**.

### TZ-03: DST / Server Timezone Change
- **Steps**: Change the DB session timezone; reload.
- **Expected**: Stored instants unchanged; display converts to user locale.
- **Actual**: No stored data; theoretical only.

### TZ-04: Month/Year Reporting Boundary
- **Steps**: Mark on the last day of a month; query a monthly summary.
- **Expected**: Record falls in exactly one month.
- **Actual**: No summary endpoint → **BLOCKED**.

### TZ-05: Partial-Day (Half Day) Duration
- **Steps**: Mark Half Day; expect `0.5` day for payroll.
- **Expected**: `0.5` day weight; check-out optional.
- **Actual**: Unreachable/unsupported → **DB-04 / LNK-03**.

---

## 6. Linkable (Cross-Module) Scenarios

### LNK-01: Staff Attendance ↔ Staff Directory (`/hr/staff`)
- **Steps**:
  1. Create a staff member in Staff Directory.
  2. Load Staff Attendance.
  3. Deactivate the staff member; reload attendance.
- **Expected**:
  - New active staff appears immediately with `Not Marked`.
  - Deactivated staff disappears (or is read-only with history).
  - Department/role changes propagate.
- **Actual**: Works for create (new active staff appears). Deactivation removes from API; **but attendance history is lost from view**, and >100 staff are truncated → **GAP-11**.

### LNK-02: Staff Attendance ↔ Leave Management (`/hr/leave`)
- **Precondition**: Approved leave for staff on date D.
- **Steps**: Load attendance for D; attempt to mark Present.
- **Expected**:
  - Row shows `On Leave` (or `Absent` per policy).
  - Direct `Present` is blocked or flagged as a conflict.
  - Cancelling/rejecting leave restores markability.
- **Actual**: No integration; approved leave is ignored and the staff member is markable → **GAP-14**.

### LNK-03: Staff Attendance ↔ Payroll (`/hr/payroll`)
- **Precondition**: Payroll run for a month with absences/late/half-days.
- **Steps**: Generate payroll (`POST /api/payroll/runs/:id/generate`).
- **Expected**:
  - Absences/half-days feed loss-of-pay (LOP) or deduction components.
  - Late marks optionally map to a policy deduction.
  - Payslip shows attendance summary and LOP.
- **Actual**: `payroll.js` generation reads salary structures only; **zero attendance references** → **GAP-14**.

### LNK-04: Staff Attendance ↔ Dashboard
- **Steps**: Open the role dashboard; compare "Staff Attendance" KPI/shortcut with the Attendance page.
- **Expected**: Present/absent/late counts match the selected date; the shortcut deep-links to `/hr/attendance`.
- **Actual**: Shortcut works; no attendance KPI is wired → **GAP-14**.

### LNK-05: Staff Attendance ↔ Audit Log (`/admin/audit-log`)
- **Steps**: Mark/change attendance (post-fix); open Audit Log.
- **Expected**: `CREATE`/`UPDATE` entries with entity `staff_attendance`, actor, old/new status, date, IP.
- **Actual**: No audit calls for attendance; no writes → **GAP-14**.

### LNK-06: Staff Attendance ↔ Reports (`/reports/attendance`)
- **Steps**: Open Attendance Reports; compare data.
- **Expected**: Staff attendance analytics (daily %, monthly register, absenteeism) available or clearly separated from student reports.
- **Actual**: `/api/reports/attendance` queries `student_attendance` only; no staff report → **GAP-14**.

### LNK-07: Staff Attendance ↔ Notifications / Communication
- **Steps**: Mark a staff member Absent for N consecutive days.
- **Expected**: Configurable alert to HR/manager (and optionally the staff member).
- **Actual**: No notification hook → **GAP-14**.

### LNK-08: Staff Attendance ↔ Holidays / Academic Calendar
- **Steps**: Mark attendance on a declared holiday/weekend.
- **Expected**: Blocked or auto-marked `Holiday`; holiday excluded from payroll LOP.
- **Actual**: No staff holiday calendar; any date is markable → **GAP-07**.

### LNK-09: Staff Attendance ↔ Biometric / Device Import
- **Steps**: Insert a device punch with `biometric_id`.
- **Expected**: Matched to staff, derives check-in/out/status, deduped per day.
- **Actual**: `biometric_id` column unused; no ingestion path → **GAP-14**.

### LNK-10: Staff Attendance ↔ User Accounts / Roles
- **Steps**: Link a `staff` row to `users.id`; compare `staff.id` vs `staff.user_id`.
- **Expected**: Attendance FK uses `staff.id` (or a resolved `user_id`) consistently.
- **Actual**: Schema FK points to `users(id)` while the UI uses `staff.id` → **DB-02**.

### LNK-11: Staff Attendance ↔ Tenant Lifecycle
- **Steps**: Create/delete a tenant with attendance rows.
- **Expected**: Cascade delete; no orphans; cross-tenant reads blocked.
- **Actual**: `ON DELETE CASCADE` in full schema, none in migration 006; no rows exist → **DB-03**.

### LNK-12: Staff Attendance ↔ Student Attendance Menu
- **Steps**: Compare `/attendance` (student) and `/hr/attendance` (staff).
- **Expected**: Clearly separate datasets, labels, and permissions.
- **Actual**: Separate routes; student attendance is fully persistent, staff attendance is mock — confusing parity gap → **GAP-01**.

### LNK-13: Staff Attendance ↔ Salary Structures
- **Steps**: Change a staff member's salary structure; mark absences.
- **Expected**: Only the current structure applies to the affected payroll period.
- **Actual**: No attendance-to-payroll link at all → **GAP-14**.

### LNK-14: Staff Attendance ↔ Onboarding / Offboarding
- **Steps**: Staff joins mid-month; another leaves mid-month.
- **Expected**: Attendance only from `joining_date`; terminated staff history retained read-only.
- **Actual**: No joining-date guard; terminated staff vanish from the active-only API → **GAP-10**.

---

## 7. Database & Data-Integrity Scenarios

### DB-01: Table & Enum Existence
- **Steps**:
  ```sql
  SELECT to_regclass('public.staff_attendance');
  SELECT enumlabel FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  WHERE t.typname = 'attendance_status' ORDER BY enumsortorder;
  ```
- **Expected**: Table exists; enum = `present, absent, late, excused, half_day`.
- **Actual**: Table exists; **`half_day` missing**.

### DB-02: FK Target Mismatch (`staff_attendance.staff_id → users.id`)
- **Steps**:
  ```sql
  SELECT s.id AS staff_id, s.user_id, u.id AS user_row
  FROM staff s LEFT JOIN users u ON u.id = s.id;
  -- attempt the write the UI would make:
  INSERT INTO staff_attendance (tenant_id, staff_id, date, status)
  VALUES ('<tenant>', '<staff.id>', CURRENT_DATE, 'present');
  ```
- **Expected**: FK references `staff(id)` (or the API resolves `user_id` before insert).
- **Actual**: Insert fails `violates foreign key constraint` whenever `staff.id <> users.id` → **Critical blocker** for persistence.

### DB-03: Tenant FK & Cascade
- **Steps**: Delete a tenant with attendance rows; delete a staff member.
- **Expected**: `tenant_id` and `staff_id` cascade or restrict per retention policy; no orphans.
- **Actual**: Full schema cascades on both; migration 006 has no `ON DELETE` for `tenant_id`. Inconsistent across environments → **GAP-15**.

### DB-04: Enum Domain Gap (`half_day`, `excused`)
- **Steps**:
  ```sql
  INSERT INTO staff_attendance (tenant_id, staff_id, date, status)
  VALUES ('<tenant>', '<staff>', CURRENT_DATE, 'half_day');
  ```
- **Expected**: Accepted (UI supports `Half Day`).
- **Actual**: `invalid input value for enum attendance_status: "half_day"`. `excused` is accepted but maps to `Present` in the UI → **data corruption**.

### DB-05: Status Round-Trip Mapping
- **Steps**: Insert each enum value; read via `mapAttendanceRow`.
- **Expected**: `present→Present`, `absent→Absent`, `late→Late`, `half_day→Half Day`, `excused→Excused/Leave`.
- **Actual**: Unknown values default to `Present`; `excused` shows `Present` → **GAP-02**.

### DB-06: Uniqueness / Upsert
- **Steps**: Insert twice for `(staff_id, date)`; test `ON CONFLICT (staff_id, date) DO UPDATE`.
- **Expected**: One row per staff per day; upsert updates status/times.
- **Actual**: `UNIQUE(staff_id, date)` exists; **not tenant-scoped** (safe only because `staff_id` is a UUID), and no app upsert.

### DB-07: Check-Out Ordering
- **Steps**: Insert `check_in = 17:00`, `check_out = 09:00`.
- **Expected**: `CHECK (check_out IS NULL OR check_out >= check_in)` rejects it.
- **Actual**: No constraint; invalid durations accepted.

### DB-08: Timestamp Type vs UI Value
- **Steps**: Insert `check_in = '08:00 AM'`.
- **Expected**: Rejected or parsed against the business timezone deterministically.
- **Actual**: PostgreSQL may coerce it to today 08:00 in the session timezone; timezone-dependent and lossy.

### DB-09: `remarks` vs UI `notes`
- **Steps**: Save a note from the UI (post-fix).
- **Expected**: Persist to `remarks` and round-trip as `notes`.
- **Actual**: No note UI and no mapping/write.

### DB-10: Missing Audit Columns
- **Steps**:
  ```sql
  SELECT column_name FROM information_schema.columns
  WHERE table_name = 'staff_attendance';
  ```
- **Expected**: `marked_by`, `created_at`, `updated_at` present.
- **Actual**: None exist → cannot attribute or audit changes.

### DB-11: Missing Tenant/Date Index
- **Steps**: `EXPLAIN ANALYZE SELECT ... WHERE tenant_id=$1 AND date=$2`.
- **Expected**: Index scan on `(tenant_id, date)` (and `(tenant_id, staff_id, date)`).
- **Actual**: Only `date` indexed; multi-tenant queries scan broadly.

### DB-12: Tenant/Staff Consistency
- **Steps**: Insert attendance with `tenant_id = A` and a `staff_id` belonging to tenant B.
- **Expected**: Rejected via composite FK `(tenant_id, staff_id)` or a trigger.
- **Actual**: Only the `staff_id` FK is enforced; cross-tenant pairing possible.

### DB-13: Orphan Rows
- **Steps**: Delete a `users` row referenced by attendance; delete a `staff` row.
- **Expected**: Cascade/restrict per policy; no dangling references.
- **Actual**: `users` delete cascades; `staff` delete does not touch the row (and the row may reference a different table entirely).

### DB-14: Historical Retention / Soft Delete
- **Steps**: Terminate a staff member; query prior attendance.
- **Expected**: History retained and readable in reports; not deleted.
- **Actual**: History table unused; API hides non-active staff, so history is invisible.

### DB-15: Direct SQL Invalid Status
- **Steps**: `UPDATE ... SET status = 'HALF_DAY'`.
- **Expected**: Enum rejects it; API normalizes input.
- **Actual**: Enum rejects (good), but there is no API to normalize, and `half_day` is missing.

### DB-16: Concurrency / Serialization
- **Steps**: Two sessions upsert the same `(staff_id, date)` simultaneously.
- **Expected**: Deterministic single row; last writer wins; no deadlock.
- **Actual**: Unique constraint would arbitrate, but no app transaction path exists.

### DB-17: Biometric Uniqueness
- **Steps**: Two staff rows with the same `biometric_id`; duplicate device punches.
- **Expected**: Unique/partial index or dedupe policy.
- **Actual**: No index; duplicates possible once ingestion is built.

### DB-18: Migration Drift
- **Steps**: Compare `006_attendance.sql` vs `pgadmin_full_schema.sql` vs live DB (`\d staff_attendance`).
- **Expected**: Identical definitions (FK actions, enum, indexes, columns).
- **Actual**: Cascade and enum definitions differ between files; live schema may match either → **GAP-15**.

---

## 8. RBAC & Security Scenarios

### SEC-01: Frontend Route Authorization
- **Steps**: As `teacher`, `student`, `parent`, `accountant`, request `/hr/attendance` directly by URL.
- **Expected**: `RoleGate` restricts to `super_admin`, `school_admin`, `admin`, `hr_manager` (or a defined read-only policy).
- **Actual**: No `RoleGate`; any authenticated layout user can open the page. Data still requires a permitted role → **GAP-16**.

### SEC-02: Read Role Matrix
- **Steps**: Call `GET /api/hr/attendance` as every role.
- **Expected**: Only `STAFF_READ_ROLES` succeed; all others `403`.
- **Actual**: Enforced by `requireRole`; `accountant`/`librarian`/`warden`/`transport_manager`/`teacher` are allowed by design.

### SEC-03: Write Role Matrix (post-fix)
- **Steps**: `POST`/`PATCH` as `teacher`, `hr_manager`, `school_admin`, `student`.
- **Expected**: Writes limited to `school_admin`/`admin`/`hr_manager`; `403` otherwise.
- **Actual**: No write endpoints to test → **BLOCKED**.

### SEC-04: Cross-Tenant IDOR (writes)
- **Steps**: As Tenant A, `PATCH` a Tenant B attendance ID.
- **Expected**: `404`, no mutation.
- **Actual**: Unverifiable until writes exist → **BLOCKED**.

### SEC-05: Injection
- **Steps**: Inject SQL/quotes into `date`, `staffId`, `status`, `remarks`.
- **Expected**: Parameterized queries; enum whitelist; `400`.
- **Actual**: Reads parameterized; writes absent. Add regression tests when built.

### SEC-06: PII Exposure
- **Steps**: Inspect the attendance payload for phone/email/salary.
- **Expected**: Minimum necessary fields only.
- **Actual**: `GET /hr/attendance` returns name, employee number, department — acceptable. Staff list call returns phone/email (used elsewhere) — ensure no over-sharing to lower roles.

### SEC-07: Rate Limiting / Abuse
- **Steps**: Burst 1,000 mark requests (post-fix).
- **Expected**: Rate limit + idempotency key; no duplicate rows.
- **Actual**: N/A.

### SEC-08: Session / Token Handling
- **Steps**: Expired token, invalid tenant claim, missing tenant.
- **Expected**: `401`/`400`; UI redirects.
- **Actual**: `verifyToken` + `resolveTenant` enforce this; verify no fallback tenant is used.

---

## 9. Current Codebase Gaps & Remediation

> **Note:** Gaps **GAP-01, GAP-02, GAP-03, GAP-04, GAP-05, GAP-06, GAP-07 (future-date + holiday + blank-date), GAP-08, GAP-09, GAP-10 (inactive/terminated + joining-date), GAP-11, GAP-12, GAP-13, GAP-15 (DB), GAP-16, GAP-17, GAP-18** and **GAP-14 (audit + leave-conflict + payroll LOP + summary/history reports)** are **resolved by the remediation**. Remaining open items are narrower: **GAP-07 weekend auto-policy** (holiday + future + blank blocked; no auto weekend rule), **GAP-14 `excused`→payroll distinction & `On Leave` staff-status auto-derivation**, **check-in/out uses `window.prompt` (functional, not polished inline editor)**. **SEC-07** now has per-endpoint `attendanceWriteLimiter` + global limiter. **GAP-14 notifications**, **biometric ingestion** (`POST /attendance/biometric`), **leave→attendance auto-mark `excused`** are implemented. The table below records the original analysis + fix guidance.

| ID | Severity | Area | Gap | Evidence | Recommended fix |
|---|---|---|---|---|---|
| GAP-01 | **Critical** | Frontend/Backend | Marks are never persisted | `markAttendance`/`updateAttendance` only `set(...)` in `hrStore.ts`; no POST/PATCH in `hr.js` | Add tenant-scoped `POST /api/hr/attendance/mark` + `PATCH /api/hr/attendance/:id`; call from store with optimistic update + rollback |
| GAP-02 | **Critical** | Backend/Store | Staff list is mapped as `Present` attendance | `GET /hr/attendance` returns staff rows; `mapAttendanceRow` defaults missing status to `Present` | Return a LEFT JOIN with real status/times; default to `null` (`Not Marked`), never `Present` |
| GAP-03 | **Critical** | Frontend/Backend | Date filter is cosmetic | `fetchHRData` never sends `date`; server ignores it | Refetch on date change with `?date=`; server filters joined records |
| GAP-04 | High | Frontend | Stale page index yields blank table | `currentPage` not reset on search/filter/date change | Reset to page 1 in each filter handler / `useEffect` |
| GAP-05 | High | Frontend | Stale check-in on status change | `updateAttendance(id, { status })` only | Recompute check-in/out per status on the server; clear on Absent |
| GAP-06 | Medium | Backend | Impossible dates accepted | Loose `new Date(date)` check | Reuse strict `validateDate()` round-trip helper |
| GAP-07 | High | Frontend | Blank/future date and holiday marking allowed | No `min`/`max`/required; no holiday calendar | Add validation + policy; block non-working days |
| GAP-08 | Medium | Frontend/Backend | No bulk mark | No multi-select or bulk endpoint | Add bulk endpoint (1–500 rows, transactional/partial report) |
| GAP-09 | Low | Frontend | Department option from inactive staff | `departments` built before filtering | Build options from filtered active staff |
| GAP-10 | High | Backend | No inactive/terminated/joining-date guard | No write API | Reject inactive/terminated; enforce `joining_date` |
| GAP-11 | High | Frontend/Backend | 100-staff cap | `limit: 100`, no paging | Server pagination or fetch-all loop; show total |
| GAP-12 | Medium | Frontend | No loading/error UX | `isLoading` unused; no banner/toast | Add skeleton, error banner, retry, toast |
| GAP-13 | High | Frontend | UTC date drift | `toISOString().split('T')[0]` | Use local-date formatter (`en-CA`) or explicit timezone |
| GAP-14 | High | Cross-module | No leave/payroll/report/audit/notification links | `staff_attendance` unreferenced anywhere | Add leave conflict check, LOP feed, staff attendance reports, audit, alerts |
| GAP-15 | Medium | Database | Schema drift + enum gap | 006 vs full schema; no `half_day` | Add idempotent migration: align FK to `staff(id)`, add `half_day`, timestamps, `marked_by`, constraints, indexes |
| GAP-16 | High | Security | No frontend route guard | `/hr/attendance` lacks `RoleGate` | Wrap with `RoleGate` matching `hr/staff`; hide menu for others |
| GAP-17 | Medium | Frontend | `Half Day` unreachable & `excused` invisible | No button; enum mapping | Add Half Day control; map `excused` explicitly |
| GAP-18 | Low | Frontend | Search limited to name; no debounce/cap | `staff.name` only | Include employee number/role; debounce; max length |

### Recommended backend contract (post-fix)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/hr/attendance?date=YYYY-MM-DD` | Staff + attendance (LEFT JOIN), paginated |
| `POST` | `/api/hr/attendance/mark` | Bulk upsert `{ date, records: [{ staffId, status, checkIn?, checkOut?, notes? }] }` |
| `PATCH` | `/api/hr/attendance/:id` | Update one record (status/times/notes) |
| `DELETE` | `/api/hr/attendance/:id` | Remove a mark (admin only, audited) |
| `GET` | `/api/hr/attendance/summary?date=` | Present/absent/late/half-day/not-marked counts |
| `GET` | `/api/hr/attendance/staff/:staffId?from=&to=` | Per-staff history |

### Recommended migration outline

```sql
-- 031_staff_attendance_alignment.sql (idempotent)
ALTER TYPE attendance_status ADD VALUE IF NOT EXISTS 'half_day';

ALTER TABLE staff_attendance
  DROP CONSTRAINT IF EXISTS staff_attendance_staff_id_fkey;

ALTER TABLE staff_attendance
  ADD CONSTRAINT staff_attendance_staff_id_fkey
  FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;

ALTER TABLE staff_attendance
  ADD COLUMN IF NOT EXISTS marked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE staff_attendance
  DROP CONSTRAINT IF EXISTS chk_staff_attendance_time_order;
ALTER TABLE staff_attendance
  ADD CONSTRAINT chk_staff_attendance_time_order
  CHECK (check_out IS NULL OR check_in IS NULL OR check_out >= check_in);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_tenant_date
  ON staff_attendance (tenant_id, date);
CREATE INDEX IF NOT EXISTS idx_staff_attendance_tenant_staff_date
  ON staff_attendance (tenant_id, staff_id, date);

-- Backfill/normalize any pre-existing rows before enabling NOT NULLs.
```

> **Data caveat:** if legacy rows already reference `users(id)`, migrate them to `staff.id` via `staff.user_id` before swapping the FK, and verify counts in both tables.

---

## 10. Test Execution Checklist

### 10.1 Prerequisites / Seed Data

- Tenant A with departments `Science`, `Mathematics`, `Administration`.
- Staff matrix:

| Fixture | Status | Purpose |
|---|---|---|
| `STF-ACT-01` | active | Happy path |
| `STF-ACT-02..11` | active | Pagination page 1/2 |
| `STF-ACT-12..100` | active | 100 cap |
| `STF-ACT-101` | active | 101st truncation check |
| `STF-LEAVE-01` | on_leave | On-leave visibility |
| `STF-INACT-01` | inactive | Hidden/guard |
| `STF-TERM-01` | terminated | History/guard |
| `STF-NOUSER-01` | active, `user_id` null | FK mismatch probe |
| `STF-USER-01` | active, `user_id = staff.id` | FK success probe |

- Attendance fixtures (insert via SQL or intended API): present, absent, late, half-day, excused; one staff with two dates; one duplicate attempt.

### 10.2 SQL Verification Queries

```sql
-- Rows for a tenant/date
SELECT sa.id, sa.staff_id, s.employee_number,
       sa.date, sa.status, sa.check_in, sa.check_out,
       sa.marked_by, sa.created_at
FROM staff_attendance sa
LEFT JOIN staff s ON s.id = sa.staff_id
WHERE sa.tenant_id = :tenant AND sa.date = :date
ORDER BY s.employee_number;

-- Duplicate guard
SELECT staff_id, date, COUNT(*)
FROM staff_attendance
WHERE tenant_id = :tenant
GROUP BY staff_id, date
HAVING COUNT(*) > 1;

-- Cross-tenant integrity
SELECT sa.id
FROM staff_attendance sa
JOIN staff s ON s.id = sa.staff_id
WHERE sa.tenant_id <> s.tenant_id;

-- Invalid times
SELECT id FROM staff_attendance
WHERE check_out IS NOT NULL AND check_in IS NOT NULL
  AND check_out < check_in;

-- Enum inventory
SELECT enumlabel FROM pg_enum e
JOIN pg_type t ON t.oid = e.enumtypid
WHERE t.typname = 'attendance_status';
```

### 10.3 Sample API Requests (PowerShell)

```powershell
$base = "http://localhost:5000/api"
$h = @{ Authorization = "Bearer $env:TOKEN" }

# Current read (date ignored)
Invoke-RestMethod "$base/hr/attendance?date=2026-12-04" -Headers $h

# Current write attempt (expected gap: 404)
Invoke-RestMethod "$base/hr/attendance/mark" -Method Post -Headers $h `
  -ContentType "application/json" `
  -Body '{"date":"2026-12-04","records":[{"staffId":"<uuid>","status":"present"}]}'

# Invalid date
Invoke-RestMethod "$base/hr/attendance?date=2026-02-30" -Headers $h

# Tenant isolation (compare Tenant A vs B tokens)
Invoke-RestMethod "$base/hr/attendance" -Headers @{ Authorization = "Bearer $env:TOKEN_B" }
```

### 10.4 Scenario Status Legend

| Code | Meaning |
|---|---|
| `PASS` | Behavior matches the intended contract |
| `FAIL` | Behavior differs from the contract |
| `BLOCKED` | Cannot execute until the write API/migration exists |
| `N/A` | Not applicable to the current build |
| `TBD` | Policy decision required (future dates, holidays, half-day rules) |

### 10.5 Sign-Off Matrix

| Area | Scenario IDs | Total | Pass | Fail | Blocked | Owner | Date |
|---|---|---|---|---|---|---|---|
| Positive | POS-01…POS-22 | 22 | | | | | |
| Negative | NEG-01…NEG-24 | 24 | | | | | |
| Field-level | FLD-01…FLD-20 | 20 | | | | | |
| Boundary/Concurrency/Timezone | BND-01…BND-04, CON-01…CON-03, TZ-01…TZ-05 | 12 | | | | | |
| Cross-module | LNK-01…LNK-14 | 14 | | | | | |
| Database | DB-01…DB-18 | 18 | | | | | |
| RBAC/Security | SEC-01…SEC-08 | 8 | | | | | |
| **Total** | | **118** | | | | | |

### 10.6 Release Acceptance Criteria

The Staff Attendance feature is releasable only when:

1. **GAP-01, GAP-02, GAP-03** are fixed — every mark persists, real records are returned, and dates are server-filtered.
2. **GAP-16** is fixed — the route is role-gated.
3. **DB-02/DB-04** are resolved — FK references `staff(id)` and `half_day` is a valid enum.
4. A mark survives `F5`, a new login, and a second browser.
5. Two concurrent marks produce exactly one row per `(staff_id, date)`.
6. Cross-tenant reads/writes return `404` and never leak data.
7. Audit Log records create/update/delete with actor, date, and status changes.
8. Payroll generation consumes absences/half-days per the agreed LOP policy (or the omission is explicitly documented and accepted).
