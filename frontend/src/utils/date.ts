const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

let relativeFormatter: Intl.RelativeTimeFormat | null | undefined;

function getRelativeFormatter(): Intl.RelativeTimeFormat | null {
  if (relativeFormatter !== undefined) return relativeFormatter;
  relativeFormatter =
    typeof Intl !== "undefined" && "RelativeTimeFormat" in Intl
      ? new Intl.RelativeTimeFormat(undefined, { numeric: "always" })
      : null;
  return relativeFormatter;
}

function toDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(value: string | number | Date): string {
  const date = toDate(value);
  if (!date) return "—";
  return date.toLocaleString();
}

function plural(amount: number, unit: string): string {
  return `${amount} ${unit}${amount === 1 ? "" : "s"} ago`;
}

/** "just now" / "5 minutes ago" / "2 hours ago" / "3 days ago" / absolute date. */
export function formatRelative(
  value: string | number | Date,
  now: number = Date.now(),
): string {
  const date = toDate(value);
  if (!date) return "—";

  const diff = date.getTime() - now;
  const abs = Math.abs(diff);
  if (abs < MINUTE) return "just now";
  if (abs < HOUR) {
    const minutes = Math.round(diff / MINUTE);
    const formatter = getRelativeFormatter();
    return formatter
      ? formatter.format(minutes, "minute")
      : plural(Math.abs(minutes), "minute");
  }
  if (abs < DAY) {
    const hours = Math.round(diff / HOUR);
    const formatter = getRelativeFormatter();
    return formatter ? formatter.format(hours, "hour") : plural(Math.abs(hours), "hour");
  }
  if (abs < WEEK) {
    const days = Math.round(diff / DAY);
    const formatter = getRelativeFormatter();
    return formatter ? formatter.format(days, "day") : plural(Math.abs(days), "day");
  }
  return formatDate(date);
}