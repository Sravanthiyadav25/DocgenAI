import {
  Award,
  Briefcase,
  Building2,
  CircleCheck,
  Clock,
  FileText,
  GraduationCap,
  LayoutTemplate,
  Users,
  type IconComponent,
} from "../components/icons";
import type { DocumentCategory } from "../types";

export type DocumentStatus = "draft" | "submitted" | "reviewed" | "approved";

export interface StatusMeta {
  label: string;
  icon: IconComponent;
  /** Modifier applied to `.badge-status`, e.g. `badge-draft`. */
  className: string;
}

export const STATUS_META: Record<DocumentStatus, StatusMeta> = {
  draft: { label: "Draft", icon: FileText, className: "badge-draft" },
  submitted: { label: "Submitted", icon: Clock, className: "badge-submitted" },
  reviewed: { label: "In review", icon: Users, className: "badge-reviewed" },
  approved: { label: "Approved", icon: CircleCheck, className: "badge-approved" },
};

export function statusMeta(status: string | undefined | null): StatusMeta {
  return STATUS_META[(status ?? "") as DocumentStatus] ?? STATUS_META.draft;
}

/* ---------- Categories ---------- */

export const CATEGORY_ORDER: DocumentCategory[] = [
  "academic",
  "institutional",
  "professional",
  "certificate",
  "custom",
];

export const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  academic: "Academic",
  institutional: "Institutional",
  professional: "Professional",
  certificate: "Certificate",
  custom: "Custom",
};

const CATEGORY_ICONS: Record<DocumentCategory, IconComponent> = {
  academic: GraduationCap,
  institutional: Building2,
  professional: Briefcase,
  certificate: Award,
  custom: LayoutTemplate,
};

export function categoryIcon(category: string | undefined | null): IconComponent {
  return CATEGORY_ICONS[(category ?? "custom") as DocumentCategory] ?? LayoutTemplate;
}

export function categoryLabel(category: string | undefined | null): string {
  const key = (category ?? "custom") as DocumentCategory;
  return CATEGORY_LABELS[key] ?? CATEGORY_LABELS.custom;
}

/** Sort a list of categories into backend enum order, dropping unknowns. */
export function sortCategories(categories: string[]): DocumentCategory[] {
  return CATEGORY_ORDER.filter((known) => categories.includes(known));
}

/* ---------- Status filtering ---------- */

export type StatusFilterId = "all" | "draft" | "in_review" | "approved";

export interface StatusFilterOption {
  id: StatusFilterId;
  label: string;
  /** Statuses matched by this filter. `all` matches everything. */
  statuses: DocumentStatus[] | null;
}

export const STATUS_FILTERS: StatusFilterOption[] = [
  { id: "all", label: "All", statuses: null },
  { id: "draft", label: "Draft", statuses: ["draft"] },
  { id: "in_review", label: "In Review", statuses: ["submitted", "reviewed"] },
  { id: "approved", label: "Approved", statuses: ["approved"] },
];

export function matchesStatusFilter(
  status: string | undefined | null,
  filter: StatusFilterId,
): boolean {
  const option = STATUS_FILTERS.find((f) => f.id === filter);
  if (!option || option.statuses === null) return true;
  return option.statuses.includes(status as DocumentStatus);
}

/* ---------- Generic document helpers ---------- */

export interface SortableDocument {
  title: string;
  created_at: string;
  status: string;
}

export type DocumentSort = "newest" | "oldest" | "az";

export const DOCUMENT_SORTS: Array<{ id: DocumentSort; label: string }> = [
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "az", label: "A–Z" },
];

export function sortDocuments<T extends SortableDocument>(
  docs: T[],
  sort: DocumentSort,
): T[] {
  const next = [...docs];
  switch (sort) {
    case "oldest":
      return next.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    case "az":
      return next.sort((a, b) => a.title.localeCompare(b.title));
    case "newest":
    default:
      return next.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }
}

export function firstName(name: string | undefined | null): string {
  return (name ?? "").trim().split(/\s+/).filter(Boolean)[0] ?? "";
}