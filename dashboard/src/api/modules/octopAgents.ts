import { request, requestUpload } from "../request";

export const octopAgentsApi = {
  defaultExpert: () =>
    request<{
      id: string;
      label: { zh?: string; en?: string };
      description: { zh?: string; en?: string };
    }>("/experts/default"),
  remove: (agentId: string) =>
    request<void>(`/agents/${encodeURIComponent(agentId)}`, {
      method: "DELETE",
    }),
  setRunning: (agentId: string, running: boolean) =>
    request<void>(
      `/agents/${encodeURIComponent(agentId)}/${running ? "start" : "stop"}`,
      { method: "POST" },
    ),
  markRead: (agentId: string) =>
    request<void>(`/agents/${encodeURIComponent(agentId)}/read`, {
      method: "POST",
    }),

  uploadAvatar: (agentId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return requestUpload<{ icon_url: string }>(
      `/agents/${encodeURIComponent(agentId)}/avatar`,
      body,
    );
  },

  deleteAvatar: (agentId: string) =>
    request<void>(`/agents/${encodeURIComponent(agentId)}/avatar`, {
      method: "DELETE",
    }),
};
