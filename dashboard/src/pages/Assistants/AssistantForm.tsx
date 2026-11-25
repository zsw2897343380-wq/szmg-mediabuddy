import { useEffect, useState } from "react";
import { Alert, Button, Drawer, Spin } from "antd";
import { useTranslation } from "react-i18next";
import type { OctopAgent } from "../../context/AgentContext";
import { octopAgentsApi } from "../../api/modules/octopAgents";
import { apiErrorMessage } from "../../utils/apiError";
import EditAgentDrawer from "../Experts/components/EditAgentDrawer";
import CreateFromExpertDrawer, {
  type CreateFromTemplateSource,
} from "../Experts/components/CreateFromExpertDrawer";

export default function AssistantForm({
  open,
  agent,
  onClose,
  onSaved,
}: {
  open: boolean;
  agent: OctopAgent | null;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [source, setSource] = useState<CreateFromTemplateSource | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setSource(null);
    setError("");
    if (!open || agent) return;
    let cancelled = false;
    void octopAgentsApi
      .defaultExpert()
      .then((expert) => {
        if (!cancelled) setSource({ kind: "builtin", expert });
      })
      .catch((err) => {
        if (!cancelled)
          setError(apiErrorMessage(err, t("assistants.resourcesFailed"), t));
      });
    return () => {
      cancelled = true;
    };
  }, [open, agent, revision, t]);
  if (agent)
    return (
      <EditAgentDrawer
        open={open}
        agent={agent}
        onClose={onClose}
        onSaved={(updated) => {
          onClose();
          void onSaved(updated.agent_id);
        }}
      />
    );
  if (!source)
    return (
      <Drawer open={open} title={t("assistants.create")} onClose={onClose}>
        {error ? (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button onClick={() => setRevision((v) => v + 1)}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : (
          <Spin />
        )}
      </Drawer>
    );
  return (
    <CreateFromExpertDrawer
      open={open}
      source={source}
      lang={i18n.language.startsWith("zh") ? "zh" : "en"}
      onClose={onClose}
      onCreated={(id) => {
        onClose();
        void onSaved(id);
      }}
    />
  );
}
