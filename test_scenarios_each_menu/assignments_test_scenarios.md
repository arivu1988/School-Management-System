# Assignments Management — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Assignments Management** feature across the Frontend (`React + local state — no Zustand store yet`), Backend (`Express + PostgreSQL`), and Database (`lms_assignments` / `lms_submissions` tables).

---

## 1. Module Reference & Assignment Lifecycle

- **UI Route**:
  - List & Create/Edit/Delete Modals: `/academics/assignments` ([Assignments.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/academics/components/Assignments.tsx))
  - Navigation: Sidebar `Assignments` link (4 role menus) in [RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx), route registered in [router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx) (`academics/assignments`)
- **Frontend State**: Local `useState`/`useEffect` inside `Assignments.tsx` (⚠️ **no dedicated Zustand store**, unlike other menus). Data loaded once via `api.get('/lms/assignments')`.
- **API Endpoints** — [lms.js](file:///c:/Users/srini/school-management/school-backend/src/routes/lms.js) (mounted at `/api/lms`, `authenticateToken` + tenant required):
  - `GET /api/lms/assignments` (query: `courseId`, `status` — **defaults to `published`**)
  - `POST /api/lms/assignments` → `201 Created` + audit `CREATE (lms_assignment)`
  - `GET /api/lms/assignments/:id` (assignment + `submissions[]` joined to `students`)
  - `POST /api/lms/assignments/:id/submit` (student-only, upsert, late detection, audit `CREATE (lms_submission)`)
  - `POST /api/lms/submissions/:id/grade` (audit `UPDATE (lms_grade)`)
  - ⚠️ **No `PUT`/`DELETE` endpoints exist** for assignments.
- **Database Tables** ([pgadmin_full_schema.sql](file:///c:/Users/srini/school-management/school-backend/db/pgadmin_full_schema.sql)):
  - `lms_assignments` (`id` UUID PK, `tenant_id` FK tenants `ON DELETE CASCADE`, `course_id` FK lms_courses `ON DELETE CASCADE`, `title` VARCHAR(200) NOT NULL, `description` TEXT, `due_date` TIMESTAMPTZ, `max_marks` NUMERIC(6,2) DEFAULT 100, `attachment_url` TEXT, `status` VARCHAR(30) DEFAULT `'published'`, `created_at`)
  - `lms_submissions` (`id`, `tenant_id`, `assignment_id` FK `ON DELETE CASCADE`, `student_id` FK `ON DELETE CASCADE`, `submission_text`, `attachment_url`, `status` DEFAULT `'submitted'`, `marks_obtained` NUMERIC(6,2), `feedback`, `submitted_at`, `graded_at`, **`UNIQUE(tenant_id, assignment_id, student_id)`**) — ⚠️ **no `graded_by` column**
  - ⚠️ `lms_assignments` / `lms_submissions` are **not created by `db/migrations/015_lms.sql`** — only in `pgadmin_full_schema.sql`.
  - Legacy tables `assignments` / `assignment_submissions` ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql)) belong to a **separate academics feature** (not this menu).
- **Status Lifecycle**: `draft` → `published` (default on create) → `closed` (never set by current code) ; Submission: `submitted` | `late` | `resubmitted` → `graded`.
- **Frontend status mapping**: `closed → Past Due`, `draft → Draft`, everything else → `Active`.

---

## 2. Positive Scenarios

### POS-01: Load Assignments List with Summary Columns
- **Precondition**: Authenticated user with valid tenant; at least one `lms_course` and one `lms_assignment` (status `published`) exist.
- **Steps**:
  1. Navigate to `/academics/assignments`.
  2. Frontend issues `GET /api/lms/assignments` (no query params → backend applies `status = 'published'`).
- **Expected Result**:
  - `200 OK` with `{ success: true, data: [...] }`, ordered by `due_date ASC`.
  - Each row joins `course_title` / `course_code` and computes `submission_count`.
  - Table renders **Title & Subject** (`course_title` fallback `General`), **Class** (`class_name` fallback `All Classes`), **Due Date** (first 10 chars of `due_date`, else `—`), **Submissions** (`submission_count/total`), **Status** badge, and **Actions** (Edit/Delete).

### POS-02: Create a New Assignment via Backend API
- **Precondition**: Valid `courseId` belonging to the current tenant.
- **Steps**:
  1. `POST /api/lms/assignments` with `{ courseId, title: "History Essay", dueDate: "2026-12-20", description: "Write 500 words", maxMarks: 50, attachmentUrl: "https://…/rubric.pdf" }`.
- **Expected Result**:
  - `201 Created` with `{ success: true, message: "Assignment created successfully.", data: {...} }`.
  - Row saved with `status = 'published'`, `title` trimmed, `max_marks = 50`, audit entry `CREATE / lms_assignment` written.
  - Assignment appears in `GET /api/lms/assignments` and in `GET /api/lms/courses/:id` (`course.assignments`).

### POS-03: Create Assignment with Defaults (minimal payload)
- **Steps**:
  1. `POST /api/lms/assignments` with only `{ courseId, title, dueDate }`.
- **Expected Result**:
  - `201 Created`; `max_marks` defaults to `100`, `description`/`attachment_url` stored as `NULL`, `status = 'published'`.

### POS-04: Fetch Single Assignment with Submissions
- **Precondition**: Assignment has ≥1 submission from a student.
- **Steps**:
  1. `GET /api/lms/assignments/:id`.
- **Expected Result**:
  - `200 OK`; `data` includes assignment fields, `course_title`, `course_code`, and `submissions[]` each with student `admission_number`, `first_name`, `last_name`, `class_name`, `section`, `roll_number`, ordered by `submitted_at DESC`.

### POS-05: Student Submits an Assignment (on time)
- **Precondition**: Logged-in student linked via `student_users` (or matching `students.email`); current time ≤ `due_date`.
- **Steps**:
  1. `POST /api/lms/assignments/:id/submit` with `{ submissionText: "My answer…", attachmentUrl: "https://…/doc.pdf" }`.
- **Expected Result**:
  - `200 OK` (`"Assignment submitted successfully."`), `status = 'submitted'`, `isLate = false` in audit details.
  - Row in `lms_submissions` with `submitted_at = NOW()`; `submission_count` increments in the list.

### POS-06: Student Resubmits an Assignment
- **Precondition**: Student already has a submission row.
- **Steps**:
  1. Submit again with new `submissionText`.
- **Expected Result**:
  - No duplicate row (upsert on `UNIQUE(tenant_id, assignment_id, student_id)`); `submission_text`/`attachment_url` updated, `status = 'resubmitted'`, `submitted_at = NOW()`.
  - `GET /api/lms/assignments/:id` still returns exactly one submission for that student.

### POS-07: Late Submission Is Accepted and Flagged
- **Precondition**: Current time > `due_date`.
- **Steps**:
  1. Student submits for the first time after the due date.
- **Expected Result**:
  - `200 OK` with `status = 'late'`, `isLate: true` recorded in the audit entry; submission visible in detail view.

### POS-08: Teacher Grades a Submission
- **Precondition**: A submission exists; grading column issue resolved (see GAP-04).
- **Steps**:
  1. `POST /api/lms/submissions/:id/grade` with `{ marksObtained: 85, feedback: "Good analysis" }`.
- **Expected Result**:
  - `200 OK`; row updated with `marks_obtained = 85`, `feedback`, `status = 'graded'`, `graded_at = NOW()`; audit `UPDATE / lms_grade`.

### POS-09: Search, Status Filter, Sort, and Paginate (UI)
- **Steps**:
  1. Type `History` (or a subject/course keyword) in **Search assignments by title or subject...**.
  2. Click each status chip: `All`, `Active`, `Past Due`, `Draft`.
  3. Click headers **Title & Subject**, **Class**, **Due Date**, **Submissions**, **Status** to toggle asc/desc.
  4. With >5 rows, use **Previous/Next** and page numbers (`itemsPerPage = 5`).
- **Expected Result**:
  - Filtering is case-insensitive and resets to page 1; sort toggles `asc → desc → asc` with amber highlight; `Showing X to Y of Z results` stays accurate; empty state renders **"No assignments found"** with hint text.

### POS-10: Create/Edit/Delete Modal UX (current mock behavior)
- **Steps**:
  1. Click **Create Assignment**, fill fields, click **Create Assignment**.
  2. Click **Edit** on a row, change values, click **Save Changes**.
  3. Click **Delete**, confirm with **Yes, delete**, and cancel once with **No, cancel**.
- **Expected Result**:
  - Create/Edit: modal closes with success toast; Delete: confirmation modal shows the assignment title; cancel closes without toast.
  - ⚠️ **Currently no API call is made** — rows do not change and refresh restores server data (documented as GAP-01).

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields on Create
- **Steps**:
  1. `POST /api/lms/assignments` without `courseId`, `title`, or `dueDate` (e.g. `{ courseId, title: "" }`).
- **Expected Result**:
  - `400 Bad Request` — `"courseId, title, and dueDate are required."`; no row inserted; no audit entry.

### NEG-02: Invalid / Non-Existent courseId (broken UUID handling)
- **Steps**:
  1. `POST /api/lms/assignments` with `courseId: "not-a-uuid"` or a UUID that doesn't exist.
- **Expected Result**:
  - ⚠️ **Expected (proper)**: `400 Bad Request` (`"Invalid courseId."`) or `404 Not Found` (`"Course not found."`).
  - ⚠️ **Actual**: Postgres throws `invalid input syntax for type uuid` / FK violation → generic `500` via `next(error)` (GAP-05). Verify no partial row remains.

### NEG-03: Invalid or Missing dueDate Format
- **Steps**:
  1. Send `dueDate: "20-12-2026"` or `dueDate: null` or a non-date string.
- **Expected Result**:
  - ⚠️ **Expected**: `400 Bad Request` with a date-format message.
  - ⚠️ **Actual**: unparseable date → Postgres cast error → `500`; `null`/missing → caught by the `400` required-fields check.

### NEG-04: Invalid maxMarks (zero, negative, non-numeric, out of range)
- **Steps**:
  1. Send `maxMarks: 0`, `-10`, `"abc"`, or `9999999`.
- **Expected Result**:
  - ⚠️ **Expected**: `400` for `<= 0` / non-numeric; `400` or clamp for exceeding `NUMERIC(6,2)` (max `9999.99`).
  - ⚠️ **Actual**: `0`/`"abc"` silently fall back to `100` (`parseFloat(x) || 100`); negatives are stored as-is (GAP-06).

### NEG-05: Oversized Title / Description
- **Steps**:
  1. Send `title` of 201+ characters, or a very large `description`.
- **Expected Result**:
  - ⚠️ **Expected**: `400 Bad Request` (`"Title must be ≤ 200 characters."`).
  - ⚠️ **Actual**: `VARCHAR(200)` overflow → Postgres error → `500` (GAP-05).

### NEG-06: Fetch Non-Existent or Malformed Assignment ID
- **Steps**:
  1. `GET /api/lms/assignments/00000000-0000-0000-0000-000000000000`.
  2. `GET /api/lms/assignments/not-a-uuid`.
- **Expected Result**:
  1. `404 Not Found` — `"Assignment not found."`
  2. ⚠️ **Expected**: `400`; **Actual**: Postgres UUID cast error → `500` (GAP-05).

### NEG-07: Non-Student Attempts to Submit
- **Steps**:
  1. `POST /api/lms/assignments/:id/submit` as `teacher`, `school_admin`, or a user with no `student_users` / `students` link.
- **Expected Result**:
  - `403 Forbidden` — `"Only logged-in students can submit assignments."`; no row inserted.

### NEG-08: Submit to Non-Existent Assignment
- **Steps**:
  1. Student submits to a deleted/unknown assignment UUID.
- **Expected Result**:
  - `404 Not Found` — `"Assignment not found."`

### NEG-09: Grade Validation Failures
- **Steps**:
  1. `POST /api/lms/submissions/:id/grade` with no `marksObtained`, `marksObtained: -5`, or `marksObtained: null`.
  2. Grade an unknown submission ID.
  3. Grade a valid submission with `marksObtained` exceeding the assignment's `max_marks`.
- **Expected Result**:
  1. `400 Bad Request` — `"Valid non-negative marksObtained is required."`
  2. `404 Not Found` — `"Submission not found."`
  3. ⚠️ **Expected**: `400` (`"Marks cannot exceed max_marks (100)."`); **Actual**: currently accepted unchecked (GAP-06).

### NEG-10: Unauthorized / Cross-Tenant Access
- **Steps**:
  1. Call any `/api/lms/assignments*` endpoint without a Bearer token.
  2. Call with tenant A's token but tenant B's `assignmentId` / `courseId`.
  3. Attempt `POST /api/lms/assignments` as a `student` role user.
- **Expected Result**:
  1. `401 Unauthorized` (auth middleware / `"Tenant authentication required."`).
  2. `404 Not Found` — every query is scoped by `tenant_id = $1`; no cross-tenant reads/writes.
  3. ⚠️ **Expected**: `403 Forbidden` (role gate); **Actual**: creation succeeds for any authenticated user — no role check (GAP-07).

### NEG-11: UI Create with Empty Required Fields (client side)
- **Steps**:
  1. Open **Create Assignment** modal, leave **Assignment Title** / **Subject** / **Class** / **Due Date** / **Total Marks** empty, click **Create Assignment**.
- **Expected Result**:
  - ⚠️ **Expected**: inline/toast validation (`"Fill required fields"`) and modal stays open.
  - ⚠️ **Actual**: no client-side validation at all — success toast fires and modal closes with an empty form (GAP-01/GAP-08).

### NEG-12: Delete / Edit Attempts (endpoints absent)
- **Steps**:
  1. `PUT /api/lms/assignments/:id`, `DELETE /api/lms/assignments/:id`.
  2. Use the UI **Edit** / **Delete** buttons and refresh.
- **Expected Result**:
  - ⚠️ **Expected**: `200` on success / `404` for unknown ID once implemented.
  - ⚠️ **Actual**: Express returns `404 Cannot DELETE/PUT` (route not defined); UI only shows a toast and the record is unchanged after refresh (GAP-01/GAP-02).

### NEG-13: courseId Query Filter Never Applies (UUID vs numeric check)
- **Steps**:
  1. `GET /api/lms/assignments?courseId=<valid-course-uuid>&status=published`.
- **Expected Result**:
  - ⚠️ **Expected**: only that course's assignments returned.
  - ⚠️ **Actual**: `isPositiveId()` only accepts digits, so a UUID filter is silently ignored and **all** published assignments are returned (GAP-03).

### NEG-14: Empty State & Zero-Submissions Rendering
- **Steps**:
  1. Filter/search so no rows match.
  2. View an assignment with `submission_count = 0` (or missing `total_students`).
- **Expected Result**:
  1. Empty state row spans 6 columns: **"No assignments found — Try adjusting your filters or create a new assignment."**
  2. ⚠️ **Actual**: progress bar computes `0/0 * 100` → `NaN%` width (and `total` is always `0` because the API never returns `total_students`) — GAP-09.

---

## 4. Field-Level Validation Matrix

| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Assignment Title** (`title`) | Text (`e.g. History Essay`) | Yes | Non-empty after trim; `VARCHAR(200)`; backend applies `title.trim()`. | Backend `400` if missing; ⚠️ no length check → `500` on overflow; ⚠️ no UI validation (GAP-05/08) |
| **Subject** (`subject` in UI) | Free text (`e.g. History`) | Yes (UI label) | ⚠️ UI-only field — **not sent to the API**; list derives subject from `lms_courses.subject_id → subjects` (via `course_title`). | Ignored by backend; UI never persists it |
| **Class** (`class` in UI) | Select (hardcoded `Grade 9 - B`, `Grade 10 - A`, `Grade 11 - A`, `Grade 12 - C`) | Yes (UI label) | ⚠️ UI-only, hardcoded options — **not sent to the API**; backend has no class column (class comes from `lms_courses.class_master_id`). | Ignored by backend; list shows `All Classes` unless `class_name` present |
| **Course** (`courseId`) | Not in UI (API only) | Yes | Valid UUID of an existing `lms_courses` row **in the same tenant**. | `400` if missing; ⚠️ invalid UUID → `500`; ⚠️ no cross-tenant ownership check (GAP-05/07) |
| **Due Date** (`dueDate`) | `type="date"` (UI) / ISO timestamp (API) | Yes | Parseable date; stored as `TIMESTAMPTZ`; drives `late` detection and `ORDER BY due_date ASC`. | `400` if missing; ⚠️ bad format → `500`; ⚠️ past dates accepted with no warning |
| **Total Marks** (`maxMarks`) | `type="number" min="1"` (UI) / number (API) | Yes (UI) | Backend default `100` (`parseFloat(maxMarks) \|\| 100`); DB `NUMERIC(6,2)` (≤ `9999.99`). | ⚠️ `0`/non-numeric silently → `100`; negatives stored; no upper-bound check (GAP-06) |
| **Description** (`description`) | Textarea, 3 rows | No | Trimmed; stored as `NULL` when empty (`TEXT`). | Optional |
| **Attachment URL** (`attachmentUrl`) | Not in UI (API only) | No | Trimmed; `TEXT`; stored as `NULL` when empty. | Optional |
| **Status** (`status`) | Derived badge (`Active` / `Past Due` / `Draft`) | N/A | DB default `'published'` (create always inserts `published`); UI maps `closed→Past Due`, `draft→Draft`, else `Active`. Backend list **filters `status = 'published'` by default**. | ⚠️ `Draft` chip can never match (drafts hidden by default query); `Past Due` requires `closed`, which no code sets (GAP-10) |
| **Submission Text** (`submissionText`) | Not in management UI (portal/API) | No | Trimmed; upsert overwrites previous text; status becomes `resubmitted`. | Optional (`NULL` allowed) |
| **Marks Obtained** (`marksObtained`) | API only | Yes (grade) | Number ≥ `0`; should be ≤ assignment `max_marks` (⚠️ not enforced). | `400` if missing/negative; ⚠️ over-max accepted (GAP-06) |
| **Feedback** (`feedback`) | API only | No | Trimmed; `NULL` when empty. | Optional |
| **Submissions Count** (`submissions` / `total`) | Read-only progress bar | N/A | `submission_count` from backend; ⚠️ `total` (`total_students`) is never returned → always `0`. | ⚠️ `NaN%` width when `total = 0` (GAP-09) |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Assignments ↔ LMS Courses (`/lms` Course Builder & Dashboard)
- Assignments belong to `lms_courses` (`course_id ON DELETE CASCADE`): deleting a course removes its assignments.
- `GET /api/lms/courses` returns `assignment_count` per course ([lms.js](file:///c:/Users/srini/school-management/school-backend/src/routes/lms.js)); `GET /api/lms/courses/:id` embeds `assignments[]` ordered by `due_date ASC`.
- [LMSDashboard.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/lms/components/LMSDashboard.tsx) and [CourseBuilder.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/lms/components/CourseBuilder.tsx) counts must stay in sync after creating an assignment.

### LNK-02: Assignments ↔ Subjects, Classes & Teachers (Academics)
- `lms_courses.subject_id → subjects`, `class_master_id → class_masters`, `teacher_id → users` — the assignment's displayed **Subject/Class** derive from these joins.
- Deleting a **subject** referenced by the *legacy* `assignments` table is blocked in [academics.js](file:///c:/Users/srini/school-management/school-backend/src/routes/academics.js) (`409 Conflict`), but ⚠️ the guard does **not** count `lms_assignments`/`lms_courses` (GAP-11) — verify deleting a subject that backs an LMS course does not orphan assignment display.

### LNK-03: Assignments ↔ Students & Enrollment (`/admin/students`, `/portal/student`)
- `lms_submissions.student_id → students ON DELETE CASCADE`: deleting a student cascades their submissions; `submission_count` must drop accordingly.
- Submission flow resolves the student via `student_users` link or `students.email` match ([lms.js](file:///c:/Users/srini/school-management/school-backend/src/routes/lms.js) `getStudentIdForUser`).
- [StudentPortal.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/portal/components/StudentPortal.tsx) also calls `GET /api/lms/assignments` to build **Pending Tasks** (`isSubmitted` flag) — newly created/graded assignments must flow into the student portal.

### LNK-04: Assignments ↔ Teacher Grading Workflow
- Teacher grades via `POST /api/lms/submissions/:id/grade`; the assignment detail (`GET /api/lms/assignments/:id`) is the natural source for a grading screen — updated marks/status must reflect there (`status = 'graded'`, `graded_at` set).
- Grading audit entityType `lms_grade` ties back to the submission and parent assignment.

### LNK-05: Assignments ↔ Audit Log (`/admin/audit`)
- `CREATE / lms_assignment` (create), `CREATE / lms_submission` (submit), `UPDATE / lms_grade` (grade) entries with `entityId` + details (`courseId`, `assignmentId`, `studentId`, `isLate`, `marksObtained`) must appear in the Audit Log and be filterable by entity type.

### LNK-06: Assignments ↔ LMS Assessments (sibling feature)
- `lms_assignments` (homework) and `lms_assessments`/`lms_assessment_submissions` (quizzes) share the course scope — both should appear under a course and follow the same tenant/role rules; verify counts don't cross-contaminate.

### LNK-07: Assignments ↔ Reports & Dashboard
- Course-level `assignment_count` and submission statistics feed academic reports/dashboard widgets — creating/grading an assignment should update those aggregates without manual refresh of the DB.

---

## 6. Current Codebase Gaps (To Implement After Confirmation)

1. **[Assignments.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/academics/components/Assignments.tsx) — CRUD is mock**:
   - **Create/Edit/Delete** buttons only fire `toast.success()` and close the modal — **no `POST`/`PUT`/`DELETE` API calls**, so nothing persists (changes lost on refresh).
   - **No client-side validation**: empty required fields still show the success toast (NEG-11).
   - Edit modal pre-fills **Total Marks** from `selectedAssignment.total` (= submission/student count) instead of `max_marks`; **Description** is never pre-filled (`defaultValue` missing).
   - **No Zustand store**: data is fetched once into local `useState` — no re-fetch/refresh action, inconsistent with other menus (`academicStore`, `hrStore`, etc.).
   - **Subject/Class inputs are cosmetic**: free-text Subject and hardcoded Class options are never sent to the API; should be populated from `subjects` / `class_masters` and mapped to `lms_courses`.
   - Progress bar divides by `total` which is always `0` → `NaN%` width (GAP-09).
   - Status chips expose `Draft`/`Past Due`, but the default API query hides drafts and nothing ever sets `closed` (GAP-10).
2. **[lms.js](file:///c:/Users/srini/school-management/school-backend/src/routes/lms.js) — missing endpoints & validation**:
   - No `PUT /api/lms/assignments/:id` and `DELETE /api/lms/assignments/:id` (UI Edit/Delete can never work).
   - `POST /assignments` lacks: UUID format check on `courseId`, course existence + **tenant-ownership** check, date-format validation, title length validation, `maxMarks > 0`/upper-bound validation, **role restriction** (any authenticated user — including students — can create), and `logAudit` is present but error handling returns generic `500`s instead of `400`/`404`/`409`.
   - `GET /assignments` default `status = 'published'` hides drafts; `courseId` filter uses `isPositiveId()` (digits only) so **UUID filters are silently ignored** (NEG-13).
   - `POST /submissions/:id/grade` writes **`graded_by = Number(req.user.id)`** — `users.id` is a UUID (`Number()` → `NaN`) and the column doesn't exist in the schema (GAP-04); also no check that `marksObtained ≤ max_marks`.
   - No route-level role middleware (`authenticateToken` only) for create/grade/submit beyond the student-link check.
3. **Database — schema/migration gaps**:
   - **`lms_assignments` and `lms_submissions` are missing from `db/migrations/015_lms.sql`** — only defined in `pgadmin_full_schema.sql`; a DB built purely from migrations will fail every assignments query (GAP-13).
   - **`lms_submissions` has no `graded_by` column** although the grade endpoint sets it → runtime error on every grading attempt (GAP-04). Add `graded_by UUID REFERENCES users(id) ON DELETE SET NULL` (or remove from the query).
   - No `CHECK` constraints on `status` values (`lms_assignments.status`: `draft|published|closed`; `lms_submissions.status`: `submitted|late|resubmitted|graded`), no index on `lms_assignments(tenant_id, status)` / `lms_submissions(assignment_id)`.
   - Legacy `assignments` / `assignment_submissions` tables ([005_academics.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/005_academics.sql)) coexist with `lms_*` tables — clarify ownership so the academics subject-delete guard and this menu don't diverge (GAP-11).
4. **Cross-cutting**:
   - Frontend expects `subject_name`, `class_name`, and `total_students` on assignment rows — the API only returns `course_title`/`course_code`/`submission_count`; either extend the SQL (join `subjects`, `class_masters`, count enrolled students) or fix the UI mapping (GAP-09).
   - No `total_students` → submission ratio is meaningless; consider returning `enrolled_count` per assignment's class/course.
