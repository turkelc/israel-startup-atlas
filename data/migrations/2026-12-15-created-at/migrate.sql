-- When the atlas added a company or an exit, for the weekly digest ("new on the Atlas this week").
-- Additive only. Existing rows stay NULL: their real date is unknown and is never guessed.
-- ALTER TABLE ... ADD COLUMN cannot be repeated: run once, after the check in README.md.
ALTER TABLE companies ADD COLUMN created_at TEXT;
ALTER TABLE acquisitions ADD COLUMN created_at TEXT;
