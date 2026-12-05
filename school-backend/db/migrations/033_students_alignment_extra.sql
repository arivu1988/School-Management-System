-- 033_students_alignment_extra.sql
-- Close remaining Students gaps recorded in
-- test_scenarios_each_menu/students_test_scenarios.md (G12/G13/G19/G21).

-- G19: allow 'inactive' on student_status (enum extension; must run outside a txn)
ALTER TYPE student_status ADD VALUE IF NOT EXISTS 'inactive';

-- G12/G13/G21: previously unbound / non-persisted student fields
ALTER TABLE students ADD COLUMN IF NOT EXISTS nationality VARCHAR(100);
ALTER TABLE students ADD COLUMN IF NOT EXISTS title VARCHAR(20);
