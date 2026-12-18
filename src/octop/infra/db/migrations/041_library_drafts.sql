-- Private provenance, separate from the shareable original.
CREATE TABLE IF NOT EXISTS library_drafts (
    library_item_id TEXT PRIMARY KEY REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    thread_id TEXT REFERENCES threads(thread_id) ON DELETE SET NULL,
    message_id TEXT,
    sources_json TEXT NOT NULL DEFAULT '[]'
);
UPDATE _schema_version SET version = 41;
