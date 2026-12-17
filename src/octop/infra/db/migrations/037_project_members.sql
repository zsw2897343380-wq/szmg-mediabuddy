CREATE TABLE IF NOT EXISTS project_members (
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);

-- Direct invitations can grant access to specific tasks without opening them to the project.
CREATE TABLE IF NOT EXISTS project_task_members (
    thread_id TEXT NOT NULL REFERENCES threads(thread_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (thread_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_task_members_user ON project_task_members(user_id);

UPDATE _schema_version SET version = 37;
