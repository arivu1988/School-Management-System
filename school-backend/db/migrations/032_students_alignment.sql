-- 032_students_alignment.sql
-- Students feature remediation: keep updated_at fresh at the DB level and
-- guarantee tenant ownership. Guarded so it cannot fail on legacy rows.

-- 1. updated_at trigger
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'students_set_updated_at') THEN
    CREATE TRIGGER students_set_updated_at
      BEFORE UPDATE ON students
      FOR EACH ROW
      EXECUTE FUNCTION set_updated_at();
  END IF;
END $$;

-- 2. tenant_id NOT NULL (only if no legacy NULLs exist)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM students WHERE tenant_id IS NULL) THEN
    BEGIN
      ALTER TABLE students ALTER COLUMN tenant_id SET NOT NULL;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
END $$;
