CREATE TABLE IF NOT EXISTS project_invitations (
    token_hash TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
    mode TEXT NOT NULL CHECK(mode IN ('direct','approval')),
    expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_invitations_project ON project_invitations(project_id);

CREATE TABLE IF NOT EXISTS project_join_requests (
    token_hash TEXT NOT NULL REFERENCES project_invitations(token_hash) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK(state IN ('pending','joined','rejected','removed')),
    requested_at INTEGER NOT NULL,
    PRIMARY KEY(token_hash, user_id)
);
UPDATE _schema_version SET version = 38;
