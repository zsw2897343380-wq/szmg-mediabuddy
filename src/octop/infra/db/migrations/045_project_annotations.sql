CREATE TABLE IF NOT EXISTS project_annotations (
    comment_id TEXT PRIMARY KEY NOT NULL REFERENCES project_comments(comment_id) ON DELETE CASCADE,
    anchor TEXT NOT NULL
);
UPDATE _schema_version SET version = 45;
