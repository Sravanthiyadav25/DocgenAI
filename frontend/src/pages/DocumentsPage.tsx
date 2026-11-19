import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import {
  ArrowUpDown,
  Copy,
  Download,
  Eye,
  FileText,
  Inbox,
  LayoutGrid,
  ListIcon,
  Pencil,
  Search,
  Trash2,
  Wand2,
} from "../components/icons";
import { useToast } from "../components/Toast";
import { FilterChips, IconMenu, SearchInput, ToggleGroup } from "../components/ui/Controls";
import { EmptyState, SkeletonCardGrid, SkeletonRowList } from "../components/ui/Primitives";
import type { DocumentListItemOut } from "../types";
import { formatDate, formatRelative } from "../utils/date";
import {
  downloadDocumentDocx,
  downloadDocumentPdf,
} from "../utils/download";
import {
  DOCUMENT_SORTS,
  matchesStatusFilter,
  sortDocuments,
  statusMeta,
  type DocumentSort,
  type StatusFilterId,
} from "../utils/documents";

type ViewMode = "list" | "grid";

/**
 * The backend enum is exactly draft/submitted/reviewed/approved, so these four
 * chips cover every row. If a status is ever added server-side it falls back to
 * "Draft" styling rather than disappearing from the list.
 */

const STATUS_CHIPS: Array<{ id: StatusFilterId; label: string }> = [
  { id: "all", label: "All" },
  { id: "draft", label: "Draft" },
  { id: "in_review", label: "In Review" },
  { id: "approved", label: "Approved" },
];

const SORT_OPTIONS = DOCUMENT_SORTS.map((s) => ({ id: s.id, label: s.label }));

const VIEW_OPTIONS: Array<{ id: ViewMode; label: string; icon: React.ReactNode }> = [
  { id: "list", label: "List view", icon: <ListIcon size={15} /> },
  { id: "grid", label: "Grid view", icon: <LayoutGrid size={15} /> },
];

/**
 * The list endpoint takes no query parameters and each item carries only a
 * display name (no category), so search, filtering and sorting are all
 * client-side. Icon tinting would need a second request; it is intentionally
 * skipped here so the list stays a single round trip.
 */
export default function DocumentsPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [docs, setDocs] = useState<DocumentListItemOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilterId>("all");
  const [sort, setSort] = useState<DocumentSort>("newest");
  const [view, setView] = useState<ViewMode>("list");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<DocumentListItemOut[]>("/documents");
      setDocs(Array.isArray(data) ? data : []);
    } catch (err) {
      const message = apiErrorMessage(err);
      setDocs([]);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  function clearFilters() {
    setStatus("all");
    setSearch("");
  }

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = docs.filter((doc) => {
      if (!matchesStatusFilter(doc.status, status)) return false;
      if (!term) return true;
      return (
        doc.title.toLowerCase().includes(term) ||
        (doc.document_type_name ?? "").toLowerCase().includes(term)
      );
    });
    return sortDocuments(filtered, sort);
  }, [docs, search, status, sort]);

  const counts = useMemo(() => {
    return {
      all: docs.length,
      draft: docs.filter((d) => matchesStatusFilter(d.status, "draft")).length,
      in_review: docs.filter((d) => matchesStatusFilter(d.status, "in_review")).length,
      approved: docs.filter((d) => matchesStatusFilter(d.status, "approved")).length,
    };
  }, [docs]);

  const statusChips = useMemo(
    () => STATUS_CHIPS.map((c) => ({ ...c, count: counts[c.id] })),
    [counts],
  );

  async function handleDownload(doc: DocumentListItemOut) {
    setDownloadingId(doc.id);
    try {
      await downloadDocumentDocx(doc.id, doc.title);
      toast.success("Download started.");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDownloadPdf(doc: DocumentListItemOut) {
    setDownloadingPdfId(doc.id);
    try {
      await downloadDocumentPdf(doc.id, doc.title);
      toast.success("PDF download started.");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setDownloadingPdfId(null);
    }
  }

  const hasAny = docs.length > 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>My Documents</h1>
          <p className="muted">Documents you have generated.</p>
        </div>
        <Link to="/document-types" className="btn btn-primary">
          <Wand2 size={16} />
          Generate New
        </Link>
      </div>

      {hasAny && (
        <div className="filter-bar">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by title or type…"
            label="Search documents"
          />
          <FilterChips
            options={statusChips}
            value={status}
            onChange={setStatus}
            ariaLabel="Filter by status"
          />
          <div className="view-controls">
            <ToggleGroup
              options={VIEW_OPTIONS}
              value={view}
              onChange={setView}
              ariaLabel="Change layout"
            />
            <label className="sort-wrap">
              <ArrowUpDown size={14} aria-hidden="true" />
              <select
                value={sort}
                aria-label="Sort documents"
                onChange={(e) => setSort(e.target.value as DocumentSort)}
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {loading ? (
        view === "list" ? (
          <SkeletonRowList count={8} />
        ) : (
          <SkeletonCardGrid count={6} />
        )
      ) : error ? (
        <EmptyState
          icon={Inbox}
          title="Could not load your documents"
          message={error}
          action={
            <button type="button" className="btn" onClick={load}>
              Try again
            </button>
          }
        />
      ) : !hasAny ? (
        <EmptyState
          icon={FileText}
          title="No documents yet"
          message="Pick a document type, fill in the fields and the AI will draft it for you."
          action={
            <Link to="/document-types" className="btn btn-primary">
              <Wand2 size={16} />
              Browse Document Types
            </Link>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching documents"
          message="Try a different search term or clear the status filter."
          action={
            <button type="button" className="btn" onClick={clearFilters}>
              Clear filters
            </button>
          }
        />
      ) : view === "list" ? (
        <>
          <p className="result-count">
            Showing {visible.length} of {docs.length} document
            {docs.length === 1 ? "" : "s"}
          </p>
          <div className="doc-rows">
            {visible.map((doc) => {
              const meta = statusMeta(doc.status);
              return (
                <article className="doc-row" key={doc.id}>
                  <span className="doc-row-icon" aria-hidden="true">
                    <FileText size={17} />
                  </span>
                  <div className="doc-row-main">
                    <Link to={`/documents/${doc.id}`} className="doc-row-title">
                      {doc.title}
                    </Link>
                    <span className="doc-row-meta">
                      {doc.document_type_name ?? "Unknown type"}
                    </span>
                  </div>
                  <span className={`badge badge-status ${meta.className}`}>
                    {meta.label}
                  </span>
                  <span
                    className="doc-row-date"
                    title={formatDate(doc.created_at)}
                    aria-label={`Created ${formatDate(doc.created_at)}`}
                  >
                    {formatRelative(doc.created_at)}
                  </span>
                  <IconMenu
                    label={`Actions for ${doc.title}`}
                    actions={[
                      {
                        id: "view",
                        label: "View",
                        icon: <Eye size={15} />,
                        onSelect: () => navigate(`/documents/${doc.id}`),
                      },
                      {
                        id: "edit",
                        label: "Edit",
                        icon: <Pencil size={15} />,
                        onSelect: () => navigate(`/documents/${doc.id}`),
                      },
                      {
                        id: "download",
                        label: downloadingId === doc.id ? "Downloading…" : "Download .docx",
                        icon: <Download size={15} />,
                        disabled: downloadingId === doc.id,
                        onSelect: () => handleDownload(doc),
                      },
                      // TODO(backend): no duplicate endpoint exists.
                      { id: "duplicate", label: "Duplicate", icon: <Copy size={15} />, disabled: true, badge: "Soon" },
                      {
                        id: "pdf",
                        label:
                          downloadingPdfId === doc.id
                            ? "Preparing PDF..."
                            : "Export PDF",
                        icon: <Download size={15} />,
                        disabled: downloadingPdfId === doc.id,
                        onSelect: () => handleDownloadPdf(doc),
                      },
                      // TODO(backend): no DELETE /documents/{id} route.
                      { id: "delete", label: "Delete", icon: <Trash2 size={15} />, disabled: true, badge: "Soon", tone: "danger" },
                    ]}
                  />
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <p className="result-count">
            Showing {visible.length} of {docs.length} document
            {docs.length === 1 ? "" : "s"}
          </p>
          <div className="card-grid">
            {visible.map((doc) => {
              const meta = statusMeta(doc.status);
              return (
                <article className="card type-card lift" key={doc.id}>
                  <div className="type-card-top">
                    <span className="doc-row-icon" aria-hidden="true">
                      <FileText size={18} />
                    </span>
                    <div className="type-card-heading">
                      <h3 className="type-card-name">{doc.title}</h3>
                      <span className="type-card-category">
                        {doc.document_type_name ?? "Unknown type"}
                      </span>
                    </div>
                  </div>
                  <div className="type-card-foot">
                    <span className={`badge badge-status ${meta.className}`}>
                      {meta.label}
                    </span>
                    <span className="type-card-meta" title={formatDate(doc.created_at)}>
                      {formatRelative(doc.created_at)}
                    </span>
                    <Link
                      to={`/documents/${doc.id}`}
                      className="btn btn-sm"
                      aria-label={`Open ${doc.title}`}
                    >
                      Open
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}