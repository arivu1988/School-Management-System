# Terms Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Terms** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`terms` table).

---

## 1. Module Reference & Term Lifecycle

- **UI Routes**:
  - List: `/admin/terms` ([TermsList.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/TermsList.tsx))
  - Create: `/admin/terms/new` ([NewTerm.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/NewTerm.tsx))
  - Edit: `/admin/terms/edit?id=<uuid>` ([EditTerm.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/EditTerm.tsx))
- **API Endpoints** ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)):
  - `GET /api/admin/terms` (optional `?academicYearId=<uuid>`)
  - `POST /api/admin/terms`
  - `PUT /api/admin/terms/:id`
  - `DELETE /api/admin/terms/:id`
- **Database Table**: `terms` (`id`, `tenant_id`, `academic_year_id`, `term_code`, `name`, `sequence`, `start_date`, `end_date`, `status`, `is_current`, `created_at`)
- **Term Status Values**:
  `Upcoming` | `Active` | `Closed`

---

## 2. Positive Scenarios

### POS-01: List Terms for Selected Academic Year
- **Precondition**: Authenticated as `super_admin`, `school_admin`, `admin`, or `teacher` with valid `X-Tenant-ID`.
- **Steps**:
  1. Navigate to `/admin/terms` (or click `⋮ → Terms` on an Academic Year row).
  2. Frontend calls `fetchAcademicData()` → `GET /api/admin/terms` and `GET /api/admin/academic-years`.
  3. Filter or switch the Academic Year context.
- **Expected Result**:
  - HTTP `200 OK` with `{ success: true, data: [...] }`.
  - Table displays `termCode` (e.g. `T1`), Term Name, Sequence, Start Date, End Date, `Current` badge (if `isCurrent`), Status pill (`Upcoming`, `Active`, `Closed`), and Actions.

### POS-02: Create a New Term Under an Academic Year
- **Precondition**: At least one Academic Year exists; user is on `/admin/terms/new`.
- **Steps**:
  1. Select **Academic Year** from the dynamic deduplicated dropdown (e.g. `2026-2027`).
  2. Enter **Term ID**: `T1`.
  3. Enter **Term Name**: `Term 1`.
  4. Enter **Sequence**: `1`.
  5. Select **Start Date**: `2026-06-01` and **End Date**: `2026-11-30`.
  6. Select **Status**: `Upcoming`.
  7. Keep **Mark as Current Term** `OFF` (or `ON`).
  8. Click **Save for Authorization**.
- **Expected Result**:
  - `POST /api/admin/terms` returns `201 Created` with the saved term.
  - Toast displays `"Term saved for authorization successfully"` and navigates to `/admin/terms`.
  - Term appears in the table and persists after page refresh (`F5`).

### POS-03: Create Term Marked as Current (`isCurrent: true`)
- **Steps**:
  1. Create or edit a term under an Academic Year with **Mark as Current Term** toggled `ON`.
  2. Save the term.
- **Expected Result**:
  - Backend resets `is_current = FALSE` for all other terms in the same `academic_year_id` and sets `is_current = TRUE` for this term.
  - Only one term per Academic Year shows the `Current` badge.

### POS-04: Edit Existing Term
- **Steps**:
  1. On `/admin/terms`, click **Edit** on a term row.
  2. Verify the form pre-fills with the term's `academicYearId`, `termCode`, `name`, `sequence`, `startDate`, `endDate`, `status`, and `isCurrent`.
  3. Update **Term Name**, **Sequence**, **Dates**, or **Status** (`Upcoming → Active → Closed`) and save.
- **Expected Result**:
  - `PUT /api/admin/terms/:id` returns `200 OK`.
  - Toast displays success and redirects to `/admin/terms` with updated data.

### POS-05: Delete a Term
- **Precondition**: Term is not referenced by `exams` or `timetable_slots`.
- **Steps**:
  1. On `/admin/terms`, click **Delete** on a term row and confirm.
- **Expected Result**:
  - `DELETE /api/admin/terms/:id` returns `200 OK`.
  - Term is removed from PostgreSQL and UI.

### POS-06: Filter by Status, Sort Columns, and Paginate
- **Steps**:
  1. Use the **All Status** dropdown (`All Status`, `Active`, `Closed`, `Upcoming`).
  2. Click column headers (`Term ID`, `Term Name`, `Sequence`, `Start Date`, `End Date`, `Current`, `Status`) to toggle ascending/descending sort.
  3. Navigate pages when >10 terms exist (`ROWS_PER_PAGE = 10`).
- **Expected Result**:
  - Table updates immediately with matching, sorted, paginated results.

### POS-07: Auto-Generated Terms from Academic Year Creation
- **Steps**:
  1. Create an Academic Year with `Annual`, `Semester`, or `Trimester` pattern.
  2. Navigate to `/admin/terms` for that Academic Year.
- **Expected Result**:
  - 1, 2, or 3 terms are automatically created in `terms` table linked to the Academic Year's UUID and displayed in `/admin/terms`.

---

## 3. Negative Scenarios

### NEG-01: Missing Required Fields on Create or Edit
- **Steps**:
  1. Leave **Academic Year**, **Term ID**, **Term Name**, **Start Date**, or **End Date** empty and click Save.
- **Expected Result**:
  - Frontend blocks submission and shows `toast.error('Please fill all required fields')`.
  - Backend `POST /api/admin/terms` without `academicYearId`, `name`, or valid dates returns `400 Bad Request`.

### NEG-02: Start Date Later Than End Date
- **Steps**:
  1. Set **Start Date** = `2026-12-31` and **End Date** = `2026-06-01`.
  2. Click Save.
- **Expected Result**:
  - Frontend shows `toast.error('Start date cannot be after End date')`.
  - Backend `POST`/`PUT` returns `400 Bad Request` (`"Start date cannot be after End date."`).

### NEG-03: Duplicate Term Name or Term ID Within the Same Academic Year
- **Steps**:
  1. Try creating/editing a term with a **Term Name** (case-insensitive) or **Term ID** (`term_code`) that already exists in the same Academic Year.
- **Expected Result**:
  - Frontend shows error toast (`"A term with this name already exists in this academic year"` / `"A term with this Term ID already exists in this academic year"`).
  - Backend returns `409 Conflict`.

### NEG-04: Term Dates Outside Parent Academic Year Range
- **Steps**:
  1. Select an Academic Year (`2026-06-01` to `2027-05-31`).
  2. Enter a Term **Start Date** or **End Date** outside that range (e.g. `2025-01-01`).
- **Expected Result**:
  - Frontend/Backend rejects with `400 Bad Request` (`"Term dates must fall within the selected academic year's start and end dates."`).

### NEG-05: Invalid Term Status
- **Steps**:
  1. Send `POST` or `PUT /api/admin/terms` with `status: "Inactive"` or `"Invalid"`.
- **Expected Result**:
  - Backend returns `400 Bad Request` (`"Invalid term status. Must be one of: Active, Closed, Upcoming."`).

### NEG-06: Invalid or Non-Existent `academicYearId` or Term `id`
- **Steps**:
  1. Send `POST /api/admin/terms` with an invalid UUID or non-existent `academicYearId`.
  2. Send `PUT`/`DELETE /api/admin/terms/not-a-uuid` or a non-existent UUID.
- **Expected Result**:
  - Backend returns `400 Bad Request` (`"Invalid term ID."` / `"Valid academicYearId is required."`) or `404 Not Found` (`"Academic year not found."` / `"Term not found."`).

### NEG-07: Delete Term Referenced by Exams or Timetable Slots
- **Steps**:
  1. Attempt `DELETE /api/admin/terms/:id` for a term linked to rows in `exams` or `timetable_slots`.
- **Expected Result**:
  - Backend blocks deletion and returns `409 Conflict` (`"Cannot delete term because it is referenced by existing exams or timetable slots."`).

### NEG-08: Unauthorized Role / Unauthenticated Access
- **Steps**:
  1. Call `POST`, `PUT`, or `DELETE /api/admin/terms` without a Bearer token, or with a `student`/`parent`/`teacher` role.
- **Expected Result**:
  - Rejected with `401 Unauthorized` or `403 Forbidden`.

---

## 4. Field-Level Validation Matrix

| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Academic Year** (`academic_year_id`) | Select dropdown | Yes | Valid UUID belonging to current tenant; deduplicated by year name in UI. | `400` / `404` if missing or not found |
| **Term ID** (`term_code`) | Text (`e.g. T1`) | Yes (Create) / Read-only or Unique (Edit) | Trimmed string (`VARCHAR(50)`). Unique per `academic_year_id`. | Toast / `409 Conflict` |
| **Term Name** (`name`) | Text (`e.g. Term 1`) | Yes | Non-empty trimmed string (`VARCHAR(100)`). Case-insensitive unique per `academic_year_id`. | Toast / `400` / `409 Conflict` |
| **Sequence** (`sequence`) | Number (`e.g. 1`) | Yes | Positive integer (`>= 1`). Controls sort order. | Defaults to `1` if omitted; must be `>= 1` |
| **Start Date** (`start_date`) | Date (`YYYY-MM-DD`) | Yes | Valid date; `<= endDate`; within parent Academic Year dates. | Toast / `400 Bad Request` |
| **End Date** (`end_date`) | Date (`YYYY-MM-DD`) | Yes | Valid date; `>= startDate`; within parent Academic Year dates. | Toast / `400 Bad Request` |
| **Status** (`status`) | Select (`Active`, `Closed`, `Upcoming`) | Yes | Enum: `Active`, `Closed`, `Upcoming`. | `400 Bad Request` |
| **Mark as Current** (`is_current`) | Toggle | No (default `false`) | Only one term can be `is_current = true` per `academic_year_id`. | Backend resets others to `false` |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Terms ↔ Academic Years (`/admin/academic-years`)
- Switching or selecting an Academic Year updates the Terms list and term count on `/admin/academic-years`.
- Deleting a `Draft` Academic Year cascades to delete its `terms` (`ON DELETE CASCADE`).

### LNK-02: Terms ↔ Exams (`exams.term_id`)
- Exams link to `terms(id)` ([exams.js](file:///c:/Users/srini/school-management/school-backend/src/routes/exams.js)).
- Terms referenced by exams cannot be deleted (`409 Conflict`).

### LNK-03: Terms ↔ Timetable (`timetable_slots.term_id`)
- Timetable slots reference `terms(id)`.
- Terms referenced by timetable slots cannot be deleted (`409 Conflict`).

### LNK-04: Terms ↔ Audit Log (`/admin/audit`)
- Creating, updating, and deleting a Term records `CREATE`, `UPDATE`, and `DELETE` audit entries (`entityType: 'Term'`).

---

## 6. Current Codebase Gaps (To Implement After Confirmation)

1. **[TermsList.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/TermsList.tsx)**:
   - Displays `term.id` (UUID) instead of `term.termCode || term.id`.
   - **Edit** button navigates to `/admin/terms/edit` without passing `?id=${term.id}` or `state`.
   - Missing **Academic Year** selector dropdown on the Terms list page and missing **Delete** action + confirmation modal.
2. **[EditTerm.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/EditTerm.tsx)**:
   - Uses hardcoded `defaultValue` placeholders (`T2`, `Term 2`, `2025-05-01`) and `<option>Inactive</option>` instead of loading the selected term by `id` and saving via `updateTerm(...)`.
3. **[academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts)**:
   - Add `termCode?: string` to `Term` interface and map `t.term_code` in `fetchAcademicData`.
4. **[schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)**:
   - Add duplicate `name` / `term_code` per `academic_year_id` check (`409`), parent Academic Year date-range check (`400`), `sequence >= 1` validation, and `DELETE /terms/:id` reference guard (`exams` / `timetable_slots` → `409`).
