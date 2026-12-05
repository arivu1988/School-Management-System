-- 034_parent_guardian_hardening.sql
-- Parent / Guardian Management hardening.
-- Closes gaps recorded in test_scenarios_each_menu/parent_guardian_management_test_scenarios.md
-- Idempotent; safe to re-run.

-- ---------------------------------------------------------------------------
-- parents.updated_at + trigger
-- ---------------------------------------------------------------------------
ALTER TABLE parents ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'parents_set_updated_at') THEN
    CREATE TRIGGER parents_set_updated_at
      BEFORE UPDATE ON parents
      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- student_parents: billing flag, tenant, NOT NULL, no NULL primary
-- ---------------------------------------------------------------------------
ALTER TABLE student_parents ADD COLUMN IF NOT EXISTS is_billing BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE student_parents ADD COLUMN IF NOT EXISTS tenant_id UUID;

-- backfill tenant from student
UPDATE student_parents sp
   SET tenant_id = s.tenant_id
  FROM students s
 WHERE s.id = sp.student_id
   AND sp.tenant_id IS NULL;

-- drop any orphaned/cross-tenant leftovers
DELETE FROM student_parents WHERE tenant_id IS NULL;

-- normalize NULL is_primary
UPDATE student_parents SET is_primary = FALSE WHERE is_primary IS NULL;

DO $$
BEGIN
  ALTER TABLE student_parents ALTER COLUMN is_primary SET NOT NULL;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE student_parents ALTER COLUMN tenant_id SET NOT NULL;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_parents_tenant_id_fkey'
  ) THEN
    ALTER TABLE student_parents
      ADD CONSTRAINT student_parents_tenant_id_fkey
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
  END IF;
END $$;

-- demote duplicate primaries before adding uniqueness
UPDATE student_parents sp
   SET is_primary = FALSE
 WHERE sp.is_primary
   AND EXISTS (
     SELECT 1 FROM student_parents x
      WHERE x.student_id = sp.student_id
        AND x.is_primary
        AND x.parent_id < sp.parent_id
   );

-- at most one primary per student
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_parents_one_primary
  ON student_parents (student_id) WHERE is_primary;

CREATE INDEX IF NOT EXISTS idx_student_parents_tenant ON student_parents (tenant_id);
CREATE INDEX IF NOT EXISTS idx_student_parents_parent ON student_parents (parent_id);

-- ---------------------------------------------------------------------------
-- parents NOT NULL tenant (guarded; matches app contract)
-- ---------------------------------------------------------------------------
DELETE FROM parents WHERE tenant_id IS NULL;

DO $$
BEGIN
  ALTER TABLE parents ALTER COLUMN tenant_id SET NOT NULL;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- admission_applications: columns referenced by enroll flow
-- ---------------------------------------------------------------------------
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS admitted_student_id UUID;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS reviewed_by UUID;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE admission_applications ADD COLUMN IF NOT EXISTS decision_date TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'admission_applications')
     AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'students')
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admission_applications_admitted_student_id_fkey') THEN
    ALTER TABLE admission_applications
      ADD CONSTRAINT admission_applications_admitted_student_id_fkey
      FOREIGN KEY (admitted_student_id) REFERENCES students(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admission_applications_reviewed_by_fkey') THEN
    ALTER TABLE admission_applications
      ADD CONSTRAINT admission_applications_reviewed_by_fkey
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;
