# Curriculum Setup Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Curriculum Setup** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`subjects` table and related academic tables).

---

## 1. Module Reference & Architecture Overview

- **UI Route**:
  - `/admin/curriculum` ([CurriculumManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/CurriculumManager.tsx))
- **UI Tabs & Modals**:
  1. **Boards** (`boards` tab) → [BoardModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/BoardModal.tsx)
  2. **Curriculums** (`curriculums` tab) → [CurriculumModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/CurriculumModal.tsx)
  3. **Subject Groups** (`groups` tab) → [SubjectGroupModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/SubjectGroupModal.tsx)
  4. **Subject Master** (`subjects` tab) → [SubjectMasterModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/SubjectMasterModal.tsx)
  5. **Subject Versions** (`versions` tab) → [SubjectVersionModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/SubjectVersionModal.tsx)
  6. **Subject Assignments** (`assignments` tab) → [SubjectMappingModal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/SubjectMappingModal.tsx)
- **Zustand Store**: [academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts) (`boards`, `curriculums`, `subjectGroups`, `subjects`, `subjectVersions`, `subjectMappings`)
- **API Endpoints**:
  - [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js):
    - `GET /api/admin/curriculum` (roles: `super_admin`, `school_admin`, `admin`, `teacher`)
    - `POST /api/admin/curriculum` (roles: `super_admin`, `school_admin`, `admin`)
  - [academics.js](file:///c:/Users/srini/school-management/school-backend/src/routes/academics.js):
    - `GET /api/academics/subjects`
    - `POST /api/academics/subjects`
    - `PUT /api/academics/subjects/:id`
- **Database Table**:
  - `subjects` ([003_school_setup.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/003_school_setup.sql#L52-L60) & [017_schema_alignment.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/017_schema_alignment.sql#L32-L39)):
    `id`, `tenant_id`, `class_master_id`, `name`, `code`, `subject_code`, `description`, `is_active`, `is_elective`, `credits`, `language`, `type`, `created_at`
  - Compatibility View: `school_subjects` (`SELECT * FROM subjects`)
- **Enum / Lifecycle Values**:
  - **Subject Types / Classifications**: `Core` | `Elective` | `Practical` | `Language` | `Co-Scholastic`
  - **Subject Version Statuses**: `Draft` | `Review` | `Approved` | `Published` | `Active` | `Archived`

---

## 2. Positive Scenarios

### POS-01: Load Curriculum Setup Page & Fetch Initial Data
- **Precondition**: Authenticated as `super_admin`, `school_admin`, or `admin` with valid `X-Tenant-ID`.
- **Steps**:
  1. Navigate to `/admin/curriculum`.
  2. `CurriculumManager` mounts and invokes `fetchAcademicData()`.
- **Expected Result**:
  - `GET /api/admin/curriculum` and `GET /api/academics/subjects` return HTTP `200 OK` with `{ success: true, data: [...] }`.
  - Page renders the 6 tabs (`Boards`, `Curriculums`, `Subject Groups`, `Subject Master`, `Subject Versions`, `Subject Assignments`) with **Boards** selected by default.
  - Subjects returned from `/api/academics/subjects` populate the **Subject Master** tab.

### POS-02: Create, Edit, and Delete a Board (Boards Tab)
- **Steps**:
  1. On the **Boards** tab, click **Add Boards**.
  2. Enter **Board Code**: `CBSE`, **Board Name**: `Central Board of Secondary Education`, keep **Active Status** checked, and click **Add Board**.
  3. Click **Edit** on the `CBSE` row, update **Board Name** or uncheck **Active Status**, and click **Update Board**.
  4. Click **Delete** on the row and confirm in `ConfirmDeleteModal`.
- **Expected Result**:
  - Create adds the board to the table and shows toast `"Board added successfully"`.
  - Edit updates the row and shows toast `"Board updated successfully"`.
  - Delete removes the row and shows toast `"<Board Name> deleted successfully"`.

### POS-03: Create, Edit, and Delete a Curriculum Linked to a Board (Curriculums Tab)
- **Precondition**: At least one Board exists (e.g., `CBSE`).
- **Steps**:
  1. Switch to **Curriculums** tab and click **Add Curriculums**.
  2. Enter **Curriculum Name**: `CBSE Core Curriculum V1`, select **Board**: `Central Board of Secondary Education (CBSE)`, enter **Version**: `1.0`, keep **Active Status** checked, and submit.
  3. Edit the curriculum version to `1.1` and save.
  4. Delete the curriculum and confirm.
- **Expected Result**:
  - Table displays `Curriculum Name`, `Board` badge (`CBSE`), `Version` (`v1.0` / `v1.1`), `Status` (`Active`), and `Actions`.

### POS-04: Create and Edit a Subject Group (Subject Groups Tab)
- **Precondition**: At least one Curriculum exists.
- **Steps**:
  1. Switch to **Subject Groups** tab and click **Add Subject**.
  2. Enter **Group Name**: `Science Electives`, select **Curriculum**, select **Classification**: `Elective`.
  3. Verify the **Maximum Subjects per Student** input appears conditionally; enter `2` (or leave blank for `Unlimited`).
  4. Submit, then edit classification to `Core` and verify `maxSubjects` input hides.
- **Expected Result**:
  - Row displays `Group Name`, `Curriculum`, `Classification` badge, `Max Subjects` (`2` or `Unlimited`), and `Active`/`Inactive` badge.

### POS-05: Create, Edit, and Delete a Subject Master (Subject Master Tab)
- **Precondition**: At least one Subject Group exists.
- **Steps**:
  1. Switch to **Subject Master** tab and click **Add Subject**.
  2. Enter **Subject Code**: `MATH`, **Subject Name**: `Mathematics`, select **Subject Group**, **Type**: `Core`, **Credits**: `4.5`, **Language**: `English`, **Active Status**: `true`.
  3. Click **Add Subject**, then **Edit** to update credits/name, and **Delete** to remove.
- **Expected Result**:
  - Row displays `Code`, `Subject Name`, `Group`, `Credits`, `Status`, and `Actions`.
  - Fractional credits (e.g. `4.5`, `step="0.5"`) are accepted.

### POS-06: Create and Manage Subject Versions Across Lifecycle States (Subject Versions Tab)
- **Precondition**: At least one Subject exists in Subject Master.
- **Steps**:
  1. Switch to **Subject Versions** tab and click **Add Subject**.
  2. Enter **Version Name**: `Mathematics Basic`, select **Subject Master**: `Mathematics (MATH)`, **Version Number**: `1.0`, **Status**: `Draft`, **Active Status**: `true`.
  3. Edit the version status through `Draft` → `Review` → `Approved` → `Published` → `Active` → `Archived`.
- **Expected Result**:
  - Status pill renders with corresponding color (`Active` emerald, `Published` blue, `Draft` slate, others amber).

### POS-07: Assign a Subject to a Class Year Offering & Section (Subject Assignments Tab)
- **Precondition**: At least one Subject and one Class Year Offering exist.
- **Steps**:
  1. Switch to **Subject Assignments** tab and click **Add Subject**.
  2. Select **Subject**, select **Class Year Offering**, optionally select **Section** (or leave as `All Sections`), enter **Teacher Name**: `Mr. Smith`, and click **Save Assignment**.
  3. Delete an assignment via the trash button and confirm.
- **Expected Result**:
  - Selecting a different **Class Year Offering** resets **Section** to `""` (`All Sections`) and filters the Section dropdown to only sections matching that `classYearOfferingId`.
  - Assignment row displays `Subject`, `Class`, `Section` (`All Sections` if omitted), and `Teacher`.

### POS-08: Search, Column Sorting, and Pagination Across Tabs
- **Steps**:
  1. Enter a search term in the search input; verify filtering across all row fields and automatic reset to page `1`.
  2. Click sortable column headers (e.g., `Code`, `Subject Name`, `Credits`, `Status`) to toggle ascending (`ChevronUp`) and descending (`ChevronDown`) sort.
  3. Switch tabs and verify `search`, `sortConfig`, and `currentPage` reset cleanly.
  4. When >10 records exist (`itemsPerPage = 10`), navigate between pages using numbered buttons and `ChevronLeft`/`ChevronRight`.
- **Expected Result**:
  - Filtered, sorted, and paginated rows update accurately; empty search displays the `"No results found"` empty state.

### POS-09: Backend API Subject Creation & Update (`POST` / `PUT`)
- **Steps**:
  1. Send `POST /api/academics/subjects` (or `POST /api/admin/curriculum`) with `{ subjectCode: "PHYS", name: "Physics", description: "Mechanics", classMasterId: "<uuid>", isElective: false, credits: 4, language: "English", type: "Core" }`.
  2. Send `PUT /api/academics/subjects/:id` with `{ name: "Applied Physics", isActive: false, subjectCode: "APHY" }`.
- **Expected Result**:
  - `POST` returns `201 Created` with uppercased `code` and `subject_code` (`"PHYS"`), persisted in `subjects`.
  - `PUT` returns `200 OK` with updated `name`, `is_active`, `code`, and `subject_code`.

### POS-10: Auto-Generated Subject Code Fallback on Backend `POST`
- **Steps**:
  1. Send `POST /api/admin/curriculum` or `POST /api/academics/subjects` with `{ name: "Biology" }` and omit `code`/`subjectCode`.
- **Expected Result**:
  - Backend generates `finalCode = name.slice(0, 4).trim().toUpperCase()` (`"BIOL"`) and returns `201 Created`.

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields in Modals
- **Steps**:
  1. **BoardModal**: Submit with empty `code` or `name` (or whitespace-only `"   "`).
  2. **CurriculumModal**: Submit without `name`, `boardId`, or `version`.
  3. **SubjectGroupModal**: Submit without `name` or `curriculumId`.
  4. **SubjectMasterModal**: Submit without `name`, `code`, or `subjectGroupId`.
  5. **SubjectVersionModal**: Submit without `name`, `subjectMasterId`, or `version`.
  6. **SubjectMappingModal**: Submit without `teacherName` (or when `subjects` / `offerings` are empty).
- **Expected Result**:
  - HTML5 `required` / modal `handleSubmit` blocks submission and displays toast error (`"Name and Code are required"`, `"All fields are required"`, `"Name, Code, and Subject Group are required"`).

### NEG-02: Negative Credits in Subject Master Modal
- **Steps**:
  1. In **SubjectMasterModal**, enter `credits = -1` and submit.
- **Expected Result**:
  - `SubjectMasterModal` blocks submission and shows `toast.error('Credits must be 0 or greater')`.

### NEG-03: Invalid `maxSubjects` in Subject Group Modal
- **Steps**:
  1. In **SubjectGroupModal**, select `Classification = Elective` and enter `0` or `-2` in **Maximum Subjects per Student**.
- **Expected Result**:
  - HTML5 `min="1"` prevents submission; if bypassed via API/store, `maxSubjects <= 0` should be rejected.

### NEG-04: Backend `POST` Subject with Missing Name or Empty Code
- **Steps**:
  1. Send `POST /api/admin/curriculum` or `POST /api/academics/subjects` with `{ name: "   " }` or missing `name`.
- **Expected Result**:
  - Returns `400 Bad Request` (`"Subject name is required."` or `"Subject code is required."`).

### NEG-05: Duplicate Subject Code or Name (`23505` Conflict)
- **Steps**:
  1. Send `POST /api/academics/subjects` with a `code` or `name` that violates a PostgreSQL unique constraint for the same tenant.
- **Expected Result**:
  - Backend catches PostgreSQL error `23505` and returns `409 Conflict` (`"A subject with this code or name already exists."`).

### NEG-06: Invalid Subject UUID or Non-Existent Subject on `PUT /api/academics/subjects/:id`
- **Steps**:
  1. Send `PUT /api/academics/subjects/not-a-uuid`.
  2. Send `PUT /api/academics/subjects/00000000-0000-0000-0000-000000000000`.
- **Expected Result**:
  - Invalid UUID returns `400 Bad Request` (`"Invalid subject ID."`).
  - Valid but non-existent (or cross-tenant) UUID returns `404 Not Found` (`"Subject not found."`).

### NEG-07: Unauthorized Role or Unauthenticated Access
- **Steps**:
  1. Call `GET /api/admin/curriculum` without a Bearer token, or as `student` / `parent`.
  2. Call `POST /api/admin/curriculum` as `teacher`, `student`, or `parent`.
- **Expected Result**:
  - Rejected with `401 Unauthorized` or `403 Forbidden`.

### NEG-08: Page Refresh Persistence Failure for Local-Only Curriculum Entities (Current Gap)
- **Steps**:
  1. Create a **Board**, **Curriculum**, **Subject Group**, **Subject Version**, or **Subject Assignment** in `/admin/curriculum`.
  2. Refresh the browser (`F5`).
- **Expected Result (Current Behavior vs Target)**:
  - **Current**: Because `addBoard`, `addCurriculum`, `addSubjectGroup`, `addSubject`, `addSubjectVersion`, and `addSubjectMapping` only mutate local Zustand state without calling backend APIs, all created/edited/deleted records vanish on refresh.
  - **Target**: All 6 entities persist in PostgreSQL and survive `F5`.

### NEG-09: Deleting a Subject Referenced by Downstream Modules
- **Steps**:
  1. Attempt to delete a `subject` referenced by `timetable_slots`, `assignments`, `exam_schedules`, `learning_outcomes`, `electives`, `attendance`, `lms_*`, or `library_*`.
- **Expected Result**:
  - PostgreSQL foreign key constraint blocks deletion (or backend returns `409 Conflict` with a clear dependency message).

---

## 4. Field-Level Validation Matrix

### A. Boards (`BoardModal.tsx`)
| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Board Code** (`code`) | Text | Yes | Non-empty trimmed string (e.g. `CBSE`, `ICSE`). Should be unique per tenant. | Toast: `"Name and Code are required"` |
| **Board Name** (`name`) | Text | Yes | Non-empty trimmed string. | Toast: `"Name and Code are required"` |
| **Active Status** (`isActive`) | Checkbox | No (default `true`) | Boolean. | — |

### B. Curriculums (`CurriculumModal.tsx`)
| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Curriculum Name** (`name`) | Text | Yes | Non-empty trimmed string. | Toast: `"All fields are required"` |
| **Board** (`boardId`) | Select | Yes | Must reference an existing `Board.id`. | Toast: `"All fields are required"` |
| **Version** (`version`) | Text | Yes | Non-empty trimmed string (e.g. `1.0`). | Toast: `"All fields are required"` |
| **Active Status** (`isActive`) | Checkbox | No (default `true`) | Boolean. | — |

### C. Subject Groups (`SubjectGroupModal.tsx`)
| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Group Name** (`name`) | Text | Yes | Non-empty trimmed string. | Toast: `"All fields are required"` |
| **Curriculum** (`curriculumId`) | Select | Yes | Must reference an existing `Curriculum.id`. | Toast: `"All fields are required"` |
| **Classification** (`classification`) | Select | Yes | Enum: `Core`, `Elective`, `Practical`, `Language`, `Co-Scholastic`. | Defaults to `Core` |
| **Maximum Subjects per Student** (`maxSubjects`) | Number | No | Visible only when `classification === 'Elective'`. Integer `>= 1`; empty = `Unlimited`. | HTML5 `min="1"` |
| **Active Status** (`isActive`) | Checkbox | No (default `true`) | Boolean. | — |

### D. Subject Master (`SubjectMasterModal.tsx` & `subjects` table)
| Field | UI Input Type | DB Column & Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|---|
| **Subject Code** (`code`) | Text | `code` (`VARCHAR(20)`), `subject_code` (`VARCHAR(50)`) | Yes | Non-empty trimmed string; backend uppercases it and auto-generates `name.slice(0, 4)` if omitted in API. | Toast / `400 Bad Request` |
| **Subject Name** (`name`) | Text | `name` (`VARCHAR(100) NOT NULL`) | Yes | Non-empty trimmed string, max 100 chars. | Toast / `400 Bad Request` |
| **Subject Group** (`subjectGroupId`) | Select | *Not in DB yet* | Yes (UI) | Must reference an existing `SubjectGroup.id`. | Toast: `"Name, Code, and Subject Group are required"` |
| **Type** (`type`) | Select | `type` (`VARCHAR(50) DEFAULT 'Core'`) | Yes | Enum: `Core`, `Elective`, `Practical`, `Language`, `Co-Scholastic`. | Defaults to `Core` |
| **Credits** (`credits`) | Number (`step="0.5"`) | `credits` (`INT DEFAULT 1`) | Yes | UI allows `>= 0` in `0.5` steps; **Note**: DB column is `INT`, so decimals like `4.5` fail or truncate in PostgreSQL unless altered to `NUMERIC`. | Toast: `"Credits must be 0 or greater"` |
| **Language** (`language`) | Text | `language` (`VARCHAR(50) DEFAULT 'English'`) | Yes | Non-empty string, max 50 chars. | HTML5 `required` |
| **Active Status** (`isActive`) | Checkbox | `is_active` (`BOOLEAN DEFAULT TRUE`) | No | Boolean. | — |
| **Class Master** (`classMasterId`) | *API only* | `class_master_id` (`UUID REFERENCES class_masters(id)`) | No | Optional UUID FK to `class_masters(id)`. | DB FK error if invalid |
| **Is Elective** (`isElective`) | *API only* | `is_elective` (`BOOLEAN DEFAULT FALSE`) | No | Boolean. | — |
| **Description** (`description`) | *API only* | `description` (`TEXT`) | No | Optional trimmed text or `null`. | — |

### E. Subject Versions (`SubjectVersionModal.tsx`)
| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Version Name** (`name`) | Text | Yes | Non-empty trimmed string. | Toast: `"All fields are required"` |
| **Subject Master** (`subjectMasterId`) | Select | Yes | Must reference an existing `SubjectMaster.id`. | Toast: `"All fields are required"` |
| **Version Number** (`version`) | Text | Yes | Non-empty trimmed string (e.g. `1.0`). | Toast: `"All fields are required"` |
| **Status** (`status`) | Select | Yes | Enum: `Draft`, `Review`, `Approved`, `Published`, `Active`, `Archived`. | Defaults to `Draft` |
| **Active Status** (`isActive`) | Checkbox | No (default `true`) | Boolean. | — |

### F. Subject Assignments (`SubjectMappingModal.tsx`)
| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Subject** (`subjectId`) | Select | Yes | Must reference an existing `SubjectMaster.id`. | HTML5 `required` |
| **Class Year Offering** (`classYearOfferingId`) | Select | Yes | Must reference an existing `ClassYearOffering.id`. Changing resets `sectionId`. | HTML5 `required` |
| **Section** (`sectionId`) | Select | No | Filtered by `s.classYearOfferingId === classYearOfferingId`; empty = `All Sections`. | — |
| **Teacher Name** (`teacherName`) | Text | Yes | Non-empty string. | HTML5 `required` |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Curriculum Setup ↔ Class Masters (`/admin/class-masters`)
- `subjects.class_master_id` references `class_masters(id)`.
- `DELETE /api/admin/class-masters/:id` in [schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L1098-L1106) checks `subjects WHERE class_master_id = $1` and blocks deletion with `409 Conflict` if any subject references that class master.

### LNK-02: Subject Assignments ↔ Class Year Offerings & Sections (`/admin/class-year-offerings`, `/admin/sections`)
- `SubjectMappingModal` reads `classYearOfferings`, `classMasters`, and `sections` from `academicStore`.
- Selecting a `classYearOfferingId` filters `sections` to that offering.
- **Note**: In `academicStore.ts`, `sections` currently maps `classYearOfferingId: String(s.class_id || s.class_master_id || '')` instead of `class_year_offering_id`, which can cause the Section dropdown to appear empty when an offering UUID differs from `class_master_id`.

### LNK-03: Subjects ↔ Timetable Slots (`timetable_slots.subject_id`)
- `timetable_slots.subject_id` references `subjects(id)` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql#L7)).
- Inactive or deleted subjects must not break existing timetable queries.

### LNK-04: Subjects ↔ Exams & Exam Schedules (`exam_schedules.subject_id`)
- `exam_schedules.subject_id` references `subjects(id)` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql#L60)) and is queried in [exams.js](file:///c:/Users/srini/school-management/school-backend/src/routes/exams.js).
- Creating a subject in Curriculum Setup makes it available for exam scheduling.

### LNK-05: Subjects ↔ Assignments & LMS (`assignments.subject_id`, `015_lms.sql`)
- `assignments.subject_id` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql#L23)) and LMS tables ([015_lms.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/015_lms.sql#L9), [lms.js](file:///c:/Users/srini/school-management/school-backend/src/routes/lms.js)) reference `subjects(id)`.

### LNK-06: Subjects ↔ Attendance (`006_attendance.sql`)
- Period-wise attendance records reference `subjects(id)` ([006_attendance.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/006_attendance.sql#L18)).

### LNK-07: Subjects ↔ Electives & Learning Outcomes (`electives.subject_id`, `learning_outcomes.subject_id`)
- `electives` and `learning_outcomes` reference `subjects(id)` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql#L82-L98)).

### LNK-08: Subjects ↔ Library (`010_library.sql`)
- Library catalog/resources reference `subjects(id)` ([010_library.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/010_library.sql#L12)).

---

## 6. Current Codebase Gaps (To Implement After Confirmation)

1. **Database & Backend Persistence for Curriculum Hierarchy**:
   - Currently only `subjects` exists in PostgreSQL (`003_school_setup.sql`, `017_schema_alignment.sql`). There are no DB tables or CRUD APIs for `boards`, `curriculums`, `subject_groups`, `subject_versions`, or `subject_mappings`.
   - `subjects.credits` is `INT` in PostgreSQL (`017_schema_alignment.sql#L36`), whereas `SubjectMasterModal.tsx` uses `step="0.5"` (decimal credits like `4.5`).
   - `academics.js` lacks `DELETE /api/academics/subjects/:id` (with FK reference checks across `timetable_slots`, `exam_schedules`, `assignments`, `attendance`, `lms`, `electives`, `learning_outcomes`, `library`).
   - `schoolAdmin.js` lacks `PUT /api/admin/curriculum/:id` and `DELETE /api/admin/curriculum/:id`, and `POST /api/admin/curriculum` does not handle PostgreSQL `23505` duplicate errors (`409 Conflict`).
2. **Zustand Store ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts))**:
   - `addBoard`, `updateBoard`, `deleteBoard`, `addCurriculum`, `updateCurriculum`, `deleteCurriculum`, `addSubjectGroup`, `updateSubjectGroup`, `deleteSubjectGroup`, `addSubject`, `updateSubject`, `deleteSubject`, `addSubjectVersion`, `updateSubjectVersion`, `deleteSubjectVersion`, `addSubjectMapping`, and `deleteSubjectMapping` are local-only (no `api.post` / `api.put` / `api.delete` calls).
   - `fetchAcademicData()` maps `GET /api/admin/curriculum` (which returns `subjects` rows) into `subjectMappings` with `subjectId: String(c.subject_id || '')` and `classYearOfferingId: String(c.class_id || '')`, yielding empty strings.
3. **Frontend UI ([CurriculumManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/curriculum/CurriculumManager.tsx))**:
   - `processedData` `useMemo` dependency array (line 205) is missing `subjectMappings`, `classYearOfferings`, `classMasters`, and `sections`, so updates on the **Subject Assignments** tab may not re-render immediately.
   - `CurriculumManager` generates client-side IDs (`BRD-${Date.now()}`, `SUB-${Date.now()}`, etc.) instead of awaiting persisted backend records, and shows success toasts unconditionally even when no API call occurred.
   - **Subject Assignments** tab has no Edit action (only Delete), and **Subject Version** modal does not enforce immutability/warning or lock editing when `status === 'Published'`.
