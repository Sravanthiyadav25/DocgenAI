import type { ReactNode } from "react";
import { useCountUp } from "../../hooks/useCountUp";
import type { IconComponent } from "../icons";
import { Skeleton } from "./Primitives";

interface StatCardProps {
  label: string;
  value: number;
  icon: IconComponent;
  /** Tints the icon chip, e.g. `primary` / `success` / `warn`. */
  tone?: "primary" | "success" | "warn" | "neutral" | "info";
  /** Show a skeleton instead of a number. */
  loading?: boolean;
  hint?: ReactNode;
  /** Disable the count-up animation. */
  animated?: boolean;
}

export default function StatCard({
  label,
  value,
  icon: Icon,
  tone = "primary",
  loading = false,
  hint,
  animated = true,
}: StatCardProps) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const display = useCountUp(animated && !loading ? safeValue : 0);

  return (
    <div className="stat-card lift">
      <span className={`stat-card-icon stat-tone-${tone}`} aria-hidden="true">
        <Icon size={20} />
      </span>
      <div className="stat-card-body">
        <span className="stat-card-label">{label}</span>
        {loading ? (
          <Skeleton width={56} height={26} radius={6} />
        ) : (
          <span className="stat-card-value">{display.toLocaleString()}</span>
        )}
      </div>
      {hint && <span className="stat-card-hint">{hint}</span>}
    </div>
  );
}