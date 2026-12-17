import { it, expect } from "vitest";
import { hotspotReference } from "./reference";
import { stageReference } from "@/services/mediaReference";
import { vi, afterEach } from "vitest";

afterEach(() => vi.unstubAllGlobals());
it("keeps actual zeroes, reports and trend points without unrelated properties", () => {
  const detail = {
    title: "事件",
    eventId: "7",
    heat: 0,
    heatChange: -4,
    heatTrend: [{ value: 2 }],
    relatedArticles: [{ title: "报道", source: "来源", token: "private" }],
    token: "private",
  };
  const ref = hotspotReference(detail, [{ time: "12:00", value: 0 }]);
  expect(ref.fields["当前热度"]).toBe("0");
  expect(ref.fields["热度变化"]).toBe("-4");
  expect(ref.fields["热度趋势"]).toContain("12:00");
  expect(ref.fields["相关报道"]).toContain("来源");
  expect(JSON.stringify(ref)).not.toContain("private");
  expect(hotspotReference(detail, []).fields["热度趋势"]).toContain(
    '"value":2',
  );
});
it.each(["embedded", "dashboard"])(
  "exposes only an opaque id on the %s chat URL",
  async (chat) => {
    vi.stubGlobal("window", { location: { search: "?chat=" + chat } });
    const store = vi.fn();
    vi.stubGlobal("sessionStorage", { setItem: store });
    const request = vi
      .fn()
      .mockResolvedValue(Response.json({ id: "abc", proof: "proof" }));
    vi.stubGlobal("fetch", request);
    const result = await stageReference(
      hotspotReference(
        { eventId: "42", title: "事件", summary: "独家资料" },
        [],
      ),
      new AbortController().signal,
    );
    expect(request.mock.calls[0][1].body).toContain("独家资料");
    expect(store).toHaveBeenCalledWith("mediabuddy.reference.abc", "proof");
    expect(result).toBe(
      (chat === "embedded" ? "/embed/dyxz/" : "/chat") + "#media-reference=abc",
    );
  },
);

it("returns an unmarked PC link to dashboard even in a narrow window", async () => {
  vi.stubGlobal("window", { location: { search: "" }, innerWidth: 480 });
  const { chatHome } = await import("@/services/mediaReference");
  expect(chatHome()).toBe("/chat");
});
