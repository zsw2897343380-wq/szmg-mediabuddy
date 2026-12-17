import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X } from "lucide-react";

export interface DrawerProps {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  sheet?: boolean;
  backLabel?: string;
  footer?: ReactNode;
  className?: string;
}

/**
 * 响应式详情抽屉：
 * - 桌面端右侧滑出，移动端全屏
 * - Portal 挂载到 body，避免被页面容器裁剪
 * - 打开时锁定页面滚动，支持 ESC 关闭
 */
export function Drawer({
  open,
  title,
  onClose,
  children,
  wide = false,
  sheet = false,
  backLabel,
  footer,
  className = "",
}: DrawerProps) {
  const titleId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const trigger = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      // 将键盘焦点约束在当前抽屉内，避免 Tab 穿透到遮罩后的页面。
      const container = drawerRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    closeButtonRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        ref={drawerRef}
        className={[
          "drawer",
          wide && "drawer-wide",
          sheet && "drawer-sheet",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        onClick={(event) => event.stopPropagation()}
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : "详情"}
        role="dialog"
      >
        <header
          className={backLabel ? "drawer-head drawer-head-back" : "drawer-head"}
        >
          <div>{title ? <h3 id={titleId}>{title}</h3> : null}</div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={backLabel || "关闭"}
          >
            {backLabel ? <ArrowLeft size={18} /> : <X size={18} />}
          </button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer ? <footer className="drawer-footer">{footer}</footer> : null}
      </aside>
    </div>,
    document.body,
  );
}
