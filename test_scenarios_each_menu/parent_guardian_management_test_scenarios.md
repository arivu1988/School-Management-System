# Parent / Guardian Management Menu — Comprehensive Test & Validation Scenarios

This document covers **all Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Parent / Guardian Management** feature across the **Frontend (React + Zustand)**, **Backend (Express + PostgreSQL)**, and **Database** layers.

It is written in the same style as `students_test_scenarios.md`, `staff_directory_test_scenarios.md`, `id_card_management_test_scenarios.md`, etc. in this folder.

---

> [!IMPORTANT]
> **Implementation status — verified analysis (v1.0).**
> Findings below were verified by reading source **and** by exercising the live stack
> (`school-frontend`, backend `http://localhost:5001`, PostgreSQL `school_erp` @ `localhost:5000`, tenant `928a5ca5-6d2c-48f8-8d94-dd5d6e7c72b2`)
> **and** `school-backend/db/migrations/*` + `school-backend/db/pgadmin_full_schema.sql`.
> Live schema was read via `information_schema` / `pg_constraint`; live API was exercised with signed JWTs for roles `school_admin` / `teacher` / `parent`, single- and cross-tenant.
> **All scratch rows created during verification were deleted; `parents`, `student_parents`, `parent_users` restored to original counts; cascade tests run in rolled-back transactions.**
>
> **Key verified facts:**
> - Canonical API is `GET/POST /api/students/:studentId/parents`, `PUT/DELETE /api/students/:studentId/parents/:id` (`routes/parents.js`, `mergeParams`, mounted in `routes/students.js` `router.use("/:studentId/parents", ...)`). `studentId` must be **`students.id` UUID**, not `students.student_id` (`STU-…`).
> - `parents` table has **no `student_id`, no `full_name`, no `relationship`**; it has `first_name`/`last_name` (**NOT NULL**, `VARCHAR(100)`), `relation VARCHAR(30)`, `phone VARCHAR(20)`, `email VARCHAR(200)`, `occupation VARCHAR(100)`, `address TEXT`, `user_id`, `avatar_url`, `created_at`, `tenant_id`. **Linkage is `student_parents(student_id,parent_id,is_primary)`.** There is **no `is_billing`**, **no `updated_at`**.
> - **`students.id` is UUID.** `utils.isValidId` accepts **numeric OR UUID**, but `parents.js` then queries `WHERE id = $1` against `uuid` → **numeric id passes validation then `500 invalid input syntax for type uuid`**. `nil` UUID `00000000-…` rejected `400`.
> - **RBAC:** read (`GET`) any **authenticated** role; write `POST/PUT/DELETE` only `super_admin`, `school_admin`, `admin` (`requireRole`; `admin`↔`school_admin` symmetry; `super_admin` separate). Frontend `RoleGate` checks **auth only**; menu visibility + `PERMISSION_MATRIX.parents` are **not enforced** on `/students/parents`.
> - **Tenant:** `resolveTenant`; `GET` checks `students.tenant_id`; `POST` checks student in tenant + derives `tenant_id` from student; **PUT/DELETE do NOT verify `studentId` belongs to caller tenant, and `student_parents` has no `tenant_id`, and `UPDATE/DELETE student_parents` have no tenant filter** → cross-tenant `is_primary` toggle + link removal possible; `UPDATE parents … WHERE tenant_id=$2` silently no-ops cross-tenant yet returns `200`; `super_admin` `X-Tenant-ID`.
> - **Audit:** `logAudit` after commit; `CREATE`/`UPDATE`/`DELETE`, `entityType:"Parent"`, `entityId`, `details.student_id`, `relationship` (create); **swallows errors**; **not** inside the transaction; no audit for frontend-only actions; **no audit when PUT is a no-op**.
> - **Relationship:** `father|mother|guardian|other`, **lowercased** + trimmed; stored `parents.relation`; `relationship` ∈ allowed or `400`. Frontend options `Father/Mother/Guardian/Other`.
> - **Name:** `fullName`/`full_name`, or `firstName`+`lastName` (`first_name`+`last_name`); `fullName` **stringified**; whitespace collapsed; first token vs rest; single word → `last_name=''`; **empty-string `''` passes NOT NULL**; at least one of first/last non-empty on POST. `firstName`/`lastName` **type not validated on POST** (→ `500` TypeError); **validated on PUT**. `first_name`/`last_name` cannot be empty on PUT. **PUT `fullName` + `firstName`/`lastName` → `500 multiple assignments`**.
> - **Phone/Email/etc.:** POST `phone` must be string|null|undefined (`400` otherwise); `email`/`occupation`/`address` optional strings; **no email format/length validation**; `phone VARCHAR(20)`, `email VARCHAR(200)`, `occupation VARCHAR(100)`, **over-length → `500` `22001`**. **PUT performs no type check on `phone`/`email`**; `''` stores `''`, `null` stores `NULL`, `phone=''`/`null` clears; **clearing in the frontend does NOT work** (`undefined` keys dropped from JSON). `user_id` optional **UUID** (loose regex), `''`→`NULL`, FK `users(id)`→`23503`→`400 Invalid reference.`. `avatarUrl`→`avatar_url`. `occupation`,`address`,`userId`,`isPrimary/is_primary`,`isPrimary`**…** accepted.
> - **`isPrimary`:** JS `!!` truthiness (`'false'`,`'0'`,`1`,`'yes'`→`true`); on POST `true` → `UPDATE student_parents SET is_primary=false WHERE student_id=$1` then insert `true`; on PUT `true` clears others for **this student only**; `isPrimary=false` sets this link `false` **without re-promoting** another; **one-primary is NOT DB-enforced** (no unique partial index); **zero-primary allowed**; `GET` orders `is_primary DESC, id`. **`is_primary` is per-student.**
> - **`isBilling` frontend toggle is a no-op** (never sent; backend has no field); table "Billing Contact" = `is_primary`. UI hint "One primary contact per student."
> - **Delete:** removes `student_parents` link; then **orphan `parents` deleted only if no remaining links AND `tenant_id=req.tenantId`**; `ON DELETE CASCADE` on `student_parents` + `parent_users`; **no `DELETE`/restore on student side needed**; `404 Parent not found.` if no link. Orphan **not** removed when `studentId` tenant differs.
> - **Transactions:** `BEGIN/COMMIT`, `ROLLBACK` on error, single `client`; `ON CONFLICT (student_id,parent_id) DO UPDATE`; `23503`→`400`, `23502`→`400` (POST/PUT); **`22P02`,`42703`,`42701`,`22001`,`23505` NOT mapped → `500`.** Global `errorHandler`.
> - **Frontend Parent / Guardian Management has NO Zustand store.** All state is React-local `useState`; nothing persisted. Only global Zustand store consumed is **`useAuthStore`** (`features/auth/store.ts`, `create(...)`, `session.roles`, `accessCodes`, `tenantId`, `isAuthenticated`, `isLoading`, `setUserSession`, `clearSession`, `logout`). `PERMISSION_MATRIX` exists but isn't wired to this screen. Data loading via `api` axios (`/students`, `/students/:id/parents`, POST/PUT/DELETE), then **`fetchParents()` re-pulls**.
> - **HTTP client** `lib/axios.ts`: `baseURL=VITE_API_BASE_URL||'/api'`, `withCredentials`, `Authorization: Bearer <localStorage.access_token>`, `X-Tenant-ID`, **silent refresh on 401** (`POST /auth/refresh`, retry once, `_retry`, queue), **`403 → /403`**, `normalizeApiError` (`message`→`error.message`→`errors[]`…), rejects `{message}`; `toast` (`react-hot-toast`). `RoleGate`→`/login` `/403`.
> - **Auth:** `authenticateToken` — cookie `access_token` or `Bearer`, JWT `tokenType==='access'`, `sub`/`id`, `tenantId`/`tenant_id`, `roles`/`role` (default `student`), **`JWT_SECRET` len ≥32 else 500**; **401** missing/invalid/expired. `resolveTenant` **400** no tenant.
> - **Cross-module (verified gaps — see §4):** `students.guardian_name` is **separate & not synced**; **ID Cards read `students.guardian_name`, not `parents`**; **Admissions** inserts `parents(student_id,full_name,relationship…)` **nonexistent cols + NOT NULL** → `42703/23502`; **Certificates** query `parents.student_id/full_name/relationship`, `parent_users` → `42703`, `isPositiveInteger` numeric-only vs **UUID**; **Portal/Parent Portal** `JOIN parents p ON p.student_id=s.id`, `full_name/relationship`, **numeric-only `isPositiveId`** vs UUID → `42703/400`, `resolveCurrentParentId` uses `parent_users` + email, **not `parents.user_id`**; `parents.user_id` set here **does not** create `parent_users`. **Parent linkage does not feed billing/finance** (`student_fee_assignments` by student; no billing-contact flag); **communication has no `parents` link**.
> - **Platform:** `app.use("/api", rateLimit({windowMs:15min,max:300}))`, `helmet`, `cors`, `compression`, `express.json({limit:'10mb'})`, `morgan`. `GET /api/health`.
> - **DB integrity:** `parents` UUID v4 PK `uuid_generate_v4()`; `tenant_id` FK `tenants(id) ON DELETE CASCADE`; `user_id` FK `users(id) ON DELETE SET NULL`; `first_name/last_name NOT NULL` (`''` allowed); **no CHECK on `relation`/email/phone; no `is_billing`; no `updated_at`; no trigger.** `student_parents` PK `(student_id,parent_id)`, FK `students ON DELETE CASCADE`, FK `parents ON DELETE CASCADE`, `is_primary BOOL DEFAULT false`, **no `tenant_id`**, no unique on `is_primary`. `parent_users` UUID PK, `UNIQUE(tenant_id,user_id,parent_id)`, FKs `ON DELETE CASCADE`. `audit_logs`. Student delete → links cascade, **parent retained**; parent delete → links + `parent_users` cascade; tenant delete → `parents`+`student_parents`+`parent_users` cascade.
>
> **Scenarios are tagged:** **[Implemented]** current code satisfies (verified where noted) · **[Partial]** partial/inconsistent · **[Gap]** not present today; defines target · **[Baseline]** regression that must keep passing · **[Critical]** blocks happy path. **Note:** `test_scenarios_each_menu/students_test_scenarios.md` contains stale `ParentGuardianManagement` claims (`Number()→NaN`, local-only edit/delete, `phone='0000000000'`, `student_parents` unused, `routes/parents.js` numeric-only `isValidId`, `parents.student_id/full_name/relationship`, numeric-only ids) that **contradict the current `routes/parents.js` + `ParentGuardianManagement.tsx`**; this document reflects the **current** code verified against the live schema.

---

## 0. Module Reference

### 0.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Menu | Sidebar **STUDENTS & PARENTS → Parent / Guardian** (`name:'Parent / Guardian'`, `path:'/students/parents'`, icon `UserSquare2`) in `components/layout/RootLayout.tsx`. |
| Sidebar roles | Shown for **`super_admin`, `school_admin`, `teacher`**; **not** for `accountant`, `hr_manager`, `librarian`, `hostel_warden`, `transport_manager`, `parent`, `student`. `parents` permission in `lib/permissions.ts` `PERMISSION_MATRIX`: `super_admin` full; `school_admin` view/create/edit/delete/export; `teacher` `{view:true}`; **not applied to this route**. |
| Route | `app/router.tsx`: `{ path:'students/parents', element: wrap(ParentGuardianManagement) }` under global `<RoleGate/>` (**no `requiredRoles`**; auth-only). `wrap` = lazy `<Suspense>`. `ParentGuardianManagement` lazy-loaded. |
| Active-state | `/students` is not marked active when on `/students/parents`. |
| Breadcrumb | `Students & Parents → Students → <admission_number|'STU'|'Student'> → Parents`. Links `/students`. First two `Link`s both `/students`. |
| Backend mount | `app.use("/api/students", studentsRoutes)`; `students.js router.use("/:studentId/parents", parentsRoutes)`. **Legacy alias:** `app.use("/api/parents", parentsRoutes)` + `app.use("/api/parents/:studentId", parentsRoutes)`. `router.use(authenticateToken); router.use(resolveTenant)`. `mergeParams`. |
| Canonical API | `GET /api/students/:studentId/parents` · `POST /api/students/:studentId/parents` · `PUT /api/students/:studentId/parents/:id` · `DELETE /api/students/:studentId/parents/:id`. `id` = **`parents.id` UUID**. |
| Verified legacy `/api/parents*` | `GET /api/parents`→**400**; `GET /api/parents/:studentId`→200 list; `POST /api/parents/:studentId`→201; `PUT /api/parents/:studentId/:id`→200; `DELETE /api/parents/:studentId/:id`→200; **`…/parents` sub-path variants → 404** (matrix claims otherwise). **[Partial]** |
| Frontend HTTP calls | `GET /students`; `GET /students/:id/parents`; `POST /students/:id/parents`; `PUT /students/:id/parents/:pid`; `DELETE /students/:id/parents/:pid`. Base `/api`. |

### 0.2 Page Anatomy (`ParentGuardianManagement.tsx`, ~325 lines)

| Area | Detail |
|---|---|
| Title | `Parent / Guardian Management`. |
| Student picker | `GET /api/students` → `res.data.students`; `id:String(s.id)`, `admission_number`, `first_name`, `last_name`; **auto-select first**; `<select>` `value=selectedStudentId`; disabled/empty when none; **'No students available'**; on `/api/students` error → `setLoading(false)` silently (no toast). Banner shows selected `first last`, `admission_number`, amber box. |
| Linked Parents table | `Linked Parents / Guardians`; columns **User ID** (`parent.id` UUID!), **Name**, **Relationship**, **Primary Contact**, **Billing Contact**, **Actions**; sortable `id/name/relationship/isPrimary/isBilling` toggle asc/desc; **no pagination** (`Showing N of N results`); empty `No parents / guardians linked.`; `Loader2` while loading; **`phone`/`email`/`occupation`/`address`/`user_id` not rendered**. **Billing mirrors Primary** (`isBilling=!!is_primary`). |
| Add Parent / Guardian form | Toggle `Add Parent`; `<AnimatePresence>`; fields: **Full Name*** (`type=text`, `userId` state, placeholder `Parent / guardian full name...`, Search icon), **Relationship Type*** (`<select>`, `— Select —`, `Father/Mother/Guardian/Other`), **Phone** (`type=text`, optional), **Email** (`type=email`, optional, **not in `<form>` → no native validation**, no `required`/`maxLength`/`pattern`), **Primary Contact** toggle (help `One primary contact per student.`), **Billing Contact** toggle (`Receives invoices & receipts`, **no effect**); buttons **`Add for Authorization`**/**`Update`** (`saving` disabled) + **Cancel**. Label says Full Name but **code names state `userId`**; sends `fullName`. |
| Client validation | `if (!userId || !relationship || !selectedStudentId) toast.error('Parent name, relationship, and student are required.')`. `!userId` on **untrimmed** value (`'   '` passes client, `trim()`→`''`, backend `400`). `relationship.trim()`. `phone.trim()||undefined`, `email.trim()||undefined`. `userId.trim()`. **No email/phone regex, no maxLength, no async server-error field mapping.** |
| Payload (POST/PUT) | `{ fullName, relationship, phone?, email?, isPrimary }`. **No `isBilling`, no `occupation`, no `address`, no `userId`, no `firstName`/`lastName`.** `undefined` keys dropped by `JSON.stringify`. |
| Edit | `handleEdit` prefills `userId=name`, `relationship`, `phone`, `email`, `primaryContact=isPrimary`, `billingContact=isBilling`, `editingId`. `relationship` stored **lowercase by backend** vs **capitalized options** → **no matching `<option>`** (may render unselected) though value still round-trips. `PUT`. `toast.success('Parent / Guardian updated')`. |
| Add | `POST`; `toast.success('Parent / Guardian added')`. |
| `handleCancel`/reset | clears `userId/phone/email/relationship`, `primaryContact/billingContact=false`, `editingId=null`, `showAddForm=false`. Called after successful save. |
| Delete | `setDeletingId`; **confirmation modal** `Remove Parent / Guardian? … This action cannot be undone.`; **No, Cancel**/**Yes, Remove**; `DELETE`; `toast.success('Parent / Guardian removed')`; `toast.error(err?.message || 'Failed to remove parent')`; re-pull. **Delete = unlink + orphan-parent delete, NOT just unlink.** |
| Load parents | `fetchParents(studentId)` on `selectedStudentId` change; map `full_name || first+last || 'Parent'`; `relationship||relation||'Guardian'`; `phone||''`,`email||''`,`is_primary`. On error `toast.error(...||'Failed to load parents')` + `[]`. **`loading` blocks table.** |
| Sorting | `requestSort`, no reset state, `undefined` `sortConfig` initial; `useMemo`. |
| Styling | framer-motion; `react-hot-toast`; `clsx`. |
| Non-goals | No `occupation/address/avatarUrl/userId` UI; no billing persistence; no phone/email clearing; no bulk import; no CSV export; no pagination; no search within list; no inline validation messages; no optimistic update (await → re-pull); no debounce; no `aria`/`data-testid` on key controls; `saving` only on save button. |

### 0.3 Frontend State Model — React + Zustand

| Aspect | Detail |
|---|---|
| **No feature Zustand store** | `ParentGuardianManagement` uses only React `useState`/`useEffect`/`useMemo`. **Nothing is persisted**; no `create(...)` in `features/students`. Reload re-fetches. `linkedParents`, `students`, `selectedStudentId`, `loading`, `showAddForm`, `userId`, `phone`, `email`, `relationship`, `primaryContact`, `billingContact`, `editingId`, `deletingId`, `saving`, `sortConfig` are local. |
| **Global Zustand store** | `useAuthStore` (`features/auth/store.ts`, `create<AuthState>`). `session` (`roles`, `accessCodes`, `tenantId`, `orgcode`, `branchCode`, `userScd`, `id`, `email`, `fullName`, `is_logged_in` hint), `user`, `school`, `isAuthenticated`, `isLoading`, `setSession`, `setUserSession`, `clearSession`, `logout`. `localStorage` `is_logged_in`/`access_token`/`tenant_id`. `RoleGate` consumes `session.roles`. **`orgcode=Number(tenantId)||1`, `accessCodes=[1,2,3,101,102,103]`.** `roles` default `['school_admin']`. |
| **RBAC (frontend)** | `RoleGate` auth-only on `/students/parents`; `PERMISSION_MATRIX.parents` + `hasPermission` **not** consulted; Add/Edit/Delete buttons shown to any role that reaches page (e.g. `teacher`); backend `403` → **`/403`**. |
| **State updates** | `await api.*` → `handleCancel()` → `fetchParents(selectedStudentId)`. `setLinkedParents`. `setDeletingId(null)`. No optimistic update; no `staleTime`; no cache; no devtools persistence. |
| **Other Zustand stores in app** | `academicStore`, `hrStore`, `auth`, `reportsStore`, `agentStore`, `idCardStore`. **None used by this menu.** |

### 0.4 HTTP Client (`lib/axios.ts` `api`)

`baseURL=VITE_API_BASE_URL||'/api'`; `withCredentials`; JSON; `Authorization: Bearer <localStorage.access_token>` if absent; `X-Tenant-ID: <localStorage.tenant_id>` if absent; **401→refresh→retry once→`/login`**; **403→`/403`**; `normalizeApiError`→`{message}`; `Promise.reject`. Underlying `err?.message` shown. **`X-Tenant-ID` only honored for `super_admin` backend-side.**

### 0.5 Backend Route Contract (`routes/parents.js`, Express)

`router = express.Router({mergeParams:true})`; `router.use(authenticateToken, resolveTenant)`. `WRITE_ROLES=["super_admin","school_admin","admin"]`. `allowedRelationships=["father","mother","guardian","other"]`.

| Endpoint | Auth | Validation (in order) | Transaction | Success | Errors | Audit |
|---|---|---|---|---|---|---|
| `GET /` | any auth + tenant | `isValidId(studentId)`→400; `students` in tenant→404 | read-only | `200 {success,count,parents}` ordered `is_primary DESC,id` | 400/404/500 | — |
| `POST /` | `requireRole(WRITE_ROLES)` | `isValidId(studentId)`→400; **name** (`fullName/full_name` or `firstName/lastName`; `splitName`; `!first&&!last`→`400 Full name is required.`); **`relationship`** string non-empty→400; **`allowedRelationships`** (lowercased/trimmed)→400; `phone` string→400; `email/occupation/address` `isOptionalString`→400; `userId/user_id` `isUuid`→400 (`''`→null); `primary=!!isPrimary||!!is_primary`; **`students` in tenant→404**; `tenantId` from student | `BEGIN`…`COMMIT`; `INSERT parents`; if `primary` clear others; `INSERT student_parents ON CONFLICT DO UPDATE`; `23503→400`,`23502→400`; `ROLLBACK` | `201 {success,message,parent,data}` | 400/401/403/404/500 | `CREATE Parent` |
| `PUT /:id` | `requireRole(WRITE_ROLES)` | `isValidId(studentId)`→400; `isValidId(id)`→400; **`SELECT 1 FROM student_parents WHERE student_id=$1 AND parent_id=$2`→404**; **whitelisted `map`** (`firstName/first_name`,`lastName/last_name`,`relationship`,`relation`,`phone`,`email`,`occupation`,`address`,`userId`,`user_id`,`avatarUrl`,`avatar_url`); `relation`→400 if not allowed; `first_name/last_name`→400 if empty/non-string; `user_id` `''`→null; **unknown keys ignored**; `fullName/full_name` convenience (applied **after** loop); **`assignments.length===0`→no-op 200**; `UPDATE parents … WHERE id=$1 AND tenant_id=$2`; `isPrimary/is_primary`→if true clear others; set this link; `23503→400`,`23502→400`; `ROLLBACK` | `BEGIN…COMMIT` | `200 {success,message,parent,data}` | 400/401/403/404/500 | `UPDATE Parent` |
| `DELETE /:id` | `requireRole(WRITE_ROLES)` | `isValidId(studentId)`→400; `isValidId(id)`→400; `DELETE student_parents…→404 if 0`; **orphan `DELETE parents p WHERE id=$1 AND tenant_id=$2 AND NOT EXISTS(link)`** | `BEGIN…COMMIT`,`ROLLBACK` | `200 {success,message}` | 400/401/403/404/500 | `DELETE Parent` |

**Field aliases:** POST/PUT accept `fullName`/`full_name`, `firstName`/`first_name`, `lastName`/`last_name`, `isPrimary`/`is_primary`, `userId`/`user_id`. `relationship` accepted on **both**; `relation` accepted on **PUT only**. **`relationship` output = `relation`**; `full_name` computed `TRIM(first||' '||last)`. `student_id` echoed. **`occupation`,`address`,`avatar_url`,`user_id`,`created_at` returned** but not rendered. **`isPrimary`/`is_primary` both accepted on POST and PUT.** `isPrimary` `!!`. **`isBilling` ignored.** `phone/email` `trimOrNull`→`''→null` (POST); PUT no trim-null for phone (only string trim). `avatarUrl` accepted on **PUT** only. 

**`isValidId`** (`utils/validators.js`): `/^[1-9]\d*$/` **OR** `/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`. **Numeric passes but DB `uuid` rejects → 500.** `null/''/' '/0/nil→false`. UUID **version 1–5** + variant `[89ab]`. 

### 0.6 Database Schema (PostgreSQL, live-verified)

**`parents`** (`db/migrations/004_students.sql`; `pgadmin_full_schema.sql`):

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | NO | `uuid_generate_v4()` | PK |
| `tenant_id` | `uuid` | YES | — | FK `tenants(id) ON DELETE CASCADE` |
| `user_id` | `uuid` | YES | — | FK `users(id) ON DELETE SET NULL`; **not auto-linked** |
| `first_name` | `varchar(100)` | **NO** | — | `''` allowed |
| `last_name` | `varchar(100)` | **NO** | — | `''` allowed; **not optional in DB** |
| `relation` | `varchar(30)` | YES | — | **no CHECK**; app restricts 4 values; stored lowercase |
| `email` | `varchar(200)` | YES | — | **no format check** |
| `phone` | `varchar(20)` | YES | — | **no check**; `''` vs `NULL`; **over-length→500** |
| `occupation` | `varchar(100)` | YES | — | |
| `address` | `text` | YES | — | |
| `avatar_url` | `text` | YES | — | |
| `created_at` | `timestamptz` | YES | `now()` | **no `updated_at`, no trigger** |

**`student_parents`**: `student_id uuid NOT NULL` FK `students ON DELETE CASCADE`; `parent_id uuid NOT NULL` FK `parents ON DELETE CASCADE`; `is_primary bool DEFAULT false`; **PK `(student_id,parent_id)`**; **no `tenant_id`**; **no unique on `is_primary`.**

**`parent_users`** (`pgadmin_full_schema.sql`; not in migrations `004`): `id uuid PK uuid_generate_v4()`; `tenant_id` FK cascade; `user_id` FK `users` cascade; `parent_id` FK `parents` cascade; **`UNIQUE(tenant_id,user_id,parent_id)`.** Used by Portal/Certificates; **not by `routes/parents.js`.**

**`students`** relevant: `id uuid PK`; `student_id varchar(50) UNIQUE NOT NULL` (`STU-…`); `tenant_id`; `first_name/last_name NOT NULL`; `guardian_name varchar(150)`; `emergency_contact_phone`; `status student_status`; FKs. `students` delete → `student_parents` cascade. 

**`users`** `id uuid`, `tenant_id`, `email`, …; `parents.user_id→users`. **`audit_logs`** receives `CREATE/UPDATE/DELETE`, `entity_type='Parent'`. 

### 0.7 Field-Level Validation Quick Matrix

| Field | Frontend | Backend (POST) | Backend (PUT) | DB |
|---|---|---|---|---|
| Full Name | required (`!userId`); `trim()` sent; no maxLength/regex | required (one of first/last non-empty); `String()`; collapse `\s+`; `firstName/lastName` precedence; **type unvalidated→500**; `''→400`; len→`500` `22001` | n/a (`fullName` splits); `firstName/lastName` type-checked; non-empty→400; len→`500`; no-op ok | `first_name NOT NULL`,`varchar(100)`,`''` ok; `last_name NOT NULL`,`varchar(100)`,`''` ok |
| First Name | (within Full Name) | optional if last present; not type-checked→500 | optional; string; non-empty→400 | `NOT NULL varchar(100)` |
| Last Name | (within Full Name) | optional if first present; not type-checked→500 | optional; string; non-empty→400 | `NOT NULL varchar(100)` |
| Relationship | required; `<select>` 4; `trim()` | required; string; `father/mother/guardian/other`; lowercased/trimmed→400 | same→400; key optional (no-op) | `varchar(30)`, nullable, no CHECK |
| Phone | optional; `type=text`; `trim()||undefined`; no format/maxLength | optional; **string**→400; trim;`''→null`; len→`500` | optional; **no type check**; `''`→`''`,`null`→`NULL`,number→cast; len→`500` | `varchar(20)`, nullable |
| Email | optional; `type=email`; `trim()||undefined`; **no native check (not in `<form>`)**; no maxLength | optional; **string**→400; trim;`''→null`; **no format**; len→`500` | optional; **no check**; `''→''`,`null→NULL`; len→`500` | `varchar(200)`, nullable, **no format CHECK** |
| Primary Contact | toggle; default false; on edit=is_primary; help text; sent `isPrimary` | `!!` truthy; clears others; **not DB-unique** | `!!` truthy; `isPrimary`/`is_primary`; true clears others; false no re-promote | `is_primary bool`, no partial unique |
| Billing Contact | toggle shown; **not sent; no effect; column=is_primary** | **ignored** | **ignored** | **no `is_billing` column** |
| Occupation | (no UI) | optional string→400;trim;`''→null`;len→`500` | optional;no check;`''→''`/`null`→NULL;len→`500` | `varchar(100)`,nullable |
| Address | (no UI) | optional string→400;`''→null` | optional;no check;`''→''`/`null`→NULL | `text`,nullable |
| User ID / `userId` | label only; **full name is sent as `fullName`, not userId** | optional `userId/user_id`;**UUID**(loose);`''/null→null`;FK→`23503→400`;**not sent by UI** | optional;`''→null`,`null→null`;(**no `isUuid` check on PUT!**);`22P02→500`,FK→`23503→400` | `user_id uuid`,nullable,FK `users ON DELETE SET NULL` |
| `avatarUrl` | (no UI) | n/a | optional;`avatar_url`;no check | `text`,nullable |
| `tenant_id` | n/a | derived from student;**body ignored** | **not in `map`;body ignored** | `uuid`,nullable,FK cascade |
| Student ID | picker `students.id`;**UUID** | `studentId` `isValidId`;**`students.id` UUID**;in-tenant→404;**numeric→500**;**`STU-…`→400** | `studentId` `isValidId`;**not re-verified in-tenant**;`studentId` not updatable | `students.id uuid` |
| Parent ID (`id`) | `parent.id` | n/a | `isValidId(id)`;**numeric→500**;link→404;`id` not updatable | `parents.id uuid PK` |
| `isPrimary`/`is_primary` | toggle | `!!`;optional | `!!`;optional;clears others | `bool`,no unique |
| Unknown body keys | n/a | **ignored** | **ignored**;no-op 200 | n/a |

### 0.8 Cross-Module Map (Linkable Surface)

`students` (`guardian_name`,`user_id`,`status`,`tenant_id`) · `student_parents` · `parents.user_id`→`users` · `parent_users`→`users`/`parents` · `student_users`→`users`/`students` · **Admissions** (`admission_applications.parent_*`,`INSERT parents`) · **Certificates** (`parents`,`parent_users`,`{{parentName}}/{{fatherName}}/{{motherName}}`) · **Portal / Parent Portal** (`/api/portal*`,`resolveCurrentParentId`,`resolveCurrentStudentId`,`parent` role) · **ID Cards** (`students.guardian_name`,`emergency_contact_phone`,`bulkImportService`) · **Student Registry / Register / Edit** (`GET/PUT /api/students`,`guardianName`,`guardian_name`) · **Finance** (`student_fee_assignments`,`fee_payments`,`invoices` by `student_id`; no billing-contact) · **Communication** (`announcements`,`notifications`,`parent` role; no `parents` join) · **Transport** (`transport_assignments`; frontend local SMS toast) · **Audit** (`audit_logs`,`GET /api/audit*`,`logAudit`) · **RBAC** (`PERMISSION_MATRIX.parents`,`RoleGate`,`requireRole`) · **Tenancy** (`tenants`,`resolveTenant`,`X-Tenant-ID`,`super_admin`).

---

## 1. Positive Scenarios

### 1.1 Frontend (React + Zustand) — Positive

**Navigation & rendering**
| # | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| FE-P01 | Open menu | Login as `super_admin`/`school_admin`; click **STUDENTS & PARENTS → Parent / Guardian** | route `/students/parents`; `ParentGuardianManagement`; title `Parent / Guardian Management`; breadcrumb; `Students & Parents`/`Students`→`/students`. | [Implemented] |
| FE-P02 | `/students` not active on parents page | on `/students/parents` | `/students` nav not active; `/students/parents` active. | [Implemented] |
| FE-P03 | Student picker populated | `GET /api/students` returns N | `<select>` N options `admission_number — first last`; first auto-selected; `loading` cleared. | [Implemented] |
| FE-P04 | Switch student | change `<select>` | `selectedStudentId` set (UUID string); `fetchParents` re-pulls; `loading` spinner; table updates; banner updates. | [Implemented] |
| FE-P05 | No students | `students:[]` | 'No students available'; no picker; `loading=false`. | [Implemented] |
| FE-P06 | Empty list | `parents:[]` | `No parents / guardians linked.`; `Showing 0 of 0 results`. | [Implemented] |
| FE-P07 | Linked list render | student has parents | row per parent: UUID, name (`full_name`/`first+last`/'Parent'), relationship (lowercase shown), Primary `Yes`/`—`, Billing `Yes`/`—`. | [Implemented] |
| FE-P08 | Primary indicator | one `is_primary=true` | Primary Contact `Yes` for it; Billing `Yes` too (mirror); ordered first. | [Implemented] |
| FE-P09 | Sorting | click User ID / Name / Relationship / Primary / Billing | toggle asc/desc; `useMemo`; header icon highlight; re-sorts (case-sensitive; bool). | [Implemented] |
| FE-P10 | Loading | slow `/students` or `/parents` | `Loader2` spinner; empty/finally `loading=false`. | [Implemented] |
| FE-P11 | Add form open | click **Add Parent** | form shows; `editingId=null`; fields blank; `showAddForm=true`. | [Implemented] |
| FE-P12 | Cancel | **Cancel** | form closes; fields reset; `editingId=null`. | [Implemented] |
| FE-P13 | `saving` disables | click **Add for Authorization**/**Update** | button disabled during `await`; re-enabled `finally`. | [Implemented] |
| FE-P14 | Zustand auth used | logged-in session | `useAuthStore` provides roles/tenant; `RoleGate` passes; `api` sends Bearer + `X-Tenant-ID`. | [Implemented] |
| FE-P15 | `PERMISSION_MATRIX` present (not enforced here) | inspect | `parents` permissions defined; **route does not check**. | [Partial] |

**Create**
| # | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| FE-P20 | Add Father | Full Name + Relationship=Father (+phone/email) + **Add for Authorization** | `POST`; `toast.success('Parent / Guardian added')`; form reset; `fetchParents`; row appears; `relationship` shown `father`. | [Implemented] |
| FE-P21 | Add Mother | Relationship=Mother | `relationship='mother'`. | [Implemented] |
| FE-P22 | Add Guardian | Relationship=Guardian | `relationship='guardian'`. | [Implemented] |
| FE-P23 | Add Other | Relationship=Other | `relationship='other'`. | [Implemented] |
| FE-P24 | Optional phone/email omitted | blank | `phone/email` `undefined`→dropped; `NULL` in DB; row shows blank. | [Implemented] |
| FE-P25 | Primary on add | toggle Primary | `isPrimary:true`; becomes sole primary; Primary+Billing `Yes`. | [Implemented] |
| FE-P26 | Billing toggle on add | toggle Billing | toggle visually on; **no `isBilling` sent; no DB effect; Billing column = `is_primary`.** | [Partial] |
| FE-P27 | Trim inputs | leading/trailing spaces | `userId.trim()`,`relationship.trim()`,`phone.trim()`,`email.trim()`. | [Implemented] |
| FE-P28 | Phone optional non-numeric string | e.g. `+1 (555) 123-4567` | accepted (`type=text`); `VARCHAR(20)`. | [Implemented] |

**Edit**
| # | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| FE-P30 | Open edit | row **Edit** | form `Edit Parent / Guardian`; prefilled `userId/name`,`relationship`,`phone`,`email`,`primaryContact`,`billingContact`; `editingId`; **Update**. | [Implemented] |
| FE-P31 | Update name | change Full Name + **Update** | `PUT fullName`; `first/last` re-split; `toast.success('Parent / Guardian updated')`; re-pull. | [Implemented] |
| FE-P32 | Update relationship | choose another | `PUT relationship`; lowercased. | [Implemented] |
| FE-P33 | Update phone/email | change | `PUT phone/email`. | [Implemented] |
| FE-P34 | Toggle primary on edit | set Primary | `PUT isPrimary:true`; others demoted for this student. | [Implemented] |
| FE-P35 | Unset primary on edit | clear Primary | `PUT isPrimary:false`; this link `false`; **may leave zero-primary**; no other re-promoted. | [Implemented] |
| FE-P36 | Billing toggle on edit | toggle | visually toggles; **not persisted.** | [Partial] |
| FE-P37 | Re-open edit after save | re-edit | values reflect backend. | [Implemented] |
| FE-P38 | Relationship round-trip | edit `father` | select has no matching `Father` option; value `father` still submitted on save. | [Partial] |

**Delete**
| # | Scenario | Steps | Expected | Tag |
|---|---|---|---|---|
| FE-P40 | Open confirm | row **Delete** | modal `Remove Parent / Guardian? … cannot be undone.`. | [Implemented] |
| FE-P41 | Cancel delete | **No, Cancel** | modal closes; nothing changes. | [Implemented] |
| FE-P42 | Confirm delete | **Yes, Remove** | `DELETE`; `toast.success('Parent / Guardian removed')`; `deletingId=null`; re-pull; row gone; **orphan parent removed if no other links**. | [Implemented] |
| FE-P43 | Delete error | server 4xx/5xx | `toast.error(err?.message || 'Failed to remove parent')`; `deletingId=null`. | [Implemented] |

**Feedback** `toast.success/error`; server `message` surfaced via `normalizeApiError`; **`403→/403`,`401→refresh→/login`.**

### 1.2 Backend (Express + PostgreSQL) — Positive

**GET list**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P01 | `GET` empty | `200 {success,count:0,parents:[]}`. | [Implemented] |
| BE-P02 | `GET` with parents | `200 count=N`; `first_name`,`last_name`,`full_name`,`relationship`=`relation`,`relation`,`phone`,`email`,`occupation`,`address`,`user_id`,`avatar_url`,`created_at`,`student_id`,`is_primary`. | [Implemented] |
| BE-P03 | Ordering | `ORDER BY is_primary DESC, id`. | [Implemented] |
| BE-P04 | Tenant scope | only `p.tenant_id=req.tenantId`. | [Implemented] |
| BE-P05 | Student in tenant | else 404. | [Implemented] |
| BE-P06 | Any authenticated role reads | `teacher`/`parent`/`student`/`accountant`/… `GET`→200. | [Implemented] |
| BE-P07 | `super_admin` `X-Tenant-ID` | reads other tenant (header); missing tenant→400. | [Implemented] |

**POST create**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P10 | `fullName` + `relationship` | `201`; `first/last` split; `relation` lowercased; `student_parents` row; `tenant_id` from student. | [Implemented] |
| BE-P11 | `firstName`+`lastName` | accepted; `fullName` ignored if either given; `full_name`. | [Implemented] |
| BE-P12 | `full_name`/`first_name`/`last_name` snake_case | accepted. | [Implemented] |
| BE-P13 | `relationship` case/space | `FATHER`,`' father '`→`father`. | [Implemented] |
| BE-P14 | `relationship:'Guardian'/'Other'` | `guardian`/`other`. | [Implemented] |
| BE-P15 | optional `phone` | string trim; `''→null`. | [Implemented] |
| BE-P16 | optional `email` | string trim; `''→null`; no format check. | [Implemented] |
| BE-P17 | optional `occupation`,`address` | stored. | [Implemented] |
| BE-P18 | optional `userId`/`user_id` UUID | `parents.user_id`; `''/null→null`. | [Implemented] |
| BE-P19 | `isPrimary` true | clear others; insert `true`. | [Implemented] |
| BE-P20 | `isPrimary` false/omitted | `false`. | [Implemented] |
| BE-P21 | truthy `isPrimary` | `'yes'/1/'1'`→true; `'false'`→**true**; `0/''→false`. | [Implemented] |
| BE-P22 | `ON CONFLICT(student_id,parent_id) DO UPDATE is_primary`. | [Implemented] |
| BE-P23 | whitespace-collapsed name `'  Ramesh   Kumar '`. | `Ramesh Kumar`. | [Implemented] |
| BE-P24 | single-word name | `last_name=''`. | [Implemented] |
| BE-P25 | response `data`==`parent`. | [Implemented] |
| BE-P26 | audit `CREATE`. | [Implemented] |

**PUT update**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P30 | update name `fullName`. | first/last re-split; `first_name` set only if non-empty. | [Implemented] |
| BE-P31 | `firstName`+`lastName`. | [Implemented] |
| BE-P32 | `relationship`/`relation`. | lowercased; allowed-list. | [Implemented] |
| BE-P33 | `phone`,`email`,`occupation`,`address`. | trimmed. | [Implemented] |
| BE-P34 | `phone=''`,`null`. | `''`/`NULL`. | [Implemented] |
| BE-P35 | `userId`/`user_id`. | set; `''→null`,`null→null`; FK. | [Implemented] |
| BE-P36 | `avatarUrl`. | `avatar_url`. | [Implemented] |
| BE-P37 | `isPrimary` true. | clear others (this student); set. | [Implemented] |
| BE-P38 | `isPrimary` false. | set false; no re-promote. | [Implemented] |
| BE-P39 | `is_primary`. | alias. | [Implemented] |
| BE-P40 | unknown keys / `{}`. | no-op `200`. | [Implemented] |
| BE-P41 | no-op still **re-`COMMIT` + audit `UPDATE`**. | (audit even if no changes). | [Implemented] |
| BE-P42 | shared parent update. | affects **all linked students** for parent fields; `is_primary` per-student. | [Implemented] |
| BE-P43 | audit `UPDATE`. | [Implemented] |

**DELETE**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-P50 | unlink. | `student_parents` row removed; `200`. | [Implemented] |
| BE-P51 | orphan removed. | `parents` row deleted if no links & tenant. | [Implemented] |
| BE-P52 | shared parent retained. | not removed while other links. | [Implemented] |
| BE-P53 | `parent_users` cascade. | removed when parent deleted. | [Implemented] |
| BE-P54 | audit `DELETE`. | [Implemented] |

**Auth/platform:** 401 no/invalid token; `tokenType==='access'`; 403 wrong role; 400 no tenant; rate-limit; helmet; `GET /api/health`.

### 1.3 Database (PostgreSQL) — Positive

| # | Scenario | Expected | Tag |
|---|---|---|---|
| DB-P01 | Insert minimal `parents`. | `id` generated; `first_name`+`last_name` `''` ok; `relation` NULL. | [Implemented] |
| DB-P02 | Insert link `student_parents`. | `(student_id,parent_id)`; `is_primary` default false. | [Implemented] |
| DB-P03 | One `is_primary=true`. | app clears others. | [Implemented] |
| DB-P04 | `ON CONFLICT … DO UPDATE`. | [Implemented] |
| DB-P05 | `ON DELETE CASCADE` student→`student_parents`. | links removed; **`parents` retained**. | [Implemented] |
| DB-P06 | `ON DELETE CASCADE` parent→`student_parents`. | links removed. | [Implemented] |
| DB-P07 | `ON DELETE CASCADE` parent→`parent_users`. | removed. | [Implemented] |
| DB-P08 | `ON DELETE CASCADE` tenant→`parents`. | `parents`+`student_parents`+`parent_users` removed. | [Implemented] |
| DB-P09 | `parents.user_id ON DELETE SET NULL`. | user delete → `NULL`. | [Implemented] |
| DB-P10 | tx commit. | parent+link atomic. | [Implemented] |
| DB-P11 | `audit_logs`. | rows. | [Implemented] |
| DB-P12 | `UNIQUE(tenant_id,user_id,parent_id)` `parent_users`. | [Implemented] |
| DB-P13 | shared parent multi-link. | PK allows; one `is_primary` per student. | [Implemented] |
| DB-P14 | `parents.id` uuid v4. | [Implemented] |

---

## 2. Negative Scenarios

### 2.1 Frontend (React + Zustand) — Negative

| # | Scenario | Steps | Expected (today) | Tag |
|---|---|---|---|---|
| FE-N01 | Empty Full Name | save blank | client `toast.error('Parent name, relationship, and student are required.')`; no request. | [Implemented] |
| FE-N02 | Whitespace-only Full Name | `'   '` | `!userId` false → **request sent**; `fullName.trim()=''`→backend `400 Full name is required.`. | [Implemented] |
| FE-N03 | No Relationship | `— Select —` | client error; no request. | [Implemented] |
| FE-N04 | No student | empty list | client error + `!selectedStudentId`. | [Implemented] |
| FE-N05 | Invalid email format | `not-an-email` | `type=email` but **no form** → **not blocked**; sent; backend no check → **saved**. | [Gap] |
| FE-N06 | Over-length name/phone/email | huge string | no `maxLength`; sent; **backend `500` `22001`.** | [Gap] |
| FE-N07 | Numeric-only name | `123` | client ok; backend `fullName`→`'123'`. | [Implemented] |
| FE-N08 | Backend `400` | invalid relationship etc. | `toast.error(message)`. | [Implemented] |
| FE-N09 | Backend `404` | parent removed elsewhere | `toast.error(...)`. | [Implemented] |
| FE-N10 | Backend `500` | uuid/`22001`/`42701` | `toast.error(message || default)`. | [Implemented] |
| FE-N11 | `403` | teacher/parent writes | axios `403→/403` + `toast.error`. | [Implemented] |
| FE-N12 | `401` | expired token | silent refresh→retry; else `/login`. | [Implemented] |
| FE-N13 | `GET /api/students` fails | network | silent; `loading=false`; no students; **no toast**. | [Partial] |
| FE-N14 | `fetchParents` fails | error | `toast.error` + `[]`. | [Implemented] |
| FE-N15 | `fetchParents` bad shape | `parents` not array | `[]`. | [Implemented] |
| FE-N16 | Save fails | server error | `toast.error(err?.message || 'Failed to save parent')`; form stays; `saving=false`. | [Implemented] |
| FE-N17 | Delete fails | server error | `toast.error`; `deletingId=null`. | [Implemented] |
| FE-N18 | Teacher edits | `teacher` | UI shows Edit/Delete; backend `403→/403`. | [Gap] |
| FE-N19 | Direct nav unauthorized role | `/students/parents` | `RoleGate` auth-only → **renders**; backend 403 on write; reads ok. | [Partial] |
| FE-N20 | Clearing phone/email on edit | blank | `undefined`→dropped→**not cleared in DB**. | [Gap] |
| FE-N21 | Billing toggle | on/off | **no-op.** | [Gap] |
| FE-N22 | Edit then cancel | Cancel | reset; no request. | [Implemented] |
| FE-N23 | Double-submit | rapid clicks | `saving` disables save; not fully guarded. | [Partial] |
| FE-N24 | Stale `editingId` after re-pull | … | `editingId` cleared on cancel/save. | [Implemented] |
| FE-N25 | `isBilling` vs `isPrimary` confusion. | inspect | billing=primary; not independent. | [Partial] |

### 2.2 Backend (Express + PostgreSQL) — Negative

**Auth / RBAC / Tenant**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-N01 | No token. | `401 Authentication required.`. | [Implemented] |
| BE-N02 | Invalid/expired token. | `401 Token expired or invalid.`. | [Implemented] |
| BE-N03 | `tokenType!=='access'`. | `401 Invalid authentication token.`. | [Implemented] |
| BE-N04 | `JWT_SECRET` missing/short. | `500 Authentication configuration error.`. | [Implemented] |
| BE-N05 | Read as any authenticated role. | `GET`→200. | [Implemented] |
| BE-N06 | Write as `teacher`. | `403 Insufficient permissions.`. | [Implemented] |
| BE-N07 | Write as `parent`. | `403`. | [Implemented] |
| BE-N08 | Write as `student`/`accountant`/`hr_manager`/`librarian`/`hostel_warden`/`transport_manager`. | `403`. | [Implemented] |
| BE-N09 | Write as `admin`/`school_admin`. | allowed (symmetry). | [Implemented] |
| BE-N10 | No tenant. | `400 Tenant context missing`. | [Implemented] |
| BE-N11 | `super_admin` cross-tenant `X-Tenant-ID`. | reads/writes target tenant; **PUT/DELETE weaknesses below.** | [Partial] |
| BE-N12 | **Cross-tenant PUT** `isPrimary`. | **`200` + `student_parents` modified cross-tenant; linkCheck & update no tenant filter.** | [Gap/Critical] |
| BE-N13 | **Cross-tenant PUT** parent fields. | `200` but `UPDATE parents … tenant_id=$2` no-op; **`200` misleading.** | [Gap] |
| BE-N14 | **Cross-tenant DELETE**. | **`200` + link removed cross-tenant; orphan NOT removed; audit under attacker tenant.** | [Gap/Critical] |
| BE-N15 | Cross-tenant GET/POST. | `404 Student not found.`. | [Implemented] |
| BE-N16 | `studentId` not verified in-tenant on PUT/DELETE. | relies on `student_parents`; cross-tenant links impossible via API but no explicit check. | [Gap] |

**ID validation**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-N20 | `studentId` not string/UUID/numeric. | `400 Invalid student ID.`. | [Implemented] |
| BE-N21 | **`studentId` numeric `123`.** | `isValidId` passes → **`500 invalid input syntax for type uuid`.** | [Gap] |
| BE-N22 | `studentId` `nil` UUID. | `400`. | [Implemented] |
| BE-N23 | `studentId` `STU-…`. | `400` (parents uses `students.id`, **not** `student_id`; `GET /api/students/:id` differs). | [Implemented] |
| BE-N24 | `studentId` unknown UUID. | `404 Student not found.`. | [Implemented] |
| BE-N25 | `studentId` from other tenant. | `404`. | [Implemented] |
| BE-N26 | `id` (parent) invalid. | `400 Invalid parent ID.`. | [Implemented] |
| BE-N27 | **`id` numeric.** | `isValidId` passes → **`500`.** | [Gap] |
| BE-N28 | `id` unknown UUID. | `404 Parent not found.`. | [Implemented] |
| BE-N29 | `id` parent not linked to `studentId`. | `404 Parent not found.`. | [Implemented] |
| BE-N30 | `/api/parents` no `studentId`. | `400`. | [Implemented] |
| BE-N31 | `/api/parents/X/parents…` sub-path. | `404 Route not found`. | [Partial] |
| BE-N32 | unknown route. | `404 Route not found`. | [Implemented] |

**POST validation**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-N40 | missing `fullName`. | `400 Full name is required.`. | [Implemented] |
| BE-N41 | blank `fullName` `''`/`'   '`. | `400`. | [Implemented] |
| BE-N42 | missing `firstName` & `lastName`. | `400`. | [Implemented] |
| BE-N43 | **non-string `fullName`** (`123`,`{}`,`[]`). | **`201`, stringified**; `{}`→`[object`+`Object]`. | [Gap] |
| BE-N44 | **non-string `firstName`/`lastName`.** | **`500 (…).trim is not a function`.** | [Gap] |
| BE-N45 | `firstName:''`,`lastName:'X'`. | `201`, `first_name=''`. | [Implemented] |
| BE-N46 | `firstName:'X'`,`lastName:''`. | `201`, `last_name=''`. | [Implemented] |
| BE-N47 | missing `relationship`. | `400 Relationship is required.`. | [Implemented] |
| BE-N48 | `relationship:''`/non-string. | `400`. | [Implemented] |
| BE-N49 | invalid `relationship`. | `400 father/mother/guardian/other`. | [Implemented] |
| BE-N50 | `phone` non-string (`123`). | `400 Phone must be a text value.`. | [Implemented] |
| BE-N51 | `email` non-string. | `400 Email, occupation, and address must be text values.`. | [Implemented] |
| BE-N52 | `occupation`/`address` non-string. | `400`. | [Implemented] |
| BE-N53 | `userId` invalid. | `400 Invalid user_id.`. | [Implemented] |
| BE-N54 | `userId` valid UUID not in `users`. | `400 Invalid reference.` (`23503`). | [Implemented] |
| BE-N55 | over-length name/phone/email/occupation. | **`500` `22001`.** | [Gap] |
| BE-N56 | `isPrimary` weird type. | `!!`→true/false; **no `400`.** | [Implemented] |
| BE-N57 | `isBilling`. | **ignored.** | [Implemented] |
| BE-N58 | body `tenant_id`. | **ignored; derived from student.** | [Implemented] |
| BE-N59 | body `id`. | **ignored.** | [Implemented] |
| BE-N60 | `Content-Type` not JSON / malformed JSON. | `400` (Express). | [Implemented] |
| BE-N61 | >10MB body. | `413`. | [Implemented] |
| BE-N62 | rate limit. | `429`. | [Implemented] |

**PUT validation**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-N70 | invalid `relationship`. | `400` + rollback. | [Implemented] |
| BE-N71 | `relationship` non-string. | `400`. | [Implemented] |
| BE-N72 | `firstName:''`/non-string. | `400 first_name cannot be empty.`. | [Implemented] |
| BE-N73 | `lastName:''`/non-string. | `400 last_name cannot be empty.`. | [Implemented] |
| BE-N74 | `firstName:null`. | `400`. | [Implemented] |
| BE-N75 | **`fullName:''`.** | **`200`; `last_name=''`, `first_name` kept.** | [Gap] |
| BE-N76 | **`fullName` + `firstName`/`lastName`.** | **`500 multiple assignments to same column`.** | [Gap] |
| BE-N77 | `firstName` + `first_name`. | dedup `seen`; `200`. | [Implemented] |
| BE-N78 | `relationship` + `relation`. | `relation`; `seen`. | [Implemented] |
| BE-N79 | `isPrimary` + `is_primary`. | `isPrimary` wins. | [Implemented] |
| BE-N80 | `user_id` no format check on PUT. | **no `isUuid`**; invalid-UUID syntax→**`500` `22P02`**; well-formed-unknown→`23503→400`; `''→null`;`null→null`. **[verified].** | [Partial] |
| BE-N81 | `phone` non-string on PUT. | **no check; cast; `null→NULL`; len→500.** | [Gap] |
| BE-N82 | `email` non-string on PUT. | **no check; `null→NULL`.** | [Gap] |
| BE-N83 | invalid email format. | **accepted.** | [Gap] |
| BE-N84 | unknown `user_id`. | `23503→400`. | [Implemented] |
| BE-N85 | `firstName`+`lastName` empty-string `last_name` vs NOT NULL. | PUT rejects `''`; **POST allows `''`.** | [Implemented] |
| BE-N86 | `{}` empty body. | no-op `200`. | [Implemented] |
| BE-N87 | `isPrimary` on not-linked parent. | `404` first. | [Implemented] |
| BE-N88 | `tenant_id`/`student_id`/`id` in body. | **ignored.** | [Implemented] |

**Primary invariant**
| # | Scenario | Expected | Tag |
|---|---|---|---|
| BE-N90 | two `isPrimary=true`. | app prevents within one request; **not DB-enforced; concurrent race possible.** | [Partial] |
| BE-N91 | `isPrimary=false` only primary. | **zero-primary state.** | [Implemented] |
| BE-N92 | `isPrimary=true` for shared parent on student A. | only student A affected. | [Implemented] |

**DB errors not mapped:** `500` `22P02`,`42703`,`42701`,`22001`,`23505`; `23503→400`,`23502→400`. Unknown body fields safe. `500` generic `errorHandler` (`success:false,error.message,message`, +stack in dev).

### 2.3 Database (PostgreSQL) — Negative / Integrity

| # | Scenario | Expected | Tag |
|---|---|---|---|
| DB-N01 | `first_name NULL`. | `23502`. | [Implemented] |
| DB-N02 | `last_name NULL`. | `23502`. | [Implemented] |
| DB-N03 | `first_name ''`. | **allowed.** | [Implemented] |
| DB-N04 | `last_name ''`. | **allowed.** | [Implemented] |
| DB-N05 | `id` invalid UUID. | `22P02`. | [Implemented] |
| DB-N06 | `tenant_id` unknown. | `23503`. | [Implemented] |
| DB-N07 | `user_id` unknown. | `23503`. | [Implemented] |
| DB-N08 | `student_parents.student_id` unknown. | `23503`. | [Implemented] |
| DB-N09 | `student_parents.parent_id` unknown. | `23503`. | [Implemented] |
| DB-N10 | duplicate `(student_id,parent_id)`. | `23505`; API `ON CONFLICT`. | [Implemented] |
| DB-N11 | `is_primary NULL`. | column nullable; default false; **no NOT NULL**; app always sets. | [Partial] |
| DB-N12 | `relation` any string. | **no CHECK**; app restricts. | [Implemented] |
| DB-N13 | `relation` length >30. | `22001`. | [Implemented] |
| DB-N14 | `phone` length >20. | `22001`. | [Implemented] |
| DB-N15 | `email` length >200. | `22001`. | [Implemented] |
| DB-N16 | `first_name/last_name` length >100. | `22001`. | [Implemented] |
| DB-N17 | `occupation` length >100. | `22001`. | [Implemented] |
| DB-N18 | invalid email/phone stored. | **allowed.** | [Implemented] |
| DB-N19 | nonexistent `parents.student_id`/`full_name`/`relationship`. | `42703`. **(cross-module breakage)**. | [Gap] |
| DB-N20 | `multiple assignments to same column`. | `42701`. **(PUT combo)**. | [Gap] |
| DB-N21 | concurrent `is_primary=true`. | **race; two primaries; no lock/unique.** | [Gap] |
| DB-N22 | direct DB can create two `is_primary`. | **no CHECK/unique.** | [Gap] |
| DB-N23 | `student_parents` cross-tenant link. | **no tenant col; API prevents; direct DB can; PUT/DELETE don't check.** | [Gap] |
| DB-N24 | `parents.tenant_id NULL`. | allowed; reads filter `p.tenant_id=$2` → invisible. | [Partial] |
| DB-N25 | tx rollback. | no partial parent/link. | [Implemented] |
| DB-N26 | audit failure. | swallowed; main op unaffected. | [Implemented] |
| DB-N27 | `parents` `user_id` user deleted. | `ON DELETE SET NULL`. | [Implemented] |

---

## 3. Field-Level Validations (Detailed)

### 3.1 Frontend — per field (`ParentGuardianManagement.tsx`)

| Field | Label | Control | Required | Bound state | Client rule | Sent payload | Server | DB |
|---|---|---|---|---|---|---|---|---|
| Full Name | `Full Name *` | `input type=text` + Search icon | **yes** (`!userId`, untrimmed) | `userId` | non-empty; `trim()`; no maxLength/regex; no async check | `fullName` | `400` if empty after trim; stringified; `VARCHAR(100)` | `first_name/last_name NOT NULL`; `''` ok; `22001` |
| Relationship Type | `Relationship Type *` | `<select>` | **yes** | `relationship` | non-empty; `trim()`; options `Father/Mother/Guardian/Other`; **backend lowercase vs capitalized options** | `relationship` | `400`; lowercased; allowed 4 | `varchar(30)`; no CHECK; stored lower |
| Phone | `Phone` | `input type=text` | no | `phone` | optional; `trim()||undefined`; **no format/maxLength** | `phone?` | string→`400`(POST); trim; `''→null`; `VARCHAR(20)`→`500` | `varchar(20)`; nullable; **`''` vs `NULL`** |
| Email | `Email` | `input type=email` | no | `email` | optional; `trim()||undefined`; **no native check (not in `<form>`)**; no maxLength | `email?` | string→`400`(POST); trim; `''→null`; **no format**; `VARCHAR(200)`→`500` | `varchar(200)`; nullable; no CHECK |
| Primary Contact | `Primary Contact` + `Primary` + `One primary contact per student.` | toggle button | no | `primaryContact` | optional | `isPrimary` | `!!`; clears others | `is_primary`; not unique |
| Billing Contact | `Billing Contact` + `Receives invoices & receipts` | toggle button | no | `billingContact` | optional | **not sent** | **ignored** | **no `is_billing`**; =`is_primary` |
| Student | banner `<select>` | `<select>` | implicitly | `selectedStudentId` | required for save; UUID string | path `:studentId` | `isValidId`; in-tenant; **UUID `students.id`** | `students.id uuid` |
| Submit | `Add for Authorization`/`Update` | button `type=button` | — | `saving`,`editingId` | disabled `saving` | POST/PUT | | |
| Cancel | `Cancel` | button | — | — | reset | none | | |
| `userId` (state name) | not a label; **`Full Name`** label | — | — | `userId` | `!userId` | **`fullName`, NOT `userId`** | backend `userId` exists but **UI doesn't send** | `parents.user_id` unset |

**Validation source-of-truth note:** client checks are **not** the same as server; server is authoritative; no inline field errors; `react-hot-toast`. No `noValidate` needed since no `<form>`. **`type=email` inert.**

### 3.2 Backend — per field (`routes/parents.js`)

See **§0.7**. Summary:
- **`fullName/full_name`:** optional if `firstName/lastName`; stringified; collapse `\s+→' '`; trim; first token vs remainder; empty both→400; **PUT `fullName:''→200 last_name=''`.**
- **`firstName/first_name`:** optional (one-of); **type unvalidated POST→500; PUT type+non-empty→400.**
- **`lastName/last_name`:** optional (one-of); **type unvalidated POST→500; PUT type+non-empty→400; DB NOT NULL; `''` allowed.**
- **`relationship`:** required POST; optional PUT; string; trim; lowercase; allowed `father/mother/guardian/other`;→`relation`; output `relationship`+`relation`.
- **`phone`:** POST string|null|undefined→400; trim;`''→null`; `VARCHAR(20)`; **PUT no type check.**
- **`email`:** POST `isOptionalString`→400; trim;`''→null`; `VARCHAR(200)`; no format; **PUT no check.**
- **`occupation`,`address`:** POST `isOptionalString`→400; PUT no check; `VARCHAR(100)`/`TEXT`.
- **`userId/user_id`:** optional; UUID; POST `isUuid`→400;`''/null→null`;FK→400; **PUT no format check** (`22P02→500`/`23503→400`);`''→null`.
- **`avatarUrl/avatar_url`:** PUT only; string trim.
- **`isPrimary/is_primary`:** `!!`; no strict boolean; clears others; per-student.
- **`isBilling`:** ignored. **`tenant_id`,`student_id`,`id`,`created_at`,`relation` (on POST it's `relationship`)… `relation` accepted on PUT; unknown ignored.**
- **`studentId`,`id`.** `isValidId`; UUID `students.id`/`parents.id`; in-tenant; `400/404/500`.

### 3.3 Database — constraints

See **§0.6**. `NOT NULL`, `PK`, `FK`, `UNIQUE`, `CASCADE`, `ON DELETE SET NULL`, varchar lengths, `timestamptz`, `uuid_generate_v4()`. **No `CHECK`, no `UNIQUE` on `is_primary`, no `is_billing`, no `updated_at`, no `student_id`/`full_name`/`relationship` on `parents`, `''` allowed.** `audit_logs`. `NOT NULL` does **not** block `''`. PostgreSQL `22001/22P02/23502/23503/23505/42703/42701`. 

---

## 4. Linkable (Cross-Module) Scenarios

> Parent / Guardian Management writes `parents` + `student_parents`. Verify propagation **and** the verified breakage.

### 4.1 Student Registry & Student Record (`/api/students`, `StudentRegistry`, `EditStudent`, `RegisterStudent`) — `students`
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-S-01 | Student list source. `GET /api/students` → picker. | UUID `students.id`; `admission_number`. | [Implemented] |
| XMOD-S-02 | `student_id` (`STU-…`) vs `id`. | **parents need `students.id` UUID.** `GET /api/students/:id` accepts both; **parents `GET/POST/PUT/DELETE` do not.** | [Implemented] |
| XMOD-S-03 | Student-scoped. `:studentId` in-tenant. | `GET/POST` `404`; PUT/DELETE weaker. | [Implemented]/[Gap] |
| XMOD-S-04 | `guardian_name`. | `students.guardian_name VARCHAR(150)`; settable via `PUT /api/students/:id` `guardianName`; **NOT synced with `parents`**; editing parent here doesn't update student. | [Gap] |
| XMOD-S-05 | Student delete. | `student_parents` cascade; `parents` retained (orphan; API wouldn't clean); `status='withdrawn'` soft delete on `DELETE /api/students/:id` — **student not actually removed**, links persist! `DELETE /api/students` doesn't remove links. | [Partial] |
| XMOD-S-06 | Student `tenant_id`. | `students.tenant_id` = `parents.tenant_id`. | [Implemented] |
| XMOD-S-07 | Parent-role student access. | separate `student_users`. | [Implemented] |
| XMOD-S-08 | `emergency_contact_phone`. | `students` col; independent. | [Implemented] |

> **Note:** `DELETE /api/students/:id` is a **soft delete** (`status='withdrawn'`); `student_parents` rows **remain**. Parent list for a withdrawn student still returns linked parents. **[Verified pattern in `students.js`.]**

### 4.2 Admissions (`/api/admissions`, `admission_applications`, `AdmissionsBoard`, `ApplicationForm`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-ADM-01 | `admission_applications.parent_name/parent_relationship/parent_phone/parent_email`. | stored separately; not auto-linked until enroll. | [Implemented] |
| XMOD-ADM-02 | **Enroll inserts `parents`.** `POST …/enroll`. | **`INSERT INTO parents (tenant_id, student_id, full_name, relationship, phone, email, address)`.** `parents` has **no `student_id`/`full_name`/`relationship`, `first_name/last_name NOT NULL`** → **`42703/23502`→tx rollback→`500`.** Parent **not** created; **`student_parents` not linked.** | [Gap/Critical] |
| XMOD-ADM-03 | `app.parent_name` required. | `Parent/guardian name is required.` (`400`) on application create; `app.parent_relationship||'Parent'`. | [Implemented] |
| XMOD-ADM-04 | Admissions-created parent visible in Parent / Guardian. | only if (correctly) inserted + `student_parents` linked. **Today: not.** | [Gap] |
| XMOD-ADM-05 | `admitted_student_id`. | referenced by admissions; **not in live `admission_applications` schema** (needs `018` migration; `run-migrations` skips missing file). | [Gap] |

### 4.3 Parent Portal & Parent Login (`/api/portal*`, `parent_users`, `parents.user_id`, `parents.email`, `parent` role) 
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-PP-01 | `parent` role menu. | `/portal/parent`, not Parent/Guardian admin. | [Implemented] |
| XMOD-PP-02 | `parents.user_id`. | settable here; FK `users`; **`resolveCurrentParentId` does NOT read it**; uses `parent_users` + **email match**. | [Partial] |
| XMOD-PP-03 | `parent_users`. | created via `POST /api/portal/link-parent`; **not created by this menu**; `resolveCurrentParentId` checks it first. | [Partial] |
| XMOD-PP-04 | **`POST /api/portal/link-parent`.** | `isPositiveId` **numeric-only** vs **UUID** `userId/parentId`→**`400 Valid userId and parentId are required.`**. **[verified].** | [Gap] |
| XMOD-PP-05 | `POST /api/portal/link-student`. | numeric-only `isPositiveId`. | [Gap] |
| XMOD-PP-06 | **`GET /api/portal/parent/children`.** | `JOIN parents p ON p.student_id=s.id` + `p.relationship` + `parent_users` → **`500 column p.student_id does not exist`.** **[verified].** | [Gap/Critical] |
| XMOD-PP-07 | **`GET /api/portal/parent/children/:studentId/overview`.** | numeric-only `isPositiveId` vs UUID→**`400`.** | [Gap] |
| XMOD-PP-08 | `GET /api/portal/student/profile`. | `guardian` `SELECT full_name,relationship,phone,email FROM parents WHERE student_id` → **`42703→500`.** | [Gap] |
| XMOD-PP-09 | `resolveCurrentStudentId`. | `student_users` → email → admin `?studentId`. | [Implemented] |
| XMOD-PP-10 | Email-match. | `parents.email = users.email`. Parent created here with matching email + `parent_users`. | [Partial] |
| XMOD-PP-11 | `is_primary`. | **not used** to choose guardian/parent. | [Gap] |
| XMOD-PP-12 | Certificate `parent` role `GET /api/certificates/:studentId`. | `isParentLinkedToStudent`. **[see §4.4].** | [Gap] |
| XMOD-PP-13 | Parent can't manage parents. | `POST/PUT/DELETE`→`403`. | [Implemented] |

### 4.4 Certificates (`/api/certificates`, `certificate_templates`, `{{parentName}}`, `{{fatherName}}`, `{{motherName}}`, `parents`, `parent_users`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-CERT-01 | `{{parentName}}`. | `escapeHtml(parent?.full_name || 'Parent/Guardian')`. **Query fails → `500`.** | [Gap] |
| XMOD-CERT-02 | `{{fatherName}}`. | `escapeHtml(parent?.full_name || 'Father')`. | [Gap] |
| XMOD-CERT-03 | `{{motherName}}`. | **hardcoded `escapeHtml('Mother')`.** | [Implemented] |
| XMOD-CERT-04 | **Parent query.** | `SELECT full_name, relationship FROM parents WHERE tenant_id=$1 AND student_id=$2 ORDER BY id LIMIT 1`. **`full_name/relationship/student_id` don't exist → `42703→500`.** | [Gap/Critical] |
| XMOD-CERT-05 | **`isParentLinkedToStudent`.** | `FROM parents p LEFT JOIN parent_users pu … JOIN users u … WHERE … p.student_id=$3`. **`p.student_id`→`42703→500`.** | [Gap/Critical] |
| XMOD-CERT-06 | **`POST /api/certificates/generate`.** | `isPositiveInteger(studentId)&&isPositiveInteger(templateId)` **numeric-only** vs **UUID** `students.id`/`certificate_templates.id`→**`400`.** | [Gap/Critical] |
| XMOD-CERT-07 | `GET /api/certificates/:studentId`. | `parent` role `isParentLinkedToStudent`. | [Gap] |
| XMOD-CERT-08 | `parents.user_id`. | checked via `parent_users` OR `u.email=p.email`, **not `p.user_id`.** | [Partial] |
| XMOD-CERT-09 | **Existing test.** `test-certificates-module.js`. | inserts `parents(student_id,full_name,relationship)`. **schema-mismatched.** | [Gap] |

### 4.5 ID Cards (`/api/admin/id-cards*`, `idCardStore`, `bulkImportService`, `students.guardian_name`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-IDC-01 | Parent / Guardian Name on card. | **`students.guardian_name`.** | [Implemented] |
| XMOD-IDC-02 | Not from `parents`. | **`routes/schoolAdmin.js` does not join `parents`.** Parent created/edited here doesn't update card. | [Gap] |
| XMOD-IDC-03 | Field optional. | `guardianName` optional; `''`. | [Implemented] |
| XMOD-IDC-04 | Bulk import. | `guardianName` alias `parent name/guardian name/father name/mother name`→`students.guardian_name`; `Parent / Guardian Name` ≤150. | [Implemented] |
| XMOD-IDC-05 | `{{student.guardianName}}`. | `school.name • student.guardianName`. | [Implemented] |
| XMOD-IDC-06 | Billing/primary. | **not used.** | [Implemented] |

### 4.6 Billing / Finance (`/api/finance`, `student_fee_assignments`, `fee_payments`, `invoices`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-FIN-01 | Billing Contact UI. | **no-op.** | [Gap] |
| XMOD-FIN-02 | `is_billing`. | **no DB column.** | [Gap] |
| XMOD-FIN-03 | Billing recipient. | fees/invoices keyed by **`student_id`**; parent **not** auto-notified; no `student_parents` join. | [Implemented] |
| XMOD-FIN-04 | `is_primary`. | **not used for billing.** | [Gap] |
| XMOD-FIN-05 | Parent portal fee view. | `GET /api/portal/parent/children/:id/overview` (duePaise); **parent query broken §4.3.** | [Partial] |

### 4.7 Communication (`/api/communication*`, `announcements`, `notifications`, `parent` role)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-COM-01 | Parent-targeted notices. | `parent` role; **no `parents`/`student_parents` join.** | [Partial] |
| XMOD-COM-02 | Parent contact for sending. | **not sourced from `parents`.** | [Gap] |
| XMOD-COM-03 | `is_primary`. | not used. | [Implemented] |

### 4.8 Transport (`/api/transport`, `transport_assignments`, `LiveGPSTracker`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-TR-01 | `student_id`. | `transport_assignments.student_id`. | [Implemented] |
| XMOD-TR-02 | "Alert parents". | frontend **local `toast.success`; no backend SMS/notify**. | [Gap] |
| XMOD-TR-03 | Parent phone. | **not read from `parents`.** | [Gap] |

### 4.9 Audit Log (`audit_logs`, `GET /api/audit*`, `logAudit`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-AUD-01 | `CREATE Parent`. | `entity_type='Parent'`,`entity_id`,`student_id`,`relationship`. | [Implemented] |
| XMOD-AUD-02 | `UPDATE Parent`. | `student_id`. | [Implemented] |
| XMOD-AUD-03 | `DELETE Parent`. | `student_id`. | [Implemented] |
| XMOD-AUD-04 | Read back. | `GET /api/audit*` `readAudit` super/school_admin. | [Implemented] |
| XMOD-AUD-05 | `my-activity`. | user's own. | [Implemented] |
| XMOD-AUD-06 | tenant/user/role/ip/user-agent. | populated. **Cross-tenant attacker tenant recorded.** | [Implemented] |
| XMOD-AUD-07 | `logAudit` swallows. | op unaffected. | [Implemented] |
| XMOD-AUD-08 | no audit. | no-op PUT still audits; **frontend-only `isBilling`/`billingContact` not; PUT failure not (rollback); `logAudit` is post-commit.** | [Implemented] |
| XMOD-AUD-09 | `isBilling`. | not audited. | [Gap] |

### 4.10 RBAC / Permissions (`useAuthStore`, `RoleGate`, `PERMISSION_MATRIX`, `requireRole`, `resolveTenant`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-RBAC-01 | Menu role. | super_admin/school_admin/teacher. | [Implemented] |
| XMOD-RBAC-02 | Route guard. | `RoleGate` auth-only. | [Partial] |
| XMOD-RBAC-03 | `parents` permission. | defined; **not enforced here.** | [Gap] |
| XMOD-RBAC-04 | Backend read. | any auth. | [Implemented] |
| XMOD-RBAC-05 | Backend write. | `super_admin/school_admin/admin`. | [Implemented] |
| XMOD-RBAC-06 | `admin`/`school_admin`. | symmetric. | [Implemented] |
| XMOD-RBAC-07 | `super_admin`. | `X-Tenant-ID`. | [Implemented] |
| XMOD-RBAC-08 | `403`. | frontend `→/403`. | [Implemented] |
| XMOD-RBAC-09 | `teacher` writes. | menu shows; backend `403`. | [Partial] |

### 4.11 Multi-Tenant Isolation (`tenants`, `tenant_id`, `resolveTenant`)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-TEN-01 | GET list. | tenant-scoped student + `p.tenant_id`. | [Implemented] |
| XMOD-TEN-02 | POST. | `tenant_id` from student; body ignored. | [Implemented] |
| XMOD-TEN-03 | `parents.tenant_id`. | match student; FK cascade. | [Implemented] |
| XMOD-TEN-04 | `parent_users`. | `UNIQUE(tenant_id,…)`. | [Implemented] |
| XMOD-TEN-05 | **PUT cross-tenant.** | **weak.** | [Gap/Critical] |
| XMOD-TEN-06 | **DELETE cross-tenant.** | **weak.** | [Gap/Critical] |
| XMOD-TEN-07 | `student_parents` no `tenant_id`. | relies on both ends same tenant (app); no DB guard. | [Gap] |
| XMOD-TEN-08 | `parents.tenant_id NULL`. | invisible. | [Partial] |
| XMOD-TEN-09 | orphan cleanup tenant. | `p.tenant_id=$2`. | [Implemented] |
| XMOD-TEN-10 | `super_admin`. | header. | [Implemented] |

### 4.12 Shared Parent / Siblings & Orphan Handling (`student_parents` PK)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-SH-01 | One parent, two students. | two `student_parents` rows, one `parents` row. **No API to link existing parent; POST always `INSERT`.** | [Implemented]/[Gap] |
| XMOD-SH-02 | Sibling with same name. | `POST` per student → **duplicate `parents` rows**. | [Gap] |
| XMOD-SH-03 | Edit shared parent. | parent fields change for **all** linked students; `is_primary` per-student. **[verified].** | [Implemented] |
| XMOD-SH-04 | `is_primary` independent. | per-student. **[verified].** | [Implemented] |
| XMOD-SH-05 | Delete from one student. | unlink; retained if still linked; **orphan deleted if no links.** **[verified].** | [Implemented] |
| XMOD-SH-06 | No API unlink-without-delete. | DELETE removes link + orphan; no separate unlink. | [Partial] |

### 4.13 Concurrency & Data Integrity (DB)
| # | Scenario | Expected | Tag |
|---|---|---|---|
| XMOD-C-01 | `BEGIN/COMMIT/ROLLBACK`. | atomic. | [Implemented] |
| XMOD-C-02 | `ON CONFLICT`. | [Implemented] |
| XMOD-C-03 | concurrent `isPrimary`. | **race; two primaries; no lock.** | [Gap] |
| XMOD-C-04 | no `SELECT FOR UPDATE`. | [Gap] |
| XMOD-C-05 | no `is_primary` unique partial index. | [Gap] |
| XMOD-C-06 | `is_primary NULL`. | possible direct-DB; not app. | [Partial] |
| XMOD-C-07 | orphan on cross-tenant DELETE. | possible. **[verified].** | [Gap] |

---

## 5. End-to-End Ordered Flows

### Flow A — Create primary father (happy path)
1. `GET /api/students` → pick student UUID. 2. `GET /api/students/:id/parents` → `[]`. 3. **Add Parent**: `fullName='Ramesh Kumar'`,`relationship='Father'`,`phone`,`email`,`isPrimary=true`. 4. `POST`. 5. `201`; `student_parents(is_primary=true)`. 6. `fetchParents`; row `father`,Primary `Yes`,Billing `Yes`. 7. DB check `parents.first_name='Ramesh',last_name='Kumar',relation='father',tenant_id=student.tenant_id`. 8. `audit_logs CREATE Parent`.

### Flow B — Add second guardian, switch primary
1. **Add** `Sita Kumar`,`Guardian`,`isPrimary=false`. 2. first stays primary. 3. **Edit** second, set Primary. 4. `PUT isPrimary=true`. 5. first demoted; ordered first. 6. `audit UPDATE`. 7. verify `COUNT(is_primary=true)=1`.

### Flow C — Edit + clear semantics
1. **Edit** → change `fullName`,`relationship`,`phone`,`email`. 2. clear phone/email → **not cleared (frontend)**; clear `isPrimary`. 3. backend `PUT phone=null` clears (API). 4. `first_name`/`last_name` can't be emptied; `last_name=''` possible via `fullName:''` API. 5. `relationship` required-valid. 6. audit.

### Flow D — Delete
1. **Delete** → modal. 2. **Yes, Remove**. 3. `DELETE`. 4. `student_parents` removed. 5. orphan `parents` removed if no links. 6. `parent_users` cascade. 7. `audit DELETE`. 8. shared parent retained for sibling.

### Flow E — Cross-module (target contract vs today)
1. Create parent. 2. **Portal** link `parent_users`. 3. parent children. **(today: `42703`.)** 4. **Certificate** parent name. **(today: `42703`.)** 5. **ID card** `students.guardian_name`. **(not synced.)** 6. **Admissions** enroll. **(today: `42703/23502`.)** 7. **Billing.** **(not wired.)** 8. **Audit.** **(works.)**

---

## 6. Regression Baselines (must keep passing)

- `GET /api/students/:studentId/parents` `200 {success,count,parents}`; ordered. 
- `POST` `201`, `PUT`/`DELETE` `200`, envelopes `{success,message,parent,data}` / `{success,message}`. 
- `400/401/403/404`, `23503→400`, `23502→400`, tx rollback, `ON CONFLICT`. 
- Relationship allowed-list lowercased; name splitting; `isPrimary` clear-others; orphan cleanup; `ON DELETE CASCADE`. 
- `audit_logs`. 
- Frontend `/students/parents`, form fields, `Add for Authorization`/`Update`, confirm modal, `toast`, `RoleGate`, `useAuthStore`, `api`, `normalizeApiError`, `403→/403`, `401` refresh. 
- `BACKEND_API_INTEGRATION_MATRIX.md` canonical parents rows (note `/api/parents*` legacy + stale `/api/parents/X/parents` claim). 
- **`students_test_scenarios.md` ParentGuardianManagement section is stale** vs current code.

---

## Appendix A — Verified Empirical Results (actual runs on live stack)

Signed JWT `tokenType:'access'`, secret `.env JWT_SECRET`, tenant `928a5ca5-6d2c-48f8-8d94-dd5d6e7c72b2`, real `students.id`. **All artifacts cleaned up.**

- no token → `401 Authentication required.`
- `GET` empty → `200 {success,true,count:0,parents:[]}`; `GET` as `teacher`→200
- `GET` bad id→`400`; numeric `123`→**`500 invalid input syntax for type uuid: "123"`**; unknown UUID→`404 Student not found.`; `nil`→`400`
- `POST` missing name→`400 Full name is required.`; missing rel→`400 Relationship is required.`; bad rel→`400 …father, mother, guardian, or other.`; blank→`400`; `phone=123`→`400 Phone must be a text value.`; `email=5`→`400 Email, occupation, and address must be text values.`; `userId='not-a-uuid'`→`400 Invalid user_id.`; `userId=<valid uuid not in users>`→`400 Invalid reference.`; bad student→`400`; unknown student→`404`; `teacher`→`403`; `parent`→`403`
- `POST` happy `201`; name `'  Ramesh   Kumar '`→`Ramesh Kumar`; `relation='father'`; phone/email trimmed; `is_primary=true`; `student_parents`. DB row `parents(...,relation='father',…)`, `student_parents(is_primary=true)`
- `fullName=123`→`201 '123'`; `fullName={}`→`201 [object Object]→first='[object',last='Object]'`; `fullName=['A','B']`→`201 first='A,B'`; `firstName=123`→**`500 (firstName||"").trim is not a function`**; `firstName='',lastName='Smith'`→`201 first='',last='Smith'`; single word→`last=''`; `relationship='FATHER'/' father '`→`father`; `isPrimary='yes'/1`→`true`; `isPrimary='false'`→**`true`** (JS `!!`)
- 2nd non-primary inserted; first stays primary; **`PUT isPrimary=true`→`200`, demotes other**; `GET` order `is_primary DESC, id`
- `PUT`→`200`; `fullName` re-split; `relationship`→lowercase; `phone=''`→`''`,`phone=null`→`NULL`,`phone=5`→**`200 '5'`**; `PUT phone=""` **frontend can't clear**; `firstName=''`→`400 first_name cannot be empty.`; bad `relationship`→`400`; unknown keys→`200` no-op; `tenant_id` in body→ignored; **`PUT fullName=''`→`200 last_name=''`.**; `PUT fullName+firstName+lastName`→**`500 multiple assignments to same column "first_name"`**; `firstName`+`first_name`→`200`. unknown parent→`404`; not linked→`404`; `teacher`→`403`
- **Cross-tenant admin `PUT isPrimary`→`200`, `student_parents.is_primary` set.**; **Cross-tenant `PUT phone`→`200` no-op `200`.**; **Cross-tenant `DELETE`→`200`, link removed, orphan `parents` retained.**; cross-tenant `GET/POST`→`404`. `audit` tenant=attacker.
- shared parent: `PUT` via s1 updates parent for s2; `is_primary` independent; `DELETE` s1 unlink retains; `DELETE` s2 orphan removes. **`parents` restored to 0; `student_parents` 0; `parent_users` 0; `students` 50.**
- `DELETE`→`200`, link removed, orphan `parents` removed if no links; `parent_users` cascade; `DELETE` unknown→`404`; `teacher`→`403`
- `audit_logs` `CREATE/UPDATE/DELETE` `entity_type='Parent'`.
- Legacy `/api/parents`: `GET /api/parents`→400; `GET /api/parents/X`→200; `POST /api/parents/X`→201; `PUT/DELETE /api/parents/X/:id`→200; **`/X/parents…`→404.**
- **`GET /api/portal/parent/children`→`500 column p.student_id does not exist`.** `POST /api/portal/link-parent`→**`400`** (numeric-only). `GET /api/portal/student/profile`→(404 no student / else **`42703→500`**).
- `GET /api/students/:id` works with UUID or `STU-…`; **`GET /api/students/:studentId/parents` UUID only.**
- Live schema read via `information_schema`/`pg_constraint`; `parents`,`student_parents`,`parent_users`,`student_users`,`admission_applications`,`certificate_templates`,`audit_logs`,`students` confirmed. Cascade tests rolled back. `students.guardian_name` etc.

---

## Appendix B — Known Gaps & Remediation (current vs target)

**Gaps verified today:**
1. **No `is_billing`.** Billing Contact UI no-op; Billing=`is_primary`. → add `student_parents.is_billing`, send+persist, use for billing/notifications.
2. **Clearing phone/email on edit doesn't clear.** `undefined` dropped. → send `null` (or `''`) to clear; server `trimOrNull`.
3. **No DB-enforced single primary.** → partial unique index `WHERE is_primary`; `SELECT FOR UPDATE`; transactional clear+set; invariant trigger.
4. **Zero-primary allowed.** → re-promote another on `isPrimary=false`.
5. **`PUT fullName:''→200 last_name=''`.** → reject empty `fullName`.
6. **`PUT fullName` + `firstName`/`lastName`→`500`.** → reject combo or merge.
7. **POST `firstName`/`lastName` type unvalidated→`500`.** → `isOptionalString`.
8. **POST `fullName` stringified→`201`.** → require string.
9. **PUT `phone`/`email`/`user_id` no type check.** → validate; `isUuid(user_id)`.
10. **No email/phone format.** → `isValidEmail`; phone regex/E.164.
11. **No maxLength.** → client `maxLength` + server checks (`VARCHAR` lengths) → `400`.
12. **`isPrimary` JS `!!`.** → strict boolean; reject `'false'`.
13. **Numeric id → `500`.** → `isValidId` drop numeric for UUID columns, or `22P02→400`.
14. **`nil`/version.** ok; `student_id` string rejected for parents.
15. **PUT/DELETE tenant weakness.** → verify `studentId` in tenant; `parents.tenant_id`; `student_parents` tenant guard (add `tenant_id`); `AND tenant_id`. **[Critical]**
16. **Cross-tenant misleading `200`.** → `404`/`403`.
17. **No API to link existing parent.** → `POST …/link-existing` or reuse `parents.id`; prevent sibling duplicates.
18. **`students.guardian_name` not synced.** → sync or source ID card/admissions from `parents`.
19. **Admissions `INSERT parents(student_id,full_name,relationship…)`.** → fix schema; `first_name/last_name`; `relation`; link `student_parents`; `app.parent_relationship` mapping; `018` migration; `admitted_student_id`.
20. **Certificates `parents.student_id/full_name/relationship`; `isParentLinkedToStudent p.student_id`; numeric-only ids.** → `first_name/last_name`; `relation`; join `student_parents`; UUID.
21. **Portal parent `p.student_id`; `full_name/relationship`; numeric-only `isPositiveId`; `parents.user_id` ignored; `motherName`.** → join `student_parents`; UUID; use `parent_users`+`parents.user_id`; `relation`; real mother.
22. **Frontend `relationship` case mismatch.** → capitalize to match options.
23. **`isBilling` local-only** etc. 
24. **`teacher` shown edit/delete but backend 403.** → wire `PERMISSION_MATRIX`.
25. **No `aria`/`data-testid`; no inline field errors.** → a11y + field errors.
26. **No edit `occupation/address/userId/avatar`.** → expose.
27. **`GET /api/students` silent failure.** → toast.
28. **No `updated_at`.** → add + trigger.
29. **`parents.tenant_id NULL` / `student_parents.is_primary NULL`.** → `NOT NULL`.
30. **Cross-module stale docs.** `students_test_scenarios.md`, `BACKEND_API_INTEGRATION_MATRIX.md` `/api/parents/X/parents`, Certificates/Portal tests. 

---

*Generated from `school-frontend/src/features/students/components/ParentGuardianManagement.tsx`, `school-frontend/src/app/router.tsx`, `school-frontend/src/components/layout/RootLayout.tsx`, `school-frontend/src/components/auth/RoleGate.tsx`, `school-frontend/src/features/auth/store.ts`, `school-frontend/src/lib/axios.ts`, `school-frontend/src/lib/permissions.ts`, `school-backend/src/routes/parents.js`, `school-backend/src/routes/students.js`, `school-backend/src/routes/admissions.js`, `school-backend/src/routes/certificates.js`, `school-backend/src/routes/portal.js`, `school-backend/src/routes/schoolAdmin.js`, `school-backend/src/routes/communication.js`, `school-backend/src/routes/audit.js`, `school-backend/src/middleware/{auth,tenant,errorHandler}.js`, `school-backend/src/utils/{validators,auditLogger}.js`, `school-backend/src/app.js`, `school-backend/db/migrations/004_students.sql`, `school-backend/db/pgadmin_full_schema.sql`, live PostgreSQL `school_erp`, `BACKEND_API_INTEGRATION_MATRIX.md`.*


---

## 7. Remediation Completed (code-level, verified)

> The scenario document above describes the **original** state. The following gaps have now been **implemented in code** and verified against the live stack + migrated DB. **(Parent/Guardian module + DB hardening + safe cross-module fixes.)** No claim is made that every scenario was re-run; key behaviors were re-tested. Original `[Gap]/[Partial]/[Critical]` tags above remain as "original state."

### 7.1 Database � migration `db/migrations/034_parent_guardian_hardening.sql` (idempotent, applied to live DB)
- `parents.updated_at` + `set_updated_at` trigger. **(gap 28)**
- `student_parents.is_billing bool NOT NULL DEFAULT false`. **(gap 1/23)**
- `student_parents.tenant_id uuid`, backfilled from `students`, `NOT NULL`, FK `tenants ON DELETE CASCADE`. **(gap 15)**
- `student_parents.is_primary NOT NULL`. **(gap 29)** + `UPDATE � WHERE is_primary IS NULL?false`.
- **`UNIQUE INDEX uq_student_parents_one_primary ON student_parents(student_id) WHERE is_primary`.** **(gap 3)** + duplicate-primary demotion + `parents.tenant_id NOT NULL`.
- `admission_applications` + `admitted_student_id`,`reviewed_by`,`reviewed_at`,`decision_date` (+ FKs). **(gap 19)**
- `is_billing` added to `student_parents`. `pg_advisory_xact_lock`. 

### 7.2 Backend `routes/parents.js` (rewritten; superset of prior contract)
- **`isUuid`** (drop numeric-id?500); **numeric id ? `400`.** `studentId`/`id` **UUID**. **(gap 13/14)**
- **Tenant safety [Critical gap 15/16]:** verify `students.tenant_id` for `GET/POST/PUT/DELETE`?`404`; `parents.tenant_id`?`404`; `student_parents.tenant_id` guard; `AND tenant_id`; orphan `parents.tenant_id`; no cross-tenant `200`. 
- **`isPrimary` strict boolean** (reject `'false'`,`1`,�) `400`. **(gap 12)**
- **`isBilling`/`is_billing`** strict bool, persisted, returned `is_billing`. **(gap 1/23)**
- **`fullName:''?400`; fullName+firstName/lastName combo?`400`.** **(gap 5/6)**
- **POST `fullName`/`firstName`/`lastName` require string.** **(gap 7/8)**; `firstName`-only/`lastName`-only allowed; `last_name=''` still possible in DB but not produced by API.
- **PUT `phone`/`email`/`occupation`/`address`/`user_id`/`avatar_url` type-checked.** **(gap 9)**; `isUuid(user_id)`. 
- **`isValidEmail`.** **(gap 10)** + **`isValidPhone`.** + **maxLength?`400`.** **(gap 11)**; `''?NULL`; **clearing phone/email works**. **(gap 2)**
- **Single-primary invariant** `clearOtherPrimary` + `ensurePrimary` (re-promote another on `isPrimary=false`/`DELETE`; promote first; `pg_advisory_xact_lock`). **(gap 3/4)** 
- **`POST /api/students/:studentId/parents/link-existing`.** **(gap 17)**
- **`syncGuardianName`.** `students.guardian_name` synced from primary parent. **(gap 18)**
- **`updated_at`.** **(gap 28)** `23505?409`; `22P02/22001?400`. **`GET` order**. audit `is_billing`. 
- `relationship` allowed-list lowercased; `relation`. 

### 7.3 Frontend `ParentGuardianManagement.tsx`
- **`isBilling` ? `is_billing`; `isBilling` sent.** **(gap 1/23)** (no longer mirrors `is_primary`). 
- **Send `null` to clear phone/email.** **(gap 2)**; **`isBilling`.** 
- **Relationship case** lowercase value matching options + labels. **(gap 22)**
- **`maxLength`.** **(gap 11)**; client email check. **(gap 10)**
- **`aria-label`.** **(gap 25)**; `canWrite` (**hide Add/Edit/Delete**). **(gap 24)**
- **`hasPermission(...,'parents','create')`.** **(gap 24)**
- **`GET /api/students` failure ? `toast`.** **(gap 27)**
- **`RoleGate requiredRoles`.** `/students/parents`. **(gap 24)**
- `tsc --noEmit` clean. 

### 7.4 Cross-module
- **Admissions** `INSERT INTO parents(...)`.** **(gap 19)** `first_name/last_name`,`relation`, no `student_id`/`full_name`/`relationship`; `app.parent_relationship`?allowed (`father/mother/guardian/other`,`'parent'?guardian`,default `guardian`); **`student_parents` link (one primary)**; `students.guardian_name` sync; **`admitted_student_id`.**; `reviewed_by = req.user.id`. 
- **Certificates** **(gap 20)** parent query `first_name/last_name`,`relation`,`student_parents`,`is_primary`,tenant; `full_name`.; `isParentLinkedToStudent`.** `student_parents` + `parent_users` + `parents.user_id` + email; no `p.student_id`.; **`isUuid`.** (no numeric-only). **`motherName`.** **`fatherName`.**
- **Portal / Parent Portal** **(gap 21)** `GET /portal/parent/children`. `student_parents` (no `p.student_id`); `relation`; `parent_users`+`p.user_id`+email; `full_name`.; `GET /portal/student/profile` `guardian`. `student_parents`,`relation`,`full_name`.; **`isPositiveId`?UUID** (`link-parent`/`link-student`/`overview`); **`resolveCurrentParentId`.** `parents.user_id`. 
- **ID Cards** via **`students.guardian_name` sync.** **(gap 18)** 
- **Student `guardian_name`.** preserved. 
- **Audit.** still. 
- **`is_primary`.** still `ORDER BY`. 

### 7.5 Verified empirically (live, cleaned up)
`numeric?400`; `fullName=''?400`; combo?`400`; bad email?`400`; clearing?`null`; `phone=5?400`; `userId=garbage?400`; `isPrimary='false'/1?400`; `fullName=123/firstName=1?400`; `is_billing`; single-primary; re-promote; `link-existing`; `syncGuardianName`; **cross-tenant?`404`.**; `POST /portal/link-parent`?200; `GET /portal/parent/children`?200 (no `42703`); `GET /portal/student/profile` guardian; DB restored. Migration applied. `tsc` clean. 

### 7.6 Gaps still NOT fully completed (honest)
- **`is_billing`.** persisted + exposed; **finance/invoices/notifications not rewired to use `is_billing`.** **[Partial]**
- **Communication** still not sourcing recipients from `parents`. **[Gap]**
- **Transport** "alert parents" still frontend local toast; no backend SMS. **[Gap]**
- **`GET /portal/parent/children/:studentId/overview`.** parent-linkage not re-checked. **[Gap]**
- **No `data-testid`.** **[Partial]**; no inline per-field error messages (toast + `aria`). **[Partial]**
- **No UI** for `occupation`/`address`/`userId`/`avatarUrl` (backend supports). **[Partial]**
- **Phone.** light validation + length; not strict E.164. **[Partial]**
- **At-least-one-primary.** implemented; but a student with zero links has no primary; `isPrimary=false` on sole� promotes self/excluded?(unique allows zero if no other) � see code. **[Partial]**
- **`PERMISSION_MATRIX`** no `admin` key; combined with `WRITE_ROLES`. **[Partial]**
- **`parents` mother/father.** `relation='mother/father'`; no separate columns. 
- **Cross-module stale docs.** other `*.md` not regenerated. **[Partial]**
- **`students.guardian_name`.** synced when a primary parent exists; manual `guardian_name` not cleared when no parent. 
- **Shared parent.** `link-existing`.** + duplicate-prevent via link; app. 
- **`XMOD-ADM` `018`...** my `034`. 
- **`motherName`.** now real `relation='mother'`; father `relation='father'`. 


---

## 8. Remaining Remediation Completed

> Builds on �7. Verified against live stack + migrated DB; DB restored clean; `tsc --noEmit` clean; backend restarted; no source regressions.

### 8.1 Finance `is_billing`
- `GET /api/fees/billing-contacts` + `GET /api/fees/students/:studentId/billing-contact`.** `student_parents.is_billing=true`, tenant-scoped, `full_name`,`relation`,`phone`,`email`,`user_id`,`is_primary`. 
- **Notifications** `POST /api/notifications/send` `isBilling`. 
- Fee assignment/invoice **creation still keys by `student_id`** (no recipient column); billing contact is exposed for invoicing. 

### 8.2 Communication
- `POST /api/notifications/send`. `parentsOnly:true` or `targetRole:'parent'|'parents'`.** + optional `studentId`,`isBilling`,`isPrimary`.** Recipients sourced from `users` + `parents` + `student_parents` + `parent_users` (`parents.user_id` or `parent_users.user_id`); `DISTINCT`. `notifications`. 
- `targetRole='parent'`.** no longer relies on `users.role='parent'`. 

### 8.3 Transport
- `POST /api/transport/alert-parents`.** `{title,message,type,actionUrl,studentId,routeId,isBilling}`. Resolves linked-account parents from `parents`+`student_parents`+`parent_users`; `transport_assignments`. `notifications`. **Real backend notification.** (No external SMS/email provider integrated.) Frontend `LiveGPSTracker`. local toast unchanged. 

### 8.4 Portal
- `GET /api/portal/parent/children/:studentId/overview`.** `parent` role must be **linked** (`parent_users`/`parents.user_id`/email + `student_parents`)?`403`. 

### 8.5 Frontend `ParentGuardianManagement`
- **`data-testid`.** (`add-parent`,`parent-full-name`,`parent-relationship`,`parent-phone`,`parent-email`,�); `aria-label`. 
- **Inline per-field errors** `fieldErrors`. `role=alert`.** (name/relationship/student/email/phone/occupation/linked-user). 
- **Expose `occupation`,`address`,`linkedUserId`,`avatarUrl`.** sent (`occupation`,`address`,`avatarUrl`,`userId`); prefilled on edit; `null` clears. 
- **PERMISSION_MATRIX.** `hasPermission`. + **`admin`?`school_admin` alias.** 
- `tsc`. 

### 8.6 Validation
- **Phone** E.164 `/^\+[1-9]\d{1,14}$/`. OR light (=4 digits, `+ - ( ) .`, spaces). **Not** strictly E.164-only. `maxLength`. `VARCHAR(20)`. 
- **`PERMISSION_MATRIX`. `admin`.** alias. 

### 8.7 Single-primary
- `ensurePrimary`.** re-promote earliest other; `CASE�DESC NULLS LAST`. **student with links ? exactly one `is_primary`**; sole `isPrimary=false`.?still primary; zero-links?none. **unique index.** 

### 8.8 Stale docs
- Appended supersede note. `BACKEND_API_INTEGRATION_MATRIX.md`. + **corrected `/api/parents/X/parents`.** 
- Appended supersede note. `test_scenarios_each_menu/students_test_scenarios.md`. 

### 8.9 Verified empirically
`GET /fees/billing-contacts?200`; `billing-contact?200`; `POST /notifications/send?201`; `POST /transport/alert-parents?201`; `GET /portal/parent/children/:id/overview` `200`/`403`. `tsc`. DB restored. `parents/sp/pu=0`. 

### 8.10 Still not (inherent)
- Fee **assignment/invoice creation** not changed to require `is_billing`. **Transport/notifications not** sending external **SMS/email** (no provider); in-app `notifications`. only. **`is_billing`.** exclusive-per-student not enforced. **`GET /portal/student/profile`.** not re-checking. 
