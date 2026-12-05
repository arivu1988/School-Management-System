-- db/migrations/030_leave_management_alignment.sql
-- Aligns the leave-management schema with the API contract, hardens integrity,
-- and adds the review/audit columns used by the canonical leave router.
--
-- Canonical dates live in from_date / to_date (used by both /api/hr/leave and
-- /api/leave). Review actions are recorded in reviewed_by / reviewed_at /
-- review_comment while approved_by / approved_at are kept for compatibility.

-- 0. Ensure the leave tables exist on fresh databases (the legacy snapshot
--    shipped them but no earlier numbered migration creates them).
CREATE TABLE IF NOT EXISTS staff_leave_balances (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id       UUID REFERENCES staff(id) ON DELETE CASCADE,
  leave_year     SMALLINT NOT NULL,
  leave_type     VARCHAR(50) NOT NULL,
  allocated_days NUMERIC(8, 2) NOT NULL DEFAULT 12,
  used_days      NUMERIC(8, 2) NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (tenant_id, staff_id, leave_year, leave_type)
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

-- 1. Review columns used by the canonical router and the HR router.
ALTER TABLE staff_leave_requests
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE staff_leave_requests
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE staff_leave_requests
  ADD COLUMN IF NOT EXISTS review_comment TEXT;

-- 2. Status domain. NOT VALID keeps legacy rows from blocking deployment;
--    all new writes are still checked.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_leave_requests_status_check'
  ) THEN
    ALTER TABLE staff_leave_requests
      ADD CONSTRAINT staff_leave_requests_status_check
      CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'))
      NOT VALID;
  END IF;
END $$;

-- 3. Date order integrity. NOT VALID for legacy compatibility.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_leave_requests_date_order_check'
  ) THEN
    ALTER TABLE staff_leave_requests
      ADD CONSTRAINT staff_leave_requests_date_order_check
      CHECK (to_date >= from_date)
      NOT VALID;
  END IF;
END $$;

-- 4. Backfill inclusive day counts for legacy rows.
UPDATE staff_leave_requests
SET days_count = (to_date - from_date + 1)
WHERE days_count IS NULL;

-- 5. Store allocations with the precision the API advertises (2 decimals).
ALTER TABLE staff_leave_balances
  ALTER COLUMN allocated_days TYPE NUMERIC(8, 2) USING allocated_days::numeric,
  ALTER COLUMN used_days TYPE NUMERIC(8, 2) USING used_days::numeric;

-- 6. Reporting / listing indexes.
CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_tenant_status
  ON staff_leave_requests (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_tenant_staff_dates
  ON staff_leave_requests (tenant_id, staff_id, from_date, to_date);

CREATE INDEX IF NOT EXISTS idx_staff_leave_balances_tenant_year
  ON staff_leave_balances (tenant_id, leave_year, staff_id);

-- 7. Best-effort overlap prevention at the database level. The application
--    still guards with SELECT ... FOR UPDATE; this constraint closes the race
--    window on databases that support btree_gist.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS btree_gist;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_leave_requests_no_overlap'
  ) THEN
    ALTER TABLE staff_leave_requests
      ADD CONSTRAINT staff_leave_requests_no_overlap
      EXCLUDE USING gist (
        tenant_id WITH =,
        staff_id WITH =,
        daterange(from_date, to_date, '[]') WITH &&
      )
      WHERE (status IN ('pending', 'approved'));
  END IF;
EXCEPTION
  WHEN others THEN
    RAISE NOTICE 'Skipping staff_leave_requests overlap constraint: %', SQLERRM;
END $$;
