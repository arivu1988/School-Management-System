-- db/migrations/017_schema_alignment.sql

-- 1. Align students table
ALTER TABLE students ADD COLUMN IF NOT EXISTS class_name VARCHAR(100);
ALTER TABLE students ADD COLUMN IF NOT EXISTS section VARCHAR(50);
ALTER TABLE students ADD COLUMN IF NOT EXISTS roll_number VARCHAR(20);
ALTER TABLE students ADD COLUMN IF NOT EXISTS email VARCHAR(200);
ALTER TABLE students ADD COLUMN IF NOT EXISTS phone VARCHAR(50);
ALTER TABLE students ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE students ADD COLUMN IF NOT EXISTS section_id UUID;
ALTER TABLE students ADD COLUMN IF NOT EXISTS emergency_contact_phone VARCHAR(50);

-- 2. Align class_masters
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS short_name VARCHAR(50);
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS sequence INT;
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS level VARCHAR(50) DEFAULT 'Primary';
ALTER TABLE class_masters ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- Update school_classes view: append new columns at the end of the existing column list
CREATE OR REPLACE VIEW school_classes AS 
SELECT id, tenant_id, name, grade_level, created_at, description, status 
FROM class_masters;

-- 3. Align sections
ALTER TABLE sections ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS room VARCHAR(50);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
UPDATE sections SET class_id = class_master_id WHERE class_id IS NULL AND class_master_id IS NOT NULL;

-- 4. Align subjects
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS subject_code VARCHAR(50);
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS credits INT DEFAULT 1;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS language VARCHAR(50) DEFAULT 'English';
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS type VARCHAR(50) DEFAULT 'Core';
UPDATE subjects SET subject_code = code WHERE subject_code IS NULL AND code IS NOT NULL;

-- 5. Align exam_schedules
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS examination_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS tenant_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS section_id UUID;
ALTER TABLE exam_schedules ADD COLUMN IF NOT EXISTS duration_minutes INT DEFAULT 180;
UPDATE exam_schedules SET examination_id = exam_id WHERE examination_id IS NULL AND exam_id IS NOT NULL;

-- 6. Create compatibility views for class_sections and school_subjects if not existing
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'class_sections') THEN
    CREATE VIEW class_sections AS 
    SELECT id, tenant_id, COALESCE(class_id, class_master_id) AS class_id, name, capacity, created_at 
    FROM sections;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'school_subjects') THEN
    CREATE VIEW school_subjects AS 
    SELECT id, tenant_id, class_master_id, COALESCE(subject_code, code) AS subject_code, name, description, is_active, created_at 
    FROM subjects;
  END IF;
END $$;
