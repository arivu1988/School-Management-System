CREATE TABLE IF NOT EXISTS lms_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  due_date TIMESTAMPTZ,
  max_marks NUMERIC(6,2) DEFAULT 100,
  attachment_url TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'published',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lms_submissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL REFERENCES lms_assignments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  submission_text TEXT,
  attachment_url TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'submitted',
  marks_obtained NUMERIC(6,2),
  feedback TEXT,
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  graded_at TIMESTAMPTZ,
  UNIQUE (tenant_id, assignment_id, student_id)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'lms_assignments'::regclass AND conname = 'lms_assignments_status_check') THEN
    ALTER TABLE lms_assignments ADD CONSTRAINT lms_assignments_status_check
      CHECK (status IN ('draft', 'published', 'closed')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'lms_submissions'::regclass AND conname = 'lms_submissions_status_check') THEN
    ALTER TABLE lms_submissions ADD CONSTRAINT lms_submissions_status_check
      CHECK (status IN ('submitted', 'late', 'resubmitted', 'graded')) NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_lms_assignments_tenant_status ON lms_assignments (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_lms_assignments_course ON lms_assignments (course_id);
CREATE INDEX IF NOT EXISTS idx_lms_submissions_assignment ON lms_submissions (assignment_id);

-- The course API has historically accepted a term label.
ALTER TABLE lms_courses ADD COLUMN IF NOT EXISTS academic_term TEXT;

-- Older full-schema installs silently cleared a course's subject on deletion.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'lms_courses'::regclass
             AND conname = 'lms_courses_subject_id_fkey' AND confdeltype = 'n') THEN
    ALTER TABLE lms_courses DROP CONSTRAINT lms_courses_subject_id_fkey;
    ALTER TABLE lms_courses ADD CONSTRAINT lms_courses_subject_id_fkey
      FOREIGN KEY (subject_id) REFERENCES subjects(id);
  END IF;
END $$;
