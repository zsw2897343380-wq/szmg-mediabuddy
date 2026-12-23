import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  chatStartersApi,
  type StarterConfig,
} from "../api/modules/chatStarters";
import { apiErrorMessage } from "../utils/apiError";

// undefined selects desktop. H5 waits for a verified identity.
export function useChatStarters(
  key = "",
  h5Username?: string | null,
  isNewChat = false,
) {
  const conversationKey = JSON.stringify([key, h5Username]);
  const { t, i18n } = useTranslation();
  const translator = useRef(t);
  translator.current = t;
  const [loaded, setLoaded] = useState<{
    username?: string | null;
    data: StarterConfig;
  }>();
  const config = loaded && loaded.username === h5Username ? loaded.data : null;
  const [storedSelection, setSelection] = useState({
    conversationKey,
    modeId: null as string | null,
    capsuleId: null as string | null,
  });
  // Reset before rendering a different conversation so a stale selection can
  // never reach its composer. null means inherit; "" explicitly clears a scene.
  const selection =
    storedSelection.conversationKey === conversationKey
      ? storedSelection
      : { conversationKey, modeId: null, capsuleId: null };
  if (selection !== storedSelection) setSelection(selection);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    if (h5Username !== undefined) {
      setLoaded(undefined);
    }
    if (h5Username === null) return;
    const feed =
      h5Username === undefined
        ? chatStartersApi.published()
        : chatStartersApi.h5();
    feed
      .then((data) => {
        if (active) setLoaded({ username: h5Username, data });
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
  }, [version, i18n.language, h5Username]);
  const mode =
    selection.modeId === null
      ? config?.modes[0]
      : config?.modes.find((m) => m.id === selection.modeId);
  const displayMode = mode ?? config?.modes[0];
  // Defaults apply only to new chats. An explicit empty choice stays empty.
  const selectedId =
    selection.capsuleId ?? (isNewChat ? mode?.default_capsule_id : undefined);
  const capsule = displayMode?.capsules.find(
    (c) => c.enabled && c.id === selectedId && !c.h5_url,
  );
  const selectMode = (id: string) => {
    setSelection({
      conversationKey,
      modeId: mode?.id === id ? "" : id,
      capsuleId: isNewChat && mode?.id !== id ? null : "",
    });
  };
  const selectCapsule = (id: string) => {
    if (displayMode?.capsules.some((c) => c.id === id && c.h5_url)) return;
    setSelection({ ...selection, capsuleId: id });
  };
  const reset = useCallback(
    () => setSelection({ conversationKey, modeId: null, capsuleId: null }),
    [conversationKey],
  );
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const label = (zh: string, en?: string) =>
    i18n.language.startsWith("zh") ? zh : en || zh;
  return {
    config,
    mode,
    displayMode,
    capsule,
    selectMode,
    selectCapsule,
    capsuleId: selectedId == null ? undefined : capsule?.id ?? "",
    reset,
    label,
    error,
    reload,
  };
}
export type ChatStarters = ReturnType<typeof useChatStarters>;
