import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import { listApprovals, submitDocument } from "../api/documents";
import { fetchImageBlob } from "../api/images";
import CommentsPanel from "../components/CommentsPanel";
import { useToast } from "../components/Toast";
import PhotosPanel from "../components/PhotosPanel";
import { AlertCircle, Check, Clock } from "../components/icons";
import { ConfirmDialog } from "../components/ui/Controls";
import { EmptyState, LoadingRow } from "../components/ui/Primitives";
import { useAuth } from "../auth/AuthContext";
import { usePresence } from "../hooks/usePresence";
import type {
  Approval,
  ApprovalAction,
  DocumentDetailOut,
  ImageOut,
  ImageSelection,
  SectionRegenerateResponse,
  SectionSchemaItem,
} from "../types";
import { formatDateTime } from "../utils/date";
import {
  downloadDocumentDocx,
  downloadDocumentPdf,
} from "../utils/download";

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
};

const APPROVAL_LABELS: Record<ApprovalAction, string> = {
  submitted: "Submitted for review",
  approved: "Approved",
  rejected: "Rejected",
};

const APPROVAL_ICONS: Record<ApprovalAction, typeof Clock> = {
  submitted: Clock,
  approved: Check,
  rejected: AlertCircle,
};

const IMAGE_MARKER_GLOBAL = /\{\{\s*image:\s*([^}\s]+)\s*\}\}/g;
const IMAGE_ROW_SIZE = 3;

type ContentBlock =
  | { kind: "paragraph" | "bullet" | "number" | "subheading"; text: string }
  | { kind: "table"; caption: string; header: string[]; rows: string[][] }
  | { kind: "images"; ids: string[] };

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < row.length; index += 1) {
    if (row[index] === "\\" && row[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (row[index] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += row[index];
    }
  }
  cells.push(current.trim());
  return cells;
}

function isSeparatorRow(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isTableCaption(line: string): boolean {
  return /^Table:\s*\S/i.test(line.trim());
}

function extractImageMarkers(line: string): { ids: string[]; text: string } {
  const ids: string[] = [];
  const text = line.replace(IMAGE_MARKER_GLOBAL, (_, id: string) => {
    ids.push(id);
    return " ";
  });
  return { ids, text };
}

function pushImageBlocks(ids: string[], blocks: ContentBlock[]): void {
  for (let index = 0; index < ids.length; index += IMAGE_ROW_SIZE) {
    blocks.push({ kind: "images", ids: ids.slice(index, index + IMAGE_ROW_SIZE) });
  }
}

function pushTextBlock(line: string, blocks: ContentBlock[]): void {
  if (!line.trim()) return;
  const subheading = line.match(/^\s*##\s+(.+)$/);
  if (subheading) {
    blocks.push({ kind: "subheading", text: subheading[1] });
    return;
  }
  const bullet = line.match(/^\s*[-•]\s+(.+)$/);
  if (bullet) {
    blocks.push({ kind: "bullet", text: bullet[1] });
    return;
  }
  const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
  if (numbered) {
    blocks.push({ kind: "number", text: line.trim() });
    return;
  }
  blocks.push({ kind: "paragraph", text: line.trim() });
}

function parseContentBlocks(text: string): ContentBlock[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ContentBlock[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const { ids, text: cleaned } = extractImageMarkers(lines[index]);
    const line = cleaned;
    if (!line.trim()) {
      pushImageBlocks(ids, blocks);
      continue;
    }

    const caption = line.trim().match(/^Table:\s*(.+)$/i);
    if (
      caption &&
      index + 2 < lines.length &&
      isSeparatorRow(lines[index + 2])
    ) {
      const header = splitTableRow(lines[index + 1]);
      const rows: string[][] = [];
      index += 2;
      while (
        index + 1 < lines.length &&
        lines[index + 1].trim() &&
        !isTableCaption(lines[index + 1]) &&
        !isSeparatorRow(lines[index + 1])
      ) {
        const cells = splitTableRow(lines[index + 1]);
        if (cells.length === header.length) rows.push(cells);
        index += 1;
      }
      blocks.push({
        kind: "table",
        caption: caption[1].trim(),
        header,
        rows,
      });
      pushImageBlocks(ids, blocks);
      continue;
    }

    pushImageBlocks(ids, blocks);
    pushTextBlock(line.trim(), blocks);
  }
  return blocks;
}

function renderInline(text: string): ReactNode[] {
  const clean = text.replace(IMAGE_MARKER_GLOBAL, " ");
  const nodes: ReactNode[] = [];
  const pattern = /\[ADD:[^\]]*\]|\*\*[^*]+\*\*|\*[^*]+\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(clean)) !== null) {
    if (match.index > last) nodes.push(clean.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("[ADD:")) {
      nodes.push(<mark className="placeholder" key={match.index}>{token}</mark>);
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={match.index}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < clean.length) nodes.push(clean.slice(last));
  return nodes;
}

function DocumentFigure({
  id,
  number,
  caption,
}: {
  id: string;
  number: number;
  caption: string | null;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const known = caption !== null;

  useEffect(() => {
    if (!known) {
      setUrl(null);
      setFailed(false);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    fetchImageBlob(id)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, known]);

  const unavailable = !known || failed;
  return (
    <figure className={`image-figure${unavailable ? " is-missing" : ""}`}>
      {unavailable ? (
        <div className="image-placeholder">
          <em>[Image unavailable]</em>
        </div>
      ) : url ? (
        <img src={url} alt={caption || `Figure ${number}`} />
      ) : (
        <div className="image-loading">Loading image…</div>
      )}
      <figcaption>
        Figure {number}: {caption || "Untitled image"}
      </figcaption>
    </figure>
  );
}

function ContentBlocks({
  text,
  images = [],
  figureStart = 1,
}: {
  text: string;
  images?: ImageOut[];
  figureStart?: number;
}) {
  const captionById = new Map(images.map((image) => [image.id, image.caption]));
  const blocks = parseContentBlocks(text);
  let figureNumber = figureStart;
  return (
    <div className="content-text">
      {blocks.map((block, index) => {
        if (block.kind === "table") {
          return (
            <div className="content-table-wrap" key={index}>
              <table className="content-table">
                <thead>
                  <tr>
                    {block.header.map((cell, cellIndex) => (
                      <th key={cellIndex}>{renderInline(cell)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex}>{renderInline(cell)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="table-caption">Table: {block.caption}</div>
            </div>
          );
        }
        if (block.kind === "images") {
          const figures = block.ids.map((imageId) => ({
            id: imageId,
            number: figureNumber++,
          }));
          return (
            <div className="image-row" key={index}>
              {figures.map((figure) => (
                <DocumentFigure
                  key={`${figure.id}-${figure.number}`}
                  id={figure.id}
                  number={figure.number}
                  caption={captionById.get(figure.id) ?? null}
                />
              ))}
            </div>
          );
        }
        if (block.kind === "subheading") {
          return <h3 className="content-subheading" key={index}>{renderInline(block.text)}</h3>;
        }
        if (block.kind === "bullet" || block.kind === "number") {
          return (
            <p className="content-list" key={index}>
              {block.kind === "bullet" ? "• " : ""}
              {renderInline(block.text)}
            </p>
          );
        }
        return <p key={index}>{renderInline(block.text)}</p>;
      })}
    </div>
  );
}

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
  const [downloadingPdf, setDownloadingPdf] = useState(false);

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

  // Approval workflow state
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  const [newImages, setNewImages] = useState<ImageSelection[]>([]);
  const [imageToInsert, setImageToInsert] = useState<Record<string, string>>({});
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const loadDocument = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [{ data }, history] = await Promise.all([
        api.get<DocumentDetailOut>(`/documents/${id}`),
        listApprovals(id).catch(() => [] as Approval[]),
      ]);
      setDoc(data);
      setApprovals(history);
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

  function handleImageUploaded(image: ImageOut) {
    setDoc((previous) =>
      previous
        ? { ...previous, images: [...(previous.images ?? []), image] }
        : previous,
    );
  }

  function insertImageMarker(key: string) {
    const imageId = imageToInsert[key];
    const textarea = textareaRefs.current[key];
    if (!imageId || !textarea) return;
    const current = editedContent[key] ?? "";
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const prefix = before.length > 0 && !/\s$/.test(before) ? "\n" : "";
    const suffix = after.length > 0 && !/^\s/.test(after) ? "\n" : "";
    const insertion = `${prefix}{{image:${imageId}}}${suffix}`;
    handleFieldChange(key, before + insertion + after);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const cursor = before.length + insertion.length;
      textarea.setSelectionRange(cursor, cursor);
    });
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
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setDownloading(false);
    }
  }

  async function handleDownloadPdf() {
    if (!id || !doc) return;
    setDownloadingPdf(true);
    try {
      await downloadDocumentPdf(id, doc.title);
      toast.success("PDF download started.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleSubmit() {
    if (!id || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitDocument(id);
      setConfirmSubmitOpen(false);
      await loadDocument();
      toast.success("Document submitted for review.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="page">
        <LoadingRow label="Loading document…" />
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
  const hasVisibleContent = editMode || orderedKeys.some((key) => Boolean(content[key]));

  const figureStarts: Record<string, number> = {};
  let nextFigureNumber = 1;
  for (const key of orderedKeys) {
    figureStarts[key] = nextFigureNumber;
    nextFigureNumber += (content[key] ?? "").match(IMAGE_MARKER_GLOBAL)?.length ?? 0;
  }

  const attachedImages = doc?.images ?? [];
  const placedImageIds = new Set(
    [...Object.values(content).join("\n").matchAll(IMAGE_MARKER_GLOBAL)].map(
      (match) => match[1],
    ),
  );
  const unplacedImages = attachedImages.filter((image) => !placedImageIds.has(image.id));

  const createdDate = doc ? new Date(doc.created_at).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }) : "";

  const isOwner = !!user && !!doc && doc.user_id === user.id;
  const isAdmin = user?.role === "admin";
  const locked =
    doc?.status === "submitted" || doc?.status === "approved";
  const latestRejection = [...approvals].reverse().find((a) => a.action === "rejected");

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
              <Link
                to={`/documents/${id}/versions`}
                className="muted link-like"
              >
                {versionCount} version{versionCount !== 1 ? "s" : ""}
              </Link>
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
              {isOwner && doc?.status === "draft" && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setConfirmSubmitOpen(true)}
                  disabled={submitting}
                >
                  {submitting ? "Submitting..." : "Submit for Review"}
                </button>
              )}
              {isOwner && (
                <button
                  type="button"
                  className="btn"
                  onClick={enterEditMode}
                  disabled={locked}
                  title={
                    locked
                      ? "This document is read-only while it is under review or approved."
                      : undefined
                  }
                >
                  Edit
                </button>
              )}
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
                onClick={handleDownloadPdf}
                disabled={downloadingPdf}
              >
                {downloadingPdf ? "Preparing PDF..." : "Download .pdf"}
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

      {locked && (
        <div
          className={`alert ${
            doc?.status === "approved" ? "alert-success" : "alert-info"
          }`}
        >
          {doc?.status === "approved" ? (
            <>This document has been approved and is now read-only.</>
          ) : isAdmin ? (
            <>
              This document is awaiting review. Approve or reject it from the{" "}
              <Link to="/admin/review-queue">Review Queue</Link>.
            </>
          ) : (
            <>This document is under review and is read-only until a decision is made.</>
          )}
        </div>
      )}

      {isOwner && latestRejection && doc?.status === "draft" && (
        <div className="alert alert-error">
          <strong>Rejected:</strong>{" "}
          {latestRejection.remarks?.trim() || "No remarks were provided."}
        </div>
      )}

      {error && doc && <div className="alert alert-error">{error}</div>}

      {unplacedImages.length > 0 && (
        <div className="alert alert-info image-warning" role="status">
          <strong>
            {unplacedImages.length} attached image
            {unplacedImages.length === 1 ? " is" : "s are"} not placed in any section.
          </strong>{" "}
          {editMode
            ? "Use Insert image on a section to add a placeholder."
            : "Switch to Edit mode to place them in a section."}
          <span className="image-warning-list">
            {unplacedImages.map((image) => image.caption || image.id).join(", ")}
          </span>
        </div>
      )}

      <div className="viewer-body">
        {id && (
          <section className="viewer-section viewer-photos">
            <h2>Upload new image</h2>
            <PhotosPanel
              documentId={id}
              sections={sections.map((section) => ({
                key: section.key,
                title: section.title,
              }))}
              value={newImages}
              onChange={setNewImages}
              onUploaded={handleImageUploaded}
              disabled={locked}
            />
          </section>
        )}
        {!hasVisibleContent && (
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
                <ContentBlocks
                  text={text}
                  images={attachedImages}
                  figureStart={figureStarts[key]}
                />
              </section>
            );
          }

          return (
            <section className="viewer-section editable" key={key}>
              <h2>{heading}</h2>
              {isPreviewing ? (
                <div className="regen-preview">
                  <div className="regen-preview-label">Regenerated content:</div>
                  <div className="regen-preview-text">
                    <ContentBlocks
                      text={preview[key].text}
                      images={attachedImages}
                      figureStart={figureStarts[key]}
                    />
                  </div>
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
                  {sectionMeta?.table && (
                    <div className="edit-hint">
                      Table format: <code>Table: {sectionMeta.table.caption || heading}</code>,
                      then <code>| {sectionMeta.table.columns.join(" | ")} |</code>,
                      <code>|{sectionMeta.table.columns.map(() => "---").join("|")}|</code>,
                      then one row per item.
                    </div>
                  )}
                  <textarea
                    ref={(element) => {
                      textareaRefs.current[key] = element;
                    }}
                    className="section-textarea"
                    value={editedContent[key] ?? ""}
                    onChange={(e) => handleFieldChange(key, e.target.value)}
                    rows={Math.max(4, Math.ceil((text?.length ?? 0) / 80))}
                  />
                  <div className="insert-image-bar">
                    <select
                      className="insert-image-select"
                      aria-label={`Image to insert in ${heading}`}
                      value={imageToInsert[key] ?? ""}
                      disabled={attachedImages.length === 0}
                      onChange={(event) =>
                        setImageToInsert((previous) => ({
                          ...previous,
                          [key]: event.target.value,
                        }))
                      }
                    >
                      <option value="">Choose an image…</option>
                      {attachedImages.map((image) => (
                        <option key={image.id} value={image.id}>
                          {image.caption || image.id}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!imageToInsert[key]}
                      onClick={() => insertImageMarker(key)}
                    >
                      Insert image
                    </button>
                  </div>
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

        <section className="approval-panel">
          <div className="approval-panel-head">
            <h2>Approval History</h2>
            <span className="muted">
              {approvals.length} event{approvals.length === 1 ? "" : "s"}
            </span>
          </div>
          {approvals.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No approval activity"
              message="This document has not been submitted for review yet."
            />
          ) : (
            <ol className="approval-list">
              {approvals.map((entry) => {
                const Icon = APPROVAL_ICONS[entry.action];
                return (
                  <li
                    key={entry.id}
                    className={`approval-item approval-${entry.action}`}
                  >
                    <span className="approval-item-icon" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    <div className="approval-item-body">
                      <div className="approval-item-line">
                        <strong>{APPROVAL_LABELS[entry.action]}</strong>
                        <span className="muted">
                          by {entry.reviewer_name ?? "Unknown reviewer"}
                        </span>
                        <span className="muted">
                          {formatDateTime(entry.created_at)}
                        </span>
                      </div>
                      {entry.remarks?.trim() && (
                        <p className="approval-remarks">{entry.remarks}</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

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

      <ConfirmDialog
        open={confirmSubmitOpen}
        title="Submit for review"
        message="Submit this document to an admin for review? You will not be able to edit it until a decision is made."
        confirmLabel={submitting ? "Submitting..." : "Submit for Review"}
        onConfirm={handleSubmit}
        onCancel={() => setConfirmSubmitOpen(false)}
      />
    </div>
  );
}
