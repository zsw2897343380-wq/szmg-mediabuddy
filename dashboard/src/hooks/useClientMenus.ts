import { useEffect, useState } from "react";
import {
  clientMenusApi,
  CLIENT_MENUS_CHANGED,
  type MenuConfig,
} from "../api/modules/clientMenus";

/** Keep the last good publication on refresh errors; drafts never reach consumers. */
export function useClientMenus() {
  const [config, setConfig] = useState<MenuConfig | null>(null);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    const refresh = () => {
      const current = ++sequence;
      void clientMenusApi
        .published()
        .then((data) => {
          if (active && current === sequence) setConfig(data);
        })
        .catch(() => {
          /* Preserve the last publication or built-in defaults. */
        });
    };
    refresh();
    window.addEventListener(CLIENT_MENUS_CHANGED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener(CLIENT_MENUS_CHANGED, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return config;
}
