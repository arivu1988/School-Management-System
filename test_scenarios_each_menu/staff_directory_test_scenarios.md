# Staff Directory Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, **Database Integrity Scenarios**, and **Linkable (Cross-Module) Scenarios** for the **Staff Directory** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`staff` and related HR tables).

> [!IMPORTANT]
> **Implementation status — verified analysis (v1.0).**
> The Staff Directory UI is a working front-end, but the `/api/hr/staff` backend does **not** match the live `staff` table. Verified against the running local database (`school_erp`, `localhost:5000`):
> - `hr.js` reads and writes a column **`employee_number` that does not exist** in the live `staff` table (`42703 column "employee_number" does not exist`).
> - `hr.js` inserts **without `staff_id`**, which is `NOT NULL UNIQUE` in the live table.
> - Result today: `GET /api/hr/staff` → `500`, `POST /api/hr/staff` → `500`. The directory cannot load or save until the schema/API contract is reconciled.
>
> **Remediation update (v1.1 — implemented).** The gaps recorded in this document have been addressed: migration `029_staff_directory_alignment.sql` was applied, `/api/hr/staff` was rewritten with validation/auditing/route-ordering fixes, and the UI/store were updated. The gap table in §7 is retained as the historical analysis; see **§11 Remediation Log** for what changed and how it was verified (33/33 API checks, TypeScript + Vite build clean).
>
> Scenarios are tagged so a tester knows what to expect **today** versus the **target contract**:
> - **[Implemented]** — current code satisfies the expected result.
> - **[Partial]** — some behaviour exists but is incomplete or inconsistent.
> - **[Gap]** — expected result does **not** exist today; the scenario defines target behaviour for remediation.
> - **[Baseline]** — regression check that must keep passing; implementation is incidental.
> - **[Critical]** — blocks the primary happy path (list/create).

---

## 1. Module Reference & Staff Lifecycle

### 1.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Route | `/hr/staff` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L223)) |
| Lazy import | `StaffDirectory` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L69)) |
| Sidebar | `HR & STAFF → Staff Directory` for `super_admin`, `school_admin`/`admin`, and `hr_manager` ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L136), `#L255`, `#L412`) |
| Page component | `StaffDirectory` ([StaffDirectory.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx)) |
| Store | `useHRStore` ([hrStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts)) |
| Data load | `fetchHRData()` in a mount effect ([StaffDirectory.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx#L22-L24)) → `GET /api/hr/staff?limit=100`, plus `/api/hr/leave`, `/api/hr/attendance` |
| Route guard | Global authenticated `RoleGate` at `/` only ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L182-L185)); `/hr/staff` itself has **no** `requiredRoles` → any authenticated role can open it directly |
| HTTP client | Centralized `api` axios instance, `withCredentials: true`, sends `Authorization: Bearer` from `localStorage.access_token` and `X-Tenant-ID` from `localStorage.tenant_id` ([axios.ts](file:///c:/Users/srini/school-management/school-frontend/src/lib/axios.ts#L42-L63)) |

### 1.2 Page Features & Responsibilities

| Feature | Implementation | Persistence |
|---|---|---|
| Header & description | Title, subtitle, List/Grid toggle, **Add Staff** button | N/A |
| List view | Table: Staff Member (avatar initial + name + role), Department, Contact (phone/email), Status, Actions | Server state |
| Grid view | Cards: avatar, name, role badge, department/email/phone, status, **Profile** button | Server state |
| Search | Client-side, case-insensitive over `name`, `role`, `email` | Local `useState` |
| Department filter | Dropdown built from `staffList` distinct departments + `All` | Local `useState` |
| Sorting | Client-side column sort (`name`, `department`, `phone`, `status`) toggling asc/desc | Local `useState` |
| Pagination | Client-side, 10 rows in list / 8 cards in grid; resets page on search/filter/view change | Local `useState` |
| Add/Edit modal | `name`, `role`, `department` (select), `status` (select), `email`, `phone` | Server via store |
| View Profile modal | Avatar, name, role, status, department, email, phone, **Send Message**, **Edit Profile** | Server state |
| Empty state | `No staff members found` + **Clear all filters** when filtered | N/A |
| Loading/error state | **None** — `isLoading` is not rendered; failed fetches silently keep prior state | — |

### 1.3 Zustand Store Contract

State ([hrStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts#L113-L117)):

| Field | Type | Initial |
|---|---|---|
| `staffList` | `Staff[]` | `[]` |
| `leaveRequests` | `LeaveRequest[]` | `[]` |
| `attendanceRecords` | `AttendanceRecord[]` | `[]` |
| `isLoading` | `boolean` | `false` |

Actions and side effects:

| Action | Signature | Side effect | Notes |
|---|---|---|---|
| `fetchHRData` | `() => Promise<void>` | `Promise.allSettled` on `GET /hr/staff?limit=100`, `/hr/leave`, `/hr/attendance` | Expects `response.data.data[]`; failure keeps previous list |
| `addStaff` | `(staff: Omit<Staff,'id'>) => Promise<void>` | Splits `name` → `firstName`/`lastName`; `POST /hr/staff` | Sends **`employeeCode`** (backend expects `employeeNumber`); **drops `status`**; no validation; prepends mapped response or refetches |
| `updateStaff` | `(id, Partial<Staff>) => Promise<void>` | `PUT /hr/staff/:id` | Maps `role→designation`, `status` lowercased/underscored; optimistically merges local state; does not send `joiningDate` |
| `deleteStaff` | `(id) => Promise<void>` | `DELETE /hr/staff/:id` | **Not wired to any UI button** |
| `mapStaffRow` | row → `Staff` | — | `name = first_name + last_name`, `role = designation`, status normalises `on_leave`/`inactive` |
| `mapLeaveRow` / `mapAttendanceRow` | row → model | — | Used by Leave/Attendance screens |

`Staff` interface: `{ id, name, role, department, phone, email, status: 'Active'|'On Leave'|'Inactive', joinDate }`.

### 1.4 API Surface

Mounted in [app.js](file:///c:/Users/srini/school-management/school-backend/src/app.js#L113): `app.use("/api/hr", hrRoutes)`; separate `app.use("/api/staff", hrRoutes.staffRouter || hrRoutes)` at `#L133`.

| Method & path | Handler | Auth / role | Contract today | Status |
|---|---|---|---|---|
| `GET /api/hr/staff` (also `/api/hr`) | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L16-L59) | `verifyToken` + `resolveTenant` | Query `department`, `status` (default `active`), `search`, `page`, `limit`; returns `{ success, data, meta }` | **[Gap]** 500 (`employee_number`) |
| `POST /api/hr/staff` | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L62-L112) | `requireRole(super_admin, school_admin, admin, hr_manager)` | Requires `firstName`,`lastName`; auto `EMP-xxxx`; inserts `employee_number`; always `active` | **[Gap]** 500 (missing column + `staff_id`) |
| `GET /api/hr/staff/:id` | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L115-L129) | Authenticated | `isValidId` (numeric or UUID); tenant-scoped; `{ success, data }` | **[Implemented]** |
| `PUT /api/hr/staff/:id` | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L132-L159) | `requireRole(...)` | `COALESCE` update of name/email/phone/department/designation/status | **[Partial]** |
| `DELETE /api/hr/staff/:id` | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L162-L175) | `requireRole(super_admin, school_admin, admin)` | Soft-delete: `status='inactive'`; always returns success | **[Partial]** |
| `GET /api/staff` (separate router) | [staffRouter.js](file:///c:/Users/srini/school-management/school-backend/src/services/staffRouter.js#L209-L271) | Cookie-only `authenticateToken` | `{ success, count, staff }`; strict filters | **Not used by UI**; **[Gap]** reads `employee_number` |
| `POST /api/staff` | [staffRouter.js](file:///c:/Users/srini/school-management/school-backend/src/services/staffRouter.js#L55-L206) | Cookie auth (no role check) | Requires `employeeNumber` (not `employeeCode`); `{ staff }` | Not used by UI; **[Gap]** missing column + `staff_id` |
| `PATCH /api/staff/:id`, `/:id/status` | [staffRouter.js](file:///c:/Users/srini/school-management/school-backend/src/services/staffRouter.js#L328-L552) | Cookie auth | Strong field validation | Not used by UI; **[Gap]** `employee_number` |

> **Two competing contracts exist.** The UI calls `/api/hr/staff` (`{ data }` envelope, `employeeNumber` optional), while `/api/staff` uses a stricter `staffRouter` contract (`{ staff }`, `employeeNumber` required, PATCH instead of PUT). Tests must assert which router each endpoint resolves to.

### 1.5 Database Schema (live snapshot)

`staff` (queried from the running DB, ordered by ordinal position):

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `uuid_generate_v4()` |
| `tenant_id` | `uuid` | YES | — |
| `user_id` | `uuid` | YES | — |
| `staff_id` | `varchar` | **NO** | — |
| `first_name` | `varchar` | YES | — |
| `last_name` | `varchar` | YES | — |
| `email` | `varchar` | YES | — |
| `phone` | `varchar` | YES | — |
| `department` | `varchar` | YES | — |
| `designation` | `varchar` | YES | — |
| `qualification` | `varchar` | YES | — |
| `joining_date` | `date` | YES | — |
| `employment_type` | `varchar` | YES | — |
| `salary` | `numeric` | YES | — |
| `salary_paise` | `bigint` | YES | — |
| `bank_account` | `varchar` | YES | — |
| `bank_ifsc` | `varchar` | YES | — |
| `emergency_contact` | `text` | YES | — |
| `status` | `varchar` | YES | `'active'` |
| `is_active` | `boolean` | YES | `true` |
| `created_at` | `timestamptz` | YES | `now()` |
| `updated_at` | `timestamptz` | YES | `now()` |

Indexes / constraints:

| Name | Definition |
|---|---|
| `staff_pkey` | `UNIQUE (id)` |
| `staff_staff_id_key` | `UNIQUE (staff_id)` — **global, not `(tenant_id, staff_id)`** |
| `idx_staff_tenant` | `btree (tenant_id)` |
| — | No unique constraint on `email`; no `CHECK` on `status`; no `employee_number` column |

Source DDL: [008_hr.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/008_hr.sql#L3-L20) and [pgadmin_full_schema.sql](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql#L612-L635).

Related tables and FKs (from [pgadmin_full_schema.sql](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql#L645-L753)):

| Table | FK | On delete |
|---|---|---|
| `leave_requests` | `staff_id → staff(id)` | `CASCADE` |
| `staff_leave_balances` | `staff_id → staff(id)` | `CASCADE`; unique `(tenant_id, staff_id, leave_year, leave_type)` |
| `staff_leave_requests` | `staff_id → staff(id)` | `CASCADE` |
| `staff_salary_structures` | `staff_id → staff(id)` | `CASCADE`; unique `(tenant_id, staff_id)` |
| `payslips` | `staff_id → staff(id)` | `CASCADE` |
| `staff_attendance` | `staff_id → **users(id)**` | `CASCADE` — **not `staff(id)`** |

### 1.6 End-to-End Data Flow

```
StaffDirectory.tsx
  └─ useHRStore.fetchHRData()
       ├─ GET /api/hr/staff?limit=100 ──► verifyToken ► resolveTenant ► hr.js GET /staff
       │                                   └─ SELECT ... employee_number ... FROM staff ❌ (column missing)
       └─ mapStaffRow(res.data.data[])
            └─ staffList ──► filter/search/sort/paginate (client) ──► List / Grid
  └─ handleSaveStaff() ──► addStaff()/updateStaff()
       ├─ POST /api/hr/staff { employeeCode, firstName, lastName, designation, ... } ❌ (employeeNumber/staff_id)
       └─ PUT  /api/hr/staff/:id { designation, department, phone, email, status, firstName, lastName }
```

---

## 2. Positive Scenarios

### POS-01: Load Staff Directory on Mount
- **Precondition**: Authenticated as `super_admin`, `school_admin`, `admin`, or `hr_manager`; tenant has ≥ 1 staff row.
- **Steps**:
  1. Navigate to `/hr/staff`.
  2. Observe the network call `GET /api/hr/staff?limit=100`.
- **Expected Result**:
  - `200 OK` with `{ success: true, data: [...], meta: { total, page, limit } }`.
  - Rows map via `mapStaffRow`: `name = first_name + last_name`, `role = designation`, status normalises to `Active` / `On Leave` / `Inactive`.
  - Table (list mode) shows Staff Member, Department, Contact, Status, Actions.
  - **Current**: **[Critical]** — returns `500` because `employee_number` is selected from a table that lacks the column.

### POS-02: Toggle List ↔ Grid View
- **Steps**:
  1. Click the grid icon.
  2. Click the list icon.
- **Expected Result**:
  - Grid renders cards (8 per page); list renders rows (10 per page).
  - Page resets to `1` on each toggle ([StaffDirectory.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx#L18-L55)).
  - Contact column is hidden below `md` in list view.

### POS-03: Search by Name, Role, or Email
- **Steps**:
  1. Type a staff name fragment in the search box.
  2. Repeat with a role fragment (e.g. `Teacher`).
  3. Repeat with an email fragment.
- **Expected Result**:
  - **[Implemented]** — case-insensitive client filter across `name`, `role`, `email`; results update immediately; page resets to 1.
  - Matching rows remain sortable/paginated.

### POS-04: Filter by Department and Clear Filters
- **Steps**:
  1. Click **All Departments** and select a department.
  2. Click **All Departments** again.
  3. With a search + department yielding zero results, click **Clear all filters**.
- **Expected Result**:
  - **[Partial]** — department list is derived from the currently loaded `staffList` (active-only today), so departments with no active staff are absent.
  - Filter is exact-match, combined with search via AND.
  - **Clear all filters** resets `searchTerm` and `selectedDepartment` to `All`.

### POS-05: Sort Columns Ascending/Descending
- **Steps**:
  1. Click `Staff Member`, `Department`, `Contact`, `Status` headers.
  2. Click the same header a second time.
- **Expected Result**:
  - **[Partial]** — toggles `asc → desc`, shows chevrons.
  - Sorting is client-side over the filtered set. Note: string comparison is case-sensitive, so mixed-case names may order unexpectedly (`Zoe` before `adam`).

### POS-06: Paginate Results
- **Precondition**: More rows than one page (10 list / 8 grid).
- **Steps**:
  1. Click **Next** / **Previous** and numbered page buttons.
  2. Observe `Showing X to Y of Z entries`.
- **Expected Result**:
  - Slice is correct; Previous disabled on page 1, Next disabled on last page.
  - Page count recalculates after search/filter.

### POS-07: Create a New Staff Member (happy path — target contract)
- **Precondition**: Role ∈ (`super_admin`, `school_admin`, `admin`, `hr_manager`).
- **Steps**:
  1. Click **Add Staff**.
  2. Enter Full Name `Jane Doe`, Role `Senior Teacher`, Department `Academics`, Status `Active`, Email `jane.doe@school.edu`, Phone `+1 234 567 890`.
  3. Click **Save Staff Member**.
- **Expected Result (target)**:
  - `POST /api/hr/staff` returns `201` with the created row; store prepends it; modal closes; row persists after refresh.
  - Server sets `employee_number` (auto `EMP-####`), a non-null `staff_id`, and `status` from the form.
  - **Current**: **[Critical]** — `500` (missing `employee_number`, missing `staff_id`); modal closes regardless (no `await`, no error handling); `status` is dropped by `addStaff`.

### POS-08: Edit an Existing Staff Member
- **Steps**:
  1. Click the edit (`MoreVertical`) icon on a row (or **Edit Profile** in the profile modal).
  2. Verify the modal pre-fills name, role, department, status, email, phone.
  3. Change Role, Department, Status, and Phone; click **Update Staff Member**.
- **Expected Result (target)**:
  - `PUT /api/hr/staff/:id` returns `200`; local row updates; values persist after refresh.
  - Status mapping: `On Leave → on_leave`, `Inactive → inactive`, `Active → active`.
  - **Current**: **[Partial]** — `PUT` works only if the row could be loaded/created; `joiningDate` and salary are not editable; optimistic merge may mask server-normalised values until refresh.

### POS-09: View Staff Profile
- **Steps**:
  1. Click the magnifier (list) or **Profile** (grid).
- **Expected Result**:
  - **[Implemented]** — modal shows avatar initial, name, role, status badge, department, email, phone.
  - Status badge: `Active` = emerald; otherwise orange/rose (profile modal uses orange).

### POS-10: Send Message from Profile
- **Steps**:
  1. Open a profile with a valid email.
  2. Click **Send Message**.
- **Expected Result**:
  - Browser opens the default mail client via `mailto:<email>`.
  - **[Partial]** — no guard for empty/invalid email; relies on `window.location.href` ([StaffDirectory.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx#L567-L573)).

### POS-11: Edit Profile Transition
- **Steps**:
  1. Open profile → click **Edit Profile**.
- **Expected Result**:
  - Profile modal closes; edit modal opens pre-filled with the same staff; saving updates the row.

### POS-12: Persistence After Refresh
- **Steps**:
  1. Create/edit a staff member.
  2. Press `F5`.
- **Expected Result**:
  - Data is re-fetched from PostgreSQL and rendered identically.
  - **Current**: blocked by POS-01/POS-07 gaps; once fixed, this is the primary persistence gate.

### POS-13: Empty Directory State
- **Precondition**: Tenant has zero staff, or search/filter yields no matches.
- **Expected Result**:
  - **[Implemented]** — `No staff members found` with explanatory copy; **Clear all filters** appears only when a search/filter is active.

### POS-14: Backend List Filters (API-level)
- **Steps**:
  1. `GET /api/hr/staff?status=all&department=Academics&search=jane&page=1&limit=20`.
- **Expected Result (target)**:
  - Applies tenant scope, `status`, `department`, `ILIKE` search on first/last/employee number, `ORDER BY first_name, last_name`, `LIMIT/OFFSET`.
  - `meta.total` reflects the **filtered** count (today it ignores filters).
  - **Current**: **[Gap]** — 500 from `employee_number`; `total` counts all tenant staff.

### POS-15: Get One Staff Member
- **Steps**:
  1. `GET /api/hr/staff/:id` with a valid tenant-owned id (numeric or UUID).
- **Expected Result**:
  - **[Implemented]** — `200 { success: true, data: {...} }`; `400` invalid id; `404` not found or another tenant.

### POS-16: Soft-Delete / Deactivate Staff (target UI)
- **Precondition**: A delete action exists (currently **no UI**).
- **Steps**:
  1. Trigger delete, confirm.
- **Expected Result (target)**:
  - `DELETE /api/hr/staff/:id` → `200`; staff status = `inactive`, `is_active = false`; row removed from the default active list but retained for payroll/history.
  - **Current**: **[Gap]** — no UI; backend sets `status='inactive'` but **not `is_active`**, so dashboard counts still include them.

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields (Full Name / Role)
- **Steps**:
  1. Open **Add Staff**, leave **Full Name** and **Role** blank, click **Save**.
  2. `POST /api/hr/staff` with `firstName: ""`, `lastName: ""`.
- **Expected Result (target)**:
  - `400 Bad Request` (`"First and last name are required."`); user sees an inline error/toast and the modal stays open.
  - **Current**: **[Gap]** — `required` never fires because the Save button is outside the `<form>` (no submit); `addStaff` errors are unhandled and the modal closes anyway.

### NEG-02: Whitespace-Only Name
- **Steps**:
  1. Submit Full Name `"   "` and Role `"Teacher"`.
- **Expected Result**:
  - **[Partial]** — backend `!firstName` catches empty but `firstName.trim()` semantics depend on split (`"   ".trim().split(/\s+/)` → `[""]`), so `firstName` is `""` → `400`. Acceptable, but the UI gives no feedback.
  - Target: trim, reject blank, show field error.

### NEG-03: Invalid Email Format
- **Steps**:
  1. Enter `not-an-email`, `a@`, `a@b`, or `a b@c.com`; save.
  2. `POST /api/hr/staff` with `email: "invalid"`.
- **Expected Result**:
  - **[Gap]** — `hr.js` performs **no email validation** (only `staffRouter` does); the browser `type="email"` check also does not fire (button not a submit). Target: `400` `"Invalid email address"` and inline UI error.

### NEG-04: Email Too Long / Boundary Values
- **Steps**:
  1. Submit a 255+ character email (DB column is `varchar` without explicit limit in live schema; documented as `VARCHAR(200)` in the full schema).
- **Expected Result (target)**:
  - Reject > 200/255 chars with `400` before insert; no truncation or DB overflow error (`22001`).

### NEG-05: Invalid Phone Number
- **Steps**:
  1. Enter `abc`, `12`, `++--`, or an empty phone.
- **Expected Result (target)**:
  - **[Gap]** — no client or backend phone validation today. Target: E.164-ish pattern or digits/`+ - ( )` with min length, returned as `400`.

### NEG-06: Duplicate Employee Number
- **Precondition**: A staff row exists with `employee_number = EMP-1001` (after contract fix) or `staff_id = STF-001`.
- **Steps**:
  1. Create another staff with the same identifier.
- **Expected Result**:
  - `409 Conflict` (`"Employee number already exists for this school"`).
  - **Current**: **[Gap]** — `employee_number` uniqueness is not enforced (no column), and `staff_id` is globally unique (not per tenant).

### NEG-07: Duplicate Email
- **Steps**:
  1. Create two staff with `same@school.edu`.
- **Expected Result (target)**:
  - **[Gap]** — no unique constraint on `email` and `hr.js` catches only `23505`, so duplicates are silently accepted. Target: `409` or explicit allow-with-warning decision.

### NEG-08: Create With Non-Active Status
- **Steps**:
  1. Add a staff member with Status = `On Leave` or `Inactive`.
- **Expected Result (target)**:
  - Created row has `status = 'on_leave'`/`'inactive'`.
  - **Current**: **[Gap]** — `handleSaveStaff` reads status, but `addStaff` payload omits it; `hr.js` hard-codes `'active'`.

### NEG-09: Invalid Pagination Query
- **Steps**:
  1. `GET /api/hr/staff?page=-1&limit=0`, `limit=abc`, `limit=100000`.
- **Expected Result (target)**:
  - **[Gap]** — `hr.js` does not validate `page`/`limit`; `(page-1)*limit` can go negative, `NaN`, or request huge pages. Target: coerce to integers, `page ≥ 1`, `1 ≤ limit ≤ 100`, else `400`.

### NEG-10: Invalid Staff ID Format
- **Steps**:
  1. `GET|PUT|DELETE /api/hr/staff/abc`, `/0`, `/-5`, `/1.5`.
- **Expected Result**:
  - **[Implemented]** — `isValidId` rejects → `400 Invalid staff ID.` (`1.5` also invalid).

### NEG-11: Non-Existent Staff ID
- **Steps**:
  1. `GET|PUT|DELETE /api/hr/staff/<valid-but-absent-uuid>`.
- **Expected Result**:
  - `GET`/`PUT` → `404 Staff not found.`
  - **[Gap]** — `DELETE` always returns `200` even when `rowCount = 0`; target should `404`.

### NEG-12: Unauthorized Role (Write Operations)
- **Steps**:
  1. Log in as `teacher`, `student`, `parent`, `librarian`, `hostel_warden`, or `transport_manager`.
  2. `POST`, `PUT`, `DELETE /api/hr/staff`.
- **Expected Result**:
  - **[Implemented]** — `403 Insufficient permissions.` for write routes.
  - Note: `DELETE` excludes `hr_manager` (only `super_admin`, `school_admin`, `admin`) — verify policy intent.

### NEG-13: Unauthenticated / Expired Token
- **Steps**:
  1. Call any `/api/hr/staff` endpoint with no cookie/bearer.
  2. Call with an expired or tampered token; call without `tokenType: "access"`.
- **Expected Result**:
  - `401 Authentication required.` / `401 Token expired or invalid.`; client interceptor attempts one refresh, then redirects to `/login` on failure ([axios.ts](file:///c:/Users/srini/school-management/school-frontend/src/lib/axios.ts#L99-L128)).
  - Note: `/api/staff` (`staffRouter`) reads **only `req.cookies.access_token`**, so a bearer-only client gets `401` even with a valid token.

### NEG-14: Cross-Tenant Access
- **Precondition**: Two tenants A and B, each with staff.
- **Steps**:
  1. As tenant A user, `GET /api/hr/staff/<B-staff-id>`, `PUT`, `DELETE`.
  2. As non-`super_admin`, send `X-Tenant-ID: B` while authenticated to A.
  3. As `super_admin`, send `X-Tenant-ID: B` intentionally.
- **Expected Result**:
  - Tenant A user cannot read/modify B rows (`404`), and list never returns B rows.
  - Only `super_admin` may switch via `X-Tenant-ID` ([tenant.js](file:///c:/Users/srini/school-management/school-backend/src/middleware/tenant.js#L7-L13)).
  - **[Gap]** — `GET /api/hr/staff` has **no `requireRole`**, and `/hr/staff` route has **no `requiredRoles`**, so `student`/`parent` can read their own tenant's directory.

### NEG-15: Backend/Database Failure Recovery
- **Steps**:
  1. Simulate `500`/network failure for `GET /hr/staff`.
  2. Simulate a failed `POST`/`PUT`.
- **Expected Result (target)**:
  - **[Gap]** — `fetchHRData` uses `Promise.allSettled` and silently retains the previous `staffList`; no error banner/toast/retry. On save failure, the modal closes and the promise rejection is unhandled. Target: loading spinner, error state with retry, inline save error, modal stays open on failure.

### NEG-16: Required-Field Bypass via Non-Submit Button
- **Steps**:
  1. Leave fields blank and click **Save Staff Member** (a `type="button"`).
- **Expected Result**:
  - Browser constraint validation should run only on real submission; today it does not. Target: convert to `<form onSubmit>` or validate manually before calling the store.

### NEG-17: Over-Long Field Values
- **Steps**:
  1. Submit `first_name` 101+ chars, `department`/`designation` 101+ chars, `last_name` 100+ chars.
- **Expected Result (target)**:
  - **[Gap]** — `hr.js` has no length checks; Postgres `varchar` without a specified limit accepts arbitrary length in the live schema. Documented schema (`VARCHAR(100/200)`) would raise `22001`. Target: explicit `400`.

### NEG-18: Script/XSS Payload in Name or Department
- **Steps**:
  1. Save name `<img src=x onerror=alert(1)>`; view list, grid, and profile.
- **Expected Result**:
  - React escapes text nodes; no script execution. Verify no `dangerouslySetInnerHTML` is used.
  - Backend stores the string as-is; output encoding must protect all render paths.

### NEG-19: Search/Filter No-Results
- **Steps**:
  1. Search `zzzzzz` or choose a department with no active staff.
- **Expected Result**:
  - Empty state renders; no pagination footer; **Clear all filters** restores the full list.

### NEG-20: Malformed JSON / Wrong Content-Type
- **Steps**:
  1. `POST /api/hr/staff` with invalid JSON or `text/plain`.
- **Expected Result**:
  - Express JSON parser error handled by the global error handler → `400`, not a crash ([app.js](file:///c:/Users/srini/school-management/school-backend/src/app.js), [errorHandler.js](file:///c:/Users/srini/school-management/school-backend/src/middleware/errorHandler.js)).

### NEG-21: Double Submit / Rapid Duplicate Click
- **Steps**:
  1. Double-click **Save** quickly.
- **Expected Result (target)**:
  - **[Gap]** — no disabled/loading guard; two `POST`s can fire, creating duplicates (or colliding auto employee numbers). Target: disable while pending + idempotency guard.

### NEG-22: Invalid Status Value
- **Steps**:
  1. `PUT /api/hr/staff/:id` with `status: "retired"`; `PATCH /api/staff/:id/status` with `status: "retired"`.
- **Expected Result**:
  - `hr.js` PUT has **no status enum validation** → writes arbitrary text; `staffRouter` PATCH rejects with `400`. Target: accept only `active|inactive|on_leave|terminated` at every write path and enforce a DB `CHECK`.

---

## 4. Field-Level Validation Matrix

| Field | UI Control | Required | Rules & Constraints (target) | Backend today (`hr.js`) | DB today | Expected Error |
|---|---|---|---|---|---|---|
| **Full Name** (`name` → `first_name` + `last_name`) | Text | Yes | Trimmed; first ≤ 100, last ≤ 100; must contain ≥ 1 non-space char | Requires `firstName` and `lastName` truthy; no length check | `varchar` nullable (live) | `400 "First and last name are required."` |
| **Role** (`role` → `designation`) | Text | Yes | Trimmed; ≤ 100 chars | No validation; `null` if empty | `varchar` nullable | `400` target |
| **Department** (`department`) | Select (`Academics`, `Administration`, `Sports`, `Library`, `Student Services`) | No (defaults `Academics`) | Must be one of allowed values at API; ≤ 100 | No enum validation; accepts any string | `varchar` nullable | `400` target |
| **Status** (`status`) | Select (`Active`, `On Leave`, `Inactive`) | No (defaults `Active`) | Enum `active\|on_leave\|inactive\|terminated`; create must honour selection | POST hard-codes `active`; PUT passes through without enum check | `varchar`, no `CHECK`, default `active` | `400` on invalid; current silently accepts |
| **Email** (`email`) | `type="email"` text | Yes (form) / optional (API) | RFC-ish `^[^\s@]+@[^\s@]+\.[^\s@]+$`; trim + lowercase; ≤ 200/255; unique per tenant (decision) | **No validation**; stored as given | `varchar` nullable; **not unique** | `400 "Invalid email address"` (target) |
| **Phone** (`phone`) | `type="tel"` text | Yes (form) / optional (API) | Digits plus `+ - ( ) space`; 7–20 chars; normalize on save | **No validation**; stored as given | `varchar` nullable | `400` target |
| **Employee #** (`employeeNumber` / `employeeCode`) | None (auto) | Yes | Unique per tenant; ≤ 50; immutable after create (or audited) | Accepts `employeeNumber`; UI sends `employeeCode` (dropped); auto `EMP-####` has collision risk | **Column absent**; `staff_id` global unique NOT NULL | `409` on duplicate; `500` today |
| **Joining Date** (`joiningDate`) | None (auto today) | Yes | Valid `YYYY-MM-DD`; not a future date (policy); immutable or audited | POST defaults today; PUT ignores it; no format validation | `date` nullable | `400 "joiningDate must be..."` |
| **Salary** (`salaryPaise` / `salary`) | None | No | Non-negative integer paise; `salary = paise/100` kept consistent | POST computes from `salaryPaise` or `salary`; no validation here | `bigint` / `numeric` nullable | `400` target |
| **Employment Type** (`employmentType`) | None | No (default `full_time`) | Enum `full_time\|part_time\|contract\|temporary` | Not settable via `hr.js` POST; `staffRouter` validates | `varchar` nullable | `400` |
| **Qualification / Address / Bank** | None | No | Trimmed strings; lengths per schema | Not exposed by `hr.js` | nullable | optional |
| **Staff ID** (`id`) | Route param | Yes | Positive integer or UUID; tenant-owned | `isValidId` | `uuid` PK | `400` / `404` |
| **Tenant ID** (`tenant_id`) | Token / `X-Tenant-ID` | Yes | Resolved from JWT; header only for `super_admin` | `resolveTenant` | FK-ish `uuid` (no NOT NULL) | `400 "Tenant context missing"` |
| **Pagination** (`page`, `limit`) | None (UI sends `limit=100`) | No | `page ≥ 1`; `1 ≤ limit ≤ 100` | Not validated | — | `400` target |

---

## 5. Database Integrity Scenarios

### DB-01: Tenant Isolation at the Row Level
- **Steps**:
  1. Insert staff for tenant A and tenant B.
  2. Query `SELECT * FROM staff WHERE tenant_id = $A`.
- **Expected Result**:
  - Only A rows return; every API statement includes `tenant_id = $n`.
  - **[Partial]** — `staff.tenant_id` is nullable and not `NOT NULL`; rows inserted without a tenant become invisible/orphaned.

### DB-02: `staff_id` Nullability & Global Uniqueness
- **Steps**:
  1. `INSERT INTO staff (tenant_id, first_name, ...) VALUES (...)` **without** `staff_id`.
  2. Insert the same `staff_id` for two different tenants.
- **Expected Result**:
  - Step 1 → `23502 not-null violation` (this is why `hr.js` POST fails).
  - Step 2 → `23505 unique violation` because the unique index is **global**, not `(tenant_id, staff_id)`.
  - Target: `staff_id NOT NULL` plus `UNIQUE (tenant_id, staff_id)`; `hr.js` must populate it.

### DB-03: Schema Drift — Missing `employee_number`
- **Steps**:
  1. `SELECT employee_number FROM staff LIMIT 1`.
- **Expected Result**:
  - **[Critical]** — `42703 column does not exist`. Reconcile by either adding `employee_number VARCHAR(50)` with `UNIQUE (tenant_id, employee_number)` or changing `hr.js`/`staffRouter` to use `staff_id`.
  - Apply the chosen migration to the live DB and re-run POS-01/POS-07.

### DB-04: Status Domain Integrity
- **Steps**:
  1. `UPDATE staff SET status = 'retired'` directly.
  2. `PUT /api/hr/staff/:id { status: "retired" }`.
- **Expected Result**:
  - Target: `CHECK (status IN ('active','inactive','on_leave','terminated'))` rejects invalid values; API returns `400`.
  - **[Gap]** — no constraint today; API PUT writes any string.

### DB-05: `is_active` vs `status` Consistency
- **Steps**:
  1. Soft-delete via `DELETE /api/hr/staff/:id`.
  2. Check `status` and `is_active`.
- **Expected Result (target)**:
  - Both become inactive (`status='inactive'`, `is_active=false`).
  - **Current**: **[Gap]** — only `status` changes; dashboard still counts the person as active (see LNK-04).

### DB-06: Email Uniqueness / Case Handling
- **Steps**:
  1. Insert `John@School.edu` and `john@school.edu` for the same tenant.
- **Expected Result (target)**:
  - Case-insensitive uniqueness per tenant (functional unique index on `LOWER(email)`), or an explicit documented decision to allow duplicates.
  - **Current**: **[Gap]** — duplicates allowed.

### DB-07: Salary Dual-Column Consistency
- **Steps**:
  1. Create staff with `salaryPaise = 5000000`.
  2. Read `salary` and `salary_paise`.
- **Expected Result**:
  - `salary = 50000.00` and `salary_paise = 5000000` remain consistent; no mixed/partial writes.
  - **Current**: **[Partial]** — `hr.js` writes only `salary_paise`; `salary` stays `NULL`, so payroll and reports reading `salary` disagree.

### DB-08: Referential Integrity — Leave / Payroll
- **Steps**:
  1. Create leave requests, leave balances, salary structure, and payslip rows for a staff id.
  2. Delete that staff row **hard** (`DELETE FROM staff`).
- **Expected Result**:
  - With the full-schema `ON DELETE CASCADE`, children are removed. With [008_hr.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/008_hr.sql#L30-L43) (`REFERENCES staff(id)` with no cascade) deletion is blocked.
  - Because the app only soft-deletes, **no cascade should fire**; verify history is retained.
  - Target: choose one policy and align all environments.

### DB-09: `staff_attendance` FK Mismatch
- **Steps**:
  1. Insert `staff_attendance.staff_id = <staff.id>` from the directory.
- **Expected Result**:
  - **[Gap]** — `staff_attendance.staff_id` references `users(id)`, not `staff(id)`. Insert throws `23503` unless the value is a user id. This breaks Staff Directory ↔ Attendance linkage; target: reference `staff(id)` (or a documented `staff.user_id` mapping).

### DB-10: Updated-At Maintenance
- **Steps**:
  1. `UPDATE staff SET phone = ...` via the API.
- **Expected Result**:
  - `updated_at` changes (`hr.js` sets `NOW()` on PUT/status/delete).
  - Direct SQL updates do not; target: `BEFORE UPDATE` trigger for consistency.

### DB-11: Index & Query Performance
- **Steps**:
  1. Seed 10k staff rows for one tenant; run list/search/filter.
- **Expected Result**:
  - `tenant_id` index used; search/filter on `department`, `status`, `LOWER(email)` benefits from composite indexes.
  - Current only `idx_staff_tenant` exists; expect sequential scans for `department`/`status` at scale.

### DB-12: Orphan & Null Handling
- **Steps**:
  1. Insert staff with `tenant_id = NULL`; delete the tenant.
- **Expected Result**:
  - Target: `tenant_id NOT NULL` and `ON DELETE CASCADE` to tenant; no orphan rows.
  - **Current**: `tenant_id` nullable, `ON DELETE CASCADE` present in `008_hr.sql`.

---

## 6. Linkable (Cross-Module) Scenarios

### LNK-01: Staff Directory ↔ Leave Management (`/hr/leave`)
- **Steps**:
  1. Create leave requests referencing `staff_id`.
  2. Open Leave Management and verify the staff name/department join.
  3. Approve and reject.
- **Expected Result**:
  - `GET /api/hr/leave` joins `staff` correctly and returns `first_name`, `last_name`, `employee_number`, `department`.
  - **[Critical]** — `GET /api/hr/leave` is registered **after** `GET /:id` in [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L115-L209), so Express may match `/:id` with `id="leave"` → `400 Invalid staff ID.` Fix by registering `/leave` before `/:id` or scoping routes (`/staff/:id`).
  - Approving leave should optionally set staff `status='on_leave'` for the leave window (target business rule).

### LNK-02: Staff Directory ↔ Staff Attendance (`/hr/attendance`)
- **Steps**:
  1. Open Staff Attendance; it calls `GET /api/hr/attendance`.
  2. Mark attendance for a directory staff member.
- **Expected Result**:
  - The attendance roster lists active staff with name, employee number, department.
  - **[Critical]** — `GET /api/hr/attendance` is also shadowed by `/:id` → `400 Invalid staff ID.`
  - **[Gap]** — `staff_attendance.staff_id → users(id)`, so directory ids cannot be written directly; reconcile the FK or consistently use `staff.user_id`.
  - Staff marked `On Leave`/`Inactive` should be excluded from the default roster.

### LNK-03: Staff Directory ↔ Payroll (`/hr/payroll`)
- **Steps**:
  1. Configure a salary structure for a directory staff id (`POST /api/payroll/structures`).
  2. Create a payroll run, generate payslips, approve, disburse.
  3. Open `GET /api/payroll/summary` and payslips.
- **Expected Result**:
  - `staff_salary_structures`, `payslips`, `payroll_runs` join to `staff`; `active_staff_count` reflects `status='active'`.
  - Deleting/deactivating a staff member must not erase historical payslips (soft delete).
  - **[Gap]** — payroll reads `salary_paise` while `hr.js` may leave `salary` null; verify both stay consistent (DB-07).

### LNK-04: Staff Directory ↔ Dashboard Counts (`/dashboard`)
- **Steps**:
  1. Note `active_staff` on the admin dashboard.
  2. Add a staff member; deactivate one via `DELETE /api/hr/staff/:id`.
  3. Refresh the dashboard.
- **Expected Result**:
  - Counts update from `staff` in the same tenant.
  - **[Gap]** — dashboard counts `is_active = true` ([dashboard.js](file:///c:/Users/srini/school-management/school-backend/src/routes/dashboard.js#L34-L36)), while `hr.js` delete only sets `status='inactive'`; deactivated staff are **still counted**. Fix DB-05 or align the dashboard query.

### LNK-05: Staff Directory ↔ Timetable / Class Teacher (`/academics/timetable`, `/admin/class-year-offerings`)
- **Steps**:
  1. Assign a directory staff member as class teacher / timetable teacher.
  2. Verify the teacher name in timetable and class offering screens.
- **Expected Result**:
  - Teacher selectors list eligible staff (designation/department-based).
  - **[Gap]** — `class_year_offerings.teacher_id` and `timetable.teacher_id` reference **`users(id)`**, not `staff(id)` ([003_school_setup.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/003_school_setup.sql#L46), [005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql#L8)). A staff row without a linked `user_id` cannot be assigned. Target: require/auto-provision `staff.user_id` or change the FKs.

### LNK-06: Staff Directory ↔ ID Cards — “Staff” Scope (`/admin/id-cards`)
- **Steps**:
  1. Generate ID cards using the `Staff` scope.
  2. Verify names/designations/photos come from the directory.
- **Expected Result**:
  - Staff-scope generation pulls directory rows for the tenant.
  - **[Gap]** — current ID card generation is student-centric/mock; staff scope is not wired to `staff`.

### LNK-07: Staff Directory ↔ Library (`/library`)
- **Steps**:
  1. Issue a book to a staff borrower.
  2. Verify the borrower resolves to a directory staff member.
- **Expected Result**:
  - `book_loans.borrower_id` references `users(id)`; directory staff need a `user_id` to borrow. Document the mapping and test staff with/without accounts.

### LNK-08: Staff Directory ↔ Communication (`/communication`)
- **Steps**:
  1. Send a message/notice targeting staff or a department.
  2. Open **Send Message** from a staff profile.
- **Expected Result**:
  - Recipient resolution uses staff `user_id`/department; `mailto:` fallback works.
  - **[Partial]** — profile mailto works; in-app targeting depends on `staff.user_id` being populated.

### LNK-09: Staff Directory ↔ Audit Log (`/admin/audit-log`)
- **Steps**:
  1. Create, update, deactivate a staff member.
  2. Query `GET /api/audit` / open Audit Log.
- **Expected Result (target)**:
  - Entries `CREATE`, `UPDATE`, `DELETE` with `entityType: 'Staff'`, entity id, actor, tenant.
  - **Current**: **[Gap]** — `hr.js` imports no audit logger and records nothing, unlike other modules that use `logAudit`.

### LNK-10: Staff Directory ↔ User Accounts / Auth (`/login`)
- **Steps**:
  1. Link `staff.user_id` to a `users` row with role `teacher`.
  2. Log in as that user; verify `/auth/me` and Teacher dashboard.
  3. Deactivate the staff member; verify login/session policy.
- **Expected Result**:
  - Directory changes propagate to account status only if explicitly designed; deactivation should revoke or block access (target).
  - **[Gap]** — no account-provisioning flow from the directory; `user_id` is never set by `hr.js` create/update.

### LNK-11: Staff Directory ↔ Reports / Analytics (`/reports`, `/dashboard`)
- **Steps**:
  1. Generate HR/staff reports and attendance/payroll analytics.
  2. Compare headcount, department mix, and status counts with the directory.
- **Expected Result**:
  - Counts reconcile across directory, dashboard, payroll, and reports for the same tenant/date.
  - Verify `status` vs `is_active` definitions are used consistently.

### LNK-12: Staff Directory ↔ Tenant Provisioning (`/tenant`, `super_admin`)
- **Steps**:
  1. As `super_admin`, switch `X-Tenant-ID` and load `/hr/staff`.
  2. Create a staff member in the switched tenant.
- **Expected Result**:
  - Rows are written to the selected tenant; switching back hides them.
  - **[Gap]** — `super_admin` header switching works in `resolveTenant`, but auto employee numbering uses `Date.now()` (not tenant-aware) and may collide.

---

## 7. Current Codebase Gaps & Remediation Checklist

> **Status: addressed in v1.1.** This table is the original gap analysis (kept for traceability). See **§11 Remediation Log** for the implemented changes and verification evidence.

| # | Severity | Gap | Evidence | Failing scenarios |
|---|---|---|---|---|
| 1 | **Critical** | `hr.js` reads/writes `employee_number`, absent from live `staff` | Verified `42703`; [hr.js#L22](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L22), `#L86` | POS-01, POS-07, POS-12, POS-14, NEG-06 |
| 2 | **Critical** | POST omits required `staff_id` (`NOT NULL UNIQUE`) | Live schema; [hr.js#L84-L103](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L84-L103) | POS-07, DB-02 |
| 3 | High | List defaults to `status='active'`; UI never requests `all`, so On Leave/Inactive are hidden | [hr.js#L18](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L18), [hrStore#L122](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts#L122) | POS-04, POS-14, NEG-08 |
| 4 | High | `GET /hr/leave` and `GET /hr/attendance` shadowed by `GET /:id` | [hr.js#L115](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L115) before `#L182`/`#L285` | LNK-01, LNK-02 |
| 5 | High | No role guard on `GET /api/hr/staff`; `/hr/staff` route lacks `requiredRoles` | [hr.js#L16](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L16), [router.tsx#L223](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L223) | NEG-12, NEG-14 |
| 6 | High | Create drops `status`; `employeeCode` vs `employeeNumber` mismatch | [hrStore#L144-L163](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/store/hrStore.ts#L144-L163) | POS-07, NEG-08 |
| 7 | High | No email/phone/length validation in `hr.js` | [hr.js#L62-L112](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L62-L112) | NEG-03, NEG-04, NEG-05, NEG-17 |
| 8 | Medium | Form `required` never runs (button outside `<form>`); no error UI/loading | [StaffDirectory#L438-L487](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx#L438-L487) | NEG-01, NEG-15, NEG-16, NEG-21 |
| 9 | Medium | No delete UI; soft delete doesn't set `is_active`; always `200` | [StaffDirectory](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx), [hr.js#L162-L175](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L162-L175) | POS-16, NEG-11, DB-05, LNK-04 |
| 10 | Medium | `staff_attendance.staff_id → users(id)` mismatch | [pgadmin_full_schema.sql#L583](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql#L583) | LNK-02, DB-09 |
| 11 | Medium | No audit logging for staff CRUD | [hr.js](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js) (no `logAudit`) | LNK-09 |
| 12 | Medium | No email uniqueness; `staff_id` unique globally not per tenant | Live schema | NEG-07, DB-02, DB-06 |
| 13 | Low | Pagination params unvalidated; `meta.total` ignores filters | [hr.js#L18-L54](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L18-L54) | NEG-09, POS-14 |
| 14 | Low | Sort is case-sensitive; status sort is lexical | [StaffDirectory#L70-L84](file:///c:/Users/srini/school-management/school-frontend/src/features/hr/components/StaffDirectory.tsx#L70-L84) | POS-05 |
| 15 | Low | Duplicate contracts (`/api/hr/staff` PUT vs `/api/staff` PATCH); cookie-only auth on `staffRouter` | [staffRouter.js](file:///c:/Users/srini/school-management/school-backend/src/services/staffRouter.js#L9-L52) | NEG-12, NEG-13 |
| 16 | Low | `salary` and `salary_paise` can diverge | [hr.js#L81-L103](file:///c:/Users/srini/school-management/school-backend/src/routes/hr.js#L81-L103) | DB-07, LNK-03 |

**Recommended fix order**: (1) schema/API reconciliation, (2) route ordering, (3) auth guards, (4) create/update contract + validation, (5) UX feedback/loading, (6) delete + `is_active`, (7) audit, (8) DB constraints/indexes.

---

## 8. Test Data Setup

> Run against the local DB (`school_erp`). Use a real tenant id. As of v1.1 the seed can omit `employee_number`; the `trg_staff_identifiers` trigger backfills it from `staff_id`. The seed still inserts directly so it exercises the schema rather than the API validators.

```sql
-- 0) Seed against the first tenant (works in any SQL client: pgAdmin, psql, DBeaver)
INSERT INTO staff
  (tenant_id, staff_id, first_name, last_name, email, phone,
   department, designation, joining_date, employment_type, salary_paise, status, is_active)
SELECT
  t.id,
  v.staff_id, v.first_name, v.last_name, v.email, v.phone,
  v.department, v.designation, v.joining_date::date, v.employment_type,
  v.salary_paise, v.status, v.is_active
FROM (SELECT id FROM tenants ORDER BY created_at LIMIT 1) AS t
CROSS JOIN (VALUES
  ('STF-TEST-001', 'Jane',  'Doe',    'jane.doe@school.edu',   '+1 234 567 890', 'Academics',      'Senior Teacher', '2024-06-01', 'full_time', 5000000, 'active',   TRUE),
  ('STF-TEST-002', 'John',  'Smith',  'john.smith@school.edu', '+1 234 567 891', 'Academics',      'Teacher',        '2023-08-15', 'full_time', 4200000, 'on_leave', TRUE),
  ('STF-TEST-003', 'Maria', 'Garcia', 'maria.g@school.edu',    '+1 234 567 892', 'Administration', 'Registrar',      '2022-01-10', 'full_time', 3800000, 'active',   TRUE),
  ('STF-TEST-004', 'Sam',   'Lee',    'sam.lee@school.edu',    '+1 234 567 893', 'Sports',         'Coach',          '2021-03-20', 'part_time', 2000000, 'inactive', FALSE),
  ('STF-TEST-005', 'Aisha', 'Khan',   'aisha.k@school.edu',    '+1 234 567 894', 'Library',        'Librarian',      '2020-09-05', 'full_time', 3500000, 'active',   TRUE)
) AS v(staff_id, first_name, last_name, email, phone, department,
       designation, joining_date, employment_type, salary_paise, status, is_active);

-- 1) Verify
SELECT staff_id, first_name, last_name, department, status, is_active
FROM staff
WHERE tenant_id = (SELECT id FROM tenants ORDER BY created_at LIMIT 1)
ORDER BY staff_id;
```

Validation seed checks (expected **before** remediation):

```sql
-- DB-03: should raise 42703 today
SELECT employee_number FROM staff LIMIT 1;

-- DB-02: should raise 23502 today (proves hr.js POST cannot succeed)
INSERT INTO staff (tenant_id, first_name, last_name)
SELECT id, 'No', 'Id' FROM tenants ORDER BY created_at LIMIT 1;
```

Suggested negative fixtures:

| Fixture | Value | Purpose |
|---|---|---|
| Invalid email | `not-an-email` | NEG-03 |
| Long email | 300 `a`s + `@x.com` | NEG-04 |
| Bad phone | `abc` | NEG-05 |
| Duplicate id | `STF-TEST-001` | NEG-06 / DB-02 |
| Non-existent id | `00000000-0000-4000-8000-000000000000` | NEG-11 |
| Other-tenant id | staff row of tenant B | NEG-14 |
| XSS payload | `<img src=x onerror=alert(1)>` | NEG-18 |

---

## 9. Exit Criteria

| Layer | Pass gate |
|---|---|
| **Frontend** | List/grid render real tenant data; search/filter/sort/pagination correct; add/edit/view/mailto functional; loading + error + empty states; required/format errors inline; no unhandled rejections; direct `/hr/staff` access honours role policy. |
| **Backend** | `GET/POST/PUT/DELETE /api/hr/staff` return documented envelopes; tenant scoping on every query; role checks on writes (and reads per policy); validation (`400`), duplicates (`409`), missing (`404`); filtered `meta.total`; `/leave` and `/attendance` resolve correctly; audit entries emitted. |
| **Database** | Schema/API contract aligned (`employee_number` decision + `staff_id` populated); `staff_id`/email uniqueness policy enforced; `status` `CHECK`; `is_active`/`status` consistent; FKs correct (`staff_attendance`, `teacher_id`); updated-at maintained; no orphans. |
| **Cross-module** | Leave, Attendance, Payroll, Dashboard, Timetable, ID Cards, Library, Communication, Audit, and Auth all reconcile with the directory for the same tenant. |
| **Regression** | All `[Implemented]` and `[Baseline]` scenarios remain green after remediation; POS-01, POS-07, POS-12 are the primary go-live gates. |

---

## 10. Appendix — API Test Snippets

```bash
# List (target)
curl -s "http://localhost:5000/api/hr/staff?status=all&department=Academics&search=jane&page=1&limit=20" \
  -H "Authorization: Bearer $TOKEN" -H "X-Tenant-ID: $TENANT"

# Create (target contract)
curl -s -X POST "http://localhost:5000/api/hr/staff" \
  -H "Authorization: Bearer $TOKEN" -H "X-Tenant-ID: $TENANT" \
  -H "Content-Type: application/json" \
  -d '{"employeeNumber":"EMP-1001","firstName":"Jane","lastName":"Doe","email":"jane.doe@school.edu","phone":"+1 234 567 890","department":"Academics","designation":"Senior Teacher","status":"active","joiningDate":"2024-06-01"}'

# Read / update / soft-delete
curl -s "http://localhost:5000/api/hr/staff/$ID"     -H "Authorization: Bearer $TOKEN"
curl -s -X PUT "http://localhost:5000/api/hr/staff/$ID" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"designation":"Head of Department","status":"on_leave"}'
curl -s -X DELETE "http://localhost:5000/api/hr/staff/$ID" -H "Authorization: Bearer $TOKEN"

# Negative checks
curl -s -X POST "http://localhost:5000/api/hr/staff" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"firstName":"","lastName":""}'          # 400
curl -s "http://localhost:5000/api/hr/staff/abc" -H "Authorization: Bearer $TOKEN" # 400
curl -s "http://localhost:5000/api/hr/leave"     -H "Authorization: Bearer $TOKEN" # today: may 400 (route shadow)
```

> **Note on auth**: `hr.js` accepts the HttpOnly `access_token` cookie **or** `Authorization: Bearer`. The separate `staffRouter` mounted at `/api/staff` accepts both as of v1.1, so bearer-only tests work against either mount.

---

## 11. Remediation Log (v1.1 — implemented)

This section records what was changed in response to §7 and how it was verified. Section 7 is retained unchanged as the original gap analysis.

### 11.1 Changes

| # | Area | Change | Files |
|---|------|--------|-------|
| 1 | **Schema** | Added `employee_number` (backfilled from `staff_id`, then `NOT NULL`) so the API contract has a real column. Replaced the global `staff_id` unique constraint with per-tenant `(tenant_id, staff_id)` and `(tenant_id, employee_number)` indexes. Added a per-tenant lower(email) unique index. Added `status` `CHECK ('active','inactive','on_leave','terminated')`. `is_active` is kept in sync with `status`. Enforced `NOT NULL` on `tenant_id`, `status`, and `is_active`. Added `BEFORE INSERT` identifier trigger and `BEFORE UPDATE` `updated_at` trigger, plus tenant/status and tenant/department indexes. Idempotent, reruns without NOTICE output (session-level suppression), and recorded in `schema_migrations`. | `db/migrations/029_staff_directory_alignment.sql` |
| 2 | **Route ordering** | `/leave` and `/attendance` are registered before the legacy `/:id` compatibility route, so they can no longer be shadowed. | `src/routes/hr.js` |
| 3 | **Auth / role guards** | `GET /api/hr/staff` now requires a staff-read role; writes require admin/HR; deletes require admin. Frontend `/hr/staff`, `/hr/leave`, `/hr/attendance`, and `/hr/payroll` are wrapped in `RoleGate` to match the sidebar policy. | `src/routes/hr.js`, `src/app/router.tsx` |
| 4 | **Create contract** | `POST /api/hr/staff` accepts `employeeNumber` (with `employeeCode` fallback), auto-generates `EMP-XXXXXXXX` when absent, honours `status`, derives `is_active` (`active`/`on_leave` = employed), accepts `employmentType`, `joiningDate`, `salary`/`salaryPaise`, and returns `400`/`409` with actionable messages. `staff_id` is populated transactionally with `employee_number`. | `src/routes/hr.js` |
| 5 | **Update contract** | `PUT /api/hr/staff/:id` performs partial, validated updates, keeps `status`/`is_active` consistent, rejects empty payloads, maps unique violations to `409`, and returns `404` for unknown ids. | `src/routes/hr.js` |
| 6 | **Delete semantics** | `DELETE /api/hr/staff/:id` is a soft deactivate that sets `status='inactive'` **and** `is_active=false` (so Dashboard/Payroll stop counting the person), and returns `404` when nothing matched. | `src/routes/hr.js` |
| 7 | **Validation & pagination** | Field-level validation (name, email, phone, date, salary, enums) plus `page`/`limit` bounds, `search`, `department`, and `status` filters with filtered `meta.total`. DATE values are serialised as `YYYY-MM-DD` to avoid timezone shifts. | `src/routes/hr.js` |
| 8 | **Audit** | `CREATE`, `UPDATE`, `DELETE`, `CREATE` (leave), `APPROVE`, `REJECT` events are written via `logAudit`. | `src/routes/hr.js` |
| 9 | **Store** | `addStaff` sends the real contract and honours status; `updateStaff` maps partial fields; `deleteStaff` added; all reads normalise API rows; `fetchHRData` uses `allSettled` and surfaces a single error; leave/attendance rows are mapped. | `src/features/hr/store/hrStore.ts` |
| 10 | **UI** | Form now submits through `<form onSubmit>` (native `required` fires), validates email/phone inline, shows success/error toasts, keeps the modal open on failure, disables inputs while saving, exposes a Joining Date field, and adds a confirmed **Deactivate** action (hidden for roles the API would reject). Loading, error-with-retry, and empty states render explicitly. | `src/features/hr/components/StaffDirectory.tsx` |
| 11 | **Compatibility** | The legacy `/api/staff` mount now aliases the canonical HR router, so both mounts share the same guards, validation, and response contract. `staffRouter` also accepts Bearer tokens for direct callers. | `src/app.js`, `src/services/staffRouter.js` |

### 11.2 Live schema after migration

```
columns:  employee_number (NOT NULL), staff_id (NOT NULL), tenant_id (NOT NULL),
          status (NOT NULL), is_active (NOT NULL)
indexes:  uq_staff_tenant_staff_id, uq_staff_tenant_employee_number,
          uq_staff_tenant_email_lower, idx_staff_tenant_status,
          idx_staff_tenant_department
checks:   chk_staff_status
triggers: trg_staff_identifiers, trg_staff_updated_at
```

### 11.3 Verification evidence

| Check | Command | Result |
|---|---|---|
| Backend syntax | `node --check src/routes/hr.js` / `src/services/staffRouter.js` | OK |
| TypeScript | `node ./node_modules/typescript/bin/tsc --noEmit` (frontend) | No errors |
| Production build | `node ./node_modules/vite/bin/vite.js build` | Built successfully |
| API integration | In-process suite against `app.js` with real JWT + DB | **33/33 checks passed** |

The integration suite covers: list envelope + `meta.total`; the `/api/staff` alias; create with `on_leave`, joining date, salary sync, generated identifiers; get-by-id; partial update (status/`is_active`/designation); `/leave` and `/attendance` reachability; blank name, invalid email, invalid status, invalid phone, duplicate employee number (`409`), `page=0`/`limit=101` (`400`), invalid id (`400`), missing id (`404`), delete missing (`404`), teacher write (`403`), unauthenticated read (`401`), cross-tenant read (`404`); soft delete flags; and audit rows for `CREATE`/`UPDATE`/`DELETE`.

### 11.4 Residual follow-ups (out of scope for this pass)

- **`staff_attendance.staff_id` → `users(id)`**: the FK still points at `users`, not `staff`. Changing it would break existing attendance/payroll joins and needs a data-migration plan, so it is deliberately unchanged; the directory reads no longer depend on that FK.
- **Payroll joins**: payroll still joins `staff` by its own columns; the new `employee_number` is additive and does not alter payroll.
- **Email uniqueness**: creating `uq_staff_tenant_email_lower` fails if a tenant already has duplicate emails; resolve those rows first. The API prevents new duplicates on write.
- **Port**: snippets use `:5000`; this environment currently runs the API on `:5001` (`PORT` in `.env`). Adjust the base URL when executing them.
- **Cleanup**: the temporary apply/verify scripts live outside the repo under the system temp directory and are not part of the change set.
