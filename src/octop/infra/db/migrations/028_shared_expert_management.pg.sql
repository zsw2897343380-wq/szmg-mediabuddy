-- Explicitly managed shared expert listings; personal agents stay private.
ALTER TABLE published_experts ADD COLUMN primary_category TEXT NOT NULL DEFAULT 'media';
ALTER TABLE published_experts ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE published_experts ADD COLUMN published INTEGER NOT NULL DEFAULT 1;
ALTER TABLE published_experts ADD COLUMN builtin_template_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_published_experts_builtin ON published_experts(builtin_template_id);
UPDATE published_experts SET category = 'topic-planning' WHERE category = '' AND slug IN ('workbuddy-global-topic-planner', 'workbuddy-cn-topic-planner', 'workbuddy-trendradar-forecast', 'workbuddy-geo-strategy-architect', 'workbuddy-daily-topic-recommender', 'workbuddy-weekly-review-forecaster', 'workbuddy-shenzhen-event-planner');
UPDATE published_experts SET category = 'outline-planning' WHERE category = '' AND slug IN ('workbuddy-info-distillation', 'workbuddy-executive-interview-architect', 'workbuddy-hot-event-timeline');
UPDATE published_experts SET category = 'article-production' WHERE category = '' AND slug IN ('workbuddy-hot-news-writer', 'workbuddy-global-affairs-commentator', 'workbuddy-longform-content-slicer', 'workbuddy-ad-copywriter', 'workbuddy-manuscript-polish-editor', 'workbuddy-content-expansion-writer', 'workbuddy-bilingual-news-editor', 'workbuddy-sea-languages-translator', 'workbuddy-cn-en-bilingual-translator', 'workbuddy-deai-tone-editor');
UPDATE published_experts SET category = 'fact-checking' WHERE category = '' AND slug IN ('workbuddy-multi-engine-search', 'workbuddy-youtube-video-scout', 'workbuddy-hot-asset-harvester');
UPDATE published_experts SET category = 'viral-creation' WHERE category = '' AND slug IN ('workbuddy-viral-title-generator', 'workbuddy-multiplatform-rewriter', 'workbuddy-douyin-viral-alchemist', 'workbuddy-douyin-hook-designer');
UPDATE published_experts SET category = 'data-analysis' WHERE category = '' AND slug IN ('workbuddy-global-hotspot-radar', 'workbuddy-cn-hotspot-radar', 'workbuddy-account-data-analyst');
UPDATE published_experts SET category = 'spoken-script' WHERE category = '' AND slug IN ('workbuddy-viral-video-analyzer', 'workbuddy-shortvideo-storyboard', 'workbuddy-ai-image-prompt', 'workbuddy-ai-video-prompt', 'workbuddy-suno-music-composer');
UPDATE published_experts SET category = 'content-operations' WHERE category = '' AND slug IN ('workbuddy-cn-social-operator', 'workbuddy-global-social-strategist', 'workbuddy-weibo-trend-copywriter', 'workbuddy-xiaohongshu-note-writer');
UPDATE published_experts SET category = 'office-collaboration' WHERE category = '' AND slug IN ('workbuddy-official-letter-writer', 'workbuddy-work-report-assistant', 'workbuddy-meeting-minutes-assistant');
UPDATE _schema_version SET version = 28;
