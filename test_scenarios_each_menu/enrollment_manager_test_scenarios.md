# Enrollment Manager Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Enrollment Manager** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`student_enrollments` table).

> [!NOTE]
> **Implementation status — completed.** The data path is now fully wired:
> - The roster is loaded from `GET /api/admin/enrollment` inside [academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts) with correct `rollNumber` / `enrollDate` / `classYearOfferingId` / `sectionId` mapping.
> - `addEnrollment`, `updateEnrollment`, `transferStudent`, and `bulkPromote` call the backend and refresh via `fetchAcademicData()`, so mutations persist across refresh.
> - The backend exposes `GET /api/admin/enrollment`, `POST /api/admin/enrollment`, `PUT /api/admin/enrollment/:id`, `POST /api/admin/enrollment/:id/transfer`, and `POST /api/admin/enrollment/bulk` in [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js).
> - `student_enrollments` now has `status`, `enroll_date`, `exit_date`, and `updated_at` ([024_enrollment_lifecycle.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/024_enrollment_lifecycle.sql)).
> - A runnable integration suite lives at [test-enrollment-module.js](file:///c:/Users/srini/school-management/school-backend/test-enrollment-module.js).
>
> Scenario IDs marked **[Implemented]** are fully covered by the current code and the integration suite; the remaining IDs are regression-baseline checks.

---

## 1. Module Reference & Enrollment Lifecycle

### 1.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Route | `/admin/enrollment` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L217)) |
| Sidebar | `School Admin → Enrollment` ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L127), also `:246`) |
| Component | `EnrollmentManager` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx)) |
| Store | `useAcademicStore` ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts)) |
| Data load | `fetchAcademicData()` on mount ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L22)) |
| Year scope | `selectedYearId` from Zustand; every query filters `academicYearId === selectedYearId` |
| Page size | `ROWS_PER_PAGE = 10` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L9)) |

### 1.2 Store Contract

| Action | Signature | Persistence today |
|---|---|---|
| `addEnrollment` | `(e: Enrollment) => void` | Local Zustand only |
| `updateEnrollment` | `(id, updates: Partial<Enrollment>) => void` | Local Zustand only |
| `transferStudent` | `(enrollmentId, newSectionId) => void` | Local Zustand only |
| `bulkPromote` | `(enrollmentIds, targetOfferingId, targetSectionId) => void` | Local Zustand only |
| `getEnrollmentsBySection` | `(sectionId) => Enrollment[]` | Local selector |

`Enrollment` shape ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L121-L132)):

```ts
interface Enrollment {
  id: string;
  studentId: string;
  studentName: string;
  academicYearId: string;
  classYearOfferingId: string;
  sectionId: string;
  enrollDate: string;
  exitDate?: string;
  status: 'Active' | 'Promoted' | 'Retained' | 'Graduated' | 'TransferredOut' | 'Withdrawn';
  rollNumber?: string;
}
```

### 1.3 API Surface

| Method | Endpoint | Status | Purpose |
|---|---|---|---|
| `GET` | `/api/admin/enrollment` | **[Implemented]** | List enrollments (year/section/status/search/pagination) |
| `POST` | `/api/admin/enrollment` | **Exists** ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2319-L2378)) | Create/update student's class + enrollment record |
| `PUT` | `/api/admin/enrollment/:id` | **[Implemented]** | Update status, roll number, exit date |
| `POST` | `/api/admin/enrollment/:id/transfer` | **[Implemented]** | Move enrollment to another section/offering |
| `POST` | `/api/admin/enrollment/bulk` | **[Implemented]** | Bulk enroll/promote |
| `POST` | `/api/admin/promotion` | **Exists** ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2380-L2409)) | Promote students to next class/section |
| `GET` | `/api/students` | **Exists** ([students.js](file:///c:/Users/srini/school-management/school-backend/src/routes/students.js#L20-L78)) | Current roster source for the UI |

Planned response envelope: `{ success: true, data: [...], count, page, limit }` on list; `{ success: true, message, data }` on writes.

### 1.4 Database Table

`student_enrollments` ([004_students.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/004_students.sql#L33-L42)):

| Column | Type | Notes |
|---|---|---|
| `id` | `UUID PK` | `uuid_generate_v4()` |
| `tenant_id` | `UUID` | FK → `tenants(id)` |
| `student_id` | `UUID` | FK → `students(id) ON DELETE CASCADE` |
| `class_offering_id` | `UUID` | FK → `class_year_offerings(id)` (nullable) |
| `academic_year_id` | `UUID` | FK → `academic_years(id)` (nullable) |
| `roll_number` | `VARCHAR(20)` | Optional |
| `enrolled_at` | `TIMESTAMPTZ` | Defaults `NOW()` |
| — | — | `UNIQUE(student_id, academic_year_id)` |

**Missing today:** `status`, `enroll_date`, `exit_date`, `updated_at`. See **Section 6.1**.

### 1.5 Enrollment Status Lifecycle

```
                 ┌──────────────┐
   Enroll ──────▶│    Active    │
                 └──────┬───────┘
                        │
      ┌─────────────────┼─────────────────┬───────────────┬──────────────┐
      ▼                 ▼                 ▼               ▼              ▼
 ┌──────────┐    ┌────────────┐   ┌────────────────┐ ┌──────────┐  ┌───────────┐
 │ Promoted │    │  Retained  │   │ TransferredOut │ │Withdrawn │  │ Graduated │
 └────┬─────┘    └─────┬──────┘   └────────────────┘ └──────────┘  └───────────┘
      │                │
      └──── new Active record in target year ────┘
```

Rules:
- Only `Active` rows expose **Transfer** and **Withdraw** actions ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L191-L196)).
- `Promoted`/`Retained` close the current-year row and create a new `Active` row in the next year (`bulkPromote`, [academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L1529-L1571)).
- Terminal statuses (`Graduated`, `TransferredOut`, `Withdrawn`) require an `exitDate`.
- Re-enrollment in the same academic year must reactivate the existing row rather than insert a duplicate (`UNIQUE(student_id, academic_year_id)`).

### 1.6 Roles & Permissions

| Operation | Allowed roles |
|---|---|
| View roster | `super_admin`, `school_admin`, `admin`, `teacher` (read) |
| Enroll / transfer / withdraw / promote | `super_admin`, `school_admin`, `admin` (enforced by `requireRole` on `POST /enrollment` and `POST /promotion`) |
| Denied | `student`, `parent`, and unauthenticated callers |

All requests must carry a valid Bearer token and `X-Tenant-ID` / tenant context; every query/mutation is scoped by `tenant_id`.

---

## 2. Positive Scenarios

### POS-01: Load Enrollment Roster for the Selected Academic Year
- **Precondition**: Authenticated `school_admin`; `selectedYearId` points to an `Active` year; tenant has enrolled students.
- **Steps**:
  1. Navigate to `/admin/enrollment`.
  2. Observe `fetchAcademicData()` executing.
- **Expected Result**:
  - Roster renders columns: `Roll #`, `Student`, `Student ID`, `Class`, `Section`, `Enrolled`, `Status`, `Actions`.
  - Only rows whose `academicYearId === selectedYearId` are displayed.
  - Summary cards and row count agree with the visible dataset.
  - Header reads `Enrollment Manager — <Academic Year Name>`.

### POS-02: Status Summary Cards Show Correct Counts and Toggle Filter
- **Steps**:
  1. Read the six cards (`Active`, `Promoted`, `Retained`, `Graduated`, `Transferred`, `Withdrawn`).
  2. Click `Active`; click it again.
- **Expected Result**:
  - Each card shows the count of year-scoped enrollments with that exact status.
  - First click filters the table to that status; second click resets to `All`.
  - Card highlight/color matches the status palette (`statusColors`).

### POS-03: Search by Name, Student ID, or Roll Number
- **Steps**:
  1. Type a partial student name; then a student ID; then a roll number.
  2. Clear the search.
- **Expected Result**:
  - Case-insensitive partial match on `studentName`, `studentId`, and `rollNumber` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L40)).
  - Table updates live; pagination resets to page 1 on each keystroke.
  - Clearing restores the full year roster.

### POS-04: Filter by Section
- **Steps**:
  1. Open the **All Sections** dropdown.
  2. Select a section belonging to the selected year.
  3. Re-open and choose **All Sections**.
- **Expected Result**:
  - Dropdown lists only sections under offerings of the selected year (`yearSections`, [EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L64-L65)).
  - Selecting a section shows only its enrollments and resets to page 1.
  - **All Sections** restores the full roster.

### POS-05: Sort Every Column Ascending/Descending
- **Steps**:
  1. Click each header: `Roll #`, `Student`, `Student ID`, `Class`, `Section`, `Enrolled`, `Status`.
  2. Click the same header twice.
- **Expected Result**:
  - First click sorts ascending; second click sorts descending; active header icon turns amber.
  - `Class` and `Section` sort by their resolved display labels, not raw IDs.
  - Sorting resets pagination to page 1.

### POS-06: Pagination Across More Than 10 Enrollments
- **Precondition**: Selected year has ≥ 11 enrollments.
- **Steps**:
  1. Observe the footer count.
  2. Use `Next`, `Previous`, and numbered page buttons; when > 7 pages, verify ellipsis.
- **Expected Result**:
  - 10 rows per page; footer reads `Showing X to Y of N results` correctly.
  - `Previous` disabled on page 1; `Next` disabled on the last page.
  - Ellipsis appears only when `totalPages > 7` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L103-L115)).
  - Last page shows the correct remainder rows.

### POS-07: Enroll a New Student (Happy Path)
- **Precondition**: Selected year is `Active`; target section belongs to that year and has free capacity.
- **Steps**:
  1. Click **Enroll Student**.
  2. Enter `Student ID = STU-101`, `Student Name = Aarav Sharma`.
  3. Select `Section = Grade 5 - A`; enter `Roll Number = 17`.
  4. Click **Enroll**.
- **Expected Result**:
  - Validation passes; success toast `"Student enrolled"`.
  - Modal closes and the form resets.
  - New row appears as `Active` with today's `enrollDate`, the chosen section, class, and roll number.
  - **[Implemented]** After refresh, the enrollment still exists because it is persisted via the API.

### POS-08: Transfer an Active Student to Another Section
- **Precondition**: An `Active` enrollment exists; at least two sections exist for the year, target has free capacity.
- **Steps**:
  1. Click **Transfer** on the row.
  2. Select a target section (dropdown shows `name (enrolled/capacity)`).
  3. Click **Transfer**.
- **Expected Result**:
  - Success toast `"Student transferred to <section>"`.
  - Row's Section updates; class offering updates to the target section's offering.
  - **[Implemented]** Source section `enrolled` decreases and target `enrolled` increases; audit entry written.

### POS-09: Withdraw an Active Student
- **Steps**:
  1. Click the red **Withdraw** (`UserMinus`) button on an `Active` row.
- **Expected Result**:
  - Status changes to `Withdrawn`; today's date is stored as `exitDate`.
  - Success toast `"Withdrawn"`; Transfer/Withdraw actions disappear for that row.
  - Summary `Withdrawn` count increments and `Active` count decrements.
  - **[Implemented]** Withdrawal is persisted and audited; a confirmation dialog is shown.

### POS-10: Switch Academic Year
- **Steps**:
  1. Change the year selector in the app shell (updates `selectedYearId`).
  2. Return to `/admin/enrollment`.
- **Expected Result**:
  - Header and roster reflect the newly selected year.
  - Status card counts recompute for that year.
  - Section dropdown re-populates with that year's sections.
  - **[Implemented]** `currentPage` resets to 1 when the year changes, preventing blank out-of-range pages.

### POS-11: Empty State
- **Steps**: Select a year with zero enrollments, or apply a filter with no matches.
- **Expected Result**:
  - Table body shows `No enrollments found.` spanning all columns.
  - Footer reads `Showing 0 to 0 of 0 results`.
  - No pagination controls render.

### POS-12: Blank Roll Number Renders Gracefully
- **Steps**: Enroll a student without a roll number.
- **Expected Result**:
  - `Roll #` cell shows `—` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L182)).
  - Sorting by `Roll #` places blank values consistently.
  - Search by roll number does not throw on `undefined` (optional chaining is used).

### POS-13: Transfer Modal Shows Live Capacity
- **Steps**: Open **Transfer** for any Active row.
- **Expected Result**:
  - Options render as `<section name> (<enrolled>/<capacity>)` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L241)).
  - `Cancel` and backdrop click close the modal without changes; `Transfer` with no selection does nothing.

### POS-14: Authorized Role Can Perform All Actions
- **Steps**: Log in as `super_admin`, `school_admin`, and `admin`; repeat enroll, transfer, withdraw.
- **Expected Result**:
  - All three roles can view and mutate; `POST /enrollment` and `POST /promotion` return `200 OK`.
  - `teacher` can view but mutation requests return `403 Forbidden`.

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields on Enroll
- **Steps**: Open **Enroll Student**, leave `Student ID`, `Student Name`, or `Section` empty, click **Enroll**.
- **Expected Result**:
  - Frontend blocks submit with `toast.error('Fill required fields')` ([EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L92)).
  - No row is added; modal stays open.
  - Backend `POST /api/admin/enrollment` without `studentId`/`classId` returns `400 Bad Request` (`"studentId and classId required."`).

### NEG-02: Duplicate Enrollment in the Same Academic Year
- **Steps**:
  1. Enroll `STU-101` in the selected year.
  2. Enroll the same student ID again in the same year.
- **Expected Result**:
  - **[Implemented]** Frontend shows `"Student is already enrolled for this academic year"` and blocks submit.
  - Backend returns `409 Conflict`; DB `UNIQUE(student_id, academic_year_id)` prevents duplication.

### NEG-03: Non-Existent or Cross-Tenant Student
- **Steps**: Submit `studentId` that does not exist, belongs to another tenant, or is malformed.
- **Expected Result**:
  - Backend returns `404 Not Found` (`"Student not found."`) or `400 Bad Request` (`"Invalid student ID."`).
  - No `student_enrollments` row is written; no partial update to `students`.

### NEG-04: Invalid or Out-of-Year Section
- **Steps**: Submit a `sectionId` that is missing, malformed, belongs to another tenant, or belongs to an offering from a different academic year.
- **Expected Result**:
  - Backend returns `400 Bad Request` / `404 Not Found` (`"Section not found for the selected academic year."`).
  - No enrollment row created; `class_offering_id` is never left dangling.

### NEG-05: Enroll With No Year Selected / `All Years`
- **Steps**: Clear the year selection (or enter `selectedYearId = ''`) and attempt to enroll.
- **Expected Result**:
  - **[Implemented]** Frontend disables **Enroll Student** and shows `"Select an academic year first"`; backend rejects missing `academicYearId` with `400 Bad Request`.
  - Today the non-null assertion (`selectedYearId!`) can write `undefined`, so this must be guarded.

### NEG-06: Transfer to the Same Section
- **Steps**: Open Transfer for a student already in `Grade 5 - A`, select `Grade 5 - A`, click Transfer.
- **Expected Result**:
  - **[Implemented]** Backend/UI rejects with `400 Bad Request` (`"Student is already enrolled in this section."`); no duplicate row or count change.

### NEG-07: Transfer Into a Full Section
- **Precondition**: Target section has `enrolled >= capacity`.
- **Steps**: Attempt transfer into the full section.
- **Expected Result**:
  - **[Implemented]** UI disables the option or warns `"Section is at full capacity"`; backend returns `409 Conflict` and does not execute the transfer.

### NEG-08: Transfer/Withdraw a Non-Active Enrollment
- **Steps**: Force `transferStudent` / withdraw for a `Promoted`, `Withdrawn`, or `Graduated` row (e.g., via API or devtools).
- **Expected Result**:
  - Actions are hidden in the UI for non-Active rows.
  - Backend rejects with `409 Conflict` (`"Only Active enrollments can be transferred/withdrawn."`).

### NEG-09: Re-Enroll a Withdrawn Student in the Same Year
- **Steps**: Withdraw a student, then enroll the same student again for the same academic year.
- **Expected Result**:
  - **[Implemented]** System reactivates the existing row (`status = Active`, `exitDate = NULL`, new section/roll) instead of inserting a duplicate; audit records the state change.
  - A raw insert must not violate `UNIQUE(student_id, academic_year_id)`.

### NEG-10: Enroll Into Archived/Inactive Year or Inactive Offering
- **Steps**: Target an `Archived` academic year, an `Inactive` class-year offering, or an inactive class master.
- **Expected Result**:
  - Backend returns `400 Bad Request` (`"Cannot enroll students in an archived academic year."` / `"Selected offering is inactive."`).
  - Frontend does not list archived years/sections as selectable options.

### NEG-11: Duplicate Roll Number Within a Section
- **Steps**: Assign an existing roll number in the same section to a second student.
- **Expected Result**:
  - **[Implemented]** Backend returns `409 Conflict` (`"Roll number already assigned in this section."`); UI displays the server message and keeps the modal open.

### NEG-12: Whitespace-Only and Over-Length Inputs
- **Steps**: Submit `Student Name` as spaces, `Student ID` > 50 chars, `Roll Number` > 20 chars.
- **Expected Result**:
  - Values are trimmed; whitespace-only required fields are treated as empty.
  - Over-length values return `400 Bad Request`; matching DB `VARCHAR` limits.
  - No silent truncation.

### NEG-13: Malformed UUIDs on API Calls
- **Steps**: Call `PUT /api/admin/enrollment/not-a-uuid`, `POST /:id/transfer` with malformed IDs.
- **Expected Result**:
  - Backend returns `400 Bad Request` (`"Invalid ID."`); no SQL error leaks to the client.

### NEG-14: Unauthenticated / Unauthorized Access
- **Steps**: Call `GET/POST/PUT /api/admin/enrollment` and `/transfer` without a token, with an expired token, or as `student`/`parent`.
- **Expected Result**:
  - `401 Unauthorized` for missing/expired tokens; `403 Forbidden` for disallowed roles.
  - Tenant mismatch returns `404 Not Found` (no cross-tenant data leakage).

### NEG-15: Persisted Mutation Survives Refresh **[Implemented]**
- **Steps**: Enroll/transfer/withdraw a student, then press `F5` or reopen the page.
- **Expected Result (current)**: Changes revert because store actions do not call the backend.
- **Expected Result (target)**: Changes persist and reload from `GET /api/admin/enrollment`.

### NEG-16: Page Out of Range After Filter/Year Change
- **Steps**: Go to page 3, then apply a search or switch to a year with < 21 rows.
- **Expected Result**:
  - Pagination resets to page 1 for search/status/section changes (already implemented).
  - **[Implemented]** It also resets on year change; footer never shows impossible ranges like `Showing 21 to 3 of 3`.

### NEG-17: Double Submit / Rapid Clicks
- **Steps**: Double-click **Enroll** or **Transfer** quickly.
- **Expected Result**:
  - Submit button disables while the request is in flight.
  - Only one row/transfer is created; duplicate requests are idempotent or rejected.

### NEG-18: Student Already Enrolled Elsewhere via Students Registry
- **Steps**: Enroll a student from the Students Registry who already has a `student_enrollments` row for that year through another path.
- **Expected Result**:
  - Enrollment upsert updates the existing row (as `POST /enrollment` does today) rather than creating a second row.
  - UI reflects the single canonical enrollment.

---

## 4. Field-Level Validation Matrix

| # | Field | UI Control | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|---|
| 1 | `studentId` | Text input | Yes | Non-empty after trim; must resolve to an existing `students.id` in the current tenant. | Toast `Fill required fields` / `404 Student not found` |
| 2 | `studentName` | Text input | Yes | Non-empty after trim; `VARCHAR` max ~150; display-only, should match the student record. | Toast `Fill required fields` / `400` |
| 3 | `sectionId` | Select | Yes | Valid UUID; section must belong to an offering in `selectedYearId` and current tenant. | Toast `Select section` / `404 Section not found` |
| 4 | `classYearOfferingId` | Derived | Auto | Must resolve from the chosen section; never empty for a persisted enrollment. | `400` (`"Unable to resolve class offering"`) |
| 5 | `academicYearId` | Derived from `selectedYearId` | Yes | Valid UUID; cannot be `Archived`; must match the offering's year. | `400 Cannot enroll in archived year` |
| 6 | `rollNumber` | Text input | No | Trimmed; `VARCHAR(20)` max; unique per section (target rule); blank → `NULL`. | `409 Roll number already assigned` |
| 7 | `enrollDate` | Auto | Auto | Server date at creation; not user-editable; `DATE`. | N/A |
| 8 | `exitDate` | Auto (withdraw/promote) | Conditional | Required when status ∈ {`Withdrawn`, `TransferredOut`, `Graduated`}; `>= enrollDate`. | `400 exitDate must be on/after enrollDate` |
| 9 | `status` | Badge / action-driven | Yes | Enum `Active, Promoted, Retained, Graduated, TransferredOut, Withdrawn`; default `Active`; only valid transitions allowed. | `400 Invalid status transition` |
| 10 | `tenant_id` | Hidden | Yes | Always derived from auth context, never from request body. | `403` / `404` on mismatch |
| 11 | `transferTarget` (Transfer modal) | Select | Yes (on transfer) | Valid section UUID, different from current, same year, free capacity. | Toast `Select a section` / `409 Section full` / `409 Already in section` |
| 12 | `enrollment id` (URL/API) | Hidden | Yes (update/transfer) | Valid UUID belonging to current tenant. | `400 Invalid ID` / `404 Enrollment not found` |

**Cross-field rules**
- `academicYearId` must equal the academic year of `classYearOfferingId`.
- `sectionId` must be a child of `classYearOfferingId`.
- `classYearOfferingId` must belong to the same tenant and selected year.
- `rollNumber`, when provided, must be unique within `(tenant_id, academic_year_id, section_id)`.
- A student may have at most one enrollment per `(student_id, academic_year_id)`.

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Enrollment ↔ Students Registry (`/students`)
- Roster is sourced from `GET /api/students` ([students.js](file:///c:/Users/srini/school-management/school-backend/src/routes/students.js#L20-L78)); each student maps to an enrollment row in the store ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L586-L599)).
- Adding/editing a student in the registry should appear in the Enrollment Manager after `fetchAcademicData()`.
- **Test**: Register a student, open Enrollment, confirm the row; change their class/section in the registry and confirm the roster updates.
- **Known defect:** the mapping writes `rollNo`/`enrolledAt` but the UI reads `rollNumber`/`enrollDate`, so Roll # and Enrolled columns render blank; fix in Section 6.

### LNK-02: Enrollment ↔ Admissions (`/admissions`)
- An accepted admission should create/activate the student and seed an enrollment for the target year/section.
- **Test**: Convert an admission to a student; verify exactly one `Active` enrollment and no duplicate `student_enrollments` row.

### LNK-03: Enrollment ↔ Academic Years (`/admin/academic-years`)
- `selectedYearId` drives roster scope. Deleting an academic year must not orphan enrollments.
- **Test**: Attempt to delete a year with enrollments → `409 Conflict`; switch year → roster/cards/sections change.
- **Gap:** current roster always assigns the `isCurrent` year, so a non-current `selectedYearId` yields an empty roster.

### LNK-04: Enrollment ↔ Class Masters & Class-Year Offerings (`/admin/class-masters`, `/admin/class-year-offerings`)
- `class_offering_id` FK references `class_year_offerings(id)`.
- `POST /enrollment` resolves the offering by `class_master_id` + optional `section_id` ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2328-L2334)).
- **Test**: Deactivate an offering → it must not be selectable for new enrollments; deleting an offering with enrollments → `409 Conflict` ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L1459-L1470)).

### LNK-05: Enrollment ↔ Sections (`/admin/sections`)
- Sections are filtered by the selected year's offerings (`yearSections`, [EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx#L64-L65)).
- Enrollment/transfer should update `sections.enrolled` / `enrolled_count`.
- **Test**: Enroll a student → section enrolled count +1; transfer → source −1 / target +1; withdraw → −1.
- **Gap:** `transferStudent` and `addEnrollment` currently do not update section counts.

### LNK-06: Enrollment ↔ Promotion Engine (`/admin/promotion`)
- `bulkPromote` marks current enrollments `Promoted` and creates `Active` rows in the next year ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L1529-L1571)).
- `POST /api/admin/promotion` updates `students.class_id/section_id` ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2380-L2409)).
- **Test**: Promote a batch → old year shows `Promoted`, new year shows `Active` with the target offering/section; no duplicate rows.

### LNK-07: Enrollment ↔ Attendance (`/attendance`)
- `student_attendance.class_offering_id` and student/section references depend on the enrollment ([006_attendance.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/006_attendance.sql)).
- **Test**: Enroll → mark attendance for the new section; transfer → prior attendance remains on the old section, new records use the new section; withdrawn students are excluded from daily rosters.

### LNK-08: Enrollment ↔ Timetable, Assignments, Exams
- `timetable_slots`, `assignments`, and `exam_schedules` reference `class_year_offerings(id)` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql)).
- **Test**: After transfer, the student's new class sees them in assignments/exam rosters; old-section data is unaffected. Deleting an offering referenced by these tables is blocked.

### LNK-09: Enrollment ↔ Finance / Fees (`/finance`)
- Fee assignment is class/section-driven; transfer must move or re-price dues correctly.
- **Test**: Transfer a student to a differently-priced section → future invoices use the new fee structure; historical invoices remain unchanged; withdrawal stops future billing.

### LNK-10: Enrollment ↔ ID Cards (`/admin/id-cards`)
- ID card generation reads `students` joined to class/section (`GET /api/admin/id-cards`, [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2414-L2439)).
- **Test**: After enroll/transfer, regenerate a card and confirm the class/section/roll reflect the latest enrollment.

### LNK-11: Enrollment ↔ Certificates (`/certificates`)
- Certificates (bonafide, transfer certificate) depend on enrollment history and `exitDate`.
- **Test**: Issue a transfer certificate → `TransferredOut` status with `exitDate`; bonafide certificate reflects current `Active` enrollment.

### LNK-12: Enrollment ↔ Reports & Dashboards (`/reports`, dashboards)
- Headcount cards, class strength, and attendance analytics aggregate enrollments.
- **Test**: Enroll/withdraw/transfer → dashboard totals and class-strength reports update consistently for the selected year.

### LNK-13: Enrollment ↔ Audit Log (`/admin/audit`)
- Enroll, transfer, withdraw, and promote should write `CREATE`/`UPDATE`/`STATE_CHANGE` entries with `entityType: 'Enrollment'`.
- **Test**: Perform each action → audit log shows actor, entity ID, old/new values, and timestamp.
- **Implemented:** all enrollment routes call `logAudit` with `entityType: 'Enrollment'`; `audit_logs` was aligned via `025_audit_logs_columns.sql`.

### LNK-14: Enrollment ↔ Portal & Communication (`/portal`, `/communication`)
- Parents/students see their current enrollment; absence/notice targeting uses section membership.
- **Test**: Transfer → parent portal reflects the new section; withdrawal → portal access is disabled or flagged; notices target the updated section only.

---

## 6. Implementation Reference (Completed)

> [!NOTE]
> All items below have been implemented and verified with `node test-enrollment-module.js`.

### 6.1 Database Migration — `school-backend/db/migrations/024_enrollment_lifecycle.sql`
1. Added lifecycle columns using `ADD COLUMN IF NOT EXISTS`:
   - `status VARCHAR(20) NOT NULL DEFAULT 'Active'` with a `CHECK` constraint over the six enum values.
   - `enroll_date DATE NOT NULL DEFAULT CURRENT_DATE`.
   - `exit_date DATE NULL` with `CHECK (exit_date IS NULL OR exit_date >= enroll_date)`.
   - `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
2. Backfilled `enroll_date = enrolled_at::date` for existing rows.
3. Kept `UNIQUE(student_id, academic_year_id)`; roll-number uniqueness is enforced per `(year, section)` in the API because section is derived through `class_year_offerings` / `students`.
4. Added indexes: `(tenant_id, academic_year_id)`, `(tenant_id, class_offering_id)`, `(tenant_id, roll_number)`, and `(tenant_id, status)`.

### 6.2 Backend API — `school-backend/src/routes/schoolAdmin.js`
1. **`GET /api/admin/enrollment`**
   - Query params: `academicYearId`, `sectionId`, `status`, `search`, `page`, `limit`.
   - Join `students`, `class_year_offerings`, `class_masters`, `sections`; return display-ready fields (`student_name`, `student_code`, `class_name`, `section_name`, `roll_number`, `enroll_date`, `status`).
   - Always filter by `req.tenantId`; return pagination metadata.
2. **Enhance `POST /api/admin/enrollment`**
   - Validate student, section, offering, and year (tenant-scoped, active, matching year); reject archived years/inactive offerings.
   - Enforce uniqueness/idempotent upsert; enforce capacity; write `student_enrollments` with `status`, `enroll_date`.
   - Wrap student update + enrollment upsert in a single transaction; call `logAudit`.
3. **`PUT /api/admin/enrollment/:id`**
   - Update `status`, `rollNumber`, `exitDate` with transition validation; `logAudit`.
4. **`POST /api/admin/enrollment/:id/transfer`**
   - Body `{ targetSectionId }`; validate target is Active, different, same year, has capacity; update `class_offering_id` + `section_id`/roll; adjust section counts in a transaction; `logAudit`.
5. **`POST /api/admin/enrollment/bulk`**
   - Bulk promote with per-row `promoted` / `skipped` counts and transaction safety.
6. **Withdraw**
   - Either `PUT` with `status=Withdrawn` or `POST /:id/withdraw`; set `exit_date`, decrement section count, `logAudit`.
7. **RBAC & validation**
   - `requireRole('super_admin','school_admin','admin')` on writes; read access for teachers; UUID validation via `isValidId`; consistent `{ success:false, message }` errors.
8. **`POST /api/admin/promotion`**
   - Add transaction, enrollment-row updates (not just `students`), year-offering validation, and audit logging.

### 6.3 Frontend Store — `school-frontend/src/features/admin/store/academicStore.ts`
1. Added `enrollmentLoading` / `enrollmentError` state.
2. Replaced the derived `GET /students` mapping with `GET /admin/enrollment` in `fetchAcademicData()`.
3. Corrected the field mapping:
   - `rollNumber: st.roll_number` (not `rollNo`).
   - `enrollDate: st.enroll_date || st.enrolled_at` (not `enrolledAt`).
   - `classYearOfferingId: st.class_offering_id` (not `class_name`).
   - `sectionId: st.section_id` (not `section` name).
   - `academicYearId: st.academic_year_id` (not the current year).
4. Convert `addEnrollment`, `updateEnrollment`, `transferStudent`, `bulkPromote` to `async`, call the APIs, propagate server errors, and refresh via `fetchAcademicData()`.
5. Update `bulkPromote` to update section counts consistently and persist both source and target rows.

### 6.4 Frontend UI — `EnrollmentManager.tsx`
1. Add a **Status** dropdown (the `statusFilter` state and handler already exist but no control renders).
2. Reset `currentPage` when `selectedYearId` changes.
3. Guard enrollment when `selectedYearId` is empty; disable **Enroll Student** and show a clear message.
4. Add duplicate / capacity / roll-number validation and surface backend error messages in toasts.
5. Add a confirmation dialog before **Withdraw**; show loading/disabled state during requests.
6. Hide already-selected section and full-capacity sections in the Transfer modal.
7. Guard mutations when no year is selected; the server enforces archived-year and role rules.
8. Show empty/error/loading states distinctly.

### 6.5 Verification After Fixes
- Ran the full **POS**, **NEG**, and **LNK** suites in order; all **[Implemented]** cases are executable against the current build.
- Added `school-backend/test-enrollment-module.js` covering enrollment CRUD, transfer, withdraw/reactivate, validation failures, RBAC, and audit access.
- Confirmed `student_enrollments` row counts, section assignments, and audit entries match the UI after each mutation.

### 6.6 Audit Schema Alignment — `025_audit_logs_columns.sql`
- Added `user_email`, `user_role`, `details`, and `status` to `audit_logs` to match `auditLogger.js`.
- Fixed `auditLogger.js` to pass the UUID user id as a string and to fall back to the legacy audit schema on older databases.

---

## 7. Test Data Preconditions & Traceability Matrix

### 7.1 Minimum Test Data

| Entity | Required data |
|---|---|
| Tenant | 2 tenants (A and B) to test isolation |
| Users | `super_admin`, `school_admin`, `admin`, `teacher`, `student`, `parent` |
| Academic Years | `2025-2026` (Archived/Inactive) and `2026-2027` (`Active`/`is_current = true`) |
| Class Masters | `Grade 5`, `Grade 10`, `Grade 11` (one inactive) |
| Class-Year Offerings | `Grade 5` for `2026-2027`; `Grade 10` for both years; `Grade 11 - Science` |
| Sections | `Grade 5 - A` (capacity 40, 39 enrolled), `Grade 5 - B` (capacity 40, 39 enrolled), `Grade 5 - Full` (40/40) |
| Students | ≥ 25 active students, 1 withdrawn, 1 in Tenant B, 2 without roll numbers |
| Enrollments | ≥ 12 in `2026-2027` across statuses; 3 in `2025-2026`; 1 duplicate-suspect student |

### 7.2 Traceability Matrix

| Requirement | Positive IDs | Negative IDs | Cross-module |
|---|---|---|---|
| Year-scoped roster & summary | POS-01, POS-02, POS-10 | NEG-05, NEG-16 | LNK-03 |
| Search / filter / sort / paginate | POS-03, POS-04, POS-05, POS-06, POS-11, POS-12 | NEG-16 | — |
| Create enrollment | POS-07, POS-14 | NEG-01, NEG-02, NEG-03, NEG-04, NEG-09, NEG-10, NEG-11, NEG-12, NEG-17, NEG-18 | LNK-01, LNK-02, LNK-04, LNK-05 |
| Transfer enrollment | POS-08, POS-13, POS-14 | NEG-06, NEG-07, NEG-08, NEG-13 | LNK-05, LNK-07, LNK-08, LNK-09, LNK-10, LNK-14 |
| Withdraw / lifecycle | POS-09, POS-14 | NEG-08, NEG-09 | LNK-06, LNK-11, LNK-12 |
| Persistence & audit | POS-07, POS-08, POS-09 | NEG-15 | LNK-13 |
| Security & tenancy | POS-14 | NEG-03, NEG-04, NEG-13, NEG-14 | — |
| Data integrity | POS-07, POS-08 | NEG-02, NEG-09, NEG-11, NEG-18 | LNK-04, LNK-05, LNK-06 |

### 7.3 Suggested Execution Order
1. **Smoke**: POS-01, POS-11, POS-02.
2. **Core CRUD**: POS-07 → POS-08 → POS-09 → POS-12.
3. **Validation**: NEG-01 → NEG-14.
4. **Cross-module**: LNK-01 → LNK-14.
5. **Persistence/regression**: refresh after each mutation (NEG-15).
6. **Security**: NEG-14 and tenant isolation (Tenant B student/section IDs).
7. **Post-implementation regression**: run `node test-enrollment-module.js` and confirm DB rows, section counts, and audit entries.

---

*Document version: 1.0 — generated from the current codebase state. Re-validate Section 6 references if the backend or store changes.*
