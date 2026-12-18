ALTER TABLE library_items ADD COLUMN deleted_at INTEGER;
ALTER TABLE library_items ADD COLUMN trash_parent_id TEXT;
DROP INDEX IF EXISTS idx_library_items_name;
CREATE UNIQUE INDEX IF NOT EXISTS idx_library_active_name
    ON library_items(owner_user_id, COALESCE(parent_id, ''), name_key)
    WHERE deleted_at IS NULL;
UPDATE _schema_version SET version = 39;
