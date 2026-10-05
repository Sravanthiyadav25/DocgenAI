import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2, type IconComponent } from "../icons";

/* ---------- Skeleton ---------- */

export function Skeleton({
  width,
  height = 14,
  radius = 6,
  className = "",
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
}) {
  return (
    <span
      className={`skeleton ${className}`.trim()}
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}

export function SkeletonText({ lines = 3 }: { lines?: number }) {
  return (
    <span className="skeleton-lines" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          height={12}
          width={i === lines - 1 ? "62%" : "100%"}
        />
      ))}
    </span>
  );
}

export function SkeletonCard() {
  return (
    <div className="card skeleton-card" aria-hidden="true">
      <div className="skeleton-card-top">
        <Skeleton width={44} height={44} radius={999} />
        <Skeleton width="55%" height={16} />
      </div>
      <SkeletonText lines={3} />
      <div className="skeleton-card-foot">
        <Skeleton width={92} height={22} radius={999} />
        <Skeleton width={104} height={34} radius={8} />
      </div>
    </div>
  );
}

export function SkeletonCardGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="card-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export function SkeletonRow() {
  return (
    <div className="doc-row skeleton-row" aria-hidden="true">
      <Skeleton width={38} height={38} radius={10} />
      <div className="doc-row-main">
        <Skeleton width="45%" height={15} />
        <Skeleton width="28%" height={12} />
      </div>
      <Skeleton width={84} height={22} radius={999} />
      <Skeleton width={92} height={12} />
      <Skeleton width={30} height={30} radius={8} />
    </div>
  );
}

export function SkeletonRowList({ count = 8 }: { count?: number }) {
  return (
    <div className="doc-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}

/* ---------- Spinner ---------- */

export function Spinner({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`spinner ${className}`.trim()}
      style={{ width: size, height: size }}
      role="status"
      aria-label="Loading"
    />
  );
}

/* ---------- Icon button ---------- */

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconComponent;
  label: string;
  size?: number;
}

export function IconButton({
  icon: Icon,
  label,
  size = 18,
  className = "",
  ...props
}: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn ${className}`.trim()}
      aria-label={label}
      title={label}
      {...props}
    >
      <Icon size={size} />
    </button>
  );
}

/* ---------- Empty state ---------- */

interface EmptyStateProps {
  icon?: IconComponent;
  title: string;
  message?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, message, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      {Icon && (
        <span className="empty-state-icon" aria-hidden="true">
          <Icon size={30} />
        </span>
      )}
      <p className="empty-state-title">{title}</p>
      {message && <p className="empty-state-message">{message}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}

/* ---------- Loading / status strip ---------- */

export function LoadingRow({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="loading-strip" role="status">
      <Loader2 size={16} className="spin" />
      <span className="muted">{label}</span>
    </div>
  );
}