import { afterEach, expect, it, vi } from "vitest";
import { stageReference } from "./mediaReference";

afterEach(() => vi.unstubAllGlobals());
const transfer = () =>
  stageReference(
    { kind: "news", title: "示例", fields: { 正文: "内容" } },
    new AbortController().signal,
  );

it.each([
  [403, "403"],
  [413, "128 KB"],
  [422, "格式"],
  [429, "繁忙"],
  [502, "502"],
] as const)(
  "explains HTTP %s before touching session storage",
  async (status, message) => {
    const setItem = vi.fn();
    vi.stubGlobal("sessionStorage", { setItem });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status })),
    );
    await expect(transfer()).rejects.toThrow(message);
    expect(setItem).not.toHaveBeenCalled();
  },
);
it("reports storage failure only when saving the proof fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ id: "opaque", proof: "proof" })),
  );
  vi.stubGlobal("sessionStorage", {
    setItem() {
      throw new Error("blocked");
    },
  });
  await expect(transfer()).rejects.toThrow("浏览器存储");
});
