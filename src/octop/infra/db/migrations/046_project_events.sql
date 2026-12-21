CREATE TABLE IF NOT EXISTS project_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    actor TEXT NOT NULL,
    category TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    label TEXT NOT NULL,
    root_comment TEXT,
    managers_only INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_events_feed ON project_events(project_id,id DESC);
CREATE TABLE IF NOT EXISTS project_event_inbox (
    event_id TEXT NOT NULL REFERENCES project_events(event_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    direct INTEGER NOT NULL DEFAULT 0,
    read_at INTEGER,
    PRIMARY KEY(event_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_event_unread ON project_event_inbox(user_id,read_at,event_id);
-- Backfill project history
INSERT INTO project_events(event_id,project_id,actor,category,action,target,label,created_at)
SELECT activity_id,project_id,actor_name,'plan',action,plan_id,title,created_at
FROM project_activities ORDER BY created_at,activity_id
ON CONFLICT(event_id) DO NOTHING;
UPDATE _schema_version SET version = 46;
