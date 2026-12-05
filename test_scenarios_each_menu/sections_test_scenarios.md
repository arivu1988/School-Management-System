# Sections Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Sections** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`sections` table).

---

## 1. Module Reference & Section Lifecycle

- **UI Route**:
  - List & Add/Edit Modal: `/admin/sections` ([SectionsList.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/sections/SectionsList.tsx))
  - Navigation: Sidebar `Sections` link in [RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx), route registered in [router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx)
- **Zustand Store**: [academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts) (`Section`, `fetchAcademicData`, `addSection`, `updateSection`, `deleteSection`, `getSectionsByOffering`)
- **API Endpoints**:
  - [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js):
    - `GET /api/admin/sections` (optional `?class_id=<uuid>` / `?classId=<uuid>` / `?classMasterId=<uuid>`)
    - `POST /api/admin/sections`
    - *(Planned)* `PUT /api/admin/sections/:id`
    - *(Planned)* `DELETE /api/admin/sections/:id`
  - [academics.js](file:///c:/Users/srini/school-management/school-backend/src/routes/academics.js):
    - `GET /api/academics/classes/:classId/sections` (and `/api/classes/:classId/sections`)
    - `POST /api/academics/classes/:classId/sections` (and `/api/classes/:classId/sections`)
- **Database Table & View**:
  - `sections` (`id`, `tenant_id`, `class_master_id`, `class_id`, `name`, `capacity`, `room`, `is_active`, `created_at`)
  - Compatibility view: `class_sections` ([017_schema_alignment.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/017_schema_alignment.sql))

---

## 2. Positive Scenarios

### POS-01: List Sections & Summary Metrics for Selected Academic Year
- **Precondition**: Authenticated as `super_admin`, `school_admin`, `admin`, or `teacher` with valid `X-Tenant-ID`. At least one Academic Year, Class-Year Offering, and Section exist.
- **Steps**:
  1. Navigate to `/admin/sections`.
  2. Frontend calls `fetchAcademicData()` → `GET /api/admin/sections`, `GET /api/admin/class-year-offerings`, `GET /api/admin/classes`, and `GET /api/admin/academic-years`.
- **Expected Result**:
  - `GET /api/admin/sections` returns `200 OK` with `{ success: true, data: [...], sections: [...] }` ordered by `grade_level`, class name, and section name.
  - Summary cards accurately compute **Total Sections**, **Total Capacity**, **Enrolled**, and **Available** (`capacity - enrolled`).
  - Table renders **Section**, **Class**, **Capacity**, **Enrolled**, **Occupancy** progress bar (`<70%` emerald, `70–89%` amber, `>=90%` red), **Class Teacher** (or `—`), **Room** (or `—`), and **Actions**.

### POS-02: Create a New Section
- **Precondition**: At least one Class-Year Offering / Class Master exists for the selected Academic Year.
- **Steps**:
  1. On `/admin/sections`, click **Add Section**.
  2. Select **Class-Year Offering** (e.g. `Grade 5`).
  3. Enter **Section Name**: `5-A` (or `A`).
  4. Enter **Capacity**: `40`.
  5. Enter **Class Teacher**: `J. Mwangi` (optional).
  6. Enter **Room**: `Room 101` (optional).
  7. Click **Save**.
- **Expected Result**:
  - `POST /api/admin/sections` returns `201 Created` with the saved section record.
  - Toast displays `"Section created"`, modal closes, and the new section appears in the table and persists after page refresh (`F5`).
  - Summary cards update immediately.

### POS-03: Create Section via Class-Scoped Academics Endpoint
- **Steps**:
  1. Call `POST /api/academics/classes/:classId/sections` with `{ name: "B", capacity: 35, room: "Lab 2" }`.
- **Expected Result**:
  - Returns `201 Created` with `{ success: true, message: "Section created successfully.", section: {...}, data: {...} }`.
  - `GET /api/academics/classes/:classId/sections` returns the new section under that class.

### POS-04: Edit Existing Section
- **Steps**:
  1. On `/admin/sections`, click **Edit** on a section row.
  2. Verify the modal pre-fills **Class-Year Offering**, **Section Name**, **Capacity**, **Class Teacher**, and **Room**.
  3. Update **Section Name**, **Capacity** (e.g. `45`), **Class Teacher**, or **Room** and click **Save**.
- **Expected Result**:
  - `PUT /api/admin/sections/:id` returns `200 OK` with updated section data.
  - Toast displays `"Section updated"` and table/summary cards reflect the changes after refresh.

### POS-05: Delete an Unreferenced Section
- **Precondition**: Section is not referenced by active `students`, `class_year_offerings`, `subject_mappings`, or `exam_schedules` (or references are safely handled).
- **Steps**:
  1. Click the **Delete** (trash) icon on a section row.
  2. Confirm deletion in `ConfirmDeleteModal`.
- **Expected Result**:
  - `DELETE /api/admin/sections/:id` returns `200 OK`.
  - Toast displays `"Section deleted"`.
  - Section is removed from PostgreSQL and UI.

### POS-06: Search, Filter by Class, Sort Columns, and Paginate
- **Steps**:
  1. Type a section name (e.g. `5-A`) or teacher name in the **Search sections...** input.
  2. Select a specific class from the **All Classes** dropdown filter (and reset back to `All Classes`).
  3. Click column headers (`Section`, `Class`, `Capacity`, `Enrolled`, `Occupancy`, `Class Teacher`, `Room`) to toggle ascending/descending sort.
  4. Navigate pages when >10 sections exist (`ROWS_PER_PAGE = 10`).
- **Expected Result**:
  - Table updates immediately, resets to page 1 on search/filter/sort, and displays accurate `Showing X to Y of Z results` counts.
  - When no rows match, empty state renders `"No results found"` with search query hint.

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields on Create or Edit
- **Steps**:
  1. Open **Add Section** modal, leave **Section Name** empty or **Class-Year Offering** unselected, and click **Save**.
  2. Send `POST /api/admin/sections` with missing `classId` or blank `name` (`""` or `"   "`).
- **Expected Result**:
  - Frontend blocks submission and shows `toast.error('Fill required fields')`.
  - Backend returns `400 Bad Request` (`"classId and name required."`).

### NEG-02: Invalid Capacity (Zero, Negative, or Non-Numeric)
- **Steps**:
  1. Enter `0`, `-10`, or non-numeric text in **Capacity** and click **Save**.
  2. Send `POST /api/admin/sections` with `capacity: 0` or `capacity: -5`.
- **Expected Result**:
  - Frontend/Backend rejects `capacity <= 0` with validation error (`400 Bad Request`).
  - Occupancy calculation never divides by zero (`NaN%` or `Infinity%`).

### NEG-03: Reducing Capacity Below Current Enrolled Count
- **Precondition**: A section has `enrolled = 25`.
- **Steps**:
  1. Edit the section and set **Capacity** = `20` (`< 25`).
  2. Click **Save**.
- **Expected Result**:
  - Frontend/Backend blocks the update and shows an error (`"Capacity cannot be less than currently enrolled students (25)."`).

### NEG-04: Duplicate Section Name Within the Same Class
- **Steps**:
  1. Attempt to create or rename a section with a **Section Name** (case-insensitive, trimmed) that already exists for the same class/offering.
- **Expected Result**:
  - Frontend/Backend rejects with `409 Conflict` (`"This section already exists in the selected class."`).

### NEG-05: Invalid or Non-Existent Class ID / Section ID
- **Steps**:
  1. Send `POST /api/admin/sections` or `POST /api/academics/classes/not-a-uuid/sections` with an invalid UUID or a UUID belonging to another tenant.
  2. Send `PUT` or `DELETE /api/admin/sections/not-a-uuid` or a non-existent UUID.
- **Expected Result**:
  - Backend returns `400 Bad Request` (`"Invalid class ID."` / `"Invalid section ID."`) or `404 Not Found` (`"Class not found."` / `"Section not found."`).

### NEG-06: Delete Section Referenced by Enrolled Students or Exam Schedules
- **Steps**:
  1. Attempt to delete a section that has enrolled students (`students.section_id`) or scheduled exams (`exam_schedules.section_id`).
- **Expected Result**:
  - Backend blocks deletion with `409 Conflict` (`"Cannot delete section because students or schedules are assigned to it."`).

### NEG-07: Unauthorized Role or Cross-Tenant Access
- **Steps**:
  1. Call `POST`, `PUT`, or `DELETE /api/admin/sections` without a Bearer token, or as `teacher`, `student`, or `parent`.
  2. Call `GET /api/admin/sections` with a different tenant's `X-Tenant-ID`.
- **Expected Result**:
  - Rejected with `401 Unauthorized` or `403 Forbidden`.
  - Tenant isolation ensures no sections from other tenants are returned or modified.

---

## 4. Field-Level Validation Matrix

| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Class-Year Offering / Class** (`class_master_id` / `classYearOfferingId`) | Select dropdown | Yes | Valid UUID belonging to current tenant and active `selectedYearId`. | Toast `'Fill required fields'` / `400` or `404` |
| **Section Name** (`name`) | Text (`e.g. 5-A`, `A`) | Yes | Non-empty trimmed string (`VARCHAR(50)` in `pgadmin_full_schema.sql`; note `VARCHAR(10)` in `003_school_setup.sql`). Unique per class. | Toast / `400` / `409 Conflict` |
| **Capacity** (`capacity`) | Number (`default: 40`) | No (defaults to `40`) | Positive integer (`>= 1`); on edit must be `>= enrolled`. | Toast / `400 Bad Request` |
| **Class Teacher** (`classTeacherName` / `teacher_id`) | Text (UI) / UUID (DB `class_year_offerings.teacher_id`) | No | Optional trimmed string / valid staff UUID. | Optional (`—` if empty) |
| **Room** (`room`) | Text (`e.g. Room 101`) | No | Optional trimmed string (`VARCHAR(50)`). | Optional (`—` if empty) |
| **Enrolled** (`enrolled`) | Read-only computed | N/A | Derived from active student count in section (`>= 0`). | Not user-editable in modal |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Sections ↔ Class Masters (`/admin/classes`)
- Deleting a Class Master that has sections is blocked by [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js) with `409 Conflict` (`"Cannot delete class master because it is referenced by existing sections, year offerings, or subjects."`).
- `GET /api/admin/classes` returns accurate `section_count` per class master.

### LNK-02: Sections ↔ Class-Year Offerings (`/admin/class-year-offerings`)
- `class_year_offerings.section_id` references `sections(id)` with `UNIQUE(tenant_id, section_id, academic_year_id)`.
- Sections list filters offerings by `selectedYearId`; adding a new Class-Year Offering makes it available in the Sections **All Classes** filter and **Add Section** modal.

### LNK-03: Sections ↔ Student Enrollment & Promotion (`/admin/enrollment`, `/admin/promotion`)
- Enrolling a student (`POST /api/admin/enroll` in [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)) or promoting students (`POST /api/admin/promote`) assigns `students.section_id` and `students.section` from `sections.name`.
- Student directory ([students.js](file:///c:/Users/srini/school-management/school-backend/src/routes/students.js)) and Section **Enrolled** / **Occupancy** metrics reflect enrolled students.

### LNK-04: Sections ↔ Curriculum / Subject Mappings (`/admin/curriculum`)
- `subject_mappings.section_id` optionally scopes a subject-teacher mapping to a specific section ([SubjectMappingModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/SubjectMappingModal.tsx)).
- Deleting a section sets `subject_mappings.section_id` to `NULL` (`ON DELETE SET NULL`) if allowed.

### LNK-05: Sections ↔ Exams, Timetable & Attendance
- `exam_schedules.section_id` ([exams.js](file:///c:/Users/srini/school-management/school-backend/src/routes/exams.js)) and attendance queries ([attendance.js](file:///c:/Users/srini/school-management/school-backend/src/routes/attendance.js)) join `sections` to display section names and filter schedules/absentees.
- Timetable and AI Timetable Generator filter slots by section.

### LNK-06: Sections ↔ ID Cards & Certificates
- Bulk ID Card generation ([BulkGeneration.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/components/BulkGeneration.tsx)) and Certificates ([CertificatesDashboard.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/certificates/components/CertificatesDashboard.tsx)) filter/group students by section.

### LNK-07: Sections ↔ Audit Log (`/admin/audit`)
- Creating, updating, and deleting a Section should record `CREATE`, `UPDATE`, and `DELETE` audit entries (`entityType: 'Section'`).

---

## 6. Current Codebase Gaps (To Implement After Confirmation)

1. **[academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts)**:
   - `addSection`, `updateSection`, and `deleteSection` only mutate local Zustand state and do not call `/api/admin/sections` — changes are lost on page refresh.
   - `fetchAcademicData` maps `classYearOfferingId: String(s.class_year_offering_id || s.class_id || s.class_master_id || '')`, while `SectionsList.tsx` filters by `yearOfferings.some(o => o.id === s.classYearOfferingId)`. When `class_year_offerings.id !== class_master_id`, backend-fetched sections may not match `yearOfferings` unless linked consistently.
2. **[SectionsList.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/sections/SectionsList.tsx)**:
   - Missing validation for `capacity >= 1`, `capacity >= enrolled`, and duplicate section name per class.
   - `sec.enrolled / sec.capacity` produces `NaN%` / `Infinity%` if `capacity` is `0`.
   - Generates client-side `SEC-${Date.now()}` ID instead of using the UUID returned by the backend.
   - `classTeacherName` is captured in the modal, but the `sections` table has no `teacher_name` or `teacher_id` column (teacher assignment lives on `class_year_offerings.teacher_id`).
3. **[schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)**:
   - Missing `PUT /api/admin/sections/:id` and `DELETE /api/admin/sections/:id` endpoints.
   - `POST /api/admin/sections` lacks UUID validation on `classId`, `class_masters` existence check (`404`), `capacity >= 1` validation (`400`), duplicate section name check (`409 Conflict`), and `logAudit(...)` calls.
   - `GET /api/admin/sections` does not currently return `enrolled_count` (counted from `students`) or `teacher_name`.
4. **Database Schema ([003_school_setup.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/003_school_setup.sql) vs [pgadmin_full_schema.sql](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql))**:
   - `003_school_setup.sql` defines `sections.name` as `VARCHAR(10)`, whereas `pgadmin_full_schema.sql` uses `VARCHAR(50)`; ensure live DB column width and unique constraint `(tenant_id, class_master_id, LOWER(name))` are aligned.
