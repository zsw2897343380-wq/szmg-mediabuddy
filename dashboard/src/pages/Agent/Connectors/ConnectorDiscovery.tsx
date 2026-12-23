import { useState } from "react";
import { Button, Input, Spin } from "antd";
import { ArrowUpRight, Plus, RefreshCw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ConnectorCatalogEntry,
  ConnectorInstance,
} from "../../../api/modules/connectors";
import { CapabilityHeaderActions } from "../../CapabilityCenter/HeaderActions";
import { ConnectorLogo } from "./connectorDefs";
import { isDyxzEmbedded } from "../../../api/embeddedSession";
import ResourceDrawer from "../../CapabilityCenter/ResourceDrawer";
import { useNavigate } from "react-router-dom";
import styles from "./discovery.module.less";

interface Props {
  catalog: ConnectorCatalogEntry[];
  showCatalog?: boolean;
  instances: ConnectorInstance[];
  loading: boolean;
  canCustom: boolean;
  canConnect: boolean;
  userId: number | undefined;
  onCustom: () => void;
  onRefresh: () => void;
  onConfigure: (
    entry: ConnectorCatalogEntry,
    instance: ConnectorInstance | null,
  ) => void;
  onEditCustom: (instance: ConnectorInstance) => void;
}

export default function ConnectorDiscovery({
  catalog,
  showCatalog = true,
  instances,
  loading,
  canCustom,
  canConnect,
  userId,
  onCustom,
  onRefresh,
  onConfigure,
  onEditCustom,
}: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const h5 = isDyxzEmbedded();
  const [selected, setSelected] = useState<{
    entry?: ConnectorCatalogEntry;
    instance?: ConnectorInstance;
    configure?: () => void;
  }>();
  const { entry: detail, instance: current, configure } = selected ?? {};
  const active = current?.status === "active";
  const needle = query.trim().toLowerCase();
  const matches = (...text: (string | null | undefined)[]) =>
    text.some((part) => (part ?? "").toLowerCase().includes(needle));
  const visibleInstances = instances.filter((item) =>
    matches(item.display_name, item.description, item.kind),
  );
  const visibleCatalog = (showCatalog ? catalog : []).filter((item) =>
    matches(item.name, item.description, item.kind),
  );
  return (
    <div className={styles.discovery}>
      <CapabilityHeaderActions resource="connectors">
        <Input
          aria-label={t("capabilityCenter.searchConnectors")}
          placeholder={t("capabilityCenter.searchConnectors")}
          prefix={<Search size={16} />}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          allowClear
        />
        {canCustom && (
          <Button icon={<Plus size={16} />} onClick={onCustom}>
            {t("connectors.tabCustom")}
          </Button>
        )}
        <Button
          aria-label={t("common.refresh")}
          title={t("common.refresh")}
          icon={<RefreshCw size={16} />}
          loading={loading}
          onClick={onRefresh}
        />
      </CapabilityHeaderActions>
      {loading ? (
        <div className={styles.empty}>
          <Spin />
        </div>
      ) : (
        <div className={styles.grid}>
          {visibleInstances.map((instance) => {
            const entry = catalog.find((item) => item.kind === instance.kind);
            const editable =
              !instance.company &&
              instance.can_manage &&
              (entry != null ||
                (canCustom &&
                  instance.kind === "custom-mcp" &&
                  instance.owner_user_id === userId));
            const edit = () =>
              entry ? onConfigure(entry, instance) : onEditCustom(instance);
            return (
              <article className={styles.card} key={instance.instance_id}>
                <button
                  className={styles.main}
                  disabled={!h5 && !editable}
                  onClick={() =>
                    h5
                      ? setSelected({
                          entry,
                          instance,
                          configure: editable ? edit : undefined,
                        })
                      : edit()
                  }
                >
                  <span className={styles.icon}>
                    <ConnectorLogo
                      kind={instance.kind}
                      icon={entry?.icon}
                      size={40}
                    />
                  </span>
                  <span className={styles.identity}>
                    <span className={styles.name}>{instance.display_name}</span>
                    <span className={styles.description}>
                      {instance.description ||
                        entry?.description ||
                        instance.kind}
                    </span>
                  </span>
                  <span className={styles.status}>
                    {instance.company && (
                      <span>{t("sharedConnectors.badge")}</span>
                    )}
                    {instance.status === "active"
                      ? t("common.enabled")
                      : t("common.disabled")}
                    <ArrowUpRight size={14} aria-hidden />
                  </span>
                </button>
              </article>
            );
          })}
          {visibleCatalog.map((entry) => (
            <article className={styles.card} key={entry.kind}>
              <button
                className={styles.main}
                disabled={!h5 && (!canConnect || entry.phase !== "available")}
                onClick={() =>
                  h5
                    ? setSelected({
                        entry,
                        configure:
                          canConnect && entry.phase === "available"
                            ? () => onConfigure(entry, null)
                            : undefined,
                      })
                    : onConfigure(entry, null)
                }
              >
                <span className={styles.icon}>
                  <ConnectorLogo
                    kind={entry.kind}
                    icon={entry.icon}
                    size={40}
                  />
                </span>
                <span className={styles.identity}>
                  <span className={styles.name}>{entry.name}</span>
                  <span className={styles.description}>
                    {entry.description}
                  </span>
                </span>
                {h5 ? (
                  <ArrowUpRight size={16} aria-hidden />
                ) : (
                  <Plus size={16} aria-hidden />
                )}
              </button>
            </article>
          ))}
          {!visibleInstances.length && !visibleCatalog.length && (
            <p className={styles.empty}>{t("connectors.categoryEmpty")}</p>
          )}
        </div>
      )}
      {selected && (
        <ResourceDrawer
          name={current?.display_name || detail?.name || ""}
          icon={
            <ConnectorLogo
              kind={current?.kind ?? detail?.kind ?? ""}
              icon={detail?.icon}
              size={40}
            />
          }
          subtitle={
            current
              ? t(active ? "common.enabled" : "common.disabled")
              : detail?.phase === "coming_soon"
              ? t("common.comingSoon")
              : !canConnect && !instances.length
              ? undefined
              : instances.some(
                  (i) => i.kind === detail?.kind && i.status === "active",
                )
              ? t("connectors.configuredBadge")
              : t("embedded.disconnected")
          }
          description={current?.description || detail?.description}
          onClose={() => setSelected(undefined)}
          actions={
            configure || active ? (
              <div
                style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}
              >
                {configure && (
                  <Button
                    type={active ? "default" : "primary"}
                    onClick={() => {
                      setSelected(undefined);
                      configure();
                    }}
                  >
                    <span>
                      {t(current ? "common.edit" : "embedded.connect")}
                    </span>
                  </Button>
                )}
                {active && <BackToChat />}
              </div>
            ) : undefined
          }
        >
          {active && <p>{t("embedded.connectorGuide")}</p>}
          {configure && detail?.auth_hint && <p>{detail.auth_hint}</p>}
          {detail?.doc_url && /^https?:\/\//i.test(detail.doc_url) && (
            <a target="_blank" rel="noreferrer" href={detail.doc_url}>
              {t("embedded.instructions")}
            </a>
          )}
        </ResourceDrawer>
      )}
    </div>
  );
}

function BackToChat() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return (
    <Button type="primary" onClick={() => navigate("/")}>
      {t("embedded.backChat")}
    </Button>
  );
}
