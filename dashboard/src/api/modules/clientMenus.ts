import { request } from "../request";
import { getApiUrl } from "../config";

export interface MenuGroup {
  id: string;
  name: string;
  name_en: string;
  enabled: boolean;
}
export interface ClientMenuItem {
  key: string;
  type?: "builtin" | "plugin" | "web";
  name: string;
  name_en: string;
  icon: string;
  enabled: boolean;
  group: string | null;
  url?: string;
  open_mode?: "embed" | "new_tab";
}
export interface MenuSurface {
  menu_visible: boolean;
  root_order?: string[];
  groups: MenuGroup[];
  items: ClientMenuItem[];
}
export interface MenuConfig {
  pc: MenuSurface;
  h5: MenuSurface;
}
export interface MenuState {
  revision: number;
  published_at: string | null;
  draft: MenuConfig;
  published: MenuConfig;
}
export const CLIENT_MENUS_CHANGED = "octop:client-menus-changed";
export const clientMenusApi = {
  published: async (): Promise<MenuConfig> => {
    const response = await fetch(getApiUrl("/client-menus"), {
      cache: "no-store",
      credentials: "omit",
    });
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    return response.json();
  },
  management: () =>
    request<MenuState>("/admin/client-menus", { cache: "no-store" }),
  defaults: () => request<MenuConfig>("/admin/client-menus/defaults"),
  save: (config: MenuConfig, revision: number, publish: boolean) =>
    request<MenuState>(`/admin/client-menus/${publish ? "publish" : "draft"}`, {
      method: publish ? "POST" : "PUT",
      body: JSON.stringify({ config, revision }),
    }),
};
