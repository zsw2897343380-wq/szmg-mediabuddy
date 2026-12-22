CREATE TABLE IF NOT EXISTS capsule_whitelists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    whitelist_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    enabled INTEGER NOT NULL DEFAULT 1,
    revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS capsule_whitelist_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id TEXT NOT NULL UNIQUE,
    whitelist_id TEXT NOT NULL REFERENCES capsule_whitelists(whitelist_id) ON DELETE CASCADE,
    mobile TEXT NOT NULL,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    remark TEXT NOT NULL,
    UNIQUE(whitelist_id, mobile)
);
CREATE INDEX IF NOT EXISTS idx_capsule_mobile ON capsule_whitelist_members(mobile,whitelist_id);
CREATE TABLE IF NOT EXISTS capsule_whitelist_bindings (
    stage TEXT NOT NULL,
    capsule_id TEXT NOT NULL,
    whitelist_id TEXT NOT NULL REFERENCES capsule_whitelists(whitelist_id) ON DELETE RESTRICT,
    PRIMARY KEY(stage,capsule_id,whitelist_id)
);
CREATE INDEX IF NOT EXISTS idx_capsule_binding_list ON capsule_whitelist_bindings(whitelist_id);
CREATE TABLE IF NOT EXISTS capsule_whitelist_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_id TEXT NOT NULL UNIQUE,
    whitelist_id TEXT NOT NULL REFERENCES capsule_whitelists(whitelist_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    operation TEXT NOT NULL,
    status TEXT NOT NULL,
    revision INTEGER NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL DEFAULT '{}',
    errors TEXT NOT NULL DEFAULT '[]',
    staged TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capsule_imports ON capsule_whitelist_imports(whitelist_id,user_id,id);
CREATE TABLE IF NOT EXISTS dyxz_verified_mobiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mobile TEXT NOT NULL
);
UPDATE _schema_version SET version = 54;
