-- db/migrations/022_class_year_offerings_fields.sql

ALTER TABLE class_year_offerings ADD COLUMN IF NOT EXISTS offering_code VARCHAR(60);
ALTER TABLE class_year_offerings ADD COLUMN IF NOT EXISTS stream VARCHAR(100);
ALTER TABLE class_year_offerings ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cyo_unique_tenant_year_class_stream
  ON class_year_offerings (tenant_id, academic_year_id, class_master_id, COALESCE(LOWER(TRIM(stream)), ''));
