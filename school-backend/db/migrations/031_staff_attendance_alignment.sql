-- db/migrations/030_staff_attendance_alignment.sql
-- Align `staff_attendance` with the Staff Attendance API contract and add
-- integrity constraints / audit columns. Idempotent; safe to re-run.
-- See test_scenarios_each_menu/staff_attendance_test_scenarios.md (GAP-01..GAP-18).

-- ---------------------------------------------------------------------------
-- 1. Status domain: add 'half_day' (UI exposes "Half Day"; previously missing).
--    NOTE: runs inside a transaction; the new value must NOT be used in this
--    same migration (PostgreSQL forbids using it until commit).
-- ---------------------------------------------------------------------------
ALTER TYPE attendance_status ADD VALUE IF NOT EXISTS 'half_day';

-- ---------------------------------------------------------------------------
-- 2. FK correction: staff_attendance.staff_id must reference staff(id),
--    not users(id). Remap any legacy rows that pointed at users(id) first.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  has_unique BOOLEAN;
BEGIN
  -- Detach existing FK constraints on staff_id.
  ALTER TABLE staff_attendance DROP CONSTRAINT IF EXISTS staff_attendance_staff_id_fkey;

  -- Drop UNIQUE (re-created after remap) so remapping cannot collide.
  ALTER TABLE staff_attendance DROP CONSTRAINT IF EXISTS staff_attendance_staff_id_date_key;

  -- Remap legacy references that pointed at users(id) back to staff(id).
  UPDATE staff_attendance sa
  SET staff_id = s.id
  FROM staff s
  WHERE s.user_id = sa.staff_id
    AND s.id <> sa.staff_id;

  -- Backfill tenant from the referenced staff when missing/mismatched.
  UPDATE staff_attendance sa
  SET tenant_id = s.tenant_id
  FROM staff s
  WHERE s.id = sa.staff_id
    AND s.tenant_id IS NOT NULL
    AND sa.tenant_id IS DISTINCT FROM s.tenant_id;

  -- Remove duplicates that could now collide on (staff_id, date), keep one.
  DELETE FROM staff_attendance a
  USING staff_attendance b
  WHERE a.ctid < b.ctid
    AND a.staff_id = b.staff_id
    AND a.date = b.date;

  -- Remove orphans so the new FK can be enforced.
  DELETE FROM staff_attendance sa
  WHERE NOT EXISTS (SELECT 1 FROM staff s WHERE s.id = sa.staff_id);

  -- Re-add FK -> staff(id), cascade delete.
  ALTER TABLE staff_attendance
    ADD CONSTRAINT staff_attendance_staff_id_fkey
    FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;

  -- Re-add UNIQUE (staff_id, date).
  ALTER TABLE staff_attendance
    ADD CONSTRAINT staff_attendance_staff_id_date_key
    UNIQUE (staff_id, date);
END $$;

-- ---------------------------------------------------------------------------
-- 3. Audit / lifecycle columns.
-- ---------------------------------------------------------------------------
ALTER TABLE staff_attendance
  ADD COLUMN IF NOT EXISTS marked_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Backfill created_at for legacy rows.
UPDATE staff_attendance SET created_at = COALESCE(created_at, NOW()) WHERE created_at IS NULL;
UPDATE staff_attendance SET updated_at = COALESCE(updated_at, created_at, NOW()) WHERE updated_at IS NULL;

-- Keep updated_at fresh on UPDATE.
CREATE OR REPLACE FUNCTION set_staff_attendance_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_staff_attendance_updated_at ON staff_attendance;
CREATE TRIGGER trg_staff_attendance_updated_at
BEFORE UPDATE ON staff_attendance
FOR EACH ROW
EXECUTE FUNCTION set_staff_attendance_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Domain constraints.
-- ---------------------------------------------------------------------------
-- Valid check-in/check-out ordering.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_staff_attendance_time_order') THEN
    ALTER TABLE staff_attendance
      ADD CONSTRAINT chk_staff_attendance_time_order
      CHECK (check_out IS NULL OR check_in IS NULL OR check_out >= check_in);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Indexes for tenant-scoped queries.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_staff_attendance_tenant_date
  ON staff_attendance (tenant_id, date);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_tenant_staff_date
  ON staff_attendance (tenant_id, staff_id, date);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_marked_by
  ON staff_attendance (marked_by);

-- Composite key on staff to support tenant-consistent references later.
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_tenant_pk
  ON staff (tenant_id, id);
