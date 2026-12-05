-- db/migrations/018_academic_years.sql

ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Draft';
