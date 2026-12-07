-- Personal, owner-scoped files and folders, independent of knowledge indexing.
CREATE TABLE IF NOT EXISTS library_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    library_item_id TEXT NOT NULL UNIQUE,
    owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id TEXT,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('file', 'folder')),
    mime_type TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (library_item_id, owner_user_id),
    FOREIGN KEY (parent_id, owner_user_id)
        REFERENCES library_items(library_item_id, owner_user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_library_items_name
    ON library_items(owner_user_id, COALESCE(parent_id, ''), name_key);
CREATE INDEX IF NOT EXISTS idx_library_items_parent
    ON library_items(owner_user_id, parent_id);
UPDATE _schema_version SET version = 32;
