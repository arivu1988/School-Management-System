# Promotion Engine Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, **Database Integrity Scenarios**, and **Linkable (Cross-Module) Scenarios** for the **Promotion Engine** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`student_enrollments`, `students`).

> [!NOTE]
> **Implementation status — remediated (v1.1).** The Promotion Engine now persists decisions end-to-end:
> - The roster is read from `GET /api/admin/enrollment` and filtered to `status === 'Active'` for `selectedYearId` ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L592-L606)).
> - **Promoted** → `POST /api/admin/enrollment/bulk` via `bulkPromote`; the server returns `{ promoted, skipped, skippedDetails }` and the UI reports those counts ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js)).
> - **Retained** → `PUT /api/admin/enrollment/:id` marks the current row `Retained` **and** creates an `Active` repeat-year enrollment in the next year.
> - **Graduated / TransferredOut** → `PUT /api/admin/enrollment/:id` with status, exit date, certificate number, destination, and reason.
> - Every decision is written to `promotion_records` ([026_promotion_records.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/026_promotion_records.sql)) and mirrored into `audit_logs`.
> - The target year is chosen chronologically (earliest non-archived year starting after the current year ends), and class advancement is enforced server-side (`class_masters.sequence + 1`) unless the admin override is enabled.
> - The legacy `POST /api/admin/promotion` endpoint remains **deprecated**; it is now tenant-scoped, UUID-validated, transactional, and audited.
>
> Scenario tags used below:
> - **[Implemented]** — current code satisfies the expected result.
> - **[Gap]** — historical tag kept for cross-references; **no scenario remains in this state** after v1.1. See the Resolution Log in Section 8.
> - **[Baseline]** — regression check that must keep passing; implementation is incidental.

---

## 1. Module Reference & Promotion Lifecycle

### 1.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Route | `/admin/promotion` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L218)) |
| Sidebar | `School Admin → Promotion` for `super_admin` ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L128)) and the school-admin persona ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L247)) |
| Component | `PromotionEngine` ([PromotionEngine.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx)) |
| Store | `useAcademicStore` ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts)) |
| Data load | `fetchAcademicData()` on mount ([PromotionEngine.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx#L72)) |
| Year scope | `selectedYearId` from Zustand; roster, filter options, and title all derive from it |
| Page size | `ROWS_PER_PAGE = 10` ([PromotionEngine.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx#L13)) |
| Route guard | `RoleGate requiredRoles={['super_admin','school_admin','admin']}` around `/admin/promotion` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx)) |

### 1.2 Data Sources & Derived Selectors

| Selector | Source | Rule |
|---|---|---|
| `activeEnrollments` | `enrollments` | `academicYearId === selectedYearId && status === 'Active'`, then section filter, then sort ([L93-L112](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx#L93-L112)) |
| `yearOfferings` | `classYearOfferings` | `academicYearId === selectedYearId` |
| `yearSections` | `sections` | Section belongs to a current-year offering |
| `activeDecisions` | `decisions` ∩ `activeEnrollments` | Only decisions for visible `Active` rows of the selected year are executable |
| `nextYear` | `academicYears` | **Earliest** non-`Archived` year with `start_date > currentYear.end_date` (`nextYearCandidates`); `Archived` years are excluded |
| `nextYearOfferings` | `classYearOfferings` | All offerings of `nextYear` |
| `eligiblePromotionTargets` | `nextYearOfferings` + `classMasters` | Restricted to `sequence === source.sequence + 1`, or all offerings when `allowSequenceOverride` is checked |
| `retentionOfferings` / `retentionSections` | `nextYearOfferings` / `sections` | Same class as the student, next year only |
| Summary counts | `activeDecisions` | Counts only decisions belonging to the visible active roster |

### 1.3 Store Contract

| Action | Signature | HTTP call |
|---|---|---|
| `bulkPromote` | `(enrollmentIds, targetOfferingId, targetSectionId, options?) => Promise<PromotionResult>` | `POST /api/admin/enrollment/bulk` (returns `{ promoted, skipped, skippedDetails }`) |
| `updateEnrollment` | `(id, { status, rollNumber, exitDate, sectionId, reason, certificateNo, destinationSchool, effectiveDate, targetAcademicYearId, … }) => Promise<Enrollment \| null>` | `PUT /api/admin/enrollment/:id` |
| `fetchAcademicData` | `() => Promise<void>` | 16 parallel reads incl. `GET /api/admin/enrollment` |
| `getEnrollmentsBySection` | `(sectionId) => Enrollment[]` | Local selector |

`Enrollment` shape used by the page ([academicStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/store/academicStore.ts#L121-L132)):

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

`DecisionDetail` (in-memory only, [PromotionEngine.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx#L18-L35)):

```ts
interface DecisionDetail {
  action: 'Promoted' | 'Retained' | 'Graduated' | 'TransferredOut';
  targetOfferingId?: string;   // Promoted
  targetSectionId?: string;    // Promoted
  effectiveDate?: string;      // Promoted (collected, never sent)
  retainReason?: string;       // Retained (collected, never sent)
  retainSectionId?: string;    // Retained (sent as sectionId)
  retainDate?: string;         // Retained (collected, never sent)
  graduationDate?: string;     // Graduated (sent as exitDate)
  certificateNo?: string;      // Graduated (collected, never sent)
  destinationSchool?: string;  // TransferredOut (collected, never sent)
  transferDate?: string;       // TransferredOut (sent as exitDate)
  transferReason?: string;     // TransferredOut (collected, never sent)
}
```

### 1.4 API Surface

| Method | Endpoint | Used by page | Purpose |
|---|---|---|---|
| `GET` | `/api/admin/enrollment?limit=1000` | Yes | Roster source (`{ success, data, enrollments, count, page, limit, totalPages }`) |
| `POST` | `/api/admin/enrollment/bulk` | Yes | Promotes: inserts `Active` row in target year, marks source row `Promoted` ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2986-L3105)) |
| `PUT` | `/api/admin/enrollment/:id` | Yes | Retain / graduate / transfer-out status + exit date ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2750-L2891)) |
| `POST` | `/api/admin/enrollment/:id/transfer` | No | Section transfer within the same year |
| `POST` | `/api/admin/promotion` | **No** | Legacy promote-to-class endpoint ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L3107-L3136)) |
| `GET` | `/api/admin/academic-years` | Yes | Drives `nextYear` (Draft) selection |
| `GET` | `/api/admin/class-year-offerings` | Yes | Target class options |
| `GET` | `/api/admin/sections` | Yes | Target section options + capacity display |

### 1.5 Database Tables

`student_enrollments` ([004_students.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/004_students.sql#L33-L42) + [024_enrollment_lifecycle.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/024_enrollment_lifecycle.sql)):

| Column | Type | Constraint |
|---|---|---|
| `id` | `UUID PK` | `uuid_generate_v4()` |
| `tenant_id` | `UUID` | FK → `tenants(id)` |
| `student_id` | `UUID` | FK → `students(id) ON DELETE CASCADE` |
| `class_offering_id` | `UUID` | FK → `class_year_offerings(id)` |
| `academic_year_id` | `UUID` | FK → `academic_years(id)` |
| `roll_number` | `VARCHAR(20)` | Optional; per-year/section uniqueness enforced in API |
| `status` | `VARCHAR(20)` | `NOT NULL DEFAULT 'Active'`, CHECK over 6 values |
| `enroll_date` | `DATE` | `NOT NULL DEFAULT CURRENT_DATE` |
| `exit_date` | `DATE` | `NULL`; CHECK `exit_date >= enroll_date` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| — | — | **`UNIQUE(student_id, academic_year_id)`** |

`students` promotion-relevant columns ([017_schema_alignment.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/017_schema_alignment.sql)): `class_id`, `section_id`, `class_name`, `section`, `roll_number`, `status` (`active|transferred|graduated|withdrawn`).

`class_year_offerings` ([022_class_year_offerings_fields.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/022_class_year_offerings_fields.sql)): `academic_year_id`, `class_master_id`, `stream`, `is_active`; unique `(tenant_id, academic_year_id, class_master_id, lower(trim(stream)))`.

`academic_years` ([018](file:///c:/Users/srini/school-management/school-backend/db/migrations/018_academic_years.sql)/[019](file:///c:/Users/srini/school-management/school-backend/db/migrations/019_academic_years_fields.sql)): `status ∈ {Draft, Active, Closing, Archived}`, `is_current`.

### 1.6 Promotion Decision Lifecycle

```
                         ┌──────────────────────┐
   Active enrollment ───▶│  Decision selected   │
   (selected year)       │  (in-memory only)    │
                         └──────────┬───────────┘
                                    │ Execute
        ┌───────────────┬───────────┼────────────────────┐
        ▼               ▼           ▼                    ▼
   ┌──────────┐   ┌───────────┐ ┌───────────┐   ┌──────────────────┐
   │ Promoted │   │ Retained  │ │ Graduated │   │ TransferredOut   │
   └────┬─────┘   └─────┬─────┘ └─────┬─────┘   └────────┬─────────┘
        │               │             │                  │
  old row → Promoted    │       old row → Graduated  old row → TransferredOut
  new row → Active      │       exit_date = date     exit_date = date
  in NEXT year          ▼
                  old row → Retained
                  (no successor row)
```

Rules the UI *intends*:
- Only `Active` rows for the selected year are promotable.
- `Promoted` requires target class **and** target section in the next year.
- `Retained` requires a reason; section is optional.
- `Graduated` requires a date; certificate number optional.
- `TransferredOut` requires a destination school and a date; reason optional.
- Every action is irreversible (stated in the UI banner and confirm modal).

### 1.7 Execution Model

`handleExecute` ([L188-L231](file:///c:/Users/srini/school-management/school-frontend/src/features/admin/components/promotion/PromotionEngine.tsx#L188-L231)):

1. Iterates **all** `decisions` (not just visible rows).
2. Builds one promise per decision: `bulkPromote([id], ...)` for Promoted, `updateEnrollment(...)` otherwise.
3. `Promise.allSettled` — no transaction across students.
4. Counts rejections; toasts success or a partial-failure error using **local** summary counts.
5. Clears `decisions` and closes the modal regardless of failures.

### 1.8 Roles & Permissions

| Operation | Allowed roles |
|---|---|
| View page/roster | Any authenticated user (no route guard); `GET /enrollment` allows `super_admin, school_admin, admin, teacher` |
| Execute promotion run | `super_admin`, `school_admin`, `admin` — enforced by `requireRole` on `POST /enrollment/bulk` and `PUT /enrollment/:id` |
| Denied | `teacher` writes (403), `student`, `parent`, unauthenticated callers |

All requests must carry a Bearer token and tenant context (`X-Tenant-ID`); every query is scoped by `tenant_id`.

---

## 2. Positive Scenarios

### POS-01: Load the Promotion Roster for the Selected Academic Year **[Implemented]**
- **Precondition**: Authenticated `school_admin`; tenant has `Active` enrollments in `selectedYearId`; at least one `Draft` year exists.
- **Steps**:
  1. Navigate to `/admin/promotion`.
  2. Wait for `fetchAcademicData()` to settle.
- **Expected Result**:
  - Table renders `Roll #`, `Student`, `Current Section`, `Class`, `Decision`, `Details`.
  - Only `status === 'Active'` rows for `selectedYearId` appear.
  - Page heading reads `Promotion Engine — <year name>`.
  - Row count equals `Showing 1 to N of N results`.

### POS-02: Header and Warning Banner Render **[Implemented]**
- **Steps**: Open the page with a valid selected year.
- **Expected Result**:
  - Breadcrumb `School Admin / Promotion Engine` is present and `School Admin` links to `/admin/academic-years`.
  - Amber `High-Risk Operation` banner states promotion is irreversible.
  - Subtitle explains the click-action → fill-details → execute flow.

### POS-03: Summary Cards Track Decisions Live **[Implemented]**
- **Steps**:
  1. Note the five cards: `Total`, `Promote`, `Retain`, `Graduate`, `Decided`.
  2. Assign decisions to students.
  3. Clear one decision.
- **Expected Result**:
  - `Total` = count of active rows for the selected year (unaffected by filters).
  - Each action card increments by 1 and decrements on clear.
  - `Decided` displays `n/Total` and matches the number of distinct decided enrollments.

### POS-04: Section Filter Scopes Roster and Pagination **[Implemented]**
- **Precondition**: Two sections with active enrollments.
- **Steps**:
  1. Open the `All Sections` dropdown.
  2. Select section `A`.
  3. Re-open and select `All Sections`.
- **Expected Result**:
  - Only students in section `A` render; count and pagination recalculate.
  - `currentPage` resets to `1` on every filter change.
  - Dropdown lists only sections belonging to the **selected year's** offerings.
  - Selecting `All Sections` restores the full roster.

### POS-05: Sort by Every Column, Ascending and Descending **[Implemented]**
- **Steps**: Click `Roll #`, `Student`, `Current Section`, `Class`, `Decision` twice each.
- **Expected Result**:
  - First click sorts ascending, second descending; the active header's arrow highlights amber.
  - Sorting is stable across pages and resets `currentPage` to `1`.
  - Students without a roll number sort as empty strings, not as errors.

### POS-06: Paginate More Than 10 Enrollments **[Implemented]**
- **Precondition**: ≥ 23 active enrollments in the selected year.
- **Steps**: Use `Next`, `Previous`, then click page `3`, then `1`.
- **Expected Result**:
  - Exactly 10 rows per page, last page shows the remainder.
  - `Previous` is disabled on page 1; `Next` is disabled on the last page.
  - `Showing X to Y of Z` matches the visible slice.
  - Ellipsis pagination renders correctly when `totalPages > 7`.

### POS-07: Open the Promoted Panel and See the Target Year **[Implemented]**
- **Precondition**: A next academic year (non-`Archived`) exists with at least one offering.
- **Steps**: Click the blue `Promoted` button on a student.
- **Expected Result**:
  - Side panel slides in with the student's name, roll, class, and section.
  - `Target Academic Year` is read-only and shows `"<year> (Draft)"` (or the actual status if the next year is not Draft).
  - `Target Class` lists only next-year offerings adjacent to the student's current class; an `Allow a non-adjacent class (admin override)` checkbox unlocks the rest.
  - `Target Section` is disabled until a class is chosen; options show `(enrolled/capacity)`.

### POS-08: Promote a Student — Happy Path **[Implemented]**
- **Precondition**: Current year has offering `Grade 5`; next year has `Grade 6` with section `A` below capacity.
- **Steps**:
  1. Click `Promoted` for the student.
  2. Select `Grade 6`, then section `A`.
  3. Confirm the decision.
  4. Click `Execute Promotion Run (1 student)` → `Execute Now`.
- **Expected Result**:
  - `Promotion Preview` shows `Grade 5 › <sec>` → `Grade 6 › A` in `<next year>`.
  - `Details` column shows `Grade 6 (…) › A`; summary `Promote = 1`.
  - After execution: success toast `Promotion run complete: 1 promoted` (the count comes from the server's `promoted` value).
  - Old enrollment row becomes `Promoted` with `exit_date = effective date`; a `promotion_records` row and audit entry are written.
  - A new `Active` enrollment row exists for the target year, offering, and section with `enroll_date = effective date`.
  - `students.class_id/section_id/class_name/section` point at the new class/section and `roll_number` is cleared.
  - The student disappears from the current year's Promotion roster.

### POS-09: Retain a Student with a Reason **[Implemented]**
- **Steps**:
  1. Click `Retained`, choose `Failed examinations`, optionally pick a **next-year** section, confirm.
  2. Execute.
- **Expected Result**:
  - Retention preview names the class, the next year, and quotes the reason.
  - Execution sends `PUT /enrollment/:id` with `status: 'Retained'`, `reason`, `effectiveDate`, `sectionId`, and `targetAcademicYearId`.
  - Row status becomes `Retained`, `exit_date` is set, and the student leaves the active roster.
  - An `Active` successor enrollment is created in the next year for the same class (and chosen section), so the student is present in the repeat-year roster.
  - `promotion_records` stores the reason, effective date, target year/offering/section; the audit entry includes `successor_enrollment_id`.
  - Summary `Retain` and the confirm modal reflect the count.

### POS-10: Graduate a Student with Date and Certificate **[Implemented]**
- **Steps**:
  1. Click `Graduated`, pick a graduation date, enter `CERT-2026-001`, confirm.
  2. Execute.
- **Expected Result**:
  - Preview shows the class, date, and certificate number.
  - Row becomes `Graduated` with `exit_date = graduation date`.
  - `Graduated` count appears in the confirm modal and summary card.
  - `promotion_records.certificate_no` and `effective_date` retain the certificate number and graduation date.

### POS-11: Transfer a Student Out **[Implemented]**
- **Steps**:
  1. Click `TransferredOut`, enter destination `St. Mary's Academy`, pick a date, choose `Family relocation`, confirm.
  2. Execute.
- **Expected Result**:
  - Preview shows destination, date, and reason.
  - Row becomes `TransferredOut` with `exit_date = transfer date`.
  - `Transferred` count appears in summary and confirm modal.
  - `promotion_records.destination_school` and `.reason` persist the destination and transfer reason.

### POS-12: Toggle a Decision Off and Clear It **[Implemented]**
- **Steps**:
  1. Set `Promoted` for a student.
  2. Click the same `Promoted` button again.
  3. Set `Retained`, then click the inline `X`.
- **Expected Result**:
  - Clicking the active action a second time removes the decision without opening the panel.
  - `X` clears the decision and restores the neutral row style.
  - Summary cards and `Decided` decrement accordingly; `Execute` disables at zero.

### POS-13: Edit an Existing Decision from the Details Column **[Implemented]**
- **Steps**: Set `Promoted`, then click the `Details` cell.
- **Expected Result**:
  - The same panel reopens with the previously chosen action.
  - Choosing a different action button replaces the decision type after confirmation.
  - Changing target class clears the previously selected target section.

### POS-14: Previews Match the Selected Details **[Implemented]**
- **Steps**: Fill each panel's fields one at a time.
- **Expected Result**:
  - Preview sections appear only when their trigger fields are present (target class + section, reason, date, destination).
  - Preview text uses the student's **current** class/section and the selected target values.
  - No preview renders stale values after switching action type.

### POS-15: Confirmation Modal Breakdown **[Implemented]**
- **Precondition**: Decisions across all four action types.
- **Steps**: Click `Execute Promotion Run`.
- **Expected Result**:
  - Modal lists only actions with `count > 0`, each with its icon/colour and `N student(s)`.
  - Red irreversible warning is present.
  - `Cancel` closes without mutating; `Execute Now` runs the batch.

### POS-16: Execute a Mixed Batch **[Implemented]**
- **Precondition**: Four active students; one decision of each type.
- **Steps**: Assign all four, execute, confirm.
- **Expected Result**:
  - Four requests are issued; all settle independently (one `bulk` call per promotion, one `PUT` per other action).
  - Success toast enumerates `1 promoted, 1 retained, 1 graduated, 1 transferred` from server results.
  - Successful decisions are removed from `decisions`, summary action cards return to `0`, and `Decided` reflects only any failed rows.
  - Roster refreshes with the processed students removed from the current year.
  - `Execute` is disabled while `isExecuting` is true.

### POS-17: Empty State **[Implemented]**
- **Precondition**: No active enrollments for the selected year.
- **Steps**: Open the page.
- **Expected Result**:
  - Table body shows `No active enrollments found for this year.`
  - Pagination footer shows `Showing 0 to 0 of 0 results`.
  - `Execute Promotion Run (0 students)` is disabled.

### POS-18: Students Without a Roll Number Render Gracefully **[Implemented]**
- **Steps**: Include an active student with `roll_number = NULL`.
- **Expected Result**: The `Roll #` cell shows `—`; sorting, filtering, and promotion all still work.

### POS-19: Draft Year Missing Is Announced in the Panel **[Implemented]**
- **Precondition**: No usable next academic year (`Draft` or otherwise).
- **Steps**: Open the page, then click `Promoted`.
- **Expected Result**:
  - A red page-level banner reads `No next academic year available` and tells the operator to create the next year with offerings/sections.
  - `Target Academic Year` shows `No next year found`.
  - `Target Class` has no options, so the decision cannot be confirmed (`No next academic year is available for promotion`).

---

## 3. Negative Scenarios

### NEG-01: Execute With Zero Decisions **[Implemented]**
- **Steps**: Load a roster and click `Execute Promotion Run`.
- **Expected Result**:
  - Button is disabled when `Decided = 0`.
  - If forced (e.g. stale state), a `No decisions made yet` error toast appears and no request is sent.

### NEG-02: No Draft / Next Academic Year **[Implemented]**
- **Precondition**: Only `Active` and `Archived` years exist.
- **Steps**: Attempt to promote any student.
- **Expected Result**:
  - Page banner `No next academic year available`; panel shows `No next year found`; class list is empty; confirm blocks with `No next academic year is available for promotion`.
  - No `POST /enrollment/bulk` request is issued.
  - Server-side guard: the bulk handler also rejects a target offering whose year equals the source year or is `Archived`.

### NEG-03: Multiple Draft Years Pick the Wrong Target **[Implemented]**
- **Precondition**: Two `Draft` years (`2027-2028`, `2028-2029`) plus the active year.
- **Steps**: Open the Promoted panel.
- **Expected Result**:
  - The target year is the **chronologically next** year after the selected year: the earliest non-`Archived` year whose `start_date` is after the current year's `end_date` (`nextYearCandidates` in `PromotionEngine.tsx`; `resolveNextAcademicYear` in the backend).
  - A `Multiple draft years detected` banner names the year that will be used; promotion never enters a year that precedes the current one.
  - Server-side: a row whose target year equals the source year is skipped with `Target year matches the current academic year.`

### NEG-04: Promote Without a Target Class **[Implemented]**
- **Steps**: Open Promoted, leave `Target Class` blank, click `Confirm Promoted`.
- **Expected Result**: Error toast `Select a target class and section`; panel stays open; no decision stored.

### NEG-05: Promote Without a Target Section **[Implemented]**
- **Steps**: Choose a class, leave `Target Section` blank, confirm.
- **Expected Result**: Same blocking toast; no decision stored.

### NEG-06: Target Section Belongs to Another Class **[Implemented]**
- **Precondition**: Tamper the request so `targetSectionId` belongs to a different class than `targetOfferingId`.
- **Steps**: Send `POST /enrollment/bulk` with mismatched ids.
- **Expected Result**:
  - Backend rejects with `400 Target section does not belong to the selected offering.` when either `class_master_id` or `class_year_offering_id` disagrees.
  - UI surfaces the server message, not a success toast.
  - The bulk handler now also checks `section.class_year_offering_id === targetOfferingId`, so a section from another offering of the same class is rejected.

### NEG-07: Promote Into the Same Academic Year **[Implemented — silent skip]**
- **Precondition**: Tamper `targetOfferingId` to belong to the **current** year.
- **Steps**: Execute the promotion.
- **Expected Result**:
  - Backend skips the row (`existing.academic_year_id === offering.academic_year_id`) and returns `200 { promoted: 0, skipped: 1, skippedDetails: [{ reason: 'Target year matches the current academic year.' }] }`.
  - No data changes.
  - The UI reports the skip (and keeps the decision for correction) instead of toasting a local success.

### NEG-08: Backwards or Skip-Level Promotion **[Implemented]**
- **Precondition**: Current year `Grade 8`; draft year contains `Grade 1`, `Grade 9`, `Grade 12`.
- **Steps**: Promote a Grade 8 student to `Grade 1`.
- **Expected Result**:
  - The Promoted dropdown only lists next-year classes whose `class_masters.sequence === source.sequence + 1` (an `Allow a non-adjacent class (admin override)` checkbox unlocks the full list).
  - The backend enforces the same rule: a mismatched target is skipped with `Class must advance by one (from Grade 8 to Grade 1); enable the override to allow a different target.` unless `allowSequenceOverride: true` is sent.
  - A demotion therefore succeeds only with an explicit admin override, and the reason is visible in the audit log.

### NEG-09: Target Section at Full Capacity **[Implemented — skip, no error]**
- **Precondition**: Target section capacity 40 with 40 students.
- **Steps**: Promote a student into it.
- **Expected Result**:
  - Backend increments `skipped` and returns `200`; the student's original enrollment is unchanged.
  - The UI reports `0 promoted, 1 skipped` from the server response and keeps the decision for retry.
  - Capacity is year-scoped: `countActiveEnrollmentsForSection` counts `student_enrollments` with `status = 'Active'` for the target year and section, so historical students cannot inflate the number (GAP-07 resolved).

### NEG-10: Retain Without a Reason **[Implemented]**
- **Steps**: Open `Retained`, leave the reason blank, confirm.
- **Expected Result**: Error toast `Select a retention reason`; panel stays open; no decision stored. (The backend also rejects unknown status values.)

### NEG-11: Graduate Without a Date **[Implemented]**
- **Steps**: Clear the graduation date and confirm.
- **Expected Result**: Error toast `Enter graduation date`; no decision stored.
- **Additional check**: `PUT /enrollment/:id` rejects `exitDate` earlier than `enrollDate` with `400 exitDate must be on or after enrollDate.`

### NEG-12: Transfer Out Without a Destination School **[Implemented]**
- **Steps**: Clear destination and confirm.
- **Expected Result**: Error toast `Enter destination school`; no decision stored.

### NEG-13: Transfer/Section Change Into a Full Section **[Implemented]**
- **Precondition**: Retained with a target section at capacity.
- **Steps**: Confirm the retention.
- **Expected Result**:
  - `PUT /enrollment/:id` returns `409 Target section is at full capacity.`
  - The UI surfaces the error and keeps the decision so it can be corrected.
  - For `Retained`, the section dropdown lists **next-year** sections of the same class (`retentionSections`), matching the label and the successor enrollment.

### NEG-14: Student Already Enrolled in the Target Year **[Implemented — skip]**
- **Precondition**: The student already has a `Promoted`/`Active` enrollment for the draft year.
- **Steps**: Run promotion again for the same student/year.
- **Expected Result**:
  - `ON CONFLICT (student_id, academic_year_id)` updates the existing row instead of duplicating it ([L3043-L3054](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L3043-L3054)).
  - The source row is set to `Promoted` again with a fresh `exit_date`.
  - Only one enrollment row exists per `(student_id, academic_year_id)`.

### NEG-15: Stale Decision After Switching Academic Year **[Implemented]**
- **Precondition**: Set decisions in year A, then switch `selectedYearId` to year B.
- **Steps**: Execute without re-deciding.
- **Expected Result**:
  - Decisions for year A are discarded when the year changes (`previousYearRef` effect clears `decisions`, `detailPanel`, `draft`, `sectionFilter`, and resets `currentPage`).
  - `handleExecute` iterates only `activeDecisions` — the intersection of the current decision map with the visible `Active` roster for `selectedYearId` — so year-A students cannot be mutated while viewing year B.
  - Switching years while a detail panel is open also closes the panel, preventing a decision from being saved against the wrong roster.

### NEG-16: Cross-Tenant Identifiers **[Implemented]**
- **Precondition**: Tenant A session; ids belonging to Tenant B.
- **Steps**: Send `POST /enrollment/bulk` and `PUT /enrollment/:id` with Tenant B's `enrollmentIds`, `targetOfferingId`, `targetSectionId`, `id`; send the legacy `POST /promotion` with Tenant B's class/section id.
- **Expected Result**:
  - `fetchEnrollmentRow` / `resolveSectionForEnrollment` / offering SELECT all filter by `req.tenantId`, so rows resolve to `null` → `404` (or `skipped` for bulk).
  - No cross-tenant read or write occurs.
  - The legacy `POST /promotion` now scopes `class_masters` and `sections` by `tenant_id` and validates every supplied id, returning `404 Target class not found.` / `404 Target section not found.` for foreign ids.

### NEG-17: Malformed UUIDs **[Implemented]**
- **Steps**: Send `enrollmentIds: ['abc']`, `targetOfferingId: '123'`, `targetSectionId: 'not-a-uuid'`, `PUT /enrollment/xyz`.
- **Expected Result**:
  - `400 Valid targetOfferingId and targetSectionId required.` / `400 Invalid enrollment ID.` ([L2992-L2994](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2992-L2994), [L2752-L2754](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2752-L2754)).
  - Invalid ids inside `enrollmentIds` increment `skipped` rather than throwing.
  - No `500` from `ANY($5::uuid[])` on the legacy endpoint: ids are validated and de-duplicated before the query.

### NEG-18: Invalid Status or Illegal Transition **[Implemented]**
- **Steps**:
  1. `PUT /enrollment/:id` with `status: 'Alumni'`.
  2. Transition a `Graduated` row back to `Active`; transition `Retained` to anything.
- **Expected Result**:
  - `400 Invalid enrollment status.`
  - `400 Cannot change enrollment status from Graduated to Active.` (and the same for `Retained`, `Promoted`, `TransferredOut`, per [L2321-L2328](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2321-L2328)).
  - No partial update: status, exit date, and section move are rolled back together.

### NEG-19: Target Academic Year Archived **[Implemented]**
- **Precondition**: Target offering belongs to an `Archived` year.
- **Steps**: Execute promotion.
- **Expected Result**:
  - `400 Cannot enroll students in an Archived academic year.` via `assertYearEnrollable` ([L2470-L2482](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L2470-L2482)).
  - `ROLLBACK` leaves both source and target rows untouched.
  - UI shows the server message.

### NEG-20: Partial Batch Failure Loses the Successful Split **[Implemented]**
- **Precondition**: Three decisions; make one fail (e.g. full target section).
- **Steps**: Execute the batch.
- **Expected Result**:
  - Error toast reports `N decision(s) failed` plus the completed counts and the first skipped reason(s).
  - Successful rows persist and their decisions are removed; failed decisions remain actionable for retry (`handleExecute` deletes only ids in `succeeded`).
  - Counts in the toast come from each server response (`result.promoted` / thrown server messages), not from the pre-run summary.

### NEG-21: Double Submit / Rapid Confirm **[Implemented]**
- **Steps**: Double-click `Execute Now` quickly; re-open the modal during an in-flight run.
- **Expected Result**:
  - `isExecuting` disables both the `Execute Promotion Run` button and the modal's `Execute Now` button, and the label changes to `Executing…`, so only one execution is dispatched per decision.
  - Duplicate `bulk` calls still cannot produce duplicate enrollments (protected by `UNIQUE(student_id, academic_year_id)`).
  - The modal closes once; no error toast from a second empty run.

### NEG-22: Unauthorized and Unauthenticated Access **[Implemented]**
- **Steps**:
  1. Open `/admin/promotion` as `teacher`/`student` via direct URL.
  2. Call `POST /enrollment/bulk` and `PUT /enrollment/:id` without a token, then with a `teacher` token.
- **Expected Result**:
  - `/admin/promotion` is wrapped in `RoleGate requiredRoles={['super_admin','school_admin','admin']}`, so non-admins see the access-denied view instead of the page.
  - Writes return `401` unauthenticated and `403` for `teacher`/`student`/`parent` (`requireRole`).
  - The UI surfaces the server error instead of a success toast.

### NEG-23: Filter Result Empty or Page Out of Range **[Baseline]**
- **Steps**: Filter to a section with zero active enrollments; then shrink the dataset (execute a run) while on the last page.
- **Expected Result**:
  - Empty-state row renders, no crash, `Showing 0 to 0 of 0 results`.
  - After the dataset shrinks, `currentPage` clamps to an existing page instead of rendering an empty table with a valid range label.

### NEG-24: Collected Details Are Silently Discarded **[Implemented]**
- **Steps**: Enter certificate number `CERT-2026-001` (graduated), destination `St. Mary's Academy` (transfer), reason (retain/transfer), and effective date (promoted); execute.
- **Expected Result**:
  - All entered values persist in `promotion_records` (`effective_date`, `reason`, `certificate_no`, `destination_school`, `target_*` ids) and are mirrored into the `audit_logs` details payload.
  - Promoted: `effectiveDate` becomes both the successor's `enroll_date` and the source `exit_date`.
  - Retained: `reason` and the next-year target are stored; the successor enrollment anchors the repeat year.
  - Graduated: `certificateNo` and `graduationDate`; TransferredOut: `destinationSchool`, `transferReason`, and `transferDate`.
  - Unknown/extra fields are ignored and free text is trimmed and length-capped (reason 500, certificate 100, destination 200).

---

## 4. Field-Level Validation Matrix

| # | Field | UI Control | Required | Rules & Constraints | Error Behavior | Persisted? |
|---|---|---|---|---|---|---|
| 1 | `targetOfferingId` (Promoted) | Select | Yes | Valid UUID; offering must belong to the target (next) year and current tenant; `is_active = true`; class sequence should be current + 1 | Toast `Select a target class and section`; `404 Target offering not found` | Yes (`class_offering_id` of new row) |
| 2 | `targetSectionId` (Promoted) | Select | Yes | Valid UUID; must belong to `targetOfferingId`; same tenant; capacity not reached; `is_active = true` | Toast `Select a target class and section`; `404 Target section not found`; `409 Target section is at full capacity` | Yes (`students.section_id`; section is derived via offering) |
| 3 | `effectiveDate` (Promoted) | Date | No | Valid `YYYY-MM-DD`; should not predate the current year's end / student's `enroll_date` | UI blocks a past date; `400 Invalid effectiveDate format. Expected YYYY-MM-DD.`; `exitDate must be on or after enrollDate` | Yes — `promotion_records.effective_date`; also source `exit_date` and successor `enroll_date` |
| 4 | `retainReason` (Retained) | Select | Yes | One of six fixed reasons; non-empty | Toast `Select a retention reason`; `400 reason is required when retaining a student.` | Yes — `promotion_records.reason` |
| 5 | `retainSectionId` (Retained) | Select | No | Valid UUID; **next-year** section of the same class; capacity not reached; blank = pick the first available section | `409 Target section is at full capacity`; `400 No class-year offering found…` | Yes — successor `student_enrollments.class_offering_id` + `promotion_records.target_section_id` |
| 6 | `retainDate` (Retained) | Date | No | Valid `YYYY-MM-DD`; `>= enroll_date` | Backend rejects inverted ranges and defaults the successor `enroll_date` to the exit date | Yes — `promotion_records.effective_date` |
| 7 | `graduationDate` (Graduated) | Date | Yes | Valid `YYYY-MM-DD`; `>= enroll_date`; not in the future beyond policy | Toast `Enter graduation date`; `400 Invalid exitDate format` / `exitDate must be on or after enrollDate` | Yes (`exit_date`) |
| 8 | `certificateNo` (Graduated) | Text | No | Free text; max 100 characters | Toast `Certificate number must be 100 characters or fewer`; stored trimmed | Yes — `promotion_records.certificate_no` |
| 9 | `destinationSchool` (TransferredOut) | Text | Yes | Non-empty after trim; max 200; no control chars | Toast `Enter destination school`; `400 destinationSchool is required when transferring a student out.` | Yes — `promotion_records.destination_school` |
| 10 | `transferDate` (TransferredOut) | Date | Yes (labelled required) | Valid `YYYY-MM-DD`; `>= enroll_date` | UI requires a date; backend default = today; `400` on inverted range | Yes (`exit_date`); falls back to today if blank |
| 11 | `transferReason` (TransferredOut) | Select | No | One of six fixed reasons | Trimmed and length-capped at 500 | Yes — `promotion_records.reason` |
| 12 | `enrollmentId` (implicit) | Row context | Yes | Valid UUID; must exist in current tenant; must be `Active`; must belong to `selectedYearId` | `400 Invalid enrollment ID`; `404 Enrollment not found`; silently `skipped` in bulk | n/a |
| 13 | `sectionFilter` | Dropdown | No | Must be a section of the selected year; blank = all | Falls back to empty state for orphaned ids | n/a |
| 14 | `sortConfig` | Header click | No | Key ∈ {roll, student, section, class, decision}; direction ∈ {asc, desc} | n/a | n/a |
| 15 | Academic-year context | Zustand | Yes | Non-empty and not `Archived` for writes; target year must differ and follow the current year | `400 Cannot enroll students in an Archived academic year` | n/a |
| 16 | `studentIds` / `enrollmentIds` | Batch | Yes | Non-empty array; every element a UUID; each `Active`; none already enrolled in the target year | `400 enrollmentIds array is required`; invalid elements → `skipped` | n/a |
| 17 | `targetOfferingId` + `targetSectionId` (bulk body) | Hidden | Yes | Both valid UUIDs; same tenant; section's class must match offering's class **and** `section.class_year_offering_id === targetOfferingId`; year not `Archived`; batch ≤ 500 | `400 Valid targetOfferingId and targetSectionId required`; `400 Target section does not belong to the selected offering`; `400 A maximum of 500 enrollments…` | n/a |
| 18 | `status` + `exitDate` / `effectiveDate` (PUT body) | Hidden | Conditional | Enum status; valid transitions only; terminal status auto-sets `exit_date`; `exitDate >= enrollDate`; `Graduated` requires a date, `TransferredOut` a destination, `Retained` a reason | `400 Invalid enrollment status`; `400 Cannot change enrollment status…`; `400 exitDate must be on or after enrollDate`; per-action required-field messages | Yes |

**Cross-field rules**
- `targetSectionId.class_year_offering_id` must equal `targetOfferingId`; the section's `class_master_id` must equal the offering's `class_master_id`.
- `targetOfferingId.academic_year_id` must equal the resolved target year and must differ from the source enrollment's year.
- The target class sequence must be `source.sequence + 1` unless `allowSequenceOverride` is explicitly set by an admin.
- A student may have at most one enrollment per `(student_id, academic_year_id)`; promotion must upsert, never duplicate.
- `exit_date` may never precede `enroll_date` (DB CHECK + API).
- `status` may only move along `Active → {Promoted, Retained, Graduated, TransferredOut, Withdrawn}` and `Withdrawn → Active`.
- Capacity is measured per section **for the target academic year** from `student_enrollments` (Active); the same section cannot be filled twice within one batch (the loop increments `enrolledCount`).
- Retained students get a successor `Active` row for the repeated year in the same class, created in the same transaction.
- Every promotion decision writes one `promotion_records` row with its details, plus an `audit_logs` entry.

---

## 5. Database & Data-Integrity Scenarios

### DB-01: One Enrollment per Student per Year **[Implemented]**
- **Steps**: Promote the same student twice into the same target year (direct API calls).
- **Expected Result**: `UNIQUE(student_id, academic_year_id)` + `ON CONFLICT DO UPDATE` leaves exactly one target row; `SELECT COUNT(*)` stays `1`.

### DB-02: Status CHECK Constraint **[Implemented]**
- **Steps**: `UPDATE student_enrollments SET status = 'Alumni'`.
- **Expected Result**: `23514` check-constraint violation from `student_enrollments_status_check`; API never emits an out-of-enum value.

### DB-03: Exit Date Cannot Precede Enroll Date **[Implemented]**
- **Steps**: `UPDATE student_enrollments SET exit_date = enroll_date - INTERVAL '1 day'`.
- **Expected Result**: `23514` violation of `student_enrollments_exit_date_check`; API returns `400 exitDate must be on or after enrollDate`.

### DB-04: Referential Integrity on Promotion Targets **[Implemented]**
- **Steps**: Delete a `class_year_offerings` row referenced by a target enrollment; delete a `sections` row referenced by `students.section_id`.
- **Expected Result**: FK blocks the delete (`23503`); the promotion run cannot create rows pointing at missing offerings/sections.

### DB-05: Atomic Source + Target Mutation **[Implemented]**
- **Precondition**: Force an error mid-loop (e.g. constraint violation on student 3 of 5).
- **Steps**: Execute `POST /enrollment/bulk`.
- **Expected Result**: The whole transaction rolls back — no partially promoted group, no orphan `Active` rows, source rows stay `Active`.

### DB-06: Idempotent Re-Run **[Implemented]**
- **Steps**: Run the same promotion batch twice.
- **Expected Result**: No duplicate rows; the second run reports every row as `skipped` (source already `Promoted` / same-year check); `promoted = 0`.

### DB-07: Audit Trail for Each Decision **[Implemented]**
- **Steps**: Perform one promotion, one retention, one graduation, one transfer; also call the legacy endpoint once.
- **Expected Result**:
  - `audit_logs` rows with `entityType = 'Enrollment'`, action `UPDATE` / `STATE_CHANGE`, actor, tenant, and details (`from_status`, `to_status`, `section_id`, `exit_date`, `effective_date`, `reason`, `certificate_no`, `destination_school`, `target_*`, `successor_enrollment_id`; bulk adds `action: 'BULK_PROMOTE'`, `promoted`, `skipped`, `skipped_details`).
  - A matching `promotion_records` row is written for every decision.
  - Legacy `POST /promotion` now writes a `LEGACY_PROMOTION` audit entry inside a transaction.

### DB-08: Capacity vs Enrollment Count Drift **[Implemented]**
- **Precondition**: `students.section_id` disagrees with `student_enrollments` for a section (historical rows, transferred students).
- **Steps**: Open the target section capacity in the panel and attempt to promote.
- **Expected Result**:
  - `GET /admin/sections` overrides the legacy `students.section_id` count with a year-scoped count of `student_enrollments` (`status = 'Active'`) for the section's own offering year.
  - The bulk and `PUT` capacity checks use the same source (`countActiveEnrollmentsForSection`), so the dropdown `(enrolled/capacity)` and the server verdict agree.
  - Test: compare the UI `enrolled` value, the `students` count, and the `student_enrollments` count for the target year — the UI must follow the enrollment count.

### DB-09: `students` Table Stays Consistent **[Implemented]**
- **Steps**: After each decision type, inspect `students.class_id/section_id/class_name/section/roll_number`.
- **Expected Result**:
  - Promoted: updated to the target class/section; `roll_number` cleared.
  - Retained: updated to the retained next-year section (same class); a successor `Active` enrollment exists for the next year.
  - Graduated / TransferredOut: class/section unchanged (student leaves via enrollment status); `students.status` is **not** synchronized (`active` stays) — assert current behaviour and flag as a follow-up.

### DB-10: Orphaned Enrollments After Year/Rollback **[Baseline]**
- **Steps**: Delete a draft year, offering, or section that has pending promotion targets; archive the source year afterwards.
- **Expected Result**: Deletes are blocked by FK or by the academic-year guard; no `student_enrollments` rows point to a missing year/offering/section.

### DB-11: Promotion Record Persistence **[Implemented]**
- **Steps**: Perform one of each action, then query `promotion_records`.
- **Expected Result**:
  - One row per decision with `tenant_id`, `student_id`, `enrollment_id`, `academic_year_id`, `target_academic_year_id`, `target_offering_id`, `target_section_id`, `action`, `effective_date`, `reason`, `certificate_no`, `destination_school`, `created_by`, `created_at`.
  - `action` is constrained to `Promoted | Retained | Graduated | TransferredOut`.
  - `enrollment_id` is nullable (`ON DELETE SET NULL`) so deleting an old enrollment does not erase the audit history; `student_id` cascades.
  - The table is created by `026_promotion_records.sql`, and an idempotent runtime `ensurePromotionRecords()` keeps older deployments working.

---

## 6. Linkable (Cross-Module) Scenarios

### LNK-01: Promotion ↔ Enrollment Manager (`/admin/enrollment`) **[Implemented]**
- Both screens read the same `student_enrollments` source via `GET /api/admin/enrollment`.
- **Test**: Promote a student, then open Enrollment Manager for the source year → row is `Promoted` with an exit date; switch to the target year → row is `Active` in the chosen class/section.
- **Test**: While a decision is pending (not executed), Enrollment Manager shows no change (decisions are client-only).

### LNK-02: Promotion ↔ Academic Years (`/admin/academic-years`) **[Implemented]**
- The target year is the earliest non-`Archived` year whose `start_date` falls after the current year's `end_date`; `Archived` years are never offered.
- **Test**: No usable next year → the page shows a red `No next academic year available` banner and the Promoted panel blocks with `No next academic year is available for promotion`.
- **Test**: Next year is `Active` (not `Draft`) → an amber banner names it and its status before the operator proceeds.
- **Test**: Archive the target year mid-session → execution returns `400 Cannot enroll students in an Archived academic year.`
- **Test**: Two Draft years → `Multiple draft years detected` banner; the earliest upcoming year is used (NEG-03).

### LNK-03: Promotion ↔ Class Masters & Year Offerings (`/admin/class-masters`, `/admin/class-year-offerings`) **[Implemented]**
- Target class options come from the next year's offerings and are filtered to `class_masters.sequence === source.sequence + 1`.
- **Test**: An adjacent class is absent → the panel explains that no adjacent class is configured and offers the admin override checkbox.
- **Test**: Delete an offering that has enrollments → `409 Conflict` from the existing FK/guard.
- **Test**: A non-adjacent target submitted without `allowSequenceOverride` → skipped with `Class must advance by one…`; with the override → accepted and audited (NEG-08).

### LNK-04: Promotion ↔ Sections (`/admin/sections`) **[Implemented]**
- Target sections are filtered by the chosen target offering; the dropdown shows `enrolled/capacity`.
- **Test**: Promote into section A → section A's student count +1 on the Sections page; promote out of section B → B's count changes on the next `fetchAcademicData()`.
- **Test**: Lower a section's capacity below current enrolment → new promotions into it are skipped with `409/skipped`.
- **Test**: Historical students in `students.section_id` do not affect the count; only `Active` enrollments for the section's year do (DB-08).

### LNK-05: Promotion ↔ Students Registry (`/students`) **[Implemented]**
- Promoted students' `class_id/section_id/class_name/section` are updated by `POST /enrollment/bulk`; `roll_number` is cleared.
- **Test**: Promote → open the student profile in `/students` → class/section reflect the target; status remains `active`.
- **Test**: Graduated/TransferredOut → registry status stays `active` (follow-up: synchronize `students.status` to `graduated`/`transferred`).

### LNK-06: Promotion ↔ Admissions (`/admissions`) **[Baseline]**
- Newly admitted students must have an `Active` enrollment before they appear in the Promotion roster; promotion must not touch students without an enrollment.
- **Test**: Admit a student, then promote in the same year → the roster includes them; promote a student with no enrollment → impossible because the roster is enrollment-driven.

### LNK-07: Promotion ↔ Attendance (`/attendance`) **[Implemented]**
- Attendance rows reference the class/section in force at the time of marking.
- **Test**: Promote a student → their historical attendance stays on the old class offering; new attendance uses the target section.
- **Test**: Retain a student → the old enrollment becomes `Retained` and an `Active` repeat-year enrollment is created for the next year, so the student has a valid attendance context there.

### LNK-08: Promotion ↔ Timetable, Assignments, Exams **[Baseline]**
- `timetable_slots`, `assignments`, `exam_schedules` key off `class_year_offerings`.
- **Test**: After promotion, the student appears in the target offering's assignment/exam rosters; deleting a target offering with data is blocked.
- **Test**: Graduated/TransferredOut students should be excluded from exam scheduling.

### LNK-09: Promotion ↔ Finance / Fees (`/finance`) **[Baseline]**
- Fees are class/section-driven.
- **Test**: Promote → next year's dues use the target class's fee structure; historical invoices remain unchanged.
- **Test**: Retain → the successor `Active` enrollment in the next year gives billing an anchor for the repeated year.
- **Test**: Graduated/TransferredOut → future billing stops at `exit_date`.

### LNK-10: Promotion ↔ Certificates (`/certificates`) **[Implemented]**
- A transfer certificate is reconstructible from a `TransferredOut` `promotion_records` row (destination + reason + effective date); a graduation certificate from `certificate_no`.
- **Test**: Promote → Graduated with `CERT-2026-001` → open Certificates and confirm the number is available from `promotion_records.certificate_no`.
- **Test**: Issue a TC → verify `students.status` and enrollment `exit_date` are consistent.

### LNK-11: Promotion ↔ ID Cards (`/admin/id-cards`) **[Implemented]**
- ID cards join `students` to class/section.
- **Test**: Promote → regenerate the card → class, section, and roll reflect the new placement (roll is blanked, so re-assign before printing).

### LNK-12: Promotion ↔ Reports & Dashboards (`/reports`, dashboards) **[Baseline]**
- Headcount, class strength, and retention/attrition reports aggregate enrollments.
- **Test**: After a run with `2 promoted, 1 retained, 1 graduated`, the source year reports 4 fewer active students; the target year reports 2 more; retention/attrition counters match.
- **Test**: Since decisions are per-student, a partially failed run must not be reported as fully promoted; the toast uses server counts and failed decisions remain.

### LNK-13: Promotion ↔ Audit Log (`/admin/audit`) **[Implemented]**
- `bulk`, `PUT`, and the legacy `/promotion` all write audit entries.
- **Test**: After a mixed run, audit shows one `BULK_PROMOTE` entry plus one entry per status change, with actor, tenant, old/new status, section, exit date, and timestamp.
- **Test**: certificate/destination/reason/target-year fields appear in both `audit_logs.details` and `promotion_records`.

### LNK-14: Promotion ↔ Portal & Communication (`/portal`, `/communication`) **[Baseline]**
- Parents/students see the current class/section and receive notices targeted at the new section.
- **Test**: Promote → parent portal reflects the new class/section; source-section notices stop; transfer-out → portal access is flagged; graduation → alumni/exit communication triggers.

### LNK-15: Promotion ↔ Terms (`/admin/terms`) **[Baseline]**
- Terms belong to an academic year; promoting into a year with no current term should surface a warning.
- **Test**: Promote into a draft year that has no terms → run succeeds but downstream attendance/exams have no term context; assert the intended policy (block vs. warn).

---

## 7. Test Data Preconditions & Traceability

### 7.1 Minimum Test Data

| Entity | Required data |
|---|---|
| Tenant | 2 tenants (A and B) to verify isolation |
| Users | `super_admin`, `school_admin`, `admin`, `teacher`, `student`, `parent` |
| Academic Years | `2025-2026` (`Archived`), `2026-2027` (`Active`, `is_current`), `2027-2028` (`Draft`), `2028-2029` (`Draft`, for NEG-03) |
| Class Masters | `Grade 1`, `Grade 5`, `Grade 8`, `Grade 9`, `Grade 10`, `Grade 12` with distinct `sequence` |
| Class-Year Offerings | `2026-2027`: `Grade 5`, `Grade 8`, `Grade 10`; `2027-2028`: `Grade 1`, `Grade 6`, `Grade 9`, `Grade 11-Science`, `Grade 12`; plus one `is_active = false` offering |
| Sections | Current year: `Grade 5 - A` (40 cap, 38 enrolled), `Grade 5 - B` (40 cap, 40 enrolled); Draft year: `Grade 6 - A` (39/40), `Grade 6 - B` (40/40), `Grade 1 - A` |
| Students | ≥ 25 active, 1 withdrawn, 1 already enrolled in the Draft year, 2 without roll numbers, 1 in Tenant B |
| Enrollments | ≥ 12 `Active` in `2026-2027` across the three offerings; 1 `Promoted`; 1 `Retained`; 1 `Graduated`; 1 `TransferredOut` |
| Audit | `audit_logs` reachable (`GET /api/audit/logs`), columns aligned per `025_audit_logs_columns.sql`; `promotion_records` created by `026_promotion_records.sql` |

### 7.2 Traceability Matrix

| Requirement | Positive IDs | Negative IDs | DB / Cross-module |
|---|---|---|---|
| Year-scoped roster & heading | POS-01, POS-02 | NEG-15, NEG-23 | LNK-02 |
| Summary cards & decision counts | POS-03, POS-12 | NEG-15, NEG-20 | DB-07 |
| Filter / sort / paginate | POS-04, POS-05, POS-06, POS-17, POS-18 | NEG-23 | — |
| Promoted panel & validation | POS-07, POS-08, POS-14 | NEG-02, NEG-03, NEG-04, NEG-05, NEG-06, NEG-07, NEG-08, NEG-09 | DB-01, DB-05, LNK-03, LNK-04 |
| Retained flow | POS-09 | NEG-10, NEG-13 | DB-09, LNK-07, LNK-09 |
| Graduated flow | POS-10 | NEG-11 | DB-03, LNK-09, LNK-10 |
| TransferredOut flow | POS-11 | NEG-12 | DB-03, LNK-09, LNK-10, LNK-14 |
| Execute / confirm / batch | POS-15, POS-16 | NEG-01, NEG-19, NEG-20, NEG-21 | DB-05, DB-06 |
| Field persistence | POS-08, POS-10, POS-11 | NEG-24 | DB-09 |
| Security & tenancy | POS-01 | NEG-16, NEG-17, NEG-18, NEG-22 | DB-04 |
| Data integrity | POS-08, POS-16 | NEG-14 | DB-01 → DB-11 |
| Audit | POS-16 | NEG-20 | DB-07, LNK-13 |

### 7.3 Suggested Execution Order

1. **Smoke**: POS-01, POS-02, POS-17, POS-03.
2. **Read-side UI**: POS-04 → POS-06, POS-18.
3. **Decision panels**: POS-07 → POS-14 (validate previews before executing anything).
4. **Happy-path writes**: POS-08 → POS-11, one at a time; verify DB rows after each.
5. **Batch**: POS-15, POS-16, POS-12.
6. **Negative**: NEG-01 → NEG-13, then NEG-17 → NEG-23.
7. **Remediation checks**: NEG-03, NEG-06, NEG-07, NEG-08, NEG-15, NEG-20, NEG-22, NEG-24 — these now assert the remediated behaviour described in the Resolution Log (Section 8).
8. **Security**: NEG-16, NEG-22, DB-04.
9. **Database**: DB-01 → DB-10.
10. **Cross-module**: LNK-01 → LNK-15.
11. **Regression**: re-run steps 1-5 after fixes; refresh the browser mid-run to confirm `fetchAcademicData()` persistence.

---

## 8. Appendix — Resolution Log

All ten gaps from v1.0 were remediated in this change set. This table replaces the former Gap Register; the scenario sections above now describe the implemented behaviour.

| ID | Status | Resolution | Evidence |
|---|---|---|---|
| GAP-01 | Fixed | Panel details are persisted in the new `promotion_records` table (`effective_date`, `reason`, `certificate_no`, `destination_school`, target ids) and mirrored into `audit_logs`. `updateEnrollment` and `bulkPromote` now forward every detail field. | `026_promotion_records.sql`; `PromotionEngine.tsx` `handleExecute`; `academicStore.ts` types + actions |
| GAP-02 | Fixed | Target year is chosen chronologically: earliest non-`Archived` year with `start_date > current.end_date` (frontend `nextYearCandidates`, backend `resolveNextAcademicYear`). Banners cover no-next-year, non-Draft next year, and multiple drafts. | `PromotionEngine.tsx` readiness banners; `schoolAdmin.js` helpers |
| GAP-03 | Fixed | UI consumes `{ promoted, skipped, skippedDetails }`, treats `promoted === 0` as a failure, and reports server-derived counts. | `academicStore.bulkPromote`; `handleExecute` |
| GAP-04 | Fixed | Server enforces `target.class_sequence === source.class_sequence + 1` unless `allowSequenceOverride` is set; the dropdown filters to adjacent classes and exposes an explicit override checkbox. | `POST /enrollment/bulk`; `eligiblePromotionTargets` |
| GAP-05 | Fixed | Retention marks the source row `Retained` and upserts a successor `Active` enrollment in the next year for the same class, inside the same transaction. The section dropdown now lists next-year sections. | `PUT /enrollment/:id` retention block |
| GAP-06 | Fixed | Legacy `POST /promotion` is retained for compatibility but now UUID-validates, tenant-scopes class/section lookups, runs in a transaction, audits, and returns a `Deprecation` header. | `schoolAdmin.js` legacy route |
| GAP-07 | Fixed | Capacity checks and the section list use `countActiveEnrollmentsForSection` (Active enrollments for the section's year) instead of `students.section_id`. | `GET /admin/sections`; bulk/PUT capacity checks |
| GAP-08 | Fixed | Decisions reset when `selectedYearId` changes; execution iterates only the intersection of decisions and the visible Active roster; `currentPage` resets. | `previousYearRef` effect; `activeDecisions` |
| GAP-09 | Fixed | Successful decisions are removed individually; failed decisions remain for retry; the toast lists server failure reasons. | `handleExecute` |
| GAP-10 | Fixed | `/admin/promotion` is wrapped in `RoleGate requiredRoles={['super_admin','school_admin','admin']}`; `isExecuting` disables Execute buttons and labels them `Executing…`. | `router.tsx`; `PromotionEngine.tsx` |

### 8.1 Behaviour changes testers should expect (v1.0 → v1.1)

- **Target year** is no longer "the first Draft year"; it is the earliest upcoming non-archived year, and `Archived` targets are rejected.
- **Promoted** dropdown is restricted to `sequence + 1`; non-adjacent targets require the admin override checkbox and are recorded as such.
- **Retained** now produces two enrollment rows: the source `Retained` and a successor `Active` in the next year.
- **Capacity** numbers in the UI now reflect Active enrollments for that section's year, not all students ever assigned to `students.section_id`.
- **Failed decisions** survive an execution run; clear them with `X` or correct and re-run.
- **New table** `promotion_records` must exist; migration `026` creates it and `ensurePromotionRecords()` back-fills it at runtime.
- **Legacy** `POST /api/admin/promotion` remains callable but is deprecated, scoped, and audited; new clients must use `POST /api/admin/enrollment/bulk`.

### 8.2 Follow-ups deliberately out of scope

- `students.status` is still not synchronized to `graduated` / `transferred`; only the enrollment status changes.
- There is no per-row retry UI or server-side all-or-nothing batch endpoint; execution is per-decision.
- Certificate issuance does not yet read `promotion_records` automatically.

---

*Document version: 1.1 — updated after implementing the remediation in `026_promotion_records.sql`, `schoolAdmin.js`, `academicStore.ts`, `PromotionEngine.tsx`, and `router.tsx`. Sections 1–7 describe the current (remediated) behaviour.*
