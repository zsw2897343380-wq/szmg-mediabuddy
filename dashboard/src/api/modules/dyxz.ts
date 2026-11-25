import { request } from "../request";
import type { LoginResult } from "./auth";

export const dyxzApi = {
  status: () => request<{ enabled: boolean }>("/auth/dyxz/status"),
  exchange: (credential: { token: string; uid: string }) =>
    request<LoginResult>("/auth/dyxz/exchange", {
      method: "POST",
      body: JSON.stringify(credential),
    }),
};
