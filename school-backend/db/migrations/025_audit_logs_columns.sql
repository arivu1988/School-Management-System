-- db/migrations/025_audit_logs_columns.sql
-- Aligns audit_logs with the fields written by src/utils/auditLogger.js.

ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_email VARCHAR(200);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_role VARCHAR(100);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS details JSONB DEFAULT '{}'::jsonb;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'SUCCESS';

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
