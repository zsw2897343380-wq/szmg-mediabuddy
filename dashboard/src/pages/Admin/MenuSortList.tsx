import type { ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import styles from "./ClientConfig.module.less";

function SortRow({
  id,
  label,
  disabled,
  children,
  nested,
}: {
  id: string;
  label: string;
  disabled: boolean;
  children: ReactNode;
  nested?: ReactNode;
}) {
  const { t } = useTranslation();
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      className={nested !== undefined ? styles.treeBranch : styles.row}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
          : undefined,
        transition,
        position: "relative",
        zIndex: isDragging ? 2 : undefined,
        boxShadow: isDragging ? "0 4px 16px #0002" : undefined,
      }}
    >
      <div className={nested !== undefined ? styles.branchRow : styles.flatRow}>
        <button
          ref={setActivatorNodeRef}
          type="button"
          className={styles.handle}
          {...attributes}
          {...listeners}
          disabled={disabled}
          aria-label={t("clientMenus.reorder", { name: label })}
        >
          <GripVertical size={18} />
        </button>
        {children}
      </div>
      {nested}
    </div>
  );
}
export default function MenuSortList({
  ids,
  label,
  render,
  disabled,
  onReorder,
  renderChildren,
}: {
  ids: string[];
  label: (id: string) => string;
  render: (id: string) => ReactNode;
  disabled: boolean;
  onReorder: (ids: string[]) => void;
  renderChildren?: (id: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        screenReaderInstructions: { draggable: t("clientMenus.dragHint") },
        announcements: {
          onDragStart: ({ active }) =>
            t("clientMenus.picked", { name: label(String(active.id)) }),
          onDragOver: ({ active, over }) =>
            over
              ? t("clientMenus.moved", {
                  name: label(String(active.id)),
                  position: ids.indexOf(String(over.id)) + 1,
                })
              : undefined,
          onDragEnd: ({ active, over }) =>
            t("clientMenus.moved", {
              name: label(String(active.id)),
              position: ids.indexOf(String(over?.id ?? active.id)) + 1,
            }),
          onDragCancel: () => t("clientMenus.cancelled"),
        },
      }}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id && !disabled)
          onReorder(
            arrayMove(
              ids,
              ids.indexOf(String(active.id)),
              ids.indexOf(String(over.id)),
            ),
          );
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {ids.map((id) => (
          <SortRow
            key={id}
            id={id}
            label={label(id)}
            disabled={disabled}
            nested={renderChildren?.(id)}
          >
            {render(id)}
          </SortRow>
        ))}
      </SortableContext>
    </DndContext>
  );
}
