-- db/migrations/023_curriculum_hierarchy.sql

CREATE TABLE IF NOT EXISTS boards (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code       VARCHAR(30) NOT NULL,
  name       VARCHAR(150) NOT NULL,
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_boards_unique_tenant_code
  ON boards (tenant_id, LOWER(TRIM(code)));

CREATE TABLE IF NOT EXISTS curriculums (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  board_id   UUID NOT NULL REFERENCES boards(id) ON DELETE RESTRICT,
  name       VARCHAR(150) NOT NULL,
  version    VARCHAR(50) NOT NULL,
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_curriculums_unique_tenant_board_name_ver
  ON curriculums (tenant_id, board_id, LOWER(TRIM(name)), LOWER(TRIM(version)));

CREATE TABLE IF NOT EXISTS subject_groups (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  curriculum_id  UUID NOT NULL REFERENCES curriculums(id) ON DELETE RESTRICT,
  name           VARCHAR(150) NOT NULL,
  classification VARCHAR(50) NOT NULL DEFAULT 'Core',
  max_subjects   INT,
  is_active      BOOLEAN DEFAULT TRUE,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subject_groups_unique_tenant_curr_name
  ON subject_groups (tenant_id, curriculum_id, LOWER(TRIM(name)));

ALTER TABLE subjects ADD COLUMN IF NOT EXISTS subject_group_id UUID REFERENCES subject_groups(id) ON DELETE SET NULL;

-- Recreate school_subjects view around credits column type alignment
DROP VIEW IF EXISTS school_subjects;
ALTER TABLE subjects ALTER COLUMN credits TYPE NUMERIC(5,2) USING credits::NUMERIC(5,2);
CREATE VIEW school_subjects AS SELECT * FROM subjects;

CREATE TABLE IF NOT EXISTS subject_versions (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject_master_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  version           VARCHAR(50) NOT NULL,
  name              VARCHAR(150) NOT NULL,
  status            VARCHAR(30) NOT NULL DEFAULT 'Draft',
  is_active         BOOLEAN DEFAULT TRUE,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subject_versions_unique_tenant_sub_ver
  ON subject_versions (tenant_id, subject_master_id, LOWER(TRIM(version)));

CREATE TABLE IF NOT EXISTS subject_mappings (
  id                     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id              UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject_id             UUID NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  class_year_offering_id UUID NOT NULL REFERENCES class_year_offerings(id) ON DELETE CASCADE,
  section_id             UUID REFERENCES sections(id) ON DELETE SET NULL,
  teacher_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  teacher_name           VARCHAR(150),
  created_at             TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_boards_tenant ON boards(tenant_id);
CREATE INDEX IF NOT EXISTS idx_curriculums_tenant ON curriculums(tenant_id);
CREATE INDEX IF NOT EXISTS idx_subject_groups_tenant ON subject_groups(tenant_id);
CREATE INDEX IF NOT EXISTS idx_subject_versions_tenant ON subject_versions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_subject_mappings_tenant ON subject_mappings(tenant_id);
