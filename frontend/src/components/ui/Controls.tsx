import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { useDismissable } from "../../hooks/useDismissable";
import { ChevronDown, MoreVertical, Search, X } from "../icons";

/* ---------- Search ---------- */

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** 0 disables debouncing (filter immediately). */
  debounceMs?: number;
  label?: string;
  className?: string;
  /** Forwarded to the input; use when the endpoint rejects over-long terms. */
  maxLength?: number;
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  debounceMs = 300,
  label = "Search",
  className = "",
  maxLength,
}: SearchInputProps) {
  const [immediate, setImmediate] = useState(value);
  const [debounced] = useDebouncedValue(immediate, debounceMs);
  const lastPushed = useRef(value);

  // Push the debounced value out only when it differs from what the parent has.
  useEffect(() => {
    if (debounced === lastPushed.current) return;
    lastPushed.current = debounced;
    onChange(debounced);
  }, [debounced, onChange]);

  // Adopt external resets (e.g. a "Clear filters" button).
  useEffect(() => {
    setImmediate((prev) => (prev === value ? prev : value));
  }, [value]);

  const inputId = useId();

  return (
    <div className={`search-input ${className}`.trim()}>
      <Search size={16} className="search-input-icon" aria-hidden="true" />
      <input
        id={inputId}
        type="search"
        className="search-input-field"
        value={immediate}
        placeholder={placeholder}
        aria-label={label}
        maxLength={maxLength}
        onChange={(e) => setImmediate(e.target.value)}
      />
      {immediate && (
        <button
          type="button"
          className="search-input-clear"
          aria-label="Clear search"
          onClick={() => {
            setImmediate("");
            lastPushed.current = "";
            onChange("");
          }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/* ---------- Filter chips ---------- */

export interface ChipOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface FilterChipsProps<T extends string> {
  options: ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = "Filters",
  className = "",
}: FilterChipsProps<T>) {
  return (
    <div className={`filter-chips ${className}`.trim()} role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            className={`chip${active ? " is-active" : ""}`}
            aria-pressed={active}
            onClick={() => onChange(option.id)}
          >
            <span>{option.label}</span>
            {option.count !== undefined && (
              <span className="chip-count">{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Toggle group (segmented control) ---------- */

interface ToggleOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
}

interface ToggleGroupProps<T extends string> {
  options: ToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function ToggleGroup<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = "",
}: ToggleGroupProps<T>) {
  return (
    <div
      className={`toggle-group ${className}`.trim()}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            className={`toggle-option${active ? " is-active" : ""}`}
            aria-pressed={active}
            title={option.label}
            onClick={() => onChange(option.id)}
          >
            {option.icon}
            <span className="toggle-option-label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Select ---------- */

interface SelectMenuProps<T extends string> extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  "onChange" | "value"
> {
  value: T;
  onChange: (value: T) => void;
  options: ChipOption<T>[];
  label?: string;
  className?: string;
}

export function SelectMenu<T extends string>({
  value,
  onChange,
  options,
  label,
  className = "",
  ...props
}: SelectMenuProps<T>) {
  return (
    <div className={`select-wrap ${className}`.trim()}>
      {label && <span className="select-label">{label}</span>}
      <div className="select-control">
        <select
          {...props}
          className="select-control-field"
          value={value}
          aria-label={label ?? props["aria-label"]}
          onChange={(e) => onChange(e.target.value as T)}
        >
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown size={15} className="select-caret" aria-hidden="true" />
      </div>
    </div>
  );
}

/* ---------- Icon (three-dot) menu ---------- */

export interface MenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  /** Marks an unimplemented action, e.g. `Soon`. */
  badge?: string;
  tone?: "default" | "danger";
}

interface IconMenuProps {
  actions: MenuAction[];
  label?: string;
  className?: string;
}

export function IconMenu({
  actions,
  label = "More actions",
  className = "",
}: IconMenuProps) {
  const { ref, open, toggle, close } = useDismissable<HTMLDivElement>();

  return (
    <div className={`icon-menu ${className}`.trim()} ref={ref}>
      <button
        type="button"
        className="icon-btn icon-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
      >
        <MoreVertical size={18} />
      </button>

      {open && (
        <div className="icon-menu-popover" role="menu">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              className={[
                "icon-menu-item",
                action.tone === "danger" ? "is-danger" : "",
                action.disabled ? "is-disabled" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={action.disabled}
              aria-disabled={action.disabled || undefined}
              title={
                action.disabled && action.badge
                  ? `${action.label} — not available yet`
                  : action.label
              }
              onClick={() => {
                if (action.disabled) return;
                close();
                action.onSelect?.();
              }}
            >
              {action.icon && (
                <span className="icon-menu-item-icon" aria-hidden="true">
                  {action.icon}
                </span>
              )}
              <span className="icon-menu-item-label">{action.label}</span>
              {action.badge && <span className="icon-menu-item-badge">{action.badge}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Modal + confirm ---------- */

interface ModalProps {
  open: boolean;
  title: string;
  message?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  /** Wider variant for dialogs that need more room. */
  size?: "sm" | "md" | "lg";
}

export function Modal({
  open,
  title,
  message,
  onClose,
  children,
  footer,
  size = "sm",
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;

      // Keep focus inside the dialog.
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>("button")?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-root">
      <div className="modal-overlay" onClick={onClose} />
      <div
        ref={panelRef}
        className={`modal-panel modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-head">
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        {message && <div className="modal-body">{message}</div>}
        {children && <div className="modal-content">{children}</div>}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "primary",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      message={message}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === "danger" ? "btn btn-danger" : "btn btn-primary"}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    />
  );
}