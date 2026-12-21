ALTER TABLE agents ADD COLUMN IF NOT EXISTS archived INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS project_pins (
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pinned_at TEXT NOT NULL,
    PRIMARY KEY(project_id, user_id)
);
UPDATE _schema_version SET version = 47;
