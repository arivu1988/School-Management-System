-- db/migrations/027_id_cards.sql
-- Persistent storage for ID Card Management (templates, print batches, issued
-- cards, and card lifecycle events). Previously all of this lived only in the
-- browser's localStorage.

CREATE TABLE IF NOT EXISTS id_card_templates (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name             VARCHAR(100) NOT NULL,
  scope            VARCHAR(20) NOT NULL DEFAULT 'Global'
                   CHECK (scope IN ('Global', 'Campus', 'Grade', 'Staff', 'Visitor')),
  scope_value      VARCHAR(100),
  school_id        VARCHAR(60),
  class_id         UUID REFERENCES class_masters(id) ON DELETE SET NULL,
  status           VARCHAR(20) NOT NULL DEFAULT 'Draft'
                   CHECK (status IN ('Draft', 'Published', 'Archived')),
  version          INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  elements         JSONB NOT NULL DEFAULT '[]'::jsonb,
  back_elements    JSONB NOT NULL DEFAULT '[]'::jsonb,
  width            INT NOT NULL DEFAULT 324 CHECK (width BETWEEN 50 AND 2000),
  height           INT NOT NULL DEFAULT 204 CHECK (height BETWEEN 50 AND 2000),
  orientation      VARCHAR(10) NOT NULL DEFAULT 'landscape'
                   CHECK (orientation IN ('landscape', 'portrait')),
  has_back_side    BOOLEAN NOT NULL DEFAULT FALSE,
  card_style       JSONB NOT NULL DEFAULT '{}'::jsonb,
  expiry_months    INT NOT NULL DEFAULT 12 CHECK (expiry_months BETWEEN 0 AND 120),
  created_by       UUID,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_id_card_templates_tenant
  ON id_card_templates (tenant_id, status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_id_card_templates_published_name
  ON id_card_templates (tenant_id, LOWER(name), scope, COALESCE(scope_value, ''))
  WHERE status = 'Published';

CREATE TABLE IF NOT EXISTS id_card_print_batches (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id       UUID NOT NULL REFERENCES id_card_templates(id) ON DELETE RESTRICT,
  template_version  INT NOT NULL CHECK (template_version >= 1),
  printed_by        UUID,
  printed_by_name   VARCHAR(150),
  printed_at        TIMESTAMPTZ DEFAULT NOW(),
  student_count     INT NOT NULL DEFAULT 0 CHECK (student_count >= 0),
  status            VARCHAR(20) NOT NULL DEFAULT 'Completed'
                    CHECK (status IN ('Pending', 'Completed', 'Failed')),
  school_id         VARCHAR(60),
  section_id        UUID REFERENCES sections(id) ON DELETE SET NULL,
  export_format     VARCHAR(10)
                    CHECK (export_format IN ('PDF', 'PNG', 'Excel')),
  notes             TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_id_card_batches_tenant
  ON id_card_print_batches (tenant_id, printed_at DESC);
CREATE INDEX IF NOT EXISTS idx_id_card_batches_template
  ON id_card_print_batches (template_id);

CREATE SEQUENCE IF NOT EXISTS id_card_number_seq;

CREATE TABLE IF NOT EXISTS issued_cards (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id        UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  template_id       UUID NOT NULL REFERENCES id_card_templates(id) ON DELETE RESTRICT,
  batch_id          UUID REFERENCES id_card_print_batches(id) ON DELETE SET NULL,
  card_number       VARCHAR(60) NOT NULL,
  issued_at         TIMESTAMPTZ DEFAULT NOW(),
  expires_at        TIMESTAMPTZ,
  status            VARCHAR(20) NOT NULL DEFAULT 'Active'
                    CHECK (status IN ('Active', 'Expired', 'Lost', 'Revoked', 'Reissued')),
  reprints          INT NOT NULL DEFAULT 0 CHECK (reprints >= 0 AND reprints <= 10),
  last_activity_at  TIMESTAMPTZ DEFAULT NOW(),
  created_by        UUID,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT issued_cards_tenant_number_unique UNIQUE (tenant_id, card_number)
);

CREATE INDEX IF NOT EXISTS idx_issued_cards_tenant_status
  ON issued_cards (tenant_id, status, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_issued_cards_student
  ON issued_cards (tenant_id, student_id);
CREATE INDEX IF NOT EXISTS idx_issued_cards_batch
  ON issued_cards (batch_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_issued_cards_one_active
  ON issued_cards (tenant_id, student_id)
  WHERE status = 'Active';

CREATE TABLE IF NOT EXISTS issued_card_events (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  card_id       UUID NOT NULL REFERENCES issued_cards(id) ON DELETE CASCADE,
  event_type    VARCHAR(30) NOT NULL
                CHECK (event_type IN ('Issued', 'StatusChanged', 'Reprinted', 'Reissued', 'PhotoUpdated')),
  from_status   VARCHAR(20),
  to_status     VARCHAR(20),
  reason        TEXT,
  actor_id      UUID,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issued_card_events_card
  ON issued_card_events (tenant_id, card_id, created_at DESC);
