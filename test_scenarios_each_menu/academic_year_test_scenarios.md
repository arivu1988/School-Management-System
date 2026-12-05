# Academic Year Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Academic Year** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`academic_years` table).

---

## 1. Module Reference & Lifecycle State Machine

- **UI Routes**:
  - List: `/admin/academic-years` ([AcademicYears.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/AcademicYears.tsx))
  - Create: `/admin/academic-years/new` ([NewAcademicYear.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/academic-years/NewAcademicYear.tsx))
  - Edit / View: `/admin/academic-years/edit?id=<uuid>` ([EditAcademicYear.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/academic-years/EditAcademicYear.tsx))
- **API Endpoints** ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)):
  - `GET /api/admin/academic-years`
  - `GET /api/admin/academic-years/:id`
  - `POST /api/admin/academic-years`
  - `PUT /api/admin/academic-years/:id`
  - `PATCH /api/admin/academic-years/:id`
  - `DELETE /api/admin/academic-years/:id`
- **Lifecycle Pipeline**:
  `Draft` → `Active` → `Closing` → `Archived`

---

## 2. Positive Scenarios

### POS-01: List Academic Years & Auto-Provisioning for New Tenant
- **Precondition**: Authenticated as `super_admin`, `school_admin`, or `admin` with a valid `X-Tenant-ID`.
- **Steps**:
  1. Navigate to `/admin/academic-years`.
  2. Frontend calls `fetchAcademicData()` → `GET /api/admin/academic-years`.
  3. If the tenant has 0 rows in `academic_years`, backend auto-inserts default year (`AY2627`, `2026-2027`, `2026-06-01` to `2027-05-31`, `is_current: true`, `status: 'Active'`, `term_pattern: 'Annual'`).
- **Expected Result**:
  - HTTP `200 OK` with `{ success: true, data: [...] }`.
  - Table displays `academic_code` (or `id` if `academic_code` is null), Year Name, `CURRENT` badge if `is_current` is true, Term Pattern, Start Date, End Date, Terms count, Status pill, and Actions menu.

### POS-02: Create Academic Year with `Semester` Pattern & Holidays
- **Precondition**: User is on `/admin/academic-years/new`.
- **Steps**:
  1. Enter **Academic ID**: `AY2728`.
  2. Enter **Year Name**: `2027-2028`.
  3. Select **Start Date**: `2027-06-01` and **End Date**: `2028-05-31`.
  4. Keep **Mark as Current** toggled `OFF`.
  5. Select **Term Pattern**: `Semester`.
  6. Under **Holidays & Non-Working Days**, pick Date `2028-01-26`, Name `Republic Day`, and click **+ Add**.
  7. Click **Save as Draft**.
- **Expected Result**:
  - `POST /api/admin/academic-years` sends `{ academicCode: "AY2728", name: "2027-2028", startDate: "2027-06-01", endDate: "2028-05-31", isCurrent: false, status: "Draft", termPattern: "Semester", holidays: [...] }`.
  - HTTP `201 Created` returned with the saved record.
  - Store auto-generates 2 terms (`Semester 1`, `Semester 2`).
  - Toast displays `"Academic Year created as Draft with auto-generated terms"` and navigates to `/admin/academic-years`.
  - Table shows `AY2728` in the ID column and `Semester` in Term Pattern.

### POS-03: Create Academic Year with `Annual`, `Trimester`, and `Custom` Patterns
- **Steps**:
  1. Repeat **POS-02** selecting `Annual` → creates 1 term (`Full Year`).
  2. Repeat **POS-02** selecting `Trimester` → creates 3 terms (`Term 1`, `Term 2`, `Term 3`).
  3. Repeat **POS-02** selecting `Custom` → creates 0 auto-generated terms so admin can add custom terms manually.
- **Expected Result**:
  - `term_pattern` is persisted in PostgreSQL and displayed in the list and edit views.

### POS-04: Create Academic Year Marked as Current (`isCurrent: true`)
- **Steps**:
  1. On `/admin/academic-years/new`, fill required fields with a unique Year Name.
  2. Toggle **Mark as Current** to `ON`.
  3. Click **Save as Draft**.
- **Expected Result**:
  - Backend resets `is_current = FALSE` for all other academic years of the same tenant, then inserts the new year with `is_current = TRUE`.
  - Only one academic year has the `CURRENT` badge in the UI.

### POS-05: Edit Academic Year Details (Academic ID Disabled)
- **Precondition**: Academic Year status is `Draft`, `Active`, or `Closing` (not `Archived`).
- **Steps**:
  1. On `/admin/academic-years`, click the `⋮` Actions menu → **Edit**.
  2. Verify the **Academic ID** field is disabled (`cursor-not-allowed`, greyed out) and cannot be modified.
  3. Update **Academic Year Name**, **Start Date**, **End Date**, **Term Pattern**, or add/remove **Holidays**.
  4. Click **Save Changes**.
- **Expected Result**:
  - `PUT /api/admin/academic-years/:id` returns `200 OK` with updated data.
  - Toast displays `"Academic Year updated successfully"` and redirects to `/admin/academic-years`.

### POS-06: View Archived Academic Year (Read-Only Mode)
- **Precondition**: An Academic Year has status `Archived`.
- **Steps**:
  1. On `/admin/academic-years`, click `⋮` Actions menu → **View**.
- **Expected Result**:
  - Navigates to `/admin/academic-years/edit?id=<uuid>` with `state.mode === 'view'`.
  - Page title shows `View Academic Year`.
  - All inputs, Term Pattern cards, and Holiday controls are read-only; **Save Changes** button is hidden and **Back** button is shown.

### POS-07: Lifecycle State Transitions (`Draft → Active → Closing → Archived`)
- **Steps**:
  1. On `/admin/academic-years`, open `⋮` Actions menu for a `Draft` year → click **Activate** → confirm in modal.
  2. Open `⋮` Actions menu for an `Active` year → click **Begin Closing** → confirm in modal.
  3. Open `⋮` Actions menu for a `Closing` year → click **Archive** → confirm in modal.
- **Expected Result**:
  - `PUT /api/admin/academic-years/:id` updates `status` (and sets `is_current = true` when transitioning to `Active`, or `is_current = false` when `Archived`).
  - Year Lifecycle Pipeline counters at the top update dynamically.

### POS-08: Delete a `Draft` Academic Year
- **Precondition**: Academic Year has status `Draft`.
- **Steps**:
  1. Open `⋮` Actions menu → click **Delete Draft**.
  2. Confirm deletion in the confirmation modal.
- **Expected Result**:
  - `DELETE /api/admin/academic-years/:id` returns `200 OK`.
  - Row is removed from the table and `Draft` pipeline count decreases by 1.

### POS-09: Search, Filter by Pipeline/Status, Sort, and Paginate
- **Steps**:
  1. Type a year name or `academicCode` into **Search year...**.
  2. Click a pipeline card (`Draft`, `Active`, `Closing`, `Archived`) or use the **All Status** dropdown.
  3. Click column headers (`ID`, `Year Name`, `Term Pattern`, `Start`, `End`, `Terms`, `Status`) to toggle ascending/descending sort.
  4. When >10 rows exist, navigate using pagination buttons.
- **Expected Result**:
  - Table updates immediately with matching, sorted, paginated results (`ROWS_PER_PAGE = 10`).

---

## 3. Negative Scenarios

### NEG-01: Create Academic Year with Duplicate Year Name
- **Steps**:
  1. On `/admin/academic-years/new`, enter an **Academic ID** (e.g. `AY9999`) and a **Year Name** that already exists (e.g. `2026-2027` or `2026-2027 ` with trailing space/different case).
  2. Fill valid Start/End dates and click **Save as Draft**.
- **Expected Result**:
  - Frontend blocks submission and shows `toast.error('An academic year with this name already exists')`.
  - If called directly via API (`POST /api/admin/academic-years`), backend checks `LOWER(TRIM(name))` per tenant and returns `409 Conflict` with `{ success: false, message: "An academic year with this name already exists." }`.

### NEG-02: Edit Academic Year to a Duplicate Year Name
- **Steps**:
  1. On `/admin/academic-years/edit`, change **Academic Year Name** to match another existing academic year's name.
  2. Click **Save Changes**.
- **Expected Result**:
  - Frontend shows `toast.error('An academic year with this name already exists')`.
  - Backend `PUT`/`PATCH` returns `409 Conflict`.

### NEG-03: Missing Required Fields on Create or Edit
- **Steps**:
  1. Leave **Academic ID**, **Year Name**, **Start Date**, or **End Date** empty and click **Save as Draft** (or clear **Year Name**/dates on Edit and click **Save Changes**).
- **Expected Result**:
  - Frontend displays error toast (`Please fill all required fields` / `Academic Year name is required` / `Start date and End date are required`).
  - Direct API `POST`/`PUT` without `name` returns `400 Bad Request` (`"Academic year name required."`).

### NEG-04: Start Date Later Than End Date
- **Steps**:
  1. Set **Start Date** = `2027-12-31` and **End Date** = `2027-01-01`.
  2. Click **Save as Draft** (or **Save Changes**).
- **Expected Result**:
  - Frontend blocks save and displays `toast.error('Start date cannot be after End date')`.

### NEG-05: Attempt to Edit `Academic ID` on Edit Screen
- **Steps**:
  1. Open any academic year in Edit mode (`/admin/academic-years/edit?id=...`).
  2. Try to type into the **Academic ID** input.
- **Expected Result**:
  - Field is `disabled` and cannot be edited.

### NEG-06: Attempt to Delete Non-Draft Academic Year
- **Steps**:
  1. Open `⋮` Actions menu for an `Active`, `Closing`, or `Archived` year.
- **Expected Result**:
  - **Delete Draft** option is not available for non-Draft years.

### NEG-07: Non-Existent or Cross-Tenant Academic Year ID
- **Steps**:
  1. Send `GET`, `PUT`, `PATCH`, or `DELETE` to `/api/admin/academic-years/<non-existent-uuid>` or an ID belonging to a different tenant.
- **Expected Result**:
  - Backend returns `404 Not Found` (`"Academic year not found."`).

### NEG-08: Unauthenticated or Unauthorized Role Access
- **Steps**:
  1. Call `/api/admin/academic-years` without a Bearer token, or with a `student`/`parent`/`teacher` role token.
- **Expected Result**:
  - `verifyToken` / `requireRole("super_admin", "school_admin", "admin")` rejects the request with `401 Unauthorized` or `403 Forbidden`.

---

## 4. Field-Level Validation Matrix

| Field | UI Input Type | Required | Rules & Constraints | Error Behavior |
|---|---|---|---|---|
| **Academic ID** (`academic_code`) | Text (`e.g. AY2728`) | Yes (Create) / Disabled (Edit) | Trimmed string (`VARCHAR(50)`). Read-only on Edit. | Toast: `Please fill all required fields` |
| **Year Name** (`name`) | Text (`e.g. 2027-2028`) | Yes | Non-empty trimmed string (`VARCHAR(100)`). Case-insensitive unique per tenant. | Toast: `An academic year with this name already exists` / API `409` |
| **Start Date** (`start_date`) | Date (`YYYY-MM-DD`) | Yes | Valid date; must be `<= endDate`. | Toast: `Start date cannot be after End date` |
| **End Date** (`end_date`) | Date (`YYYY-MM-DD`) | Yes | Valid date; must be `>= startDate`. | Toast: `Start date cannot be after End date` |
| **Status** (`status`) | Read-only `Draft` (Create) / Select (Edit) | Yes | Enum: `Draft`, `Active`, `Closing`, `Archived`. | Lifecycle transitions enforced in UI |
| **Mark as Current** (`is_current`) | Toggle | No (default `false`) | Setting `true` automatically sets `is_current = false` on all other years for the tenant. | Single active year enforced by backend |
| **Term Pattern** (`term_pattern`) | Card Selector | No (default `Annual`) | Enum: `Annual`, `Semester`, `Trimester`, `Custom`. | Falls back to `Annual` if omitted |
| **Holidays** (`holidays`) | Date + Name list | No (default `[]`) | Array of `{ id, date, name, type }`, stored as `JSONB`. Both date and name required to click `+ Add`. | Empty items ignored on `+ Add` and normalized on backend |

---

## 5. Linkable (Cross-Module) Scenarios

### LNK-01: Academic Year → Terms (`/admin/terms` & `/admin/terms/new`)
- **Linkage**:
  - Creating an Academic Year with `Annual`, `Semester`, or `Trimester` auto-generates corresponding terms in `academicStore` linked via `academicYearId`.
  - Clicking **Terms** in an Academic Year's `⋮` Actions menu navigates to `/admin/terms`.
  - In **Add Term** ([NewTerm.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/NewTerm.tsx)) and **Edit Term** ([EditTerm.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/terms/EditTerm.tsx)), the **Academic Year** dropdown dynamically lists deduplicated academic year names from `/api/admin/academic-years`.
  - On `/admin/academic-years`, the **Terms** column displays the count of terms linked to each academic year.

### LNK-02: Academic Year → Exams (`exams.academic_year_id`)
- **Linkage**:
  - Exams reference `academic_years(id)` via `academic_year_id` ([exams.js](file:///c:/Users/srini/school-management/school-backend/src/routes/exams.js)).
  - Deleting an academic year referenced by exams or timetable slots is guarded by DB foreign keys (only `Draft` years with no downstream usage should be deleted).

### LNK-03: Academic Year → Class Year Offerings, Timetable & Enrollment
- **Linkage**:
  - `class_year_offerings`, `timetable_slots`, and student `enrollments` scope data to the active/selected Academic Year (`selectedYearId` in `academicStore`).
  - Changing the current Academic Year (`isCurrent = true` or transitioning a new year to `Active`) updates the default `selectedYearId` across School Admin modules.

### LNK-04: Academic Year → Audit Log (`/admin/audit`)
- **Linkage**:
  - Creating, updating, transitioning state (`StateChange`), and deleting a Draft academic year record entries in `auditLog` (`entity: 'AcademicYear'`, `entityId`, `action`, `oldValue`/`newValue`, `user`).
