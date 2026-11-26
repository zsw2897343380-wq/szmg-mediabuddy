-- Independently published skills, available to every authenticated user.
CREATE TABLE IF NOT EXISTS shared_skills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    skill_id TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL,
    manifest TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS shared_skill_files (
    skill_id TEXT NOT NULL REFERENCES shared_skills(skill_id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    content BLOB NOT NULL,
    PRIMARY KEY (skill_id, path)
);
UPDATE _schema_version SET version = 26;
