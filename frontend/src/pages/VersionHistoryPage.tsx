import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import { useToast } from "../components/Toast";
import type { VersionDetail, VersionListItem } from "../types";

export default function VersionHistoryPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [versions, setVersions] = useState<VersionListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expanded, setExpanded] = useState<number | null>(null);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadVersions = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.get<VersionListItem[]>(`/documents/${id}/versions`);
      setVersions(data);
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

  if (loading) {
    return (
      <div className="page">
        <p className="muted">Loading versions...</p>
      </div>
    );
  }

  if (error && versions.length === 0) {
    return (
      <div className="page">
        <div className="alert alert-error">{error}</div>
        <button type="button" className="btn" onClick={() => navigate(`/documents/${id}`)}>
          Back to Document
        </button>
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

      <div className="version-list">
        {versions.map((v) => {
          const isExpanded = expanded === v.version_number;
          const date = new Date(v.created_at).toLocaleString();
          return (
            <div className="version-card" key={v.id}>
              <div
                className="version-card-header"
                onClick={() => toggleVersion(v.version_number)}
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
              </div>
              {isExpanded && (
                <div className="version-card-body">
                  {detailLoading && <p className="muted">Loading content...</p>}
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
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
