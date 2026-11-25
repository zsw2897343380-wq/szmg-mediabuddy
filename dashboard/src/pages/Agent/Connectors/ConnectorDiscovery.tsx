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
import styles from "./discovery.module.less";

interface Props {
  catalog: ConnectorCatalogEntry[];
  showCatalog?: boolean;
  instances: ConnectorInstance[];
  loading: boolean;
  canCustom: boolean;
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
  userId,
  onCustom,
  onRefresh,
  onConfigure,
  onEditCustom,
}: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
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
              instance.can_manage &&
              (entry != null ||
                (canCustom &&
                  instance.kind === "custom-mcp" &&
                  instance.owner_user_id === userId));
            return (
              <article className={styles.card} key={instance.instance_id}>
                <button
                  className={styles.main}
                  disabled={!editable}
                  onClick={() =>
                    entry
                      ? onConfigure(entry, instance)
                      : onEditCustom(instance)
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
                disabled={entry.phase !== "available"}
                onClick={() => onConfigure(entry, null)}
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
                <Plus size={16} aria-hidden />
              </button>
            </article>
          ))}
          {!visibleInstances.length && !visibleCatalog.length && (
            <p className={styles.empty}>{t("connectors.categoryEmpty")}</p>
          )}
        </div>
      )}
    </div>
  );
}
