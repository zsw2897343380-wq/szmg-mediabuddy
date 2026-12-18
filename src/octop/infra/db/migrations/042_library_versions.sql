-- A null payload on a personal first revision points to the existing immutable original.
CREATE TABLE IF NOT EXISTS project_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    source_item TEXT NOT NULL,
    source_version TEXT NOT NULL,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(project_id, name_key)
);
CREATE TABLE IF NOT EXISTS library_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version_id TEXT NOT NULL UNIQUE,
    item_id TEXT REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    asset_id TEXT REFERENCES project_assets(asset_id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    base_version TEXT,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    origin TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL,
    payload BLOB,
    CHECK ((item_id IS NULL) <> (asset_id IS NULL)),
    CHECK (payload IS NOT NULL OR (revision=1 AND item_id IS NOT NULL)),
    UNIQUE(item_id, revision),
    UNIQUE(asset_id, revision)
);
INSERT INTO library_versions(version_id,item_id,revision,author_id,created_at,origin,size_bytes)
SELECT 'initial-' || library_item_id, library_item_id, 1, owner_user_id, created_at, 'original', size_bytes
FROM library_items WHERE kind='file' ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS library_text_cache (
    version_id TEXT PRIMARY KEY REFERENCES library_versions(version_id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS library_annotations (
    version_id TEXT PRIMARY KEY REFERENCES library_versions(version_id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    tags TEXT NOT NULL,
    topic TEXT NOT NULL
);
UPDATE _schema_version SET version = 42;
