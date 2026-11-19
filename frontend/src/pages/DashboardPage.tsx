import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  ArrowRight,
  CircleCheck,
  Eye,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  Search,
  Settings,
  Sparkles,
  Users,
  Wand2,
} from "../components/icons";
import { EmptyState, IconButton, SkeletonRowList } from "../components/ui/Primitives";
import StatCard from "../components/ui/StatCard";
import { useToast } from "../components/Toast";
import type {
  DocumentCategory,
  DocumentListItemOut,
  DocumentType,
} from "../types";
import { formatRelative } from "../utils/date";
import {
  CATEGORY_ORDER,
  categoryIcon,
  firstName,
  statusMeta,
} from "../utils/documents";

const RECENT_LIMIT = 5;

export default function DashboardPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [docs, setDocs] = useState<DocumentListItemOut[] | null>(null);
  const [docsLoading, setDocsLoading] = useState(true);
  const [typeCategories, setTypeCategories] = useState<Record<string, DocumentCategory>>({});
  const [docsError, setDocsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setDocsLoading(true);
    setDocsError(null);

    api
      .get<DocumentListItemOut[]>("/documents")
      .then(({ data }) => {
        if (!active) return;
        setDocs(Array.isArray(data) ? data : []);
        setDocsLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        const message = apiErrorMessage(err);
        setDocsError(message);
        setDocsLoading(false);
        toast.error(message);
      });

    // Only used to colour the recent-document icons by category. Failure here
    // is non-fatal, so it is deliberately not surfaced to the user.
    api
      .get<DocumentType[]>("/document-types")
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        const map: Record<string, DocumentCategory> = {};
        for (const type of data) {
          const cat = type.category as DocumentCategory;
          map[type.id] = CATEGORY_ORDER.includes(cat) ? cat : "custom";
        }
        setTypeCategories(map);
      })
      .catch(() => {
        /* icons fall back to the neutral "custom" glyph */
      });

    return () => {
      active = false;
    };
  }, [toast, reloadKey]);

  const stats = useMemo(() => {
    const list = docs ?? [];
    return {
      total: list.length,
      draft: list.filter((d) => d.status === "draft").length,
      inReview: list.filter((d) => d.status === "submitted").length,
      approved: list.filter((d) => d.status === "approved").length,
    };
  }, [docs]);

  const recent = useMemo(() => {
    if (!docs) return [];
    return [...docs]
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .slice(0, RECENT_LIMIT);
  }, [docs]);

  if (!user) return null;

  const loading = docsLoading;
  const hasDocuments = (docs?.length ?? 0) > 0;
  const greeting = firstName(user.name);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{greeting ? `Welcome back, ${greeting}` : "Welcome back"}</h1>
          <p className="muted">
            Generate, review and approve documents with AI.
          </p>
        </div>
        <Link to="/document-types" className="btn btn-primary">
          <Wand2 size={16} />
          Generate a document
        </Link>
      </div>

      <div className="stat-grid">
        <StatCard
          label="Total documents"
          value={stats.total}
          icon={FileText}
          tone="primary"
          loading={loading}
        />
        <StatCard
          label="Drafts"
          value={stats.draft}
          icon={FileText}
          tone="neutral"
          loading={loading}
        />
        <StatCard
          label="In review"
          value={stats.inReview}
          icon={Users}
          tone="warn"
          loading={loading}
        />
        <StatCard
          label="Approved"
          value={stats.approved}
          icon={CircleCheck}
          tone="success"
          loading={loading}
        />
      </div>

      <div className="page-split">
        <section className="card">
          <div className="panel-head">
            <h2 className="panel-title">Recent documents</h2>
            {hasDocuments && (
              <Link to="/documents" className="btn btn-ghost btn-sm">
                View all
                <ArrowRight size={14} />
              </Link>
            )}
          </div>

          {loading ? (
            <SkeletonRowList count={3} />
          ) : docsError ? (
            <EmptyState
              icon={FileText}
              title="Could not load documents"
              message={docsError}
              action={
                <button
                  type="button"
                  className="btn"
                  onClick={() => setReloadKey((key) => key + 1)}
                >
                  Try again
                </button>
              }
            />
          ) : !hasDocuments ? (
            <EmptyState
              icon={FileText}
              title="No documents yet"
              message="Pick a document type and generate your first document in under a minute."
              action={
                <Link to="/document-types" className="btn btn-primary">
                  <Wand2 size={16} />
                  Browse document types
                </Link>
              }
            />
          ) : (
            <div className="doc-rows">
              {recent.map((doc) => {
                const meta = statusMeta(doc.status);
                const category = typeCategories[doc.document_type_id] ?? "custom";
                const CatIcon = categoryIcon(category);
                return (
                  <article className="doc-row" key={doc.id}>
                    <span className={`cat-icon cat-${category}`} aria-hidden="true">
                      <CatIcon size={18} />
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
                    <span className="doc-row-date">{formatRelative(doc.created_at)}</span>
                    <IconButton
                      icon={Eye}
                      label={`Open ${doc.title}`}
                      size={16}
                      onClick={() => navigate(`/documents/${doc.id}`)}
                    />
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="side-stack">
          <div className="card">
            <h2 className="panel-title" style={{ marginBottom: 14 }}>
              Quick actions
            </h2>
            <div className="link-list">
              <Link to="/document-types" className="link-row">
                <span className="link-row-icon" aria-hidden="true">
                  <LayoutTemplate size={16} />
                </span>
                <span className="link-row-main">
                  <span className="link-row-title">Document types</span>
                  <span className="link-row-hint">Pick what to generate</span>
                </span>
              </Link>
              <Link to="/documents/custom" className="link-row">
                <span className="link-row-icon" aria-hidden="true">
                  <Sparkles size={16} />
                </span>
                <span className="link-row-main">
                  <span className="link-row-title">Custom document</span>
                  <span className="link-row-hint">Describe it and let AI draft it</span>
                </span>
              </Link>
              <Link to="/documents" className="link-row">
                <span className="link-row-icon" aria-hidden="true">
                  <FileText size={16} />
                </span>
                <span className="link-row-main">
                  <span className="link-row-title">My documents</span>
                  <span className="link-row-hint">
                    {loading ? "Loading…" : `${stats.total} in total`}
                  </span>
                </span>
              </Link>
              <Link to="/scan" className="link-row">
                <span className="link-row-icon" aria-hidden="true">
                  <Search size={16} />
                </span>
                <span className="link-row-main">
                  <span className="link-row-title">Document scanner</span>
                  <span className="link-row-hint">Score an uploaded document</span>
                </span>
              </Link>
              {user.role === "admin" && (
                <Link to="/admin/analytics" className="link-row">
                  <span className="link-row-icon" aria-hidden="true">
                    <LayoutDashboard size={16} />
                  </span>
                  <span className="link-row-main">
                    <span className="link-row-title">Analytics</span>
                    <span className="link-row-hint">Platform-wide activity</span>
                  </span>
                </Link>
              )}
              <Link to="/settings" className="link-row">
                <span className="link-row-icon" aria-hidden="true">
                  <Settings size={16} />
                </span>
                <span className="link-row-main">
                  <span className="link-row-title">Branding settings</span>
                  <span className="link-row-hint">Logo and document colours</span>
                </span>
              </Link>
            </div>
          </div>

          <div className="card">
            <h2 className="panel-title" style={{ marginBottom: 14 }}>
              Account
            </h2>
            <div className="kv">
              <div className="kv-row">
                <span className="kv-key">Name</span>
                <span className="kv-val">{user.name}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Email</span>
                <span className="kv-val">{user.email}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Organization</span>
                <span className="kv-val">{user.org_name ?? "—"}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Role</span>
                <span className="kv-val">
                  <span className="badge">{user.role}</span>
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}