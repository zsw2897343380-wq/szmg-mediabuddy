CREATE TABLE IF NOT EXISTS project_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comment_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    plan_id TEXT REFERENCES project_plans(plan_id) ON DELETE CASCADE,
    version_id TEXT REFERENCES library_versions(version_id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES project_comments(comment_id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    mentions TEXT NOT NULL,
    paragraph INTEGER,
    excerpt TEXT NOT NULL,
    filename TEXT,
    payload BLOB,
    created_at INTEGER NOT NULL,
    resolved_by TEXT,
    CHECK (plan_id IS NULL OR version_id IS NULL),
    CHECK (paragraph IS NULL OR (version_id IS NOT NULL AND parent_id IS NULL AND paragraph > 0))
);
CREATE INDEX IF NOT EXISTS idx_project_comments_target ON project_comments(project_id,plan_id,version_id,id);
CREATE INDEX IF NOT EXISTS idx_project_comments_parent ON project_comments(parent_id);
UPDATE _schema_version SET version = 44;
