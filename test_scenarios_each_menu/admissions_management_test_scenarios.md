# Admissions Management — Comprehensive Test & Validation Scenarios

This document covers **Positive Scenarios**, **Negative Scenarios**, **Field-Level Validations**, and **Linkable (Cross-Module) Scenarios** for the **Admissions Management** feature across the Frontend (**React + Zustand**), Backend (**Express + PostgreSQL**), and Database.

Scope: `/admissions` → `AdmissionsBoard` ("Admissions Management", sidebar `ADMISSIONS → Admissions Board`), its four sub-tabs (**Pipeline**, **Application Form**, **Document Verification**, **Offer Generator**), the always-on **AI Admission Assistant**, **New Inquiry** modal, backend router `/api/admissions`, and the `admission_applications` table plus cross-module links.

> [!NOTE]
> **Implementation status.** Findings below are tagged **[Implemented]**, **[Partial]**, **[Gap]**, or **[Not Implemented]**. Tags are *evidence-backed*: produced by reading source **and** by running the app against the live PostgreSQL database (see §8 Evidence Log). Key reality checks on the current schema:
> - The route references **6 columns that do not exist** on `admission_applications` (`previous_grade`, `documents_submitted`, `review_notes`, `decision_remarks`, `interview_notes`, `created_by`). Verified `500`s on `GET /applications`, `POST /applications`, `PATCH /status`, `POST /interview`. `GET /stats` works. **Most happy-path API scenarios are currently blocked** until schema is aligned (§7).
> - `admission_applications.id` is **UUID**, but `isPositiveId()` is `/^\d+$/`, so `GET /applications/:id`, `PUT /applications/:id`, `GET /:id/documents` **always 400** on this DB.
> - `PATCH /applications/:id/status` **rejects `status:'enrolled'`** (400); `reviewed_by = Number(req.user.id)` → **`NaN`** for UUID users → 500. `enrolled` is only reachable via `POST /applications/:id/enroll`, which is itself broken (see §7).
> - **No admissions-specific Zustand store** exists; Admissions uses local `useState` + shared axios `api`. The app is React+Zustand globally (`useAuthStore`, `useAcademicStore`, …). The user request says React+Zustand; admissions menu itself does not use Zustand.
> - **Application Form, Document Verification, Offer Generator, AI Assistant** are **client-side simulations** — no API, no persistence. Only **Pipeline** and read-only **Document Verification loading** hit the backend.
> - `GET /api/admissions/stats` + `GET /api/admissions/applications` require auth; **no public application endpoint** (contradicts `BACKEND_API_INTEGRATION_MATRIX.md` "Public / admin").
> Existing runnable smoke: `school-backend/test-all-modules.js` ("MODULE 1: ADMISSIONS & ENROLMENT"). Existing doc style mirrors `test_scenarios_each_menu/*`.

---

## 1. Module Reference

### 1.1 UI Route, Navigation & Entry Points

| Item | Detail |
|---|---|
| Route | `/admissions` (`src/app/router.tsx:236`, `{ path: 'admissions', element: wrap(AdmissionsBoard) }`, **no `RoleGate`**, **no `hasPermission` check**) |
| Sidebar | `ADMISSIONS → Admissions Board`, `UserCheck` icon (`src/components/layout/RootLayout.tsx:150-153`, `:269-272`) |
| Page title | `Admissions Management` + `AI-powered admission pipeline — AY 2026–27` (`AdmissionsBoard.tsx:422-423`) |
| Component | `AdmissionsBoard` (`src/features/admissions/components/AdmissionsBoard.tsx`) |
| Tabs | `pipeline`, `application`, `verification`, `offer` (`activeTab`, `AdmissionsBoard.tsx:343,444-464`) |
| Sub-components | `ApplicantCard`, `ApplicantDrawer`, `ScoreBadge`, `StatCard`, `New Inquiry` modal; `ApplicationForm.tsx`, `DocumentVerification.tsx`, `OfferLetterGenerator.tsx`, `AdmissionAssistant.tsx` |
| State (Zustand) | **No admissions store.** `useAuthStore` (`src/features/auth/store.ts:55`) for auth/roles; everything else local `useState`. (`grep zustand` in feature = no match.) |
| Data load | `useEffect(fetchApplications, [])` → `GET /admissions/applications?limit=100` (`AdmissionsBoard.tsx:345-357`); `DocumentVerification` separate `GET` on mount |
| API client | shared axios `api` (`src/lib/axios.ts`; base `VITE_API_BASE_URL||/api`, `withCredentials`, Bearer `localStorage.access_token`, `X-Tenant-ID`, silent `/auth/refresh`, 401→`/login`, 403→`/403`, `normalizeApiError`) |
| Permissions (UI, not enforced) | `Module='admissions'`; `{view,create,edit,delete,export,approve}` (`src/lib/permissions.ts`); `PERMISSION_MATRIX`, `hasPermission`, `getAccessibleModules`, `RoleGate`; **admissions uses none server-side** |
| Page size | fixed `limit=100` in UI; backend allows 1–100, default 20 |

### 1.2 Pipeline Stages & Status Mapping

`StageId = inquiry | applied | screened | interview | offered | enrolled | rejected` (`AdmissionsBoard.tsx:19,41-49`). **No `waitlisted`.**

`STATUS_TO_STAGE` (backend status → UI stage, `:54-67`): `inquiry→inquiry`, `submitted→applied`, `applied→applied`, `under_review→screened`, `shortlisted→screened`, `screened→screened`, `interview_scheduled→interview`, `interview→interview`, `approved→offered`, `offered→offered`, `enrolled→enrolled`, `rejected→rejected`. Unknown → `applied`. **`withdrawn` (DB/backend status) → `applied`.**

`STAGE_TO_STATUS` (UI stage → backend, `:69-77`): `inquiry→submitted`, `applied→submitted`, `screened→under_review`, `interview→interview_scheduled`, `offered→approved`, `enrolled→enrolled`, `rejected→rejected`. Fallback `newStage`. **`enrolled→enrolled` will 400** (backend `validStatuses` excludes `enrolled`).

**Backend statuses** (`PATCH /status`, `admissions.js:514-522`): `submitted, under_review, shortlisted, interview_scheduled, approved, rejected, withdrawn`. Plus `enrolled` written **only** by `/enroll`. `isDecision = approved||rejected` → `decision_date=NOW()`. **No transition matrix**; any→any allowed; no `isPositiveId`; no `requireRole`. `reviewed_by=Number(req.user.id)`, `reviewed_at=NOW()`, `review_notes`/`decision_remarks` COALESCE. **DB has no CHECK**; `admission_status` ENUM (migration 013) belongs to legacy `admissions`, not used here. `enrolled`-from-PATCH blocked only by app, not DB.

### 1.3 Applicant Model & Mapping

`Applicant` (`AdmissionsBoard.tsx:21-39`). `mapApplicationToApplicant` (`:79-95`):
- `id=String(app.id)`, `name = first …` reads `app.student_first_name`/`app.student_last_name` (only on single GET) **→ falls back `app.application_number`** on list; `grade=applying_class_name||'Unassigned'`; `dob=date_of_birth.slice(0,10)`; `gender male→Male/female→Female/else Other`; `parentName=app.guardian_name||'—'` (**actual `parent_name` not read on list**); `phone=app.guardian_phone||'—'` (**actual `parent_phone` not read**); `email=app.guardian_email||'—'` (**actual `parent_email` not read**); `source=app.source||'Website'` (**no `source` column**); `appliedDate=created_at.slice(0,10)`; `lastUpdated=updated_at.slice(0,10)`; `priority='Medium'`; `documents=[]`; `notes=app.notes||undefined`. `aiScore`/`aiRemark` never set.
- `SOURCES` (UI only, not persisted): `Website, Referral, Walk-in, School Fair, Social Media, WhatsApp, Google Ads`. New-Inquiry `source` select **not sent**.
- **New Inquiry** (`handleNewInquirySubmit`, `:379-409`): name `required`, grade (Grade 1/2/6/9 hardcoded), parent `required`, phone `required`; splits full name; **posts `studentFirstName/studentLastName/applyingClassName/guardianName/guardianPhone`** (+ no `source`, no `dateOfBirth`, no `gender`) → **backend 400** (keys mismatch + missing required). Optimistic prepend or `fetchApplications`. AI-auto-scoring note is **cosmetic**. **[Gap]**
- **Stage change** (`handleStageChange`, `:366-377`): optimistic update + `lastUpdated=today`, `PATCH .../status`, `STAGE_TO_STATUS[stage]||stage`, `toast`, **rollback `setApplicants(prev)` on error**; no refetch; `enrolled` → backend 400 → rollback. `Move to {next}` button rules `stageIdx < STAGES.length-2`, hidden for `rejected`.
- **Stats** (`:411-415,436-441`): `total`, `enrolled`, `offered`, `conversion=enrolled/total`, **`+12 this week`, `↑4% vs last year`, `+N docs` are hardcoded/fake**; hardcoded `delta`.
- **Filters**: `searchQuery` (name|parent|id, case-insensitive, **client-side**); `filterSource==='All'||a.source===filterSource` (source never matches real data); kanban/list. **`Export`, `Edit2`, `Trash2`, `Download` have no onClick. [Not Implemented]**
- **Not rendered**: no document upload, no edit-applicant, no delete-applicant UI, no `withdrawn`, no assigned-to, no review-notes input, no interview scheduling UI, **no `POST /enroll` button in this component**.

### 1.4 Application Form (Tab `application`, `ApplicationForm.tsx`)

3-step wizard (Student / Parent / Documents) + success screen. **No backend call.**
- Step 1 req: `studentName`, `dob`, `grade`. `dob` `<input type=date>` no min/max. `grade` select `''/Pre-K/Kindergarten/Grade 1/Grade 2`.
- Step 2 req: `parentName`, `phone`. optional `email` (`type=email`, no `required`), `address`. `phone type=tel` no pattern.
- Step 3 docs: `birthCert` **"*"**, `idProof` **"*"**, `reportCard` optional; `type=file`, **no `accept`, no size/type check, not validated on submit, not uploaded**. Hints: birth `PDF,JPG,PNG ≤5MB`, report `PDF ≤10MB`, id `Aadhar/Passport/Driver License`.
- `handleNext` re-validates only steps 1-2 with `toast.error('Please fill in all mandatory fields.' / 'Please fill in parent/guardian details.')`. **`handleSubmit` only `setIsSubmitting(true)`, `setTimeout(2000)`, success toast, `setStep(4)`. [Not Implemented]**
- Success (step 4): claims `We've sent a confirmation email to {email}` (even empty), `AI Document Verification`, `Entrance Test`, `Admission Committee Review`. **No reset; `Back` hidden.** `isSubmitting` spinner; double-click guard via `disabled`.
- Note: claims "Academic Year 2026-27".

### 1.5 Document Verification (Tab `verification`, `DocumentVerification.tsx`)

`VerificationTask{id,applicantName,grade,documentType,submissionDate,status Pending|Failed_AI|Verified|Rejected,aiConfidence,aiIssue}`. On mount `GET /admissions/applications`, map `id=application_number||DOC-id`, `applicantName=first_name last_name`, `grade=applying_class_name||'Grade 1'`, `documentType='Application Dossier'`, `submissionDate=created_at.slice(0,10)`, `status approved→Verified / rejected→Rejected / under_review→Failed_AI / else Pending`, `aiConfidence approved?95:60`, `aiIssue under_review?…`. **Reads `first_name`/`last_name` correctly. [Partial]**
- `GET /admissions/applications` returns **500** on current schema → error logged `console.error`, empty `tasks`, "All Caught Up!". 
- Filters `Failed_AI|Pending|All` (default `Failed_AI`), `searchTerm` (applicant/id, client). View modal **simulated** ("This is a simulated secure document viewer…"), `Download` no onClick.
- `handleAction approve/reject` → **local `setTasks` only + toast; no API; no persistence; not tied to `/status`. [Not Implemented]** `GET /api/admissions/:id/documents` exists but returns `count:0,data:[]`, `"No admission documents are registered yet"` and `isPositiveId` digit check (**UUID→400**); **document storage not implemented.**
- `ApplicationForm` "AI verification"/`AdmissionAssistant` AI not real. **No `documents_submitted` round-trip.**

### 1.6 Offer Generator (Tab `offer`, `OfferLetterGenerator.tsx`)

Hardcoded `offer` `{applicantId:'ADM-2026-001',name:'Arjun Sharma',grade:'Grade 6',date,academicYear:'2026-27',fees{admission:50000,tuition:120000,total:170000}}`. **No setters, no applicant selection, no backend, no finance link, no PDF, no email. [Not Implemented]** `handleSendOffer` `setTimeout(2000)`, `toast 'Offer Letter generated and emailed successfully!'`, `isSent`. `Ref: OFF/{academicYear.replace('-','')}/{applicantId.split('-')[2]}`. Fee `total` hardcoded (not recomputed). `Download PDF` no onClick. `₹` `toLocaleString('en-IN')`. **Does not set `approved`/`offered` or any `admission_applications` field.**

### 1.7 AI Admission Assistant (`AdmissionAssistant.tsx`, always rendered)

Simulated. `messages`, `inputValue`, `isTyping`, `showLeadForm`, `leadForm{name,phone,email}`. `handleSend` trims, blocks empty, `setTimeout(1200)`, keyword `fee`→fee msg, `apply|admission`→…, else default; **`setShowLeadForm(true)` in all branches**; `isLeadForm` prop unused. **No AI, no API. [Not Implemented]** Lead form req `name`,`phone` (`toast.error('Name and Phone are required.')`), `phone type=tel`, `email type=email` optional; `handleLeadSubmit` **no persistence**, success toast, message appended. `msg.isLeadForm` unused; `showLeadForm && !isTyping`.

### 1.8 Backend API Surface (`src/routes/admissions.js`, mounted `app.use('/api/admissions', …, authenticateToken)` `app.js:83,113`)

Prefix `/api`. All routes require `authenticateToken`. `requireTenant` → `401 {success:false,message:'Tenant authentication required.'}` if no `req.user.tenantId`. `tenant_id` always `$1`. `req.user.id` from JWT `sub||id`. `isAdmin()` (`school_admin||admin`) **defined :18-21, never used. No `requireRole`. No `express-validator`. No `multer`.** Global `express.json({limit:'10mb'})`, `express-urlencoded`, `helmet`, `compression`, `cors`, `cookie-parser`, **rate-limit 300/15min/IP on `/api`**, `/api/health`, 404, `errorHandler` (`{success:false,error:{message,stack?dev},message}`, `status||500`, `res.headersSent→next`), `logAudit`. `Router` prints `Admissions router loaded`. `console.error('Get admission documents error'…)` on `/:id/documents`. 

| Method | Path | Auth/Role | Body | Success | Errors | Audit |
|---|---|---|---|---|---|---|
| GET | `/api/admissions/stats` | auth+tenant | — | `200 {summary{total_applications,submitted_count,under_review_count,shortlisted_count,interview_scheduled_count,approved_count,rejected_count,enrolled_count,withdrawn_count},byClass[{class_name,count}]}` (`COUNT(*)`, `FILTER`, `applying_class_name||'Unassigned'`, `GROUP BY`,`ORDER BY count DESC`) | 401,500 | no |
| GET | `/api/admissions/applications` | auth+tenant | query `status,academicYear,className,search,page=1,limit=20` (`page≥1`,`limit 1..100`,`parseInt||`,`total`,`totalPages`,`order id DESC`; `className` `ILIKE %..%`; `search` `ILIKE` on `application_number,first_name,last_name,parent_name,parent_phone`; `%`/`_` not escaped) | `200 {success,data[],pagination}` + `a.*` subset incl `documents_submitted,review_notes,interview_date,decision_date,admitted_student_id,previous_grade,created_at,updated_at` | 401,500 | no |
| GET | `/api/admissions/applications/:id` | auth+tenant | — | `200 {data}` `a.*` + `admitted_student_admission_number`,`student_first_name`,`student_last_name` (`LEFT JOIN students`) | **400 invalid id (`isPositiveId`)**,401,404,500 | no |
| POST | `/api/admissions/applications` | auth+tenant | `academicYear,firstName*,lastName,dateOfBirth*,gender*,className|appliedClass*,sectionName,parentName*,parentRelationship='Parent',parentPhone*,parentEmail,email,phone,address,previousSchool,previousGrade,documentsSubmitted=[]` | `201 {message:'Admission application submitted successfully.',data}` | **400 firstName/dateOfBirth/gender/class/parentName/parentPhone**,401,500 (`last_name NOT NULL`,`application_number UNIQUE`,`created_by`/`documents_submitted` missing,`gender.toLowerCase`,`Number(req.user.id)=NaN`) | CREATE `admission_application` |
| PUT | `/api/admissions/applications/:id` | auth+tenant | `firstName,lastName,dateOfBirth,gender,className,sectionName,parentName,parentRelationship,parentPhone,parentEmail,email,phone,address,previousSchool,previousGrade,documentsSubmitted,reviewNotes` | `200 {message:'Admission application updated successfully.',data}` `COALESCE` (can't clear; `null` ignored) `updated_at=NOW()` | **400 invalid id**,401,404,500 (`review_notes`,`documents_submitted`,`previous_grade` missing; `isPositiveId`) | UPDATE |
| PATCH | `/api/admissions/applications/:id/status` | auth+tenant | `status*` (`submitted,under_review,shortlisted,interview_scheduled,approved,rejected,withdrawn`; **not `enrolled`**),`reviewNotes,decisionRemarks` | `200 {message,data}` `reviewed_by=Number(req.user.id)`,`reviewed_at=NOW()`,`decision_date` if approved/rejected | **400 invalid status**,401,404,500 (`review_notes`,`decision_remarks`,`reviewed_by=NaN`,invalid uuid,**no `isPositiveId`→500 not 404**) | STATUS_CHANGE |
| POST | `/api/admissions/applications/:id/interview` | auth+tenant | `interviewDate*`,`interviewNotes` | `200 {message:'Interview scheduled successfully.',data}` sets `interview_scheduled`,`interview_date`,`interview_notes`,`reviewed_by=Number(req.user.id)`,`reviewed_at` | **400 interviewDate required**,401,404,500 (`interview_notes`,`reviewed_by=NaN`,no `isPositiveId`) | UPDATE schedule_interview |
| POST | `/api/admissions/applications/:id/enroll` | auth+tenant | `customAdmissionNumber?,section?,rollNumber?` | `201 {message:'Student successfully enrolled from application.',data{student,application}}` | 401,404,**400 already enrolled**,500 (**`students.student_id NOT NULL` not supplied**; unique `(tenant,lower(admission_number))`; `student_id UNIQUE`; `parents.last_name NOT NULL`; `reviewed_by=req.user.id` raw; `ROLLBACK`; no `isPositiveId`; no status check; no `student_enrollments`) | ENROLL `student` |
| DELETE | `/api/admissions/applications/:id` | auth+tenant | — | `200 {message:'Admission application removed.'}` | 401,**404 'not found or cannot be deleted once enrolled'** (`status != 'enrolled'`),500 (no `isPositiveId`→500) | DELETE |
| GET | `/api/admissions/:id/documents` | auth+tenant | — | `200 {applicationId,applicationNumber,count:0,data:[],message:'No admission documents are registered yet'}` | **400 invalid id (`/^\d+$/`)**,401,404,500 | no |

**Enroll tx** (`admissions.js:642-809`): `pool.connect` → `BEGIN` → `SELECT … FOR UPDATE` (`tenant`,`id`) → 404 ROLLBACK → already `enrolled`||`admitted_student_id`→400 ROLLBACK → `customAdmissionNumber` trim or `STU-${year}-${(COUNT students+1).padStart(4,'0')}` → `INSERT students(tenant_id,admission_number,first_name,last_name,date_of_birth,gender,class_name=applying_class_name,section=req.section||applying_section_name||'A',roll_number,email=app.email,phone=app.phone,address,status='active') RETURNING *` **(no `student_id`, no `admission_date`, no `class_id`/`section_id`, no `user_id`)** → if `app.parent_name`: `INSERT parents(tenant_id,first_name,last_name,relation∈{father,mother,guardian,other} else guardian ('parent'→guardian),phone=parent_phone,email=parent_email,address)`; `UPDATE student_parents SET is_primary=false WHERE student_id`; `INSERT student_parents …is_primary=true,is_billing=false,tenant_id ON CONFLICT(student_id,parent_id) DO UPDATE SET is_primary=true`; `UPDATE students SET guardian_name` → `UPDATE admission_applications SET status='enrolled',admitted_student_id,decision_date=NOW(),reviewed_by=req.user.id,reviewed_at=NOW(),updated_at=NOW()` → `COMMIT` → `logAudit` → `finally release`. **No `student_enrollments`, no finance, no communication.** **[currently 500 on this schema]**

### 1.9 Database Schema

**`admission_applications`** (live-verified; `pgadmin_full_schema.sql:355-381` + `034_parent_guardian_hardening.sql:100-125`; **not created by any `db/migrations`**; migration `013_admissions.sql` creates separate `admissions`; `scripts/migrate.js` runs `db/migrations/*.sql` sorted, tracks `schema_migrations`, **UUID→BIGINT rewrite if `tenants.id` bigint**, `034` `ALTER TABLE admission_applications` would fail if table absent; **`run-migrations.js` references non-existent migration names**, npm `migrate`→`scripts/migrate.js`):

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | NO | `uuid_generate_v4()` | PK `admission_applications_pkey`. **`isPositiveId` digit-check incompatible.** |
| `tenant_id` | `uuid` | yes(app always sets) | — | `→tenants(id) ON DELETE CASCADE`. No index. |
| `application_number` | `varchar(50)` | **NO** | — | **UNIQUE global** `admission_applications_application_number_key` (not per-tenant). App: `ADM-YYYY-SEQ-RAND4`, `SEQ=COUNT(*)+1`, `RAND=1000+floor(rand*9000)`. |
| `academic_year` | `varchar(50)` | yes | — | app default `YYYY-YYYY+1`. No FK to `academic_years`. |
| `first_name` | `varchar(100)` | **NO** | — | API validates non-empty. **No length check app-side → DB 22001.** |
| `last_name` | `varchar(100)` | **NO** | — | **API inserts `null` if missing** → `23502`. No `lastName` requirement app-side! |
| `date_of_birth` | `date` | yes | — | API requires presence on create; **no age/format/range check; invalid → 22007**; not updatable to null via PUT (`COALESCE`). |
| `gender` | `varchar(10)` | yes | — | API requires; `.toLowerCase()`; **no CHECK**; `PUT` lowercases. Frontend `Other`. **Length 10 → 22001.** |
| `applying_class_name` | `varchar(100)` | yes | — | **free text; no FK to `class_masters`.** API `appliedClass||className`. `PUT` `className`. `stats byClass`. `className` `ILIKE`. |
| `applying_section_name` | `varchar(50)` | yes | — | `sectionName`. No FK `sections`. |
| `parent_name` | `varchar(200)` | yes | — | API requires non-empty create. |
| `parent_relationship` | `varchar(50)` | yes | app `'Parent'` | no CHECK. `enroll` maps→`parents.relation`. |
| `parent_phone` | `varchar(20)` | yes | — | API requires non-empty create. No format check. |
| `parent_email` | `varchar(200)` | yes | — | no email check. |
| `email` | `varchar(200)` | yes | — | applicant email; no check; **not** `parent_email`. |
| `phone` | `varchar(20)` | yes | — | applicant phone; no check. |
| `address` | `text` | yes | — | no limit. |
| `previous_school` | `varchar(300)` | yes | — | no limit app-side. |
| `status` | `varchar(50)` | yes | `'submitted'` | **no CHECK.** App vocab above. `GET ?status=` equality. **UI `withdrawn`/`enrolled` not settable via `/status`.** |
| `application_date` | `date` | yes | `CURRENT_DATE` | not modified by app; not updatable via API. |
| `interview_date` | `date`/timestamp | yes | — | `POST /interview` sets raw `interviewDate`; **no `interview_notes` column**. `DATE` in `pgadmin`, app passes ISO; **invalid → 22007.** |
| `notes` | `text` | yes | — | read by FE `notes`; **no API writes it.** |
| `assigned_to` | `uuid` | yes | — | `→users(id) ON DELETE SET NULL`. **No API; `assigned_to` in 013 legacy.** No UI. |
| `admitted_student_id` | `uuid` | yes | — | `→students(id) ON DELETE SET NULL`; set by `/enroll`. |
| `reviewed_by` | `uuid` | yes | — | `→users(id) ON DELETE SET NULL`; **`Number(req.user.id)=NaN` bug** in `/status`,`/interview`. |
| `reviewed_at` | `timestamptz` | yes | — | `NOW()`. |
| `decision_date` | `timestamptz` | yes | — | `NOW()` on approved/rejected/enrolled. |
| `created_at` | `timestamptz` | yes | `NOW()` | app-managed read. |
| `updated_at` | `timestamptz` | yes | `NOW()` | **set manually `NOW()`; no trigger.** |

**NOT present (referenced by app → 42703):** `previous_grade`, `documents_submitted`, `review_notes`, `decision_remarks`, `interview_notes`, `created_by`, `source`, `guardian_name`, `guardian_phone`, `guardian_email`, `applying_for_class`, `academic_year_id`, `converted_to` (legacy `admissions` has `applying_for_class`,`academic_year_id`,`converted_to`,`assigned_to`). **No CHECK, no ENUM on `admission_applications.status`/`gender`, no `updated_at` trigger, no tenant/status/class index, no `student_enrollments` write, no `NOT NULL` on optional, no soft-delete, no `documents` table.** No `documents_submitted` type defined anywhere.

**Related tables:** `students` (`student_id varchar NOT NULL UNIQUE` no default, `admission_number`, `student_status`, `tenant_id NOT NULL`, `first_name/last_name NOT NULL`, `class_name/section/class_id/section_id`, `roll_number`, `guardian_name`, `admission_date DEFAULT CURRENT_DATE`, `uq_students_tenant_admission UNIQUE(tenant_id,lower(admission_number))` partial, `class_id→class_masters`,`section_id→sections`,`user_id→users`); `parents` (`first_name/last_name NOT NULL`,`relation`,`tenant_id NOT NULL`, one `updated_at` trigger `set_updated_at`); `student_parents` (PK `(student_id,parent_id)`,`is_primary NOT NULL`,`is_billing`,`tenant_id NOT NULL`, `uq_student_parents_one_primary`, cascade); `student_enrollments` (`UNIQUE(student_id,academic_year_id)`,`class_offering_id`,`section_id`,`roll_number`,`status`,`enroll_date`,`exit_date`,`updated_at`); `class_masters`,`sections`,`academic_years`,`terms`,`class_year_offerings`; `audit_logs` (`entity_id uuid`,`details jsonb`,`user_email`,`user_role`,`status`,`ip inet`,…); **legacy `admissions` + `admission_status ENUM('inquiry','applied','shortlisted','interview_scheduled','accepted','enrolled','rejected','waitlisted')`** (migration 013; `applicant_name NOT NULL`,`applying_for_class`,`academic_year_id`,`converted_to`,`assigned_to`,`application_date`,`interview_date`,`notes`; `idx_admissions_tenant`,`idx_admissions_status`) — **read by `/api/dashboard*`, NOT by `/api/admissions`.** `tenants`,`users` (`users.id uuid`, roles).

### 1.10 Frontend Store Contract (Zustand note)

No admissions slice. Admissions uses local component state. `useAuthStore` provides session/roles for global gating; permissions helpers exist. **No persisted admissions cache; `fetchApplications` refetch only on mount / explicit; optimistic stage update + rollback; no `zustand` persistence for admissions.** `ApplicationForm`, `DocumentVerification`, `OfferLetterGenerator`, `AdmissionAssistant` are self-contained local-state. **[current]**

---

## 2. Positive Scenarios

### 2.1 Frontend (React) — Pipeline & Navigation **[Partial]**

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| FE-POS-001 | Open Admissions Management | Login; sidebar `ADMISSIONS→Admissions Board`; or navigate `/admissions` | `AdmissionsBoard` renders; title `Admissions Management`; `AY 2026–27`; no `RoleGate` block; `fetchApplications` called |
| FE-POS-002 | Data load success | Backend returns `{data:[…]}` or `{applications:[…]}`; `limit=100` | `applicants` mapped; kanban + list populated; `toast` not error. **Currently `GET`→500 → `toast.error('Failed to load admissions')` + empty. [Gap]** |
| FE-POS-003 | Stat cards | any data | `Total Applicants`, `Offers Extended`(offered), `Enrolled`, `Conversion Rate %`=`enrolled/total` or `0`; hardcoded deltas shown |
| FE-POS-004 | 7-stage kanban | apps across statuses | columns `Inquiry/Applied/Screened/Interview/Offered/Enrolled/Rejected`; counts; `No applicants` empty; card avatar initials; grade; parent; source; `AI:` badge if `aiScore`; `priority` `Medium`; `No docs`; `Move to X` on hover (not last/`rejected`) |
| FE-POS-005 | List view | toggle `list` | table `ID/Applicant/Grade/Parent/Source/Stage/AI Score/Priority/Actions`; row click opens drawer; `Eye` opens drawer; `Edit2` no-op |
| FE-POS-006 | Search | type name/parent/id | client filter case-insensitive on `name`,`parentName`,`id`; no API |
| FE-POS-007 | Source filter | select source | `filterSource==='All'` or `a.source===value`. **Real `source` not mapped → only `Website` matches. [Gap]** |
| FE-POS-008 | Move to next stage (card) | hover `Move to X` | `handleStageChange(id,next)`; optimistic; `PATCH`; `toast.success('Application stage updated')`. **`enrolled`→400→rollback. [Partial]** |
| FE-POS-009 | Move to arbitrary stage (drawer) | drawer `Move to Stage` any≠current | `PATCH STAGE_TO_STATUS[stage]`. **No transition restriction UI; backend no matrix. `enrolled`→400. [Partial]** |
| FE-POS-010 | Optimistic + rollback | force backend error | optimistic then restore `prevApplicants`; `toast.error`. **No `selected` rollback for `selected`.** |
| FE-POS-011 | Applicant drawer | click card | contact, grade, source, stage, `lastUpdated`, AI screening, docs, `Move to Stage`; close `X`/overlay |
| FE-POS-012 | New Inquiry modal | `+ New Inquiry`; fill req; `Add Lead` | **POST mismatch → 400.** If backend aligned: `POST`, prepend/`fetchApplications`, close, `toast.success('Application created')`. `Cancel`/`X`. **AI scoring claim not real. [Gap]** |
| FE-POS-013 | Tab switch | `Pipeline/Application Form/Document Verification/Offer Generator` | component swaps; independent state; `AdmissionAssistant` persists |
| FE-POS-014 | Application Form happy | tab; fill req steps; docs; `Submit Application` | step gating; spinner `Submitting...`; 2s; success `Application Submitted!`, `Next Steps`. **Not persisted. [Not Implemented]** |
| FE-POS-015 | Doc Verification load | tab; backend rows | tasks; default `Failed_AI`; filters; search. **500 → empty. [Partial]** |
| FE-POS-016 | Doc verify approve/reject | `Approve`/reject/`Approve Document`/`Reject Document` | **local status + toast only. [Not Implemented]** |
| FE-POS-017 | Offer Generator | tab | preview; fees; `Generate & Email Offer`→2s→`Sent Successfully`+overlay. **No persistence. [Not Implemented]** |
| FE-POS-018 | AI Assistant | open bot; type; `fee`/`apply`/`admission`; `Submit Inquiry` | simulated; req name+phone; no persistence. **[Not Implemented]** |

### 2.2 Frontend — Application Form / Verification / Offer / Assistant **[Not Implemented]**

| ID | Expected (target) vs current |
|---|---|
| FE-POS-020 | Multi-step validation req fields; **currently** `toast` only steps 1-2 |
| FE-POS-021 | **Target:** `POST /admissions/applications` + upload docs; **currently** simulated |
| FE-POS-022 | **Target:** confirmation email; **currently** text only |
| FE-POS-023 | **Target:** `PATCH /status approved/rejected` on doc verify; **currently** local |
| FE-POS-024 | **Target:** `POST /:id/enroll` from Offered; **currently** no button here |
| FE-POS-025 | **Target:** real offer persistence + `approved/offered`; **currently** hardcoded |
| FE-POS-026 | **Target:** AI lead → `POST /applications`; **currently** simulated |

### 2.3 Backend (Express) — happy paths **[Implemented] unless noted; currently 500 on schema drift §7**

| ID | Request | Expected | Status |
|---|---|---|---|
| BE-POS-001 | `GET /api/admissions/stats` (auth) | `200 summary+byClass`, `COUNT(*) FILTER`, `'Unassigned'` | **[Implemented]** verified `200` |
| BE-POS-002 | `GET /applications?limit&page&status&academicYear&className&search` | `200` page clamp; `total/totalPages`; `order id DESC` | **[Implemented] shape; currently 500 missing cols** |
| BE-POS-003 | `GET /applications/:id` valid id | `200 a.*`+student join | **[Gap `isPositiveId` vs UUID]** |
| BE-POS-004 | `POST /applications` valid | `201`; `application_number ADM-YYYY-NNNNN-RRRR`; `status='submitted'`; `gender.toLowerCase()`; `academicYear` default; `parentRelationship='Parent'`; `documentsSubmitted=[]`; `trim()`; `CREATE` audit; `created_by=req.user.id` | **[Partial; missing `last_name`/`documents_submitted`/`created_by`/`NaN`]** |
| BE-POS-005 | `PUT /applications/:id` partial | `200` `COALESCE`,`updated_at=NOW()`,`trim`,`gender.toLowerCase`,`JSON.stringify`, UPDATE audit | **[Gap `isPositiveId`+missing cols]** |
| BE-POS-006 | `PATCH /status` valid | `200`; `reviewed_by/at`,`decision_date` on approved/rejected; `review_notes`/`decision_remarks` COALESCE; STATUS_CHANGE audit | **[Partial; `review_notes`,`decision_remarks`,`NaN`]** |
| BE-POS-007 | `POST /interview` `interviewDate` | `200` `interview_scheduled`,`interview_date`,`interview_notes`,`reviewed_*`,audit | **[Partial; `interview_notes`,`NaN`]** |
| BE-POS-008 | `POST /enroll` | `201` atomic student+parent+link+`enrolled`,`admitted_student_id`,`decision_date`,`reviewed_*`,ENROLL audit | **[Gap `students.student_id NOT NULL`; no status check; no `student_enrollments`]** |
| BE-POS-009 | `DELETE /applications/:id` not enrolled | `200`,`status != 'enrolled'`,DELETE audit | **[Implemented]** |
| BE-POS-010 | `GET /:id/documents` | `200 count0 empty`,`message` | **[Partial; `isPositiveId` vs UUID]** |
| BE-POS-011 | Auth | valid JWT cookie/Bearer + `tenantId`,`tokenType:'access'`,secret≥32 | `req.user`,tenant scoping | **[Implemented]** `authenticateToken` |
| BE-POS-012 | `POST /applications` audit | `logAudit CREATE` best-effort | non-blocking | **[Implemented]** |

### 2.4 Database — happy paths **[Implemented]**

| ID | Scenario | Expected |
|---|---|---|
| DB-POS-001 | `INSERT admission_applications` valid `application_number`,`first_name`,`last_name`,`status`,`tenant_id` | success; UUID; `application_date=CURRENT_DATE`; `created_at/updated_at=NOW()`; `status='submitted'` if omitted |
| DB-POS-002 | Unique `application_number` | second insert → `23505`; UUID PK |
| DB-POS-003 | `tenant_id`→`tenants(id) ON DELETE CASCADE` | deleting tenant cascades; nullable but app sets |
| DB-POS-004 | `admitted_student_id`→`students(id) ON DELETE SET NULL` | student delete nulls link, app status stays |
| DB-POS-005 | `reviewed_by`→`users(id) ON DELETE SET NULL`; `assigned_to`→`users(id) ON DELETE SET NULL` | user delete nulls |
| DB-POS-006 | Case/size `gender`,`applying_class_name`,`status` free strings | accepted (no CHECK); `gender`≤10; names length limits |
| DB-POS-007 | `interview_date`,`decision_date`,`reviewed_at`,`application_date`,`created_at`,`updated_at` types | `date`/`timestamptz`; invalid→`22007` |
| DB-POS-008 | Pagination query `COUNT(*)+LIMIT/OFFSET`, `ILIKE`,`FILTER`,`GROUP BY` | consistent `total` |
| DB-POS-009 | Enroll tx `BEGIN…FOR UPDATE…COMMIT` | atomic; concurrent enroll serialized; **one would hit `student_id`/unique** |
| DB-POS-010 | `student_parents` insert `ON CONFLICT DO UPDATE`, one-primary unique, `is_primary=false` reset | exactly one primary |
| DB-POS-011 | `students` unique `(tenant_id,lower(admission_number))`,`student_id UNIQUE`,`student_status` default `active`,`admission_date=CURRENT_DATE` | holds |
| DB-POS-012 | `audit_logs` insert incl legacy fallback `42703`,`entity_id uuid`,`details`,`status` | best-effort |
| DB-POS-013 | `updated_at` maintained by app `NOW()`; `application_date` `CURRENT_DATE`; `parents.updated_at` trigger `set_updated_at` | **no trigger on `admission_applications`** |

---

## 3. Negative Scenarios

### 3.1 Frontend

| ID | Trigger | Expected | Current |
|---|---|---|---|
| FE-NEG-001 | `GET /applications` fails | `toast.error('Failed to load admissions')`, empty list | `err.message||...`; currently always 500 **[Gap]** |
| FE-NEG-002 | `PATCH /status` fails | rollback `prevApplicants`, `toast.error('Failed to update stage')` | **[Implemented]**; note `selected` not rolled back |
| FE-NEG-003 | `POST /applications` (New Inquiry) fails | `toast.error('Failed to create application')`, modal stays | **[Implemented]**; currently always 400 **[Gap]** |
| FE-NEG-004 | New Inquiry empty req | `required` HTML on `name`,`parent`,`phone`; grade has default | blocked; `name` whitespace-only `trim()`→`'Applicant'` first name **but** posts `studentFirstName`→backend `firstName` missing→400 |
| FE-NEG-005 | New Inquiry `fullName` single token | `lastName=undefined`; `firstName=parts[0]`; (posts `studentLastName`)→400; **[Gap `last_name NOT NULL`]** |
| FE-NEG-006 | `handleStageChange` `enrolled` | `STAGE_TO_STATUS='enrolled'`→backend **400**→rollback+`toast` | **[Gap]**; use `/enroll` |
| FE-NEG-007 | `handleStageChange` `rejected`→ other | backend no matrix→allowed; UI re-hides `Move to` | **[Partial]** |
| FE-NEG-008 | `stage` unknown from backend | `STATUS_TO_STAGE[…]||'applied'`; e.g. `withdrawn`→`applied` | **[Gap]** |
| FE-NEG-009 | `name`/`parentName` empty in API | `applicant.name.split(' ')` → `['']`, avatar `''`; `name=application_number||'Applicant'`; `parentName='—'` | safe |
| FE-NEG-010 | `applicant.name.split(' ').map(n=>n[0])` | undefined char → `slice(0,2)`; `join('')` `''` | safe |
| FE-NEG-011 | `dob` invalid/empty | `dob=''`; `appliedDate=''`; render `—`; no client check | **[Gap]** |
| FE-NEG-012 | `gender` other | `Other`; backend lowercase; no CHECK | **[Gap vs `gender*`]** |
| FE-NEG-013 | Source filter real value | `a.source` always `'Website'`→ no match | **[Gap]** |
| FE-NEG-014 | Search no results | filtered `[]`, `No applicants`, `All Caught Up!` | safe |
| FE-NEG-015 | `filterSource` invalid | no match | safe |
| FE-NEG-016 | Application Form req missing | `toast.error('Please fill in all mandatory fields.'/'Please fill in parent/guardian details.')`, no advance | **[Implemented]**; **no `required` attr on these inputs**, only logic |
| FE-NEG-017 | Application Form `grade=''` | `!formData.grade`→toast | **[Implemented]** |
| FE-NEG-018 | Step 3 docs missing req `birthCert`/`idProof` | **not checked; submit proceeds; not uploaded** | **[Not Implemented]** |
| FE-NEG-019 | Invalid `email` in ApplicationForm/Assistant | `type=email` browser; **not required**; no pattern; no API | partial |
| FE-NEG-020 | Doc Verification `GET` fails | `console.error`, empty + `All Caught Up!`, **no toast** | **[Gap]**; currently 500 |
| FE-NEG-021 | Doc verify `approve`/`reject` then refresh | local only; **lost; no API** | **[Not Implemented]** |
| FE-NEG-022 | `GET /:id/documents` invalid id | `400`/`404`, no UI consumption | n/a |
| FE-NEG-023 | Offer `handleSendOffer` error | none possible (no API) | **[Not Implemented]**; `applicantId.split('-')[2]`→`undefined` Ref if id shape differs (hardcoded safe) |
| FE-NEG-024 | Assistant empty message | `!inputValue.trim()` return; `Send disabled` | **[Implemented]** |
| FE-NEG-025 | Assistant lead req missing | `toast.error('Name and Phone are required.')`; HTML `required` | **[Implemented]**; **no persistence** |
| FE-NEG-026 | `Export`,`Edit2`,`Download`,`Download PDF`,`View Doc→Download`,`Trash2` | **no onClick → no-op** | **[Not Implemented]** |
| FE-NEG-027 | `applyingClassName` vs backend `applying_class_name` | New Inquiry `applyingClassName`→backend needs `className/appliedClass`→400; `grade`→`applyingClassName` not persisted | **[Gap]** |
| FE-NEG-028 | Unauthenticated / session expiry | `api` 401→refresh→`/login`; `admissions` `401`→toast | **[Implemented]** global |
| FE-NEG-029 | `PATCH` while already saving | no debounce; concurrent → last-writer; optimistic race; **no abort** | **[Partial]** |
| FE-NEG-030 | `mapApplicationToApplicant` `app` null fields | `String(...||'')`,`?.`,fallbacks; `app.gender` lowercase compare; safe |
| FE-NEG-031 | `documents` always `[]` | `No docs`,`No documents uploaded yet.` | **[Gap]** |

### 3.2 Backend (Express)

| ID | Request | Expected | Current |
|---|---|---|---|
| BE-NEG-001 | No token / bad / expired / `tokenType!='access'` / no `tenantId` / short `JWT_SECRET` | `401`,`500 'Authentication configuration error.'`,`401 'Tenant authentication required.'` | **[Implemented]** `authenticateToken` |
| BE-NEG-002 | Wrong role (`student`/`parent`/`teacher`) | **should 403** | **no `requireRole`; allowed. [Gap]**; frontend `/403` wouldn't trigger |
| BE-NEG-003 | `GET /applications/:id` `abc`,`-1`,`0`,`1.5`,UUID | `400 'Invalid application ID format.'` | `isPositiveId`; **UUID always 400 [Gap]** |
| BE-NEG-004 | `PUT /applications/:id` invalid id | `400` | `isPositiveId` + `NOT FOUND`404; **UUID→400 [Gap]** |
| BE-NEG-005 | `GET /:id/documents` invalid id | `400 'Invalid admission application ID'` | `/^\d+$/` + `>0`; **UUID→400 [Gap]** |
| BE-NEG-006 | `PATCH /status` nonexistent/invalid-uuid id | `404` expected; **invalid uuid→500; nonexistent uuid→404** | **no `isPositiveId`. [Gap]**; `invalid input syntax for type uuid`→500 |
| BE-NEG-007 | `POST /interview` invalid id | `404` expected | no check→500/404. `interviewDate` required→400 |
| BE-NEG-008 | `POST /enroll` invalid id / nonexistent | `404` expected | no check→500; `rowCount0`→404; **then `student_id` 500** |
| BE-NEG-009 | `DELETE` invalid id / enrolled / nonexistent | 500/404; enrolled→404 `'not found or cannot be deleted once enrolled.'` | no `isPositiveId`; `status != 'enrolled'`. **[Partial]** |
| BE-NEG-010 | `POST /applications` missing `firstName`/blank | `400 'Applicant first name is required.'` | checks `string`,`trim`. **frontend sends `studentFirstName`→400 [Gap]** |
| BE-NEG-011 | `POST` `firstName` non-string | `400` | `typeof` |
| BE-NEG-012 | `POST` missing `dateOfBirth` | `400 'Applicant date of birth is required.'` | `!dateOfBirth`. **frontend doesn't send→400 [Gap]**; invalid format→DB `22007`500 |
| BE-NEG-013 | `POST` missing `gender`/non-string | `400 'Applicant gender is required.'` | `!gender||typeof!==string`. **`gender.toLowerCase()`**; >10→DB 500; **frontend doesn't send→400 [Gap]** |
| BE-NEG-014 | `POST` missing class (`appliedClass`/`className`) | `400 'Class applying for is required.'` | `targetClass=appliedClass||className`. **frontend sends `applyingClassName`→400 [Gap]**; no `applying_class_name` FK |
| BE-NEG-015 | `POST` missing `parentName` | `400 'Parent/guardian name is required.'` | `string`,`trim`. **frontend sends `guardianName`→400 [Gap]** |
| BE-NEG-016 | `POST` missing `parentPhone` | `400 'Parent phone number is required.'` | `string`,`trim`. **frontend sends `guardianPhone`→400 [Gap]**; no format |
| BE-NEG-017 | `POST` missing `lastName` | **DB `23502 last_name NOT NULL`→500** (not 400) | `lastName?.trim()||null`. **[Gap]** |
| BE-NEG-018 | `POST` `documentsSubmitted` not array | `[]`/`JSON.stringify(Array.isArray?…:[])` | `documentsSubmitted=[]` default. **column missing→500 [Gap]** |
| BE-NEG-019 | `POST` `academicYear` non-string/blank | default `YYYY-YYYY+1`. `string&&trim`. | no FK `academic_years`. **[Partial]** |
| BE-NEG-020 | `POST` `parentRelationship` blank | `'Parent'`. trim. no CHECK. | enroll normalization separate |
| BE-NEG-021 | `POST` `gender.toLowerCase()` on undefined | can't (gender required); `gender` non-string→400 |
| BE-NEG-022 | `POST` duplicate `application_number` race | `COUNT+1`+random; concurrent→`23505`→500; **global UNIQUE** | **[Partial/race]** |
| BE-NEG-023 | `PUT` empty strings | `?.trim()||null`→`COALESCE` keeps old; **can't clear; `null`→no change**; `first_name`/`last_name` NOT NULL not violated by null (COALESCE) but empty→null→keep | **[Partial]** |
| BE-NEG-024 | `PUT` no matching row | `404`. `rowCount0`. But **isPositiveId + missing cols first.** |
| BE-NEG-025 | `PUT` `gender=''`/non-string | `gender?.toLowerCase()||null`→COALESCE keep. `''`→`''`.toLowerCase→`''`! (empty string kept) | `||null`: `''`→null! actually `''.toLowerCase()`=''→ `''||null`→null→COALESCE keep. safe |
| BE-NEG-026 | `PUT` `documentsSubmitted` | `JSON.stringify`; `documentsSubmitted ? … : null`. **column missing→500 [Gap]** |
| BE-NEG-027 | `PATCH /status` invalid `status`/missing | `400 'Invalid status. Valid values: …'`. **`enrolled`→400.** case-sensitive. | **[Implemented]** |
| BE-NEG-028 | `PATCH` `reviewNotes`/`decisionRemarks` | COALESCE; `?.trim()||null`. **column missing→500; can't clear. [Gap]** |
| BE-NEG-029 | `PATCH` `reviewed_by=Number(req.user.id)` | **`NaN`→`invalid input syntax for type uuid`→500; `null` if no id. [Gap]** |
| BE-NEG-030 | `POST /interview` no `interviewDate` | `400 'Interview date is required.'`. invalid→`22007`500. `interviewNotes`→**missing col 500** | **[Partial]** |
| BE-NEG-031 | `POST /enroll` already enrolled (`status='enrolled'` or `admitted_student_id`) | `400 'This applicant has already been enrolled as a student.'`. **`FOR UPDATE`.** | **[Implemented]**; **but currently unreachable due 500 order** |
| BE-NEG-032 | `POST /enroll` `customAdmissionNumber` blank | auto `STU-YYYY-NNNNN` `COUNT+1`. `.trim()`. | `admissionNumber.trim()`; **`student_id` still not set→500 [Gap]** |
| BE-NEG-033 | `POST /enroll` `customAdmissionNumber` duplicate | **`23505`→ROLLBACK→500**; unique `(tenant,lower(admission_number))`. No pre-check. `student_id` also must be unique. | **[Gap]** |
| BE-NEG-034 | `POST /enroll` no `parent_name` | skip parent insert; no `student_parents`. | `if(app.parent_name)`. `students` still needs `student_id` |
| BE-NEG-035 | `POST /enroll` `parent_relationship` unknown | map→`guardian`; `'parent'`→`guardian`; `parents.relation` no CHECK. | `allowedRel` |
| BE-NEG-036 | `POST /enroll` `last_name` null in `parents` | app uses `''`; `''` not null → OK; `parents.last_name NOT NULL`. app `first_name` `||''`. | safe-ish |
| BE-NEG-037 | `POST /enroll` `parents.tenant_id NOT NULL` / `student_parents.tenant_id NOT NULL` | set `tenant`. | `tenant_id` passed. `student_id` FK to inserted student |
| BE-NEG-038 | `POST /enroll` `section` blank | `req.section||applying_section_name||'A'`. `rollNumber?.trim()||null`. no check. | **[Partial]** |
| BE-NEG-039 | `POST /enroll` `students.tenant_id NOT NULL` | `tenant`. | set. **but `student_id` NOT NULL→500 [Gap]** |
| BE-NEG-040 | `POST /enroll` `applying_class_name` null | `class_name=NULL`. no FK. | `applying_class_name` nullable |
| BE-NEG-041 | `POST /enroll` `gender`/`date_of_birth` | pass-through; `students` nullable; app validated on admission. | invalid `date_of_birth`→`22007` (was DB-checked on insert app) |
| BE-NEG-042 | `POST /enroll` `app.email`/`app.phone`/`app.address` null | `||null`. | safe |
| BE-NEG-043 | `POST /enroll` `applying_section_name` vs `section` | req `section` wins; `applying_section_name`. no `class_year_offerings`. | **no `student_enrollments`. [Gap]** |
| BE-NEG-044 | `DELETE` then re-… | after delete, `admitted_student_id`… n/a; enrolled blocked. | audit DELETE |
| BE-NEG-045 | `PATCH status='withdrawn'` then `DELETE` | `status!='enrolled'`→delete allowed. | **[Implemented]**; UI `withdrawn` not shown |
| BE-NEG-046 | `PATCH status='submitted'` from `enrolled` | **no transition matrix; `enrolled→submitted` allowed; `admitted_student_id` not cleared; `decision_date` not reset. [Gap]** | no `isAdmin`. **`enrolled` app can be un-enrolled in status but student remains!** |
| BE-NEG-047 | `PATCH status='rejected'` then `/enroll` | `/enroll` doesn't require `approved`; **`rejected→enrolled` allowed [Gap]**; `not already enrolled` only check |
| BE-NEG-048 | `POST /applications` malformed JSON / wrong types / array body | `400 body-parser`→`errorHandler`500 `'Expected property name…'`; `req.body` undefined→`500` reading props. | **[Partial]** `express.json` error → `next(err)`→500 (not 400!) **[Gap]**; `Content-Type` not json→`req.body={}`→400 req checks |
| BE-NEG-049 | Payload >10mb | `413`→errorHandler500 | `express.json limit 10mb`. no file upload |
| BE-NEG-050 | Unknown query/extra body keys | ignored. `className` `ILIKE %..%`. `search` `%`/`_` **not escaped [Partial]**; `status` exact; `academicYear` exact |
| BE-NEG-051 | `page=0/-1/abc`,`limit=0/1000/abc` | `Math.max(1,…||1)`,`Math.min(100,Math.max(1,…||20))`,`totalPages`. **`page` huge→empty.** | **[Implemented]** |
| BE-NEG-052 | Rate limit >300/15min/IP | `429`. | `express-rate-limit` on `/api`. |
| BE-NEG-053 | SQL injection in `search`/`className`/`status`/`id` | parameterized `$n`; `ILIKE` values bound; **no string concat into SQL.** `id` UUID type. | **[Implemented]** |
| BE-NEG-054 | Cross-tenant `id` | `WHERE tenant_id=$1 AND id=$2`→404; no cross-tenant read/write; `students`/`parents` tenant; audit `tenant`. | **[Implemented]**; **tenant not validated against JWT re-lookup; trusts JWT** |
| BE-NEG-055 | `GET /applications` `documents_submitted` etc missing | **500 [Gap]** current schema drift |
| BE-NEG-056 | `logAudit` failure | swallowed `console.error`, `42703` fallback; never fails request. | **[Implemented]**; `entity_id uuid` non-uuid→audit skipped silently |
| BE-NEG-057 | `PATCH` `Content-Type` not json / empty body | `req.body` undefined→`status` undefined→**400 invalid status** (`!status`) safe for `/status`; `/interview` `interviewDate`→400; `/enroll` `{}`→continues→**500**; `PUT` `{}`→all null→COALESCE no-op 200 (or missing-col 500) | **[Partial]** |
| BE-NEG-058 | `isPositiveId` numeric string `'1'` on UUID schema | passes regex; then `WHERE id=$2` `'1'`→**invalid uuid→500** (not 404). On bigint-rewrite DB works. | **[Gap]** `migrate.js` UUID→BIGINT note |
| BE-NEG-059 | `PATCH /status` lowercase/unknown | case-sensitive `includes`→400. `submitted`… | safe |
| BE-NEG-060 | `req.user.id` non-numeric UUID `Number()` | **NaN [Gap]** `/status`,`/interview`; `POST /applications` `created_by`. `/enroll` raw. `logAudit` string. |

### 3.3 Database

| ID | Violation / case | PostgreSQL result |
|---|---|---|
| DB-NEG-001 | `application_number` NULL | `23502 NOT NULL` |
| DB-NEG-002 | `application_number` duplicate (any tenant) | `23505 UNIQUE admission_applications_application_number_key` |
| DB-NEG-003 | `first_name` NULL/empty? NULL→`23502`; `''` allowed (no CHECK); >100→`22001` |
| DB-NEG-004 | `last_name` NULL | `23502`. `''` allowed. >100→`22001`. **app passes null [Gap]** |
| DB-NEG-005 | `date_of_birth` invalid string | `22007`. `NULL` allowed. no range |
| DB-NEG-006 | `gender` >10 | `22001`. no CHECK. `NULL` allowed but app requires create |
| DB-NEG-007 | `applying_class_name` >100 / `applying_section_name`>50 / `parent_name`>200 / `parent_phone`>20 / `email`>200 / `parent_email`>200 / `previous_school`>300 / `application_number`>50 / `academic_year`>50 / `status`>50 | `22001`. app no length checks |
| DB-NEG-008 | `status` any string | allowed (no CHECK/ENUM on `admission_applications`); app vocab only |
| DB-NEG-009 | `interview_date` invalid | `22007`. `NULL`. no future check. **`interview_notes` col missing [Gap]** |
| DB-NEG-010 | `admitted_student_id` invalid uuid / no matching student | `22P02` / `23503`; FK `ON DELETE SET NULL` |
| DB-NEG-011 | `reviewed_by` invalid uuid / no user | `22P02`/`23503`; **`NaN` [Gap]**; FK `ON DELETE SET NULL` |
| DB-NEG-012 | `assigned_to` invalid uuid / no user | `22P02`/`23503`; FK `ON DELETE SET NULL`; **no API** |
| DB-NEG-013 | `tenant_id` invalid uuid / no tenant | `22P02`/`23503` `ON DELETE CASCADE`. app sets; nullable in DB but required app |
| DB-NEG-014 | `id` invalid uuid in `WHERE` | `22P02 invalid input syntax for type uuid`→500; app `isPositiveId` partial protection on some routes |
| DB-NEG-015 | `application_date` invalid | `22007`. default `CURRENT_DATE`. no app write |
| DB-NEG-016 | `updated_at` invalid | `22007`. app `NOW()`. **no trigger; app must set; no `CHECK updated>=created`.** |
| DB-NEG-017 | `created_at` invalid | `22007`. default `NOW()`. app no write |
| DB-NEG-018 | `notes` any | `text`. no API write. no length |
| DB-NEG-019 | `address` any | `text`. no length |
| DB-NEG-020 | referenced `previous_grade`/`documents_submitted`/`review_notes`/`decision_remarks`/`interview_notes`/`created_by` | **`42703 undefined_column`→500 [Gap schema drift]** |
| DB-NEG-021 | `documents_submitted` wrong type | (if added) jsonb checks; currently `42703`. app `JSON.stringify`. |
| DB-NEG-022 | **`students.student_id` NULL** | `23502`. **enroll doesn't set [Gap]** |
| DB-NEG-023 | `students.student_id` duplicate | `23505 students_student_id_key`. enroll count+1 race; `customAdmissionNumber` only sets `admission_number`. |
| DB-NEG-024 | `students.admission_number` duplicate (tenant,lower) | `23505 uq_students_tenant_admission`. enroll `STU-…` count+1 race; `customAdmissionNumber` no pre-check→500; **note admission ≠ `student_id`.** |
| DB-NEG-025 | `students.tenant_id` NULL | `23502`. `first_name/last_name NOT NULL`. `student_status` invalid→`22P02`. |
| DB-NEG-026 | `students.class_id`/`section_id` invalid | `23503`. enroll doesn't set them. `class_name` free text. |
| DB-NEG-027 | `parents.last_name NULL`/`first_name NULL`/`tenant_id NULL` | `23502`. app `''`. `relation` no CHECK. |
| DB-NEG-028 | `student_parents` duplicate PK | app `ON CONFLICT DO UPDATE`. `is_primary` NOT NULL (app bool). **one-primary unique `uq_student_parents_one_primary`.** `tenant_id NOT NULL`. FK cascade. app resets `is_primary=false`. |
| DB-NEG-029 | `student_enrollments` dup `(student,academic_year)` | `23505`. **admissions enroll doesn't insert [Gap].** |
| DB-NEG-030 | `audit_logs.entity_id` non-uuid | `22P02`→swallowed; legacy `42703` fallback; audit never blocks. |
| DB-NEG-031 | concurrent `POST /applications` | `application_number` count+1 race→`23505`; app `UNIQUE`. |
| DB-NEG-032 | concurrent `/enroll` | `FOR UPDATE` serializes per row; second→`400 already enrolled`. **`student_id`/admission unique races.** |
| DB-NEG-033 | tx error | `ROLLBACK`; `finally client.release()`; `pool.end`. `client.query ROLLBACK` on error; `ROLLBACK` before `COMMIT` early-return. |
| DB-NEG-034 | `NOT NULL`/`CHECK`/`FK`/`UNIQUE`/`EXCLUDE` | `23502`/`23514`/`23503`/`23505`/`23P01`→500 (`errorHandler`). |
| DB-NEG-035 | `updated_at` not auto | manual `NOW()`; **no trigger on `admission_applications`.** `parents` trigger only. |
| DB-NEG-036 | legacy `admissions` `admission_status` ENUM | `'inquiry','applied','shortlisted','interview_scheduled','accepted','enrolled','rejected','waitlisted'`; invalid→`22P02`. **not used by `/api/admissions`; dashboard reads it.** |

---

## 4. Field-Level Validations

Notation: **UI** = client behavior; **API** = `admissions.js`; **DB** = `admission_applications`/related. `[Gap]` = mismatch.

### 4.1 Pipeline — New Inquiry (`AdmissionsBoard` modal, form names `name`,`grade`,`parent`,`phone`,`source`)

| Field | UI | API | DB | Gap |
|---|---|---|---|---|
| `name` (student) | `required`, `trim`, `split(/\s+/)`, first→`firstName`, rest→`lastName||undefined`, `parts[0]||'Applicant'` | `firstName* string trim`; `lastName` nullable BUT `last_name NOT NULL`; **posts `studentFirstName/studentLastName`→`firstName` missing→400**; **no `dateOfBirth`/`gender` sent→400**; **no `className/appliedClass` sent (sends `applyingClassName`)→400**; **no `parentName/parentPhone` keys (sends `guardianName/guardianPhone`)→400** | `first_name NOT NULL`,`last_name NOT NULL`,`varchar(100)` | **[Gap severe]** payload key mismatch + missing required |
| `grade` | select hardcoded `Grade 1,Grade 2,Grade 6,Grade 9`; default `Grade 1`; **`applyingClassName` posted** | needs `className|appliedClass`; `applying_class_name varchar(100)`. no FK | `applying_class_name varchar(100)`. no `class_masters` FK | **[Gap key + no real class list]** |
| `parent` | `required`,`trim`,posted `guardianName` | needs `parentName`→400; `varchar(200)` | `parent_name varchar(200)`. app-req create; nullable DB | **[Gap key]** |
| `phone` | `required`, posted `guardianPhone` | needs `parentPhone`→400; no format; `varchar(20)` | `parent_phone varchar(20)`. app-req create | **[Gap key + length/format]** |
| `source` | select `SOURCES`; **not posted; not persisted; `a.source` reads missing col→`'Website'`** | not read | **no `source` column** | **[Not Implemented]** |
| *implicit* `dateOfBirth`,`gender` | **not collected** | **required→400** | `date_of_birth`,`gender`. `last_name NOT NULL` | **[Gap]** |
| `lastName` | derived; may be `''`/undefined | `||null` | **`last_name NOT NULL`→23502** | **[Gap]** |

### 4.2 PATCH /status & /interview & /enroll & PUT field validation

| Field | UI | API | DB | Notes |
|---|---|---|---|---|
| `status` | `STAGE_TO_STATUS[stage]||stage`; `enrolled→enrolled` | **`validStatuses` 7; `!status`→400; case-sensitive; `enrolled`→400; no transition check; no role** | `varchar(50)`,`'submitted'`,no CHECK; **`reviewed_by=Number(req.user.id)→NaN [Gap]`** | **[Partial]** |
| `reviewNotes` / `review_notes` | **no UI input** | `PATCH` COALESCE `trim||null`. **can't clear; column missing→500 [Gap]** | **no column** | **[Gap]** |
| `decisionRemarks` | no UI | COALESCE. **column missing→500 [Gap]** | **no column** | **[Gap]** |
| `interviewDate` | no UI in AdmissionsBoard | `POST /interview` `*`. raw. no past/future check. invalid→`22007`. `interview_notes`→missing→500 | `interview_date`; **no `interview_notes` col** | **[Partial]** |
| `interviewNotes` | no UI | COALESCE. **no column→500 [Gap]** | **no column** | **[Gap]** |
| `customAdmissionNumber` | no UI in this menu | `/enroll` `string trim`; else auto `STU-YYYY-NNNNN`; **no pre-uniqueness check→500** | `students.admission_number varchar(50)`. unique `(tenant,lower)`. no format. **`student_id` separate NOT NULL [Gap]** | **[Gap]** |
| `section` (enroll) | no UI | `trim||applying_section_name||'A'` | `students.section varchar`. no FK `sections`. no `section_id`. | **no `student_enrollments` [Gap]** |
| `rollNumber` (enroll) | no UI | `trim||null` | `students.roll_number varchar(20)`. no unique per class/section. no format | **[Partial]** |
| `className`/`appliedClass` (PUT/POST) | `applyingClassName` (Gap); no edit UI | `appliedClass||className`; PUT `className`. `trim`. `applying_class_name varchar(100)`. `stats`. `ILIKE` | no FK `class_masters`. `students.class_name` text. no `class_id`. | **[Partial]** |
| `sectionName` | no UI | `applying_section_name varchar(50)`. `trim`. no FK. `PUT sectionName`. | no FK `sections`. | **[Partial]** |
| `academicYear` | not collected (form hardcodes "2026-27" display only); PUT n/a | `string trim`; default `YYYY-YYYY+1`. filter `GET ?academicYear=`. | `academic_year varchar(50)`. no FK `academic_years`. `student_enrollments.academic_year_id` separate. | **[Partial]** |
| `gender` | (not in New Inquiry); ApplicationForm local only | `*string`; `.toLowerCase()`. no vocab check. `PUT`. `varchar(10)`. `students.gender`. | `varchar(10)`,nullable DB; **API req create; no CHECK**; `Other`. **`gender.toLowerCase()` if `gender` non-string→400; `PUT gender=''`→keep** | **[Partial]** |
| `firstName`/`lastName` (PUT) | no edit UI | `?.trim()||null` `COALESCE`. can't clear. `firstName=''`→null→keep. `first_name NOT NULL`. `varchar(100)`. | safe via COALESCE; no app length check→`22001`. | **[Partial]** |
| `parentName`/`parentPhone`/`parentEmail`/`parentRelationship` (PUT) | no edit UI | `trim||null` COALESCE; no format; `parentRelationship` no CHECK; `parentPhone` no format; can't clear | `varchar`. `parent_name` nullable DB (req create app). | **[Partial]** |
| `email`/`phone` (applicant) | ApplicationForm `type=email` (not req) local; **not posted** | no validation; `trim`. `POST`. `PUT`. no API create from AppForm. | `varchar(200)`/`varchar(20)`. nullable. no format. | **[Partial]** |
| `address`,`previousSchool`,`previousGrade`,`documentsSubmitted`,`reviewNotes` | `address` local only; `previousGrade` backend-only | `trim`/JSON. `documentsSubmitted`→`JSON.stringify(array?…:[])`. COALESCE can't clear. **`previous_grade`,`documents_submitted` columns missing→500 [Gap]** | `address text`,`previous_school varchar(300)`. **no `previous_grade`,`documents_submitted`.** | **[Gap]** |
| `notes` | reads `app.notes` | **not accepted on create; `PUT` uses `reviewNotes`→`review_notes` (not `notes`). `notes` never written.** | `notes text`. | **[Gap]** |

### 4.3 Application Form (local only — no API) field validation **[Not Implemented backend]**

| Field | Validation (current) | Note |
|---|---|---|
| `studentName` | req step1 `!formData.studentName`; `trim` not applied before check (`!formData.studentName` empty check; `' '` passes! `!''`... `' '` truthy!) **[Gap whitespace]**; no length/format | no `required` attr; `toast`. **not posted** |
| `dob` | req step1; `type=date`; no min/max/age | **not posted** |
| `grade` | req step1 `!formData.grade`; options | differs from New Inquiry grades & backend `applying_class_name`. **not posted** |
| `parentName` | req step2; no trim check (`' '` truthy) | **not posted** |
| `phone` | req step2; `type=tel`; no pattern | **not posted** |
| `email` | optional; `type=email`; no `required`; browser-validated only if non-empty | **not posted**; success claims email sent |
| `address` | optional | **not posted** |
| `birthCert` | label `*`. `type=file`. **no `accept`,no size,no type,no presence check** | **not uploaded** |
| `idProof` | label `*`. same. | **not uploaded** |
| `reportCard` | optional. `PDF ≤10MB` hint only | **not uploaded** |
| submit | `disabled={isSubmitting}`; 2s simulated; **no server validation; no `form`/`required`.** | **[Not Implemented]** |

### 4.4 Document Verification field validation **[Partial / Not Implemented actions]**

`id`(application_number),`applicantName`,`grade`,`documentType`,`submissionDate`,`status`,`aiConfidence`,`aiIssue`. `filter`,`searchTerm` client. `handleAction` no field checks. `GET /:id/documents` `isPositiveId`. **`documents_submitted` not read; `documents_submitted`/`documents` not persisted.**

### 4.5 Offer Letter field validation **[Not Implemented]**

No editable inputs; no validation; `fees.admission/tuition/total` hardcoded numeric; `total` not recomputed; `academicYear`,`applicantId`,`name`,`grade`,`date` hardcoded; `applicantId.split('-')[2]`. No API schema.

### 4.6 Admission Assistant field validation **[Not Implemented]**

`inputValue` trim non-empty. Lead `name*`,`phone*`,`email` optional `type=email`,`type=tel`,`required`; `toast.error('Name and Phone are required.')`. No length/format; no persistence.

### 4.7 Auth / tenant / role

`JWT_SECRET≥32`,`tokenType:'access'`,`sub||id`,`tenantId||tenant_id`,`roles|role`. `X-Tenant-ID` header sent by FE but **tenant taken from JWT, not header**. `requireTenant`. **No role check. [Gap]** `admissions` perms not enforced. `reviewed_by`/`created_by`/`assigned_to` UUID→users. `req.user.id` **`Number()`→NaN [Gap]**.

### 4.8 Database-level validation summary

`NOT NULL`, `UNIQUE`, `PK`, `FK` (`ON DELETE CASCADE/SET NULL`), `DEFAULT`, `CHECK` none on `admission_applications`, `student_status` ENUM, `admission_status` ENUM(legacy), `student_parents` PK+one-primary+`is_primary/is_billing NOT NULL`, `student_enrollments UNIQUE`, `students student_id UNIQUE`, `uq_students_tenant_admission`, `tenants`/`users`. No trigger on `admission_applications`. No length/format app-side. No soft-delete. No audit CHECK.

---

## 5. Linkable (Cross-Module) Scenarios

### 5.1 Admissions → Students (`POST /applications/:id/enroll`) **[Partial / currently 500]**

- XMOD-001: approved applicant → `POST /enroll` → `students` row `active`, `admission_number`, class/section/roll, `guardian_name`, `admitted_student_id`, app `enrolled`. **Currently 500 `students.student_id NOT NULL`. [Gap]**
- XMOD-002: `admission_applications.admitted_student_id → students.id ON DELETE SET NULL`. XMOD-003: student deletion nulls link. XMOD-004: `DELETE app` blocked when `enrolled`. XMOD-005: `PATCH status='submitted'` on enrolled does **not** remove `students` row **[Gap]**. XMOD-006: `GET /applications/:id` returns `admitted_student_admission_number`,`student_first_name`,`student_last_name`. **`isPositiveId` [Gap].** XMOD-007: enrolled student appears in `GET /api/students`, `/api/students/:id`, student login `user_id` (not set by enroll), `StudentRegistry`, `RegisterStudent`, `EditStudent`. XMOD-008: `applying_class_name`→`students.class_name` string; **no `class_id`/`section_id`. [Gap]** XMOD-009: `admission_date` not set on enroll (students default `CURRENT_DATE`; `admission_number` set; `admissionNumber` editable in `EditStudent`; `admission_number` unique `(tenant,lower)`. XMOD-010: `admission_number` vs `student_id` vs app `application_number` distinct. XMOD-011: no **`student_enrollments`** row → **Enrollment Manager `GET /api/admin/enrollment` won't show. [Gap]** XMOD-012: no `class_year_offerings`/`academic_years` link on `admission_applications`. 

### 5.2 Admissions → Parents / Guardians (`parents`, `student_parents`) **[Partial; only via /enroll]**

- XMOD-020: `app.parent_name`→`parents(first_name,last_name)` split first-token/rest; `relation` `father|mother|guardian|other`, `'parent'/unknown→guardian`; `phone=parent_phone`,`email=parent_email`,`address`; `tenant_id`. XMOD-021: `student_parents(student,parent,is_primary=true,is_billing=false,tenant)`, reset `is_primary=false`, `ON CONFLICT`, **one-primary**; `students.guardian_name`. XMOD-022: `parent_name` null→no parent. XMOD-023: duplicate parent not deduped → **new `parents` row each enroll [Partial]**. XMOD-024: not linked to `ParentGuardianManagement` workflows (`/api/parents`, `/api/students/:studentId/parents`, `parent_users`, `is_billing`) beyond `student_parents`. XMOD-025: `parent_relationship='Parent'` default. XMOD-026: `is_billing=false`; `is_billing` finance recipients. XMOD-027: Parent portal reads `student_parents` + `parent_users`; nothing here creates `parent_users` user. 

### 5.3 Admissions → Academic Structure **[Gap]**

- XMOD-030: `applying_class_name` free text vs `class_masters`; `applying_section_name` vs `sections`; `academic_year` vs `academic_years`; `class_year_offerings`. **No FK; no validation; no matching `class_id`. [Gap]** XMOD-031: stats `byClass` groups raw string + `'Unassigned'`. XMOD-032: `className` `ILIKE`. XMOD-033: `students.class_name/section` strings vs `class_id/section_id`. XMOD-034: **no `student_enrollments`** → Enrollment Manager/Promotion can't promote from admissions. Cross-link existing `enrollment_manager_test_scenarios.md`. XMOD-035: `applying_for_class`/`academic_year_id` only on **legacy `admissions`**. XMOD-036: hardcoded grades in UI vs real classes. 

### 5.4 Admissions → Enrollment Manager (`/admin/enrollment`, `student_enrollments`) **[Gap]**

`POST /applications/:id/enroll` creates `students` only; Enrollment Manager uses `GET/POST/PUT /api/admin/enrollment`, `/transfer`, `/bulk`, `class_year_offering_id`, `section_id`, `roll_number`, `enroll_date`, `status`, `academic_year_id`. **Not invoked; no `student_enrollments`.** See `enrollment_manager_test_scenarios.md`. Student created can then be added manually. `Promotion Engine` reads `student_enrollments`. 

### 5.5 Admissions → Audit Logs **[Implemented]**

`logAudit` actions `CREATE`,`UPDATE`,`STATUS_CHANGE`,`DELETE`,`ENROLL`,`schedule_interview`; `entity_type='admission_application'`/`'student'`; `entity_id`,`tenant_id`,`user_id`,`user_email`,`user_role`,`ip`,`user_agent`,`details`,`status`,`module`,`old/new`. best-effort; `42703` fallback; **non-UUID `entity_id` silently skipped; no audit on `GET`,`/documents`,or failed attempts; no audit `withdrawn`.** `GET /api/admin/audit-log`,`/api/audit`,`/api/audit-logs`,`/api/security`. `migration 024/025`. 

### 5.6 Admissions → Dashboard **[Gap]**

`GET /api/dashboard` `pending_admissions`,`admissions` summary `FROM admissions`; `GET /api/dashboard/admissions` `funnel`,`totals`,`byClass`,`monthly` `FROM admissions` `admission_status`. **NOT `admission_applications`.** `/api/admissions/stats` separate. FE `AdminDashboard` "New admission recorded" hardcoded; `View Admissions /admissions`. **Admissions module writes `admission_applications`, dashboard reads `admissions` → zeros. [Gap]** `test-all-modules.js` asserts `GET /api/dashboard/admissions`. 

### 5.7 Admissions → Finance **[Not Implemented]**

Offer Generator fees **hardcoded ₹**; no `fee_*`,`invoices`,`fee_structures`,`fee_assignments`,`fee_payments`; `/enroll` creates **no invoice/fee**; no `accountant`. Offer claims payment link/48h. Enrolled student then `StudentFees`,`FeeInvoiceScreen`,`FeeStructures`,`FeeCategories` manual. `is_billing`. `PATCH` admissions `approved` no finance effect. 

### 5.8 Admissions → Communication / Notifications **[Not Implemented]**

No `communication` calls; no `notifications`; no email/SMS; ApplicationForm claims confirmation email; Offer claims email; Assistant claims contact; no `assigned_to` notification; no `parentsOnly`/`targetRole`. `react-hot-toast` UI only. 

### 5.9 Admissions → Auth / RBAC / Tenancy **[Partial]**

`authenticateToken`; `req.user.tenantId` scoping; **no `requireRole`; `isAdmin` unused.** `admissions` `PERMISSION_MATRIX`,`hasPermission`,`RoleGate`,`getAccessibleModules`; route **no `RoleGate`.** `X-Tenant-ID` FE ignored. Multi-tenant `tenant_id` everywhere; `audit tenant`. `users` roles. **FE `admissions` perms advisory. [Gap]** 

### 5.10 Admissions → Documents **[Not Implemented]**

No `documents`/`admission_documents` table; `documents_submitted` column missing; `GET /:id/documents` stub `count0`; `DocumentVerification` "Application Dossier"; `documentType` fixed; no upload (`multer` present app-wide but not here); no file validation; "AI verification" fake; `documents=[]` FE. `documents_submitted` referenced in SQL→500. 

### 5.11 Admissions → Student Portal / ID Cards / Certificates / Library / Transport / Hostel / Reports

Enrolled `students` then read by **ID Cards** (`admission_number`,`student_id`,`class`,`section`,`guardian_name`,`phone`,`email`,`admission_date`,`status`; `admissionNo`,`admissionNumber`; `uq`…), **Certificates** (`isParentLinkedToStudent`,`student_parents`,Bonafide `admissionNumber`,`className`,`academicYear`,`studentName`), **Library** (`admission_number`,`student_id` member), **Transport**, **Hostel**, **Finance**, **Reports**, **LMS/Exams/Attendance**, **Student login**. **Admissions `/enroll` does not populate ID-card fields fully, no `user_id`, no `student_enrollments`, no `class_id`. [Gap]** Cross-link sibling docs in `test_scenarios_each_menu/`. 

### 5.12 Legacy `admissions` table parity **[Gap]**

Migration 013 `admissions` + `admission_status`. `/api/admissions` uses `admission_applications`. Dashboard `/api/dashboard*` uses `admissions`. **Two sources of truth.** `admissions` `applicant_name` NOT NULL; no app writes it. `converted_to`,`assigned_to`,`applying_for_class`,`academic_year_id`,`application_date`,`interview_date`,`notes`. No sync. 

### 5.13 Backend internal cross-module (`admissions.js` itself)

`tenants`, `users`, `students`, `parents`, `student_parents`, `audit_logs`. **not** `class_masters`,`sections`,`academic_years`,`student_enrollments`,`class_year_offerings`,`finance`,`communication`,`documents`,`admissions`. `pool`, single `pg`, `pool.connect` tx. `app.js` mount + global `errorHandler`,`rateLimit`,`helmet`,`cors`. `run-migrations`/`migrate`. 

---

## 6. Non-Functional & Boundary Scenarios

- **Tenant isolation:** `tenant_id=$1`; cross-tenant `:id`→404; `student_parents`/`parents` tenant; `audit`. `req.user.tenantId` JWT; `X-Tenant-ID` ignored. **No re-check `assigned_to`/`admitted_student_id`/`reviewed_by` tenant on write [Partial].** 
- **Concurrency:** `POST /applications` `COUNT+1`+random→`23505` race→500; `PATCH` last-writer-wins; **`/enroll` `FOR UPDATE` + recheck + tx + one-primary + unique admission + `student_id`→500 currently; second concurrent `/enroll`→`400 already enrolled` or unique `23505`.** `/enroll` rollback. `student_enrollments` none. 
- **Atomicity:** only `/enroll` transactional. `PUT`/`PATCH` single statements. `logAudit` **after commit, non-blocking, can fail silently.** 
- **Idempotency:** `POST /applications` not idempotent (new `application_number`); `PATCH` naturally idempotent; `/enroll` second→`400 already enrolled`; `DELETE` second→`404`; `PUT` idempotent; `POST /interview` idempotent-ish (overwrites `interview_date`; `status` reset `interview_scheduled`); no `Idempotency-Key`. 
- **Payload limits:** `express.json 10mb`→`413`→500; no `Content-Type` strictness (`req.body={}`→400 checks); **malformed JSON→body-parser `SyntaxError`→`errorHandler` 500 [Gap should 400].** lengths→`22001`→500. 
- **Rate limiting:** `300/15min/IP` on `/api`. no per-route. `429`. 
- **Security:** `helmet`,`cors`,parameterized SQL,`JWT`,tenant scope,`requireTenant`,`isPositiveId` partial,`401/403/404/400/500`,audit. **No `requireRole` [Gap], no input length validation, no email/phone/date format validation, `ILIKE` wildcards unescaped [Partial], no CSRF beyond SameSite cookie + Bearer, `errorHandler` exposes `stack` in development, no soft-delete.** 
- **Audit trail:** §5.5. 
- **Pagination/filter:** `page≥1`,`limit1..100`,`totalPages`,`order id DESC`,`||1`,`Math.min`. FE `limit=100`. search case-insensitive `ILIKE`. `stats`. 
- **Validation layers:** UI (HTML `required`,`type`,`min`?,toasts,conditional) → API (manual checks, 400s) → DB (`NOT NULL`,`UNIQUE`,`PK`,`FK`,`CHECK`(none),`ENUM`,`DEFAULT`,`22P02/22001/22007/23502/23503/23505/42703`,`500`). **No `express-validator`.** 
- **State machines:** Admissions statuses no DB constraint + no API transition matrix; `enrolled` only via `/enroll`, not `/status`; `withdrawn`; `delete` blocked `enrolled`; no reopen from `rejected` restriction; **`enrolled→submitted` allowed [Gap].** Doc-verification status is **frontend-only**. 

---

## 7. Known Gaps & Blocking Defects (evidence-backed) + Suggested Fixes

> Ordered roughly by blocking impact. **No code changes were made** — this is a test-scenario document. SQL shown for verification/fix authors.

1. **Schema drift — 6 undefined columns** `previous_grade`,`documents_submitted`,`review_notes`,`decision_remarks`,`interview_notes`,`created_by`. Verified `500`. **Fix:** `ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS previous_grade VARCHAR(100); ADD COLUMN IF NOT EXISTS documents_submitted JSONB NOT NULL DEFAULT '[]'::jsonb; ADD COLUMN IF NOT EXISTS review_notes TEXT; ADD COLUMN IF NOT EXISTS decision_remarks TEXT; ADD COLUMN IF NOT EXISTS interview_notes TEXT; ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;` (+ index tenant/status; CHECK status; no trigger needed but add `set_updated_at` trigger; `NOT NULL last_name` reconciliation).
2. **`admission_applications` not created by migrations; migration `034` unsafe.** **Fix:** `CREATE TABLE IF NOT EXISTS admission_applications (…)` in a migration before `034`; fix `run-migrations.js`; `npm run migrate` verification. `pgadmin_full_schema.sql` vs `db/migrations` drift.
3. **`isPositiveId()` `/^\d+$/` vs UUID `id`.** `GET/PUT /applications/:id`,`GET /:id/documents`. **Fix:** UUID v4 regex or drop check; **return `404` not `500` on `22P02`.** Also add `isPositiveId` to `/status`,`/interview`,`/enroll`,`DELETE`. `migrate.js` UUID→BIGINT mode note.
4. **`reviewed_by = Number(req.user.id)` → `NaN`.** `/status`,`/interview`. **Fix:** `req.user?.id || null`. (Same for `created_by`.) `/enroll` already raw. `logAudit` string.
5. **`PATCH /status` `enrolled` rejected (400)** yet FE `STAGE_TO_STATUS.enrolled='enrolled'`. **Fix:** route kanban `enrolled`→`POST /enroll`; remove `enrolled` from `STAGE_TO_STATUS`; or add `enrolled` handling. **No transition matrix currently.**
6. **`POST /applications/:id/enroll` broken: `students.student_id NOT NULL` not supplied.** Verified `23502`. **Fix:** generate `STU-<uuid>`/`STU-YYYY-NNNNN` (collision-safe, `COUNT+1`→advisory lock/sequence), set `student_id`; **also set `admission_date=CURRENT_DATE`,`class_id`,`section_id`,`user_id`; require `status='approved'` (or document); insert `student_enrollments`; check `customAdmissionNumber` uniqueness pre-insert; `students.admission_number` lower-unique.** 
7. **`POST /applications` `last_name NOT NULL` vs `lastName||null`.** + `documents_submitted`/`created_by`. **Fix:** require `lastName` (400) or insert `''`; align keys. 
8. **`POST /applications` `application_number` global UNIQUE + `COUNT(*)+1`+random → race `23505`.** **Fix:** `pg advisory_xact_lock`, `SEQUENCE`, or `ON CONFLICT` retry; scope per-tenant if desired. 
9. **Frontend `AdmissionsBoard` payload & mapping key mismatches. [Gap]**
   - POST keys `studentFirstName/studentLastName/applyingClassName/guardianName/guardianPhone`(+`source`) vs API `firstName/lastName/appliedClass|className/sectionName/parentName/parentPhone/parentEmail`; **missing required `dateOfBirth`,`gender`,`parentName`,`parentPhone`,`firstName`.** 
   - `mapApplicationToApplicant` reads `student_first_name/student_last_name`(single only),`guardian_name`,`guardian_phone`,`guardian_email`,`source` vs list `first_name`,`last_name`,`parent_name`,`parent_phone`,`parent_email`. 
   - Grade hardcoded `Grade 1/2/6/9`. `source` not persisted. `documents=[]`,`priority='Medium'`,`aiScore` fake. **Fix align keys/fields; source column; no fake AI.**
10. **Not-implemented features claimed in UI. [Not Implemented]** ApplicationForm real submit + **file upload + accept/size/type + required docs**; DocumentVerification `approve/reject→PATCH /status`, real doc view, download; Offer Generator persistence + `offered/approved`, no hardcoded fees (link Finance), PDF, email; `Export`,`Edit2`,`Download`,`Download PDF`,`View Doc`,`Trash2`; AI Admission Assistant real backend + lead→`POST /applications`; `delete` UI; `withdrawn`; `edit applicant`; `assigned_to`; `review_notes`/`interview_notes` inputs; `GET /:id/documents` real; **remove fake "+12 this week","↑4%","AI auto-scoring","AI Document Verification","emailed","simulated" claims.**
11. **`PATCH status` has no transition matrix + no role + no `reviewed_by` fix + allows `enrolled→submitted`/`rejected→enrolled`. [Gap]** **Fix:** transition matrix + `requireRole('school_admin','admin',…)` + prevent un-enroll + clear/reset `decision_date`/`admitted_student_id` rules. 
12. **`isAdmin()` unused; no `requireRole` on any admissions route. [Gap]** any authenticated tenant user (incl `student`,`parent`,`teacher`) can create/edit/delete/enroll. **Fix:** `requireRole`. Frontend `admissions` perms. Route **no `RoleGate`.**
13. **`enrolled` parent `relation` etc** §1.8. `student_parents` `is_primary` reset; `is_billing=false`. `parents` not deduped; `last_name ''`. `parent_relationship='Parent'→guardian`. 
14. **No cross-module creation on enroll. [Gap]** `student_enrollments`,`class_id`,`section_id`,`admission_date`,`user_id`,finance,notifications,documents. 
15. **Dashboard reads `admissions`, not `admission_applications`. [Gap]** `/api/dashboard*`, `admission_status`. 
16. **`notes` never written; `previousGrade`/`documentsSubmitted`/`reviewNotes` mismatches; `PUT` can't clear; `COALESCE` null-keep. [Partial/Gap].** `applying_class_name` no FK; `academic_year` no FK. 
17. **`admission_status` ENUM legacy vs `status varchar`. [Gap]**; **no CHECK on `admission_applications`.** 
18. **Malformed JSON / `Content-Type` / oversized → `errorHandler` 500 not 400. [Partial].** `body-parser` error not mapped. **`22P02`/`22001`/`22007`/`23502/3/5`→500** not clean 4xx. 
19. **`PATCH/POST` invalid UUID id → `22P02`→500, not `404`. [Gap].** `DELETE`/`/status`/`/interview`/`/enroll` no id check. 
20. **`GET /:id/documents` `isPositiveId` + UUID + stub. [Gap].** No documents table. 
21. **`req.body` undefined / non-object / array → `500`. [Partial].** `documentsSubmitted` `Array.isArray`. `gender` `typeof`. 
22. **Frontend `applicant.name` `''.split`,`n[0]` undefined** safe; **`applicant.documents` always `[]`.** **`STAGES.find(...)!`.** 
23. **Audit `entity_id uuid`,`Number`…** `logAudit` `String`, silent. `UNIQUE application_number` etc. 
24. **`updated_at` no DB trigger** app-managed; `application_date` no update; **`reviewed_at`,`decision_date`,`interview_date`.** 
25. **RBAC `admissions` frontend-only; `X-Tenant-ID` ignored; `tenantId` trusted from JWT.** 

---

## 8. Verification Appendix

### 8.1 Suggested SQL checks (PostgreSQL, run in a test DB / rolled-back tx)

```sql
-- schema
SELECT column_name,data_type,is_nullable,column_default
FROM information_schema.columns WHERE table_name='admission_applications' ORDER BY ordinal_position;
SELECT indexname,indexdef FROM pg_indexes WHERE tablename='admission_applications';
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='admission_applications'::regclass;
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='students'::regclass;
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='student_parents'::regclass;
SELECT typname FROM pg_type WHERE typname IN ('admission_status','student_status');

-- DB-NEG checks (expect errors; use SAVEPOINT/ROLLBACK)
BEGIN;
INSERT INTO admission_applications(tenant_id,application_number,first_name,last_name) VALUES (NULL,'X','A','B');        -- 23503
ROLLBACK; BEGIN;
INSERT INTO admission_applications(tenant_id,application_number,first_name,last_name) VALUES (gen_random_uuid(),NULL,'A','B'); -- 23502/23503
ROLLBACK; BEGIN;
INSERT INTO admission_applications(tenant_id,application_number,first_name,last_name,gender,date_of_birth)
 VALUES ((SELECT id FROM tenants LIMIT 1),'A','F','L','X','not-a-date');                                              -- 22007
ROLLBACK;

-- enroll shape currently failing
BEGIN;
INSERT INTO students(tenant_id,admission_number,first_name,last_name,status)
 VALUES ((SELECT id FROM tenants LIMIT 1),'ADM-X','A','B','active');                                                  -- 23502 student_id NOT NULL
ROLLBACK;
```

### 8.2 Suggested API smoke (curl; `$TOKEN`, `$BASE=/api`, `$APPID`, `$TENANT`)

```bash
# auth + tenant
curl -H "Authorization: Bearer $TOKEN" $BASE/api/admissions/stats
curl -H "Authorization: Bearer $TOKEN" "$BASE/api/admissions/applications?page=1&limit=20&status=submitted&academicYear=2026-2027&className=Grade&search=Smith"
curl -H "Authorization: Bearer $TOKEN" $BASE/api/admissions/applications/$APPID
curl -H "Authorization: Bearer $TOKEN" $BASE/api/admissions/applications/$APPID/documents

# create (note real key names!)
curl -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
 -d '{"firstName":"John","lastName":"Doe","dateOfBirth":"2015-04-12","gender":"male","className":"Grade 1","sectionName":"A","parentName":"Jane Doe","parentPhone":"+10000000000","parentEmail":"j@x.com","parentRelationship":"Mother","academicYear":"2026-2027","documentsSubmitted":[]}' \
 $BASE/api/admissions/applications

# update / status / interview / enroll / delete
curl -X PUT  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"parentPhone":"+1999","reviewNotes":"ok"}' $BASE/api/admissions/applications/$APPID
curl -X PATCH -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"status":"approved","decisionRemarks":"ok"}' $BASE/api/admissions/applications/$APPID/status
curl -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"interviewDate":"2026-12-10T10:00:00Z","interviewNotes":"n"}' $BASE/api/admissions/applications/$APPID/interview
curl -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"customAdmissionNumber":"STU-2026-0001","section":"A","rollNumber":"12"}' $BASE/api/admissions/applications/$APPID/enroll
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/api/admissions/applications/$APPID

# negatives
curl -X POST -d '{}' …                      # 400 firstName/DOB/gender/class/parent…
curl -X PATCH -d '{"status":"enrolled"}' …   # 400
curl -X PATCH -d '{"status":"bogus"}' …      # 400
curl -X PATCH …/not-a-uuid/status -d '{"status":"approved"}'  # 500 (not 404)
curl -H "Authorization: Bearer bad" …        # 401
curl …/applications/$APPID/…                 # tenant mismatch → 404
```

### 8.3 Test fixtures

Tenant `T1`,`T2`; users `school_admin`,`admin`,`teacher`,`student`,`parent`,`accountant`. Classes `Grade 1..2`,`Pre-K`,`Kindergarten`,`Grade 6`,`Grade 9`,`class_masters`,`sections A/B`,`academic_years 2026-2027`,`terms`,`class_year_offerings`. Applicant valid `{firstName,lastName,dateOfBirth:'2015-08-20',gender:'female',className:'Grade 1',sectionName:'A',parentName,parentPhone,parentEmail,parentRelationship:'Mother',academicYear:'2026-2027',documentsSubmitted:[]}`. Boundary strings lengths 100/50/200/20/300/50/10. Gender `male/female/other`. Statuses all 7 + `enrolled` + `withdrawn`. `interviewDate` past/future/invalid. `customAdmissionNumber` dup/blank/long. `section` blank. Single-token name. Unicode. SQL-injection strings. 

### 8.4 Evidence log (what was actually run)

- Source reads: `AdmissionsBoard.tsx`, `ApplicationForm.tsx`, `DocumentVerification.tsx`, `OfferLetterGenerator.tsx`, `AdmissionAssistant.tsx`; `router.tsx`, `RootLayout.tsx`, `permissions.ts`, `RoleGate.tsx`, `lib/axios.ts`, `auth/store.ts`; `school-backend/src/routes/admissions.js`, `app.js`, `middleware/auth.js`, `middleware/errorHandler.js`, `utils/auditLogger.js`; `db/migrations/004_students.sql`,`013_admissions.sql`,`017_schema_alignment.sql`,`023/024/025…`,`034_parent_guardian_hardening.sql`,`scripts/migrate.js`,`run-migrations.js`,`db/pgadmin_full_schema.sql`; `test-all-modules.js`,`BACKEND_API_INTEGRATION_MATRIX.md`.
- **Live PostgreSQL introspection** (`information_schema`, `pg_indexes`,`pg_constraint`; `tenants`/`users`/`admission_applications`/`students`/`audit_logs`). `admission_applications` has **no** `previous_grade,documents_submitted,review_notes,decision_remarks,interview_notes,created_by,source,guardian_*`; `id` **uuid**; `last_name NOT NULL`; `application_number UNIQUE`; `students.student_id NOT NULL` no default; `uq_students_tenant_admission`; `student_parents` one-primary; `admission_applications` **no trigger**; `admission_status`/`student_status` enums. `admission_applications` row count `0`.
- **Rolled-back transaction**: `INSERT students(...)` without `student_id` → `null value in column "student_id" of relation "students" violates not-null constraint`; PATCH-shaped `UPDATE` → `column "review_notes" ... does not exist`. Cleanup verified `count=0`.
- **Real backend on `localhost:5001`** (`node src/server.js`, `POSTGRES connection successful`, DB `school_erp`, `tokenType:'access'`, minted `JWT` `school_admin`, tenant `a0000000-…-0001`): `GET /api/health` `200`; `GET /api/admissions/stats` `200` (all zeros); `GET /api/admissions/applications` **`500 column "previous_grade" does not exist`**; `PATCH /applications/<uuid>/status {"status":"approved"}` **`500 column "review_notes" does not exist`**; `{"status":"enrolled"}` **`400 Invalid status. Valid values: submitted, under_review, shortlisted, interview_scheduled, approved, rejected, withdrawn`**. Smoke rows `ADM-SMOKE-*` inserted then **deleted; `count=0`.**
- **Frontend read**: no `zustand` in `features/admissions`; no API in `ApplicationForm.handleSubmit` / `DocumentVerification.handleAction` / `OfferLetterGenerator.handleSendOffer` / `AdmissionAssistant.handleLeadSubmit`; `setTimeout` simulations; **no onClick** `Export/Edit2/Download/Download PDF/Trash2`. 
- No source files were modified.

### 8.5 Cross-links

Sibling docs in `test_scenarios_each_menu/`: `enrollment_manager_test_scenarios.md`, `students_test_scenarios.md`, `parent_guardian_management_test_scenarios.md`, `academic_year_test_scenarios.md`, `class_year_offerings_test_scenarios.md`, `sections_test_scenarios.md`, `curriculum_setup_test_scenarios.md`, `terms_test_scenarios.md`, `promotion_engine_test_scenarios.md`, `id_card_management_test_scenarios.md`, `audit_log_test_scenarios.md`. Repo `BACKEND_API_INTEGRATION_MATRIX.md`. Backend `school-backend/test-all-modules.js`. **Note:** `enrollment_manager_test_scenarios.md` is a **separate** Enrollment Manager menu and is left unmodified.

---

## 9. Scenario ID Index

- **Frontend positive:** FE-POS-001…018, FE-POS-020…026.
- **Frontend negative:** FE-NEG-001…031.
- **Backend positive:** BE-POS-001…012.
- **Backend negative:** BE-NEG-001…060.
- **Database positive:** DB-POS-001…013.
- **Database negative:** DB-NEG-001…036.
- **Cross-module:** XMOD-001…012,020…027,030…036 (+§5.4–5.13). 
- Tags: **[Implemented]**, **[Partial]**, **[Gap]**, **[Not Implemented]**.

---

## 10. Code-Level Changes (ready-to-apply, mapped to §7)

> Concrete patches for every verified defect. **Not applied to source here** — this section *is* the implementation plan inside the doc. Keep changes minimal & consistent with existing style; run `npm run migrate`, `npm test`, `npm run dev`, frontend `tsc`/`vite build`, then re-run §8 smoke. Apply in order. Scenario tags in §2–§5 would flip `[Gap]→[Implemented]` for the addressed IDs after merge.

### 10.1 Database migration — `school-backend/db/migrations/035_admissions_alignment.sql` (new)

Addresses **§7 #1,#2,#7,#8,#16,#17**. Idempotent; safe on live DB & fresh migration chain.

```sql
-- 035_admissions_alignment.sql
-- Admissions Management alignment (fixes schema drift + fresh-DB creation + integrity).

-- Ensure table exists on a fresh migration chain (013 only creates `admissions`).
CREATE TABLE IF NOT EXISTS admission_applications (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             UUID REFERENCES tenants(id) ON DELETE CASCADE,
  application_number    VARCHAR(50) NOT NULL,
  academic_year         VARCHAR(50),
  first_name            VARCHAR(100) NOT NULL,
  last_name             VARCHAR(100) NOT NULL,
  date_of_birth         DATE,
  gender                VARCHAR(10),
  applying_class_name   VARCHAR(100),
  applying_section_name VARCHAR(50),
  parent_name           VARCHAR(200),
  parent_relationship   VARCHAR(50),
  parent_phone          VARCHAR(20),
  parent_email          VARCHAR(200),
  email                 VARCHAR(200),
  phone                 VARCHAR(20),
  address               TEXT,
  previous_school       VARCHAR(300),
  status                VARCHAR(50) NOT NULL DEFAULT 'submitted',
  application_date      DATE DEFAULT CURRENT_DATE,
  interview_date        DATE,
  notes                 TEXT,
  assigned_to           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

-- Columns referenced by src/routes/admissions.js that were missing (42703).
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS previous_grade       VARCHAR(100);
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS documents_submitted JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS review_notes        TEXT;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS decision_remarks    TEXT;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS interview_notes     TEXT;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS created_by          UUID REFERENCES users(id) ON DELETE SET NULL;

-- (034 adds admitted_student_id / reviewed_by / reviewed_at / decision_date; keep those.)
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS admitted_student_id UUID;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS reviewed_by         UUID;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS reviewed_at         TIMESTAMPTZ;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS decision_date       TIMESTAMPTZ;

-- Optional: source tracking for the UI `source` field (currently read but never stored).  [Gap FE-NEG-013]
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS source              VARCHAR(50);

-- application_number uniqueness: keep global UNIQUE; recommended per-tenant instead.
-- (If adopting per-tenant, drop existing constraint first.)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='admission_applications_application_number_key') THEN
    ALTER TABLE admission_applications ADD CONSTRAINT admission_applications_application_number_key UNIQUE (application_number);
  END IF;
END $$;

-- FKs (match 034; guarded).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='students')
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='admission_applications_admitted_student_id_fkey') THEN
    ALTER TABLE admission_applications
      ADD CONSTRAINT admission_applications_admitted_student_id_fkey
      FOREIGN KEY (admitted_student_id) REFERENCES students(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='admission_applications_reviewed_by_fkey') THEN
    ALTER TABLE admission_applications
      ADD CONSTRAINT admission_applications_reviewed_by_fkey
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Status integrity (currently app-only).  [Gap DB-NEG-008]
DO $$ BEGIN
  ALTER TABLE admission_applications
    ADD CONSTRAINT admission_applications_status_check
    CHECK (status IN ('submitted','under_review','shortlisted','interview_scheduled','approved','rejected','withdrawn','enrolled'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Helpful indexes.  [Gap DB perf]
CREATE INDEX IF NOT EXISTS idx_admission_applications_tenant      ON admission_applications(tenant_id);
CREATE INDEX IF NOT EXISTS idx_admission_applications_status      ON admission_applications(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_admission_applications_applying    ON admission_applications(tenant_id, applying_class_name);
CREATE INDEX IF NOT EXISTS idx_admission_applications_academic    ON admission_applications(tenant_id, academic_year);

-- updated_at trigger (currently app-managed). Reuses set_updated_at() from 034.  [Gap DB-NEG-035]
DO $$ BEGIN
  CREATE TRIGGER admission_applications_set_updated_at
    BEFORE UPDATE ON admission_applications
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
```

**§7 #2 companion:** in migration `034_parent_guardian_hardening.sql`, wrap bare `ALTER TABLE admission_applications …` (lines ~100-105) in `IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='admission_applications') THEN … END IF;`. Fix `run-migrations.js` (`scripts/migrate.js` is the npm `migrate`; the standalone `run-migrations.js` lists non-existent `018_admissions_enrolment.sql`/`019_purchase_orders.sql`/…— either delete it or list real files).

**§7 #8 application_number race:** generate without `COUNT(*)+1`. Prefer a `SEQUENCE` or per-tenant `pg_advisory_xact_lock`, or retry on `23505`. Minimal change in `POST /applications`:

```js
// replace COUNT(*)+1 + Math.random with a DB sequence
await pool.query(`CREATE SEQUENCE IF NOT EXISTS admission_app_seq`);      // once, in migration
const seqRes = await pool.query(`SELECT nextval('admission_app_seq') AS n`);
const applicationNumber = `ADM-${currentYear}-${String(seqRes.rows[0].n).padStart(4, "0")}`;
```

### 10.2 Backend — `school-backend/src/routes/admissions.js`

**§7 #3 id validation (`isPositiveId` `/^\d+$/` vs UUID `id`):**

```js
// id may be a UUID (current schema) or a positive integer (migrate.js bigint mode).
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
function isValidId(value) {
  const s = String(value);
  return (/^\d+$/.test(s) && Number(s) > 0) || UUID_RE.test(s);
}
// keep name `isPositiveId` as alias for minimal diff:
const isPositiveId = isValidId;
```
Apply `isPositiveId(id)` guard on **all** `:id` routes (currently only GET/PUT single + `/:id/documents`; **add to `PATCH /status`, `POST /interview`, `POST /enroll`, `DELETE`**), returning `400`. And translate Postgres `22P02`/`23503` for `id` into **404**, not 500. §7 #19.

**§7 #4 `reviewed_by = Number(req.user.id)` → NaN; §7 created_by; §7 /enroll reviewed_by:**

```js
// PATCH /status  (and POST /interview)
reviewed_by = $4  →  params: [status, notes, remarks, req.user?.id || null, isDecision, tenantId, id]
// POST /applications  add created_by column + value:
created_by = $20  →  params.push(application..., req.user?.id || null)   // raw string, NOT Number()
// POST /enroll
reviewed_by → req.user?.id || null   // already raw; keep, do not Number()
```
(`req.user.id` is a UUID string per `middleware/auth.js`; `users.id` is `uuid`. `Number(uuid)=NaN` → `22P02`.)

**§7 #7 `last_name NOT NULL` vs `lastName || null`; §7 #10:**

```js
if (!lastName || typeof lastName !== "string" || !lastName.trim()) {
  return res.status(400).json({ success: false, message: "Applicant last name is required." });
}
// …lastName.trim()  (drop `|| null`)
```
*(Or, to allow mononyms, insert `lastName?.trim() || ''`; pick one. Recommended: require `lastName`.)*

**§7 #5 `PATCH /status` `enrolled` vs frontend `STAGE_TO_STATUS.enrolled='enrolled'`:** `enrolled` is intentionally **not** in `validStatuses`. Either (a) route UI `enrolled` stage to `POST /applications/:id/enroll`, or (b) make `enrolled` require `admitted_student_id`. Recommended (a). **§7 #11 transition matrix + role:**

```js
const TRANSITIONS = {
  submitted:             ['under_review','shortlisted','interview_scheduled','approved','rejected','withdrawn'],
  under_review:          ['shortlisted','interview_scheduled','approved','rejected','withdrawn'],
  shortlisted:           ['interview_scheduled','approved','rejected','withdrawn'],
  interview_scheduled:   ['approved','rejected','shortlisted','withdrawn'],
  approved:              ['enrolled','rejected','withdrawn'],   // enrolled set by /enroll only; shown for clarity
  rejected:              ['under_review','submitted'],          // reopen, if allowed
  withdrawn:             ['submitted'],
  enrolled:              [],                                     // terminal; no /status changes from enrolled
};
// read current status first; if (!TRANSITIONS[current]?.includes(status)) return 400;
// BLOCK any transition FROM 'enrolled' via /status; BLOCK 'enrolled' as target here.
```
Add `const { requireRole } = require("../middleware/auth");` and `router.use(requireRole("school_admin","admin","super_admin"));` (or per-route) — **§7 #12 `isAdmin()` unused / no `requireRole`.** Keep reads (`GET`) at least `authenticateToken`. `applying_class_name`/`applying_section_name`/`academic_year` should be validated against `class_masters`/`sections`/`academic_years` **§7 #14** (or made explicitly free-text; at minimum trim+length-check, currently no checks).

**§7 #6 `POST /applications/:id/enroll` broken (`students.student_id NOT NULL`); §7 #14 no `student_enrollments`:**

```js
// (a) REQUIRE approved before converting  (currently only "not already enrolled")
if (app.status !== "approved" /* && !app.admitted_student_id */) {
  await client.query("ROLLBACK");
  return res.status(400).json({ success:false, message: "Only approved applications can be enrolled." });
}

// (b) generate collision-safe, UNIQUE student_id (students.student_id NOT NULL, no default).
//     (admission_number is a SEPARATE field; both must be unique.)
const studentSeq = ...; // COUNT+1 is racy; use SEQUENCE or advisory lock or retry on 23505
const generatedStudentId = `STU-${year}-${String(studentSeq).padStart(4,"0")}`;

const studentInsertRes = await client.query(
  `INSERT INTO students (
     tenant_id, student_id, admission_number, first_name, last_name,
     date_of_birth, gender, class_name, section, roll_number,
     email, phone, address, status, admission_date
   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'active', CURRENT_DATE)
   RETURNING *`,
  [
    tenantId,
    customStudentId?.trim() || generatedStudentId,     // <-- NEW: satisfies NOT NULL
    admissionNumber.trim(),                            // admission_number (unique per tenant, lower)
    app.first_name, app.last_name || null, app.date_of_birth, app.gender,
    app.applying_class_name, section?.trim() || app.applying_section_name || "A",
    rollNumber?.trim() || null, app.email || null, app.phone || null, app.address || null,
  ]
);

// (c) pre-check admission_number uniqueness -> clean 409 instead of 23505 500
// (d) link academics + enrollment (currently skipped):
//     resolve class_masters/sections ids; set students.class_id/section_id;
//     INSERT INTO student_enrollments(tenant_id,student_id,class_offering_id,academic_year_id,section_id,roll_number,status,enroll_date)
//       VALUES (...) ON CONFLICT (student_id,academic_year_id) DO NOTHING;
// (e) `customAdmissionNumber` collision -> 409; rest of enroll inside same tx; keep FOR UPDATE + already-enrolled recheck.
```
Keep `parents` + `student_parents` block (it is correct: `last_name NOT NULL` → `''`, `relation` `father|mother|guardian|other`, `is_primary` reset, `ON CONFLICT`, `is_primary=false`, `is_billing=false`, `tenant_id`, `guardian_name`). `rolled back` on any error; `client.release()`. `logAudit` after `COMMIT`, non-blocking. **(f) `reviewed_by` raw id.**

**§7 #9 `PUT` `COALESCE` can't clear + no `notes`; §7 #16:**

```js
// allow explicit null to clear nullable columns: use COALESCE($n, col) -> for clearing use a sentinel or
// build SET dynamically. At minimum, accept `notes` and stop mapping PUT `reviewNotes` only to review_notes:
notes = COALESCE($n, notes)   // or a separate `reviewNotes`->review_notes; do not alias one to the other
```
**§7 #18 malformed JSON / `Content-Type` / oversized / `req.body` undefined → 500:** add `app.use((err,req,res,next)=>{ if (err instanceof SyntaxError && 'body' in err) return res.status(400).json({success:false,message:'Invalid JSON'}); …})` before `errorHandler`, map `413`, and `const body = req.body ?? {}`. Map `22P02/22001/22007/23502/23503/23505/42703` to `400/409/422` in `errorHandler`. **§7 #20 `GET /:id/documents`.** Once `documents_submitted` exists, return stored docs instead of `count:0` stub; replace `isPositiveId`; keep tenant check; real `documents` table + `multer` later.

**§7 #13 enroll parent.** `allowedRel`, `'parent'→guardian`, `relation`…; consider dedup parents; `parents.last_name ''`; `tenant_id NOT NULL`. **§7 #22/24** safe access already. 

### 10.3 Frontend — `src/features/admissions/components/AdmissionsBoard.tsx`

Addresses **§7 #9,#5,#11,#10**. *(TS types `StageId`,`Applicant`.)*

```ts
// (1) POST key names + required fields  [BE-NEG-010..017 / FE-NEG-027]
const res = await api.post('/admissions/applications', {
  firstName,                                   // was studentFirstName
  lastName: lastName || undefined,             // NOTE: backend requires lastName -> send '' or a real value per §10.2
  className: grade,                            // was applyingClassName ; backend reads className|appliedClass
  applyingClassName: undefined,                // remove
  parentName,                                  // was guardianName
  parentPhone: phone,                          // was guardianPhone
  source,                                      // was read from modal but not sent
  // + collect & send: dateOfBirth, gender    (currently MISSING; backend returns 400)
  // dateOfBirth: fd.get('dob'), gender: fd.get('gender'),
});
```
**Add `dateOfBirth` + `gender` inputs to the New Inquiry modal** (it currently can't succeed against the backend), add `required`, collect `source` from `SOURCES`, send `lastName`, and use real `class_masters` instead of hardcoded `Grade 1/2/6/9`. Keep `Cancel`/`X`; `toast`.

```ts
// (2) mapping reads correct list keys  [FE-NEG-008/013/031]
name: `${app.first_name || ''} ${app.last_name || ''}`.trim()
    || app.application_number || 'Applicant',   // was app.student_first_name/student_last_name (single-GET only)
parentName: app.parent_name || '—',             // was app.guardian_name
phone:      app.parent_phone || '—',            // was app.guardian_phone
email:      app.parent_email  || '—',           // was app.guardian_email
source:     app.source || 'Website',            // `source` column added in §10.1
documents:  Array.isArray(app.documents_submitted) ? app.documents_submitted : [],  // was []
// (single-GET also has student_first_name/student_last_name; use those when present)
stage: STATUS_TO_STAGE[String(app.status||'submitted').toLowerCase()] || 'applied',
// add 'withdrawn' handling for STATUS_TO_STAGE/STAGE_TO_STATUS; map 'enrolled'
```

```ts
// (3) enrolled stage must NOT PATCH status='enrolled'  [FE-NEG-006 / §7 #5]
// in handleStageChange:
if (newStage === 'enrolled') {
  await api.post(`/admissions/applications/${id}/enroll`, { /* customAdmissionNumber?, section?, rollNumber? */ });
} else {
  await api.patch(`/admissions/applications/${id}/status`, { status: STAGE_TO_STATUS[newStage] || newStage });
}
// remove 'enrolled' -> 'enrolled' reliance for PATCH; keep rollback `prevApplicants`; roll back `selected` too.
```
`STAGE_TO_STATUS`: `inquiry→submitted, applied→submitted, screened→under_review, interview→interview_scheduled, offered→approved, rejected→rejected` (drop `enrolled→enrolled`). `STATUS_TO_STAGE` add `withdrawn→…`. 
**No Zustand store exists**; if converting, add `useAdmissionsStore` (`applicants`,`selected`,`filters`,`loading`,`error`, actions `fetchApplications`,`handleStageChange`,`createInquiry`,`enroll`,`reset`) and keep `PATCH` optimistic+rollback + `api`; **not required by backend.** 

**§7 #10 remove/implement no-ops & claims:** wire `Export`,`Edit2`,`Trash2`,`Download`,`Download PDF`,`View Doc→Download`, `enrolled`… ; or render disabled; **remove hardcoded `+12 this week`,`↑4% vs last year`,`AI auto-scoring`,`AI:`,`score`,`priority`,`documents`** unless backend supplies; `aria-label`s; `key` stable.

### 10.4 `ApplicationForm.tsx` (tab `application`) — currently **not persisted** [§7 #10]

- On submit, **`POST /api/admissions/applications`** with real keys from §10.2/§10.3 (`firstName`,`lastName`,`dateOfBirth`,`gender`,`className`,`sectionName`,`parentName`,`parentPhone`,`parentEmail`,`email`,`address`,`previousSchool`,`previousGrade`,`academicYear`,`documentsSubmitted`,`parentRelationship`,`notes`). **Map `studentName`→`firstName+lastName`, `dob`→`dateOfBirth`, `grade`→`className`, `parentName`,`phone`→`parentPhone`,`email`,`address`.**
- **File upload:** `type=file` `accept=".pdf,.jpg,.jpeg,.png"`; validate **presence** for `birthCert`(`PDF,JPG,PNG ≤5MB`) & `idProof` (`Aadhar/Passport/Driver License`), `reportCard`(`PDF ≤10MB`); check `file.size`,`file.type`; upload via `FormData` to a documents endpoint (§7 #20; `multer` available); collect `documentsSubmitted`. **Add required-doc check on step 3 + submit.**
- **Validation parity with backend §4.3:** `studentName`/`parentName` `trim()` before `!`; `dob` no past/future issue + age check; `email` optional but `type=email`; `phone` pattern; mark `*` with `required`; re-validate on `handleSubmit`.
- **`email` confirmation claim:** only show `We've sent a confirmation email to {email}` if `email` provided **and** backend `POST /api/notifications/send`/`communication` succeeds (§5.8); else generic message. **`AI Document Verification`/`Entrance Test`/`Admission Committee Review` are static;** keep but don't imply automation.
- Reset form after success; keep `isSubmitting`; `setStep(4)`.

### 10.5 `DocumentVerification.tsx` (tab `verification`) — partial

- Loading `GET /admissions/applications` already; **handle error → `toast.error` (currently only `console.error`)**; use real `first_name/last_name`,`applying_class_name`,`created_at`.
- **`handleAction('approve'|'reject')` → persist**, e.g. `PATCH /api/admissions/applications/<appId>/status` (`approved`/`rejected`; note `id` here is `application_number`, **use real `applications.id` UUID** for API) or a documents endpoint; then `GET /api/admissions/:id/documents`; **currently local `setTasks`.** `documentType` real; `status` mapping from real fields; `aiConfidence`/`aiIssue` not hardcoded; no fake `AI` (`console.error` `Admissions applications load error`).
- `id` mapping: `application_number || DOC-id` → **prefer `applications.id`** for actions; `isPositiveId`→UUID §10.2. `Download`/`Approve/Reject` wired; modal not "simulated". 

### 10.6 `OfferLetterGenerator.tsx` (tab `offer`) — currently hardcoded [§7 #10,#14,#7.6]

- Replace hardcoded `offer` with **applicant selector + data**; `applicantId` real `applications.id`/`admission_number`; `grade` real `applying_class_name`; `academicYear` real; **fees from Finance** (`fee_structures`,`admission fee`,`tuition`), not hardcoded `50000/120000/170000`; **`total` computed** `admission+tuition`.
- **`handleSendOffer` → backend:** `PATCH .../status {status:'approved'}` + set `offered`/offer fields; **`POST` offer; `POST /api/notifications/send`** email; **`POST .../enroll`** after payment/48h; persist; real **PDF** (`pdfkit` backend available); `Download PDF` wired. Remove `setTimeout(2000)` + `"emailed successfully"`. Fix `Ref` `applicantId.split('-')[2]`. No `isSent` fake. `applicantId.split('-')` safe. 

### 10.7 `AdmissionAssistant.tsx` — currently simulated [§7 #10]

- `handleLeadSubmit` → **`POST /api/admissions/applications`** (§10.3; name→`firstName/lastName`,`parentPhone`,`parentEmail`,…; **+ `dateOfBirth`,`gender`,`className`,`parentName`,`parentPhone` required by backend**; currently lead has no DOB/gender/class/parent-name→400) or a `POST /api/communication/leads`/`notifications`; **no fake `"We've registered your inquiry."`.** `handleSend` real **AI** endpoint (or drop `AI`/`Sparkles`/`Powered by AI` + `setTimeout(1200)` + keyword matching); keep `!inputValue.trim()`,`isTyping`,scroll,`isOpen`, `required` name+phone, `type=email`. 

### 10.8 State / contracts / tests

- Keep `api` envelope `{success,message,data}` / `{success,message,error}`; `normalizeApiError`. `PATCH`/`POST` reuse `:id` UUID. 
- **Tests (recommended):** extend `school-backend/test-all-modules.js` admissions block (it currently asserts `POST /applications` `lastName`,`PATCH approved`,`POST /enroll`,`GET /dashboard/admissions`) to include negatives (400/401/404/409/500-now-fixed, UUID id, `enrolled`→400→`/enroll`, `reviewed_by`, `last_name`, dup `application_number`, dup `admission_number`, `student_id`, `already enrolled`, `student_enrollments`, tenant isolation, no-role→403-after-fix); **and** frontend tests for `mapApplicationToApplicant`, key names, `STATUS_TO_STAGE`/`STAGE_TO_STATUS`, `handleStageChange` rollback + `enrolled→/enroll`, validation. **Re-run §8.** After applying §10, flip affected `[Gap]/[Not Implemented]/[Partial]` tags → `[Implemented]` and update §7/§1.9/§3/§5 + `BACKEND_API_INTEGRATION_MATRIX.md`. 

### 10.9 Defect ↔ change map (§7)

| §7 | Fix in §10 |
|---|---|
| #1 schema drift (6 cols) | 10.1 `ADD COLUMN`; also `previous_grade`,`documents_submitted`,`review_notes`,`decision_remarks`,`interview_notes`,`created_by` |
| #2 `admission_applications` not in migrations; `034` unsafe; `run-migrations.js` | 10.1 `CREATE TABLE IF NOT EXISTS`; guard `034`; fix runner |
| #3 `isPositiveId` `/^\d+$/` vs UUID; 500→404 | 10.2 `isValidId`; apply all `:id`; map `22P02` |
| #4 `reviewed_by=Number(uuid)=NaN` | 10.2 raw `req.user?.id||null` |
| #5 `enrolled`→400 vs FE | 10.3 `enrolled→/enroll`; drop `STAGE_TO_STATUS.enrolled` |
| #6 `/enroll` `students.student_id NOT NULL` | 10.2 `student_id` generated/required; `admission_date`,`class_id`,`section_id`,`user_id`; `student_enrollments`; `approved` check; uniqueness 409; `customStudentId` |
| #7 `last_name NOT NULL` vs `null` | 10.2 require `lastName` / `''` |
| #8 `application_number` global UNIQUE + `COUNT+1`+random | 10.1 `SEQUENCE`; retry; per-tenant option |
| #9 FE payload + mapping key mismatches | 10.3 align `firstName/lastName/className/parentName/parentPhone`,`source`,`parent_*`,`first_name/last_name`,`documents=[]`, fake AI/priority; +DOB/gender; real classes |
| #10 not-implemented UI/features | 10.3–10.7 wire/remove; no fake claims; no-op buttons |
| #11 no transition matrix + no role + `enrolled→submitted` | 10.2 `TRANSITIONS`; block FROM `enrolled`; `requireRole`; `reviewed_*`/`decision_date` rules |
| #12 `isAdmin` unused; no `requireRole`; route no `RoleGate` | 10.2 `requireRole`; 10.3 `RoleGate` + `hasPermission('admissions',…)` |
| #13 parent details | 10.2 keep parent block; `relation`; `is_primary`; `is_billing`; `''`; `tenant_id`; dedup note |
| #14 no `student_enrollments`/class linkage/finance/notifications/docs on enroll | 10.2; §5; 10.6 |
| #15 dashboard reads `admissions` | separate fix: `dashboard.js` `FROM admissions`→`admission_applications` (+status vocab `approved`↔`accepted`,`enrolled`); see §5.6 |
| #16 `notes`,`previousGrade`,`documentsSubmitted`,`reviewNotes`; `COALESCE` can't clear; `applying_class_name` no FK | 10.1 `notes`,`previous_grade`,`documents_submitted`,`review_notes`,`source`; `PUT` dynamic SET + `notes`; §10.2 `reviewNotes`≠`notes`; class/section/year validation |
| #17 `admission_status` ENUM legacy vs `varchar`; no CHECK | 10.1 `CHECK status`; document legacy `admissions` separate |
| #18 malformed JSON/413/`req.body` undefined→500 | 10.2 `express.json` error map `400`,`413`; `req.body??{}`; `errorHandler` PG-code mapping |
| #19 invalid UUID id→500 not 404; no checks on `/status`,`/interview`,`/enroll`,`DELETE` | 10.2 `isValidId` + `404` |
| #20 `GET /:id/documents` `isPositiveId`+stub; no docs table | 10.2 real docs; `multer`; UUID; tenant |
| #21 `req.body` undefined/non-object/array; `Array.isArray`; `typeof` | 10.2 `req.body??{}`,`Array.isArray`,`typeof`,`||400` |
| #22 FE `''.split`,`n[0]`,`STAGES.find!`,`documents=[]` | 10.3 guards; `documents` real; `withdrawn`; `aria` |
| #23 audit `entity_id uuid`,`Number`… | 10.2 raw id; `logAudit` already string/safe; no change needed |
| #24 `updated_at` no trigger; `application_date`; `reviewed_at`;`decision_date`;`interview_date` | 10.1 `set_updated_at` trigger; app `NOW()` |
| #25 RBAC FE-only; `X-Tenant-ID` ignored; tenant trusted JWT; FK tenant not re-checked | 10.2 `requireRole`; validate FK `tenant_id` on `assigned_to/admitted_student_id/reviewed_by`; note JWT; 10.3 `RoleGate` |

*End §10.*
