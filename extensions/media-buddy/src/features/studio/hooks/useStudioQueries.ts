import { useAsyncData } from "@/hooks/useAsyncData";
import { studioApi } from "../api/studio.api";
import {
  STUDIO_LIBRARY_PAGE_SIZE,
  STUDIO_RECORD_PAGE_SIZE,
} from "../model/constants";
import { mergeVoices } from "../model/studio.utils";
import type { Human, StudioQuery, Voice } from "../model/types";

export function useStudioRecords(
  video: boolean,
  query: StudioQuery,
  pageNum: number,
) {
  return useAsyncData(
    () =>
      studioApi.records(video, {
        ...query,
        pageNum,
        pageSize: STUDIO_RECORD_PAGE_SIZE,
      }),
    JSON.stringify([video, query, pageNum]),
  );
}

export function useStudioHumans(tags: string, pageNum: number) {
  return useAsyncData(
    () => studioApi.humans(tags, pageNum, STUDIO_LIBRARY_PAGE_SIZE),
    JSON.stringify(["humans", tags, pageNum]),
  );
}

export function useStudioVoiceOptions(
  human: Human | undefined,
  all: boolean,
  term: string,
  pageNum: number,
  enabled: boolean,
) {
  const linked = Boolean(human) && !all;
  const key = linked && human ? `linked:${human.id}` : `all:${term}`;
  const query = useAsyncData(
    async (): Promise<{ key: string; rows: Voice[]; total: number }> => {
      if (!linked || !human) {
        const page = await studioApi.voices(
          term,
          pageNum,
          STUDIO_LIBRARY_PAGE_SIZE,
        );
        return { key, rows: page.rows, total: page.total };
      }
      const { exclusives, generals } = await studioApi.linked(
        human.id,
        pageNum,
        STUDIO_LIBRARY_PAGE_SIZE,
      );
      const merged = mergeVoices(exclusives, generals);
      const filtered = term
        ? merged.filter((voice) =>
            voice.name?.toLowerCase().includes(term.toLowerCase()),
          )
        : merged;
      const start = (pageNum - 1) * STUDIO_LIBRARY_PAGE_SIZE;
      return {
        key,
        rows: filtered.slice(start, start + STUDIO_LIBRARY_PAGE_SIZE),
        total: filtered.length,
      };
    },
    JSON.stringify(["voices", key, pageNum]),
    { enabled },
  );
  return { ...query, linked, key };
}
