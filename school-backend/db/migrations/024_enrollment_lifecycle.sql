-- db/migrations/024_enrollment_lifecycle.sql
-- Adds lifecycle fields and integrity constraints to student_enrollments.

ALTER TABLE student_enrollments
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'Active';

ALTER TABLE student_enrollments
  ADD COLUMN IF NOT EXISTS enroll_date DATE NOT NULL DEFAULT CURRENT_DATE;

ALTER TABLE student_enrollments
  ADD COLUMN IF NOT EXISTS exit_date DATE;

ALTER TABLE student_enrollments
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Backfill enroll_date from the legacy enrolled_at timestamp.
UPDATE student_enrollments
SET enroll_date = enrolled_at::date
WHERE enrolled_at IS NOT NULL
  AND (enroll_date IS NULL OR enroll_date = CURRENT_DATE);

-- Constrain status values.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_enrollments_status_check'
  ) THEN
    ALTER TABLE student_enrollments
      ADD CONSTRAINT student_enrollments_status_check
      CHECK (status IN ('Active', 'Promoted', 'Retained', 'Graduated', 'TransferredOut', 'Withdrawn'));
  END IF;
END $$;

-- exit_date must not precede enroll_date.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_enrollments_exit_date_check'
  ) THEN
    ALTER TABLE student_enrollments
      ADD CONSTRAINT student_enrollments_exit_date_check
      CHECK (exit_date IS NULL OR exit_date >= enroll_date);
  END IF;
END $$;

-- Roll-number uniqueness is per (year, section). Section is derived through
-- class_year_offerings / students, so it is enforced in the API rather than by
-- a table-level unique index.
CREATE INDEX IF NOT EXISTS idx_student_enrollments_roll
  ON student_enrollments (tenant_id, academic_year_id, roll_number);

CREATE INDEX IF NOT EXISTS idx_student_enrollments_tenant_year
  ON student_enrollments (tenant_id, academic_year_id);

CREATE INDEX IF NOT EXISTS idx_student_enrollments_tenant_status
  ON student_enrollments (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_student_enrollments_offering
  ON student_enrollments (tenant_id, class_offering_id);
