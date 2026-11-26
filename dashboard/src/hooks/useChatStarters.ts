import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  chatStartersApi,
  type StarterConfig,
  type StarterMode,
} from "../api/modules/chatStarters";
import { apiErrorMessage } from "../utils/apiError";

export function defaultCapsule(mode?: StarterMode) {
  return (
    mode?.capsules.find((c) => c.id === mode.default_capsule_id) ??
    mode?.capsules[0]
  );
}

export function useChatStarters() {
  const { t, i18n } = useTranslation();
  const translator = useRef(t);
  translator.current = t;
  const [config, setConfig] = useState<StarterConfig | null>(null);
  const [modeId, setModeId] = useState("");
  const [capsuleId, setCapsuleId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    chatStartersApi
      .published()
      .then((data) => {
        if (active) setConfig(data);
      })
      .catch((e) => {
        if (active)
          setError(
            apiErrorMessage(
              e,
              translator.current("chatStarters.loadFailed"),
              translator.current,
            ),
          );
      });
    return () => {
      active = false;
    };
  }, [version, i18n.language]);
  const mode = config?.modes.find((m) => m.id === modeId) ?? config?.modes[0];
  const capsule =
    capsuleId === ""
      ? undefined
      : mode?.capsules.find((c) => c.id === capsuleId) ?? defaultCapsule(mode);
  const selectMode = (id: string) => {
    setModeId(id);
    setCapsuleId(null);
  };
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const label = (zh: string, en?: string) =>
    i18n.language.startsWith("zh") ? zh : en || zh;
  return {
    config,
    mode,
    capsule,
    selectMode,
    selectCapsule: setCapsuleId,
    label,
    error,
    reload,
  };
}
export type ChatStarters = ReturnType<typeof useChatStarters>;
