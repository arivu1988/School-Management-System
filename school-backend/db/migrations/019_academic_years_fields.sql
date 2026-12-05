-- db/migrations/019_academic_years_fields.sql

ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS academic_code VARCHAR(50);
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS term_pattern VARCHAR(30) DEFAULT 'Annual';
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS holidays JSONB DEFAULT '[]'::jsonb;
