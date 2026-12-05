-- db/migrations/026_promotion_records.sql
-- Persists year-end promotion decisions (GAP-01) and the details captured by
-- the Promotion Engine UI (reason, certificate number, destination school,
-- effective date) which previously lived only in React state.

CREATE TABLE IF NOT EXISTS promotion_records (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  enrollment_id         UUID REFERENCES student_enrollments(id) ON DELETE SET NULL,
  student_id            UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id      UUID REFERENCES academic_years(id),
  target_academic_year_id UUID REFERENCES academic_years(id),
  target_offering_id    UUID REFERENCES class_year_offerings(id),
  target_section_id     UUID REFERENCES sections(id),
  action                VARCHAR(20) NOT NULL
                        CHECK (action IN ('Promoted', 'Retained', 'Graduated', 'TransferredOut')),
  effective_date        DATE,
  reason                TEXT,
  certificate_no        VARCHAR(100),
  destination_school    VARCHAR(200),
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_promotion_records_tenant_student
  ON promotion_records (tenant_id, student_id, academic_year_id);

CREATE INDEX IF NOT EXISTS idx_promotion_records_tenant_action
  ON promotion_records (tenant_id, action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_promotion_records_enrollment
  ON promotion_records (enrollment_id);
