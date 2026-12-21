CREATE TABLE IF NOT EXISTS library_space_admins (
    library_item_id TEXT NOT NULL REFERENCES library_spaces(library_item_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (library_item_id, user_id),
    FOREIGN KEY (library_item_id, user_id) REFERENCES library_shares(library_item_id, user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS library_group_shares (
    library_item_id TEXT NOT NULL REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    user_group_id TEXT NOT NULL REFERENCES user_group(user_group_id) ON DELETE CASCADE,
    permission TEXT NOT NULL CHECK (permission IN ('viewer','editor')),
    PRIMARY KEY (library_item_id, user_group_id)
);
CREATE INDEX IF NOT EXISTS idx_library_group_shares_group ON library_group_shares(user_group_id);
CREATE TABLE IF NOT EXISTS library_invitations (
    library_item_id TEXT PRIMARY KEY REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission TEXT NOT NULL CHECK (permission IN ('viewer','editor')),
    expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS library_invitation_uses (
    token_hash TEXT NOT NULL REFERENCES library_invitations(token_hash) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (token_hash, user_id)
);
UPDATE _schema_version SET version = 48;
