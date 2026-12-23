import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatStartersApi } from "../api/modules/chatStarters";
import { starterFixture } from "./chatStarters.fixture";
import { useChatStarters } from "./useChatStarters";

vi.mock("../api/modules/chatStarters", () => ({
  chatStartersApi: { published: vi.fn(), h5: vi.fn() },
}));

beforeEach(() => {
  vi.mocked(chatStartersApi.published).mockResolvedValue(
    structuredClone(starterFixture),
  );
});

async function setup(key = "agent/new") {
  const hook = renderHook(({ key }) => useChatStarters(key), {
    initialProps: { key },
  });
  await waitFor(() => expect(hook.result.current.config).not.toBeNull());
  return hook;
}

describe("explicit chat scene selection", () => {
  it("does not select a link and clears a scene republished as a link", async () => {
    const config = structuredClone(starterFixture);
    config.modes[0].capsules[0].h5_url = "https://example.com/h5";
    vi.mocked(chatStartersApi.published).mockResolvedValue(config);
    const { result } = await setup();
    act(() => result.current.selectCapsule("apec"));
    act(() => result.current.selectCapsule(config.modes[0].capsules[0].id));
    expect(result.current.capsuleId).toBe("apec");
    config.modes[0].capsules[1].h5_url = "https://example.com/other";
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.capsule).toBeUndefined());
    expect(result.current.capsuleId).toBe("");
  });
  it("keeps an existing thread free of new defaults", async () => {
    const { result } = await setup();
    expect(result.current.mode?.id).toBe("media");
    expect(result.current.displayMode?.id).toBe("media");
    expect(result.current.capsule).toBeUndefined();
    expect(result.current.capsuleId).toBeUndefined();
    act(() => result.current.selectMode("media"));
    expect(result.current.mode).toBeUndefined();
    expect(result.current.capsule).toBeUndefined();
    expect(result.current.capsuleId).toBe("");
  });

  it("selects a visible capsule without requiring a mode selection", async () => {
    const { result } = await setup();
    act(() => result.current.selectMode("media"));
    act(() => result.current.selectCapsule("apec"));
    expect(result.current.mode).toBeUndefined();
    expect(result.current.capsuleId).toBe("apec");
    act(() => result.current.selectCapsule(""));
    expect(result.current.capsule).toBeUndefined();
    expect(result.current.displayMode?.id).toBe("media");
  });

  it("requires an explicit capsule and clears it when switching or deselecting modes", async () => {
    const { result } = await setup();
    act(() => result.current.selectMode("media"));
    act(() => result.current.selectCapsule("apec"));
    expect(result.current.capsuleId).toBe("apec");
    act(() => result.current.selectCapsule(""));
    expect(result.current.capsule).toBeUndefined();
    act(() => result.current.selectCapsule("apec"));
    act(() => result.current.selectMode("news"));
    expect(result.current.mode?.id).toBe("news");
    expect(result.current.capsule).toBeUndefined();
    act(() => result.current.selectMode("news"));
    expect(result.current.mode).toBeUndefined();
  });

  it("resets an existing conversation without overriding its scene", async () => {
    const { result } = await setup();
    act(() => result.current.selectMode("news"));
    act(() => result.current.selectCapsule("writing"));
    act(() => result.current.reset());
    expect(result.current.mode?.id).toBe("media");
    expect(result.current.capsule).toBeUndefined();
    expect(result.current.capsuleId).toBeUndefined();
  });

  it("isolates selections and explicit clearing between conversations", async () => {
    const { result, rerender } = await setup();
    act(() => result.current.selectMode("media"));
    act(() => result.current.selectCapsule("apec"));
    rerender({ key: "agent/thread-1" });
    expect(result.current.mode?.id).toBe("media");
    expect(result.current.capsuleId).toBeUndefined();
    act(() => result.current.selectCapsule(""));
    expect(result.current.capsuleId).toBe("");
    rerender({ key: "agent/thread-2" });
    expect(result.current.capsuleId).toBeUndefined();
    rerender({ key: "other-agent/new" });
    expect(result.current.capsule).toBeUndefined();
  });

  it("does not fall back to another capsule or mode when publication removes a selection", async () => {
    const { result } = await setup();
    act(() => result.current.selectMode("news"));
    act(() => result.current.selectMode("media"));
    act(() => result.current.selectCapsule("apec"));
    const config = structuredClone(starterFixture);
    config.modes[0].capsules = config.modes[0].capsules.filter(
      (c) => c.id !== "apec",
    );
    vi.mocked(chatStartersApi.published).mockResolvedValue(config);
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.capsule).toBeUndefined());
    expect(result.current.capsuleId).toBe("");
    vi.mocked(chatStartersApi.published).mockResolvedValue({
      ...config,
      modes: [config.modes[1]],
    });
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.mode).toBeUndefined());
    expect(result.current.capsuleId).toBe("");
  });
});

it("discards late H5 data and resets selection across identities", async () => {
  let finish!: (data: typeof starterFixture) => void;
  vi.mocked(chatStartersApi.h5)
    .mockResolvedValueOnce(starterFixture)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce({ ...starterFixture, modes: [] });
  const { result, rerender } = renderHook(
    ({ name }) => useChatStarters("same", name),
    { initialProps: { name: "one" } },
  );
  await waitFor(() => expect(result.current.mode?.id).toBe("media"));
  act(() => result.current.selectCapsule("apec"));
  rerender({ name: "two" });
  expect(result.current.config).toBeNull();
  expect(result.current.capsuleId).toBeUndefined();
  rerender({ name: "three" });
  await waitFor(() => expect(result.current.config?.modes).toEqual([]));
  await act(async () => finish(starterFixture));
  expect(result.current.config?.modes).toEqual([]);
});

it("uses published defaults for fresh desktop chats and leaves follow-ups alone", async () => {
  const { result, rerender } = renderHook(
    ({ thread }) => useChatStarters(thread, undefined, !thread),
    { initialProps: { thread: "" } },
  );
  await waitFor(() => expect(result.current.capsule?.id).toBe("apec"));
  expect(result.current.capsuleId).toBe("apec");
  act(() => result.current.selectCapsule(""));
  expect(result.current.capsuleId).toBe("");
  act(() => result.current.selectMode("news"));
  expect(result.current.capsule?.id).toBe("writing");
  act(() => result.current.reset());
  expect(result.current.capsuleId).toBe("apec");
  rerender({ thread: "thread-1" });
  expect(result.current.capsule).toBeUndefined();
  expect(result.current.capsuleId).toBeUndefined();
});
