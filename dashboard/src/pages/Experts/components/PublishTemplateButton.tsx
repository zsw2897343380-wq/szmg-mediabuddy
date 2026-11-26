import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Tooltip } from "antd";
import { Upload } from "lucide-react";
import type { PublishedExpert } from "../../../api/modules/publishedExperts";
import type { OctopAgent } from "../../../context/AgentContext";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { userCan } from "../../../utils/permissions";
import styles from "../index.module.less";

interface PublishTemplateButtonProps {
  agent: OctopAgent;
  published: PublishedExpert | null;
  onChanged: () => void;
  buttonClassName?: string;
}

export default function PublishTemplateButton({
  agent,
  buttonClassName = styles.agentCard2NameActionBtn,
}: PublishTemplateButtonProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useCurrentUser();
  if (!userCan(user, "shared_experts_manage")) return null;
  return (
    <Tooltip title={t("sharedExperts.title")}>
      <button
        type="button"
        className={buttonClassName}
        aria-label={t("sharedExperts.title")}
        onClick={() =>
          navigate(
            `/admin/shared-experts?agent=${encodeURIComponent(agent.agent_id)}`,
          )
        }
      >
        <Upload size={12} />
      </button>
    </Tooltip>
  );
}
