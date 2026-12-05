-- db/migrations/028_id_card_bulk_import.sql
-- Support for the ID card bulk-upload workflow:
--   * collision-free student codes for imported students
--   * extra student fields that are printed on ID cards
--   * an audit/history table for every bulk upload
--   * guarded uniqueness indexes so the migration cannot fail on legacy data

CREATE SEQUENCE IF NOT EXISTS student_code_seq;

ALTER TABLE students ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(150);
ALTER TABLE students ADD COLUMN IF NOT EXISTS house VARCHAR(30);
ALTER TABLE students ADD COLUMN IF NOT EXISTS bus_route VARCHAR(120);

CREATE TABLE IF NOT EXISTS id_card_import_batches (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id        UUID REFERENCES id_card_templates(id) ON DELETE SET NULL,
  print_batch_id     UUID REFERENCES id_card_print_batches(id) ON DELETE SET NULL,
  standard           VARCHAR(10),
  section            VARCHAR(20),
  file_name          TEXT,
  row_count          INT NOT NULL DEFAULT 0,
  student_count      INT NOT NULL DEFAULT 0,
  card_count         INT NOT NULL DEFAULT 0,
  status             VARCHAR(20) NOT NULL DEFAULT 'Imported'
                     CHECK (status IN ('Validated', 'Imported', 'Failed')),
  warnings           JSONB NOT NULL DEFAULT '[]'::jsonb,
  student_ids        UUID[] NOT NULL DEFAULT '{}'::UUID[],
  uploaded_by        UUID,
  uploaded_by_name   VARCHAR(150),
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_id_card_import_batches_tenant
  ON id_card_import_batches (tenant_id, created_at DESC);

-- Unique admission number per tenant. Guarded so existing deployments with
-- legacy duplicates are not broken by the migration.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = current_schema()
       AND indexname = 'uq_students_tenant_admission'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
        FROM students
       WHERE admission_number IS NOT NULL
       GROUP BY tenant_id, LOWER(admission_number)
      HAVING COUNT(*) > 1
       LIMIT 1
    ) THEN
      CREATE UNIQUE INDEX uq_students_tenant_admission
        ON students (tenant_id, LOWER(admission_number))
        WHERE admission_number IS NOT NULL;
    ELSE
      RAISE NOTICE 'Skipping uq_students_tenant_admission: duplicate admission numbers already exist.';
    END IF;
  END IF;
END $$;

-- One class master per grade for a tenant.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = current_schema()
       AND indexname = 'uq_class_masters_tenant_grade'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
        FROM class_masters
       GROUP BY tenant_id, grade_level
      HAVING COUNT(*) > 1
       LIMIT 1
    ) THEN
      CREATE UNIQUE INDEX uq_class_masters_tenant_grade
        ON class_masters (tenant_id, grade_level);
    ELSE
      RAISE NOTICE 'Skipping uq_class_masters_tenant_grade: duplicate class masters already exist.';
    END IF;
  END IF;
END $$;

-- One section name per class for a tenant.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = current_schema()
       AND indexname = 'uq_sections_tenant_class_name'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
        FROM sections
       GROUP BY tenant_id, class_master_id, UPPER(name)
      HAVING COUNT(*) > 1
       LIMIT 1
    ) THEN
      CREATE UNIQUE INDEX uq_sections_tenant_class_name
        ON sections (tenant_id, class_master_id, UPPER(name));
    ELSE
      RAISE NOTICE 'Skipping uq_sections_tenant_class_name: duplicate sections already exist.';
    END IF;
  END IF;
END $$;
