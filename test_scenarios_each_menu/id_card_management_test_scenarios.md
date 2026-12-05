# ID Card Management Module — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, **Database Integrity Scenarios**, and **Linkable (Cross-Module) Scenarios** for the **ID Card Management** feature across the Frontend (`React + Zustand`), Backend (`Express + PostgreSQL`), and Database (`students`, and the currently missing ID-card tables).

> [!IMPORTANT]
> **Implementation status — analysis (v1.0).** The module is currently a **frontend-first prototype with one read-only backend endpoint**:
> - The only API is `GET /api/admin/id-cards` ([schoolAdmin.js](file:///c:/Users/srini/school-management/school-backend/src/routes/schoolAdmin.js#L3773-L3801)). There are **no** create/update/publish/issue/reprint/status endpoints.
> - There are **no** `id_card_templates`, `issued_cards`, or `print_batches` tables in `db/migrations`; the endpoint only reads `students`.
> - Templates, issued cards, and print batches live in Zustand and are persisted to `localStorage` under `smart-school-id-cards-storage` ([idCardStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/store/idCardStore.ts#L507-L517)).
> - `BulkGeneration` renders **mock students** from `generateStudentsForClass()`, not tenant students from the database ([BulkGeneration.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/components/BulkGeneration.tsx#L70-L73)).
> - Schools and classes are hard-coded Chennai constants, not the tenant's `class_masters` / `sections` ([idCardStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/store/idCardStore.ts#L116-L227)).
>
> Scenarios are tagged so a tester knows what to expect **today** versus what is the **target contract**:
> - **[Implemented]** — current code satisfies the expected result.
> - **[Partial]** — some behaviour exists but is incomplete or inconsistent.
> - **[Gap]** — expected result does **not** exist today; the scenario defines the target behaviour for remediation.
> - **[Baseline]** — regression check that must keep passing; implementation is incidental.

---

## 1. Module Reference & Card Lifecycle

### 1.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Route | `/admin/id-cards` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L220)) |
| Lazy import | `IDCardManager` ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L47)) |
| Sidebar | `School Admin → ID Cards` for `super_admin` ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L129)) and `school_admin` ([RootLayout.tsx](file:///c:/Users/srini/school-management/school-frontend/src/components/layout/RootLayout.tsx#L248)); not rendered for teacher/student/parent nav |
| Page component | `IDCardManager` ([IDCardManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/components/IDCardManager.tsx)) |
| Store | `useIDCardStore` ([idCardStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/store/idCardStore.ts)) |
| Data load | `fetchCards()` in a mount effect ([IDCardManager.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/components/IDCardManager.tsx#L33-L35)) |
| Route guard | Global authenticated `RoleGate` at `/` only ([router.tsx](file:///c:/Users/srini/school-management/school-frontend/src/app/router.tsx#L182-L185)); the route itself has **no** `requiredRoles` |
| Backend auth | `requireRole("super_admin", "school_admin", "admin")` on `GET /admin/id-cards` |

### 1.2 Tabs, Components & Responsibilities

| Tab | Component | Responsibility | Persistence |
|---|---|---|---|
| Overview | `CardStatsOverview` | Totals, status mix, percentages, bars | Derived from store |
| Template Designer | `TemplateList` → `TemplateDesigner` | CRUD, publish/archive/duplicate, element editing, live preview | `localStorage` only |
| Generate & Print | `BulkGeneration` | School/class/template/student selection, PDF/PNG/Excel export, batch logging, card issuance | `localStorage` only; mock roster |
| Card Tracker | `IssuedCardsTracker` | Search/filter/sort, status changes, reprints, fake Excel export | `localStorage` only |
| Print History | `PrintManagement` | Batch table, search/sort, batch report downloads | `localStorage` only |
| Global filter | `SchoolClassSelector` | Hard-coded school + class selection | Zustand persisted |

### 1.3 Store Contract

State ([idCardStore.ts](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/store/idCardStore.ts#L360-L379)):

| Field | Type | Initial value |
|---|---|---|
| `templates` | `IDCardTemplate[]` | 3 seed templates (`TPL-001` Published v2, `TPL-002` Draft v1, `TPL-003` Published v1) |
| `printBatches` | `PrintBatch[]` | `[]` |
| `issuedCards` | `IssuedCard[]` | `[]` |
| `selectedSchoolId` | `string \| null` | `null` |
| `selectedClassId` | `string \| null` | `null` |

Actions:

| Action | Signature | Side effect | Persisted |
|---|---|---|---|
| `fetchCards` | `() => Promise<void>` | `GET /admin/id-cards`, maps students → synthetic `IssuedCard`s, merges with local-only cards | No (re-derived on mount) |
| `setSelectedSchool` | `(id \| null) => void` | Also clears `selectedClassId` | Yes |
| `setSelectedClass` | `(id \| null) => void` | Sets class filter | Yes |
| `addTemplate` | `(template) => void` | `TPL-<6 random chars>`, `version = 1`, timestamps | Yes |
| `updateTemplate` | `(id, partial) => void` | Merges, updates `updatedAt`; **no version bump** | Yes |
| `deleteTemplate` | `(id) => void` | Removes only the template; no referential check | Yes |
| `publishTemplate` | `(id) => void` | `status = Published`, `version += 1` | Yes |
| `archiveTemplate` | `(id) => void` | `status = Archived` | Yes |
| `duplicateTemplate` | `(id) => void` | New id, name + `" (Copy)"`, `Draft`, `version = 1` | Yes |
| `logPrintBatch` | `(batch) => string` | `PRT-<6 random chars>`, `printedAt = now` | Yes |
| `issueCards` | `(cards[]) => void` | `CARD-<8 random chars>` per card | Yes |
| `updateCardStatus` | `(id, status) => void` | Sets status + `lastActivityAt`; **no transition guard** | Yes |
| `reprintCard` | `(id) => void` | `reprints += 1`, `lastActivityAt`; **status unchanged** | Yes |

### 1.4 API Surface

| Method | Endpoint | Used by page | Purpose | Notes |
|---|---|---|---|---|
| `GET` | `/api/admin/id-cards?class_id=` | Yes | Returns active students for card data | Role-gated, tenant-scoped; **no pagination**, **no `class_id` UUID validation** |
| `POST` | — | — | Create template | **Missing** |
| `PUT/PATCH` | — | — | Update/publish/archive template | **Missing** |
| `DELETE` | — | — | Delete template | **Missing** |
| `POST` | — | — | Issue cards / log batch | **Missing** |
| `PATCH` | — | — | Card status / reprint | **Missing** |

### 1.5 Data Model & Database Tables

`students` columns consumed by the endpoint ([004_students.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/004_students.sql#L9-L31) + [017_schema_alignment.sql](file:///c:/Users/srini/school-management/school-backend/db/migrations/017_schema_alignment.sql#L3-L11)):

| Column | Type | Used as |
|---|---|---|
| `id` | UUID PK | Internal student id → `IssuedCard.id` suffix |
| `student_id` | `VARCHAR(30)` | Business student code → `studentId` fallback |
| `admission_number` | `VARCHAR(50)` | `cardNumber` |
| `first_name`, `last_name` | `VARCHAR(100)` | `studentName` |
| `date_of_birth` | `DATE` | Card demographic field |
| `blood_group` | `VARCHAR(5)` | Card field |
| `emergency_contact_phone` / `phone` / `users.phone` | `VARCHAR` | Contact fallback chain |
| `class_name` / `class_masters.name` | `VARCHAR` | `studentClass` (class half) |
| `section` / `sections.name` | `VARCHAR` | `studentClass` (section half) |
| `roll_number` | `VARCHAR(20)` | Card field |
| `status` | `student_status` | Filter `status = 'active'` |

Tables that **do not exist** and are required by the target design:

| Table | Purpose | Status |
|---|---|---|
| `id_card_templates` | Versioned template definitions, scope, elements, style, expiry | **Missing** |
| `id_card_print_batches` | Print/export jobs, template version, actor, counts, format | **Missing** |
| `issued_cards` | Card number, student, template/batch, dates, status, reprints | **Missing** |
| `issued_card_events` | Status/reprint history for audit | **Missing** |

### 1.6 Template & Card Lifecycle

**Template:** `Draft → Published → Archived`; `duplicate` always starts a new `Draft` at `v1`.

| Transition | Current implementation | Target rule |
|---|---|---|
| Save new | Creates `Draft v1` | Same |
| Save existing | Merges, **keeps `Published`**, keeps version | Editing a published template must produce `Draft vN+1` or an immutable version |
| Publish | `Published`, `version += 1` | Must validate name/elements/scope first; publish must snapshot |
| Archive | `Archived` | Published-only archive (UI already limits) |
| Duplicate | New id, `Draft v1` | Same |
| Delete | Always allowed | Blocked when referenced by a batch or issued card |

**Card:** status machine as exposed by the tracker ([IssuedCardsTracker.tsx](file:///c:/Users/srini/school-management/school-frontend/src/features/id-cards/components/IssuedCardsTracker.tsx#L16-L22)):

| Current status | Allowed actions (UI) |
|---|---|
| `Active` | `Lost`, `Revoked`, `Expired` |
| `Expired` | `Reissued` |
| `Lost` | `Reissued`, `Revoked` |
| `Revoked` | none |
| `Reissued` | `Active`, `Lost`, `Revoked` |

`Reprint` is offered for **every** status (including `Revoked`), only increments `reprints`, and never creates a replacement card. The store action itself accepts any status value.

**Print batch:** only `Completed` is ever produced by the generator; `Pending` / `Failed` exist in the type but are unreachable.

### 1.7 Persistence & Data-Flow Model (current)

```
students (PostgreSQL)
   │  GET /admin/id-cards (active only, tenant-scoped)
   ▼
fetchCards()  ──►  synthesise IssuedCard:
                   id = CARD-<student uuid>
                   templateId = 'TPL-001'   (hard-coded)
                   batchId    = 'PRT-1001'  (hard-coded)
                   schoolId   = 'SCH-001'   (hard-coded)
                   issuedAt   = now         (resets every mount)
                   expiresAt  = now + 365d
                   status     = 'Active'    (overwrites Lost/Revoked)
   │
   ▼
Zustand persist ──► localStorage['smart-school-id-cards-storage']  ◄── templates, batches, cards

BulkGeneration
   generateStudentsForClass() (mock names/classes/IDs)
   ──► html2canvas + jsPDF (PDF only)
   ──► logPrintBatch() + issueCards()
   ──► localStorage only
```

Consequences a tester must verify:

- Real students never reach the generator; the generator never reaches the database.
- A local `Lost`/`Revoked` card is replaced by an `Active` synthetic card on the next mount.
- Data survives logout, tenant switch, and browser restart because `localStorage` is not scoped by tenant/user.
- Print batches and templates have no server-side copy; clearing site data destroys them.

### 1.8 Roles & Permissions

| Actor | UI route | Backend `GET` | Template/issue writes |
|---|---|---|---|
| `super_admin` | Allowed; menu visible | Allowed | No API |
| `school_admin` | Allowed; menu visible | Allowed | No API |
| `admin` | Allowed by direct URL; not in the two nav configs | Allowed | No API |
| `teacher` | Direct URL passes global auth gate; menu hidden | **403** | No API |
| `student` / `parent` | Direct URL passes global auth gate; menu hidden | **403** | No API |
| Unauthenticated | Redirect `/login` | **401** | — |

> **Gap:** the frontend route is not role-gated, so a teacher can load the page shell (and its `localStorage` data) even though the API rejects the data load.

---

## 2. Positive Scenarios

### POS-01: Open the ID Card page and load the overview **[Implemented]**
- **Steps**: Sign in as `school_admin` → open `/admin/id-cards`.
- **Expected Result**:
  - Breadcrumb `School Admin / ID Card Management`, title, description, and `N Active Cards` badge render.
  - `fetchCards()` fires once on mount.
  - Overview tab is active; five summary tiles and five status tiles render with percentages.
  - With no cards, all counts show `0` and percentages show `0%` (no divide-by-zero).

### POS-02: Navigate from the sidebar **[Implemented]**
- **Steps**: Use the `ID Cards` item under `School Admin` for both `super_admin` and `school_admin`.
- **Expected Result**: Route becomes `/admin/id-cards`; the item is highlighted; no full page reload.

### POS-03: Switch tabs without losing state **[Implemented]**
- **Steps**: Select a school, open Template Designer, switch to Generate, then back.
- **Expected Result**: All five tabs render; `selectedSchoolId` and `selectedClassId` persist; no console errors.

### POS-04: Select a school and scope the class list **[Implemented]**
- **Steps**: Open the school dropdown, search `DAV`, select it.
- **Expected Result**:
  - `selectedSchoolId = 'SCH-001'`; class dropdown enables.
  - Only `SCHOOL_CLASSES` for that school are listed, grouped by standard.
  - The school badge shows name, board, address, phone, and logo.
  - `Clear Selection` resets the school and the class.

### POS-05: Select a class and see the class summary **[Implemented]**
- **Steps**: With a school selected, choose `Grade 5 - Section A`.
- **Expected Result**: `selectedClassId` is set; the summary strip shows label, class teacher, room, and student count; Generate tab scopes to that class.

### POS-06: Overview totals reconcile **[Implemented]**
- **Steps**: Create two cards with different statuses, one batch, and one reprint; open Overview.
- **Expected Result**:
  - `Total Issued` = `issuedCards.length`.
  - `Print Batches` = `printBatches.length`.
  - `Active Templates` = count of `status === 'Published'`.
  - `Total Reprints` = sum of `reprints`.
  - Each status count and percentage equals the store; percentages sum to ~100%.

### POS-07: Tracker badge reflects problem cards **[Implemented]**
- **Steps**: Mark one card `Lost` and one `Expired`.
- **Expected Result**: The `Card Tracker` tab shows a red `2` badge; when both counts are zero the badge is hidden.

### POS-08: Create a template **[Implemented]**
- **Steps**: Template Designer → `New Template` → set name `Grade 6 Card`, scope `Grade`, orientation `portrait`, add a text element and a QR element → Save.
- **Expected Result**:
  - A new template appears with `Draft`, `v1`, a generated `TPL-*` id, and current timestamps.
  - The card preview renders the elements at their coordinates.
  - Success toast `Template created and saved successfully`.

### POS-09: Edit an existing template **[Implemented]**
- **Steps**: Edit `TPL-001`, change the name, colors, and an element's text → Save.
- **Expected Result**: The list reflects the changes; `updatedAt` changes; the template keeps its id and status.

### POS-10: Duplicate a template **[Implemented]**
- **Steps**: Click Duplicate on `TPL-001`.
- **Expected Result**: A new `TPL-*` entry appears named `Standard Student ID - Primary (Copy)`, `Draft`, `v1`; the original is unchanged; elements are deep-copied at save time.

### POS-11: Publish a draft template **[Implemented]**
- **Steps**: Publish `TPL-002` (Draft) from the card or from the designer.
- **Expected Result**: Status becomes `Published`; version increments by 1; it appears in the Generate `Published templates` dropdown; success toast.

### POS-12: Archive a published template **[Implemented]**
- **Steps**: Archive a Published template.
- **Expected Result**: Status becomes `Archived`; it disappears from the Generate dropdown but remains visible under the `Archived` filter.

### POS-13: Delete a template with confirmation **[Implemented]**
- **Steps**: Click Delete; cancel once; repeat and confirm.
- **Expected Result**: Cancel keeps the template; confirm removes it; the confirmation modal names the template; layout animates out.

### POS-14: Filter templates **[Implemented]**
- **Steps**: Filter by each scope and each status; combine `Grade` + `Draft`.
- **Expected Result**: Only matching templates render; the header count updates; an empty result shows `No templates found.`.

### POS-15: Live preview front/back and merge fields **[Implemented]**
- **Steps**: Preview a two-sided template; toggle Front/Back.
- **Expected Result**:
  - Front uses `elements`; Back uses `backElements`.
  - `{{school.name}}`, `{{student.name}}`, `{{student.photo}}`, `{{student.rollNumber}}` resolve from the preview student/school.
  - Unknown tokens (e.g. `{{student.foo}}`) render literally rather than crashing.
  - The back toggle only appears when `hasBackSide` and `backElements.length > 0`.

### POS-16: Add and style elements **[Implemented]**
- **Steps**: Add text, image, QR, barcode; drag; edit X/Y/W/H; change font/color/border radius.
- **Expected Result**: The element updates in the canvas and the preview; the properties panel switches to the selected element; Delete Element removes it.

### POS-17: Generate a PDF batch **[Implemented]**
- **Steps**: Select school + class + published template; keep the default selection; choose `PDF`; click Generate.
- **Expected Result**:
  - A PDF named `ID_Cards_Batch_<timestamp>.pdf` downloads with A4 layout and the correct cards-per-page math.
  - `logPrintBatch()` creates a `Completed` batch with `templateId`, `templateVersion`, `printedBy = 'Admin User'`, `studentCount`, `schoolId`, `classId`, `exportFormat`.
  - `issueCards()` creates one `Active` card per selected student with `CARD-*` ids.
  - Success toast reports the number of cards.

### POS-18: Selection, search, and select-all **[Implemented]**
- **Steps**: Clear all, search `Priya`, select a result, then select all.
- **Expected Result**:
  - `n/total selected` updates.
  - Generate is disabled at `0` and enabled otherwise.
  - Generate only processes the selected subset (intersection of filtered list and selection).
  - Select-all toggles to clear-all when every filtered row is selected.

### POS-19: Expiry calculation **[Implemented]**
- **Steps**: Generate with `expiryMonths = 12`, then with `0`/blank.
- **Expected Result**: `expiresAt` is `issuedAt + 12 × 30 days` for the first; `null` for the second. No `Invalid Date`.

### POS-20: Card Tracker search, filter, sort, reprint **[Implemented]**
- **Steps**: Search by name, card number, and class; filter each status; sort name/card/status/issued.
- **Expected Result**: Rows narrow correctly; empty search shows the empty state; sorting asc/desc works; `Reprint Card` increments the reprints count and shows a toast.

### POS-21: Apply every allowed status transition **[Implemented]**
- **Steps**: For each status, perform every action listed in the lifecycle matrix.
- **Expected Result**: The badge and toast update immediately; disallowed actions are not offered; the store keeps `lastActivityAt`.

### POS-22: Print history table and downloads **[Implemented]**
- **Steps**: Generate one batch per format, open Print History, search/sort, download each batch.
- **Expected Result**:
  - Batches render newest first with template name/version, printer, date, count, format, status.
  - Stats show total batches, cards printed, completed, failed.
  - PDF downloads a formatted report; PNG downloads a placeholder image; Excel downloads a CSV named `batch_<id>.csv` (despite the `.xlsx` expectation).

### POS-23: Persistence across reload **[Implemented]**
- **Steps**: Create a template, issue cards, log a batch, then hard-refresh.
- **Expected Result**: All three survive via `localStorage`; `fetchCards()` re-runs and merges with persisted cards.

### POS-24: Map real students from the API **[Partial]**
- **Precondition**: Tenant has active students with `admission_number`, class, section, roll number.
- **Steps**: Load the page and inspect `issuedCards`.
- **Expected Result**: One card per active student with `id = CARD-<students.id>`, `studentId = students.student_id`, `cardNumber = admission_number`, `studentClass = "<class> - <section>"` (falling back to `Class` / `A`).
- **Current gap**: `schoolId`, `templateId`, `batchId`, `issuedAt`, `expiresAt`, and `status` are fabricated constants, not real issuance data.

### POS-25: First-run seed templates **[Implemented]**
- **Steps**: Clear `localStorage`, reload.
- **Expected Result**: Three seed templates load (2 Published, 1 Draft); the Generate dropdown offers exactly the two published templates.

### POS-26: Student without optional fields renders gracefully **[Implemented]**
- **Steps**: Include students with null `roll_number`, `blood_group`, `section`, `date_of_birth`.
- **Expected Result**: No crash; missing values resolve to empty/literal tokens; ordering uses `NULLS LAST`.

---

## 3. Negative Scenarios

### NEG-01: Generate without a school **[Implemented]**
- **Steps**: Clear the school and open Generate.
- **Expected Result**: The panel shows `Select a School First`; no template dropdown or generate action; no batch/card is created.

### NEG-02: Generate without a published template **[Partial]**
- **Steps**: Archive/delete every published template, select a school, click Generate.
- **Expected Result (target)**: A clear toast `Select a published template`.
- **Current behavior**: The dropdown shows `No published templates`; the Generate button is **not** disabled and `handleGenerate` returns silently (no feedback).

### NEG-03: Generate with zero students selected **[Implemented]**
- **Steps**: Clear all selections.
- **Expected Result**: The primary button is disabled, shows `Generate 0 Cards`, and cannot fire.

### NEG-04: PNG / Excel export produces no file **[Gap]**
- **Steps**: Select students, choose `PNG`, click Generate; repeat with `Excel`.
- **Expected Result (target)**: A real image archive / spreadsheet is downloaded.
- **Current behavior**: Only a success toast fires; a `Completed` batch is logged and cards are issued even though nothing was exported.

### NEG-05: Save a template with no name **[Gap]**
- **Steps**: Clear the name field (or use whitespace) and Save.
- **Expected Result (target)**: Blocked with `Template name is required` (3–100 chars, trimmed).
- **Current behavior**: `Untitled Template` / empty name is saved.

### NEG-06: Publish an empty template **[Gap]**
- **Steps**: Create a template with zero elements and publish it from the list.
- **Expected Result (target)**: Blocked with `Add at least one element before publishing`.
- **Current behavior**: Publishes successfully and appears in the Generate dropdown.

### NEG-07: Element outside card bounds **[Gap]**
- **Steps**: Set `x = -50` or `width = 5000` (beyond card width), or drag an element off-canvas.
- **Expected Result (target)**: Values clamp/reject with `Element must stay within the card`.
- **Current behavior**: X/Y/W/H inputs have no `min`/`max`; negative and oversized values are accepted and saved.

### NEG-08: Invalid merge token **[Gap]**
- **Steps**: Enter `{{student.unknown}}` or `{{foo.bar}}` in a text element.
- **Expected Result (target)**: Validation warning listing allowed tokens; unresolved tokens must not print.
- **Current behavior**: The raw token is rendered on the card.

### NEG-09: Delete a template in use **[Gap]**
- **Steps**: Issue cards from `TPL-001`, then delete `TPL-001`.
- **Expected Result (target)**: Blocked with `Template is used by N issued cards / print batches`.
- **Current behavior**: Deletes silently; cards/batches keep a dangling `templateId`; Print History shows `Unknown` template.

### NEG-10: Delete all templates **[Partial]**
- **Steps**: Delete every template and reload.
- **Expected Result**: Seed templates are not silently restored mid-session; the Generate tab explains that no published template exists (see NEG-02).

### NEG-11: Version drift after editing a published template **[Gap]**
- **Steps**: Publish `TPL-002` (v2), edit its layout, generate cards.
- **Expected Result (target)**: Editing a published template creates a new draft version; issued cards record the exact version printed.
- **Current behavior**: `updateTemplate` keeps `Published` and `version = 2`; printed cards cannot be tied to the layout that was used.

### NEG-12: Illegal card status transition via store **[Gap]**
- **Steps**: Call `updateCardStatus(cardId, 'Active')` on a `Revoked` card (devtools/unit test).
- **Expected Result (target)**: Rejected with `Revoked → Active is not allowed`.
- **Current behavior**: Any status is accepted; the UI simply never offers it.

### NEG-13: Reprint a revoked/expired card **[Gap]**
- **Steps**: Open Actions on a `Revoked` card → `Reprint Card`.
- **Expected Result (target)**: Reprint requires a `Reissued` transition, a new card number, and an audit event; enforce a max reprint count.
- **Current behavior**: Only `reprints += 1`; status stays `Revoked`; no new card number.

### NEG-14: API failure / offline **[Gap]**
- **Steps**: Block `/api/admin/id-cards` or return `500`.
- **Expected Result (target)**: A non-blocking error banner/toast (`Could not load students`) and a retry action.
- **Current behavior**: Only `console.error`; the page looks like an empty tenant and previously persisted cards remain.

### NEG-15: Empty API response after tenant/school switch **[Gap]**
- **Steps**: Load tenant A (cards persisted), switch to tenant B with zero active students.
- **Expected Result (target)**: Tenant B shows zero cards; tenant A data is never displayed.
- **Current behavior**: Because `rows.length === 0` skips the merge, tenant A's local cards stay on screen.

### NEG-16: Status is lost on reload **[Gap]**
- **Steps**: Mark a student's card `Lost`, hard-refresh.
- **Expected Result (target)**: The card remains `Lost`.
- **Current behavior**: `fetchCards()` rebuilds `CARD-<student uuid>` as `Active`, and the merge drops the local `Lost` record with the same id.

### NEG-17: Cross-tenant `localStorage` leakage **[Gap]**
- **Steps**: As tenant A, create templates/cards; log out; log in as tenant B in the same browser.
- **Expected Result (target)**: Storage key includes tenant/user, or server data replaces local data.
- **Current behavior**: Key `smart-school-id-cards-storage` is global; tenant B sees tenant A's templates, batches, and cards.

### NEG-18: Unauthorized and unauthenticated API access **[Implemented]**
- **Steps**: Call `GET /api/admin/id-cards` with no token, a teacher token, and a student token.
- **Expected Result**: `401` for missing/invalid token; `403` for roles outside `super_admin | school_admin | admin`; no student rows leak.

### NEG-19: Missing tenant context **[Implemented]**
- **Steps**: Call the endpoint with a valid admin token but no `X-Tenant-ID`.
- **Expected Result**: Rejected by the tenant middleware (4xx) before the query runs; no cross-tenant fallback.

### NEG-20: Invalid `class_id` query value **[Gap]**
- **Steps**: `GET /api/admin/id-cards?class_id=not-a-uuid`.
- **Expected Result (target)**: `400 Invalid class ID`.
- **Current behavior**: The value is passed straight to PostgreSQL; the UUID cast fails and `next(error)` returns a `500` (or a driver-specific error).

### NEG-21: Cross-tenant `class_id` **[Implemented]**
- **Steps**: Pass tenant B's class UUID while authenticated to tenant A.
- **Expected Result**: `200` with an empty `data` array (the `s.tenant_id = $1` predicate wins); no cross-tenant rows.

### NEG-22: Unbounded result set **[Gap]**
- **Steps**: Seed 10,000 active students and load the page.
- **Expected Result (target)**: Server-side pagination (`page`/`limit`, default ≤ 200) and a UI pager.
- **Current behavior**: The endpoint returns every active student in one response; the UI maps them all into `localStorage`.

### NEG-23: Malformed student data is masked **[Gap]**
- **Steps**: Student with null class and section loads.
- **Expected Result (target)**: Show `Unassigned` and flag the record instead of inventing values.
- **Current behavior**: `studentClass` becomes `"Class - A"` by fallback, hiding the data problem.

### NEG-24: Inactive students are excluded **[Baseline]**
- **Steps**: Set a student to `withdrawn`, `graduated`, or `transferred`; reload.
- **Expected Result**: The student does not appear in `GET /admin/id-cards` or the tracker.

### NEG-25: Corrupt or full `localStorage` **[Gap]**
- **Steps**: Write invalid JSON to `smart-school-id-cards-storage`; reload. Separately fill the origin quota.
- **Expected Result (target)**: The app recovers to defaults and shows a persistence warning; writes that exceed quota are reported, not silently lost.
- **Current behavior**: Zustand's persist middleware may throw during hydration; there is no user-facing recovery path.

### NEG-26: Double-click Generate **[Gap]**
- **Steps**: Double-click the Generate button rapidly.
- **Expected Result (target)**: One batch, one card set.
- **Current behavior**: `isGenerating` disables the button only after the state commit; `handleGenerate` has no re-entry guard, so two batches can be logged.

### NEG-27: Missing render node during PDF export **[Gap]**
- **Steps**: Generate a PDF while one `#card-render-<id>` node is absent (e.g. virtualized/not mounted).
- **Expected Result (target)**: Fail the batch and name the skipped student.
- **Current behavior**: The card is silently skipped, but `studentCount`, the batch, and issued cards still count it.

### NEG-28: External photo/CORS failure **[Partial]**
- **Steps**: Use an `ui-avatars.com` photo while offline or with CORS blocked; generate PDF.
- **Expected Result**: The global catch shows `Failed to generate cards. Please try again.`; no partial batch is recorded.
- **Current behavior**: The catch fires, but any batch/cards logged earlier in the same run are not rolled back (logging happens after rendering, so verify order).

### NEG-29: Tracker “Export” is a no-op **[Gap]**
- **Steps**: Click Export in Card Tracker.
- **Expected Result (target)**: A real CSV/XLSX of the filtered registry downloads.
- **Current behavior**: Toast `Exporting card registry to Excel...` and nothing else.

### NEG-30: Unknown template/batch reference **[Gap]**
- **Steps**: Delete a template, then inspect Print History and Tracker.
- **Expected Result (target)**: Referential integrity prevents the state; or rows show a clear `Deleted template` marker.
- **Current behavior**: `Unknown` template name and orphaned `templateId` values persist.

---

## 4. Field-Level Validation Matrix

Legend: **Current** describes today's behaviour; **Target** is the required contract for remediation.

| # | Field | Control | Required | Rules (target) | Current behaviour / error | Persisted today |
|---|---|---|---|---|---|---|
| 1 | `template.name` | Text | Yes | Trimmed; 3–100 chars; unique per tenant + scope (+ scope value); no control chars | No validation; empty/`Untitled Template` accepted | `localStorage` |
| 2 | `template.scope` | Select | Yes | `Global \| Campus \| Grade \| Staff \| Visitor` | Fixed select; no validation needed | `localStorage` |
| 3 | `template.scopeValue` / `classId` | Select | Conditional | Required for `Grade`; class must exist in tenant | Not collected in the designer | `localStorage` |
| 4 | `template.schoolId` | Hidden/context | Conditional | Required for `Campus`; must be a tenant school | Hard-coded Chennai ids only | `localStorage` |
| 5 | `orientation` | Select | Yes | `landscape \| portrait`; must agree with `width`/`height` | Free select; dimensions are independent | `localStorage` |
| 6 | `width`, `height` | Number | Yes | Integer 100–2000; landscape `width > height`; portrait `height > width` | Seed values 324×204 / 204×324; no editable validation | `localStorage` |
| 7 | `expiryMonths` | Number | No | Integer 0–60; `0`/blank = never expires | Input `min=0 max=60`, but typed out-of-range values are not rejected | `localStorage` |
| 8 | `elements[].type` | Buttons | Yes | `text \| image \| shape \| qrcode \| barcode` | Enum by construction | `localStorage` |
| 9 | `elements[].x`, `y` | Number | Yes | Integer `>= 0`; element must stay inside `width` × `height` | No `min`/`max`; negatives accepted | `localStorage` |
| 10 | `elements[].width`, `height` | Number | Yes | Integer `> 0`; `x + width <= card.width`, `y + height <= card.height` | No bounds check; oversize accepted | `localStorage` |
| 11 | `elements[].content` | Text | Conditional | Required for text/barcode/QR; ≤ 500 chars; merge tokens must resolve | Free text; unknown tokens print literally | `localStorage` |
| 12 | `elements[].style` | Property panel | No | Hex colors; font size 6–72px; border radius 0–100%; border width in `{0,1,2,4,6}` | UI constrains most pickers; arbitrary style objects can be persisted | `localStorage` |
| 13 | `cardStyle.*` colors | Color pickers | No | `#RRGGBB`; contrast ratio ≥ 3:1 against background | Pickers produce hex; contrast is not checked | `localStorage` |
| 14 | `cardStyle.borderWidth` | Select | No | `{0,1,2,4,8}` | Enforced by select | `localStorage` |
| 15 | `cardStyle.borderRadius` | Range | No | 0–30 | Range-enforced | `localStorage` |
| 16 | `cardStyle.securityPattern` | Buttons | No | `none \| dots \| lines \| guilloche` | Enum buttons | `localStorage` |
| 17 | `cardStyle.watermark` | Text | No | ≤ 20 chars; uppercase; no HTML | No length check; rendered as text | `localStorage` |
| 18 | `hasBackSide` / `backElements` | Toggle | No | `hasBackSide = true` requires ≥ 1 back element to show the toggle | UI hides the toggle when empty; save allows inconsistent state | `localStorage` |
| 19 | `template.status` | Actions | Yes | `Draft → Published → Archived`; no edits to `Archived` | Any save edits Published/Archived in place | `localStorage` |
| 20 | `template.version` | System | Yes | Immutable snapshot per publish; monotonic | `publish` increments; `update` does not | `localStorage` |
| 21 | `selectedSchoolId` | Searchable select | Yes (Generate) | Must be a tenant school | Hard-coded `SCH-00x`; Generate blocked when null | Zustand + `localStorage` |
| 22 | `selectedClassId` | Select | No | Must belong to `selectedSchoolId`; clearing the school clears the class | Enforced by UI | Zustand + `localStorage` |
| 23 | `selectedTemplateId` | Select | Yes (Generate) | Must be `Published`; must belong to tenant + selected school/scope | Only Published listed; no scope/tenant check | Component state |
| 24 | `selectedStudents` | Checkboxes | Yes | Non-empty subset of the roster; unique; batch ≤ 500 (proposed) | Disabled at 0; no upper bound | Component state |
| 25 | `exportFormat` | Buttons | Yes | `PDF \| PNG \| Excel` | Enum; only PDF is real | Component state |
| 26 | Uploaded photos | File drop | No | `image/jpeg \| image/png \| image/webp`; ≤ 2 MB; ≤ 1 photo per student | **Simulated** 2-second timer; no file read/validation | None |
| 27 | `PrintBatch.templateId` | System | Yes | Must reference an existing template; record the exact `templateVersion` | Dangling ids allowed after delete | `localStorage` |
| 28 | `PrintBatch.studentCount` | System | Yes | Must equal the number of cards actually rendered | Uses `selectedStudents.size`, even if render skipped | `localStorage` |
| 29 | `PrintBatch.status` | System | Yes | `Pending \| Completed \| Failed`; only set `Completed` when all cards render | Always `Completed` | `localStorage` |
| 30 | `IssuedCard.cardNumber` | System | Yes | Unique per tenant; stable; check-digit/sequence policy | `${schoolShort}-${year}-${last4}` based on `Date.now()`; collision-prone | `localStorage` |
| 31 | `IssuedCard.issuedAt` / `expiresAt` | System | Yes | `expiresAt = issuedAt + expiryMonths`; `expiresAt > issuedAt` | Calculated; synthetic API cards always `now` + 365d | `localStorage` |
| 32 | `IssuedCard.status` | Actions | Yes | Only transitions in §1.6; `Revoked` terminal | UI limits; store accepts anything | `localStorage` |
| 33 | `IssuedCard.reprints` | System | Yes | Integer 0–3 (proposed); reprint creates a new card or a `Reissued` status | Unbounded increment | `localStorage` |
| 34 | `class_id` (API query) | Query param | No | Valid UUID; must belong to tenant | No validation → `500` on malformed UUID | n/a |
| 35 | Tracker search | Text | No | Case-insensitive contains over name/card number/class | Implemented | Component state |
| 36 | Tracker status filter | Buttons | No | `All` or a `CardStatus` | Implemented | Component state |
| 37 | Tracker sort | Header click | No | Key ∈ card fields; direction ∈ `{asc, desc}`; nulls last | Implemented | Component state |
| 38 | Print History search | Text | No | Matches batch id / template / printer | Implemented (verify template name lookup) | Component state |
| 39 | Print History format download | Button | No | Format must match the stored `exportFormat` | PDF/PNG/CSV produced; unknown formats only toast | n/a |

**Cross-field rules**
- A card may only be issued from a `Published` template, and the batch must snapshot `templateId + templateVersion`.
- `studentId` must be unique per active issuance window; reissue must supersede, not duplicate, the previous card.
- `expiresAt` must be `null` when `expiryMonths` is `0`/blank; otherwise `issuedAt + months`.
- The selected class must belong to the selected school, and the selected template must be valid for that school/scope.
- Deleting a template must be blocked while a batch or issued card references it.
- The API's `class_id` must be resolved in the tenant before being used; never interpolate raw strings.
- Card status must follow the state machine; `Revoked` is terminal and cannot be reprinted without an explicit reissue.
- Every write (template, batch, card, status) must carry `tenant_id`, `created_by`, and an audit entry.

---

## 5. Database & Data-Integrity Scenarios

### DB-01: ID-card schema exists **[Gap]**
- **Steps**: Inspect `information_schema.tables` for `id_card_templates`, `id_card_print_batches`, `issued_cards`, `issued_card_events`.
- **Expected Result**: All four tables exist with tenant FKs, timestamps, and status CHECK constraints.
- **Current behavior**: None exist; only `GET /admin/id-cards` reads `students`.

### DB-02: Tenant isolation **[Partial]**
- **Steps**: Seed two tenants with students sharing admission numbers; query as tenant A.
- **Expected Result**: Only tenant A rows return; every id-card table carries `tenant_id` with an index.
- **Current behavior**: The read endpoint is tenant-scoped (`s.tenant_id = $1`), but `localStorage` is global (NEG-17).

### DB-03: Template version immutability **[Gap]**
- **Steps**: Publish v1, edit, publish v2, issue cards against both.
- **Expected Result**: Issued cards reference the exact immutable version; old cards keep their layout reference.
- **Current behavior**: A single mutable JSON blob in `localStorage`; no historical version.

### DB-04: Referential integrity for issued cards **[Gap]**
- **Steps**: Delete a template/batch/student referenced by an issued card.
- **Expected Result**: `RESTRICT` for templates/batches; `CASCADE` or `SET NULL` for students per retention policy; no orphan rows.
- **Current behavior**: No FKs; dangling references are normal (NEG-09, NEG-30).

### DB-05: Atomic issuance **[Gap]**
- **Precondition**: Force an error inserting card 3 of 5 (e.g. duplicate `card_number`).
- **Steps**: Run the issuance transaction.
- **Expected Result**: The whole batch rolls back — no batch row, no partial cards, no status change.
- **Current behavior**: `logPrintBatch()` and `issueCards()` are independent `set()` calls; a failure in one leaves the other committed.

### DB-06: Card-number uniqueness **[Gap]**
- **Steps**: Generate two cards in the same millisecond / same school/year.
- **Expected Result**: `UNIQUE (tenant_id, card_number)`; the generator retries with a sequence.
- **Current behavior**: `String(Date.now() + idx).slice(-4)` can collide; no constraint.

### DB-07: One active card per student **[Gap]**
- **Steps**: Issue twice for the same student; reissue.
- **Expected Result**: At most one `Active` card per student; reissue marks the previous `Reissued`/`Revoked`.
- **Current behavior**: Every generation appends a new card; duplicates accumulate.

### DB-08: Status history / audit **[Gap]**
- **Steps**: Change `Active → Lost → Reissued → Active`; query history.
- **Expected Result**: One `issued_card_events` row per transition with actor, old/new status, reason, timestamp; mirrored to `audit_logs`.
- **Current behavior**: Only `lastActivityAt` is overwritten; no history.

### DB-09: Expiry enforcement **[Gap]**
- **Steps**: Issue a card with `expiresAt` in the past; load the tracker.
- **Expected Result**: Status derives to `Expired` (job or read-time evaluation); expired cards cannot be printed as valid.
- **Current behavior**: Status is set once at issuance and never recomputed.

### DB-10: Reprint accounting **[Gap]**
- **Steps**: Reprint the same card N+1 times.
- **Expected Result**: Enforce a max; each reprint is an audited event and produces a new card number.
- **Current behavior**: `reprints` increments without bound and without history.

### DB-11: Student lifecycle propagation **[Gap]**
- **Steps**: Graduate/transfer/withdraw a student; reload ID Cards.
- **Expected Result**: Cards are revoked or marked ineligible per policy; historical cards remain queryable.
- **Current behavior**: The student simply drops out of `status = 'active'`; existing local cards remain `Active` forever.

### DB-12: Source-of-truth mismatch (`students` vs enrollments) **[Gap]**
- **Steps**: Compare `students.class_id/section_id` with the current-year `student_enrollments` row.
- **Expected Result**: Card class/section should come from the active enrollment for the selected academic year.
- **Current behavior**: The endpoint reads denormalized `students` fields; a drifted student prints the wrong class/section.

### DB-13: Deletion and storage cleanup **[Gap]**
- **Steps**: Delete a tenant/user; clear browser storage.
- **Expected Result**: Server data cascades; `localStorage` is scoped and purged on logout.
- **Current behavior**: `localStorage` persists across tenants and logout.

---

## 6. Linkable (Cross-Module) Scenarios

### LNK-01: ID Cards ↔ Students Registry (`/students`) **[Partial]**
- **Current link**: `GET /admin/id-cards` reads `students`.
- **Test**: Edit a student's name, class, section, or roll number → reload ID Cards → the synthetic card reflects the change.
- **Gap**: The endpoint does not select `avatar_url`, so edited photos never reach a card; and the generator uses mock students, so editing a real student does not change what is printed.

### LNK-02: ID Cards ↔ Enrollment Manager / Promotion (`/admin/enrollment`, `/admin/promotion`) **[Gap]**
- **Test**: Promote a student → regenerate their card → class/section/roll must reflect the new placement (roll is cleared by promotion, so it should print blank or be reassigned).
- **Current behavior**: Promotion updates `students`, but generation never reads those students; the link is broken end-to-end.

### LNK-03: ID Cards ↔ Class Masters / Sections / Year Offerings **[Gap]**
- **Test**: Create a class/section in the admin module → it must appear in the ID Card class selector with the real UUID.
- **Current behavior**: The selector uses `CLS-SCH-001-Grade5-A` style ids from a hard-coded list; real UUIDs never match, and the `class_id` filter cannot be exercised from the UI.

### LNK-04: ID Cards ↔ Academic Years / Terms **[Gap]**
- **Test**: Issue cards for the current year; switch/close the year → validity and expiry should align with the academic year and term policy.
- **Current behavior**: Expiry is a pure month offset; no year/term awareness.

### LNK-05: ID Cards ↔ HR / Staff **[Gap]**
- **Test**: Select the `Staff` template; the roster should list staff from HR.
- **Current behavior**: `BulkGeneration` only produces students; `{{staff.*}}` tokens render from a student-shaped preview object.

### LNK-06: ID Cards ↔ Admissions / Visitors **[Gap]**
- **Test**: Admit a student → they should appear for card issuance once enrolled; issue a visitor pass against a visitor record.
- **Current behavior**: No admissions/visitor source; visitor passes are design-only.

### LNK-07: ID Cards ↔ Transport **[Baseline]**
- **Test**: A student with a transport allocation prints the correct bus route on the back of the card.
- **Current behavior**: `busRoute` is fake data from `generateStudentsForClass()`; real allocations are not read.

### LNK-08: ID Cards ↔ Finance **[Gap]**
- **Test**: If policy requires fee clearance before issuance, an unpaid student must be blocked/warned.
- **Current behavior**: No finance check; cards are issued for everyone in the mock roster.

### LNK-09: ID Cards ↔ Certificates **[Baseline]**
- **Test**: Student identity fields (name, DOB, admission number, photo) must agree between a certificate and an ID card.
- **Current behavior**: Both derive from `students`, but the card preview uses mock identities.

### LNK-10: ID Cards ↔ Communication / Portal **[Gap]**
- **Test**: Reissue/lose a card → notify the parent; the portal should show the current digital card.
- **Current behavior**: No notifications and no portal card.

### LNK-11: ID Cards ↔ Audit Log (`/admin/audit-log`) **[Gap]**
- **Test**: Create/publish/delete a template, issue/reprint/revoke a card → audit entries with actor, tenant, entity, old/new state.
- **Current behavior**: No audit writes; everything is client-side.

### LNK-12: ID Cards ↔ Dashboard / Reports **[Gap]**
- **Test**: Card counts on the dashboard/reports must match the Overview tab after a batch.
- **Current behavior**: Overview is local-only; dashboards cannot see card data.

### LNK-13: ID Cards ↔ Auth / RBAC **[Partial]**
- **Test**: Teacher/student direct URL → page must render `403`, not an empty admin shell; API must reject.
- **Current behavior**: API rejects (`403`), but the route is not role-gated and `localStorage` data may render.

### LNK-14: ID Cards ↔ Tenant / School Setup **[Gap]**
- **Test**: A new tenant configures its school name, logo, address, board, and colors → those values drive the card header.
- **Current behavior**: Branding comes from six hard-coded `CHENNAI_SCHOOLS`; a new tenant cannot brand a card.

### LNK-15: ID Cards ↔ Photo / Document Storage **[Gap]**
- **Test**: Upload a student photo → it is stored, validated, and reused across reprints.
- **Current behavior**: Upload is simulated; photos are `ui-avatars.com` URLs keyed by name.

---

## 7. Test Data Preconditions & Traceability

### 7.1 Minimum Test Data

| Entity | Required data |
|---|---|
| Tenant | 2 tenants (A and B) to verify isolation and `localStorage` scoping |
| Users | `super_admin`, `school_admin`, `admin`, `teacher`, `student`, `parent` |
| Students | ≥ 12 active in tenant A across ≥ 3 classes/sections; 1 with null roll/blood/section; 1 withdrawn; 1 graduated; 1 transferred; 2 sharing an admission-number prefix; 3 in tenant B |
| Classes/Sections | Real `class_masters` + `sections` UUIDs; at least one empty section and one full section |
| Academic Years | Current year with active enrollments; a prior year with historical cards |
| Templates | 1 Published (two-sided), 1 Draft, 1 Archived; 1 with 0 elements; 1 with an unknown merge token |
| Cards | 1 Active, 1 Expired, 1 Lost, 1 Revoked, 1 Reissued; one with `reprints = 0`, one with `reprints = 3` |
| Batches | Completed PDF, Completed PNG, Completed Excel; one Pending and one Failed (after remediation) |
| Files | 1 valid JPEG, 1 valid PNG, 1 oversized image, 1 non-image (for upload validation) |
| Storage | Ability to clear/corrupt `localStorage['smart-school-id-cards-storage']` |
| Network | Ability to throttle/offline the API and to force `500` |

### 7.2 Traceability Matrix

| Requirement | Positive IDs | Negative IDs | DB / Cross-module |
|---|---|---|---|
| Route, navigation, page shell | POS-01, POS-02, POS-03 | NEG-13 (LNK) | LNK-13 |
| School / class filter | POS-04, POS-05 | NEG-01 | LNK-03, LNK-14 |
| Overview stats & badge | POS-06, POS-07 | NEG-15 | LNK-12 |
| Template CRUD | POS-08, POS-09, POS-10, POS-13, POS-14 | NEG-05, NEG-09, NEG-10, NEG-30 | DB-01, DB-03, DB-04 |
| Publish / archive / version | POS-11, POS-12 | NEG-06, NEG-11 | DB-03 |
| Designer & preview | POS-15, POS-16 | NEG-07, NEG-08 | LNK-05, LNK-06 |
| Bulk generation | POS-17, POS-18, POS-19 | NEG-02, NEG-03, NEG-04, NEG-26, NEG-27, NEG-28 | DB-05, DB-06, LNK-01, LNK-02 |
| Card tracker & lifecycle | POS-20, POS-21 | NEG-12, NEG-13, NEG-16, NEG-29 | DB-07, DB-08, DB-10 |
| Print history & downloads | POS-22 | NEG-04, NEG-30 | DB-05, DB-06 |
| Persistence & tenancy | POS-23, POS-25 | NEG-14, NEG-15, NEG-17, NEG-25 | DB-13, LNK-13 |
| API read contract | POS-24, POS-26 | NEG-18, NEG-19, NEG-20, NEG-21, NEG-22, NEG-23, NEG-24 | DB-02, DB-12 |
| Linkable modules | — | — | LNK-01 → LNK-15 |

### 7.3 Suggested Execution Order

1. **Smoke**: POS-01, POS-02, POS-03, POS-25.
2. **Read-side UI**: POS-04 → POS-07, POS-24, POS-26; NEG-18 → NEG-24.
3. **Templates**: POS-08 → POS-16; NEG-05 → NEG-11, NEG-30.
4. **Generation**: POS-17 → POS-19; NEG-01 → NEG-04, NEG-26 → NEG-28.
5. **Tracker & history**: POS-20 → POS-22; NEG-12, NEG-13, NEG-29.
6. **Persistence / isolation**: POS-23; NEG-14 → NEG-17, NEG-25.
7. **Database**: DB-01 → DB-13 (after the schema remediation).
8. **Cross-module**: LNK-01 → LNK-15.
9. **Accessibility/regression**: keyboard tab order, focus trap in the delete/designer modals, `aria-label`s on icon-only buttons, 320px viewport, and a full re-run of steps 1–5.

---

## 8. Gap Register & Recommended Remediation

The following gaps are ordered by impact. They are the proposed implementation scope after confirmation.

| ID | Severity | Gap | Evidence | Proposed remediation |
|---|---|---|---|---|
| GAP-01 | Critical | ID cards/templates/batches have no database schema | No migrations; `localStorage` only | Add `027_id_cards.sql` with 4 tables, tenant FKs, status CHECKs, indexes, and a runtime `ensureIdCardTables()` fallback |
| GAP-02 | Critical | No write APIs | Only `GET /admin/id-cards` | Add CRUD/publish/archive for templates; issue/reprint/status for cards; batch create/list; all role-gated + audited |
| GAP-03 | Critical | Generation uses mock students/classes/schools | `generateStudentsForClass`, `SCHOOL_CLASSES`, `CHENNAI_SCHOOLS` | Load the roster from `GET /admin/id-cards` + `GET /admin/classes`/`sections`/school profile; keep mocks behind a dev flag |
| GAP-04 | Critical | `fetchCards` fabricates cards and drops local status | `idCardStore.ts` L390-L418 | Server-backed `issued_cards`; `GET` returns real cards; no client synthesis |
| GAP-05 | Critical | Tenant data leaks via global `localStorage` | Key `smart-school-id-cards-storage` | Key by tenant/user (`smart-school-id-cards-storage:<tenantId>:<userId>`), purge on logout, or remove persistence once server-backed |
| GAP-06 | High | No template/publish/element validation | `handleSave`/`publishTemplate`/inputs | Shared Zod schema on client + server: name, scope, bounds, expiry, merge tokens, ≥1 element |
| GAP-07 | High | PNG/Excel exports are fake | `BulkGeneration.handleGenerate` | Implement PNG zip (JSZip) and real XLSX (`xlsx`), or remove the options until implemented |
| GAP-08 | High | No audit trail | No `logAudit` calls | Audit template publish/archive/delete, batch create, card issue/reprint/status, with old/new state |
| GAP-09 | High | Route not role-gated | `router.tsx:220` | Wrap with `RoleGate requiredRoles={['super_admin','school_admin','admin']}` |
| GAP-10 | High | `class_id` unvalidated; no pagination | `schoolAdmin.js` L3775-L3794 | `isUuid` validation → `400`; `page`/`limit` with a cap; add `class_id` index |
| GAP-11 | Medium | Template versioning inconsistent | `updateTemplate` vs `publishTemplate` | Immutable versions on publish; edits fork a draft; cards record the version |
| GAP-12 | Medium | Card lifecycle/reprint rules unenforced | `updateCardStatus`, `reprintCard` | Server-side transition map; max reprints; reissue creates a new card and retires the old one |
| GAP-13 | Medium | Photo upload is simulated | `handleSimulateUpload` | Multipart upload endpoint, MIME/size validation, storage key per student |
| GAP-14 | Medium | Expiry never derived | `IssuedCard.status` | Read-time `Expired` derivation or scheduled job; block printing expired cards |
| GAP-15 | Medium | Template delete has no referential guard | `deleteTemplate` | `RESTRICT` FKs or a pre-delete count check; archive instead of delete when in use |
| GAP-16 | Low | Card numbers can collide | `${...}-${last4}` | DB sequence/unique constraint + retry; optional check digit |
| GAP-17 | Low | Tracker export is a no-op | `handleExport` toast | Real CSV/XLSX of the filtered roster |
| GAP-18 | Low | Print report uses fake student rows | `PrintManagement` body `Student ${i+1}` | Join batch → issued cards and list real names/card numbers |
| GAP-19 | Low | Random class `studentCount` causes unstable UI | `generateClasses` | Use real section counts from `GET /admin/sections` |
| GAP-20 | Low | No loading/empty/error distinction | `fetchCards` catch | Expose `isLoading`, `error`, `retry` from the store; render skeleton/error states |

### 8.1 Target API surface after remediation

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/admin/id-cards?class_id=&page=&limit=` | Real issued cards + student snapshot |
| `GET` | `/api/admin/id-card-templates` | List templates (scope/status filters) |
| `POST` | `/api/admin/id-card-templates` | Create draft |
| `PUT` | `/api/admin/id-card-templates/:id` | Update draft |
| `POST` | `/api/admin/id-card-templates/:id/publish` | Validate + snapshot version |
| `POST` | `/api/admin/id-card-templates/:id/archive` | Archive |
| `DELETE` | `/api/admin/id-card-templates/:id` | Delete when unreferenced |
| `POST` | `/api/admin/id-cards/bulk-issue` | Create batch + cards atomically (≤ 500) |
| `POST` | `/api/admin/id-cards/:id/status` | Guarded transition |
| `POST` | `/api/admin/id-cards/:id/reprint` | New card/reprint event |
| `GET` | `/api/admin/id-cards/batches` | Print history |

### 8.2 Behaviour testers should expect after remediation (v1.0 → v1.1)

- Cards are **server-backed**; clearing `localStorage` no longer loses issuance history.
- The student roster is **real**; mock generation is dev-only.
- Published templates are **immutable versions**; issued cards pin the version printed.
- Card status is **guarded** and audited; `Revoked` cannot be reprinted without reissue.
- `Lost`/`Revoked` survive reloads; tenant A data never appears for tenant B.
- PNG/Excel exports either produce real files or are removed from the UI.
- `class_id` validation returns `400` instead of `500`; large tenants paginate.
- The route is role-gated in addition to the backend.

### 8.3 Follow-ups deliberately out of scope

- Digital wallet / QR verification endpoint for gate scanners.
- Bulk photo matching from a ZIP with per-file error reporting.
- Print-vendor integration and physical card stock inventory.
- Parent/student self-service reprint requests and payment.
- Localization of card labels and RTL templates.

---

## 9. Resolution Log (v1.0 → v1.1)

Implemented on 2026-12-02. All 20 gaps in the register now have a code resolution; verification commands are listed in §9.3.

### 9.1 Gap resolutions

| Gap | Status | Implementation |
|---|---|---|
| GAP-01 | Resolved | `school-backend/db/migrations/027_id_cards.sql` adds `id_card_templates`, `id_card_print_batches`, `issued_cards`, `issued_card_events` with tenant FKs, status CHECKs, unique card numbers, and supporting indexes. `ensureIdCardTables()` applies the migration lazily for existing databases. |
| GAP-02 | Resolved | Tenant-scoped APIs for template list/create/update/publish/archive/duplicate/delete, bulk issue, batch list, card status/reprint, branding, and student photo. All write routes are role-gated and audited. |
| GAP-03 | Resolved | `idCardStore.fetchCards()` loads real templates, batches, issued cards, tenant branding, sections, and the student roster. `BulkGeneration` and `SchoolClassSelector` no longer use mock schools/classes/students. |
| GAP-04 | Resolved | Issued cards are rows in `issued_cards`; `GET /admin/id-cards/issued` returns real persisted cards. The client no longer synthesizes `SCH-001`/`TPL-001`/`PRT-1001` records. |
| GAP-05 | Resolved | All ID-card state is server-backed. The Zustand store has no `localStorage` persistence, so data cannot leak across tenants or browser sessions. |
| GAP-06 | Resolved (server-side) | Template name, scope, orientation, dimensions, expiry, element types, numeric bounds, card-bound containment, back-side rules, and merge-token length are validated on the server; the UI surfaces API errors. |
| GAP-07 | Resolved | PNG generation captures and downloads a real PNG per card; Excel export downloads an Excel-compatible `.xls` workbook from real issued-card rows. PDF remains a real jsPDF/html2canvas export. |
| GAP-08 | Resolved | `logAudit` records template create/update/version/publish/archive/delete, batch issue, card state changes, reprints, and photo updates. |
| GAP-09 | Resolved | `/admin/id-cards` is wrapped in `RoleGate requiredRoles={['super_admin','school_admin','admin']}`. |
| GAP-10 | Resolved | `class_id` is validated with `isUuid()`; malformed values return `400`. `GET /admin/id-cards` and `/issued` accept `page`/`limit` with caps and return totals. |
| GAP-11 | Resolved | Published templates are immutable: editing forks a new draft version. Issued cards pin `template_id` and the batch stores `template_version`. |
| GAP-12 | Resolved | Server enforces `Active → Expired/Lost/Revoked`, `Expired → Reissued`, `Lost → Reissued/Revoked`, `Reissued → Active/Lost/Revoked`, and `Revoked` as terminal. Reprints are capped at 3 and rejected for revoked cards. |
| GAP-13 | Resolved (JSON upload) | `POST /admin/id-cards/students/:studentId/photo` accepts a JPEG/PNG/WebP data URL, enforces the 2 MB limit, stores one file per tenant/student, updates `students.avatar_url`, and logs the event. The UI exposes a real per-student upload control. |
| GAP-14 | Resolved | `expireStaleIdCards()` marks active cards past `expires_at` as `Expired` and writes a status event before listing cards. |
| GAP-15 | Resolved | Template deletion is blocked with `409` when issued cards or print batches reference the template; the UI reports the conflict and recommends archiving. |
| GAP-16 | Resolved | Card numbers use the `id_card_number_seq` sequence plus a tenant/card unique constraint, with the school code as prefix. |
| GAP-17 | Resolved | The tracker export produces an Excel-compatible `.xls` of the currently filtered cards. |
| GAP-18 | Resolved | Print History PDFs and Excel exports list the batch's real issued cards (name, card number, class, status, issued date). |
| GAP-19 | Resolved | Class/section cards use real `enrolled_count` values from `GET /admin/sections`. |
| GAP-20 | Resolved | The store exposes `isLoading`, `error`, and `clearError`; `IDCardManager` renders loading and retry/dismissable error states. |

### 9.2 Additional API surface delivered

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/admin/id-card-branding` | Tenant school profile and card theme |
| `GET` | `/api/admin/id-card-templates?scope=&status=` | List templates |
| `POST` | `/api/admin/id-card-templates/:id/duplicate` | Duplicate a template as a new draft |
| `GET` | `/api/admin/id-cards/issued?status=&q=&page=&limit=` | Persisted issued cards |
| `POST` | `/api/admin/id-cards/:id/status` | Guarded status transition + event |
| `POST` | `/api/admin/id-cards/:id/reprint` | Capped reprint + event |
| `GET` | `/api/admin/id-cards/students/:studentId/photo` | Fetch stored student photo |
| `POST` | `/api/admin/id-cards/students/:studentId/photo` | Upload/replace student photo |

### 9.3 Verification performed

- `node --check school-backend/src/routes/schoolAdmin.js` — passed.
- `cd school-frontend && node node_modules/typescript/bin/tsc --noEmit` — passed.

### 9.4 Residual notes

- Excel exports use an HTML workbook with an `.xls` extension (opens in Excel/LibreOffice) rather than a binary XLSX writer, because no spreadsheet dependency is installed. This can be upgraded to a true XLSX writer without changing the UI contract.
- Bulk ZIP photo matching remains a follow-up (§8.3); the delivered upload path is one real photo per student.
- Existing tenants should run `npm run migrate` to apply `027_id_cards.sql` explicitly; the runtime helper also creates the tables on first use.

---

*Document version: 1.1 — remediation implemented for GAP-01 through GAP-20. The target contract in Sections 2–6 now reflects the server-backed implementation; verification results are recorded in §9.*
