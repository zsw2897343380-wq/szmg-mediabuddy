import type { ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  type CollisionDetection,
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

// Match row headers rather than branch centers: expanded children must not
// keep a tall parent over its original slot when moved past a short sibling.
const closestRow: CollisionDetection = (args) =>
  closestCenter({
    ...args,
    collisionRect: {
      ...args.collisionRect,
      height: 1,
      bottom: args.collisionRect.top + 1,
    },
    droppableRects: new Map(
      [...args.droppableRects].map(([id, rect]) => [
        id,
        {
          left: rect.left,
          right: rect.right,
          width: rect.width,
          top: rect.top,
          height: 1,
          bottom: rect.top + 1,
        },
      ]),
    ),
  });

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
  dragHint,
}: {
  ids: string[];
  label: (id: string) => string;
  render: (id: string) => ReactNode;
  disabled: boolean;
  onReorder: (ids: string[]) => void;
  renderChildren?: (id: string) => ReactNode;
  dragHint?: string;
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
      collisionDetection={closestRow}
      accessibility={{
        screenReaderInstructions: {
          draggable: dragHint ?? t("clientMenus.dragHint"),
        },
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
