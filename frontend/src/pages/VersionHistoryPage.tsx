import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import { restoreDocumentVersion } from "../api/documents";
import { useToast } from "../components/Toast";
import { RotateCcw } from "../components/icons";
import { ConfirmDialog } from "../components/ui/Controls";
import { EmptyState, LoadingRow } from "../components/ui/Primitives";
import type { DocumentOut, VersionDetail, VersionListItem } from "../types";

export default function VersionHistoryPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [versions, setVersions] = useState<VersionListItem[]>([]);
  const [document, setDocument] = useState<DocumentOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expanded, setExpanded] = useState<number | null>(null);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadVersions = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [versionsResponse, documentResponse] = await Promise.all([
        api.get<VersionListItem[]>(`/documents/${id}/versions`),
        api.get<DocumentOut>(`/documents/${id}`),
      ]);
      setVersions(versionsResponse.data);
      setDocument(documentResponse.data);
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { loadVersions(); }, [loadVersions]);

  async function toggleVersion(versionNumber: number) {
    if (expanded === versionNumber) {
      setExpanded(null);
      setDetail(null);
      return;
    }
    setExpanded(versionNumber);
    setDetailLoading(true);
    setDetail(null);
    try {
      const { data } = await api.get<VersionDetail>(
        `/documents/${id}/versions/${versionNumber}`,
      );
      setDetail(data);
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleRestore() {
    if (!id || restoreTarget === null || restoring) return;
    setRestoring(true);
    try {
      await restoreDocumentVersion(id, restoreTarget);
      toast.success(`Restored v${restoreTarget} as a new version.`);
      setRestoreTarget(null);
      setExpanded(null);
      setDetail(null);
      navigate(`/documents/${id}`);
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setRestoring(false);
    }
  }

  const locked =
    document?.status === "submitted" || document?.status === "approved";

  if (loading) {
    return (
      <div className="page">
        <LoadingRow label="Loading versions…" />
      </div>
    );
  }

  if (error && versions.length === 0) {
    return (
      <div className="page">
        <div className="alert alert-error">{error}</div>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={loadVersions}>
            Try again
          </button>
          <button type="button" className="btn" onClick={() => navigate(`/documents/${id}`)}>
            Back to Document
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Version History</h1>
          <p className="muted">{versions.length} version{versions.length !== 1 ? "s" : ""}</p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => navigate(`/documents/${id}`)}
          >
            Back to Document
          </button>
        </div>
      </div>

      {error && versions.length > 0 && (
        <div className="alert alert-error">{error}</div>
      )}

      {versions.length === 0 ? (
        <EmptyState
          icon={RotateCcw}
          title="No versions yet"
          message="Edits and regenerations will appear here as new versions."
          action={
            <button type="button" className="btn" onClick={() => navigate(`/documents/${id}`)}>
              Back to Document
            </button>
          }
        />
      ) : (
      <div className="version-list">
        {versions.map((v) => {
          const isExpanded = expanded === v.version_number;
          const date = new Date(v.created_at).toLocaleString();
          return (
            <div className="version-card" key={v.id}>
              <button
                type="button"
                className="version-card-header"
                onClick={() => toggleVersion(v.version_number)}
                aria-expanded={isExpanded}
              >
                <div className="version-card-left">
                  <span className="version-number">v{v.version_number}</span>
                  <span className="version-date">{date}</span>
                </div>
                <div className="version-card-right">
                  {v.changed_sections.length > 0 && (
                    <span className="version-changes">
                      {v.changed_sections.length} section{v.changed_sections.length !== 1 ? "s" : ""} changed
                    </span>
                  )}
                  {v.changed_sections.length === 0 && (
                    <span className="muted">initial</span>
                  )}
                  <span className="version-expand-icon">{isExpanded ? "\u2212" : "+"}</span>
                </div>
              </button>
              {isExpanded && (
                <div className="version-card-body">
                  {detailLoading && <LoadingRow label="Loading content…" />}
                  {!detailLoading && detail && (
                    <div className="version-content">
                      {v.changed_sections.length > 0 && (
                        <div className="version-changed-sections">
                          <span className="muted">Changed sections: </span>
                          {v.changed_sections.map((s) => (
                            <span className="badge" key={s}>{s.replace(/_/g, " ")}</span>
                          ))}
                        </div>
                      )}
                      <div className="version-sections">
                        {Object.entries(detail.content_json?.content ?? {}).map(
                          ([key, text]) => (
                            <div className="version-section" key={key}>
                              <h4>{key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</h4>
                              <div className="content-text">{text}</div>
                            </div>
                          ),
                        )}
                      </div>
                      <div className="actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={locked}
                          title={
                            locked
                              ? `Restore is unavailable while the document is ${document?.status}.`
                              : undefined
                          }
                          onClick={() => setRestoreTarget(v.version_number)}
                        >
                          <RotateCcw size={15} />
                          {locked ? "Restore unavailable" : "Restore this version"}
                        </button>
                      </div>
                      {locked && (
                        <p className="field-hint">
                          Restore is unavailable while the document is{" "}
                          {document?.status}. Submit it for review again only after
                          restoring a draft.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      )}

      <ConfirmDialog
        open={restoreTarget !== null}
        title={`Restore v${restoreTarget}`}
        message={
          restoreTarget === null
            ? undefined
            : `Replace the current content with v${restoreTarget}? This creates a new version and keeps all existing history.`
        }
        confirmLabel={restoring ? "Restoring..." : "Restore version"}
        onConfirm={handleRestore}
        onCancel={() => setRestoreTarget(null)}
      />
    </div>
  );
}
