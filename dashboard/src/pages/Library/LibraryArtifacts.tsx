import { useEffect, useState } from "react";
import { Alert, Button, Select, Spin } from "antd";
import { File, Folder } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  libraryApi,
  type LibraryArtifact,
  type LibraryItem,
} from "../../api/modules/library";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";

export default function LibraryArtifacts({
  onImported,
}: {
  onImported: (item: LibraryItem) => void;
}) {
  const { t } = useTranslation();
  const { agents } = useAgent();
  const user = useCurrentUser();
  const available = agents.filter(
    (agent) =>
      !agent.bridge &&
      agent.state === "running" &&
      (user?.role === "admin" ||
        agent.is_owner === true ||
        (user != null && agent.user_id === user.id)),
  );
  const [agentId, setAgentId] = useState<string>();
  const [path, setPath] = useState(".");
  const [items, setItems] = useState<LibraryArtifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const selectedAgent = available.find((agent) => agent.agent_id === agentId);
  const selectedId = selectedAgent?.agent_id;
  useEffect(() => {
    const controller = new AbortController();
    setItems([]);
    setError("");
    if (!selectedId) {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    void libraryApi
      .artifacts(selectedId, path, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setItems(result.items);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(apiErrorMessage(err, t("library.loadFailed"), t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selectedId, path, revision, t]);

  async function importFile(item: LibraryArtifact) {
    if (!selectedAgent || busy) return;
    setBusy(item.path);
    setError("");
    try {
      onImported(
        await libraryApi.importArtifact(
          selectedAgent.agent_id,
          item.path,
          null,
        ),
      );
    } catch (err) {
      setError(apiErrorMessage(err, t("library.actionFailed"), t));
    } finally {
      setBusy(null);
    }
  }
  const segments =
    path === "." ? [] : path.replace(/^\.\//, "").split("/").filter(Boolean);
  return (
    <section aria-label={t("library.localArtifacts")}>
      <p className={styles.muted}>{t("library.artifactsHint")}</p>
      <div className={styles.field}>
        <label htmlFor="library-artifact-agent">
          {t("library.artifactAgent")}
        </label>
        <Select
          id="library-artifact-agent"
          value={selectedAgent?.agent_id}
          disabled={busy !== null}
          onChange={(value) => {
            setAgentId(value);
            setPath(".");
          }}
          placeholder={t("library.artifactAgent")}
          options={available.map((agent) => ({
            value: agent.agent_id,
            label: agent.name,
          }))}
        />
      </div>
      {!available.length && (
        <Alert type="info" message={t("library.noArtifactsAgents")} />
      )}
      {selectedAgent && (
        <nav className={styles.breadcrumbs} aria-label={t("library.location")}>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setPath(".")}
          >
            {selectedAgent.name}
          </button>
          {segments.map((segment, index) => (
            <span key={index}>
              {" "}
              /{" "}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setPath(segments.slice(0, index + 1).join("/"))}
              >
                {segment}
              </button>
            </span>
          ))}
        </nav>
      )}
      {error && (
        <Alert
          className={styles.error}
          type="error"
          message={error}
          action={
            <Button
              disabled={busy !== null}
              onClick={() => setRevision((value) => value + 1)}
            >
              {t("library.retry")}
            </Button>
          }
        />
      )}
      {loading ? (
        <Spin />
      ) : (
        selectedAgent && (
          <ul className={styles.artifactList}>
            {items.map((item) => (
              <li key={item.path}>
                {item.is_dir ? (
                  <button
                    className={styles.fileName}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => setPath(item.path)}
                  >
                    <Folder size={18} />
                    <span>{item.name}</span>
                  </button>
                ) : (
                  <>
                    <span className={styles.artifactName}>
                      <File size={18} />
                      {item.name}
                    </span>
                    <Button
                      loading={busy === item.path}
                      disabled={busy !== null && busy !== item.path}
                      onClick={() => void importFile(item)}
                      aria-label={t("library.importNamed", { name: item.name })}
                    >
                      {t("library.importToLibrary")}
                    </Button>
                  </>
                )}
              </li>
            ))}
            {!items.length && !error && <li>{t("library.noArtifacts")}</li>}
          </ul>
        )
      )}
    </section>
  );
}
