import { useEffect, useState } from "react";
import { pluginsApi, type PluginAppItem } from "../api/modules/plugins";
import { PLUGINS_CHANGED_EVENT } from "../pages/Admin/Plugins/pluginsEvents";

export function usePluginApps(userId: number | undefined) {
  const [pluginApps, setPluginApps] = useState<PluginAppItem[]>([]);
  useEffect(() => {
    if (userId == null) {
      setPluginApps([]);
      return;
    }
    let cancelled = false;
    const loadPluginApps = () => {
      void pluginsApi
        .listApps()
        .then((apps) => {
          if (!cancelled) setPluginApps(apps);
        })
        .catch(() => {
          /* plugin apps are optional */
        });
    };
    loadPluginApps();
    window.addEventListener(PLUGINS_CHANGED_EVENT, loadPluginApps);
    return () => {
      cancelled = true;
      window.removeEventListener(PLUGINS_CHANGED_EVENT, loadPluginApps);
    };
  }, [userId]);

  return pluginApps;
}
