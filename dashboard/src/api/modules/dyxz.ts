import { request } from "../request";
import type { LoginResult } from "./auth";

export const dyxzApi = {
  status: () => request<{ enabled: boolean }>("/auth/dyxz/status"),
  exchange: (
    credential: { token: string; uid: string },
    signal?: AbortSignal,
  ) =>
    request<LoginResult>("/auth/dyxz/exchange", {
      method: "POST",
      body: JSON.stringify(credential),
      signal,
    }),
};
