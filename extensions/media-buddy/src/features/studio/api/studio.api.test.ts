import { it, expect, vi, afterEach } from "vitest";
import { taskInput } from "../model/studio.utils";
import { studioApi, streamVideo } from "./studio.api";

const form = {
  name: "样片",
  script: "播报",
  speed: "1",
  scriptId: "2119650399324590081",
};
const voice = { name: "音色", id: "1", timbreNo: "voice" };
const video = {
  ...taskInput(form, voice),
  digitalHumanId: "2",
  digitalHumanName: "主播",
  videoHumanId: "avatar",
  mode: "2D",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads fragmented POST events", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const chunk of [
              'event: progress\r\ndata: {"status":"MA',
              'KING"}\r\n\r',
              '\nevent: result\ndata: {"mediaUrl":"video"}\n\n',
            ]) {
              controller.enqueue(new TextEncoder().encode(chunk));
            }
            controller.close();
          },
        }),
      ),
  );
  const update = vi.fn();
  await streamVideo(video, new AbortController().signal, update);
  expect(update.mock.calls).toEqual([
    [{ status: "MAKING" }],
    [{ status: "SUCCESS", mediaUrl: "video" }],
  ]);
});

it("surfaces errors from events", async () => {
  vi.stubGlobal(
    "fetch",
    async () => new Response("event: error\ndata: 失败\n\n"),
  );
  await expect(
    streamVideo(video, new AbortController().signal, vi.fn()),
  ).rejects.toThrow("失败");
});

it("adds pagination parameters to voice and human queries", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  const request = vi.fn(async (url: string) => {
    if (String(url).includes("/timbre/list")) {
      return Response.json({
        code: 200,
        data: {
          total: 2,
          rows: [
            { id: "1", timbreNo: "v1", name: "音色一" },
            { id: "2", timbreNo: "v2", name: "音色二" },
          ],
        },
      });
    }
    if (String(url).includes("/digital-human/list")) {
      return Response.json({
        code: 200,
        data: {
          total: 1,
          rows: [{ id: "h1", digitalHumanNo: "h1", name: "主播", type: "2D" }],
        },
      });
    }
    return Response.json({ code: 200, data: { exclusives: [], generals: [] } });
  });
  vi.stubGlobal("fetch", request);

  const voices = await studioApi.voices("青年", 2, 10);
  const humans = await studioApi.humans("标签", 1, 10);
  const linked = await studioApi.linked("h1", 2, 10);

  expect(voices).toMatchObject({ total: 2 });
  expect(voices.rows).toHaveLength(2);
  expect(humans.rows).toHaveLength(1);
  expect(linked).toEqual({ exclusives: [], generals: [] });
  const urls = request.mock.calls.map((call) => String(call[0]));
  expect(urls[0]).toContain(
    `/timbre/list?name=${encodeURIComponent("青年")}&pageNum=2&pageSize=10`,
  );
  expect(urls[1]).toContain(
    `/digital-human/list?tagList=${encodeURIComponent("标签")}&pageNum=1&pageSize=10`,
  );
  expect(urls[2]).toContain("/digital-human/h1/timbre?pageNum=2&pageSize=10");
});

it("routes creation, progress, restart and sync", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  const request = vi.fn(async () =>
    Response.json({ code: 200, data: { taskId: "abc" } }),
  );
  vi.stubGlobal("fetch", request);
  await studioApi.create(taskInput(form, voice));
  await studioApi.create(video);
  await studioApi.progress("abc");
  await studioApi.restart("abc");
  await studioApi.sync("abc", { scope: "PERSONAL" });
  expect(
    request.mock.calls.map((call) => String(call.at(0)).split("/").pop()),
  ).toEqual([
    "create-audio",
    "create-task",
    "get-progress",
    "restart?taskId=abc",
    "syncToLibrary?scope=PERSONAL&taskId=abc",
  ]);
});
