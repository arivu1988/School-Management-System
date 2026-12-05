ALTER TABLE admission_applications
  ADD COLUMN IF NOT EXISTS previous_grade VARCHAR(100),
  ADD COLUMN IF NOT EXISTS documents_submitted JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS review_notes TEXT,
  ADD COLUMN IF NOT EXISTS decision_remarks TEXT,
  ADD COLUMN IF NOT EXISTS interview_notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source VARCHAR(50),
  ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confirmation_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS submission_key VARCHAR(110),
  ADD COLUMN IF NOT EXISTS legacy_id UUID;

CREATE SEQUENCE IF NOT EXISTS admission_application_number_seq;
CREATE INDEX IF NOT EXISTS admission_applications_tenant_status_idx
  ON admission_applications (tenant_id, status);
CREATE INDEX IF NOT EXISTS admission_applications_tenant_created_idx
  ON admission_applications (tenant_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS admission_applications_legacy_idx
  ON admission_applications (legacy_id);
CREATE UNIQUE INDEX IF NOT EXISTS admission_applications_submission_idx
  ON admission_applications (tenant_id, submission_key);

INSERT INTO admission_applications (
  legacy_id, tenant_id, application_number, first_name, last_name, date_of_birth,
  gender, class_id, applying_class_name, academic_year_id, academic_year,
  parent_name, parent_phone, parent_email, previous_school, address, status,
  application_date, interview_date, notes, assigned_to, admitted_student_id, created_at, updated_at
)
SELECT a.id, a.tenant_id, 'ADM-L-' || a.id, left(split_part(trim(a.applicant_name), ' ', 1), 100),
       left(trim(substr(trim(a.applicant_name), length(split_part(trim(a.applicant_name), ' ', 1)) + 1)), 100),
       a.date_of_birth, a.gender, cm.id, cm.name, ay.id, ay.name,
       a.parent_name, a.parent_phone, a.parent_email, a.previous_school, a.address,
       CASE WHEN st.id IS NOT NULL THEN 'enrolled'
            WHEN a.status::text = 'accepted' THEN 'approved'
            WHEN a.status::text = 'applied' THEN 'submitted'
            ELSE coalesce(a.status::text, 'inquiry') END,
       a.application_date, a.interview_date, a.notes, u.id, st.id, a.created_at, a.updated_at
FROM admissions a
LEFT JOIN class_masters cm ON cm.id = a.applying_for_class AND cm.tenant_id = a.tenant_id
LEFT JOIN academic_years ay ON ay.id = a.academic_year_id AND ay.tenant_id = a.tenant_id
LEFT JOIN users u ON u.id = a.assigned_to AND u.tenant_id = a.tenant_id
LEFT JOIN students st ON st.id = a.converted_to AND st.tenant_id = a.tenant_id
WHERE a.tenant_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM admission_applications existing WHERE existing.admitted_student_id = st.id)
ON CONFLICT DO NOTHING;

UPDATE admission_applications SET status = CASE status
  WHEN 'applied' THEN 'submitted' WHEN 'screened' THEN 'under_review'
  WHEN 'interview' THEN 'interview_scheduled' WHEN 'accepted' THEN 'approved'
  WHEN 'offered' THEN 'approved' ELSE 'submitted' END
WHERE status IS NULL OR status NOT IN ('inquiry', 'submitted', 'under_review', 'shortlisted',
  'interview_scheduled', 'approved', 'enrolled', 'rejected', 'withdrawn', 'waitlisted');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'admission_applications'::regclass
    AND conname = 'admission_applications_status_check') THEN
    ALTER TABLE admission_applications ADD CONSTRAINT admission_applications_status_check
      CHECK (status IS NOT NULL AND status IN ('inquiry', 'submitted', 'under_review', 'shortlisted',
        'interview_scheduled', 'approved', 'enrolled', 'rejected', 'withdrawn', 'waitlisted'));
  END IF;
END $$;

CREATE OR REPLACE TRIGGER admission_applications_set_updated_at
  BEFORE UPDATE ON admission_applications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS admission_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  application_id UUID NOT NULL REFERENCES admission_applications(id) ON DELETE CASCADE,
  kind VARCHAR(30) NOT NULL CHECK (kind IN ('birthCert', 'idProof', 'reportCard')),
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(50) NOT NULL,
  content BYTEA NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, kind)
);

CREATE TABLE IF NOT EXISTS admission_offers (
  application_id UUID PRIMARY KEY REFERENCES admission_applications(id) ON DELETE CASCADE,
  reference VARCHAR(60) UNIQUE NOT NULL,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);

-- Also available on installations bootstrapped only from the numbered migrations.
CREATE TABLE IF NOT EXISTS student_fee_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_structure_id UUID NOT NULL REFERENCES fee_structures(id) ON DELETE CASCADE,
  amount_paise BIGINT NOT NULL,
  discount_paise BIGINT DEFAULT 0,
  due_date DATE,
  status VARCHAR(50) DEFAULT 'active',
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS fee_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  assignment_id UUID REFERENCES student_fee_assignments(id) ON DELETE CASCADE,
  receipt_number VARCHAR(50) NOT NULL,
  amount_paise BIGINT NOT NULL,
  payment_method VARCHAR(50) NOT NULL,
  transaction_reference VARCHAR(100),
  payment_date DATE DEFAULT CURRENT_DATE,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_payments_assignment ON fee_payments (assignment_id);

ALTER TABLE fee_categories
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE fee_structures ADD COLUMN IF NOT EXISTS frequency VARCHAR(50) DEFAULT 'annual';
