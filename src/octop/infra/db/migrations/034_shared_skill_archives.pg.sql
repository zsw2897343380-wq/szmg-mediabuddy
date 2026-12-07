ALTER TABLE shared_skills ADD COLUMN IF NOT EXISTS archive_file_id TEXT REFERENCES stored_files(stored_file_id);
ALTER TABLE shared_skills ADD COLUMN IF NOT EXISTS archive_root TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_shared_skills_archive ON shared_skills(archive_file_id);
UPDATE _schema_version SET version = 34;
