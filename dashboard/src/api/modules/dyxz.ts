import { request } from "../request";
import type { LoginResult, LoginResponse } from "./auth";

export const dyxzApi = {
  status: () =>
    request<{ enabled: boolean; environment: "test" | "prod" }>(
      "/auth/dyxz/status",
    ),
  guest: (signal: AbortSignal) =>
    request<LoginResponse>("/auth/dyxz/guest", {
      method: "POST",
      cache: "no-store",
      signal,
    }),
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
