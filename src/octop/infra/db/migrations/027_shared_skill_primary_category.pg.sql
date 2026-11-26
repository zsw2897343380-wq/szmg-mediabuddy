-- Shared skills can belong to any top-level category.
ALTER TABLE shared_skills ADD COLUMN IF NOT EXISTS primary_category TEXT NOT NULL DEFAULT 'recommended';
ALTER TABLE shared_skills ADD COLUMN IF NOT EXISTS published INTEGER NOT NULL DEFAULT 1;
ALTER TABLE shared_skills ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'upload';
UPDATE _schema_version SET version = 27;
