import { useEffect, useState } from "react";
import {
  clientMenusApi,
  CLIENT_MENUS_CHANGED,
  type MenuConfig,
} from "../api/modules/clientMenus";

/** Keep the last good publication on refresh errors; drafts never reach consumers. */
export function useClientMenuPublication() {
  const [config, setConfig] = useState<MenuConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    const refresh = () => {
      const current = ++sequence;
      setLoading(true);
      void clientMenusApi
        .published()
        .then((data) => {
          if (active && current === sequence) {
            setConfig(data);
            setError(false);
          }
        })
        .catch(() => {
          if (active && current === sequence) setError(true);
        })
        .finally(() => {
          if (active && current === sequence) setLoading(false);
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
  return { config, loading, error };
}

export function useClientMenus() {
  return useClientMenuPublication().config;
}
