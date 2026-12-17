import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectMenuProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  icon?: ReactNode;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  name?: string;
  title?: string;
}

type MenuPosition = {
  left: number;
  width: number;
  maxHeight: number;
  placement: "top" | "bottom";
  top?: number;
  bottom?: number;
};

const MENU_MIN_WIDTH = 220;
const MENU_MAX_WIDTH = 340;
const MENU_MAX_HEIGHT = 340;
const MENU_GAP = 6;
const VIEWPORT_PADDING = 12;
const OPTION_ROW_HEIGHT = 38;
const PANEL_VERTICAL_PADDING = 14;

function getEnabledOptions(panel: HTMLDivElement | null) {
  if (!panel) return [];
  return Array.from(panel.querySelectorAll<HTMLButtonElement>(".select-option:not(:disabled)"));
}

export function SelectMenu({
  value,
  options,
  onChange,
  ariaLabel,
  icon,
  active = false,
  disabled = false,
  className,
  name,
  title,
}: SelectMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition>({
    left: VIEWPORT_PADDING,
    width: MENU_MIN_WIDTH,
    maxHeight: MENU_MAX_HEIGHT,
    placement: "bottom",
    top: 0,
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value) ?? options[0];
  const isPlaceholder = value === "" && options[0]?.value === "";

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(MENU_MAX_WIDTH, Math.max(rect.width, MENU_MIN_WIDTH));
    let left = rect.left;
    if (left + width > viewportWidth - VIEWPORT_PADDING) {
      left = viewportWidth - width - VIEWPORT_PADDING;
    }
    if (left < VIEWPORT_PADDING) left = VIEWPORT_PADDING;

    const spaceBelow = viewportHeight - rect.bottom - MENU_GAP - VIEWPORT_PADDING;
    const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PADDING;
    const contentHeight = options.length * OPTION_ROW_HEIGHT + PANEL_VERTICAL_PADDING;
    const desiredHeight = Math.min(contentHeight, MENU_MAX_HEIGHT);
    const placement = spaceBelow >= desiredHeight || spaceBelow >= spaceAbove ? "bottom" : "top";

    if (placement === "bottom") {
      setPosition({
        left,
        width,
        placement,
        top: rect.bottom + MENU_GAP,
        maxHeight: Math.max(88, Math.min(MENU_MAX_HEIGHT, spaceBelow)),
      });
      return;
    }

    setPosition({
      left,
      width,
      placement,
      bottom: Math.max(VIEWPORT_PADDING, viewportHeight - rect.top + MENU_GAP),
      maxHeight: Math.max(88, Math.min(MENU_MAX_HEIGHT, spaceAbove)),
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close();
    };
    const handleResize = () => updatePosition();
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return;
      updatePosition();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, close, updatePosition]);

  useEffect(() => {
    if (!open) return;
    if (!window.matchMedia("(max-width: 640px)").matches) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const enabledOptions = getEnabledOptions(panel);
    const target =
      enabledOptions.find((option) => option.getAttribute("aria-selected") === "true") ??
      enabledOptions[0];
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }, [open]);

  function moveFocus(delta: number) {
    const enabledOptions = getEnabledOptions(panelRef.current);
    if (!enabledOptions.length) return;
    const current = enabledOptions.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex =
      current < 0
        ? delta > 0
          ? 0
          : enabledOptions.length - 1
        : (current + delta + enabledOptions.length) % enabledOptions.length;
    const target = enabledOptions[nextIndex];
    target.focus();
    target.scrollIntoView({ block: "nearest" });
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open) {
        moveFocus(event.key === "ArrowDown" ? 1 : -1);
      } else {
        setOpen(true);
      }
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab" && open) {
      setOpen(false);
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const enabledOptions = getEnabledOptions(panelRef.current);
      const target =
        event.key === "Home" ? enabledOptions[0] : enabledOptions[enabledOptions.length - 1];
      if (target) {
        target.focus();
        target.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      close(true);
    }
  }

  function selectOption(option: SelectOption) {
    if (option.disabled) return;
    if (option.value !== value) onChange(option.value);
    close(true);
  }

  const panelStyle = {
    "--select-left": `${position.left}px`,
    "--select-top": position.top !== undefined ? `${position.top}px` : undefined,
    "--select-bottom": position.bottom !== undefined ? `${position.bottom}px` : undefined,
    "--select-width": `${position.width}px`,
    "--select-max-height": `${position.maxHeight}px`,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={`select-field${className ? ` ${className}` : ""}`}
      data-open={open ? "true" : "false"}
      data-active={active ? "true" : "false"}
      data-placeholder={isPlaceholder ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
    >
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={triggerRef}
        type="button"
        className="select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${ariaLabel}：${selected?.label ?? ""}`}
        title={title ?? selected?.label}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {icon ? (
          <span className="select-trigger-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <span className="select-trigger-label">{selected?.label ?? ""}</span>
        <span className="select-trigger-caret" aria-hidden="true">
          <ChevronDown size={15} strokeWidth={2} />
        </span>
      </button>
      {open
        ? createPortal(
            <div className="select-menu-layer">
              <div
                className="select-menu-backdrop"
                aria-hidden="true"
                onPointerDown={() => close()}
              />
              <div
                ref={panelRef}
                id={listId}
                className="select-menu-panel"
                role="listbox"
                aria-label={ariaLabel}
                data-placement={position.placement}
                tabIndex={-1}
                style={panelStyle}
                onKeyDown={handlePanelKeyDown}
              >
                {options.map((option) => {
                  const selectedOption = option.value === value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={selectedOption}
                      className="select-option"
                      disabled={option.disabled}
                      onClick={() => selectOption(option)}
                    >
                      <span className="select-option-label">{option.label}</span>
                      {selectedOption ? (
                        <Check
                          className="select-option-check"
                          size={16}
                          strokeWidth={2.4}
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
