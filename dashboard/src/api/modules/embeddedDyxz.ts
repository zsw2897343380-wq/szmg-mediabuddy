import { request } from "../request";
import type { OctopUser } from "./auth";

export const embeddedDyxzApi = {
  session: (signal: AbortSignal) => request<OctopUser>("/auth/me", { signal }),
  defaultAgent: (signal?: AbortSignal) =>
    request<{ agent_id: string }>("/agents/default", {
      method: "POST",
      signal,
    }),
};
