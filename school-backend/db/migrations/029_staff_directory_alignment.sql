-- db/migrations/029_staff_directory_alignment.sql
-- Aligns the `staff` table with the Staff Directory API contract and adds
-- integrity constraints/indexes. Safe to re-run; NOTICEs are suppressed for
-- the session so repeat runs stay quiet.
--
-- NOTE: this file intentionally avoids DO blocks and top-level IF statements
-- so it can be executed by any SQL client (pgAdmin, DBeaver, psql, node-pg).

SET client_min_messages = warning;

-- ---------------------------------------------------------------------------
-- 1. Add and backfill employee_number (hr.js/staffRouter.js read/write it)
-- ---------------------------------------------------------------------------
ALTER TABLE staff ADD COLUMN IF NOT EXISTS employee_number VARCHAR(50);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS salary_paise BIGINT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'active';
ALTER TABLE staff ADD COLUMN IF NOT EXISTS email VARCHAR(200);

UPDATE staff
SET employee_number = staff_id
WHERE employee_number IS NULL OR btrim(employee_number) = '';

ALTER TABLE staff ALTER COLUMN employee_number SET NOT NULL;

-- Keep salary and salary_paise consistent when only paise is present.
UPDATE staff
SET salary = salary_paise / 100.0
WHERE salary IS NULL AND salary_paise IS NOT NULL;

-- Normalize legacy/invalid status values before adding the CHECK constraint.
UPDATE staff
SET status = 'active'
WHERE status IS NULL OR status NOT IN ('active', 'inactive', 'on_leave', 'terminated');

UPDATE staff SET is_active = (status IN ('active', 'on_leave'));

ALTER TABLE staff ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE staff ALTER COLUMN status SET NOT NULL;
ALTER TABLE staff ALTER COLUMN is_active SET NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Identifier generation: fill staff_id / employee_number on insert
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_staff_identifiers()
RETURNS TRIGGER AS $$
BEGIN
  NEW.employee_number := COALESCE(
    NULLIF(btrim(NEW.employee_number), ''),
    NULLIF(btrim(NEW.staff_id), ''),
    'EMP-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 8))
  );

  NEW.staff_id := COALESCE(NULLIF(btrim(NEW.staff_id), ''), NEW.employee_number);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_staff_identifiers
BEFORE INSERT ON staff
FOR EACH ROW
EXECUTE FUNCTION set_staff_identifiers();

-- ---------------------------------------------------------------------------
-- 3. Uniqueness: per tenant instead of global
-- ---------------------------------------------------------------------------
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_staff_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_tenant_staff_id
  ON staff (tenant_id, staff_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_tenant_employee_number
  ON staff (tenant_id, employee_number)
  WHERE employee_number IS NOT NULL;

-- Case-insensitive uniqueness per tenant. If this fails, resolve duplicate
-- emails in the tenant first (the API enforces uniqueness on new writes).
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_tenant_email_lower
  ON staff (tenant_id, lower(btrim(email)))
  WHERE email IS NOT NULL AND btrim(email) <> '';

-- ---------------------------------------------------------------------------
-- 4. Status domain + updated_at maintenance
-- ---------------------------------------------------------------------------
ALTER TABLE staff DROP CONSTRAINT IF EXISTS chk_staff_status;
ALTER TABLE staff
  ADD CONSTRAINT chk_staff_status
  CHECK (status IN ('active', 'inactive', 'on_leave', 'terminated'));

CREATE OR REPLACE FUNCTION set_staff_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_staff_updated_at
BEFORE UPDATE ON staff
FOR EACH ROW
EXECUTE FUNCTION set_staff_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Supporting indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_staff_tenant_status
  ON staff (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_staff_tenant_department
  ON staff (tenant_id, department);

RESET client_min_messages;
