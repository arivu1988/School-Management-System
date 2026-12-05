# Leave Management Module — Comprehensive Test & Validation Scenarios

This document covers **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, **Linkable (Cross-Module) Scenarios**, and **Database/Data-Integrity Scenarios** for the **Leave Management** feature across the **Frontend (React + Zustand)**, **Backend (Express + PostgreSQL)**, and **Database (`staff_leave_requests`, `staff_leave_balances`)**.

> Scope note: The shipped UI at `/hr/leave` is a **review console** (list, search, filter, sort, paginate, approve, reject). Leave submission, balance configuration, cancellation, and reports currently exist only as backend APIs. Scenarios are therefore split between "UI-observable" and "API-only" expectations, and every API-only gap is tracked in **Section 7**.

---

## 1. Module Reference & Leave Lifecycle

### 1.1 UI Route, Menu & Access

- **Route**: `/hr/leave` → `LeaveManagement` lazy-loaded in [router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx) and mounted inside the authenticated layout with `wrap(...)`.
- **Menu label**: `Leave Management` under the **HR & STAFF** group in [RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx). The group is repeated for the admin/HR role layouts (multiple sidebar blocks).
- **Sibling HR items**: Staff Directory (`/hr/staff`), Staff Attendance (`/hr/attendance`), Payroll (`/hr/payroll`).
- **Page title / subtitle**: `Leave Management` / `Review and manage staff leave requests.`

### 1.2 Zustand Store

[hrStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts)

| Item | Detail |
|---|---|
| State | `leaveRequests: LeaveRequest[]`, `isLoading` |
| Fetch | `fetchHRData()` → `Promise.allSettled([GET /hr/staff, GET /hr/leave, GET /hr/attendance])` |
| Create | `addLeaveRequest(request)` → `POST /hr/leave` |
| Review | `updateLeaveStatus(id, 'Approved')` → `PUT /hr/leave/:id/approve` |
| Review | `updateLeaveStatus(id, 'Rejected')` → `PUT /hr/leave/:id/reject` with `{}` body |
| Row mapper | `mapLeaveRow()` maps backend snake_case → UI `LeaveRequest` |
| UI type | `status: 'Pending' \| 'Approved' \| 'Rejected'` only |
| Pagination | Client-side, `itemsPerPage = 5` |

**UI component internals** ([LeaveManagement.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/LeaveManagement.tsx)):

- Search by **staff name only**, case-insensitive.
- Status filter options: `All`, `Pending`, `Approved`, `Rejected` (no `Cancelled`).
- Sortable columns: **Staff Member**, **Leave Type**, **Duration**, **Status**, **Applied On** (asc/desc toggle).
- Rows with `status === 'Pending'` show **Approve** (check) and **Reject** (x) actions; processed rows show `-`.
- Empty state: `No leave requests found` + `Try adjusting your search or filters.`
- `isLoading` is read but **not rendered**; there is no spinner/error banner.
- `updateLeaveStatus` is awaited with **no try/catch/toast**; failures surface as unhandled promise rejections and the row stays unchanged.

### 1.3 Backend API Surfaces (parallel implementations)

The feature has **two live backends plus a duplicate**. The UI talks to `/api/hr/*`; the richer validation logic lives in `/api/leave/*`.

| # | Endpoint | Verb | Auth / Roles | Used by UI | Notes |
|---|---|---|---|---|---|
| A1 | `/api/hr/leave` | GET | Any authenticated + tenant | **Yes** | Returns `{ success, count, data: [...] }`, ordered `created_at DESC`. Optional `?status`, `?staffId`. |
| A2 | `/api/hr/leave` | POST | Any authenticated + tenant | Via `addLeaveRequest` | Expects `fromDate`, `toDate`, `leaveType`, `reason`; inserts `from_date`, `to_date`, `days_count`. |
| A3 | `/api/hr/leave/:id/approve` | PUT | `super_admin`, `school_admin`, `admin`, `hr_manager` | **Yes** | Sets `approved_at`; **no** balance deduction, **no** pending guard, **no** transaction. |
| A4 | `/api/hr/leave/:id/reject` | PUT | Same as A3 | **Yes** | Sets `rejection_reason`; **no** pending guard. |
| B1 | `/api/leave` | POST | Any authenticated (cookie JWT) | No | Canonical contract: `staffId`, `leaveType`, `startDate`, `endDate`, `reason`; overlap check; terminated-staff check. |
| B2 | `/api/leave` | GET | Any authenticated | No | `?staffId`, `?status`; joins staff profile. |
| B3 | `/api/leave/:id` | GET | Any authenticated | No | Tenant-scoped single request. |
| B4 | `/api/leave/:id/cancel` | PATCH | Any authenticated | No | Only `pending` → `cancelled`. |
| B5 | `/api/leave/balances` | GET | Any authenticated | No | `?staffId`, `?year` (default current year). |
| B6 | `/api/leave/balances` | PUT | `school_admin` only | No | Upsert allocation for `casual`/`sick`/`earned`; rejects reduction below `used_days`. |
| B7 | `/api/leave/:id/approve` | PATCH | `school_admin` only | No | Transactional; deducts paid leave balances per calendar year; blocks non-pending/insufficient. |
| B8 | `/api/leave/:id/reject` | PATCH | `school_admin` only | No | Only pending; optional `reviewComment` ≤ 2000 chars. |
| B9 | `/api/leave/pending-approvals` | GET | `school_admin` only | No | Count + up to 50 oldest pending requests. |
| B10 | `/api/leave/reports/staff/:staffId/history` | GET | `school_admin` only | No | Optional `?year`; tenant-scoped staff lookup. |
| B11 | `/api/leave/reports/monthly` | GET | `school_admin` only | No | `?month=YYYY-MM`; summary + per-type counts. |
| B12 | `/api/leave/reports/annual` | GET | `school_admin` only | No | `?year`; balances, utilization %, request summary. |
| C1 | `/api/attendance/balances` | GET/PUT | Same as B5/B6 | No | **Duplicate** of balance routes. |
| C2 | `/api/attendance/:id/approve` / `:id/reject` | PATCH | `school_admin` | No | **Duplicate** of review routes. |

- `hr.js` middleware: `verifyToken` + `resolveTenant`; `requireRole` treats `school_admin` ⇄ `admin` as interchangeable.
- `leaveRouter.js` middleware: cookie-only `authenticateToken`; requires `decoded.sub`, `decoded.tenantId`, `decoded.roles`; `isSchoolAdmin()` checks only the literal `school_admin` role.
- Mounting: `/api/hr` → `hr.js`; `/api/leave` → `leaveRouter.js`; `/api/staff` alias → `hr.js` ([app.js](file:///c:/Users/srini/school-management/school-backend/src/app.js)).

### 1.4 Database Tables

Defined in [pgadmin_full_schema.sql](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql) and [008_hr.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/008_hr.sql).

**`staff_leave_requests`** (active)

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | `uuid_generate_v4()` |
| `tenant_id` | UUID → `tenants(id)` ON DELETE CASCADE | Tenant scope |
| `staff_id` | UUID → `staff(id)` ON DELETE CASCADE | Applicant |
| `leave_type` | VARCHAR(50) NOT NULL | Free text at DB level (`casual`/`sick`/`earned`/`unpaid`/`other` enforced by API B1 only) |
| `from_date` | DATE NOT NULL | Used by `hr.js` |
| `to_date` | DATE NOT NULL | Used by `hr.js` |
| `days_count` | INT | Set by `hr.js` on create |
| `reason` | TEXT | Optional at DB |
| `status` | VARCHAR(30) DEFAULT `'pending'` | No CHECK constraint |
| `rejection_reason` | TEXT | Set by `hr.js` reject |
| `approved_by` | UUID → `users(id)` | Not set by `hr.js` |
| `approved_at` | TIMESTAMPTZ | Set by `hr.js` approve |
| `created_at` / `updated_at` | TIMESTAMPTZ | Defaults `NOW()` |

**`staff_leave_balances`**

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `tenant_id`, `staff_id` | UUID FKs, cascade | |
| `leave_year` | SMALLINT NOT NULL | 2000–2200 enforced by API |
| `leave_type` | VARCHAR(50) NOT NULL | `casual`/`sick`/`earned` enforced by API |
| `allocated_days` | INT NOT NULL DEFAULT 12 | API allows 2 decimals → rounding risk |
| `used_days` | INT NOT NULL DEFAULT 0 | Incremented on canonical approval only |
| `UNIQUE (tenant_id, staff_id, leave_year, leave_type)` | | Enables upsert |

**Legacy/parallel tables**: `leave_types` and `leave_requests` (`from_date`/`to_date`/`leave_type_id`) from `008_hr.sql`; not read by the active UI or `leaveRouter.js`.

### 1.5 Status Lifecycle

```
                 ┌──────────── cancel (B4) ────────────┐
                 ▼                                     │
 [create] ──> pending ── approve (A3 / B7) ──> approved │
                 │                                     │
                 └── reject (A4 / B8) ───────> rejected │
                                                       │
 pending ──────────────────────────────────────────────┘
```

- Allowed stored statuses: `pending`, `approved`, `rejected`, `cancelled`.
- UI displays only `Pending`, `Approved`, `Rejected`; `cancelled` is coerced to `Pending` by `mapLeaveRow`.
- Only paid types (`casual`, `sick`, `earned`) consume a balance, and only through canonical **B7**.
- Day counting in **B7**: inclusive calendar days (`LEAST/GREATEST` per calendar year), weekends included; cross-year requests split per year.

---

## 2. Positive Scenarios

### POS-01: Load Leave Requests into the Review Console
- **Precondition**: Authenticated user with a valid tenant; at least 3 `staff_leave_requests` rows exist for the tenant.
- **Steps**:
  1. Navigate to `/hr/leave`.
  2. Component mounts and calls `fetchHRData()`.
- **Expected Result**:
  - `GET /api/hr/leave` returns `200 OK` with `{ success: true, count: N, data: [...] }`.
  - Table renders **Staff Member**, **Leave Type**, **Duration**, **Status**, **Applied On**, **Actions**.
  - Rows ordered by `created_at DESC` (newest first).
  - `Applied On` formats `created_at` as e.g. `Dec 4, 2026`.
  - No console errors.

### POS-02: Search by Staff Name
- **Steps**: Type `john` in **Search requests by name...**.
- **Expected Result**:
  - Filter is case-insensitive and matches `first_name + last_name` mapped to `req.name`.
  - Page resets to 1 on each keystroke.
  - Clearing the input restores all rows.
  - Non-matching query shows the empty state (`No leave requests found`).

### POS-03: Filter by Status
- **Steps**: Open **Filters**, select `Pending`, then `Approved`, then `Rejected`, then `All`.
- **Expected Result**:
  - List narrows to the chosen status each time.
  - Filter button shows `Filters (Pending)` etc. and adopts amber highlight while active.
  - Selecting a status closes the popover and resets page to 1.
  - `All` restores every request.

### POS-04: Sort Columns
- **Steps**: Click each sortable header twice (Staff Member, Leave Type, Duration, Status, Applied On).
- **Expected Result**:
  - First click = ascending, second = descending; arrow icon switches `ChevronUp`/`ChevronDown` and turns amber.
  - Sorting operates on the mapped values (`name`, `type`, `duration` string, `status`, `appliedOn`).
  - Sorting composes correctly with active search + status filter.

### POS-05: Paginate Results
- **Precondition**: More than 5 requests match current search/filter.
- **Steps**: Use page numbers, Previous, and Next.
- **Expected Result**:
  - 5 rows per page.
  - Footer reads `Showing X to Y of Z entries` correctly.
  - Previous disabled on page 1; Next disabled on last page.
  - Changing search/filter resets to page 1.
  - When `totalPages <= 1`, pagination footer is hidden.

### POS-06: Approve a Pending Request (UI path)
- **Precondition**: Target request has `status = 'pending'`; reviewer has `school_admin`/`admin`/`hr_manager`/`super_admin`.
- **Steps**:
  1. Click the green check on a pending row.
  2. Observe the row and network.
- **Expected Result**:
  - `PUT /api/hr/leave/:id/approve` returns `200 OK` with `{ success: true, message: "Leave request approved.", data: {...} }`.
  - Store updates the row to `Approved`; action buttons change to `-`.
  - Row persists as approved after refresh.
  - *(Canonical expectation)* balance `used_days` increases and `approved_by` is recorded — see **LNK/DB** sections for the gap.

### POS-07: Reject a Pending Request (UI path)
- **Steps**: Click the red x on a pending row.
- **Expected Result**:
  - `PUT /api/hr/leave/:id/reject` with `{}` returns `200 OK`.
  - Row becomes `Rejected`; actions change to `-`.
  - Legitimate rejections should persist the reviewer comment; the UI currently sends none (see **NEG-20**).

### POS-08: Create a Leave Request (HR contract)
- **Precondition**: Active staff member; caller authenticated.
- **Steps**:
  ```http
  POST /api/hr/leave
  Content-Type: application/json

  { "staffId": "<uuid>", "leaveType": "casual",
    "fromDate": "2026-12-10", "toDate": "2026-12-12",
    "reason": "Family function" }
  ```
- **Expected Result**:
  - `201 Created` with `{ success: true, message: "Leave request submitted.", data: {...} }`.
  - Row stored with `status='pending'` and `days_count = 3`.
  - Appears at the top of `/api/hr/leave` and on `/hr/leave`.

### POS-09: Create a Leave Request (Canonical `/api/leave` contract)
- **Steps**: `POST /api/leave` with `{ staffId, leaveType: "sick", startDate, endDate, reason }`.
- **Expected Result**:
  - `201 Created`; reason trimmed; status `pending`.
  - Rejects overlap (`409`) and terminated staff (`409`) as designed.
  - *Only works when the DB exposes `start_date`/`end_date`; see DB-08.*

### POS-10: Cancel a Pending Request
- **Steps**: `PATCH /api/leave/:id/cancel`.
- **Expected Result**:
  - `200 OK`; row becomes `cancelled`; `updated_at` refreshed.
  - Repeating the call returns `404 Pending leave request not found`.

### POS-11: Configure / Update a Leave Balance
- **Precondition**: Reviewer is `school_admin`; staff exists in tenant.
- **Steps**:
  ```json
  PUT /api/leave/balances
  { "staffId": "<uuid>", "leaveYear": 2026,
    "leaveType": "casual", "allocatedDays": 15 }
  ```
- **Expected Result**:
  - `200 OK`; `remaining_days = 15 - used_days`.
  - Repeating upserts the same `(tenant, staff, year, type)` row instead of duplicating.
  - Year defaults to current year and clamps to 2000–2200.

### POS-12: Read Balances
- **Steps**: `GET /api/leave/balances?year=2026` and `&staffId=<uuid>`.
- **Expected Result**:
  - `200 OK` with `year`, `count`, `balances[]` including `employee_number`, `first_name`, `last_name`, `remaining_days`.
  - Ordered by first name, last name, leave type.
  - Without `year`, uses current year.

### POS-13: Pending Approvals Report
- **Steps**: `GET /api/leave/pending-approvals` as `school_admin`.
- **Expected Result**:
  - `200 OK`; `count` is total pending for tenant; `requests` contains up to 50 oldest pending rows; `limit: 50`.
  - Ordered `created_at ASC`.

### POS-14: Staff Leave History Report
- **Steps**: `GET /api/leave/reports/staff/<staffId>/history?year=2026`.
- **Expected Result**:
  - `200 OK` with `staff`, `year`, `count`, `leaveHistory[]`.
  - Only requests overlapping the calendar year are returned, newest start date first.
  - Unknown/foreign staff → `404 Staff member not found`.

### POS-15: Monthly Leave Report
- **Steps**: `GET /api/leave/reports/monthly?month=2026-12`.
- **Expected Result**:
  - `200 OK` with `summary` (`total_requests`, `pending_requests`, `approved_requests`, `rejected_requests`, `cancelled_requests`, `approved_calendar_days`) and `byLeaveType[]`.
  - `approved_calendar_days` clips overlapping requests to the month boundaries.

### POS-16: Annual Leave Report
- **Steps**: `GET /api/leave/reports/annual?year=2026`.
- **Expected Result**:
  - `200 OK` with `balances[]` (allocated, used, remaining, `utilization_percent`) and `requestSummary[]` grouped by status/type.
  - `utilization_percent = 0` when allocation is 0.

### POS-17: Tenant-Scoped Read Isolation
- **Steps**: Seed requests under Tenant A and Tenant B; authenticate as Tenant A.
- **Expected Result**:
  - List, detail, balances, reports return only Tenant A data.
  - No `tenant_id` can be supplied by the client to broaden scope.

### POS-18: Persistence After Refresh
- **Steps**: Approve/reject a request, then hard refresh `F5`.
- **Expected Result**:
  - `fetchHRData()` rehydrates the same statuses from PostgreSQL.
  - Approved/rejected rows no longer show action buttons.

### POS-19: Empty & Boundary States
- **Steps**: Use a tenant with zero leave requests; or filter to a status with zero matches.
- **Expected Result**:
  - Table renders the empty state illustration + `No leave requests found`.
  - No pagination footer, no crashes, search/filter remain usable.

### POS-20: Cross-Year Paid Leave Approval (Canonical)
- **Precondition**: `earned` allowance exists for 2026 and 2027; request spans `2026-12-30` → `2027-01-02`.
- **Steps**: `PATCH /api/leave/:id/approve`.
- **Expected Result**:
  - Deducts 2 days from 2026 and 2 days from 2027.
  - Whole operation commits atomically; `reviewed_at`/`reviewed_by` set.

---

## 3. Negative Scenarios

### NEG-01: Unauthenticated Access
- **Steps**: Call `/api/hr/leave`, `/api/hr/leave/:id/approve`, `/api/leave`, `/api/leave/balances` with no token/cookie.
- **Expected Result**:
  - `401` with `{ success: false, message: "Authentication required." }` (hr.js) or `"Authentication required"` (leaveRouter).
  - UI redirects to `/login` via axios 401 interceptor after refresh fails.

### NEG-02: Insufficient Role
- **Steps**: As `teacher`/`student`/`parent`, call `PUT /api/hr/leave/:id/approve`, `PUT /api/hr/leave/:id/reject`, `PUT /api/leave/balances`, `GET /api/leave/pending-approvals`.
- **Expected Result**:
  - `403` with `Insufficient permissions.` (hr.js) or the endpoint-specific `Only school administrators ...` message (leaveRouter).
  - UI: `/hr/leave` page may load, but approve/reject clicks fail; 403 interceptor redirects to `/403`.
  - *Role-parity risk*: `hr_manager` can approve via A3 but not via B7 — see Section 7.

### NEG-03: Cross-Tenant Access
- **Steps**: As Tenant A, request Tenant B's leave `id`, `staffId`, `leaveYear` balances, or reports.
- **Expected Result**:
  - List filters to caller tenant.
  - Detail/approve/reject return `404` (not `403`, to avoid leaking existence).
  - Balances for foreign staff return empty, not another tenant's rows.

### NEG-04: Missing / Invalid `staffId`
- **Steps**: `POST /api/leave` with `staffId` absent, `0`, `-1`, `1.5`, `"abc"`, or huge value; `PUT /api/leave/balances` likewise.
- **Expected Result**:
  - `400` `A valid staffId is required`.
  - **Important**: `POST /api/hr/leave` with no `staffId` silently picks the first tenant staff — should be treated as a defect (**see 7-G1**), not a valid pass.

### NEG-05: Staff Not Found
- **Steps**: Use a well-formed but non-existent/foreign UUID.
- **Expected Result**:
  - `404 Staff member not found` (create via B1, balances B6, history B10).
  - `hr.js` POST inserts only if FK resolves; otherwise surfaces a 500 — should be a `400/404`.

### NEG-06: Terminated Staff Cannot Request Leave
- **Precondition**: `staff.status = 'terminated'`.
- **Steps**: `POST /api/leave`.
- **Expected Result**:
  - `409 Terminated staff cannot submit leave requests`.
  - `hr.js` has no such guard — test both and record the difference.

### NEG-07: Invalid Leave Type
- **Steps**: Submit `leaveType` = `maternity`, `Sick Leave`, `Casual`, `""`, `null`, or numeric.
- **Expected Result**:
  - B1 create → `400 Invalid leaveType` (allowed: `casual`, `sick`, `earned`, `unpaid`, `other`).
  - B6 balances → `400 leaveType must be casual, sick, or earned`.
  - DB accepts free text, so direct SQL insert of `maternity` succeeds — data integrity is API-only.
  - UI badge colors only map `Sick Leave`/`Casual Leave`/`Maternity Leave`/`Annual Leave`; lowercase API values fall through to the gray default (**see 7-F5**).

### NEG-08: Invalid Date Format
- **Steps**: Use `12/10/2026`, `2026-13-01`, `2026-02-30`, `2026-1-1`, empty, or non-string.
- **Expected Result**:
  - B1 → `400 Valid startDate and endDate are required; endDate must not precede startDate`.
  - `validDate()` enforces `YYYY-MM-DD` plus real-calendar round-trip.
  - DB `DATE` cast rejects garbage with a 500 if it ever reaches SQL — assert API blocks first.

### NEG-09: End Date Precedes Start Date
- **Steps**: `startDate = 2026-12-15`, `endDate = 2026-12-10`.
- **Expected Result**:
  - `400` with the combined date-validation message; no row inserted.

### NEG-10: Missing / Blank / Oversized Reason
- **Steps**: Omit `reason`; send `""`, `"   "`, or 2001 characters (A1/B1).
- **Expected Result**:
  - `400 Reason is required and must not exceed 2000 characters`.
  - Exactly 2000 chars passes (trimmed length used).
  - `hr.js` accepts missing reason (`reason || null`) — divergence to record.

### NEG-11: Overlapping Leave
- **Precondition**: An existing `pending`/`approved` request exists for staff on `2026-12-10` → `2026-12-12`.
- **Steps**: Submit `2026-12-11` → `2026-12-15`; then exactly adjacent `2026-12-13` → `2026-12-14`.
- **Expected Result**:
  - Overlapping range → `409 This request overlaps an existing pending or approved leave request`.
  - Adjacent non-overlapping range → `201`.
  - `cancelled`/`rejected` ranges do not block.

### NEG-12: Approve a Non-Pending Request
- **Steps**: Approve an already `approved`/`rejected`/`cancelled` request via B7; then via A3.
- **Expected Result**:
  - B7 → `409 Only pending leave requests can be approved`; no balance change.
  - A3 currently re-approves and overwrites `approved_at` — defect (**7-B2**).

### NEG-13: Insufficient Paid Balance
- **Precondition**: `casual` allocated 5, used 4; request 3 days.
- **Steps**: `PATCH /api/leave/:id/approve`.
- **Expected Result**:
  - `409 Insufficient casual leave balance for 2026` with `remainingDays: 1`, `requestedDays: 3`.
  - Transaction rolls back; request stays `pending`; balance unchanged.

### NEG-14: Missing Allowance Row
- **Precondition**: No `staff_leave_balances` row for that year/type.
- **Steps**: Approve via B7.
- **Expected Result**:
  - `409 No casual allowance is configured for 2026`.
  - Stays pending; no partial deduction.
  - `unpaid`/`other` bypass balances and approve successfully.

### NEG-15: Reduce Allocation Below Used Days
- **Precondition**: `used_days = 6`.
- **Steps**: `PUT /api/leave/balances` with `allocatedDays = 5`.
- **Expected Result**:
  - `409 Allowance cannot be lower than leave already used`.
  - Existing allocation unchanged.
  - Setting exactly `6` succeeds (remaining 0).

### NEG-16: Invalid Year / Month
- **Steps**: `?year=1999`, `99999`, `abc`, `2026.5`; `?month=2026-13`, `2026-1`, `December`, missing.
- **Expected Result**:
  - Year → `400 Invalid year` / `A valid leaveYear is required`.
  - Month → `400 Provide month in YYYY-MM format, for example 2026-10`.
  - Valid lower/upper bounds (`2000`, `2200`, `2026-01`, `2026-12`) succeed.

### NEG-17: Invalid Request ID
- **Steps**: Approve/reject/cancel/get with `abc`, `0`, `-5`, `1.5`, or a huge unsafe integer.
- **Expected Result**:
  - `400 Invalid leave request ID`.
  - Non-existent safe integer → `404`/`409` depending on endpoint.

### NEG-18: Duplicate / Repeated Review Actions
- **Steps**: Double-click Reject on the same row; or call B8 twice.
- **Expected Result**:
  - B8 second call → `409 Pending leave request not found or already processed`.
  - UI prevents duplicate clicks only by the awaited state flip; a fast double-click can fire two requests — assert idempotency / disable-while-pending (**7-F4**).

### NEG-19: Frontend Create Contract Mismatch
- **Steps**: Trigger `addLeaveRequest` from any caller of the store.
- **Expected Result (current actual)**:
  - Store sends `{ staffId, leaveType: request.type, startDate: today, endDate: today, reason }`.
  - `hr.js` requires `fromDate`/`toDate` → `400 fromDate and toDate are required.`
  - Even if it succeeded, the requested multi-day duration is ignored (`today` → `today`).
  - Record as failing; fix requires aligning keys/fields (**7-F1**).

### NEG-20: Rejected Request Loses Reviewer Context
- **Steps**: Reject via UI; inspect row.
- **Expected Result (current actual)**:
  - UI sends `{}`, so `rejection_reason` is `NULL` and no reviewer id is stored.
  - Canonical B8 supports `reviewComment`; the UI path does not. Record as gap (**7-F3**).

### NEG-21: Invalid Review Comment
- **Steps**: `PATCH /api/leave/:id/approve` / `reject` with `reviewComment` = object, number, or 2001 chars.
- **Expected Result**:
  - `400 reviewComment must be a string of at most 2000 characters`.
  - `null`/omitted allowed; trimmed value stored.

### NEG-22: Cancelled Requests Surface Incorrectly in UI
- **Steps**: Cancel a request via B4, then reload `/hr/leave`.
- **Expected Result (current actual)**:
  - `mapLeaveRow` coerces any non-approved/non-rejected status to `Pending`.
  - Cancelled item appears as **Pending** and exposes Approve/Reject buttons.
  - Record as failing; expected UI should show a distinct **Cancelled** state (**7-F2**).

---

## 4. Field-Level Validation Matrix

Legend: **FE** = React/Zustand guard, **BE** = Express route guard, **DB** = constraint/default.

| Field | Context | FE rule | BE rule | DB rule | Expected outcome |
|---|---|---|---|---|---|
| `staffId` | Create / balances | Numeric cast; no explicit UI form | Safe integer > 0; existence + tenant check | FK `staff(id)` | `400` invalid, `404` not found, `201`/`200` valid |
| `leaveType` | Create | Free string from caller | One of `casual,sick,earned,unpaid,other` | `VARCHAR(50)`, no CHECK | `400 Invalid leaveType` |
| `leaveType` | Balances | — | One of `casual,sick,earned` | `VARCHAR(50)`, unique per year | `400 leaveType must be casual, sick, or earned` |
| `startDate`/`fromDate` | Create | Store sends `startDate` (mismatch) | `YYYY-MM-DD` + real date; `endDate >= startDate` | `DATE NOT NULL` | `400` on format/reversal |
| `endDate`/`toDate` | Create | Store sends `endDate` (mismatch) | Same as above | `DATE NOT NULL` | `400` on format/reversal |
| `reason` | Create | — | Required (B1), trimmed, ≤ 2000 | `TEXT`, nullable | `400` blank/too long (A2 diverges) |
| `days_count` | Create | Derived only in store display | Server computes inclusive days (A2) | `INT` | Matches inclusive range |
| `leaveYear` | Balances | — | Integer 2000–2200 | `SMALLINT` | `400 A valid leaveYear is required` |
| `allocatedDays` | Balances | — | Finite, 0–9999.99, ≤ 2 decimals, not boolean/blank | `INT NOT NULL DEFAULT 12` | `400` invalid; `409` if `< used_days` |
| `used_days` | Derived | — | Incremented transactionally (B7) | `INT NOT NULL DEFAULT 0` | Never exceeds allocation |
| `reviewComment` | Approve/Reject (B7/B8) | UI sends none | String ≤ 2000; optional | `review_comment TEXT` (canonical) | `400` invalid; trimmed/null stored |
| `status` filter | List | Options All/Pending/Approved/Rejected | One of `pending,approved,rejected,cancelled` | `VARCHAR(30)` | `400 Invalid status filter` (B2) |
| `staffId` filter | List / balances / history | — | Safe integer > 0 | — | `400 Invalid staffId filter` |
| `status` value | DB | Mapped to 3 display states | Not directly writable except transitions | No CHECK constraint | Invalid SQL status would persist — assert |
| `month` | Monthly report | — | `YYYY-(01..12)`, year 2000–2200 | — | `400` on bad format |
| `year` | Reports/balances | — | Integer 2000–2200, default current | — | `400 Invalid year` |
| `:id` | Detail/review/cancel | — | Safe integer > 0 | UUID PK | `400` invalid / `404` missing |
| `tenant_id` | All queries | Never client-supplied | Derived from JWT / `X-Tenant-ID` | FK + WHERE scoping | Cross-tenant rows invisible |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Leave Management ↔ Staff Directory (`/hr/staff`)
- **Steps**: Create/rename/deactivate a staff member, then load `/hr/leave`.
- **Expected Result**:
  - Leave rows join the current `staff.first_name`, `last_name`, `employee_number`, `department`.
  - Renaming a staff member updates the displayed reviewer row after refresh.
  - Deleting staff cascades their leave rows where the schema declares `ON DELETE CASCADE` — verify no orphans remain.
  - Approving leave does **not** automatically set `staff.status = 'on_leave'`; record current behavior (**7-X1**).

### LNK-02: Leave Management ↔ Staff Attendance (`/hr/attendance`)
- **Steps**: Approve leave for a date range, then open staff attendance for an overlapping date.
- **Expected Result**:
  - No automatic `on_leave` attendance marking exists in the current code; verify the manual marking flow still works.
  - There is no automatic leave→attendance sync; if required, it must be added (**7-X2**).
  - Attendance status filter `on_leave` remains valid for manual entries.

### LNK-03: Leave Management ↔ Payroll (`/hr/payroll`)
- **Steps**: Approve `unpaid` leave and run payroll for the month.
- **Expected Result**:
  - Current code has no unpaid-leave → payroll deduction linkage; payroll totals ignore leave.
  - Test that unpaid leave approval succeeds without touching balances and document the missing deduction rule (**7-X3**).

### LNK-04: Leave Management ↔ HR Dashboard / Pending Approvals
- **Steps**: Submit several pending requests; call `GET /api/leave/pending-approvals` and compare with the UI filter `Pending`.
- **Expected Result**:
  - Both counts agree for the same tenant.
  - `pending-approvals.count` equals the number of rows shown by the UI `Pending` filter (UI paginates at 5; report limits at 50).

### LNK-05: Leave Management ↔ Audit Log (`/admin/audit-log`)
- **Steps**: Create, approve, reject, cancel, and change balances; open the Audit Log.
- **Expected Result (current actual)**:
  - `logAudit` is imported in `hr.js` but never called; `leaveRouter.js` has no audit calls.
  - No leave audit entries are produced — record as failing (**7-X4**).

### LNK-06: Leave Management ↔ Academic Year / Terms
- **Steps**: Create a request spanning an academic-year or term boundary; approve.
- **Expected Result**:
  - Balances and reports key off **calendar year**, not academic year or term.
  - A request crossing `Dec 31` splits deductions per calendar year (B7) and is counted in both annual reports.
  - Verify term configuration does not alter leave day counting.

### LNK-07: Leave Management ↔ Notifications / Communication
- **Steps**: Approve/reject a request; check notification/communication feeds.
- **Expected Result (current actual)**:
  - No notification event is emitted on review. Record as a gap if notifications are expected (**7-X5**).

### LNK-08: Leave Management ↔ Reports
- **Steps**: Create approved/rejected/pending/cancelled leaves across two months; compare `/reports/monthly` and `/reports/annual` with the UI list.
- **Expected Result**:
  - Monthly `approved_calendar_days` clips to month bounds.
  - Annual utilization = `used / allocated * 100` (2 dp), 0 when allocated is 0.
  - Totals reconcile with the UI counts for the same tenant.

### LNK-09: Leave Management ↔ Authentication / Session
- **Steps**: Let the access token expire, then click Approve.
- **Expected Result**:
  - Axios 401 interceptor calls `/auth/refresh`; on success the approve retries and succeeds.
  - On refresh failure: tokens cleared, redirect to `/login`, no partial balance mutation.

---

## 6. Database / Data-Integrity Scenarios

### DB-01: Balance Uniqueness & Upsert
- **Steps**: `PUT /api/leave/balances` twice for the same `(tenant, staff, year, type)`.
- **Expected Result**:
  - `UNIQUE(tenant_id, staff_id, leave_year, leave_type)` prevents duplicates; `ON CONFLICT DO UPDATE` updates `allocated_days` + `updated_at`.

### DB-02: Cascade on Staff / Tenant Deletion
- **Steps**: Delete a staff member with leave rows; delete a tenant.
- **Expected Result**:
  - `staff_leave_requests` and `staff_leave_balances` rows cascade away (per full schema).
  - No orphaned rows; deleting a reviewer user nulls `approved_by` where `ON DELETE SET NULL`.

### DB-03: Approval Transaction Atomicity
- **Steps**: Force a failure after the first year segment deducts (e.g., second year missing allowance) in a cross-year request.
- **Expected Result**:
  - Entire approval rolls back; request stays `pending`; no partial `used_days` increment.

### DB-04: Concurrent Approvals / Race
- **Steps**: Fire two approvals for the same pending request in parallel; or two requests that would overdraw the same balance.
- **Expected Result**:
  - `SELECT ... FOR UPDATE` serializes; exactly one succeeds, the other gets `409`.
  - `used_days` never exceeds `allocated_days` (guarded `UPDATE ... WHERE used_days + days <= allocated_days`).
  - `hr.js` A3 has none of these guards — record as risk (**7-B2**).

### DB-05: Day-Count Edge Cases
- **Steps**: Approve 1-day, weekend-only, and cross-year requests.
- **Expected Result**:
  - Inclusive count: `start = end` → 1.
  - Weekends counted (no business-day logic).
  - Cross-year split totals equal the full range.

### DB-06: Status Domain
- **Steps**: Insert `status = 'on_hold'` directly via SQL.
- **Expected Result**:
  - DB accepts it (no CHECK constraint); API list filter rejects it (`400`); UI maps it to **Pending**.
  - Record as an integrity gap: add a CHECK constraint or ENUM (**7-B3**).

### DB-07: Decimal Allocation vs Integer Column
- **Steps**: `PUT /api/leave/balances` with `allocatedDays = 7.5`.
- **Expected Result**:
  - API accepts (≤ 2 dp) but `allocated_days INT` cannot store fractions; PostgreSQL rounds on cast.
  - Verify stored value and `remaining_days`; record mismatch (**7-D1**).

### DB-08: Schema Drift (`from_date` vs `start_date`)
- **Steps**: Run `B1`/`B7` against the real DB, which defines `from_date`/`to_date` and `approved_by`/`approved_at`, while `leaveRouter.js` queries `start_date`/`end_date` and `reviewed_by`/`reviewed_at`/`review_comment`.
- **Expected Result**:
  - Requests fail with `column ... does not exist` / 500 unless a migration adds the canonical columns.
  - Verify against `information_schema.columns`; record as blocking (**7-B1**).

### DB-09: Orphan & FK Integrity
- **Steps**: Try inserting a leave row with a random `staff_id` or cross-tenant `tenant_id` via SQL.
- **Expected Result**:
  - FK violation rejects the insert.
  - No cross-tenant references exist.

### DB-10: Index / Query Performance
- **Steps**: Load a tenant with 10k leave rows; list with `?status=pending` and history by staff/year.
- **Expected Result**:
  - Existing `idx_leave_requests_staff` helps staff lookups; tenant+status scans should be indexed.
  - List responds in acceptable time; record any missing composite indexes.

---

## 7. Current Codebase Gaps & Risks

> **Remediation status (2026-12-04):** the core leave-management defects below were fixed in this change. Frontend wiring (F1–F7), HR/canonical/attendance router integrity and role parity (B1–B8), audit logging (X4), and the database alignment/precision/index/overlap items (D1, D2, D4) are implemented. The migration is `db/migrations/030_leave_management_alignment.sql`. The duplicate `/api/attendance` leave routes (B6) were kept for backwards compatibility but aligned to the same schema/logic. Canonical request/staff/balance IDs now accept both UUID and numeric shapes via the shared validator. Only the legacy `leave_types`/`leave_requests` tables (D3) and cross-module automation (X1–X3, X5) remain intentional follow-ups requiring product/scheduling/payroll/notification design. Re-run Sections 2–6 to confirm.

These are **actual-vs-expected** differences found during analysis. Tests in Sections 2–6 should be run against the current build, and the table below is the fix backlog.

### 7.1 Frontend wiring

| ID | Area | Finding | Impact | File |
|---|---|---|---|---|
| F1 | Create contract | Store sends `startDate`/`endDate`; `hr.js` expects `fromDate`/`toDate`. Also hardcodes both dates to *today*. | Creating leave from the app always fails or loses the requested range. | [hrStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts) |
| F2 | Status mapping | `mapLeaveRow` maps any non-approved/non-rejected status to `Pending`; UI has no `Cancelled` type/filter. | Cancelled requests reappear as pending with Approve/Reject buttons. | hrStore.ts, LeaveManagement.tsx |
| F3 | Reject context | `updateLeaveStatus` calls reject with `{}`; no comment/reviewer captured. | `rejection_reason` is `NULL`; no accountability. | hrStore.ts |
| F4 | Review UX | No try/catch, no toast, no disable-while-saving; `isLoading` unused. | Failed reviews are silent; double-clicks can double-fire. | LeaveManagement.tsx |
| F5 | Leave-type labels | Badges expect `"Sick Leave"`, `"Casual Leave"`, etc.; API stores `sick`, `casual`, `earned`, `unpaid`, `other`. | All badges fall back to gray; type color coding never applies. | LeaveManagement.tsx |
| F6 | Duration display | `mapLeaveRow` reads `start_date`/`end_date`, but `hr.js` returns `from_date`/`to_date`. | Duration falls back to `'1 Day'` regardless of range. | hrStore.ts |
| F7 | Search scope | Search matches name only. | Cannot search by employee number, department, reason, or type. | LeaveManagement.tsx |

### 7.2 Backend

| ID | Area | Finding | Impact | File |
|---|---|---|---|---|
| B1 | Schema drift | Canonical router uses `start_date`/`end_date`/`reviewed_by`/`reviewed_at`/`review_comment`; DB defines `from_date`/`to_date`/`approved_by`/`approved_at`/`rejection_reason`. | Most `/api/leave` routes can 500 on a stock schema. | [leaveRouter.js](file:///c:/Users/srini/school-management/school-backend/src/services/leaveRouter.js) vs schema |
| B2 | Review integrity | `/api/hr/leave` approve/reject has no pending guard, no balance deduction, no transaction, no `approved_by`. | Re-approvals overwrite history; balances never move through the UI path. | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js) |
| B3 | Status domain | No DB CHECK/ENUM for `status`; API filters reject unknown values. | Direct inserts can create unrenderable states. | schema |
| B4 | Role parity | `hr.js` allows `super_admin/school_admin/admin/hr_manager`; `leaveRouter` allows only literal `school_admin`. | Same user can approve via one endpoint but not the other. | auth/middleware |
| B5 | Create fallback | `POST /api/hr/leave` silently uses the first tenant staff when `staffId` is missing. | Requests can be attributed to the wrong employee. | hr.js |
| B6 | Duplicate routes | Balance/review logic duplicated in `attendance.js`. | Divergent behavior and double maintenance. | [attendance.js](file:///c:/Users/srini/school-management/school-backend/src/routes/attendance.js) |
| B7 | Debug logging | `approve` logs `APPROVE DEBUG` on every call. | Log noise / minor info leak. | leaveRouter.js |
| B8 | Error handling | Invalid UUID in `hr.js` paths can bubble raw PG errors to the handler. | 500 instead of 400 for malformed IDs. | hr.js |

### 7.3 Database

| ID | Area | Finding | Impact |
|---|---|---|---|
| D1 | Allocation precision | API permits 2-dp `allocatedDays`; column is `INT`. | Silent rounding; utilization math drifts. |
| D2 | Overlap constraint | Overlap prevention is app-only (B1); no exclusion constraint. | Concurrent inserts can create overlapping leave. |
| D3 | Legacy tables | `leave_types` + `leave_requests` coexist with `staff_leave_*`. | Confusion, dead schema, potential wrong-table writes. |
| D4 | Indexes | No composite `(tenant_id, status)` or `(tenant_id, staff_id, leave_year)` index beyond the unique key. | Slow pending lists/reports at scale. |

### 7.4 Cross-module gaps

| ID | Area | Finding |
|---|---|---|
| X1 | Staff Directory | Approval does not set staff status to `on_leave`. |
| X2 | Attendance | No leave→attendance sync. |
| X3 | Payroll | Unpaid leave does not affect payroll deductions. |
| X4 | Audit Log | No `logAudit` call anywhere in the leave flow. |
| X5 | Notifications | No notification emitted on submit/approve/reject. |

---

## 8. Test Execution Checklist

### 8.1 Prerequisites / Seed Data

- [ ] Tenant with a current `JWT_SECRET`, at least one `school_admin` and one non-admin user.
- [ ] 3+ active staff and 1 terminated staff.
- [ ] `staff_leave_balances` for 2026: `casual=12`, `sick=8`, `earned=15` for the target staff (and a `used_days` variant to test insuffiency).
- [ ] Requests covering every status: `pending`, `approved`, `rejected`, `cancelled`; include a cross-year range and an adjacent range.
- [ ] A second tenant with its own staff/leaves for isolation tests.
- [ ] Confirm actual columns: `SELECT column_name FROM information_schema.columns WHERE table_name='staff_leave_requests';`

### 8.2 Sample Requests (PowerShell)

```powershell
# Reuse an authenticated cookie jar harvested from the login flow
$base = "http://localhost:5000/api"

# List
curl.exe -s -b cookies.txt "$base/hr/leave"

# Approve (UI path)
curl.exe -s -X PUT -b cookies.txt "$base/hr/leave/<id>/approve" -H "Content-Type: application/json" -d "{}"

# Reject (UI path)
curl.exe -s -X PUT -b cookies.txt "$base/hr/leave/<id>/reject" -H "Content-Type: application/json" -d "{}"

# Canonical create
curl.exe -s -X POST -b cookies.txt "$base/leave" -H "Content-Type: application/json" `
  -d '{\"staffId\":\"<uuid>\",\"leaveType\":\"casual\",\"startDate\":\"2026-12-10\",\"endDate\":\"2026-12-12\",\"reason\":\"Test\"}'

# Balance upsert
curl.exe -s -X PUT -b cookies.txt "$base/leave/balances" -H "Content-Type: application/json" `
  -d '{\"staffId\":\"<uuid>\",\"leaveYear\":2026,\"leaveType\":\"casual\",\"allocatedDays\":15}'

# Reports
curl.exe -s -b cookies.txt "$base/leave/reports/monthly?month=2026-12"
curl.exe -s -b cookies.txt "$base/leave/reports/annual?year=2026"
curl.exe -s -b cookies.txt "$base/leave/pending-approvals"
```

### 8.3 Sign-Off Matrix

| Area | Scenario IDs | Pass | Fail | Blocked | Notes |
|---|---|---|---|---|---|
| UI listing & controls | POS-01…05, POS-18, POS-19 | | | | |
| UI review actions | POS-06, POS-07, NEG-12, NEG-18 | | | | |
| Create / cancel | POS-08…10, NEG-04…11, NEG-19 | | | | |
| Balances | POS-11, POS-12, NEG-13…15, DB-01, DB-07 | | | | |
| Reports | POS-13…16, NEG-16 | | | | |
| Auth / tenant | POS-17, NEG-01…03 | | | | |
| DB integrity | DB-02…06, DB-08…10 | | | | |
| Cross-module | LNK-01…09 | | | | |

---

**Document version**: 1.0  
**Analyzed on**: 2026-12-04  
**Primary files**: `LeaveManagement.tsx`, `hrStore.ts`, `hr.js`, `leaveRouter.js`, `attendance.js`, `app.js`, `RootLayout.tsx`, `router.tsx`, `pgadmin_full_schema.sql`, `008_hr.sql`
