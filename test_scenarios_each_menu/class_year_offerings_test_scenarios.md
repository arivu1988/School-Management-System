# Class-Year Offerings Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Class-Year Offerings** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`class_year_offerings` table).

> [!NOTE]
> In the PostgreSQL schema ([003_school_setup.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/003_school_setup.sql#L40-L50)), the table is named `class_year_offerings`. Currently, the frontend [ClassYearOfferings.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/classes/ClassYearOfferings.tsx) and [academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L986-L1001) operate on local Zustand state only, and backend CRUD endpoints do not yet exist in [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js). Section 6 lists the exact implementation steps to complete after confirmation.

---

## 1. Module Reference & Offering Lifecycle

- **UI Route**:
  - List, Add, Edit, Roll Forward, Delete: `/admin/class-year-offerings` ([ClassYearOfferings.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/classes/ClassYearOfferings.tsx))
  - Navigation: Sidebar `Year Offerings` ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L124)) and Router ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L211))
- **Planned API Endpoints** ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)):
  - `GET /api/admin/class-year-offerings` (optional `?academicYearId=<uuid>`)
  - `POST /api/admin/class-year-offerings`
  - `PUT /api/admin/class-year-offerings/:id`
  - `DELETE /api/admin/class-year-offerings/:id`
  - `POST /api/admin/class-year-offerings/roll-forward`
- **Database Table**: `class_year_offerings` (`id`, `tenant_id`, `class_master_id`, `section_id`, `academic_year_id`, `teacher_id`, `room_number`, `created_at` + planned `offering_code`, `stream`, `is_active`)
- **Offering Status**: `Active` (`is_active = true`) | `Inactive` (`is_active = false`)

---

## 2. Positive Scenarios

### POS-01: List & Filter Class-Year Offerings by Academic Year
- **Precondition**: Authenticated as `super_admin`, `school_admin`, `admin`, or `teacher` with valid `X-Tenant-ID`.
- **Steps**:
  1. Navigate to `/admin/class-year-offerings`.
  2. Frontend calls `fetchAcademicData()` → `GET /api/admin/class-year-offerings`, `GET /api/admin/class-masters`, `GET /api/admin/academic-years`, `GET /api/admin/sections`.
  3. Select a specific Academic Year from the **Year Filter** dropdown (or select `All Years`).
- **Expected Result**:
  - HTTP `200 OK` with `{ success: true, data: [...] }`.
  - Table displays `Offering ID` (`offeringCode` e.g. `CYO-G10-2026`), `Grade` (Class Master name), `Stream` (or `—`), `Academic Year`, `Sections` count badge, `Status` pill (`Active` / `Inactive`), and `Actions`.
  - Filtering by a specific year shows only offerings for that `academicYearId`; `All Years` shows all tenant offerings.

### POS-02: Create a New Class-Year Offering (Without Stream)
- **Precondition**: At least one active `ClassMaster` (e.g., `Grade 10`) and one `AcademicYear` (e.g., `2026-2027`) exist.
- **Steps**:
  1. Click **+ Add Offering**.
  2. Select **Class Master**: `Grade 10`.
  3. Leave **Stream (optional)** blank.
  4. Select **Academic Year**: `2026-2027` (pre-filled from filter or selectable in modal).
  5. Click **Create**.
- **Expected Result**:
  - `POST /api/admin/class-year-offerings` returns `201 Created` with the persisted offering record (UUID `id`, `offeringCode`, `isActive: true`).
  - Toast displays `"Offering created"`.
  - New row appears in the table and persists after page refresh (`F5`).

### POS-03: Create a Class-Year Offering With Stream (Higher Secondary)
- **Precondition**: `ClassMaster` (e.g., `Grade 11`) and `AcademicYear` (`2026-2027`) exist.
- **Steps**:
  1. Click **+ Add Offering**.
  2. Select **Class Master**: `Grade 11`.
  3. Enter **Stream**: `Science` (and repeat for `Commerce` as a separate offering).
  4. Select **Academic Year**: `2026-2027` and click **Create**.
- **Expected Result**:
  - Both `Grade 11 - Science` and `Grade 11 - Commerce` are created as distinct offerings in the same Academic Year (`201 Created`).
  - `offeringCode` reflects the stream (e.g., `CYO-G11-Science-2026`, `CYO-G11-Commerce-2026`).

### POS-04: Edit Offering / Toggle Active Status
- **Precondition**: An offering exists in `class_year_offerings`.
- **Steps**:
  1. Click **Edit** on an offering row.
  2. Update **Stream** (e.g. `Science` → `Science (PCM)`) or toggle **Status** (`Active` ↔ `Inactive`).
  3. Click **Save**.
- **Expected Result**:
  - `PUT /api/admin/class-year-offerings/:id` returns `200 OK`.
  - Toast displays `"Offering updated"` and the row reflects the updated stream/status.

### POS-05: Roll Forward Offerings From a Previous Academic Year
- **Precondition**: Source Academic Year (`2025-2026`) has 3 offerings; Target Academic Year (`2026-2027`) is selected and has 0 of those offerings.
- **Steps**:
  1. Select Target Academic Year (`2026-2027`) in the Year Filter (or inside the Roll Forward modal).
  2. Click **Roll Forward**.
  3. Select **Source Year**: `2025-2026`.
  4. Click **Roll Forward**.
- **Expected Result**:
  - `POST /api/admin/class-year-offerings/roll-forward` returns `201 Created` (or `200 OK`) with `{ createdCount: 3, skippedCount: 0, data: [...] }`.
  - All 3 offerings are copied to `2026-2027` with new UUIDs and updated `offeringCode`s.
  - Audit log records the bulk roll-forward action.

### POS-06: Delete an Unreferenced Class-Year Offering
- **Precondition**: Offering has `0` sections and no references in `student_enrollments`, `timetable_slots`, `assignments`, `exam_schedules`, or `student_attendance`.
- **Steps**:
  1. Click the **Delete** (`Trash2`) button on the offering row.
  2. Confirm deletion in `ConfirmDeleteModal`.
- **Expected Result**:
  - `DELETE /api/admin/class-year-offerings/:id` returns `200 OK`.
  - Toast displays `"Offering deleted"` and the row is removed from PostgreSQL and UI.

### POS-07: Search, Column Sorting, and Pagination
- **Steps**:
  1. Type a grade name or stream (e.g., `Science` or `Grade 10`) in the **Search** input.
  2. Click column headers (`Offering ID`, `Grade`, `Stream`, `Academic Year`, `Sections`, `Status`) to toggle ascending/descending sort.
  3. When >10 offerings exist (`ROWS_PER_PAGE = 10`), click **Next** / **Previous** or page numbers.
- **Expected Result**:
  - Table filters, sorts, and paginates accurately and resets to page `1` when search or year filter changes.

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields on Create
- **Steps**:
  1. Open **+ Add Offering** with `All Years` selected (or leave **Class Master** unselected).
  2. Click **Create**.
- **Expected Result**:
  - Frontend blocks submission and shows `toast.error('Select class and year')`.
  - Backend `POST /api/admin/class-year-offerings` without `classMasterId` or `academicYearId` returns `400 Bad Request`.

### NEG-02: Duplicate Offering (Same Tenant, Academic Year, Class Master, and Stream)
- **Steps**:
  1. Create `Grade 10` (no stream) for `2026-2027`.
  2. Attempt to create `Grade 10` (no stream) for `2026-2027` again (or duplicate `Grade 11 - Science` case-insensitively).
- **Expected Result**:
  - Frontend shows error toast (`"An offering for this class and stream already exists in the selected academic year"`).
  - Backend returns `409 Conflict` and DB unique constraint prevents duplicate rows.

### NEG-03: Roll Forward With Missing, Same, or Empty Source Year
- **Steps**:
  1. Open **Roll Forward** without selecting a **Source Year** (or when **Target Year** is `All Years`).
  2. Or pass `fromYearId === toYearId` via API.
  3. Or select a **Source Year** that has `0` offerings.
- **Expected Result**:
  - Frontend shows `toast.error('Select source and target year')` / backend returns `400 Bad Request` (`"Source and target academic years must be different."`).
  - If source year has 0 offerings, returns `400 Bad Request` or `200 OK` with `createdCount: 0` and an informative message (`"No offerings found in source year to roll forward"`).

### NEG-04: Roll Forward When Target Year Already Has Some Matching Offerings
- **Steps**:
  1. `2025-2026` has `Grade 9` and `Grade 10`; `2026-2027` already has `Grade 10`.
  2. Execute **Roll Forward** from `2025-2026` to `2026-2027`.
- **Expected Result**:
  - Backend skips `Grade 10` (no duplicate error / crash) and creates only `Grade 9`, returning `{ createdCount: 1, skippedCount: 1 }`.

### NEG-05: Invalid or Non-Existent `classMasterId`, `academicYearId`, or Offering `id`
- **Steps**:
  1. Send `POST /api/admin/class-year-offerings` with a malformed UUID or a UUID from another tenant.
  2. Send `PUT` or `DELETE /api/admin/class-year-offerings/not-a-uuid` or a non-existent UUID.
- **Expected Result**:
  - Backend returns `400 Bad Request` (`"Invalid ID."`) or `404 Not Found` (`"Class master not found."` / `"Academic year not found."` / `"Offering not found."`).

### NEG-06: Delete Offering Referenced by Dependent Modules
- **Steps**:
  1. Attempt `DELETE /api/admin/class-year-offerings/:id` for an offering linked to `sections`, `student_enrollments`, `timetable_slots`, `assignments`, `exam_schedules`, or `student_attendance`.
- **Expected Result**:
  - Backend blocks deletion and returns `409 Conflict` (`"Cannot delete offering because it is referenced by existing sections, enrollments, timetable slots, exams, or attendance records."`).
  - Frontend displays the server error message in a toast without removing the row.

### NEG-07: Creating Offering for Inactive Class Master or Archived Academic Year
- **Steps**:
  1. Attempt `POST /api/admin/class-year-offerings` targeting an `Archived` Academic Year or an `Inactive` Class Master.
- **Expected Result**:
  - Backend rejects with `400 Bad Request` (`"Cannot create offerings for an Archived academic year."` / `"Selected class master is inactive."`).

### NEG-08: Unauthorized Role or Unauthenticated Access
- **Steps**:
  1. Call `POST`, `PUT`, `DELETE /api/admin/class-year-offerings` or `POST /roll-forward` without a Bearer token, or with `student`/`parent`/`teacher` role.
- **Expected Result**:
  - Rejected with `401 Unauthorized` or `403 Forbidden`.

---

## 4. Field-Level Validation Matrix

| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Offering ID / Code** (`offering_code`) | Auto-generated / Text | Auto (Create) | Pattern `CYO-<shortName>[-<stream>]-<yearSuffix>`; `VARCHAR(60)`, trimmed, unique per tenant. | `409 Conflict` if duplicate |
| **Class Master** (`class_master_id`) | Select dropdown | Yes | Valid UUID belonging to current tenant in `class_masters`; must be active (`is_active = true`). | Toast / `400` / `404` |
| **Academic Year** (`academic_year_id`) | Year filter / Select dropdown | Yes | Valid UUID belonging to current tenant in `academic_years`; cannot be `Archived` on create. | Toast / `400` / `404` |
| **Stream** (`stream`) | Text input (`e.g. Science`) | No (Optional) | Trimmed string (`VARCHAR(100)`), max 100 chars; normalized `NULL` when empty; case-insensitive unique with `(tenant_id, academic_year_id, class_master_id)`. | `400` if >100 chars / `409` if duplicate |
| **Status** (`is_active`) | Toggle / Badge (`Active`, `Inactive`) | Yes (default `true`) | Boolean (`BOOLEAN DEFAULT TRUE`). | `400 Bad Request` if non-boolean |
| **Source Year** (`fromYearId`, Roll Forward) | Select dropdown | Yes (Roll Forward) | Valid UUID belonging to current tenant; must differ from `toYearId`. | Toast / `400 Bad Request` |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Class-Year Offerings ↔ Academic Years (`/admin/academic-years`)
- `DELETE /api/admin/academic-years/:id` in [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L443-L450) already checks `class_year_offerings WHERE academic_year_id = $1` and blocks deletion with `409 Conflict` when offerings exist.
- Switching `selectedYearId` in Zustand updates the default year filter across Offerings, Sections, Enrollment, and Promotion.

### LNK-02: Class-Year Offerings ↔ Class Masters (`/admin/class-masters`)
- `DELETE /api/admin/class-masters/:id` in [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L1097-L1105) checks `class_year_offerings WHERE class_master_id = $1 AND tenant_id = $2` and blocks deletion with `409 Conflict`.
- Creating or renaming a Class Master updates the `Grade` column in `/admin/class-year-offerings`.

### LNK-03: Class-Year Offerings ↔ Sections (`/admin/sections`)
- [SectionsList.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/sections/SectionsList.tsx#L26-L36) filters sections by `classYearOfferings` for the `selectedYearId` (`o.id === s.classYearOfferingId`).
- Creating or deleting sections updates the `Sections` count badge on each offering row.

### LNK-04: Class-Year Offerings ↔ Curriculum / Subject Mapping (`/admin/curriculum`)
- [CurriculumManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/CurriculumManager.tsx) and [SubjectMappingModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/SubjectMappingModal.tsx) map subjects to `classYearOfferingId`.

### LNK-05: Class-Year Offerings ↔ Student Enrollment (`/admin/enrollment`) & Promotion (`/admin/promotion`)
- `POST /api/admin/enrollment` ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L1231-L1275)) resolves `class_year_offerings.id` and writes to `student_enrollments.class_offering_id`.
- [students.js](file:///c:/Users/srini/school-management/school-backend/src/routes/students.js#L45) joins `class_year_offerings cyo ON cyo.id = se.class_offering_id`.
- [EnrollmentManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/enrollment/EnrollmentManager.tsx) and [PromotionEngine.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx#L114-L118) use `yearOfferings` and `nextYearOfferings` to enroll and promote students between academic years.

### LNK-06: Class-Year Offerings ↔ Timetable, Assignments, Exams & Attendance
- `timetable_slots.class_offering_id`, `assignments.class_offering_id`, `exam_schedules.class_offering_id` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql)), and `student_attendance.class_offering_id` ([006_attendance.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/006_attendance.sql), [attendance.js](file:///c:/Users/srini/school-management/school-backend/src/routes/attendance.js#L168)) all reference `class_year_offerings(id)`.

### LNK-07: Class-Year Offerings ↔ Audit Log (`/admin/audit`)
- Creating, updating, deleting, and rolling forward offerings records `CREATE`, `UPDATE`, and `DELETE` audit entries (`entityType: 'ClassYearOffering'`).

---

## 6. Current Codebase Gaps (To Implement After Confirmation)

1. **Database Migration (`school-backend/db/migrations/022_class_year_offerings_fields.sql`)**:
   - Add `offering_code VARCHAR(60)`, `stream VARCHAR(100)`, and `is_active BOOLEAN DEFAULT TRUE` to `class_year_offerings` (using `ADD COLUMN IF NOT EXISTS`).
   - Add a unique index on `(tenant_id, academic_year_id, class_master_id, COALESCE(LOWER(TRIM(stream)), ''))` to prevent duplicate offerings per year/grade/stream.
2. **Backend API ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js))**:
   - Implement `GET /api/admin/class-year-offerings` (joining `class_masters` & `academic_years`, with optional `?academicYearId=`).
   - Implement `POST /api/admin/class-year-offerings` with UUID validation, active `class_masters` & non-`Archived` `academic_years` checks, duplicate check (`409 Conflict`), and `logAudit`.
   - Implement `PUT /api/admin/class-year-offerings/:id` to update `stream` / `isActive` with duplicate check and `logAudit`.
   - Implement `DELETE /api/admin/class-year-offerings/:id` with reference checks across `sections`, `student_enrollments`, `timetable_slots`, `assignments`, `exam_schedules`, and `student_attendance` (`409 Conflict` if referenced).
   - Implement `POST /api/admin/class-year-offerings/roll-forward` to copy offerings from `fromYearId` to `toYearId`, skipping already-existing offerings and logging an audit entry.
3. **Frontend Store ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts))**:
   - Add `offeringCode?: string` to `ClassYearOffering`.
   - Fetch `/admin/class-year-offerings` inside `fetchAcademicData()` and map DB rows to `classYearOfferings`.
   - Update `addOffering`, `updateOffering`, `deleteOffering`, and `rollForwardOfferings` to be `async`, call the backend APIs, propagate errors to the UI, and refresh via `fetchAcademicData()`.
4. **Frontend UI ([ClassYearOfferings.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/classes/ClassYearOfferings.tsx))**:
   - Display `o.offeringCode || o.id` in the `Offering ID` column.
   - Allow selecting **Academic Year** inside the **Add Offering** modal (defaulting to `yearFilter` when set) so users aren't blocked when `All Years` is selected.
   - Add an **Edit** action (`Edit2` is already imported) to update `stream` and toggle `isActive`.
   - Add duplicate validation and `async`/`await` error handling with backend error messages in toasts.
