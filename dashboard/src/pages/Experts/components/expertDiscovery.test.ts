import { describe, expect, it } from "vitest";
import type { OctopAgent } from "../../../context/AgentContext";
import type { PublishedExpert } from "../../../api/modules/publishedExperts";
import type { MarketExpert } from "../../../api/modules/expertMarket";
import {
  discoveryExpert,
  filterDiscoveryExperts,
  matchesInstalledSource,
  mediaCategoryForSlug,
  orderMediaExperts,
} from "./expertDiscovery";

const published = (slug: string, extra: Partial<PublishedExpert> = {}) =>
  ({
    id: slug,
    slug,
    name: slug,
    description: "媒体内容",
    created_at: "2026-01-01T00:00:00Z",
    ...extra,
  }) as PublishedExpert;
const entry = (slug: string, extra: Partial<PublishedExpert> = {}) =>
  discoveryExpert(
    { kind: "published", expert: published(slug, extra) },
    [],
    "zh",
  );

describe("expert discovery", () => {
  it("maps all nine media category boundaries and leaves unknown templates uncategorized", () => {
    const slugs = [
      "global-topic-planner",
      "info-distillation",
      "hot-news-writer",
      "multi-engine-search",
      "viral-title-generator",
      "global-hotspot-radar",
      "viral-video-analyzer",
      "cn-social-operator",
      "official-letter-writer",
    ];
    expect(
      slugs.map((slug) => mediaCategoryForSlug(`workbuddy-${slug}`)),
    ).toEqual([
      "topic-planning",
      "outline-planning",
      "article-production",
      "fact-checking",
      "viral-creation",
      "data-analysis",
      "spoken-script",
      "content-operations",
      "office-collaboration",
    ]);
    expect(mediaCategoryForSlug("workbuddy-meeting-minutes-assistant")).toBe(
      "office-collaboration",
    );
    expect(mediaCategoryForSlug("workbuddy-unknown")).toBe("");
  });
  it("preserves catalog order without mutating API results", () => {
    const items = [
      entry("workbuddy-unknown"),
      entry("workbuddy-hot-news-writer"),
      entry("workbuddy-global-topic-planner"),
    ];
    expect(
      orderMediaExperts(items).map((item) => item.source.expert.slug),
    ).toEqual([
      "workbuddy-global-topic-planner",
      "workbuddy-hot-news-writer",
      "workbuddy-unknown",
    ]);
    expect(items[0].source.expert.slug).toBe("workbuddy-unknown");
  });
  it("combines search with category and sorts a copy", () => {
    const items = [
      entry("workbuddy-hot-news-writer", {
        name: "News",
        created_at: "2026-01-01",
      }),
      entry("workbuddy-manuscript-polish-editor", {
        name: "Edit",
        created_at: "2026-02-01",
      }),
    ];
    items[1].installedCount = 2;
    expect(
      filterDiscoveryExperts(items, " news ", "article-production", "reco"),
    ).toEqual([items[0]]);
    expect(
      filterDiscoveryExperts(items, "news", "topic-planning", "reco"),
    ).toEqual([]);
    expect(filterDiscoveryExperts(items, "", "", "popular")[0]).toBe(items[1]);
    expect(filterDiscoveryExperts(items, "", "", "newest")[0]).toBe(items[1]);
    expect(items[0].name).toBe("News");
  });
  it("matches current main publication IDs and market template IDs", () => {
    const expert = published("workbuddy-global-topic-planner");
    const source = { kind: "published" as const, expert };
    expect(
      matchesInstalledSource(
        { published_expert_id: expert.id } as OctopAgent,
        source,
      ),
    ).toBe(true);
    expect(
      matchesInstalledSource(
        { config: { published_expert_id: expert.id } } as OctopAgent,
        source,
      ),
    ).toBe(true);
    expect(
      matchesInstalledSource(
        { template_name: expert.id } as OctopAgent,
        source,
      ),
    ).toBe(false);
    const market = {
      kind: "market" as const,
      expert: {
        id: "skillhub:writer",
        slug: "writer",
        label: { en: "Writer" },
        description: { en: "Draft" },
      } as MarketExpert,
    };
    expect(
      matchesInstalledSource(
        { template_name: "skillhub:writer" } as OctopAgent,
        market,
      ),
    ).toBe(true);
    expect(discoveryExpert(market, [], "zh").name).toBe("Writer");
  });
});
