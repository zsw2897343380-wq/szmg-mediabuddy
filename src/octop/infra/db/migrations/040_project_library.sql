-- Bind original resources, not copies or personal shares.
CREATE TABLE IF NOT EXISTS project_library (
    project_id TEXT NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    library_item_id TEXT NOT NULL REFERENCES library_items(library_item_id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, library_item_id)
);
CREATE INDEX IF NOT EXISTS idx_project_library_item ON project_library(library_item_id);
UPDATE _schema_version SET version = 40;
