-- Library collaboration and personal navigation state. Original files stay in file storage.
CREATE TABLE IF NOT EXISTS library_spaces (
    library_item_id TEXT PRIMARY KEY REFERENCES library_items(library_item_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS library_shares (
    library_item_id TEXT NOT NULL REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission TEXT NOT NULL CHECK (permission IN ('viewer', 'editor')),
    PRIMARY KEY (library_item_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_library_shares_user ON library_shares(user_id);
CREATE TABLE IF NOT EXISTS library_user_state (
    library_item_id TEXT NOT NULL REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    accessed_at INTEGER,
    PRIMARY KEY (library_item_id, user_id)
);
INSERT INTO library_user_state(library_item_id, user_id, favorite)
    SELECT library_item_id, owner_user_id, favorite FROM library_items WHERE favorite = 1
    ON CONFLICT (library_item_id, user_id) DO NOTHING;
CREATE INDEX IF NOT EXISTS idx_library_state_user ON library_user_state(user_id, accessed_at);


-- Project-wide work items and their durable change history.
CREATE TABLE IF NOT EXISTS project_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    creator_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    creator_name TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'done')),
    due_date TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_plans_project
    ON project_plans(project_id, created_at DESC, plan_id);
CREATE TABLE IF NOT EXISTS project_activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('created', 'updated', 'deleted')),
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_activities_project
    ON project_activities(project_id, created_at DESC, activity_id DESC);
UPDATE _schema_version SET version = 36;
