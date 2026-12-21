ALTER TABLE project_plans ADD COLUMN assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS project_plan_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    change_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id TEXT REFERENCES project_plans(plan_id) ON DELETE CASCADE,
    base_version INTEGER,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_changes_user ON project_plan_changes(project_id,user_id,created_at);
UPDATE _schema_version SET version = 49;
