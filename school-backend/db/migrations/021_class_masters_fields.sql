-- db/migrations/021_class_masters_fields.sql

ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS short_name VARCHAR(50);
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS sequence INT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS level VARCHAR(50) DEFAULT 'Primary';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
