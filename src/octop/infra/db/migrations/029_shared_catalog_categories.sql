-- Managed two-level categories for shared skills and experts.
CREATE TABLE IF NOT EXISTS shared_skill_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id TEXT NOT NULL UNIQUE,
    category_key TEXT NOT NULL,
    parent_id TEXT REFERENCES shared_skill_categories(category_id),
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_skill_category_sibling ON shared_skill_categories(parent_id, category_key);
CREATE TABLE IF NOT EXISTS shared_expert_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id TEXT NOT NULL UNIQUE,
    category_key TEXT NOT NULL,
    parent_id TEXT REFERENCES shared_expert_categories(category_id),
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_expert_category_sibling ON shared_expert_categories(parent_id, category_key);
UPDATE shared_skills SET primary_category = '媒体技能' WHERE primary_category IN ('recommended', '为你推荐');
INSERT OR IGNORE INTO shared_skill_categories(category_id, category_key, parent_id, name, sort_order)
VALUES ('媒体技能', '媒体技能', NULL, '媒体技能', 0);
INSERT OR IGNORE INTO shared_skill_categories(category_id, category_key, parent_id, name, sort_order)
SELECT DISTINCT primary_category, primary_category, NULL, primary_category, 1000 FROM shared_skills WHERE primary_category <> '';
INSERT OR IGNORE INTO shared_skill_categories(category_id, category_key, parent_id, name, sort_order)
SELECT DISTINCT primary_category || ':' || category, category, primary_category, category, 1000
FROM shared_skills WHERE primary_category <> '' AND category <> '';
INSERT OR IGNORE INTO shared_expert_categories(category_id, category_key, parent_id, name, sort_order)
VALUES ('media', 'media', NULL, '媒体专家', 0);
INSERT OR IGNORE INTO shared_expert_categories(category_id, category_key, parent_id, name, sort_order)
SELECT DISTINCT primary_category, primary_category, NULL, primary_category, 1000 FROM published_experts WHERE primary_category <> '';
INSERT OR IGNORE INTO shared_expert_categories(category_id, category_key, parent_id, name, sort_order) VALUES
('media:topic-planning','topic-planning','media','策划能手',10),
('media:outline-planning','outline-planning','media','提纲巧手',20),
('media:article-production','article-production','media','写稿专家',30),
('media:fact-checking','fact-checking','media','信息核查官',40),
('media:viral-creation','viral-creation','media','爆款标题王',50),
('media:data-analysis','data-analysis','media','数据分析',60),
('media:spoken-script','spoken-script','media','口播脚本',70),
('media:content-operations','content-operations','media','内容运营',80),
('media:office-collaboration','office-collaboration','media','办公协作',90);
INSERT OR IGNORE INTO shared_expert_categories(category_id, category_key, parent_id, name, sort_order)
SELECT DISTINCT primary_category || ':' || category, category, primary_category, category, 1000
FROM published_experts WHERE primary_category <> '' AND category <> '';
UPDATE _schema_version SET version = 29;
