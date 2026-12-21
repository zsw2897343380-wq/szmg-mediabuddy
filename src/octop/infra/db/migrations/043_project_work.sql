-- Existing submissions without a location remain root files.
CREATE TABLE IF NOT EXISTS project_asset_locations (
    asset_id TEXT PRIMARY KEY REFERENCES project_assets(asset_id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES project_assets(asset_id) ON DELETE NO ACTION,
    kind TEXT NOT NULL CHECK(kind IN ('file','folder'))
);
CREATE INDEX IF NOT EXISTS idx_asset_parent ON project_asset_locations(parent_id);
CREATE TABLE IF NOT EXISTS project_task_roles (
    thread_id TEXT NOT NULL REFERENCES threads(thread_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('lead','collaborator')),
    PRIMARY KEY(thread_id,user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_task_lead ON project_task_roles(thread_id) WHERE role='lead';
CREATE TABLE IF NOT EXISTS project_task_log (
    thread_id TEXT NOT NULL REFERENCES threads(thread_id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(thread_id,revision)
);
CREATE TABLE IF NOT EXISTS project_task_reviews (
    thread_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    asset_id TEXT NOT NULL REFERENCES project_assets(asset_id),
    version_id TEXT NOT NULL REFERENCES library_versions(version_id),
    submitter INTEGER NOT NULL,
    reviewer INTEGER NOT NULL,
    PRIMARY KEY(thread_id,revision),
    FOREIGN KEY(thread_id,revision) REFERENCES project_task_log(thread_id,revision) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_review_asset ON project_task_reviews(asset_id);
UPDATE _schema_version SET version = 43;
