-- =============================================================================
-- SMART SCHOOL ERP - FULL DATABASE SCHEMA FOR PGADMIN (ALL MENUS)
-- =============================================================================

-- Enable required PostgreSQL extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. CORE MULTI-TENANCY & AUTHENTICATION (Dashboard / Auth / Audit)
-- =============================================================================

CREATE TABLE IF NOT EXISTS tenants (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_code           VARCHAR(20) UNIQUE NOT NULL,
  school_name           VARCHAR(200) NOT NULL,
  name                  VARCHAR(200),
  slug                  VARCHAR(100) UNIQUE,
  logo_url              TEXT,
  primary_color         VARCHAR(20) DEFAULT '#f59e0b',
  secondary_color       VARCHAR(20) DEFAULT '#1e293b',
  tagline               TEXT,
  address               TEXT,
  phone                 VARCHAR(20),
  email                 VARCHAR(150),
  website               VARCHAR(200),
  timezone              VARCHAR(60) DEFAULT 'Asia/Kolkata',
  currency              VARCHAR(10) DEFAULT 'INR',
  currency_symbol       VARCHAR(5) DEFAULT '₹',
  locale                VARCHAR(20) DEFAULT 'en-IN',
  academic_year_pattern VARCHAR(30) DEFAULT 'April-March',
  enabled_modules       TEXT[] DEFAULT ARRAY[
    'dashboard','school_admin','students','parents',
    'academics','exams','timetable','hr','payroll',
    'attendance','admissions','finance','communication',
    'transport','library','inventory','hostel',
    'reports','ai_hub','security','audit_log','lms','certificates'
  ],
  plan                  VARCHAR(30) DEFAULT 'basic',
  plan_status           VARCHAR(20) DEFAULT 'active',
  status                VARCHAR(50) DEFAULT 'active',
  trial_ends_at         TIMESTAMPTZ,
  mrr                   NUMERIC(12,2) DEFAULT 0,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

-- Ensure columns exist even if tenants was already created in earlier migrations
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS name VARCHAR(200);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS slug VARCHAR(100);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';
UPDATE tenants SET name = COALESCE(name, school_name) WHERE name IS NULL AND school_name IS NOT NULL;
UPDATE tenants SET slug = COALESCE(slug, LOWER(school_code)) WHERE slug IS NULL AND school_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_slug_unique ON tenants(slug);
CREATE INDEX IF NOT EXISTS idx_tenants_school_code ON tenants(school_code);

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM (
    'super_admin', 'school_admin', 'accountant', 'hr_manager',
    'teacher', 'librarian', 'hostel_warden', 'transport_manager',
    'parent', 'student'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS users (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  email             VARCHAR(200) NOT NULL,
  password_hash     TEXT NOT NULL,
  role              user_role NOT NULL DEFAULT 'student',
  first_name        VARCHAR(100),
  last_name         VARCHAR(100),
  full_name         VARCHAR(200),
  phone             VARCHAR(20),
  avatar_url        TEXT,
  is_active         BOOLEAN DEFAULT TRUE,
  is_email_verified BOOLEAN DEFAULT FALSE,
  otp_code          VARCHAR(10),
  otp_expires_at    TIMESTAMPTZ,
  last_login_at     TIMESTAMPTZ,
  mfa_enabled       BOOLEAN DEFAULT FALSE,
  mfa_secret        TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_tenant_user_email UNIQUE (tenant_id, email)
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(200);
UPDATE users SET full_name = TRIM(CONCAT(first_name, ' ', last_name)) WHERE full_name IS NULL;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(100) NOT NULL,
  module      VARCHAR(50),
  entity_type VARCHAR(50),
  entity_id   UUID,
  old_value   JSONB,
  new_value   JSONB,
  ip_address  INET,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_email VARCHAR(200);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_role VARCHAR(100);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS details JSONB DEFAULT '{}'::jsonb;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'SUCCESS';

-- =============================================================================
-- 2. SYSTEM ADMIN MENU (Academic Years, Terms, Classes, Sections, Curriculum)
-- =============================================================================

CREATE TABLE IF NOT EXISTS academic_years (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  academic_code VARCHAR(50),
  name          VARCHAR(100) NOT NULL,
  start_date    DATE NOT NULL,
  end_date      DATE NOT NULL,
  is_current    BOOLEAN DEFAULT FALSE,
  status        VARCHAR(50) DEFAULT 'Draft',
  term_pattern  VARCHAR(30) DEFAULT 'Annual',
  holidays      JSONB DEFAULT '[]'::jsonb,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Draft';
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS academic_code VARCHAR(50);
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS term_pattern VARCHAR(30) DEFAULT 'Annual';
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS holidays JSONB DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS terms (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  term_code        VARCHAR(50),
  name             VARCHAR(100) NOT NULL,
  sequence         INT DEFAULT 1,
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  status           VARCHAR(30) DEFAULT 'Upcoming',
  is_current       BOOLEAN DEFAULT FALSE,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE terms ADD COLUMN IF NOT EXISTS term_code VARCHAR(50);
ALTER TABLE terms ADD COLUMN IF NOT EXISTS sequence INT DEFAULT 1;
ALTER TABLE terms ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'Upcoming';
ALTER TABLE terms ADD COLUMN IF NOT EXISTS is_current BOOLEAN DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS class_masters (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(100) NOT NULL,
  grade_level INT NOT NULL,
  description TEXT,
  short_name  VARCHAR(50),
  sequence    INT,
  level       VARCHAR(50) DEFAULT 'Primary',
  status      VARCHAR(50) DEFAULT 'active',
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS short_name VARCHAR(50);
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS sequence INT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS level VARCHAR(50) DEFAULT 'Primary';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS short_name VARCHAR(50);
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS sequence INT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS level VARCHAR(50) DEFAULT 'Primary';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS sections (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  class_master_id UUID REFERENCES class_masters(id) ON DELETE CASCADE,
  class_id        UUID REFERENCES class_masters(id) ON DELETE CASCADE,
  name            VARCHAR(50) NOT NULL,
  capacity        INT DEFAULT 40,
  room            VARCHAR(50),
  is_active       BOOLEAN DEFAULT TRUE,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE sections ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS room VARCHAR(50);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
UPDATE sections SET class_id = class_master_id WHERE class_id IS NULL AND class_master_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS class_year_offerings (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  class_master_id  UUID REFERENCES class_masters(id) ON DELETE CASCADE,
  section_id       UUID REFERENCES sections(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  teacher_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  room_number      VARCHAR(20),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, section_id, academic_year_id)
);

CREATE TABLE IF NOT EXISTS subjects (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  class_master_id UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  name            VARCHAR(100) NOT NULL,
  code            VARCHAR(50),
  subject_code    VARCHAR(50),
  description     TEXT,
  is_elective     BOOLEAN DEFAULT FALSE,
  is_active       BOOLEAN DEFAULT TRUE,
  credits         INT DEFAULT 1,
  language        VARCHAR(50) DEFAULT 'English',
  type            VARCHAR(50) DEFAULT 'Core',
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE subjects ADD COLUMN IF NOT EXISTS subject_code VARCHAR(50);
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS credits INT DEFAULT 1;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS language VARCHAR(50) DEFAULT 'English';
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS type VARCHAR(50) DEFAULT 'Core';
UPDATE subjects SET subject_code = code WHERE subject_code IS NULL AND code IS NOT NULL;

-- Compatibility Views for System Admin APIs
CREATE OR REPLACE VIEW school_classes AS 
SELECT id, tenant_id, name, grade_level, created_at, description, status 
FROM class_masters;

CREATE OR REPLACE VIEW class_sections AS 
SELECT id, tenant_id, COALESCE(class_id, class_master_id) AS class_id, name, capacity, created_at 
FROM sections;

CREATE OR REPLACE VIEW school_subjects AS 
SELECT id, tenant_id, class_master_id, COALESCE(subject_code, code) AS subject_code, name, description, is_active, created_at 
FROM subjects;

-- =============================================================================
-- 3. STUDENTS & PARENTS MENU
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE student_status AS ENUM ('active', 'transferred', 'graduated', 'withdrawn');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS students (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id               UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id                 UUID REFERENCES users(id) ON DELETE SET NULL,
  student_id              VARCHAR(50) UNIQUE NOT NULL,
  admission_number        VARCHAR(50),
  national_id             VARCHAR(50),
  first_name              VARCHAR(100) NOT NULL,
  last_name               VARCHAR(100) NOT NULL,
  class_name              VARCHAR(100),
  section                 VARCHAR(50),
  class_id                UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  section_id              UUID REFERENCES sections(id) ON DELETE SET NULL,
  roll_number             VARCHAR(50),
  email                   VARCHAR(200),
  phone                   VARCHAR(50),
  emergency_contact_phone VARCHAR(50),
  date_of_birth           DATE,
  gender                  VARCHAR(10),
  blood_group             VARCHAR(5),
  avatar_url              TEXT,
  address                 TEXT,
  city                    VARCHAR(100),
  state                   VARCHAR(100),
  country                 VARCHAR(100),
  pin_code                VARCHAR(20),
  status                  student_status DEFAULT 'active',
  admission_date          DATE DEFAULT CURRENT_DATE,
  created_at              TIMESTAMPTZ DEFAULT NOW(),
  updated_at              TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE students ADD COLUMN IF NOT EXISTS class_name VARCHAR(100);
ALTER TABLE students ADD COLUMN IF NOT EXISTS section VARCHAR(50);
ALTER TABLE students ADD COLUMN IF NOT EXISTS roll_number VARCHAR(50);
ALTER TABLE students ADD COLUMN IF NOT EXISTS email VARCHAR(200);
ALTER TABLE students ADD COLUMN IF NOT EXISTS phone VARCHAR(50);
ALTER TABLE students ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE students ADD COLUMN IF NOT EXISTS section_id UUID;
ALTER TABLE students ADD COLUMN IF NOT EXISTS emergency_contact_phone VARCHAR(50);

CREATE TABLE IF NOT EXISTS student_enrollments (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id        UUID REFERENCES students(id) ON DELETE CASCADE,
  class_offering_id UUID REFERENCES class_year_offerings(id) ON DELETE SET NULL,
  academic_year_id  UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  roll_number       VARCHAR(50),
  enrolled_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(student_id, academic_year_id)
);

CREATE TABLE IF NOT EXISTS parents (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  first_name  VARCHAR(100) NOT NULL,
  last_name   VARCHAR(100) NOT NULL,
  relation    VARCHAR(30),
  email       VARCHAR(200),
  phone       VARCHAR(20),
  occupation  VARCHAR(100),
  address     TEXT,
  avatar_url  TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_parents (
  student_id UUID REFERENCES students(id) ON DELETE CASCADE,
  parent_id  UUID REFERENCES parents(id) ON DELETE CASCADE,
  is_primary BOOLEAN DEFAULT FALSE,
  PRIMARY KEY (student_id, parent_id)
);

CREATE TABLE IF NOT EXISTS student_users (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE(tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS parent_users (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  parent_id  UUID REFERENCES parents(id) ON DELETE CASCADE,
  UNIQUE(tenant_id, user_id, parent_id)
);

-- =============================================================================
-- 4. ADMISSIONS MENU (Admissions Board)
-- =============================================================================

CREATE TABLE IF NOT EXISTS admission_applications (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             UUID REFERENCES tenants(id) ON DELETE CASCADE,
  application_number    VARCHAR(50) UNIQUE NOT NULL,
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
  status                VARCHAR(50) DEFAULT 'submitted',
  application_date      DATE DEFAULT CURRENT_DATE,
  interview_date        DATE,
  notes                 TEXT,
  assigned_to           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

DO $$ BEGIN
  CREATE TYPE admission_status AS ENUM (
    'inquiry', 'applied', 'shortlisted', 'interview_scheduled',
    'accepted', 'enrolled', 'rejected', 'waitlisted'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS admissions (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          UUID REFERENCES tenants(id) ON DELETE CASCADE,
  applicant_name     VARCHAR(200) NOT NULL,
  date_of_birth      DATE,
  gender             VARCHAR(10),
  applying_for_class UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  academic_year_id   UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  parent_name        VARCHAR(200),
  parent_phone       VARCHAR(20),
  parent_email       VARCHAR(200),
  previous_school    VARCHAR(300),
  address            TEXT,
  status             admission_status DEFAULT 'inquiry',
  application_date   DATE DEFAULT CURRENT_DATE,
  interview_date     DATE,
  notes              TEXT,
  assigned_to        UUID REFERENCES users(id) ON DELETE SET NULL,
  converted_to       UUID REFERENCES students(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 5. ACADEMICS & EXAMS MENU (Timetable, Assignments, Exams, Outcomes)
-- =============================================================================

CREATE TABLE IF NOT EXISTS timetable_slots (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  class_offering_id UUID REFERENCES class_year_offerings(id) ON DELETE CASCADE,
  subject_id        UUID REFERENCES subjects(id) ON DELETE CASCADE,
  teacher_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  day_of_week       SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time        TIME NOT NULL,
  end_time          TIME NOT NULL,
  room_number       VARCHAR(20),
  academic_year_id  UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  term_id           UUID REFERENCES terms(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS school_calendar (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  holiday_date   DATE NOT NULL,
  holiday_name   VARCHAR(200) NOT NULL,
  description    TEXT,
  is_working_day BOOLEAN DEFAULT FALSE,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, holiday_date)
);

CREATE TABLE IF NOT EXISTS assignments (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  title             VARCHAR(200) NOT NULL,
  description       TEXT,
  subject_id        UUID REFERENCES subjects(id) ON DELETE SET NULL,
  class_offering_id UUID REFERENCES class_year_offerings(id) ON DELETE CASCADE,
  teacher_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  due_date          DATE,
  max_marks         NUMERIC(6,2),
  attachment_url    TEXT,
  status            VARCHAR(20) DEFAULT 'active',
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  assignment_id  UUID REFERENCES assignments(id) ON DELETE CASCADE,
  student_id     UUID REFERENCES students(id) ON DELETE CASCADE,
  submitted_at   TIMESTAMPTZ,
  file_url       TEXT,
  marks_obtained NUMERIC(6,2),
  feedback       TEXT,
  status         VARCHAR(20) DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS exams (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name             VARCHAR(200) NOT NULL,
  exam_type        VARCHAR(50),
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  term_id          UUID REFERENCES terms(id) ON DELETE SET NULL,
  start_date       DATE,
  end_date         DATE,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exam_schedules (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  exam_id           UUID REFERENCES exams(id) ON DELETE CASCADE,
  examination_id    UUID REFERENCES exams(id) ON DELETE CASCADE,
  subject_id        UUID REFERENCES subjects(id) ON DELETE SET NULL,
  class_master_id   UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  class_id          UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  section_id        UUID REFERENCES sections(id) ON DELETE SET NULL,
  class_offering_id UUID REFERENCES class_year_offerings(id) ON DELETE SET NULL,
  exam_date         DATE NOT NULL,
  start_time        TIME,
  end_time          TIME,
  duration_minutes  INT DEFAULT 180,
  room_number       VARCHAR(20),
  max_marks         NUMERIC(6,2) DEFAULT 100,
  pass_marks        NUMERIC(6,2) DEFAULT 40
);

ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS examination_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS section_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS duration_minutes INT DEFAULT 180;
UPDATE exam_schedules SET examination_id = exam_id WHERE examination_id IS NULL AND exam_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS exam_results (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  exam_schedule_id UUID REFERENCES exam_schedules(id) ON DELETE CASCADE,
  student_id       UUID REFERENCES students(id) ON DELETE CASCADE,
  marks_obtained   NUMERIC(6,2),
  grade            VARCHAR(5),
  remarks          TEXT,
  is_absent        BOOLEAN DEFAULT FALSE,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(exam_schedule_id, student_id)
);

CREATE OR REPLACE VIEW examinations AS SELECT * FROM exams;

CREATE OR REPLACE VIEW exam_marks AS 
SELECT 
  er.id,
  COALESCE(er.tenant_id, es.tenant_id) AS tenant_id,
  er.exam_schedule_id,
  er.student_id,
  er.marks_obtained,
  er.grade,
  er.remarks,
  er.is_absent,
  er.created_at
FROM exam_results er
LEFT JOIN exam_schedules es ON es.id = er.exam_schedule_id;

CREATE TABLE IF NOT EXISTS learning_outcomes (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  subject_id  UUID REFERENCES subjects(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  bloom_level VARCHAR(30),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS electives (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  subject_id       UUID REFERENCES subjects(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  max_students     INT DEFAULT 30,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 6. ATTENDANCE MENU (Student & Staff Attendance)
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE attendance_status AS ENUM ('present', 'absent', 'late', 'excused');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS student_attendance (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id        UUID REFERENCES students(id) ON DELETE CASCADE,
  class_offering_id UUID REFERENCES class_year_offerings(id) ON DELETE SET NULL,
  date              DATE NOT NULL,
  status            attendance_status DEFAULT 'present',
  marked_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  remarks           TEXT,
  subject_id        UUID REFERENCES subjects(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(student_id, date, subject_id)
);

CREATE TABLE IF NOT EXISTS staff_attendance (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  date         DATE NOT NULL,
  check_in     TIMESTAMPTZ,
  check_out    TIMESTAMPTZ,
  status       attendance_status DEFAULT 'present',
  biometric_id VARCHAR(50),
  remarks      TEXT,
  UNIQUE(staff_id, date)
);

CREATE TABLE IF NOT EXISTS student_leave_requests (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id       UUID REFERENCES students(id) ON DELETE CASCADE,
  from_date        DATE NOT NULL,
  to_date          DATE NOT NULL,
  reason           TEXT NOT NULL,
  status           VARCHAR(30) DEFAULT 'pending',
  rejection_reason TEXT,
  approved_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 7. HR & PAYROLL MENU (Staff Directory, Leaves, Salary & Payslips)
-- =============================================================================

CREATE TABLE IF NOT EXISTS staff (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  staff_id          VARCHAR(30) UNIQUE NOT NULL,
  first_name        VARCHAR(100),
  last_name         VARCHAR(100),
  email             VARCHAR(200),
  phone             VARCHAR(50),
  department        VARCHAR(100),
  designation       VARCHAR(100),
  qualification     VARCHAR(200),
  joining_date      DATE,
  employment_type   VARCHAR(30),
  salary            NUMERIC(12,2),
  salary_paise      BIGINT,
  bank_account      VARCHAR(50),
  bank_ifsc         VARCHAR(20),
  emergency_contact TEXT,
  status            VARCHAR(30) DEFAULT 'active',
  is_active         BOOLEAN DEFAULT TRUE,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS leave_types (
  id        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name      VARCHAR(100) NOT NULL,
  max_days  INT DEFAULT 0,
  is_paid   BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id      UUID REFERENCES staff(id) ON DELETE CASCADE,
  leave_type_id UUID REFERENCES leave_types(id) ON DELETE SET NULL,
  from_date     DATE NOT NULL,
  to_date       DATE NOT NULL,
  days          INT,
  reason        TEXT,
  status        VARCHAR(20) DEFAULT 'pending',
  approved_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_leave_balances (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id       UUID REFERENCES staff(id) ON DELETE CASCADE,
  leave_year     SMALLINT NOT NULL,
  leave_type     VARCHAR(50) NOT NULL,
  allocated_days NUMERIC(8,2) NOT NULL DEFAULT 12,
  used_days      NUMERIC(8,2) NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, staff_id, leave_year, leave_type)
);

CREATE TABLE IF NOT EXISTS staff_leave_requests (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id         UUID REFERENCES staff(id) ON DELETE CASCADE,
  leave_type       VARCHAR(50) NOT NULL,
  from_date        DATE NOT NULL,
  to_date          DATE NOT NULL,
  days_count       INT,
  reason           TEXT,
  status           VARCHAR(30) DEFAULT 'pending',
  rejection_reason TEXT,
  approved_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at      TIMESTAMPTZ,
  reviewed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at      TIMESTAMPTZ,
  review_comment   TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payroll_salary_components (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id            UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name                 VARCHAR(100) NOT NULL,
  type                 VARCHAR(30) NOT NULL,
  calculation_type     VARCHAR(30) NOT NULL,
  percentage_of        VARCHAR(50),
  default_amount_paise BIGINT DEFAULT 0,
  created_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_salary_structures (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id           UUID REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id            UUID REFERENCES staff(id) ON DELETE CASCADE,
  basic_salary_paise  BIGINT NOT NULL,
  components          JSONB DEFAULT '[]'::jsonb,
  bank_name           VARCHAR(100),
  bank_account_number VARCHAR(50),
  bank_ifsc           VARCHAR(30),
  pan_number          VARCHAR(30),
  effective_from      DATE DEFAULT CURRENT_DATE,
  updated_at          TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, staff_id)
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  month            SMALLINT NOT NULL,
  year             SMALLINT NOT NULL,
  title            VARCHAR(150),
  status           VARCHAR(30) DEFAULT 'draft',
  total_amount     NUMERIC(14,2),
  total_net_paise  BIGINT DEFAULT 0,
  processed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  processed_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, month, year)
);

CREATE TABLE IF NOT EXISTS payslips (
  id                     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id              UUID REFERENCES tenants(id) ON DELETE CASCADE,
  payroll_run_id         UUID REFERENCES payroll_runs(id) ON DELETE CASCADE,
  staff_id               UUID REFERENCES staff(id) ON DELETE CASCADE,
  payslip_number         VARCHAR(50),
  month                  SMALLINT,
  year                   SMALLINT,
  basic_salary           NUMERIC(12,2),
  basic_paise            BIGINT DEFAULT 0,
  gross_paise            BIGINT DEFAULT 0,
  total_deductions_paise BIGINT DEFAULT 0,
  net_paise              BIGINT DEFAULT 0,
  hra                    NUMERIC(12,2) DEFAULT 0,
  allowances             NUMERIC(12,2) DEFAULT 0,
  deductions             NUMERIC(12,2) DEFAULT 0,
  tax                    NUMERIC(12,2) DEFAULT 0,
  net_salary             NUMERIC(12,2),
  status                 VARCHAR(20) DEFAULT 'pending',
  paid_at                TIMESTAMPTZ,
  created_at             TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 8. FINANCE & ACCOUNTS MENU (Fee Structures, Invoices, Payments)
-- =============================================================================

CREATE TABLE IF NOT EXISTS fee_categories (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(100) NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fee_structures (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name             VARCHAR(200),
  class_id         UUID REFERENCES class_masters(id) ON DELETE CASCADE,
  class_master_id  UUID REFERENCES class_masters(id) ON DELETE CASCADE,
  academic_year    VARCHAR(50),
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  term_id          UUID REFERENCES terms(id) ON DELETE SET NULL,
  category_id      UUID REFERENCES fee_categories(id) ON DELETE CASCADE,
  amount           NUMERIC(12,2),
  amount_paise     BIGINT,
  frequency        VARCHAR(50) DEFAULT 'annually',
  due_date         DATE,
  late_fee_per_day NUMERIC(8,2) DEFAULT 0,
  is_active        BOOLEAN DEFAULT TRUE,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_fee_assignments (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id        UUID REFERENCES students(id) ON DELETE CASCADE,
  fee_structure_id  UUID REFERENCES fee_structures(id) ON DELETE CASCADE,
  amount_paise      BIGINT NOT NULL,
  discount_paise    BIGINT DEFAULT 0,
  due_date          DATE,
  status            VARCHAR(50) DEFAULT 'pending',
  notes             TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_number   VARCHAR(50) UNIQUE NOT NULL,
  student_id       UUID REFERENCES students(id) ON DELETE CASCADE,
  fee_structure_id UUID REFERENCES fee_structures(id) ON DELETE SET NULL,
  amount           NUMERIC(12,2) NOT NULL,
  discount         NUMERIC(12,2) DEFAULT 0,
  net_amount       NUMERIC(12,2) NOT NULL,
  amount_paid      NUMERIC(12,2) DEFAULT 0,
  balance          NUMERIC(12,2),
  status           VARCHAR(30) DEFAULT 'Not Paid',
  due_date         DATE,
  notes            TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_id      UUID REFERENCES invoices(id) ON DELETE CASCADE,
  student_id      UUID REFERENCES students(id) ON DELETE CASCADE,
  amount          NUMERIC(12,2) NOT NULL,
  payment_method  VARCHAR(30),
  transaction_ref VARCHAR(100),
  receipt_number  VARCHAR(50),
  payment_date    DATE DEFAULT CURRENT_DATE,
  recorded_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  notes           TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fee_payments (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             UUID REFERENCES tenants(id) ON DELETE CASCADE,
  assignment_id         UUID REFERENCES student_fee_assignments(id) ON DELETE CASCADE,
  receipt_number        VARCHAR(50) NOT NULL,
  amount_paise          BIGINT NOT NULL,
  payment_method        VARCHAR(50) NOT NULL,
  transaction_reference VARCHAR(100),
  payment_date          DATE DEFAULT CURRENT_DATE,
  received_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  notes                 TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scholarships (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id     UUID REFERENCES students(id) ON DELETE CASCADE,
  name           VARCHAR(200),
  discount_type  VARCHAR(20),
  discount_value NUMERIC(10,2),
  applied_at     DATE DEFAULT CURRENT_DATE,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 9. TRANSPORT MENU (Fleet, Routes, Stops & GPS)
-- =============================================================================

CREATE TABLE IF NOT EXISTS transport_vehicles (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_number VARCHAR(50) NOT NULL,
  vehicle_type   VARCHAR(50) DEFAULT 'bus',
  capacity       INT NOT NULL,
  driver_name    VARCHAR(100),
  driver_phone   VARCHAR(50),
  status         VARCHAR(30) DEFAULT 'active',
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transport_routes (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  route_name     VARCHAR(100) NOT NULL,
  start_location VARCHAR(200),
  end_location   VARCHAR(200),
  vehicle_id     UUID REFERENCES transport_vehicles(id) ON DELETE SET NULL,
  monthly_fee    NUMERIC(10,2) DEFAULT 0,
  is_active      BOOLEAN DEFAULT TRUE,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transport_stops (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  route_id     UUID REFERENCES transport_routes(id) ON DELETE CASCADE,
  stop_name    VARCHAR(200) NOT NULL,
  stop_order   INT DEFAULT 1,
  pickup_time  TIME,
  dropoff_time TIME,
  latitude     NUMERIC(10,7),
  longitude    NUMERIC(10,7),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_transport_assignments (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id UUID REFERENCES students(id) ON DELETE CASCADE,
  route_id   UUID REFERENCES transport_routes(id) ON DELETE CASCADE,
  stop_id    UUID REFERENCES transport_stops(id) ON DELETE CASCADE,
  start_date DATE DEFAULT CURRENT_DATE,
  end_date   DATE,
  status     VARCHAR(30) DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(student_id, route_id)
);

-- Backward-compatible simple transport tables
CREATE TABLE IF NOT EXISTS vehicles (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_number   VARCHAR(30) NOT NULL,
  vehicle_type     VARCHAR(30) DEFAULT 'bus',
  capacity         INT,
  driver_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  model            VARCHAR(100),
  make_year        SMALLINT,
  insurance_expiry DATE,
  fitness_expiry   DATE,
  gps_device_id    VARCHAR(100),
  status           VARCHAR(20) DEFAULT 'active',
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS routes (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  route_name  VARCHAR(100) NOT NULL,
  vehicle_id  UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  start_point VARCHAR(200),
  end_point   VARCHAR(200),
  distance_km NUMERIC(8,2),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS route_stops (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  route_id    UUID REFERENCES routes(id) ON DELETE CASCADE,
  stop_name   VARCHAR(200) NOT NULL,
  stop_order  INT,
  pickup_time TIME,
  drop_time   TIME,
  latitude    NUMERIC(10,7),
  longitude   NUMERIC(10,7)
);

CREATE TABLE IF NOT EXISTS student_transport (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id       UUID REFERENCES students(id) ON DELETE CASCADE,
  route_id         UUID REFERENCES routes(id) ON DELETE CASCADE,
  stop_id          UUID REFERENCES route_stops(id) ON DELETE CASCADE,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE CASCADE,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(student_id, academic_year_id)
);

CREATE TABLE IF NOT EXISTS vehicle_trips (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_id   UUID REFERENCES vehicles(id) ON DELETE CASCADE,
  route_id     UUID REFERENCES routes(id) ON DELETE CASCADE,
  trip_date    DATE DEFAULT CURRENT_DATE,
  trip_type    VARCHAR(20),
  departure_at TIMESTAMPTZ,
  arrival_at   TIMESTAMPTZ,
  status       VARCHAR(20) DEFAULT 'scheduled',
  delay_mins   INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS maintenance_alerts (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_id  UUID REFERENCES vehicles(id) ON DELETE CASCADE,
  alert_type  VARCHAR(50),
  description TEXT,
  due_date    DATE,
  resolved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 10. OPERATIONS & FACILITIES: LIBRARY MENU
-- =============================================================================

CREATE TABLE IF NOT EXISTS library_books (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  title            VARCHAR(300) NOT NULL,
  author           VARCHAR(200),
  isbn             VARCHAR(50),
  category         VARCHAR(100),
  publisher        VARCHAR(200),
  publication_year SMALLINT,
  edition          VARCHAR(50),
  language         VARCHAR(50) DEFAULT 'English',
  description      TEXT,
  status           VARCHAR(30) DEFAULT 'active',
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_book_copies (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  book_id          UUID REFERENCES library_books(id) ON DELETE CASCADE,
  barcode          VARCHAR(100) UNIQUE NOT NULL,
  acquisition_date DATE DEFAULT CURRENT_DATE,
  purchase_price   NUMERIC(10,2),
  condition_notes  TEXT,
  status           VARCHAR(30) DEFAULT 'available',
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_loans (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  copy_id     UUID REFERENCES library_book_copies(id) ON DELETE CASCADE,
  student_id  UUID REFERENCES students(id) ON DELETE CASCADE,
  issue_date  DATE DEFAULT CURRENT_DATE,
  due_date    DATE NOT NULL,
  return_date DATE,
  status      VARCHAR(30) DEFAULT 'issued',
  fine_amount NUMERIC(8,2) DEFAULT 0,
  fine_paid   BOOLEAN DEFAULT FALSE,
  remarks     TEXT,
  issued_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_reservations (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  book_id     UUID REFERENCES library_books(id) ON DELETE CASCADE,
  student_id  UUID REFERENCES students(id) ON DELETE CASCADE,
  status      VARCHAR(30) DEFAULT 'queued',
  reserved_at TIMESTAMPTZ DEFAULT NOW(),
  ready_at    TIMESTAMPTZ,
  expires_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_fine_payments (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             UUID REFERENCES tenants(id) ON DELETE CASCADE,
  loan_id               UUID REFERENCES library_loans(id) ON DELETE CASCADE,
  amount                NUMERIC(8,2) NOT NULL,
  payment_method        VARCHAR(50) DEFAULT 'cash',
  transaction_reference VARCHAR(100),
  remarks               TEXT,
  received_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_settings (
  tenant_id         UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  max_active_loans  INT DEFAULT 3,
  max_renewals      INT DEFAULT 2,
  loan_period_days  INT DEFAULT 14,
  fine_per_day      NUMERIC(8,2) DEFAULT 2.00,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS books (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  title        VARCHAR(300) NOT NULL,
  author       VARCHAR(200),
  isbn         VARCHAR(30),
  publisher    VARCHAR(200),
  edition      VARCHAR(50),
  category     VARCHAR(100),
  subject_id   UUID REFERENCES subjects(id) ON DELETE SET NULL,
  total_copies INT DEFAULT 1,
  available    INT DEFAULT 1,
  location     VARCHAR(100),
  added_at     DATE DEFAULT CURRENT_DATE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS book_issues (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  book_id     UUID REFERENCES books(id) ON DELETE CASCADE,
  borrower_id UUID REFERENCES users(id) ON DELETE CASCADE,
  issue_date  DATE DEFAULT CURRENT_DATE,
  due_date    DATE,
  return_date DATE,
  fine_amount NUMERIC(8,2) DEFAULT 0,
  fine_paid   BOOLEAN DEFAULT FALSE,
  status      VARCHAR(20) DEFAULT 'issued',
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 11. OPERATIONS & FACILITIES: INVENTORY & PURCHASE ORDERS MENU
-- =============================================================================

CREATE TABLE IF NOT EXISTS inventory_categories (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(100) NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_suppliers (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name           VARCHAR(200) NOT NULL,
  contact_person VARCHAR(100),
  phone          VARCHAR(20),
  email          VARCHAR(150),
  address        TEXT,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  category_id  UUID REFERENCES inventory_categories(id) ON DELETE SET NULL,
  name         VARCHAR(200) NOT NULL,
  sku          VARCHAR(50),
  unit         VARCHAR(20) DEFAULT 'pieces',
  unit_price   NUMERIC(10,2) DEFAULT 0,
  quantity     INT DEFAULT 0,
  min_quantity INT DEFAULT 5,
  location     VARCHAR(100),
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_stock_movements (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE,
  item_id     UUID REFERENCES inventory_items(id) ON DELETE CASCADE,
  type        VARCHAR(20) NOT NULL,
  quantity    INT NOT NULL,
  unit_price  NUMERIC(10,2),
  reference   VARCHAR(100),
  notes       TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  po_number     VARCHAR(50) UNIQUE NOT NULL,
  supplier_id   UUID REFERENCES inventory_suppliers(id) ON DELETE SET NULL,
  status        VARCHAR(30) DEFAULT 'draft',
  total_amount  NUMERIC(12,2) DEFAULT 0,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  expected_date DATE,
  received_date DATE,
  notes         TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  po_id       UUID REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id     UUID REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity    INT NOT NULL,
  unit_price  NUMERIC(10,2) NOT NULL,
  total_price NUMERIC(12,2) NOT NULL
);

-- =============================================================================
-- 12. OPERATIONS & FACILITIES: HOSTEL MENU
-- =============================================================================

CREATE TABLE IF NOT EXISTS hostels (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name         VARCHAR(100) NOT NULL,
  hostel_type  VARCHAR(20) DEFAULT 'boys',
  address      TEXT,
  warden_name  VARCHAR(100),
  warden_phone VARCHAR(50),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hostel_blocks (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name       VARCHAR(100) NOT NULL,
  gender     VARCHAR(10),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hostel_rooms (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  hostel_id    UUID REFERENCES hostels(id) ON DELETE CASCADE,
  block_id     UUID REFERENCES hostel_blocks(id) ON DELETE CASCADE,
  room_number  VARCHAR(20) NOT NULL,
  capacity     INT DEFAULT 2,
  room_type    VARCHAR(30) DEFAULT 'double',
  floor        INT DEFAULT 0,
  floor_number INT DEFAULT 0,
  monthly_fee  NUMERIC(10,2) DEFAULT 0,
  status       VARCHAR(20) DEFAULT 'available'
);

CREATE TABLE IF NOT EXISTS hostel_allocations (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  hostel_id        UUID REFERENCES hostels(id) ON DELETE SET NULL,
  room_id          UUID REFERENCES hostel_rooms(id) ON DELETE CASCADE,
  student_id       UUID REFERENCES students(id) ON DELETE CASCADE,
  bed_number       VARCHAR(20),
  allocated_on     DATE DEFAULT CURRENT_DATE,
  check_in         DATE DEFAULT CURRENT_DATE,
  check_out        DATE,
  monthly_fee      NUMERIC(10,2) DEFAULT 0,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  remarks          TEXT,
  status           VARCHAR(20) DEFAULT 'active',
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(student_id, room_id)
);

CREATE TABLE IF NOT EXISTS hostel_attendance (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  allocation_id   UUID REFERENCES hostel_allocations(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  session         VARCHAR(20) NOT NULL DEFAULT 'night',
  status          VARCHAR(20) NOT NULL DEFAULT 'present',
  remarks         TEXT,
  marked_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, allocation_id, attendance_date, session)
);

CREATE TABLE IF NOT EXISTS hostel_fee_invoices (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  allocation_id UUID REFERENCES hostel_allocations(id) ON DELETE CASCADE,
  billing_month VARCHAR(7) NOT NULL,
  amount_due    NUMERIC(10,2) NOT NULL,
  due_date      DATE NOT NULL,
  status        VARCHAR(30) DEFAULT 'pending',
  remarks       TEXT,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hostel_fee_payments (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             UUID REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_id            UUID REFERENCES hostel_fee_invoices(id) ON DELETE CASCADE,
  amount_paid           NUMERIC(10,2) NOT NULL,
  payment_date          DATE DEFAULT CURRENT_DATE,
  payment_method        VARCHAR(50) NOT NULL,
  transaction_reference VARCHAR(100),
  remarks               TEXT,
  received_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hostel_incidents (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  block_id      UUID REFERENCES hostel_blocks(id) ON DELETE SET NULL,
  room_id       UUID REFERENCES hostel_rooms(id) ON DELETE SET NULL,
  reported_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  incident_type VARCHAR(50),
  description   TEXT NOT NULL,
  severity      VARCHAR(20) DEFAULT 'medium',
  status        VARCHAR(20) DEFAULT 'open',
  resolved_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hostel_visitors (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id   UUID REFERENCES students(id) ON DELETE CASCADE,
  visitor_name VARCHAR(200),
  relation     VARCHAR(50),
  phone        VARCHAR(20),
  visit_date   DATE DEFAULT CURRENT_DATE,
  check_in     TIMESTAMPTZ,
  check_out    TIMESTAMPTZ,
  purpose      TEXT
);

-- =============================================================================
-- 13. COMMUNICATION MENU (Omnichannel Hub, Noticeboard, Messages)
-- =============================================================================

CREATE TABLE IF NOT EXISTS notices (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  title          VARCHAR(300) NOT NULL,
  content        TEXT NOT NULL,
  target_roles   user_role[],
  published_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  publish_date   DATE DEFAULT CURRENT_DATE,
  expiry_date    DATE,
  is_pinned      BOOLEAN DEFAULT FALSE,
  attachment_url TEXT,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  sender_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  recipient_id  UUID REFERENCES users(id) ON DELETE CASCADE,
  subject       VARCHAR(300),
  body          TEXT NOT NULL,
  is_read       BOOLEAN DEFAULT FALSE,
  parent_msg_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  title      VARCHAR(200),
  body       TEXT,
  type       VARCHAR(30),
  is_read    BOOLEAN DEFAULT FALSE,
  action_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sms_logs (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  phone        VARCHAR(20),
  message      TEXT,
  status       VARCHAR(20),
  provider_ref VARCHAR(100),
  sent_at      TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 14. CERTIFICATES MENU (Certificate Generator)
-- =============================================================================

CREATE TABLE IF NOT EXISTS certificate_templates (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name             VARCHAR(200) NOT NULL,
  certificate_type VARCHAR(50) NOT NULL,
  description      TEXT,
  template_content TEXT NOT NULL,
  placeholders     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_certificates (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          UUID REFERENCES tenants(id) ON DELETE CASCADE,
  student_id         UUID REFERENCES students(id) ON DELETE CASCADE,
  template_id        UUID REFERENCES certificate_templates(id) ON DELETE SET NULL,
  certificate_type   VARCHAR(50) NOT NULL,
  certificate_number VARCHAR(100) NOT NULL,
  issue_date         DATE NOT NULL DEFAULT CURRENT_DATE,
  academic_year      VARCHAR(50),
  file_storage_key   VARCHAR(500) NOT NULL,
  file_name          VARCHAR(255) NOT NULL,
  generation_status  VARCHAR(30) NOT NULL DEFAULT 'completed',
  generated_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  metadata           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, certificate_number)
);

-- =============================================================================
-- 15. LMS MENU (Courses, Lessons, Materials, Live Classes & Assessments)
-- =============================================================================

CREATE TABLE IF NOT EXISTS lms_courses (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  title           VARCHAR(200) NOT NULL,
  course_code     VARCHAR(50),
  description     TEXT,
  subject_id      UUID REFERENCES subjects(id),
  class_master_id UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  teacher_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  academic_term   TEXT,
  status          VARCHAR(20) DEFAULT 'published',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_lessons (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE,
  course_id     UUID REFERENCES lms_courses(id) ON DELETE CASCADE,
  title         VARCHAR(200) NOT NULL,
  content       TEXT,
  lesson_order  INT DEFAULT 1,
  lesson_number INT DEFAULT 1,
  duration_mins INT DEFAULT 45,
  video_url     TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_materials (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID REFERENCES tenants(id) ON DELETE CASCADE,
  course_id  UUID REFERENCES lms_courses(id) ON DELETE CASCADE,
  lesson_id  UUID REFERENCES lms_lessons(id) ON DELETE SET NULL,
  title      VARCHAR(200) NOT NULL,
  file_url   TEXT NOT NULL,
  file_type  VARCHAR(50),
  file_size  BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_assignments (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  course_id      UUID REFERENCES lms_courses(id) ON DELETE CASCADE,
  title          VARCHAR(200) NOT NULL,
  description    TEXT,
  due_date       TIMESTAMPTZ,
  max_marks      NUMERIC(6,2) DEFAULT 100,
  attachment_url TEXT,
  status         VARCHAR(30) NOT NULL DEFAULT 'published' CONSTRAINT lms_assignments_status_check CHECK (status IN ('draft', 'published', 'closed')),
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_submissions (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  assignment_id   UUID REFERENCES lms_assignments(id) ON DELETE CASCADE,
  student_id      UUID REFERENCES students(id) ON DELETE CASCADE,
  submission_text TEXT,
  attachment_url  TEXT,
  status          VARCHAR(30) NOT NULL DEFAULT 'submitted' CONSTRAINT lms_submissions_status_check CHECK (status IN ('submitted', 'late', 'resubmitted', 'graded')),
  marks_obtained  NUMERIC(6,2),
  feedback        TEXT,
  submitted_at    TIMESTAMPTZ DEFAULT NOW(),
  graded_at       TIMESTAMPTZ,
  UNIQUE(tenant_id, assignment_id, student_id)
);

CREATE TABLE IF NOT EXISTS lms_live_classes (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  course_id       UUID REFERENCES lms_courses(id) ON DELETE CASCADE,
  title           VARCHAR(200) NOT NULL,
  meeting_url     TEXT,
  meeting_id      VARCHAR(100),
  passcode        VARCHAR(50),
  teacher_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  scheduled_start TIMESTAMPTZ NOT NULL,
  scheduled_end   TIMESTAMPTZ,
  status          VARCHAR(20) DEFAULT 'scheduled',
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_assessments (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  course_id       UUID REFERENCES lms_courses(id) ON DELETE CASCADE,
  title           VARCHAR(200) NOT NULL,
  description     TEXT,
  teacher_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  total_marks     NUMERIC(6,2) DEFAULT 100,
  passing_marks   NUMERIC(6,2) DEFAULT 40,
  due_date        TIMESTAMPTZ,
  time_limit_mins INT DEFAULT 60,
  questions       JSONB DEFAULT '[]'::jsonb,
  status          VARCHAR(20) DEFAULT 'published',
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_assessment_submissions (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  assessment_id  UUID REFERENCES lms_assessments(id) ON DELETE CASCADE,
  student_id     UUID REFERENCES students(id) ON DELETE CASCADE,
  answers        JSONB DEFAULT '{}'::jsonb,
  marks_obtained NUMERIC(6,2),
  feedback       TEXT,
  status         VARCHAR(20) DEFAULT 'submitted',
  submitted_at   TIMESTAMPTZ DEFAULT NOW(),
  graded_at      TIMESTAMPTZ
);

-- =============================================================================
-- 16. INDEXES FOR HIGH-PERFORMANCE QUERYING
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant ON audit_logs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_academic_years_tenant ON academic_years(tenant_id);
CREATE INDEX IF NOT EXISTS idx_students_tenant ON students(tenant_id);
CREATE INDEX IF NOT EXISTS idx_student_enrollments_year ON student_enrollments(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_timetable_class ON timetable_slots(class_offering_id);
CREATE INDEX IF NOT EXISTS idx_exam_schedules_exam ON exam_schedules(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_student ON exam_results(student_id);
CREATE INDEX IF NOT EXISTS idx_student_attendance_date ON student_attendance(date);
CREATE INDEX IF NOT EXISTS idx_invoices_student ON invoices(student_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_fee_payments_assignment ON fee_payments(assignment_id);
CREATE INDEX IF NOT EXISTS idx_transport_routes_tenant ON transport_routes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_library_books_tenant ON library_books(tenant_id);
CREATE INDEX IF NOT EXISTS idx_library_book_copies_book ON library_book_copies(book_id);
CREATE INDEX IF NOT EXISTS idx_library_loans_student ON library_loans(student_id);
CREATE INDEX IF NOT EXISTS idx_hostel_allocations_student ON hostel_allocations(student_id);
CREATE INDEX IF NOT EXISTS idx_hostel_attendance_date ON hostel_attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_lms_courses_tenant ON lms_courses(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lms_assignments_tenant_status ON lms_assignments(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_lms_assignments_course ON lms_assignments(course_id);
CREATE INDEX IF NOT EXISTS idx_lms_submissions_assignment ON lms_submissions(assignment_id);
CREATE INDEX IF NOT EXISTS idx_lms_lessons_course ON lms_lessons(course_id);
CREATE INDEX IF NOT EXISTS idx_notices_tenant ON notices(tenant_id);

-- =============================================================================
-- 17. BASELINE SEED DATA (Demo School Tenant & Admin Accounts)
-- =============================================================================

INSERT INTO tenants (
  id, name, slug, school_code, school_name, primary_color, timezone, currency, currency_symbol, locale
)
VALUES (
  'a0000000-0000-0000-0000-000000000001',
  'Smart School ERP Demo',
  'demo',
  'DEMO',
  'Smart School ERP Demo',
  '#f59e0b',
  'Asia/Kolkata',
  'INR',
  '₹',
  'en-IN'
)
ON CONFLICT (school_code) DO UPDATE
SET school_name   = EXCLUDED.school_name,
    name          = EXCLUDED.name,
    slug          = EXCLUDED.slug,
    primary_color = EXCLUDED.primary_color;

-- Super Admin: super@schoolerp.com / Admin@123
INSERT INTO users (tenant_id, full_name, email, password_hash, role, first_name, last_name, is_active, is_email_verified)
SELECT id, 'Super Admin', 'super@schoolerp.com',
  '$2a$12$RmJoUj8ZTlQEBbJSqU4XmeDHQ7nV2xGpAXI8o1H6vqYIvCHvV0e1.',
  'super_admin', 'Super', 'Admin', TRUE, TRUE
FROM tenants WHERE school_code = 'DEMO'
ON CONFLICT (tenant_id, email) DO UPDATE
SET full_name = EXCLUDED.full_name,
    is_active = TRUE;

-- School Admin: admin@demo.schoolerp.com / Admin@123
INSERT INTO users (tenant_id, full_name, email, password_hash, role, first_name, last_name, is_active, is_email_verified)
SELECT id, 'School Admin', 'admin@demo.schoolerp.com',
  '$2a$12$RmJoUj8ZTlQEBbJSqU4XmeDHQ7nV2xGpAXI8o1H6vqYIvCHvV0e1.',
  'school_admin', 'School', 'Admin', TRUE, TRUE
FROM tenants WHERE school_code = 'DEMO'
ON CONFLICT (tenant_id, email) DO UPDATE
SET full_name = EXCLUDED.full_name,
    is_active = TRUE;

-- Default Current Academic Year
INSERT INTO academic_years (tenant_id, name, start_date, end_date, is_current, status)
SELECT id, '2026-27', '2026-04-01', '2027-03-31', TRUE, 'Active'
FROM tenants WHERE school_code = 'DEMO'
ON CONFLICT DO NOTHING;
