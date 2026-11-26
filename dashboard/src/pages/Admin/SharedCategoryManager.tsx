import { useState } from "react";
import { Alert, Button, Input, Modal, Space } from "antd";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  sharedCategoriesApi,
  type SharedCategory,
  type SharedCategoryKind,
} from "../../api/modules/sharedCategories";
import { apiErrorMessage } from "../../utils/apiError";

type Editor = { row?: SharedCategory; parentId?: string };

export default function SharedCategoryManager({
  kind,
  categories,
  onChange,
}: {
  kind: SharedCategoryKind;
  categories: SharedCategory[];
  onChange: () => void;
}) {
  const { t } = useTranslation();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const roots = categories.filter((entry) => entry.parent_id === null);

  const openEditor = (item: Editor) => {
    setEditor(item);
    setName(item.row?.name ?? "");
    setError("");
  };
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await operation();
      onChange();
      return true;
    } catch (err) {
      setError(apiErrorMessage(err, t("common.saveFailed"), t));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!editor || !name.trim()) return;
    const success = await run(() =>
      editor.row
        ? sharedCategoriesApi.rename(kind, editor.row.category_id, name.trim())
        : sharedCategoriesApi.create(kind, name.trim(), editor.parentId),
    );
    if (success) setEditor(null);
  };
  const remove = (row: SharedCategory) => {
    Modal.confirm({
      title: t("sharedCategories.deleteConfirm", { name: row.name }),
      onOk: async () => {
        await run(() => sharedCategoriesApi.remove(kind, row.category_id));
      },
    });
  };
  const controls = (row: SharedCategory, siblings: SharedCategory[]) => {
    const index = siblings.findIndex(
      (entry) => entry.category_id === row.category_id,
    );
    return (
      <Space size="small" wrap>
        <Button
          size="small"
          icon={<ArrowUp size={14} />}
          aria-label={t("sharedCategories.moveUp", { name: row.name })}
          disabled={busy || index === 0}
          onClick={() =>
            void run(() =>
              sharedCategoriesApi.move(kind, row.category_id, "up"),
            ).then((success) => {
              if (success)
                setStatus(t("sharedCategories.moved", { name: row.name }));
            })
          }
        />
        <Button
          size="small"
          icon={<ArrowDown size={14} />}
          aria-label={t("sharedCategories.moveDown", { name: row.name })}
          disabled={busy || index === siblings.length - 1}
          onClick={() =>
            void run(() =>
              sharedCategoriesApi.move(kind, row.category_id, "down"),
            ).then((success) => {
              if (success)
                setStatus(t("sharedCategories.moved", { name: row.name }));
            })
          }
        />
        <Button
          size="small"
          disabled={busy}
          onClick={() => openEditor({ row })}
        >
          {t("common.edit")}
        </Button>
        <Button size="small" danger disabled={busy} onClick={() => remove(row)}>
          {t("common.delete")}
        </Button>
      </Space>
    );
  };

  return (
    <div>
      <p>{t("sharedCategories.hint")}</p>
      {error && <Alert type="error" role="alert" message={error} />}
      <p
        role="status"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
          whiteSpace: "nowrap",
        }}
      >
        {status}
      </p>
      <Button
        type="primary"
        disabled={busy}
        onClick={() => openEditor({})}
        style={{ marginBottom: 16 }}
      >
        {t("sharedCategories.addPrimary")}
      </Button>
      {roots.map((root) => {
        const children = categories.filter(
          (entry) => entry.parent_id === root.category_id,
        );
        return (
          <section
            key={root.category_id}
            style={{
              border: "1px solid var(--fn-border-secondary)",
              borderRadius: 12,
              padding: 16,
              marginBottom: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <strong>{root.name}</strong>
              {controls(root, roots)}
            </div>
            {children.map((child) => (
              <div
                key={child.category_id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "12px 0 0 16px",
                }}
              >
                <span>{child.name}</span>
                {controls(child, children)}
              </div>
            ))}
            <Button
              type="link"
              disabled={busy}
              onClick={() => openEditor({ parentId: root.category_id })}
            >
              {t("sharedCategories.addSecondary")}
            </Button>
          </section>
        );
      })}
      <Modal
        open={!!editor}
        title={t(
          editor?.row ? "sharedCategories.rename" : "sharedCategories.create",
        )}
        onCancel={() => setEditor(null)}
        onOk={() => void save()}
        okButtonProps={{ disabled: !name.trim(), loading: busy }}
        destroyOnClose
      >
        <label htmlFor="shared-category-name">
          {t("sharedCategories.name")}
        </label>
        <Input
          id="shared-category-name"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onPressEnter={() => void save()}
          autoFocus
        />
      </Modal>
    </div>
  );
}
