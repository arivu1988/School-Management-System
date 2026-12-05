# Students Menu — Comprehensive Test & Validation Scenarios

This document covers all **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, **Database Integrity Scenarios**, and **Linkable (Cross-Module) Scenarios** for the **Students** feature across the **Frontend (`React + Zustand`)**, **Backend (`Express + PostgreSQL`)**, and **Database** (`students`, `student_enrollments`, `parents`, `student_parents`, `student_users`, and all downstream tables).

It is written in the same style as `staff_directory_test_scenarios.md`, `enrollment_manager_test_scenarios.md`, `promotion_engine_test_scenarios.md`, and `id_card_management_test_scenarios.md` in this folder.

---

> [!IMPORTANT]
> **Implementation status — verified analysis (v1.0).**
> The "Students" menu UI is wired to a small `/api/students*` backend, but several behaviours do **not** match the live database or the UI promises. Findings below were verified against the running local stack (`school-frontend`, backend `localhost:5001`, PostgreSQL `school_erp` @ `localhost:5000`, tenant `928a5ca5-6d2c-48f8-8d94-dd5d6e7c72b2`) **and** against `school-backend/db/migrations/*` + `school-backend/db/pgadmin_full_schema.sql`. Live schema was read via `information_schema`, `pg_indexes`, `pg_enum`; live API was exercised with a signed JWT. **Scratch rows created during verification were deleted; `students` count restored to its original value.**
>
> **Key verified gaps (see §2 for full list):**
> - **`students.id` is `UUID`, not integer.** `utils/validators.isValidId` accepts numeric **or** UUID, but `routes/parents.js` uses its **own** `isValidId = /^[1-9]\d*$/` (numeric-only). → `GET/POST /api/students/<uuid>/parents` returns **`400 Invalid student ID.`** (verified).
> - **Parent endpoints don't match the `parents` table.** `parents.js` reads/writes `parents.student_id`, `parents.full_name`, `parents.relationship`; the live `parents` table has **no `student_id`, no `full_name`, no `relationship`** — it has `first_name` (NOT NULL), `last_name` (NOT NULL), `relation`, plus a separate **`student_parents`** join table. → would be **`42703 column does not exist` → `500`**. `parents` count is `0` live. **Parent / Guardian Management is effectively non-functional at the API level.**
> - **`last_name` is `NOT NULL`, but `POST /api/students` only requires `firstName`.** Omitting `lastName` → **`500 null value in column "last_name"`** (verified). The **Register Student** UI marks *Last Name* optional.
> - **`status` is enum `student_status` = `active|transferred|graduated|withdrawn`, lowercase.** `PUT /api/students/:id` and `PATCH /api/students/:id/status` do **no** validation. **Edit Student** sends `status: 'Active' | 'Inactive'`. → **`500 invalid input value for enum student_status`** (verified for `Active`, `inactive`, `banana`, `Inactive`). **Inactive is not a valid status.** Registry offers an **`Inactive`** filter that matches nothing.
> - **`POST /api/students` 23505 → `409` always says "admission number already exists."** The `23505` can also come from `students_student_id_key` (generated `STU-<6-digit-ms>`) → misleading message.
> - **`PUT /api/students/:id` performs no field validation.** Empty `firstName` → `200`, empty `admissionNumber` → `200`, `lastName: null` → `500`, invalid `dateOfBirth` → `500`, invalid enum `status`/`gender`-not-checked, invalid `class_id`/`section_id` UUID → `500`, `classId` non-UUID → `500`. `gender` is **lowercased on `POST` but not on `PUT`**. `PUT` **cannot** update `national_id`, `admission_date`, `city/state/country/pin_code`, `avatar_url`, `emergency_contact_phone`, `user_id`, `student_id`, `tenant_id`.
> - **`PUT admissionNumber:''` → `200`** and stores empty string `''` (admission_number is nullable; partial unique index ignores NULL but `''` is not NULL → second empty `''` → `409`). `POST` requires non-empty admission number; `PUT` does not.
> - **No RBAC on `/api/students*`.** Only `authenticateToken`. **Any** authenticated role (`teacher`, `student`, `parent`, `accountant`, `hr_manager`, `librarian`, `hostel_warden`, `transport_manager`, `super_admin`, `school_admin`, `admin`) can `POST/PUT/PATCH/DELETE`. The integration matrix claims `admin`/`teacher` but the code does **not** enforce it. Frontend `RoleGate` checks authentication only; `/students*` routes are **not** role-restricted.
> - **No audit logging on `/api/students*`.** `logAudit` is used by `/api/admin/enrollment*`, `/api/admin/promotion`, ID-card photo, but **not** by `routes/students.js` or `routes/parents.js`. (There is an `audit_logs` table + `GET /api/audit*`.)
> - **No tenant switching on `/api/students`.** `resolveTenant` is **not** used; `req.user.tenantId` is always used (`X-Tenant-ID` ignored here).
> - **`DELETE /api/students/:id` is a soft delete** → `status='withdrawn'`. No hard delete, no restore endpoint, no cascade cleanup, no audit. Reversible only via `PATCH status:'active'`.
> - **`student_id` generation is `STU-${Date.now().toString().slice(-6)}`.** Last 6 ms digits; **not** globally unique-safe; collides with itself after ~16.7 min and across tenants; **`students_student_id_key` is global UNIQUE**, not per-tenant; `23505` → misleading `409`. There is **no `student_code_seq`** used by `POST /api/students` (migration `028` creates `student_code_seq`, used only by ID-card bulk import).
> - **StudentRegistry "Search name / ID" is not wired** (no `onChange`, no `search` sent; backend ignores `search` anyway). **Pagination is static** (`Previous`/`Next` disabled, always "page 1", no `page`/`limit` sent; backend returns all rows). `admissionDate` column shows **`created_at`**, not `admission_date`. **"Inactive"** status option + registry-only `graduated` gap. `class` filter on computed `"class_name section"` string.
> - **RegisterStudent**: *Admission Date*, *Status*, *Nationality*, *National ID / Birth Cert No.*, *Portal Login (SSO User)*, etc. are rendered but **not bound / not sent**. `admissionNumber`/`className`/`section` defaults `ADM-…`/`Grade 1`/`A`. `status` not sent (backend forces `active`). `lastName` sent as `undefined` if blank → **`500`** (NOT NULL). `gender` lowercased; `'— Select —'`→`undefined`. **`classId`/`sectionId` not sent** → no real link to `class_masters`/`sections`; `class_name`/`section` text only. No `bloodGroup`, `rollNumber`, `address`, `city`, `state`, `country`, `pin_code`, `national_id`, `admission_date`, `user_id`.
> - **EditStudent**: *Title*, *Nationality*, *National ID*, *Admission Date*, *SSO* rendered not bound. **Status `<select>` uses `Active`/`Inactive` (capitalized, `inactive`)** → **`500`**. `gender` lowercase values; sends `gender: undefined` if empty. `className`/`section` edit **text** `class_name`/`section`, **not** `class_id`/`section_id`. `dateOfBirth: undefined` if cleared (no DB change). `lastName` marked `*` but not validated. `status` not normalized.
> - **EnrollStudent page is a non-functional shell.** `GET /api/students/:id`, synthesizes a single history row; **hardcoded** `year='2025-2026'`, banner `Student: Ama Asante`, id `STU-2024-001`, `exitDate='Present'`, hardcoded `<option>`s; **no form state; "Save for Authorization" has no `onClick`; nothing is saved.** Real enrollment is **`/api/admin/enrollment`** (`POST`), exposed in the app at **`/admin/enrollment`** (`EnrollmentManager`), **not** this page.
> - **ParentGuardianManagement** bugs: `StudentOption.id: number` but `students.id` is **UUID string**; `setSelectedStudentId(rows[0].id)`; `setSelectedStudentId(Number(e.target.value))` → **`NaN`**; `selectedStudentId` used in `/students/${id}/parents`; `s.id===selectedStudentId` never matches; `/students/parents` route not nested under `/students/:id`. `userId` field label "User ID" but value is sent as **`fullName`**. `phone` falls back to **`'0000000000'`**. `primaryContact`/`billingContact`/`isPrimary`/`isBilling` are **local-only** (`idx===0`; **not** sent; `student_parents.is_primary` unused). **Edit is local-only** (no `PUT`; button label "Add for Authorization"/"Update"; no API). **Delete is local-only** (`confirmDelete` just `filter`s state; **no `DELETE`**; confirmation modal still shown). Pagination hardcoded "1 to 2 of 2". Hardcoded breadcrumb `STU-2024-001`. Frontend `relationship` options `Father/Mother/Guardian/Other` match backend allowed list (backend lowercases).
> - **Students feature has NO Zustand store.** Pages use local `useState`. The only Zustand store in play is global **`useAuthStore`** (`features/auth/store.ts`). `lib/api/students.ts` exposes `fetchStudents`/`createStudent`; **`fetchStudents` is not used by `StudentRegistry`** and contains a **mock fallback** (`mockStudents`, `avatar_url` pravatar, `academic_year_id:'AY-2026'`, `class_id` fallback `'Class 1'`, `student_id` `STU-2026-…`) when backend is empty/offline, plus sends `page`/`limit`/`search` the backend ignores. (Contrasts with `BACKEND_API_INTEGRATION_MATRIX.md` claim "mock fallbacks removed.")
> - **HTTP client** `lib/axios.ts`: `withCredentials`, `Authorization: Bearer <localStorage.access_token>`, `X-Tenant-ID`, **silent refresh on 401** (`POST /auth/refresh`, retry once, `_retry`), `403`→`window.location.href='/403'`, `normalizeApiError`, rejects with `{message}`. Student pages call `err?.message`. `RoleGate` reads `useAuthStore`, redirects `/login`, `/403`. `localStorage.is_logged_in`/`access_token`/`tenant_id`.
> - **`DELETE` in integration matrix** says `/api/students/:id` "Archives or deletes"; code **only archives**.
> - **`PATCH /api/students/:id/status`** sends `status||'active'`; `''`→`'active'`; no enum check; **message `Student marked ${status}.`** echoes raw input; not audited.
> - **`GET /api/students`** returns `{success,count,students,data}`; `count=rowCount` (no total/pagination); **no `national_id`, no `admission_date` guarantee, no parent info, no enrollment info** beyond COALESCE'd `class_name/section/roll_number/class_id/section_id`; `LEFT JOIN student_enrollments` (**no `status` filter, no `academic_year` filter on the join!**) → a student with multiple enrollments can produce **duplicate rows**; `ORDER BY created_at DESC`.
> - **`updated_at`** on `students` is only set by API (`updated_at=NOW()`); **no DB trigger**; direct SQL won't update it. `admission_date` default `CURRENT_DATE`, not settable via API. `created_at` `now()`.
> - **`students.tenant_id`** nullable in DB but always set by API; **no NOT NULL**; no `CHECK` on `gender`/`blood_group`/`email`/`date_of_birth`; `gender varchar(10)`; `blood_group varchar(5)`; `email varchar(200)`; `phone varchar(50)`. **`first_name`/`last_name` `NOT NULL` but empty string `''` passes.** **`status` nullable in DB** but default `active`, always non-null from API.
> - **`isValidId`** in `utils/validators.js`: numeric `/^[1-9]\d*$/` **or** UUID `/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` (note UUID **version 1–5** required; `uuid_generate_v4()` is v4; **nil UUID rejected**; `0` rejected; `00` rejected). `GET /api/students/not-an-id` → **`400`** (verified). `GET /api/students/<uuid-not-in-tenant>` → **`404`**.
> - **Rate limit** `app.use("/api", rateLimit({windowMs:15min,max:300}))`. **Helmet, CORS, compression.** `express.json({limit:'10mb'})`. **`JWT_SECRET` length ≥32** else `500`. **`authenticateToken`** requires `tokenType==='access'`, `sub`/`id`, `tenantId`/`tenant_id`, `roles`/`role` (default `student`), cookie `access_token` or `Bearer`. **`401`** no/expired token. **`errorHandler`** `500` `{success:false,error:{message},message}` (+stack in dev). **`404`** unknown route. **`23505`→409**, **`23502`→500**, **`23503`→500**, **`22P02`→500**, **`42703`→500** Postgres codes surfaced.
>
> **Scenarios are tagged** so a tester knows what to expect **today** versus the **target contract**:
> - **[Implemented]** — current code satisfies the expected result (verified where noted).
> - **[Partial]** — some behaviour exists but is incomplete or inconsistent.
> - **[Gap]** — expected result does **not** exist today; the scenario defines target behaviour for remediation.
> - **[Baseline]** — regression check that must keep passing; implementation is incidental.
> - **[Critical]** — blocks the primary happy path.

---

## 1. Module Reference & Student Lifecycle

### 1.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Menu | Sidebar **STUDENTS & PARENTS** → **Students** (`/students`) and **Parent / Guardian** (`/students/parents`). Rendered in `RootLayout.tsx` for `super_admin`, `school_admin`/`admin`, `teacher`, `accountant`, `librarian`, `hostel_warden`, `transport_manager`, `hr_manager`, `student`, `parent` (varies by role section); **`/students/parents` linked only in some role menus**. Active-state logic excludes `/students` active when on `/students/parents`. |
| Routes ([router.tsx]) | `/students` → `StudentRegistry`; `/students/register` → `RegisterStudent`; `/students/:id/enroll` → `EnrollStudent`; `/students/:id/edit` → `EditStudent`; `/students/parents` → `ParentGuardianManagement`. Lazy + `Suspense`. `/students/register` **vs** `/students/:id/edit`: `register` is a static sibling; **`/students/parents` could be shadowed by nothing** (no `/students/:id` route); **note `/students/:id/enroll` would also match `id='parents'`** only if combined with `/enroll`. |
| Route guard | Global `RoleGate` at `/` (auth only). `/students*` has **no `requiredRoles`**. Unauthenticated → `/login`. `isLoading` spinner. |
| HTTP client | `api` axios, `baseURL=VITE_API_BASE_URL||'/api'`, `withCredentials`, `Bearer`, `X-Tenant-ID`, silent refresh, `403→/403`, `normalizeApiError`. |
| Backend mount | `app.use("/api/students", studentsRoutes)`. `app.use("/api/students/:studentId/parents", ...)` inside `students.js` → `parents` router (`mergeParams`). `app.use("/api/parents", parentsRoutes)`. **`router.use(authenticateToken)`.** `/api/admin/enrollment` etc. on `/api/admin`. |
| `/api/students` auth | `authenticateToken`. **No `requireRole`.** |
| `/api/students/:studentId/parents` auth | `authenticateToken`. **No `requireRole`.** |

### 1.2 Page Features & Responsibilities

| Page | Route | State | Key behaviour | Persistence |
|---|---|---|---|---|
| **StudentRegistry** | `/students` | local `useState` + `useMemo`; `loading`, `students`, `sortConfig`, `classFilter`, `statusFilter`, dropdowns; `stats`. `framer-motion`. | Breadcrumb; title; **4 stat cards** (Total, Active, Transferred, Withdrawn); **Register Student**→`/students/register`; **search input (not wired)**; **class filter**; **status filter** (`All Status`,`Active`,`Transferred`,`Withdrawn`,`Inactive`); **table** (Student ID=`admission_number||id`, Name, Gender, DOB, Class=`class_name section||Unassigned`, Admission Date=`created_at`, Status badge); **sortable** all 7 cols; **Edit**→`/students/:id/edit`; **Enroll**→`/students/:id/enroll`; **static pagination**; **empty state**; **loading**; **error toast**. | `GET /api/students` once on mount. `rawId`=`s.id`. |
| **RegisterStudent** | `/students/register` | local `form`; `saving`. | Breadcrumb; title; **Personal Details** (Admission Number*, First Name*, **Last Name**, DOB, Gender `—/Male/Female/Other`, **Nationality (unbound)**, **National ID/Birth Cert (unbound)**, **Class*** default `Grade 1`, Section default `A`, …); **Admission Details** (**Admission Date (unbound, not sent)**, **Status* Active/Inactive (unbound, not sent)**, **Portal Login SSO (unbound)**); required check `firstName.trim()&&admissionNumber.trim()&&className.trim()`; **Save Student**; **Cancel** `navigate(-1)`. `admissionNumber` default `ADM-<6>`. | `POST /api/students`. `navigate('/students')`. |
| **EditStudent** | `/students/:id/edit` | local `form`; `loading`,`saving`. | Breadcrumb; title `Updating details for student {id}`; `GET /api/students/:id` prefill (`admission_number`,`first_name`,`last_name`,`date_of_birth`→`YYYY-MM-DD`,`gender`,`class_name`,`section`,`status`); **Personal Details** (**Title (unbound)**, First Name*, **Last Name*** (not validated), Class, **Nationality (unbound)**, **National ID (unbound)**, DOB, Gender `—/male/female/other`); **Admission Details** (**Admission Date* (unbound, not sent)**, **Status* `Active`/`Inactive`**, **SSO (unbound)**); **Save Changes**; **Cancel** `navigate(-1)`. | `PUT /api/students/:id`. `navigate('/students')`. |
| **EnrollStudent** | `/students/:id/enroll` | local `history`; `sortConfig`. | Breadcrumb; title; **banner hardcoded `Ama Asante`**; hardcoded `id||'STU-2024-001'`; **Enrollment Details** (**Academic Year* hardcoded**, **Class* hardcoded `Grade 7A/Grade 6B`**, **Enrollment No. (unbound)**, **Enrollment Date* (unbound)**, **Exit Date (unbound)**, **Status* Active/Completed/Withdrawn (unbound)**); **Enrollment History** (synthetic 1 row; sortable; static pagination); **Save for Authorization (no `onClick`)**; **Cancel** `navigate(-1)`. | `GET /api/students/:id`. **No save.** |
| **ParentGuardianManagement** | `/students/parents` | local; `students`,`selectedStudentId`,`linkedParents`,`showAddForm`,`userId`,`phone`,`email`,`relationship`,`primaryContact`,`billingContact`,`editingId`,`deletingId`,`sortConfig`,`loading`. | Breadcrumb (hardcoded `STU-2024-001`); title; **student picker**; notice; **Linked Parents** (User ID, Name, Relationship, Primary Contact, Billing Contact, Actions Edit/Delete; sortable; static pagination; **note table renders no phone/email columns**); **Add Parent / Guardian** form (**User ID*** (label) → `fullName`, **Relationship Type*** `Father/Mother/Guardian/Other`, phone, email, **Primary Contact** toggle (not sent), **Billing Contact** toggle (not sent); `phone`→`'0000000000'` if blank; `email`→`undefined`; `Add for Authorization`/`Update`; `Cancel`); **delete confirmation modal**; **editing & deletion local-only**. | `GET /api/students`, `GET /api/students/:id/parents`, `POST /api/students/:id/parents`. (No `PUT/DELETE` parent.) |

### 1.3 Zustand Store Contract

**The Students feature does NOT define or use a Zustand store.** All student state is React-local. The only Zustand store consumed is global auth:

`useAuthStore` ([features/auth/store.ts]):

| Field | Type | Notes |
|---|---|---|
| `user` | `BackendUser|null` | `id,email,role,roles,firstName,lastName,fullName,avatarUrl,tenantId` |
| `school` | `BackendSchool|null` | `code,tenantId,name` |
| `session` | `Session|null` | `orgcode`,`branchCode`,`userScd`,`roles`,`accessCodes`,`id`,`email`,`fullName`,`tenantId` |
| `isAuthenticated` | `boolean` | |
| `isLoading` | `boolean` | |

Actions: `setSession`, `setUserSession` (sets `localStorage.is_logged_in`/`access_token`/`tenant_id`, builds `session`; `roles` fallback `['school_admin']`; `accessCodes=[1,2,3,101,102,103]`; `orgcode=Number(tenantId)||1`), `clearSession`, `logout` (clears storage, `POST /auth/logout`). **`RoleGate`** reads `session`,`isAuthenticated`,`isLoading`.

**Non-student Zustand stores** used by sibling modules (NOT by Students pages): `useAcademicStore`, `useHRStore`, `useIDCardStore`, `useReportsStore`, `useAgentStore`. **`lib/api/students.ts`** (`fetchStudents`, `createStudent`, `Student`, `PaginatedResponse`) — `fetchStudents` **not used** by `StudentRegistry`; has **mock fallback**; `createStudent`→`POST /students`.

**Cross-module linkage in state:** none from Students; enrollment promotion etc. mutate `students` server-side via `/api/admin/*`; `idCardStore` reads students; portal reads `/api/portal/*`.

### 1.4 API Surface (`/api/students`)

Mounted `app.use("/api/students", studentsRoutes)`. All require `authenticateToken`. `req.user.tenantId` always used. **No `requireRole`.** `mergeParams`. **`router.use("/:studentId/parents", parentsRoutes)`.**

| Method | Path | Validation (actual) | Success | Errors |
|---|---|---|---|---|
| `GET` | `/api/students` | `query.status`,`query.class_id`,`query.section_id` optional. **`search` ignored. `page`/`limit` ignored. `academic_year_id` ignored.** | `200 {success,count,students,data}`. `ORDER BY created_at DESC`. COALESCE joins. **`LEFT JOIN student_enrollments` unfiltered → duplicates possible.** | `401`,`500`,`429` |
| `POST` | `/api/students` | `admissionNumber|admission_number` **required** non-empty string (trim). `firstName|first_name` **required** non-empty string (trim). rest optional. `gender?.toLowerCase()`. `status='active'`. `student_id='STU-'+Date.now().slice(-6)`. **No `last_name` check → `500`. No `dob`/`class_id`/`section_id`/`email`/`phone`/`gender`/`blood_group`/`admission_date` checks.** alias `camelCase`+`snake_case`. | `201 {success,message,student,data}`. `RETURNING *`. | `400` admission/firstName; **`409` on `23505`** (msg always "admission number already exists…"); **`500` `23502`/`23503`/`22P02`**; `401`;`429` |
| `GET` | `/api/students/:id` | `isValidId` (numeric/UUID v1-5). tenant. | `200 {success,student,data}`. `s.*`+COALESCE class/section. `class_name`,`section`. | `400`; `404`; `500`;`401` |
| `PUT` | `/api/students/:id` | `isValidId`. body→`fieldsMap` (`admission_number`,`first_name`,`last_name`,`date_of_birth`,`gender`,`class_name`,`section`,`class_id`,`section_id`,`roll_number`,`email`,`phone`,`address`,`status`,`blood_group`, aliases). first occurrence wins. `updated_at=NOW()`. **no value validation. `gender` not lowercased. `status` not checked.** unknown keys ignored. `national_id`/`admission_date`/`city`/`state`/`country`/`pin_code`/`avatar_url`/`emergency_contact_phone`/`user_id`/`student_id`/`tenant_id` **not updatable.** | `400 No valid fields to update.`; `200 {success,message,student,data}`; **`409 Admission number conflict.` (`23505`)**; `404`; **`500` (`23502`/`23503`/`22P02`/`22P05` enum)**; `401` | |
| `PATCH` | `/api/students/:id/status` | `isValidId`. `status||'active'`. **no enum check.** | `200 {success,message:`Student marked ${status}.`,student,data}` | `400`;`404`;**`500` invalid enum**;`401` |
| `DELETE` | `/api/students/:id` | `isValidId`. | `200 {success,message:'Student archived successfully.',student}` `status='withdrawn'`. **soft. no hard delete. no restore. no audit.** | `400`;`404`;`500`;`401` |
| `GET` | `/api/students/:studentId/parents` | **local `isValidId` numeric-only** `/^[1-9]\d*$/`. **student must exist in tenant.** | `200 {success,count,parents}` `ORDER BY id`. | **`400 Invalid student ID.` (UUID→400 verified)**;`404 Student not found.`;**`500` `42703`**;`401` |
| `POST` | `/api/students/:studentId/parents` | **local `isValidId` numeric-only.** `fullName` non-empty string. `relationship` non-empty string ∈ {father,mother,guardian,other} (lowercased). `phone` non-empty string. `email`,`occupation`,`address` optional strings. **No format/length.** student in tenant. | `201 {success,message,parent}` `RETURNING ...`. **Derives `tenant_id` from student.** | `400` (id; full name+relationship+phone; relationship list; email/occupation/address type); `404 Student not found.`; **`500` `42703` / `23502` `first_name`/`last_name`**;`401` |

**Aliases / casing:** `POST` accepts `admissionNumber`+`admission_number`, `firstName`+`first_name`, `lastName`+`last_name`, `dateOfBirth`+`date_of_birth`, `className`+`class_name`, `classId`+`class_id`, `sectionId`+`section_id`, `rollNumber`+`roll_number`, `bloodGroup`+`blood_group`; `section`. `PUT` `fieldsMap` both. **Parents `fullName`,`relationship`,`phone`,`email`,`occupation`,`address`.** **Frontend sends `fullName`,`relationship`,`phone`,`email`.** Frontend `ParentGuardianManagement` also sends `relationship` value `Father`/`Mother`/`Guardian`/`Other` (backend lowercases).

**Not part of `/api/students`, but the real enrollment surface** (Students → Enroll shell does NOT call it): `/api/admin/enrollment` `GET/POST`, `PUT /api/admin/enrollment/:id`, `POST /api/admin/enrollment/:id/transfer`, `POST /api/admin/enrollment/bulk`, `POST /api/admin/promotion`, `PUT /api/admin/students...`? (no `/api/admin/students`; students are `/api/students`), `POST /api/admissions/...` `converted_to`, `POST /api/admin/id-cards/...`, `POST /api/admin/id-cards/students/:studentId/photo`, ID-card bulk import `POST /api/admin/id-cards/bulk-upload/...`. **`POST /api/admin/enrollment`** `requireRole(super_admin,school_admin,admin)`; `studentId|student_id`,`sectionId`,`academicYearId`,`classId`,`rollNumber`; `400`,`404`,`409` (already enrolled / roll conflict / capacity / year not enrollable / archived year), `22P05`/`23505`→`500`; transactional `BEGIN/COMMIT/ROLLBACK`; `UPDATE students SET class_id,section_id,class_name,section,roll_number`; `logAudit`. **`assertYearEnrollable`** rejects **Archived** academic year; **`Cannot enroll students in an Archived academic year.`** **`capacity`** default 40; **roll uniqueness per (tenant,year,section)** enforced in API; **`UNIQUE(student_id,academic_year_id)`**; **re-enroll Withdrawn → 200**; **existing non-Withdrawn → 409**.

### 1.5 Persistence Model (verified live `school_erp`)

**`students`** (`004_students.sql`, `017_schema_alignment.sql`, `028_id_card_bulk_import.sql`, pgadmin schema; **live `information_schema` verified**):

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | NO | `uuid_generate_v4()` | **PK**. **NOT integer.** `isValidId` UUID v1-5 / numeric. |
| `tenant_id` | `uuid` | YES | — | FK `tenants(id)` **ON DELETE CASCADE**; **nullable**; always set by API. **`idx_students_tenant`.** |
| `user_id` | `uuid` | YES | — | FK `users(id)` **ON DELETE SET NULL**; portal account; **not set by `/api/students`.** |
| `student_id` | `varchar(50)` | NO | — | **UNIQUE (global, `students_student_id_key`)**. API `STU-<6ms>`. (migration comment says 30; live 50.) |
| `admission_number` | `varchar(50)` | YES | — | nullable; **`uq_students_tenant_admission` UNIQUE(tenant_id, LOWER(admission_number)) WHERE admission_number IS NOT NULL** (guarded, `028`). `''` allowed. |
| `national_id` | `varchar(50)` | YES | — | not exposed by `/api/students`. |
| `first_name` | `varchar(100)` | NO | — | **`''` allowed.** |
| `last_name` | `varchar(100)` | NO | — | **`''` allowed.** `POST` requires non-empty; `PUT` does not. |
| `class_name` | `varchar(100)` | YES | — | text; COALESCE w/ `class_masters.name`. |
| `section` | `varchar(50)` | YES | — | text; COALESCE w/ `sections.name`. |
| `class_id` | `uuid` | YES | — | FK `class_masters(id)` **ON DELETE SET NULL**. **No check `class_id` valid on write.** |
| `section_id` | `uuid` | YES | — | FK `sections(id)` **ON DELETE SET NULL**. **No check on write.** |
| `roll_number` | `varchar(50)` | YES | — | COALESCE w/ `student_enrollments.roll_number`. **uniqueness per year+section in API only.** |
| `email` | `varchar(200)` | YES | — | **no format CHECK**; COALESCE w/ `users.email`. |
| `phone` | `varchar(50)` | YES | — | **no format CHECK**; COALESCE w/ `users.phone`. |
| `emergency_contact_phone` | `varchar(50)` | YES | — | not exposed. |
| `date_of_birth` | `date` | YES | — | **no CHECK** (no min/max age; can be future). |
| `gender` | `varchar(10)` | YES | — | **no CHECK**; POST lowercases; **PUT does not.** |
| `blood_group` | `varchar(5)` | YES | — | **no CHECK.** |
| `avatar_url` | `text` | YES | — | not exposed by `/api/students`. |
| `address` | `text` | YES | — | |
| `city`/`state`/`country` | `varchar(100)` | YES | — | not exposed. |
| `pin_code` | `varchar(20)` | YES | — | not exposed. |
| `status` | `student_status` (enum) | YES | `'active'::student_status` | **enum `active,transferred,graduated,withdrawn` lowercase.** **no `inactive`.** API always non-null. **`idx_students_status`.** `DELETE`→`withdrawn`. `PATCH`→arbitrary→`500`. |
| `admission_date` | `date` | YES | `CURRENT_DATE` | **not exposed/settable by `/api/students`.** Registry shows `created_at` instead. |
| `created_at` | `timestamptz` | YES | `now()` | `ORDER BY created_at DESC`. |
| `updated_at` | `timestamptz` | YES | `now()` | **no trigger**; set `NOW()` by API only. |
| `guardian_name` | `varchar(150)` | YES | — | `028`. not exposed. |
| `house` | `varchar(30)` | YES | — | `028`. |
| `bus_route` | `varchar(120)` | YES | — | `028`. |

`student_status`: `CREATE TYPE student_status AS ENUM ('active','transferred','graduated','withdrawn')`. **No `inactive`.**

**`student_enrollments`** (`004`, `024`, `017`): `id` uuid PK; `tenant_id` uuid FK; `student_id` uuid FK `students(id)` **ON DELETE CASCADE**; `class_offering_id` uuid FK `class_year_offerings(id)` **ON DELETE SET NULL**; `academic_year_id` uuid FK `academic_years(id)` **ON DELETE CASCADE**; `roll_number`; `enrolled_at` `now()`; `status` varchar(20) NOT NULL default `'Active'`, **CHECK `student_enrollments_status_check` ∈ {Active,Promoted,Retained,Graduated,TransferredOut,Withdrawn}**; `enroll_date` date NOT NULL default `CURRENT_DATE`; `exit_date` date nullable **CHECK `exit_date IS NULL OR exit_date >= enroll_date`**; `updated_at` NOT NULL `now()`. **`UNIQUE(student_id, academic_year_id)`.** indexes roll/tenant-year/tenant-status/offering. (Separate `student_status` on `students` vs `student_enrollments.status` strings — **don't conflate**.)

**`parents`** (`004`, pgadmin; **live verified**): `id` uuid PK; `tenant_id` uuid FK `tenants(id)` **ON DELETE CASCADE**; `user_id` uuid FK `users(id)` **ON DELETE SET NULL**; **`first_name` varchar(100) NOT NULL**; **`last_name` varchar(100) NOT NULL**; `relation` varchar(30); `email` varchar(200); `phone` varchar(20); `occupation` varchar(100); `address` text; `avatar_url` text; `created_at` `now()`. **NO `student_id`. NO `full_name`. NO `relationship`.** ⇒ `routes/parents.js` SQL **`42703`.** Linkage via **`student_parents`**. **But `routes/parents.js` never reads/writes `student_parents`.**

**`student_parents`**: `student_id` uuid FK `students(id)` **ON DELETE CASCADE**; `parent_id` uuid FK `parents(id)` **ON DELETE CASCADE**; `is_primary` bool default `false`; **PK(student_id,parent_id)**. **Not used by `routes/parents.js`.**

**`student_users`** (`student_users(tenant_id,user_id,student_id)` UNIQUE(tenant_id,user_id) ON DELETE CASCADE)** and **`parent_users`**. `students.user_id`. Portal.

**Downstream `student_id` FK → `students(id)`** (mostly `ON DELETE CASCADE`, some `ON DELETE SET NULL`, some no action): `student_enrollments`, `student_parents`, `student_users`, `admissions.converted_to` (`ON DELETE SET NULL`/none), `assignment_submissions`, `exam_results`, `student_attendance`, `student_leave_requests`, `invoices`, `payments`, `scholarships`, `student_transport`, `hostel_allocations`, `hostel_visitors`, `student_certificates` (`ON DELETE CASCADE`), `promotion_records`, `id_cards`, `id_card_import_batches.student_ids[]`, `lms` submissions, library, etc. Because `DELETE /api/students/:id` is **soft**, **no cascade fires.**

**`audit_logs`** + `logAudit`. `/api/students` **doesn't use it.**

**Indexes on `students`**: `students_pkey`, `students_student_id_key`, `uq_students_tenant_admission`, `idx_students_tenant`, `idx_students_status`. (no `class_id`/`section_id`/`tenant_status` index.)

**No DB triggers on `students`**; no `CHECK` on `gender`/`blood_group`/`email`/`phone`/`status`(enum still constrains)/`admission_number`. `first_name`/`last_name` NOT NULL but `''`. `student_id` NOT NULL + UNIQUE. `tenant_id` nullable.

### 1.6 Scenario Tag Legend & IDs

- `[Implemented]`, `[Partial]`, `[Gap]`, `[Baseline]`, `[Critical]`.
- Layers: **FE** (React/Zustand), **BE** (Express `routes/students.js` + `routes/parents.js` + `routes/schoolAdmin.js` + `middleware` + `lib/axios.ts`), **DB** (PostgreSQL schema/constraints), **XMOD** (cross-module).
- `STU` = `students.id` (UUID). `SID` = `students.student_id`. `ADM` = `admission_number`. `TEN` = `tenant_id`. `PAR` = `parents.id`. `ENR` = `student_enrollments.id`.
- **Required (today)** = actually enforced. **Target** = desired contract. Note `[Gap]`.

---

## 2. Verified Implementation Status & Known Gaps

### 2.1 What was verified

Static reading of `school-frontend/src/features/students/**`, `router.tsx`, `RoleGate`, `RootLayout`, `features/auth/store.ts`, `lib/axios.ts`, `lib/api/students.ts`, `school-backend/src/routes/students.js`, `routes/parents.js`, `routes/schoolAdmin.js`, `middleware/*`, `utils/*`, `app.js`, `config/db.js`, `db/migrations/*`, `db/pgadmin_full_schema.sql`, `BACKEND_API_INTEGRATION_MATRIX.md`, `test_scenarios_each_menu/*`. **Live DB** schema/enum/index checks. **Live API** on `localhost:5001` with signed JWT (`school_admin`, tenant `928a…`): `GET /api/students` `200`; `GET /api/students/<uuid>/parents` `400`; `GET /api/students/not-an-id` `400`; `POST` minimal `201`; `POST` no `lastName` `500`; `PUT status=Active|inactive` `500`; `PATCH status=banana` `500`; `PUT firstName=''` `200`; `PUT admissionNumber=''` `200`; `PUT dateOfBirth='not-a-date'` `500`; `POST` duplicate `ADM` `409`; **`POST` duplicate case-insensitive `adm` `409`.** Scratch rows removed; **`students` count restored to 50; `parents` 0.**

### 2.2 Gap Table

| # | Severity | Tag | Gap | Evidence | Target |
|---|---|---|---|---|---|
| G1 | Critical | Gap | **Parents schema mismatch** | `routes/parents.js` uses `parents.student_id/full_name/relationship` + no `student_parents`; live `parents` has `first_name/last_name/relation`, NOT NULL `first_name/last_name`, no `student_id`. | rewrite `parents.js`: `parents.first_name/last_name/relation`, `student_parents` insert, `first_name`+`last_name`, `relation`; `phone` optional. |
| G2 | Critical | Gap | **Parents ID validation numeric-only** | local `isValidId=/^[1-9]\d*$/`; `students.id` UUID. **verified `400`.** | use shared `utils/validators.isValidId`. |
| G3 | Critical | Gap | **`last_name` NOT NULL but `POST` only checks `firstName`** | **verified `500`.** UI marks last name optional. | require `lastName`, or `''`, or DB `NOT NULL`→allow; pick contract. |
| G4 | Critical | Gap | **Status enum mismatch** | `student_status` lowercase 4; `PATCH` no check; `PUT status` no check; **EditStudent sends `Active`/`Inactive`.** **verified `500`.** Registry `Inactive`. | normalize lowercase; reject `inactive`→`active|withdrawn`; `student_status`-validate; frontend fix. |
| G5 | High | Gap | **`PUT` no validation** | empty `firstName`→`200`; empty `ADM`→`200`; bad `dateOfBirth`→`500`; `last_name=null`→`500`; `class_id` bad→`500`; `gender` not lowercased; `status` not checked. | reuse `POST` validators; reject empty `first_name`; `isValidDate`; UUID-check `class_id/section_id`; `gender.toLowerCase()`. |
| G6 | High | Gap | **`PATCH /status` no validation** | `status||'active'`; `banana`→`500`. message echoes raw. | `isValidStudentStatus`. |
| G7 | High | Gap | **No RBAC on `/api/students*`** | only `authenticateToken`. any role can write. matrix claims `admin`. frontend `RoleGate` auth-only. | `requireRole` admin roles for `POST/PUT/PATCH/DELETE` + parents; read role list. |
| G8 | High | Gap | **No audit logging** | `students.js`/`parents.js` don't call `logAudit`. | audit `CREATE/UPDATE/STATUS_CHANGE/ARCHIVE` + parents. |
| G9 | Medium | Gap | **`student_id` generation** | `STU-${Date.now().slice(-6)}`; global UNIQUE; `23505`→misleading `409`; `student_code_seq` unused. | use `student_code_seq`/`uuid`; distinguish `23505` constraint; per-tenant. |
| G10 | Medium | Partial | **EnrollStudent shell** | no save; hardcoded; not `/api/admin/enrollment`. | wire to `POST /api/admin/enrollment` or remove; load real history `student_enrollments`. |
| G11 | Medium | Partial | **ParentGuardianManagement local-only + UUID/number** | `Number(id)`→NaN; `id:number`; edit/delete local; `fullName` vs "User ID"; `phone` `0000000000`; `isPrimary/isBilling` not sent; `student_parents` unused. | fix types; wire `PUT/DELETE`; send `is_primary`; persist `student_parents`. |
| G12 | Medium | Gap | **RegisterStudent unbound fields** | Admission Date/Status/Nationality/National ID/SSO not sent; `lastName` optional UI→500; no `classId/sectionId`. | bind + send; require `lastName`. |
| G13 | Medium | Partial | **EditStudent unbound + status case** | Title/Nationality/NationalID/AdmissionDate/SSO unbound; `Active/Inactive`; `section` text not `section_id`. | bind; fix status; `sectionId`. |
| G14 | Medium | Partial | **Registry search/pagination** | search not wired; static pagination; `created_at` vs `admission_date`; `Inactive`. | wire `search`; `page/limit`+total; `admission_date`. |
| G15 | Low | Partial | **`GET /students` duplicates** | `LEFT JOIN student_enrollments` unfiltered. | `DISTINCT ON` / filter latest active enrollment. |
| G16 | Low | Partial | **`fetchStudents` mock fallback** | `lib/api/students.ts`; conflicts matrix. | remove. |
| G17 | Low | Gap | **`updated_at` no trigger** | only API. | DB trigger. |
| G18 | Low | Gap | **`tenant_id` nullable** | DB; API always sets. | `NOT NULL`. |
| G19 | Low | Gap | **`student_status` no `inactive`** | UI `Inactive`. | add or map. |
| G20 | Info | Baseline | **Soft delete** | `DELETE`→`withdrawn`. | keep + restore. |
| G21 | Info | Gap | **`PUT` can't update all columns** | `national_id`,`admission_date`,`city/state/country`,`pin_code`,`avatar_url`,`emergency_contact_phone`,`user_id`,`student_id`. | extend. |

---

## 3. Positive Scenarios

Tag **[Implemented]/[Partial]/[Gap]**. Each scenario = **Steps** + **Expected** + **How to verify** + **Layer**.

### 3.1 Frontend (React + Zustand)

#### 3.1.1 Navigation & rendering

| ID | Scenario | Steps | Expected | Layer | Tag |
|---|---|---|---|---|---|
| FE-P-01 | **Open Students menu** | Authenticated → sidebar **STUDENTS & PARENTS → Students**. | `/students`, `StudentRegistry`, breadcrumb `Students & Parents / Students`, title `Students`. `RoleGate` `isLoading`→spinner; then content. | FE | Implemented |
| FE-P-02 | **Stats cards** | `GET /api/students` returns rows. | 4 cards: Total=`students.length`; Active=`status.toLowerCase()==='active'`; Transferred; Withdrawn. Recomputed via `useMemo`. | FE | Implemented |
| FE-P-03 | **Table render** | Rows present. | Columns Student ID(`admission_number||id`), Name(`first last`.trim()||`Student`), Gender (capitalized or `—`), DOB(`toLocaleDateString` or `—`), Class(`class_name section`.join(' ')||`Unassigned`), Admission Date(`created_at`.toLocaleDateString()||`—`), Status badge; Actions **Edit**/**Enroll**. `motion.tr`. `key=rawId`. | FE | Partial |
| FE-P-04 | **Loading state** | Slow `GET /students`. | `loading=true`; `Loader2` + "Loading students..."; `colSpan=8`. `setLoading` in `finally`. | FE | Implemented |
| FE-P-05 | **Empty state** | `GET` returns `[]`. | `No students found.`; stats 0; pagination `0 to 0 of 0`. | FE | Implemented |
| FE-P-06 | **Error state** | `GET` rejects. | `toast.error(err.message||'Failed to load students')`; `loading=false`; table empty. (401→silent refresh→maybe `/login`.) | FE | Implemented |
| FE-P-07 | **Sorting** | Click a column header. | toggle `asc`→`desc`→…; `sortConfig`; `localeCompare`-less `<`/`>`; re-sorts `sortedData`. Applies after filter. | FE | Implemented |
| FE-P-08 | **Class filter** | choose class. | `classFilter`; `'All Classes'` or exact `s.class` match; options built from distinct `s.class`. | FE | Implemented |
| FE-P-09 | **Status filter** | choose `Active/Transferred/Withdrawn/Inactive`. | `status.toLowerCase()===filter.toLowerCase()`. **`Inactive` matches nothing** (`student_status` no `inactive`). `graduated` not listed. | FE | Partial |
| FE-P-10 | **Register Student button** | click. | `navigate('/students/register')`. | FE | Implemented |
| FE-P-11 | **Edit action** | click Edit. | `navigate('/students/${rawId}/edit')`. | FE | Implemented |
| FE-P-12 | **Enroll action** | click Enroll. | `navigate('/students/${rawId}/enroll')`. | FE | Implemented |
| FE-P-13 | **Parent/Guardian menu** | `/students/parents`. | `ParentGuardianManagement`; `/students` active-state excludes when on `/students/parents`. | FE | Implemented |
| FE-P-14 | **Auth from Zustand** | valid session. | `useAuthStore.isAuthenticated`; `session`; `api` sends `Bearer`+`X-Tenant-ID`. No student-specific store. | FE | Implemented |
| FE-P-15 | **`api` silent refresh** | `GET /students` → `401`. | `POST /auth/refresh`, retry once `_retry`; else clear storage + `/login`. | FE | Implemented |

#### 3.1.2 Register Student (positive)

| ID | Scenario | Steps | Expected | Layer | Tag |
|---|---|---|---|---|---|
| FE-P-20 | **Happy-path register** | `/students/register`; admission + firstName + **lastName** + className (+section + gender + DOB + email + phone + address); **Save Student**. | required check passes; `api.post('/students', {...trimmed})`; `toast.success('Student registered successfully')`; `navigate('/students')`; `saving` disables button "Saving...". | FE+BE | **Partial** (requires backend `lastName`; UI doesn't require it — see G3) |
| FE-P-21 | **Defaults** | open form. | `admissionNumber='ADM-'+Date.now().slice(-6)`, `className='Grade 1'`, `section='A'`, gender `''`, rest `''`. | FE | Implemented |
| FE-P-22 | **Optional omission** | leave optional blank. | `lastName`→`undefined`, `dateOfBirth`→`undefined`, `gender`→`undefined`, `section`→`undefined`, `email/phone/address`→`undefined`. (But `lastName`→**`500`**; G3.) | FE | Partial |
| FE-P-23 | **Gender** | choose Male/Female/Other. | sent `toLowerCase()`. `— Select —`→`undefined`. | FE | Implemented |
| FE-P-24 | **Cancel** | **Cancel**. | `navigate(-1)`. no API. | FE | Implemented |
| FE-P-25 | **Admission number required** | clear. | `toast.error('Admission number, first name, and class are required.')`; no API. | FE | Implemented |
| FE-P-26 | **Class required** | clear. | same toast; no API. (Backend doesn't require className; FE does.) | FE | Implemented |
| FE-P-27 | **Backend `className` not required** | (via API) omit `className`. | backend `201`; `class_name=null`. | BE | Implemented |

#### 3.1.3 Edit Student (positive)

| ID | Scenario | Steps | Expected | Layer | Tag |
|---|---|---|---|---|---|
| FE-P-30 | **Load prefill** | `/students/:id/edit`. | `loading` spinner; `GET /students/:id`; `s.student||s.data`; prefill `admissionNumber,firstName,lastName,dateOfBirth(YYYY-MM-DD),gender,className,section,status`. `status`→`form.status`. | FE | Implemented |
| FE-P-31 | **Happy-path edit** | change fields; **Save Changes**. | `api.put('/students/:id', {admissionNumber,firstName,lastName,dateOfBirth||undefined,gender||undefined,className,section||undefined,status})`; `toast.success('Student updated')`; `navigate('/students')`; `saving`. | FE+BE | **Partial** (status case bug G4; `section` text; unbound fields G13) |
| FE-P-32 | **`dateOfBirth` clear** | clear. | `undefined`; **no DB change**. | FE | Partial |
| FE-P-33 | **`gender` clear** | `—`. | `gender: undefined`. | FE | Implemented |
| FE-P-34 | **Cancel** | **Cancel**. | `navigate(-1)`. | FE | Implemented |
| FE-P-35 | **Load error** | `GET` rejects. | `toast.error('Failed to load student')`; `loading=false`. | FE | Implemented |

#### 3.1.4 Enroll Student (positive, limited)

| ID | Scenario | Steps | Expected | Layer | Tag |
|---|---|---|---|---|---|
| FE-P-40 | **Open enroll page** | `/students/:id/enroll`. | `GET /students/:id`; `.student`; synthetic history. | FE | Implemented |
| FE-P-41 | **History row** | student loaded. | `{year:'2025-2026', class:class_name||'Enrolled Class', enrollDate:admission_date?.slice(0,10)||'Active', exitDate:'Present', status:status||'Active'}`. | FE | Partial |
| FE-P-42 | **Sort history** | click header. | toggle sort on synthetic data. | FE | Implemented |
| FE-P-43 | **Cancel** | **Cancel**. | `navigate(-1)`. | FE | Implemented |
| FE-P-44 | **"Save for Authorization"** | click. | **Nothing.** (`no onClick`.) | FE | **Gap** (G10) |
| FE-P-45 | **Real enrollment** | use `/admin/enrollment`. | `POST /api/admin/enrollment`. (not this page.) | FE+BE | Baseline (XMOD) |

#### 3.1.5 Parent / Guardian (positive, limited)

| ID | Scenario | Steps | Expected | Layer | Tag |
|---|---|---|---|---|---|
| FE-P-50 | **Load students + first** | open `/students/parents`. | `GET /students`; `selectedStudentId=rows[0].id`; then `GET /students/:id/parents`. (UUID/number bug G11; backend G1/G2.) | FE | **Partial** |
| FE-P-51 | **Switch student** | pick. | `setSelectedStudentId(...)`. **`Number(uuid)`→NaN.** reload parents. (G11.) | FE | **Gap** |
| FE-P-52 | **Parents table** | parents returned. | map `id,full_name||'Parent',relationship||'Guardian',phone,email`; `isPrimary/isBilling=idx===0`. sortable. (backend `full_name`/`relationship` absent G1.) | FE | **Partial** |
| FE-P-53 | **Add parent (API)** | **Add Parent**; `userId`(→fullName), relationship, phone, email; **Add for Authorization**. | required `userId&&relationship&&selectedStudentId`; `api.post('/students/:id/parents',{fullName,relationship,phone:phone||'0000000000',email||undefined})`; append; `toast.success`. (backend G1/G2.) | FE+BE | **Partial** |
| FE-P-54 | **Relationship** | choose. | `Father/Mother/Guardian/Other`. (backend lowercases; allowed.) | FE | Implemented |
| FE-P-55 | **Primary/Billing toggle** | toggle. | local `primaryContact/billingContact`. **not sent.** | FE | **Gap** |
| FE-P-56 | **Cancel** | **Cancel**. | reset fields; `showAddForm=false`. | FE | Implemented |
| FE-P-57 | **Edit parent** | **Edit**. | prefill; `editingId`. **local-only `setLinkedParents`. no API.** | FE | **Gap** |
| FE-P-58 | **Delete parent** | **Delete**→**Yes, Remove**. | confirmation; **local `filter`. no API.** | FE | **Gap** |
| FE-P-59 | **Empty** | no students / no parents. | `No students available`; empty table. (hardcoded pagination). | FE | Partial |

### 3.2 Backend (Express + PostgreSQL)

#### 3.2.1 `GET /api/students`

| ID | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| BE-P-01 | **List all** | auth; `GET /api/students`. | `200`,`count`,`students`,`data`. tenant. `ORDER BY created_at DESC`. COALESCE. | Implemented |
| BE-P-02 | **Filter status** | `?status=active`. | `AND s.status=$n`. | Implemented |
| BE-P-03 | **Filter class_id** | `?class_id=<uuid>`. | `(s.class_id=$n OR cm.id=$n)`. | Implemented |
| BE-P-04 | **Filter section_id** | `?section_id=<uuid>`. | `(s.section_id=$n OR sec.id=$n)`. | Implemented |
| BE-P-05 | **Combined filters** | +status+class+section. | AND. | Implemented |
| BE-P-06 | **Empty** | none. | `200 count:0`. | Implemented |
| BE-P-07 | **Parents mounted** | `/api/students/:studentId/parents`. | `mergeParams`. | Implemented (broken G1/G2) |

#### 3.2.2 `POST /api/students`

| ID | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| BE-P-10 | **Minimal create** | `{admissionNumber,firstName,lastName}`. | `201`,`student`,`data`. `status='active'`. `student_id=STU-…`. `admission_number.trim()`,`first_name.trim()`,`last_name.trim()`. `admission_date`=CURRENT_DATE. `created_at/updated_at=now()`. `tenant_id`. | Implemented (verified `201`) |
| BE-P-11 | **Full create** | +`dateOfBirth,gender,className,section,classId,sectionId,rollNumber,email,phone,address,bloodGroup`. | `201`. `gender.toLowerCase()`. `class_id/section_id`. FK valid. | Partial |
| BE-P-12 | **snake_case** | `admission_number,first_name,last_name,date_of_birth,class_name,class_id,section_id,roll_number,blood_group`. | `201`. aliases. | Implemented |
| BE-P-13 | **`admissionNumber`+`admission_number` both** | both. | `admissionNumber || admission_number`. | Implemented |
| BE-P-14 | **`section`** | `section`. | `sName?.trim()`. | Implemented |
| BE-P-15 | **`className` omitted** | omit. | `201`,`class_name=null`. (FE requires; BE doesn't.) | Implemented |
| BE-P-16 | **`gender` omitted** | omit. | `gender=null`. | Implemented |
| BE-P-17 | **`email`/`phone`/`address` omitted** | omit. | null. no validation. | Implemented |
| BE-P-18 | **`bloodGroup`** | `bloodGroup`. | `blood_group`. ≤5. no check. | Implemented |
| BE-P-19 | **`rollNumber`** | `rollNumber`. | `roll_number`. | Implemented |
| BE-P-20 | **`classId`/`sectionId`** | valid UUIDs. | `class_id`/`section_id`. FK. | Partial (no UUID check G5) |
| BE-P-21 | **trimming** | padded. | `admNo.trim()`,`fName.trim()`,`lName?.trim()`, etc. | Implemented |
| BE-P-22 | **duplicate admission** | existing same tenant. | `409 "This admission number already exists for this school."` (`23505`). **verified.** | Implemented |
| BE-P-23 | **duplicate case-insensitive** | `ADM` vs `adm`. | `409`. `LOWER`. **verified.** | Implemented |
| BE-P-24 | **duplicate across tenant** | same `ADM` other tenant. | `201`. partial index per-tenant. | Implemented |
| BE-P-25 | **NULL admission** | (not via `POST`; via `PUT`) `admission_number=null`. | partial index ignores. multiple NULLs ok. | Baseline |

#### 3.2.3 `GET /api/students/:id`

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P-30 | UUID id, in tenant. | `200`,`student`,`data`. `s.*`+COALESCE class/section. | Implemented |
| BE-P-31 | numeric id `1`. | `isValidId` numeric → query `id=1`. (no match on UUID table→`404`.) | Partial |
| BE-P-32 | not found / other tenant. | `404`. | Implemented |
| BE-P-33 | `GET /api/students/<student_id>` (`STU-…`) not `id`. | `400`. (`isValidId`.) | Implemented |

#### 3.2.4 `PUT /api/students/:id`

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P-40 | **Partial update one field**. | `200`. `updated_at=NOW()`. only mapped cols. | Implemented |
| BE-P-41 | **Multiple fields.** | `200`. | Implemented |
| BE-P-42 | **aliases.** | `admissionNumber/admission_number`, etc. first wins. | Implemented |
| BE-P-43 | **`status`** valid lowercase. | `200`. `student_status`. | Implemented |
| BE-P-44 | **`gender`.** | set as-is. **not lowercased.** | Partial |
| BE-P-45 | **`class_name`/`section`.** | text. | Implemented |
| BE-P-46 | **`class_id`/`section_id`.** valid UUID/null. | FK. (no pre-check G5.) | Partial |
| BE-P-47 | **`blood_group`.** | ≤5. | Implemented |
| BE-P-48 | **unknown keys.** | ignored. if no mapped keys→`400 No valid fields to update.`. | Implemented |
| BE-P-49 | **duplicate admission.** | `409 Admission number conflict.`. | Implemented |
| BE-P-50 | **not found.** | `404`. | Implemented |
| BE-P-51 | **`PUT` empty body `{}`.** | `400`. | Implemented |

#### 3.2.5 `PATCH /api/students/:id/status`

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P-60 | **`{status:'active'}`.** | `200`. | Implemented |
| BE-P-61 | **`{status:'withdrawn'|'transferred'|'graduated'}`.** | `200`. | Implemented |
| BE-P-62 | **`{}` / missing / `''`.** | `status||'active'`→`'active'`. `200`. | Partial |
| BE-P-63 | **not found.** | `404`. | Implemented |
| BE-P-64 | **invalid id.** | `400`. | Implemented |

#### 3.2.6 `DELETE /api/students/:id`

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P-70 | **soft delete.** | `200`,`student status='withdrawn'`. `updated_at=NOW()`. no cascade. reversible via `PATCH`. | Implemented |
| BE-P-71 | **already withdrawn.** | `200`. | Implemented |
| BE-P-72 | **not found.** | `404`. | Implemented |
| BE-P-73 | **invalid id.** | `400`. | Implemented |
| BE-P-74 | **restore.** | `PATCH status:'active'`. | Partial |

#### 3.2.7 Parents API (`/api/students/:studentId/parents`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P-80 | **GET list.** | `200`,`count`,`parents`,`ORDER BY id`. student in tenant. | **Partial (G1 schema; G2 id)** |
| BE-P-81 | **POST add.** | `201`,`parent`. `fullName.trim`,`relationship.toLowerCase`,`phone.trim`,`email/occupation/address.trim||null`. tenant from student. relationship∈father/mother/guardian/other. | **Partial (G1/G2)** |
| BE-P-82 | **`phone` required.** | non-empty string. (frontend `0000000000`.) | Implemented (then G1) |
| BE-P-83 | **`email`/`occupation`/`address` optional strings.** | `isOptionalString`. | Implemented (then G1) |
| BE-P-84 | **student not found.** | `404`. | Implemented (numeric id G2 first) |
| BE-P-85 | **invalid `studentId`.** | `400`. **UUID→400 verified.** | **Gap (G2)** |
| BE-P-86 | **`relationship` case.** | `Father`→`father`. | Implemented (then G1) |

### 3.3 Database (PostgreSQL)

| ID | Scenario | Steps (SQL/API) | Expected | Tag |
|---|---|---|---|---|
| DB-P-01 | **`students` insert minimal.** | `INSERT ... (tenant_id,student_id,first_name,last_name)`. | `id` default v4; `status='active'`; `admission_date=CURRENT_DATE`; `created_at/updated_at=now()`. | Implemented |
| DB-P-02 | **defaults.** | inspect `information_schema`. | verified live. | Baseline |
| DB-P-03 | **`student_id` unique.** | duplicate. | `23505 students_student_id_key`. | Implemented |
| DB-P-04 | **admission unique per tenant ci.** | `uq_students_tenant_admission`. duplicate `LOWER`. | `23505`. | Implemented |
| DB-P-05 | **admission NULL multiple.** | `admission_number=NULL`. | partial index → multiple ok. | Implemented |
| DB-P-06 | **`admission_number=''`.** | empty. | not null → included in index; second `''`→`23505`. | Partial |
| DB-P-07 | **`student_status`.** | `'active'`. | enum. | Implemented |
| DB-P-08 | **FK `tenant_id`.** | valid. | `ON DELETE CASCADE`. | Implemented |
| DB-P-09 | **FK `class_id`.** | `class_masters`. `ON DELETE SET NULL`. | nulls on class delete. | Implemented |
| DB-P-10 | **FK `section_id`.** | `sections`. `ON DELETE SET NULL`. | nulls on section delete. | Implemented |
| DB-P-11 | **FK `user_id`.** | `users`. `ON DELETE SET NULL`. | nulls on user delete. | Implemented |
| DB-P-12 | **`student_enrollments`.** | unique(student,year); status CHECK; exit≥enroll; FK cascade. | `024`. | Implemented (not via `/api/students`) |
| DB-P-13 | **`parents`.** | `first_name/last_name NOT NULL`. | `student_parents`. | **Partial (G1)** |
| DB-P-14 | **`student_parents`.** | PK; CASCADE; `is_primary`. |. | Implemented (not used) |
| DB-P-15 | **downstream FKs.** | `student_id`. | mostly CASCADE. soft delete→no cascade. | Implemented |
| DB-P-16 | **`updated_at`.** | API `NOW()`. | no trigger. | Partial (G17) |
| DB-P-17 | **`audit_logs`.** |. | `/api/students` doesn't write. | Gap (G8) |

---

## 4. Negative Scenarios

### 4.1 Frontend

| ID | Scenario | Trigger | Expected | Tag |
|---|---|---|---|---|
| FE-N-01 | **Required admission number** | empty. | toast; no API. | Implemented |
| FE-N-02 | **Required first name** | empty. | toast; no API. | Implemented |
| FE-N-03 | **Required class (Register)** | empty. | toast; no API. | Implemented |
| FE-N-04 | **Whitespace-only** | `'   '`. | `.trim()`→empty→toast. | Implemented |
| FE-N-05 | **Last name not required (UI) but backend NOT NULL** | omit. | UI allows; **backend `500`.** (G3.) | **Gap** |
| FE-N-06 | **Edit: first/last name cleared** | empty. | UI allows; `PUT` `firstName:''`→**`200`!**; `lastName:''`→`''`. `lastName:undefined`. (G5.) `lastName` marked `*`. | **Gap** |
| FE-N-07 | **Edit status `Inactive`** | select. | **`500` enum.** (G4.) | **Gap** |
| FE-N-08 | **Edit status `Active`** | select. | **`500` enum `student_status:'Active'`.** (G4.) verified. | **Gap** |
| FE-N-09 | **`gender` invalid** | (not via UI). | UI constrained; API `gender` any ≤10. | Partial |
| FE-N-10 | **`dateOfBirth` invalid** | type=`date`. | UI prevents; API `500`. | Partial |
| FE-N-11 | **Search no-op** | type. | nothing. | **Gap (G14)** |
| FE-N-12 | **Pagination no-op** | Previous/Next. | disabled. | **Gap (G14)** |
| FE-N-13 | **`Inactive` filter** | select. | no matches. | **Partial (G19)** |
| FE-N-14 | **Save for Authorization** | click. | nothing. | **Gap (G10)** |
| FE-N-15 | **Add parent required** | missing userId/relationship. | toast `Parent name, relationship, and student are required.` | Implemented |
| FE-N-16 | **Parent `Number(uuid)`** | switch. | `NaN`→`/students/NaN/parents`. | **Gap (G11)** |
| FE-N-17 | **Parent edit/delete local** |. | no API; reload loses. | **Gap (G11)** |
| FE-N-18 | **Parent delete cancel** | **No, Cancel**. | `deletingId=null`. no API. | Implemented |
| FE-N-19 | **Parent API error** | backend `500`. | `toast.error`; `setLinkedParents([])`. | Implemented (but backend G1) |
| FE-N-20 | **`401`** | no/expired token. | silent refresh→`/login`. | Implemented |
| FE-N-21 | **`403`** |. | `window.location.href='/403'`. (no RBAC BE; only auth.) | Partial (G7) |
| FE-N-22 | **`404` student** | `/students/<bad>/edit`. | `GET` `400/404`→toast; empty form. | Partial |
| FE-N-23 | **Network/500** |. | `toast.error(message)`. `normalizeApiError`. | Implemented |
| FE-N-24 | **Double-submit** | rapid. | `saving` disables; but no idempotency; duplicate `ADM`→`409`. | Partial |
| FE-N-25 | **`err.message` vs normalized** |. | `api` rejects `{message}`. | Implemented |

### 4.2 Backend (Express)

| ID | Scenario | Trigger | Expected HTTP/body | Tag |
|---|---|---|---|---|
| BE-N-01 | **no token**. | `401 {success:false,message:'Authentication required.'}`. | Implemented |
| BE-N-02 | **expired/invalid token**. | `401 'Token expired or invalid.'`. | Implemented |
| BE-N-03 | **`tokenType!=='access'`.** | `401`. | Implemented |
| BE-N-04 | **no tenantId.** | `401`. | Implemented |
| BE-N-05 | **JWT_SECRET missing/short.** | `500 'Authentication configuration error.'`. | Implemented |
| BE-N-06 | **wrong role**. | **still `201/200`!** no `requireRole`. | **Gap (G7)** |
| BE-N-07 | **`POST` missing admissionNumber.** | `400 'Admission number is required.'`. | Implemented |
| BE-N-08 | **`POST` admissionNumber non-string.** | `400`. | Implemented |
| BE-N-09 | **`POST` admissionNumber `'   '`.** | `400`. | Implemented |
| BE-N-10 | **`POST` `admissionNumber=''`.** | `400`. | Implemented |
| BE-N-11 | **`POST` missing firstName.** | `400 'First name is required.'`. | Implemented |
| BE-N-12 | **`POST` firstName non-string/`''`.** | `400`. | Implemented |
| BE-N-13 | **`POST` missing lastName.** | **`500` `23502`.** (only `first_name`/`last_name` NOT NULL; only `firstName` checked.) **verified.** | **Gap (G3)** |
| BE-N-14 | **`POST` `lastName=null`.** | **`500`.** | **Gap (G3)** |
| BE-N-15 | **`POST` `lastName=''`.** | `''`. `201`. (NOT NULL allows `''`.) | Partial |
| BE-N-16 | **`POST` duplicate admission.** | `409`. | Implemented |
| BE-N-17 | **`POST` duplicate `student_id`.** | `23505`→`409` **misleading admission msg**. | **Partial (G9)** |
| BE-N-18 | **`POST` invalid `dateOfBirth`.** | **`500` `22P02`.** | **Gap (G5)** |
| BE-N-19 | **`POST` `classId` non-UUID.** | **`500` `22P02`.** | **Gap (G5)** |
| BE-N-20 | **`POST` `classId` unknown UUID.** | **`500` `23503`.** | **Gap (G5)** |
| BE-N-21 | **`POST` `sectionId` non-UUID/unknown.** | **`500`.** | **Gap (G5)** |
| BE-N-22 | **`POST` `gender` length>10.** | **`500` `22001`.** | Partial |
| BE-N-23 | **`POST` `bloodGroup` length>5.** | **`500` `22001`.** | Partial |
| BE-N-24 | **`POST` `email` invalid.** | **`201`.** no check. | **Gap** |
| BE-N-25 | **`POST` `status` provided.** | **ignored; `active`.** | Partial |
| BE-N-26 | **`POST` `student_id` provided.** | **ignored.** generated. | Partial |
| BE-N-27 | **`POST` `admission_date` provided.** | **ignored.** default. | Partial |
| BE-N-28 | **`PUT` invalid id.** | `400`. | Implemented |
| BE-N-29 | **`PUT` not found/other tenant.** | `404`. | Implemented |
| BE-N-30 | **`PUT` `{}`.** | `400 No valid fields to update.`. | Implemented |
| BE-N-31 | **`PUT` only unknown keys.** | `400`. | Implemented |
| BE-N-32 | **`PUT` `firstName:''`.** | **`200`.** sets `''`. | **Gap (G5)** |
| BE-N-33 | **`PUT` `firstName:null`.** | **`500` `23502`.** | **Gap (G5)** |
| BE-N-34 | **`PUT` `lastName:null`.** | **`500` `23502`.** | **Gap (G5)** |
| BE-N-35 | **`PUT` `admissionNumber:''`.** | **`200`.** `''`. | **Gap (G5)** |
| BE-N-36 | **`PUT` `admissionNumber:null`.** | `200`. nullable. | Partial |
| BE-N-37 | **`PUT` duplicate admission.** | `409 Admission number conflict.`. | Implemented |
| BE-N-38 | **`PUT` invalid `dateOfBirth`.** | **`500` `22P02`.** **verified.** | **Gap (G5)** |
| BE-N-39 | **`PUT` invalid `status`.** | **`500` `22P05`.** **verified.** | **Gap (G4/G6)** |
| BE-N-40 | **`PUT` `status='Active'`.** | **`500`.** verified. | **Gap** |
| BE-N-41 | **`PUT` `status='inactive'.** | **`500`.** verified. | **Gap** |
| BE-N-42 | **`PUT` invalid `class_id`.** | **`500` `22P02`/`23503`.** | **Gap (G5)** |
| BE-N-43 | **`PUT` `gender`.** | not lowercased; any ≤10. | Partial |
| BE-N-44 | **`PUT` `national_id`/`admission_date`/`city`/etc.** | ignored or `400`. | Partial (G21) |
| BE-N-45 | **`PATCH status` invalid.** | **`500`.** verified `banana`. | **Gap (G6)** |
| BE-N-46 | **`PATCH status` missing.** | `'active'`. | Partial |
| BE-N-47 | **`PATCH` invalid id.** | `400`. | Implemented |
| BE-N-48 | **`PATCH` not found.** | `404`. | Implemented |
| BE-N-49 | **`DELETE` invalid id.** | `400`. | Implemented |
| BE-N-50 | **`DELETE` not found.** | `404`. | Implemented |
| BE-N-51 | **`DELETE` hard delete attempt `?hard=true`.** | ignored; soft. | Partial |
| BE-N-52 | **Parents `studentId` UUID.** | **`400`.** verified. | **Gap (G2)** |
| BE-N-53 | **Parents `studentId` `'0'`/`''`.** | `400`. | Implemented |
| BE-N-54 | **Parents student not in tenant.** | `404`. (numeric id G2.) | Partial |
| BE-N-55 | **Parents missing `fullName`.** | `400`. | Implemented (then G1) |
| BE-N-56 | **Parents `fullName` non-string.** | `400`. | Implemented |
| BE-N-57 | **Parents missing `relationship`.** | `400`. | Implemented |
| BE-N-58 | **Parents `relationship` invalid.** | `400 'father, mother, guardian, or other.'`. | Implemented (then G1) |
| BE-N-59 | **Parents missing `phone`.** | `400`. | Implemented (then G1) |
| BE-N-60 | **Parents `phone` non-string/`''`.** | `400`. | Implemented |
| BE-N-61 | **Parents `email` non-string.** | `400`. | Implemented |
| BE-N-62 | **Parents `occupation`/`address` non-string.** | `400`. | Implemented |
| BE-N-63 | **Parents schema.** | **`500` `42703`.** | **Critical (G1)** |
| BE-N-64 | **Parents `first_name/last_name`.** | **`500` `23502`.** | **Critical (G1)** |
| BE-N-65 | **cross-tenant `:id`.** | `404`. no leak. | Implemented |
| BE-N-66 | **`X-Tenant-ID`.** | ignored on `/api/students`. | Partial |
| BE-N-67 | **invalid JSON.** | `500` (express error→handler) / `400`. | Partial |
| BE-N-68 | **body too large.** | `413`. | Baseline |
| BE-N-69 | **rate limit.** | `429`. | Implemented |
| BE-N-70 | **unknown route.** | `404 Route not found`. | Implemented |
| BE-N-71 | **DB down.** | `500`. `GET /api/health` `503`. | Implemented |

### 4.3 Database (PostgreSQL)

| ID | Scenario | SQL | Expected | Tag |
|---|---|---|---|---|
| DB-N-01 | **`first_name` NULL/empty.** | `NULL`. | `23502`. `''` ok. | Implemented |
| DB-N-02 | **`last_name` NULL.** | `NULL`. | `23502`. `''` ok. | Implemented |
| DB-N-03 | **`student_id` NULL.** | `NULL`. | `23502`. | Implemented |
| DB-N-04 | **`student_id` duplicate.** |. | `23505`. | Implemented |
| DB-N-05 | **`id` duplicate.** |. | `23505`. | Implemented |
| DB-N-06 | **admission dup same tenant ci.** |. | `23505 uq_students_tenant_admission`. | Implemented |
| DB-N-07 | **`status` invalid.** | `'inactive'`. | `22P05`. | Implemented |
| DB-N-08 | **`status` NULL.** | `NULL`. | **allowed!** (nullable). app always sets. | Partial |
| DB-N-09 | **`gender` len>10.** |. | `22001`. | Implemented |
| DB-N-10 | **`blood_group` len>5.** |. | `22001`. | Implemented |
| DB-N-11 | **`email` len>200.** |. | `22001`. | Implemented |
| DB-N-12 | **`date_of_birth` invalid.** | `'x'`. | `22P02`. | Implemented |
| DB-N-13 | **`date_of_birth` future.** |. | **allowed.** | **Gap** |
| DB-N-14 | **`class_id` unknown.** |. | `23503`. | Implemented |
| DB-N-15 | **`class_id` non-uuid.** |. | `22P02`. | Implemented |
| DB-N-16 | **`section_id` unknown.** |. | `23503`. | Implemented |
| DB-N-17 | **`tenant_id` unknown.** |. | `23503`. | Implemented |
| DB-N-18 | **`tenant_id` NULL.** |. | **allowed** (no NOT NULL). app sets. | Partial |
| DB-N-19 | **`user_id` unknown.** |. | `23503`. `ON DELETE SET NULL`. | Implemented |
| DB-N-20 | **`admission_number` len>50.** |. | `22001`. | Implemented |
| DB-N-21 | **`student_id` len>50.** |. | `22001`. | Implemented |
| DB-N-22 | **`roll_number` len>50.** |. | `22001`. | Implemented |
| DB-N-23 | **`address` huge.** |. | ok (text). | Implemented |
| DB-N-24 | **`student_enrollments` dup year.** |. | `23505`. | Implemented |
| DB-N-25 | **`student_enrollments.status`.** |. | `23514`. | Implemented |
| DB-N-26 | **`exit_date<enroll_date`.** |. | `23514`. | Implemented |
| DB-N-27 | **`enroll_date` NULL.** |. | `23502`. | Implemented |
| DB-N-28 | **`parents.first_name/last_name` NULL.** |. | `23502`. | Implemented |
| DB-N-29 | **`student_parents` dup.** |. | `23505`. | Implemented |
| DB-N-30 | **`student_parents` unknown student/parent.** |. | `23503`. | Implemented |
| DB-N-31 | **insert into `parents` w/ `student_id`.** |. | `42703`. | **Critical (G1)** |

---

## 5. Field-Level Validations

Notation: **FE** = currently enforced in UI; **FE?** = rendered but unbound/unsent; **BE** = backend; **DB** = database; **Target** = desired. "→500" = currently produces HTTP 500. "→200" = currently accepted.

### 5.1 Student fields (`students` / `POST` / `PUT`)

| Field | Label(s) | Required? | FE today | BE today (`POST`/`PUT`) | DB | Target + scenarios |
|---|---|---|---|---|---|---|
| `id` | — | — | `rawId`; `useParams id`. | `isValidId` numeric/UUID v1-5; `400`; `404`. | uuid PK `uuid_generate_v4`. | **FE-V-`id`-1** invalid→400; not-in-tenant→404; `STU-`→400; nil-UUID→400. |
| `student_id` | Student ID | (auto) | shows `admission_number||id`. | `POST` generated `STU-<6ms>`; **not updatable**; `PUT student_id` ignored. | `varchar(50)` NOT NULL UNIQUE. | **FE-V-`student_id`-1** display; **BE-V-`student_id`-1** dup→409(misleading G9); not settable. |
| `admission_number` | Admission Number | **Yes** (FE Register; BE `POST`); **Edit: not rendered**, loaded + re-sent unchanged | `POST` required; `PUT` not. trim. | `POST` required non-empty; **`PUT` no check; `''`→200; `null`→200;** `23505`→409 (`POST`"admission…", `PUT`"Admission number conflict."). alias. | `varchar(50)` nullable; **uq per-tenant lower; `''` in index.** | **FE-V-`admission_number`-1..n**: required POST; `PUT` reject empty; uniqueness; case-insensitive; max 50; trim. (G5) |
| `first_name` | First Name | **Yes** | Register required; Edit marked `*`, **not validated**; trim. | `POST` required non-empty; **`PUT` no check; `''`→200; `null`→500.** trim `POST`. | `varchar(100)` NOT NULL; `''` ok. | **FE-V-`first_name`-1..n**; **BE-V-`first_name`-1..n**; **DB-V-`first_name`-1**; max100. (G3/G5) |
| `last_name` | Last Name | FE **no** (Register optional; Edit `*` not validated); BE `POST` no; DB **yes** | trim; `undefined` if blank. | `POST` `lName?.trim()||null`→**500**; **`PUT` no check; `''`→''; `null`→500.** | `varchar(100)` **NOT NULL**; `''` ok. | **G3**: require or `''`; max100. **FE-V-`last_name`-1**. |
| `date_of_birth` / `dateOfBirth` | Date of Birth | no | `type=date`; `undefined` if clear; `YYYY-MM-DD`. | no check; `dob||null`; **→500**; `undefined`→no change on `PUT`. | `date`. no CHECK. | **BE-V-`date_of_birth`-1** `isValidDate`; no future; reasonable min; `22P02`. `PUT` clear→null. |
| `gender` | Gender | no | `—/Male/Female/Other` (Register) / `—/male/female/other` (Edit); `undefined`. | `POST` `toLowerCase()`; **`PUT` not**; no enum; any≤10. | `varchar(10)`. no CHECK. | **BE-V-`gender`-1** lowercase; `{male,female,other}`; `PUT` lowercase. |
| `class_name` / `className` | Class | **Yes (Register FE)**; no BE; Edit no | Register required trim; default `Grade 1`; **Edit text**; `PUT`. | `POST` `cName?.trim()||null`; `PUT` `class_name`. no check. COALESCE w/ `class_masters.name`. | `varchar(100)`. | **FE-V-`class_name`-1**; pair with `class_id`; max100. |
| `section` | Section | no | default `A`; `undefined` if empty; `PUT`. | `sName?.trim()`; `PUT`. COALESCE w/ `sections.name`. | `varchar(50)`. | max50; pair `section_id`. |
| `class_id` / `classId` | Class (link) | no | **not sent**; `PUT classId`. | `cId||null`; **no UUID check →500**; `PUT`. FK `class_masters` `ON DELETE SET NULL`. | uuid FK. | **BE-V-`class_id`-1** UUID+exists+same tenant. |
| `section_id` / `sectionId` | Section (link) | no | **not sent**; `PUT sectionId`. | `sId||null`; **no UUID check →500**; `PUT`. FK `sections`. | uuid FK. | **BE-V-`section_id`-1** UUID+exists+same tenant; section↔class match (in `/api/admin/enrollment`, **not** `/api/students`). |
| `roll_number` / `rollNumber` | Roll Number | no | not sent. | `rNo?.trim()||null`; `PUT`. | `varchar(50)`. **uniqueness per year+section in `/api/admin/enrollment`, not `/api/students`.** | **XMOD-V-`roll_number`-1**. |
| `email` | Email | no | `undefined`; `PUT`. | no validation; trim `POST`. COALESCE `users.email`. | `varchar(200)`. no CHECK. | **BE-V-`email`-1** `isValidEmail`; max200. |
| `phone` | Phone | no | `undefined`; `PUT`. | no validation; trim `POST`. COALESCE `users.phone`. | `varchar(50)`. no CHECK. | **BE-V-`phone`-1** format; max50. |
| `address` | Address | no | `undefined`. | trim `POST`; `PUT`. | text. | max. |
| `blood_group` / `bloodGroup` | Blood Group | no | not sent. | `bGroup?.trim()`. `PUT`. | `varchar(5)`. no CHECK. | **DB-V-`blood_group`-1** `{A,B,AB,O,A+,A-,B+,B-,AB+,AB-,O+,O-}`; max5. |
| `status` | Status | FE `*` (Register `Active/Inactive`, **unbound**; Edit `Active/Inactive`, bound); BE no | **not sent Register**; **Edit `Active/Inactive`→500**. | `POST` `'active'`; `PATCH status||'active'`; **`PUT` no check; `PATCH` no check→500.** | **enum `student_status` `active,transferred,graduated,withdrawn`.** nullable. | **G4/G6**: lowercase; `isValidStudentStatus`; reject `inactive`; frontend `active/withdrawn`. **FE-V-`status`-1, BE-V-`status`-1, DB-V-`status`-1.** |
| `admission_date` | Admission Date | FE `*` (**unbound, not sent**); BE no | not bound. registry shows `created_at`. | **not updatable; not readable via API.** | `date` default `CURRENT_DATE`. | **G12/G13/G14/G21**; expose; `isValidDate`. |
| `national_id` | National ID / Birth Cert No. | no | **unbound.** | not exposed. | `varchar(50)`. | **G12/G13/G21**. |
| `nationality` | Nationality | no | **unbound.** | not exposed. | n/a. | **G12/G13**. |
| `title` | Title | no | **unbound** (Edit). | n/a. | n/a. | **G13**. |
| `emergency_contact_phone` | Emergency Contact | no | not sent. | not exposed. | `varchar(50)`. | **G21**. |
| `avatar_url` | Photo | no | not sent. | not exposed on `/api/students`. | text. | `POST /api/admin/id-cards/students/:id/photo`. |
| `city/state/country/pin_code` | Address parts | no | not sent. | not exposed. |. | **G21**. |
| `user_id` | Portal Login (SSO User) | no | **unbound ("SSO populated later").** | not exposed/settable on `/api/students`. | uuid FK `users` `ON DELETE SET NULL`. | `student_users`. **G12/G13**. |
| `tenant_id` | — | (server) | `X-Tenant-ID`. | `req.user.tenantId`. not settable. | uuid FK `ON DELETE CASCADE`. | tenant isolation. |
| `created_at` | Admission Date (label) | — | shown from `created_at`. |. | `now()`. | **G14**: use `admission_date`. |
| `updated_at` | — | — |. | `NOW()`. | no trigger. | **G17**. |
| `guardian_name`/`house`/`bus_route` | — | no |. | not exposed. |. | ID-card. |
| **`fetchStudents` search/page/limit** | — | — | `search`,`page`,`limit`,`academic_year_id` sent. | **ignored.** |. | **G14/G16**. |

### 5.2 RegisterStudent-specific

| Field | State key | Sent to API? | Required (FE) | Notes |
|---|---|---|---|---|
| Admission Number* | `admissionNumber` | yes `admissionNumber` (trim) | yes | default `ADM-…`; backend re-checks. |
| First Name* | `firstName` | yes (trim) | yes | backend re-checks. |
| Last Name | `lastName` | `lastName`(trim)||`undefined` | **no** | **→500** (G3). |
| Date of Birth | `dateOfBirth` | `dateOfBirth`||`undefined` | no | type=date; no BE check. |
| Gender | `gender` | `toLowerCase()`||`undefined` | no | `— Select —`→undefined. |
| Nationality | — | **no** | no | **unbound.** |
| National ID / Birth Cert No. | — | **no** | no | **unbound.** |
| Class* | `className` | yes (trim) | yes | default `Grade 1`. **not `class_id`.** |
| Section | `section` | `section`(trim)||`undefined` | no | default `A`. |
| Admission Date* | — | **no** | (marked `*`, unbound) | **not sent.** |
| Status* `Active/Inactive` | — | **no** | (marked `*`, unbound) | **not sent; backend `active`.** |
| Portal Login (SSO User) | — | **no** | no | **unbound.** |
| Email | `email` | `email`(trim)||`undefined` | no | no format. |
| Phone | `phone` | `phone`(trim)||`undefined` | no | no format. |
| Address | `address` | `address`(trim)||`undefined` | no |. |
| Save Student | — | — | — | `saving`. `toast`. `navigate('/students')`. |
| Cancel | — | — | — | `navigate(-1)`. |

### 5.3 EditStudent-specific

| Field | State key | Sent? | Notes |
|---|---|---|---|
| Title | — | **no** | **unbound.** |
| First Name* | `firstName` | yes | not validated. |
| Class | `className` | yes | text `class_name`. not `class_id`. |
| Last Name* | `lastName` | yes | not validated. |
| Date of Birth | `dateOfBirth` | `dateOfBirth`||`undefined` | `YYYY-MM-DD`. clear→no change. |
| Gender | `gender` | `gender`||`undefined` | lowercase. |
| Nationality | — | **no** | unbound. |
| National ID / Birth Cert No. | — | **no** | unbound. |
| **Admission Number** | **not rendered in Edit**; loaded `s.admission_number`→`form.admissionNumber`, **sent back unchanged** in `PUT` | yes (unchanged value) | **No UI to change admission number;** `PUT` no check. (Register marks `*`; Edit marks **First/Last** `*`, **not** Admission.) |
| Admission Date* | — | **no** | unbound; `*`. |
| Status* `Active`/`Inactive` | `status` | yes `status` | **`500`** (G4). should be `active/withdrawn`. |
| Section | `section` | `section`||`undefined` | text. not `section_id`. |
| Portal Login (SSO) | — | **no** | unbound. |
| Save Changes / Cancel | — | — |. |

### 5.4 EnrollStudent-specific (field-level; **all unbound, nothing saved**)

| Field | Required(marked) | Bound? | Sent? | Today |
|---|---|---|---|---|
| Academic Year* | `*` | no | no | hardcoded `2025-2026/2024-2025`. |
| Class* | `*` | no | no | hardcoded `Grade 7A/Grade 6B`. |
| Enrollment No. | no | no | no | `ENROLLNO` note. |
| Enrollment Date* | `*` | no | no | `type=date`. |
| Exit Date | no | no | no | `type=date`. |
| Status* `Active/Completed/Withdrawn` | `*` | no | no | hardcoded. (note: `Completed` not `student_status`; `student_enrollments` uses `Promoted`…). |
| Save for Authorization | — | — | — | **no `onClick`.** |
| **Real enrollment** | — | — | — | `POST /api/admin/enrollment` `studentId,sectionId,academicYearId,classId,rollNumber`. |

### 5.5 Parent / Guardian field-level

| Field | State | Required(FE) | Sent? | BE | DB |
|---|---|---|---|---|---|
| User ID* (label) | `userId` | yes | **as `fullName`** | `fullName` required | parents `first_name/last_name` NOT NULL (**not `user_id`!** G1). |
| Relationship Type* | `relationship` | yes | yes `relationship` | ∈ father/mother/guardian/other | `relation`. (`student_parents`.) |
| phone | `phone` | no | `phone`||`'0000000000'` | **required non-empty** (frontend pads) | `phone`. |
| email | `email` | no | `email`||`undefined` | optional string | `email`. no format. |
| Primary Contact | `primaryContact` | no | **no** | n/a | `student_parents.is_primary`. |
| Billing Contact | `billingContact` | no | **no** | n/a | n/a. |
| occupation | — | no | no (not in UI) | optional | `occupation`. |
| address | — | no | no (not in UI) | optional | `address`. |
| `studentId` | `selectedStudentId` | — | path | **numeric-only `isValidId`** | `students.id` uuid. **`student_parents` not used.** |
| relationship `'Father'`→ |. |. | `toLowerCase()`. | `father`. |. |

---

## 6. Linkable (Cross-Module) Scenarios

`students.id` (UUID) is the **hub key**. Because `DELETE /api/students/:id` is **soft**, no FK cascade fires. Tenant isolation: child tables have `tenant_id` + `student_id`. **Status interplay:** `students.status` (`student_status`) vs `student_enrollments.status` (`Active/Promoted/…`) are distinct. Cross-module calls hit **other routers** (`/api/admin/*`, `/api/attendance/*`, `/api/finance/*`, `/api/transport/*`, `/api/hostel/*`, `/api/library/*`, `/api/certificates/*`, `/api/portal/*`, `/api/reports/*`, `/api/admissions/*`, `/api/communication/*`, `/api/lms/*`, `/api/exams/*`, `/api/id-cards`…), mostly `requireRole` + `logAudit`. **No transaction spans `/api/students` + child writes.**

Tag **XMOD-…**. "Verify link" = child row references `students.id`; `GET /api/students/:id` reflects updates; removing link (module API) doesn't delete student; withdrawn student still has child rows.

### 6.1 Students ↔ Enrollment (`student_enrollments`, `class_*`, `academic_years`, `sections`)

| ID | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| XMOD-ENR-01 | **Enroll student** | `POST /api/admin/enrollment {studentId,sectionId,academicYearId,classId?,rollNumber?}`. | `201`; `student_enrollments` `Active`; `UPDATE students SET class_id,section_id,class_name,section,roll_number`. `students.class_name` populated. `logAudit`. | Implemented (not via EnrollStudent page G10) |
| XMOD-ENR-02 | **`students` reflects class** | after enroll `GET /api/students`. | COALESCE `class_name/section/roll_number/class_id/section_id` from `student_enrollments` if `s.*` null. **`LEFT JOIN` unfiltered → duplicates if multiple enrollments.** | Partial (G15) |
| XMOD-ENR-03 | **`UNIQUE(student_id,academic_year_id)`.** | dup. | `409` (`existing.status!=='Withdrawn'`→`409 "already has a … enrollment"`; `Withdrawn`→`200 re-enrolled`). `23505`. | Implemented |
| XMOD-ENR-04 | **Roll uniqueness.** | same year+section roll. | `409 'Roll number already assigned in this section.'`. (API; no DB unique.) | Implemented |
| XMOD-ENR-05 | **Section capacity.** | `enrolled>=capacity`. | `409 'Section is at full capacity.'`. | Implemented |
| XMOD-ENR-06 | **Section↔class.** | `classId`≠section's. | `400 'Section does not belong to the selected class.'`. | Implemented |
| XMOD-ENR-07 | **Academic year.** | no offering. | `400 'No class-year offering…'`. | Implemented |
| XMOD-ENR-08 | **Archived year.** |. | `400 'Cannot enroll students in an Archived academic year.'`. | Implemented |
| XMOD-ENR-09 | **student not found.** |. | `404`. | Implemented |
| XMOD-ENR-10 | **`studentId` forms.** | UUID or `student_id`/`admission_number`. | `resolveStudentForEnrollment`. | Implemented |
| XMOD-ENR-11 | **Transfer.** | `POST /api/admin/enrollment/:id/transfer`. | `TransferredOut`; new `Active`. `students.class_*`. `logAudit`. | Implemented |
| XMOD-ENR-12 | **Bulk enroll.** | `POST /api/admin/enrollment/bulk`. max batch. | transactional. | Implemented |
| XMOD-ENR-13 | **Update enrollment.** | `PUT /api/admin/enrollment/:id`. | status CHECK; `exit_date>=enroll_date`. `logAudit`. | Implemented |
| XMOD-ENR-14 | **Withdraw student.** | `PATCH /api/students/:id/status {withdrawn}`. | `students.status=withdrawn`; **`student_enrollments` NOT auto-`Withdrawn`.** distinct. | Partial |
| XMOD-ENR-15 | **Soft-delete student w/ active enrollment.** | `DELETE /api/students/:id`. | `students.withdrawn`; **enrollment rows remain `Active`.** reconcile. | Partial |
| XMOD-ENR-16 | **Registry vs enrollment.** | `GET /api/students?status=active`. | `students.status`, not `student_enrollments.status`. | Baseline |

### 6.2 Students ↔ Parents / Guardians (`parents`, `student_parents`, `student_users`, `parent_users`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-PAR-01 | **Add parent.** | `POST /api/students/:studentId/parents`. | **Critical (G1/G2)** |
| XMOD-PAR-02 | **One primary.** | `student_parents.is_primary`. | **not enforced.** UI `idx===0`. **Gap.** |
| XMOD-PAR-03 | **Billing contact.** |. | **not modeled.** **Gap.** |
| XMOD-PAR-04 | **Remove parent link.** | delete `student_parents`. parent row remains. | **no `DELETE`.** **Gap.** |
| XMOD-PAR-05 | **Parent portal.** | `GET /api/portal/parent/students`. `parent_users`/`student_parents`. `parents.user_id`. | Partial. |
| XMOD-PAR-06 | **Cascade.** | `ON DELETE CASCADE` `student_parents`. soft student delete→no. `parents` cascade on tenant. | Implemented. |
| XMOD-PAR-07 | **Finance billing to parent.** | invoices→student; billing contact. | **not modeled.** |
| XMOD-PAR-08 | **Communication.** | notify parent. `communication`. | XMOD. |

### 6.3 Students ↔ Student Portal / Auth (`users`, `student_users`, `students.user_id`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-PORTAL-01 | **Link portal account.** | `students.user_id`→`users`. `student_users`. | **not via `/api/students`.** SSO unbound G12/G13. |
| XMOD-PORTAL-02 | **Student login.** | role `student`. `GET /api/portal/student/...`. | `portal`. |
| XMOD-PORTAL-03 | **`student` role can mutate students?!** | `POST /api/students`. | **no RBAC!** **Gap (G7).** |
| XMOD-PORTAL-04 | **Parent role can mutate students?!** |. | **Gap (G7).** |

### 6.4 Students ↔ Admissions (`admissions.converted_to`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-ADM-01 | **Convert admission→student.** | `admissions.converted_to`→`students.id`. `status='enrolled'`. creates student. | `admissions`. |
| XMOD-ADM-02 | **Student id available.** | `converted_to`. |. |
| XMOD-ADM-03 | **Student soft-delete.** | `converted_to`→`ON DELETE SET NULL`. | Partial. |

### 6.5 Students ↔ Academics (`assignments`, `assignment_submissions`, `exams`, `exam_results`, `report cards`, `electives`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-ACAD-01 | **Assignment submission.** | `assignment_submissions.student_id`. |. |
| XMOD-ACAD-02 | **Exam results.** | `exam_results.student_id`. `UNIQUE(exam_schedule_id,student_id)`. |. |
| XMOD-ACAD-03 | **Report card.** | `GET /api/exams/...`. `GET /api/academics/report-cards`. uses student. |. |
| XMOD-ACAD-04 | **Withdrawn student excluded from roster?** |. | **module-specific; not enforced by `/api/students`.** |
| XMOD-ACAD-05 | **`student_status` vs exam eligibility.** |. | not centrally enforced. |
| XMOD-ACAD-06 | **Cascade.** | `ON DELETE CASCADE`. soft delete→no. |. |

### 6.6 Students ↔ Attendance (`student_attendance`, `student_leave_requests`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-ATT-01 | **Mark attendance.** | `student_attendance`. `UNIQUE(student_id,date,subject_id)`. |. |
| XMOD-ATT-02 | **Leave request.** | `student_leave_requests`. |. |
| XMOD-ATT-03 | **Attendance for withdrawn.** |. | module-specific. |
| XMOD-ATT-04 | **Cascade.** | `ON DELETE CASCADE`. |. |

### 6.7 Students ↔ Finance (`invoices`, `payments`, `scholarships`, `fee_structures`)

| ID | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-FIN-01 | **Invoice.** | `invoices.student_id`. |. |
| XMOD-FIN-02 | **Payment.** | `payments.student_id`. |. |
| XMOD-FIN-03 | **Scholarship.** | `scholarships.student_id`. |. |
| XMOD-FIN-04 | **`class_id` fee structure.** | `fee_structures.class_master_id`. |. |
| XMOD-FIN-05 | **Student fees view.** | `GET /api/finance/student-fees`. |. |
| XMOD-FIN-06 | **Withdrawn student invoices.** | not auto-cancelled. |. |
| XMOD-FIN-07 | **Cascade.** | `ON DELETE CASCADE`. soft→no. |. |

### 6.8 Students ↔ Transport (`student_transport`, `routes`, `vehicles`)

`student_transport` `UNIQUE(student_id,academic_year_id)`. `GET/POST /api/transport/...`. Cascade. Not auto on student status change.

### 6.9 Students ↔ Hostel (`hostel_allocations`, `hostel_visitors`, `hostel_rooms`)

`hostel_allocations` `UNIQUE(student_id,academic_year_id)`; capacity; `check_in/out`. `hostel_visitors.student_id`. `gender` block maybe. Cascade.

### 6.10 Students ↔ Library (`library` checkouts) / LMS (`lms` submissions) / Certificates (`student_certificates`)

`student_certificates` `UNIQUE(tenant_id,certificate_number)`, `ON DELETE CASCADE`, `generation_status`. LMS. Library `student_id`. **`GET /api/certificates/...`.**

### 6.11 Students ↔ ID Cards (`id_cards`, `id_card_import_batches`, `id_card_print_batches`, photos)

`POST /api/admin/id-cards/bulk-issue`, `bulk-upload/import`, `POST /api/admin/id-cards/students/:studentId/photo`, `GET .../photo`. `id_cards.student_id ON DELETE CASCADE`. `avatar_url`. `student_code_seq`. **`POST /api/students` doesn't issue ID card.** `PUT /api/students` `status` change doesn't re-issue. **`/admin/id-cards`.**

### 6.12 Students ↔ Promotion (`promotion_records`, `POST /api/admin/promotion`)

`POST /api/admin/promotion`. `promotion_records`. `student_enrollments.status` `Promoted/Retained/Graduated`. `students.status='graduated'`. `logAudit`. **max batch.** Not via `/api/students`. **`student_status` `graduated` not in registry filter.**

### 6.13 Students ↔ Reports / Dashboard / Communication / Audit

`GET /api/reports/students`, `/api/dashboard`, `/api/communication`, `GET /api/audit`. `GET /api/students` source. **No audit from `/api/students`.**

### 6.14 Students ↔ Tenant (multi-tenancy)

`students.tenant_id`. `req.user.tenantId`. `WHERE tenant_id=$1`. `404` cross-tenant. `ON DELETE CASCADE`. **`student_id` global unique** (not per-tenant!) G9. **`admission_number` per-tenant.** `X-Tenant-ID` ignored on `/api/students`. `resolveTenant` not used. **`student_id` collisions across tenants** G9.

### 6.15 Cross-module negative scenarios

| ID | Scenario | Expected |
|---|---|---|
| XMOD-N-01 | **`studentId` from another tenant.** | `404`. no cross-tenant write. |
| XMOD-N-02 | **`class_id`/`section_id` other tenant.** | `23503`→`500`; `/api/admin/enrollment` `404`/`400`. |
| XMOD-N-03 | **`student_status` change doesn't cascade.** | children remain. |
| XMOD-N-04 | **soft delete doesn't cascade.** | children remain. |
| XMOD-N-05 | **`student_enrollments.status` invalid.** | `23514`. distinct from `student_status`. |
| XMOD-N-06 | **roll conflict.** | `/api/admin/enrollment` `409`. `/api/students` no. |
| XMOD-N-07 | **capacity.** | `/api/admin/enrollment` `409`. |
| XMOD-N-08 | **`student_id` global collision.** | `23505`. **G9.** |
| XMOD-N-09 | **Parent `studentId` UUID.** | **`400`.** **G2.** |
| XMOD-N-10 | **`student_parents` orphan.** | `23503`. `CASCADE`. |
| XMOD-N-11 | **`students.user_id` user deleted.** | `ON DELETE SET NULL`. |
| XMOD-N-12 | **`tenant` deleted.** | `ON DELETE CASCADE`. |

---

## 7. Non-Functional, Security, Accessibility & API-Contract

| Area | Current | Target / test |
|---|---|---|
| **AuthN** | `authenticateToken`. cookie `access_token` / `Bearer`. `tokenType==='access'`. `401`. silent refresh `/auth/refresh`. `JWT_SECRET`≥32. | **BE-NF-AUTH-1..**. no/expired/invalid → `401`. `403`→`/403`. |
| **AuthZ** | **`/api/students*` no `requireRole`.** any authenticated. `/api/admin/*` `requireRole`. `RoleGate` auth-only. | **G7**: `requireRole(super_admin,school_admin,admin,teacher?)`. read vs write. |
| **Tenant isolation** | `WHERE tenant_id=$1`. `404`. `ON DELETE CASCADE`. `student_id` **global**. `X-Tenant-ID` ignored. `resolveTenant` not used. | **XMOD-N-01**. `student_id` per-tenant G9. `tenant_id` NOT NULL G18. |
| **Rate limit** | `300/15min` `/api`. `429`. | **BE-NF-RATE-1**. |
| **Helmet/CORS/compression** | on. `cors` allowed origins; `credentials`. `10mb`. |. |
| **Error contract** | `{success,error:{message},message}` `500`; `400`; `401`; `403`; `404`; `409`; `429`. stack dev. **Postgres `23505/23502/23503/22P02/22P05/42703/22001`→`500`.** | normalized `ApiError`. **no leak** prod. **G**: map PG→4xx. |
| **Idempotency** | no idempotency key. duplicate `ADM`→`409`. `student_id` gen. |. |
| **Concurrency** | no `FOR UPDATE`. `/api/admin/enrollment` transactional. `/api/students` not. `updated_at`. |. |
| **Audit** | `audit_logs`; `logAudit`. **`/api/students*` not.** `/api/admin/enrollment*` yes. | **G8**. |
| **Soft delete** | `DELETE`→`withdrawn`. no restore. no hard. |. |
| **`updated_at`** | API `NOW()`. no trigger. | **G17**. |
| **Frontend resilience** | `loading`, empty, error toast, `active` cleanup, `_retry`, `403`, `normalizeApiError`. **`fetchStudents` mock** G16. **EnrollStudent shell** G10. **Parent local** G11. |. |
| **Zustand** | no students store. `useAuthStore`. | (could add `studentsStore`; **G**). |
| **Accessibility** | labels, `*`, `focus:ring`, `disabled`, `Loader2`. **search unwired**; **static pagination**; **unbound**; **no `aria-*`**; **`—`**. |. |
| **`__DEV__`** | stack in `NODE_ENV==='development'`. |. |

---

## 8. Test Data & Environment

**Frontend:** `school-frontend`, `VITE_API_BASE_URL` (default `/api`), backend `http://localhost:5001`, `npm run dev`. Routes `/students*`. Auth `localStorage`. No student store.

**Backend:** `school-backend`, `PORT=5001`, `DATABASE_URL`/`DB_*`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `NODE_ENV`. `app.js`. `GET /api/health`.

**Database:** `school_erp`, PostgreSQL, `uuid_generate_v4`, migrations `001`…`031`, `run-migrations.js`. `pgadmin_full_schema.sql`. **Live verified.**

**Seed (`seed.sql`, `pgadmin` seed):** tenant `a0000000-0000-0000-0000-000000000001` "Smart School ERP Demo"; `928a5ca5-…` "Anto Academy". demo admin. `students` 50. `parents` 0.

**JWT for manual tests:** sign `{sub,tenantId,roles:['school_admin'],tokenType:'access',email}` with `JWT_SECRET`, `expiresIn`. **`roles` default `['student']`.** **`school_admin`↔`admin` equivalence in `requireRole`.**

**Minimal valid `POST /api/students`:**
```json
{ "admissionNumber": "ADM-0001", "firstName": "Ama", "lastName": "Asante" }
```
→ `201`, `status:'active'`, `student_id:'STU-…'`. **NOTE lastName required by DB.** **NOTE className NOT required by BE.**

**Valid `PUT`:**
```json
{ "firstName": "Ama", "lastName": "Asante", "status": "withdrawn", "gender": "female", "dateOfBirth": "2010-05-01" }
```
**`status` lowercase `student_status`. `gender` not auto-lowercased on PUT.**

**Valid `PATCH`:** `{ "status": "active" }`. **`POST parents` (target schema; currently broken):** `{ "fullName": "Kofi Asante", "relationship": "father", "phone": "+233…", "email": "…" }` → should insert `parents.first_name/last_name` + `student_parents`. **Today `400`/`500`.**

**Cleanup for manual tests:** `DELETE FROM students WHERE admission_number LIKE 'TEST-%'`; remember soft-deleted rows; scratch rows in verification were removed.

---

## 9. Appendix

### 9.1 `isValidId` (`utils/validators.js`)

```js
return /^[1-9]\d*$/.test(str) ||
 /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
```
numeric (no `0`, no leading `0`; `1` ok) **or** UUID **v1–5** (`[89ab]`, `[1-5]`). nil UUID rejected. **`parents.js` uses its own numeric-only.**

### 9.2 `student_status`

`active`, `transferred`, `graduated`, `withdrawn`. **lowercase. no `inactive`.** `PATCH`/`PUT` don't validate → `22P05`→`500`. `DELETE`→`withdrawn`. `PATCH`→`active`. **`POST`→`active`.**

### 9.3 `student_enrollments.status`

`Active`,`Promoted`,`Retained`,`Graduated`,`TransferredOut`,`Withdrawn`. `CHECK`. `enroll_date`,`exit_date`. **not `student_status`.**

### 9.4 `POST /api/students` → INSERT columns

`tenant_id, student_id, admission_number, first_name, last_name, date_of_birth, gender, class_name, section, class_id, section_id, roll_number, email, phone, address, blood_group, status`. `status='active'`. `student_id=STU-…`. **no `national_id/admission_date/city/state/country/pin_code/avatar_url/emergency_contact_phone/user_id/...`.**

### 9.5 `PUT` `fieldsMap`

`admission_number`,`first_name`,`last_name`,`date_of_birth`,`gender`,`class_name`,`section`,`class_id`,`section_id`,`roll_number`,`email`,`phone`,`address`,`status`,`blood_group` + camelCase aliases. `admissionNumber`,`firstName`,`lastName`,`dateOfBirth`,`className`,`classId`,`sectionId`,`rollNumber`,`bloodGroup`. **first wins. `updated_at=NOW()`. `tenant_id=$2`. `id=$1`.** **not updatable:** `national_id,admission_date,city,state,country,pin_code,avatar_url,emergency_contact_phone,user_id,student_id,tenant_id,guardian_name,house,bus_route,created_at`.

### 9.6 Frontend payload mapping

**RegisterStudent→POST:** `admissionNumber,firstName,lastName||undefined,dateOfBirth||undefined,gender.toLowerCase()||undefined,className,section||undefined,email||undefined,phone||undefined,address||undefined`. **EditStudent→PUT:** `admissionNumber,firstName,lastName,dateOfBirth||undefined,gender||undefined,className,section||undefined,status`. **Parents→POST:** `fullName,relationship,phone:phone||'0000000000',email||undefined`. **EnrollStudent:** none. **`fetchStudents`:** `page,limit,search,status` (BE ignores).

### 9.7 SQL spot-checks

```sql
-- enum
SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='student_status';
-- indexes
SELECT indexname,indexdef FROM pg_indexes WHERE tablename='students';
-- columns
SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_name='students' ORDER BY ordinal_position;
SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE table_name='parents' ORDER BY ordinal_position;
-- no student_id/full_name/relationship on parents
SELECT column_name FROM information_schema.columns WHERE table_name='parents' AND column_name IN ('student_id','full_name','relationship');
-- NOT NULL samples that fail
INSERT INTO students(tenant_id,student_id,first_name,last_name) VALUES(NULL,'X','A','B'); -- ok (tenant nullable) but app sets tenant
INSERT INTO students(tenant_id,student_id,first_name) VALUES('<tenant>','X','A'); -- 23502 last_name
INSERT INTO students(tenant_id,student_id,first_name,last_name,status) VALUES('<tenant>','X','A','B','inactive'); -- 22P05
-- duplicate admission ci
-- two rows same tenant + lower(admission_number) + admission_number NOT NULL -> 23505 uq_students_tenant_admission
-- soft delete
SELECT status FROM students WHERE id='<uuid>'; -- 'withdrawn'
-- enrollment
SELECT status FROM student_enrollments WHERE student_id='<uuid>'; -- 'Active'... distinct
```

### 9.8 Known-gaps checklist (for remediation)

1. **G1** rewrite `routes/parents.js` schema (`parents.first_name/last_name/relation`, `student_parents`, NOT NULL, `relation`, `phone` optional).
2. **G2** `parents.js` use shared `isValidId`.
3. **G3** require `lastName` or `''` or relax; `POST` check `lName`.
4. **G4/G6** `student_status` validate; lowercase; no `inactive`; fix EditStudent `Active/Inactive`.
5. **G5** `PUT` validation parity.
6. **G7** `requireRole`.
7. **G8** `logAudit`.
8. **G9** `student_code_seq`; distinguish `23505`.
9. **G10** wire EnrollStudent→`/api/admin/enrollment`; real history.
10. **G11** fix ParentGuardianManagement UUID; wire `PUT/DELETE`; `is_primary`.
11. **G12/G13** bind unbound fields; send `classId/sectionId/admissionDate/nationalId`.
12. **G14** wire search; pagination; `admission_date`; remove `Inactive`.
13. **G15** `DISTINCT` enrollment join.
14. **G16** remove `fetchStudents` mock.
15. **G17** `updated_at` trigger.
16. **G18** `tenant_id NOT NULL`.
17. **G19** `student_status inactive` or map.
18. **G21** expose/update remaining columns.
19. **`student_id`** route `/api/students/:id` uses `id`, not `student_id`. (Could accept both.)
20. **`/api/parents`** separate mount exists; reconcile with `/api/students/:id/parents`.

### 9.9 Reference files

- FE: `school-frontend/src/features/students/components/{StudentRegistry,RegisterStudent,EditStudent,EnrollStudent,ParentGuardianManagement}.tsx`; `app/router.tsx`; `components/auth/RoleGate.tsx`; `components/layout/RootLayout.tsx`; `features/auth/store.ts`; `lib/axios.ts`; `lib/api/students.ts`.
- BE: `school-backend/src/routes/students.js`; `routes/parents.js`; `routes/schoolAdmin.js`; `routes/admissions.js`; `middleware/{auth,rbac,tenant,errorHandler}.js`; `utils/{validators,response,auditLogger,pagination}.js`; `app.js`; `config/db.js`; `services/idCard/*`.
- DB: `school-backend/db/migrations/004_students.sql`, `005_academics.sql`, `006_attendance.sql`, `007_finance.sql`, `009_transport.sql`, `011_hostel.sql`, `013_admissions.sql`, `016_certificates.sql`, `017_schema_alignment.sql`, `024_enrollment_lifecycle.sql`, `025_audit_logs_columns.sql`, `026_promotion_records.sql`, `027_id_cards.sql`, `028_id_card_bulk_import.sql`, `029_staff_directory_alignment.sql`, `pgadmin_full_schema.sql`, `seed/seed.sql`.
- Docs: `BACKEND_API_INTEGRATION_MATRIX.md`; `test_scenarios_each_menu/*`; `school-frontend/backend_implementation.md`.

---

### Scenario counts (approx.)

- **Positive:** ~85 (FE ~40, BE ~45, DB ~17)
- **Negative:** ~95 (FE ~25, BE ~70, DB ~31)
- **Field-level:** ~70 across §5 (+ per-page tables §5.2–5.5)
- **Cross-module:** ~60 across §6 + §6.15
- **Non-functional/security:** ~14 §7
- **Verified-live:** see §2.1; **gaps:** G1–G21 §2.2

> **Bottom line.** The **Students** *menu* (`StudentRegistry`, `RegisterStudent`, `EditStudent`, `EnrollStudent`, `ParentGuardianManagement`) is a React app over a **small `/api/students*` Express API** + PostgreSQL `students`/`student_enrollments`/`parents`/`student_parents`, with **global auth (`useAuthStore`)** but **no student-specific Zustand store**. The **list/register/edit** happy paths work **if `lastName` is provided and `status` isn't touched**, but **`Parent / Guardian` is broken end-to-end (G1/G2)**, **`EnrollStudent` saves nothing (G10)**, **status handling is fragile (G4/G6)**, **`PUT` has no validation (G5)**, **no RBAC (G7)**, **no audit (G8)**, and **`student_id` generation (G9)**, plus numerous **unbound UI fields (G12/G13/G14)**. Use §3–§6 as the test matrix; close §2.2 before treating current behaviour as correct.

---

## 10. Remediation Log (implemented)

Changes applied to close the highest-value gaps (verified live + `tsc`/`vite build` clean; `students` count restored to 50, `parents` 0; scratch rows removed).

### Backend

**`school-backend/src/routes/students.js`** (rewritten):
- **G8** `logAudit` for `CREATE`, `UPDATE`, `STATUS_CHANGE`, `ARCHIVE`.
- **G7** `requireRole('super_admin','school_admin','admin')` on `POST` / `PUT` / `PATCH /status` / `DELETE`. `GET` remains `authenticateToken`.
- **G3** `POST` now requires **`lastName`** (non-empty) in addition to `admissionNumber` + `firstName`; also `last_name` NOT NULL satisfied.
- **G4/G6** `student_status` validation. `STUDENT_STATUSES=['active','transferred','graduated','withdrawn']`. `PUT status` + `PATCH /status` reject invalid (`400`). **`status` normalized to lowercase** (`'Active'`→`'active'`; `'inactive'`→`400`). `PATCH` missing/empty→`'active'`.
- **G5** `PUT` validation parity: reject empty `first_name`, empty `last_name`, invalid `date_of_birth`/`admission_date` (`isValidDate`), invalid `gender`, invalid `status`, invalid `class_id`/`section_id`/`user_id` (UUID), `blood_group` len, `admission_number` type, `class_name`…; `gender` lowercased; strings trimmed; `admission_number` `''`/`null`→NULL; nullable ids `''`→NULL; unknown keys ignored; `400 No valid fields to update.`
- **G9** `student_id` now `STU-` + `uuidv4()` (collision-resistant; global UNIQUE). `23505` handling split by `error.constraint` (`students_student_id_key` / `uq_students_tenant_admission` / `students_pkey`); no longer always "admission number already exists."
- **G5/POST** validation + `400` instead of `500`: invalid `date_of_birth`/`admission_date`, invalid `class_id`/`section_id`/`user_id`, `gender`, `blood_group`, length limits, `23503`→`400`, `22P02`/`22001`→`400`.
- **G21** `PUT` `fieldsMap` + `POST` extended: `national_id`, `admission_date`, `city`, `state`, `country`, `pin_code`, `emergency_contact_phone`, `avatar_url`, `user_id`, `guardian_name`, `house`, `bus_route`. `GET` returns `national_id`, `admission_date`, `city/state/country`, `pin_code`, `updated_at`.
- **G15** `GET /api/students` `LEFT JOIN student_enrollments` → `LEFT JOIN LATERAL (… ORDER BY enrolled_at DESC LIMIT 1)` (no duplicate rows).
- **G14** `GET /api/students` supports `search` (`first/last/admission_number/student_id/email/class/section` ILIKE) + returns `admission_date`. (`page/limit` still accepted but not applied server-side; client filters.)
- `status` filter normalized. `PATCH` message `Student marked ${nextStatus}.` (not raw input). `DELETE` soft→`withdrawn` + audit. `PUT` `updated_at=NOW()`.

**`school-backend/src/routes/parents.js`** (rewritten; **G1 + G2**):
- **G2** shared `utils/validators.isValidId` (numeric **or** UUID) instead of numeric-only.
- **G1** match live `parents` schema: insert `parents(tenant_id, user_id, first_name, last_name, relation, phone, email, occupation, address)`; `last_name` NOT NULL (`''`); `relation` not `relationship`; **no `parents.student_id`**; linkage via **`student_parents`** (`student_id`,`parent_id`,`is_primary`) in a transaction; derive `tenant_id` from student.
- `fullName`→split into `first_name`+`last_name`; also accept `firstName`+`lastName`. output `full_name`, `relationship` (=`relation`), `student_id`, `is_primary`. relationship ∈ father/mother/guardian/other (lowercased). `phone` now optional. `email`/`occupation`/`address` optional strings. `user_id` optional UUID. **`isPrimary`**; one-primary-per-student.
- **G11** added **`PUT /api/students/:studentId/parents/:id`** (update parent + `is_primary`) and **`DELETE /api/students/:studentId/parents/:id`** (remove `student_parents` link; delete orphan `parents`); `requireRole`. `logAudit`. `POST` `ON CONFLICT … DO UPDATE`.
- ordered `ORDER BY is_primary DESC, p.id`.

### Database

**`school-backend/db/migrations/032_students_alignment.sql`** (applied):
- `set_updated_at()` + `students_set_updated_at` `BEFORE UPDATE` trigger (**G17**).
- **G18** `ALTER TABLE students ALTER COLUMN tenant_id SET NOT NULL` (guarded; only if no NULLs; no-op on failure). Columns from `028` (`guardian_name`,`house`,`bus_route`) already present; `national_id`/`admission_date`/`city`/`state`/`country`/`pin_code`/`emergency_contact_phone`/`avatar_url` already present.

### Frontend

**`StudentRegistry.tsx`**: `admissionDate` from `s.admission_date || s.created_at` (**G14**); `statusOptions` `['All Status','Active','Transferred','Graduated','Withdrawn']` (removed **`Inactive`**; added `Graduated`; **G19**); **wired search** `searchTerm` filter on name/ID + `onChange` (**G14**).
**`RegisterStudent.tsx`**: require **`lastName`**; send `lastName` (not `undefined`); `*`. (**G3/G12** partial.)
**`EditStudent.tsx`**: validate `firstName`+`lastName` non-empty; **status `<select>` bound + valid `student_status` values** (`active/transferred/graduated/withdrawn`, lowercase; removed `Active`/`Inactive`) (**G4/G13**).
**`EnrollStudent.tsx`**: no longer a shell (**G10**). `GET /api/students/:id`, `GET /api/admin/sections`, `GET /api/admin/academic-years`, `GET /api/admin/enrollment` real history; bound fields; `POST /api/admin/enrollment` `{studentId,sectionId,academicYearId,classId,rollNumber}`; removed hardcoded banner `Ama Asante`/`STU-2024-001`/options; "Save for Authorization" `onClick`. (`status`/`exitDate` bound; `POST` creates `Active`; set status/exit via `PUT /api/admin/enrollment/:id`.)
**`ParentGuardianManagement.tsx`**: `StudentOption.id: string` (UUID); no `Number()`→`NaN`; `setSelectedStudentId(String(...))`; `s.id===selectedStudentId`; `isPrimary`→`student_parents.is_primary`; **edit→`PUT`**; **delete→`DELETE`**; `fullName` (not "User ID"→fullName confusion); `phone` no `0000000000`; billing local; fetch after save (**G11**).
**`lib/api/students.ts`**: **removed `fetchStudents` mock fallback** (**G16**); `id` string; `admission_number`; `admission_date`; `first/last_name`; `section_id`; `createStudent` `lastName` required; `status` `student_status`.

### Verified live (after backend restart)
`POST` no `lastName`→`400`; `PUT/PATCH status=Active→200`, `inactive/banana→400`, `withdrawn→200`; `PUT firstName=''→400`; `GET /api/students/<uuid>/parents→200`; `POST parent→201` (`first_name`/`last_name`/`relation`/`phone`/`is_primary`/`student_parents`); `student_id=STU-<uuid>`; `tsc` exit 0; `vite build` `✓ built`. (`npm`/`npx` blocked by Windows execution policy in this shell; invoked `node node_modules/...` directly. Backend restarted `node src/server.js`.)

### Implemented in this pass (all gaps closed; verified live)
- **G10**: `EnrollStudent` `status` + `exitDate` + `enrollDate` sent via `PUT /api/admin/enrollment/:id`; `schoolAdmin` `PUT /enrollment/:id` now reads `enrollDate`/`enroll_date`, updates `enroll_date`, validates `enrollDate`, `exit_date>=enroll_date`.
- **G14**: server-side pagination on `GET /api/students` (`page`,`limit`; `COUNT(DISTINCT s.id)`, `LIMIT/OFFSET`, `total`,`page`,`limit`,`totalPages`; `count`; `search`); `page/limit` no longer ignored.
- **G19**: `student_status` extended with `inactive` (`ALTER TYPE student_status ADD VALUE IF NOT EXISTS 'inactive'`; migration `033`); `STUDENT_STATUSES` + `PUT/PATCH/POST` + `RegisterStudent`/`EditStudent` + `StudentRegistry` `Inactive`.
- **`X-Tenant-ID`**: `resolveTenant` on `/api/students*` + `/api/students/:studentId/parents*`; `super_admin` `X-Tenant-ID`; `req.tenantId`.
- **`/api/parents`**: reconciled `app.use('/api/parents/:studentId', parentsRoutes)`; `resolveTenant`; `GET/POST/PUT/DELETE`; `/api/students/:studentId/parents`.
- **G12/G13**: `RegisterStudent` + `EditStudent` bind + send `title`,`nationality`,`nationalId`,`national_id`,`admissionDate`,`admission_date`,`status`,`classId`,`class_id`,`sectionId`,`section_id`,`rollNumber`,`roll_number`,`bloodGroup`,`blood_group`,`email`,`phone`,`address`,`city`,`state`,`country`,`pinCode`,`pin_code`,`emergencyContactPhone`,`emergency_contact_phone`,`userId`,`user_id`,`SSO`; `admissionNumber` editable in Edit; `POST` `status`; `POST/PUT` `title`,`nationality`,`national_id`,`admission_date`,`city`,`state`,`country`,`pin_code`,`emergency_contact_phone`,`avatar_url`,`user_id`,`class_id`,`section_id`. (`student_users`/`parent_users` separate; `user_id`→`users`.)
- **G19/G20**: `inactive`; soft-delete + **`PATCH /api/students/:id/restore`**; `PATCH status`.
- **G19** `student_id` route `/api/students/:id` accepts `students.id` **or** `student_id` (`STU-…`).
- **`run-migrations.js`**: `032_students_alignment.sql`, `033_students_alignment_extra.sql` appended.
- **`BACKEND_API_INTEGRATION_MATRIX.md`**: Students & Parents rows updated (roles, `PATCH`, `PUT`/`DELETE` parents, reconciled `/api/parents`, pagination, `inactive`, `student_id`, …).

### Still open (non-gap; by design)
`student_status` `inactive` added; `student_enrollments.status` separate; `student_id` global UNIQUE; `admission_number` per-tenant; `PUT student_id`/`tenant_id` not settable; `POST student_id` ignored; `student_users`/`parent_users` + `student_parents` managed separately; no hard `DELETE`; no cross-`/api/students`+child transaction; `email`/`phone` format not CHECKed in DB; `gender` `{male,female,other}` app-level; `nationality`/`title` `varchar`; `page/limit` on `/api/students` + still client-filtered `StudentRegistry`; `test-all-modules.js` pre-existing `users WHERE id=1`+`tokenType`.


---

### Superseded: ParentGuardianManagement gaps remediated
Earlier notes in this file about `ParentGuardianManagement` (local-only edit/delete, `Number?NaN`, `phone='0000000000'`, `isBilling` local-only, `student_parents` unused, numeric-only `isValidId`, `parents.student_id/full_name/relationship`, `routes/parents.js` numeric-only, `/api/parents/X/parents`) describe the **original** state. Current code + migration `034_parent_guardian_hardening.sql` remediate them. **Authoritative current doc: `test_scenarios_each_menu/parent_guardian_management_test_scenarios.md`.**
