import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import CommentsPanel from "../components/CommentsPanel";
import { useToast } from "../components/Toast";
import { useAuth } from "../auth/AuthContext";
import { usePresence } from "../hooks/usePresence";
import type {
  DocumentDetailOut,
  SectionRegenerateResponse,
  SectionSchemaItem,
} from "../types";
import { downloadDocumentDocx } from "../utils/download";

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Submitted",
  reviewed: "Reviewed",
  approved: "Approved",
};

export default function DocumentViewerPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { viewers } = usePresence(id);

  const [doc, setDoc] = useState<DocumentDetailOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  // Edit mode state
  const [editMode, setEditMode] = useState(false);
  const [editedContent, setEditedContent] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Regeneration state (keyed by section_key)
  const [regenInstructions, setRegenInstructions] = useState<Record<string, string>>({});
  const [regenerating, setRegenerating] = useState<Record<string, boolean>>({});
  const [preview, setPreview] = useState<Record<string, SectionRegenerateResponse>>({});

  // Version info
  const [versionCount, setVersionCount] = useState<number>(0);

  const loadDocument = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<DocumentDetailOut>(`/documents/${id}`);
      setDoc(data);
      setVersionCount(data.version_count ?? 0);
      const content = data.content_json?.content ?? {};
      setEditedContent(content);
    } catch (err) {
      setError(apiErrorMessage(err));
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { loadDocument(); }, [loadDocument]);

  function enterEditMode() {
    if (!doc) return;
    setEditedContent(doc.content_json?.content ?? {});
    setPreview({});
    setRegenInstructions({});
    setEditMode(true);
    setDirty(false);
  }

  function cancelEdit() {
    setEditMode(false);
    setPreview({});
    setRegenInstructions({});
    setDirty(false);
  }

  function handleFieldChange(key: string, value: string) {
    setEditedContent((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
    // Clear any pending preview for this section when user edits
    if (preview[key]) {
      setPreview((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSave() {
    if (!id || !doc) return;
    setSaving(true);
    setError(null);
    try {
      await api.put(`/documents/${id}`, {
        content_json: { content: editedContent },
      });
      // Reload document to get new version_count, docx_path, updated_at
      await loadDocument();
      setEditMode(false);
      setPreview({});
      setDirty(false);
      toast.success("Changes saved as a new version.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerate(key: string) {
    if (!id) return;
    const instruction = regenInstructions[key];
    if (!instruction?.trim()) return;
    setRegenerating((prev) => ({ ...prev, [key]: true }));
    setError(null);
    try {
      const { data } = await api.post<SectionRegenerateResponse>(
        `/documents/${id}/regenerate-section`,
        { section_key: key, instruction: instruction.trim() },
      );
      setPreview((prev) => ({ ...prev, [key]: data }));
      toast.success("Section regenerated — review it, then accept or discard.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setRegenerating((prev) => ({ ...prev, [key]: false }));
    }
  }

  function acceptPreview(key: string) {
    const p = preview[key];
    if (!p) return;
    handleFieldChange(key, p.text);
    setPreview((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setRegenInstructions((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function discardPreview(key: string) {
    setPreview((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setRegenInstructions((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function handleDownload() {
    if (!id || !doc) return;
    setDownloading(true);
    try {
      await downloadDocumentDocx(id, doc.title);
      toast.success("Download started.");
    } catch {
      setError("Failed to download the document. Please try again.");
      toast.error("Failed to download the document. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="page">
        <p className="muted">Loading document...</p>
      </div>
    );
  }

  if (error && !doc) {
    return (
      <div className="page">
        <div className="alert alert-error">{error ?? "Document not found."}</div>
        <button type="button" className="btn" onClick={() => navigate("/documents")}>
          Back to Documents
        </button>
      </div>
    );
  }

  const sections = doc?.document_type?.sections ?? [];
  const content = editMode ? editedContent : (doc?.content_json?.content ?? {});

  const sectionByKey = new Map<string, SectionSchemaItem>();
  for (const s of sections) {
    sectionByKey.set(s.key, s);
  }

  const orderedKeys = sections.length > 0
    ? sections.map((s) => s.key)
    : Object.keys(content);

  const createdDate = doc ? new Date(doc.created_at).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }) : "";

  return (
    <div className="page viewer-page">
      <div className="page-head">
        <div>
          <h1>{doc?.title}</h1>
          <div className="doc-meta">
            <span className={`badge badge-status badge-${doc?.status}`}>
              {STATUS_LABELS[doc?.status ?? ""] ?? doc?.status}
            </span>
            {doc?.document_type && (
              <span className="badge">{doc.document_type.name}</span>
            )}
            <span className="muted">{createdDate}</span>
            {versionCount > 0 && (
              <span
                className="muted link-like"
                onClick={() => navigate(`/documents/${id}/versions`)}
              >
                {versionCount} version{versionCount !== 1 ? "s" : ""}
              </span>
            )}
            {viewers.length > 1 && (
              <span className="presence-indicator" title={viewers.map((v) => v.user_name).join(", ")}>
                {viewers.length} viewing
              </span>
            )}
          </div>
        </div>
        <div className="actions">
          {editMode ? (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
                disabled={saving || !dirty}
              >
                {saving ? "Saving..." : dirty ? "Save Changes" : "No Changes"}
              </button>
              <button type="button" className="btn" onClick={cancelEdit}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={enterEditMode}>
                Edit
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownload}
                disabled={downloading}
              >
                {downloading ? "Downloading..." : "Download .docx"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => navigate("/documents")}
              >
                All Documents
              </button>
            </>
          )}
        </div>
      </div>

      <div className="viewer-body">
        {orderedKeys.length === 0 && (
          <p className="muted">No content was generated for this document.</p>
        )}
        {orderedKeys.map((key) => {
          const sectionMeta = sectionByKey.get(key);
          const heading = sectionMeta?.title ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          const text = content[key];
          const isPreviewing = !!preview[key];
          const isRegening = !!regenerating[key];

          if (!editMode) {
            if (!text) return null;
            return (
              <section className="viewer-section" key={key}>
                <h2>{heading}</h2>
                <div className="content-text">{text}</div>
              </section>
            );
          }

          return (
            <section className="viewer-section editable" key={key}>
              <h2>{heading}</h2>
              {isPreviewing ? (
                <div className="regen-preview">
                  <div className="regen-preview-label">Regenerated content:</div>
                  <div className="content-text regen-preview-text">{preview[key].text}</div>
                  <div className="regen-preview-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => acceptPreview(key)}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => discardPreview(key)}
                    >
                      Discard
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <textarea
                    className="section-textarea"
                    value={editedContent[key] ?? ""}
                    onChange={(e) => handleFieldChange(key, e.target.value)}
                    rows={Math.max(4, Math.ceil((text?.length ?? 0) / 80))}
                  />
                  <div className="regen-bar">
                    <input
                      type="text"
                      className="regen-input"
                      placeholder={`Regenerate: e.g. "make it shorter", "add more detail", "rewrite in formal tone"`}
                      value={regenInstructions[key] ?? ""}
                      onChange={(e) =>
                        setRegenInstructions((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !isRegening) handleRegenerate(key);
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleRegenerate(key)}
                      disabled={isRegening || !regenInstructions[key]?.trim()}
                    >
                      {isRegening ? "Regenerating..." : "Regenerate"}
                    </button>
                  </div>
                </>
              )}
            </section>
          );
        })}

        {id && (
          <CommentsPanel
            documentId={id}
            sectionKeys={
              doc?.document_type?.sections.map((s) => s.key) ??
              Object.keys(doc?.content_json?.content ?? {})
            }
            currentUserId={user?.id ?? null}
          />
        )}
      </div>
    </div>
  );
}
