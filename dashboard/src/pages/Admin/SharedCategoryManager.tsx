import { useEffect, useState, type ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Alert, Button, Input, Modal, Space } from "antd";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  sharedCategoriesApi,
  type SharedCategory,
  type SharedCategoryKind,
} from "../../api/modules/sharedCategories";
import { apiErrorMessage } from "../../utils/apiError";
import "./SharedCategoryManager.css";

type Editor = { row?: SharedCategory; parentId?: string };
const ROOT_ORDER_KEY = "__primary_categories__";

function SortableCategoryItem({
  row,
  root,
  busy,
  controls,
  children,
}: {
  row: SharedCategory;
  root: boolean;
  busy: boolean;
  controls: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: row.category_id, disabled: busy });
  const Component = root ? "section" : "div";

  return (
    <Component
      ref={setNodeRef}
      className={`shared-category-item ${
        root ? "shared-category-root" : "shared-category-child"
      } ${isDragging ? "shared-category-dragging" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <div className="shared-category-row">
        <button
          ref={setActivatorNodeRef}
          type="button"
          className="shared-category-handle"
          aria-label={t("sharedCategories.dragHandle", { name: row.name })}
          disabled={busy}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={18} aria-hidden="true" />
        </button>
        <strong className="shared-category-name">{row.name}</strong>
        <div className="shared-category-actions">{controls}</div>
      </div>
      {children}
    </Component>
  );
}

function SortableCategoryList({
  items,
  children,
  onReorder,
  className,
}: {
  items: SharedCategory[];
  children: (row: SharedCategory) => ReactNode;
  onReorder: (ids: string[], moved: SharedCategory) => void;
  className: string;
}) {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[({ transform }) => ({ ...transform, x: 0 })]}
      accessibility={{
        screenReaderInstructions: {
          draggable: t("sharedCategories.dragInstructions"),
        },
        announcements: {
          onDragStart: ({ active }) =>
            t("sharedCategories.dragStarted", {
              name: items.find((item) => item.category_id === active.id)?.name,
            }),
          onDragOver: ({ active, over }) =>
            over && active.id !== over.id
              ? t("sharedCategories.dragOver", {
                  name: items.find((item) => item.category_id === active.id)
                    ?.name,
                  position:
                    items.findIndex((item) => item.category_id === over.id) + 1,
                })
              : undefined,
          onDragEnd: ({ active, over }) =>
            over && active.id !== over.id
              ? t("sharedCategories.moved", {
                  name: items.find((item) => item.category_id === active.id)
                    ?.name,
                })
              : undefined,
          onDragCancel: ({ active }) =>
            t("sharedCategories.dragCancelled", {
              name: items.find((item) => item.category_id === active.id)?.name,
            }),
        },
      }}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        const from = items.findIndex((item) => item.category_id === active.id);
        const to = items.findIndex((item) => item.category_id === over.id);
        if (from < 0 || to < 0) return;
        onReorder(
          arrayMove(items, from, to).map((item) => item.category_id),
          items[from],
        );
      }}
    >
      <SortableContext
        items={items.map((item) => item.category_id)}
        strategy={verticalListSortingStrategy}
      >
        <div className={className}>{items.map(children)}</div>
      </SortableContext>
    </DndContext>
  );
}

function orderedSiblings(
  categories: SharedCategory[],
  parentId: string | null,
  override?: string[],
): SharedCategory[] {
  const siblings = categories.filter((entry) => entry.parent_id === parentId);
  if (!override) return siblings;
  const byId = new Map(siblings.map((entry) => [entry.category_id, entry]));
  if (
    override.length !== siblings.length ||
    override.some((id) => !byId.has(id))
  ) {
    return siblings;
  }
  return override.map((id) => byId.get(id)!);
}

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
  const [orders, setOrders] = useState<Record<string, string[]>>({});
  useEffect(() => setOrders({}), [categories]);
  const roots = orderedSiblings(categories, null, orders[ROOT_ORDER_KEY]);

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
  const reorder = (
    parentId: string | null,
    ids: string[],
    moved: SharedCategory,
  ) => {
    const key = parentId ?? ROOT_ORDER_KEY;
    const previous = orders[key];
    setOrders((current) => ({ ...current, [key]: ids }));
    void run(() => sharedCategoriesApi.reorder(kind, parentId, ids)).then(
      (success) => {
        if (success) {
          setStatus(t("sharedCategories.moved", { name: moved.name }));
        } else {
          setOrders((current) => {
            const next = { ...current };
            if (previous) next[key] = previous;
            else delete next[key];
            return next;
          });
        }
      },
    );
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
  const controls = (row: SharedCategory) => (
    <Space size="small" wrap>
      <Button size="small" disabled={busy} onClick={() => openEditor({ row })}>
        {t("common.edit")}
      </Button>
      <Button size="small" danger disabled={busy} onClick={() => remove(row)}>
        {t("common.delete")}
      </Button>
    </Space>
  );

  return (
    <div>
      <p>{t("sharedCategories.hint")}</p>
      {error && <Alert type="error" role="alert" message={error} />}
      <p role="status" className="shared-category-status">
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
      <SortableCategoryList
        items={roots}
        className="shared-category-roots"
        onReorder={(ids, moved) => reorder(null, ids, moved)}
      >
        {(root) => {
          const children = orderedSiblings(
            categories,
            root.category_id,
            orders[root.category_id],
          );
          return (
            <SortableCategoryItem
              key={root.category_id}
              row={root}
              root
              busy={busy}
              controls={controls(root)}
            >
              <SortableCategoryList
                items={children}
                className="shared-category-children"
                onReorder={(ids, moved) =>
                  reorder(root.category_id, ids, moved)
                }
              >
                {(child) => (
                  <SortableCategoryItem
                    key={child.category_id}
                    row={child}
                    root={false}
                    busy={busy}
                    controls={controls(child)}
                  />
                )}
              </SortableCategoryList>
              <Button
                type="link"
                disabled={busy}
                onClick={() => openEditor({ parentId: root.category_id })}
              >
                {t("sharedCategories.addSecondary")}
              </Button>
            </SortableCategoryItem>
          );
        }}
      </SortableCategoryList>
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
