import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, apiErrorMessage } from "../api/client";
import { getScan, listScans, scanDocument, type ScanTarget } from "../api/scans";
import { useToast } from "../components/Toast";
import { ToggleGroup, SelectMenu } from "../components/ui/Controls";
import { EmptyState, SkeletonRowList } from "../components/ui/Primitives";
import { AlertCircle, CircleCheck, FileText, Search, X } from "../components/icons";
import type {
  DocumentListItemOut,
  DocumentType,
  ScanOut,
  ScanQualityDimension,
} from "../types";
import { formatRelative } from "../utils/date";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_FILES = ".pdf,.docx,.png,.jpg,.jpeg";

const DIMENSION_LABELS: Record<string, string> = {
  relevance: "Relevance",
  clarity: "Clarity",
  completeness: "Completeness",
  tone_formatting: "Tone & formatting",
};

type ScanMode = "type" | "document";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function scoreTone(score: number): string {
  if (score >= 80) return "badge-approved";
  if (score >= 60) return "badge-submitted";
  return "badge-draft";
}

export default function ScanPage() {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<ScanMode>("type");
  const [types, setTypes] = useState<DocumentType[]>([]);
  const [documents, setDocuments] = useState<DocumentListItemOut[]>([]);
  const [targetId, setTargetId] = useState("");
  const [targetsLoading, setTargetsLoading] = useState(true);
  const [targetError, setTargetError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [result, setResult] = useState<ScanOut | null>(null);
  const [history, setHistory] = useState<ScanOut[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      setHistory(await listScans());
    } catch (err) {
      const message = apiErrorMessage(err);
      setHistoryError(message);
      toast.error(message);
    } finally {
      setHistoryLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    let active = true;
    setTargetsLoading(true);
    setTargetError(null);
    Promise.all([
      api.get<DocumentType[]>("/document-types"),
      api.get<DocumentListItemOut[]>("/documents"),
    ])
      .then(([typesResponse, documentsResponse]) => {
        if (!active) return;
        setTypes(Array.isArray(typesResponse.data) ? typesResponse.data : []);
        setDocuments(Array.isArray(documentsResponse.data) ? documentsResponse.data : []);
        setTargetsLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        const message = apiErrorMessage(err);
        setTargetError(message);
        setTargetsLoading(false);
        toast.error(message);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const targetOptions = useMemo(() => {
    if (mode === "type") {
      return types.map((type) => ({ id: type.id, label: type.name }));
    }
    return documents.map((document) => ({
      id: document.id,
      label: document.title,
    }));
  }, [mode, types, documents]);

  useEffect(() => {
    const available = mode === "type" ? types : documents;
    setTargetId(available[0]?.id ?? "");
  }, [mode, types, documents]);

  const qualityDimensions = useMemo(() => {
    if (!result) return [];
    return Object.entries(
      result.breakdown.quality_dimensions ?? {},
    ) as [string, ScanQualityDimension][];
  }, [result]);

  function acceptFile(next: File | null) {
    if (!next) return;
    if (next.size > MAX_FILE_SIZE) {
      const message = "File must be 10 MB or smaller.";
      setError(message);
      toast.error(message);
      return;
    }
    setFile(next);
    setError(null);
  }

  async function handleScan() {
    if (!file) {
      setError("Choose a file to scan.");
      return;
    }
    if (!targetId) {
      setError("Choose what to compare this document against.");
      return;
    }

    const target: ScanTarget =
      mode === "type"
        ? { kind: "document_type", id: targetId }
        : { kind: "document", id: targetId };

    setScanning(true);
    setError(null);
    try {
      const created = await scanDocument(file, target);
      setResult(created);
      setHistory((previous) => [created, ...(previous ?? [])]);
      toast.success("Document scanned.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setScanning(false);
    }
  }

  async function openScan(scanId: string) {
    setError(null);
    try {
      setResult(await getScan(scanId));
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Document scanner</h1>
          <p className="muted">
            Upload a document and get a scored review against a document type or
            one of your documents.
          </p>
        </div>
      </div>

      <div className="scan-layout">
        <div className="scan-main">
          <section className="card">
            <div className="panel-head">
              <h2 className="panel-title">New scan</h2>
            </div>

            <div className="scan-form-grid">
              <ToggleGroup
                ariaLabel="Compare against"
                value={mode}
                options={[
                  { id: "type", label: "Document type" },
                  { id: "document", label: "My document" },
                ]}
                onChange={(value) => setMode(value as ScanMode)}
              />
              <SelectMenu
                label={mode === "type" ? "Document type" : "Document"}
                value={targetId}
                options={
                  targetOptions.length
                    ? targetOptions
                    : [{ id: "", label: targetsLoading ? "Loading…" : "None available" }]
                }
                onChange={setTargetId}
                disabled={targetsLoading || targetOptions.length === 0}
              />
            </div>

            {targetError && (
              <div className="scan-alert" role="alert">
                <AlertCircle size={16} />
                <span>{targetError}</span>
              </div>
            )}

            <div
              className={`scan-dropzone${dragging ? " is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                acceptFile(event.dataTransfer.files[0] ?? null);
              }}
            >
              <input
                ref={inputRef}
                className="scan-file-input"
                type="file"
                accept={ACCEPTED_FILES}
                onChange={(event) => acceptFile(event.target.files?.[0] ?? null)}
              />
              <span className="scan-dropzone-icon" aria-hidden="true">
                <FileText size={28} />
              </span>
              <strong>Drop a document here</strong>
              <span className="muted">PDF, DOCX, PNG or JPG · up to 10 MB</span>
              <button
                type="button"
                className="btn"
                onClick={() => inputRef.current?.click()}
              >
                Choose file
              </button>
            </div>

            {file && (
              <div className="scan-file-chip">
                <FileText size={16} />
                <span className="scan-file-name">{file.name}</span>
                <span className="muted">{formatFileSize(file.size)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove selected file"
                  onClick={() => {
                    setFile(null);
                    if (inputRef.current) inputRef.current.value = "";
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {error && (
              <div className="scan-alert" role="alert">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            <div className="scan-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={scanning || !file || !targetId}
                onClick={() => void handleScan()}
              >
                {scanning ? (
                  <>
                    <span className="spinner spinner-inline" aria-hidden="true" />
                    Scanning...
                  </>
                ) : (
                  <>
                    <Search size={16} />
                    Scan document
                  </>
                )}
              </button>
            </div>
          </section>

          <section className="card">
            <div className="panel-head">
              <h2 className="panel-title">Scan result</h2>
              {result && (
                <span className={`badge ${scoreTone(result.score)}`}>
                  {formatRelative(result.created_at)}
                </span>
              )}
            </div>

            {!result ? (
              <EmptyState
                icon={Search}
                title="No result yet"
                message="Choose a file above and run a scan to see the score and feedback."
              />
            ) : (
              <div className="scan-result">
                <div className="scan-score-head">
                  <div className="scan-score">
                    <strong>{Math.round(result.score)}</strong>
                    <span>/ 100</span>
                  </div>
                  <div className="scan-score-meta">
                    <strong>{result.filename}</strong>
                    <span className="muted">
                      Compared against{" "}
                      {result.document_type_id ? "a document type" : "one of your documents"}
                    </span>
                    {result.breakdown.ocr_note && (
                      <span className="scan-ocr-note">{result.breakdown.ocr_note}</span>
                    )}
                  </div>
                </div>

                <div className="breakdown-list">
                  <div className="breakdown-row">
                    <span className="breakdown-name">Structure</span>
                    <span className="breakdown-track">
                      <span
                        className="breakdown-fill"
                        style={{ width: `${result.breakdown.structure_score}%` }}
                      />
                    </span>
                    <span className="breakdown-count">
                      {Math.round(result.breakdown.structure_score)}
                    </span>
                  </div>
                  <div className="breakdown-row">
                    <span className="breakdown-name">Quality</span>
                    <span className="breakdown-track">
                      <span
                        className="breakdown-fill"
                        style={{ width: `${result.breakdown.quality_score}%` }}
                      />
                    </span>
                    <span className="breakdown-count">
                      {Math.round(result.breakdown.quality_score)}
                    </span>
                  </div>
                </div>

                <div className="scan-section-block">
                  <h3 className="scan-subtitle">
                    <CircleCheck size={15} /> Sections found
                  </h3>
                  <div className="scan-chip-row">
                    {result.breakdown.sections_found.length ? (
                      result.breakdown.sections_found.map((section) => (
                        <span
                          key={section.key || section.title}
                          className="scan-chip is-found"
                        >
                          {section.title}
                          {!section.required && " · optional"}
                        </span>
                      ))
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </div>
                </div>

                <div className="scan-section-block">
                  <h3 className="scan-subtitle">
                    <AlertCircle size={15} /> Sections missing
                  </h3>
                  <div className="scan-chip-row">
                    {result.breakdown.sections_missing.length ? (
                      result.breakdown.sections_missing.map((section) => (
                        <span
                          key={section.key || section.title}
                          className="scan-chip is-missing"
                        >
                          {section.title}
                          {section.required ? " · required" : " · optional"}
                        </span>
                      ))
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </div>
                </div>

                {qualityDimensions.length > 0 && (
                  <div className="scan-section-block">
                    <h3 className="scan-subtitle">Quality dimensions</h3>
                    <div className="scan-dimensions">
                      {qualityDimensions.map(([key, item]) => (
                        <div key={key} className="scan-dimension">
                          <div className="breakdown-row">
                            <span className="breakdown-name">
                              {DIMENSION_LABELS[key] ?? key}
                            </span>
                            <span className="breakdown-track">
                              <span
                                className="breakdown-fill"
                                style={{ width: `${item.score}%` }}
                              />
                            </span>
                            <span className="breakdown-count">
                              {Math.round(item.score)}
                            </span>
                          </div>
                          <p className="muted scan-dimension-comment">{item.comment}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="scan-feedback-grid">
                  <div>
                    <h3 className="scan-subtitle">Issues</h3>
                    {result.feedback.issues.length ? (
                      <ul className="scan-feedback-list">
                        {result.feedback.issues.map((issue, index) => (
                          <li key={`${index}-${issue.slice(0, 20)}`}>{issue}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">No specific issues reported.</p>
                    )}
                  </div>
                  <div>
                    <h3 className="scan-subtitle">Suggestions</h3>
                    {result.feedback.suggestions.length ? (
                      <ul className="scan-feedback-list">
                        {result.feedback.suggestions.map((suggestion, index) => (
                          <li key={`${index}-${suggestion.slice(0, 20)}`}>
                            {suggestion}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">No suggestions reported.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        <aside className="side-stack">
          <div className="card">
            <div className="panel-head">
              <h2 className="panel-title">Scan history</h2>
            </div>
            {historyLoading ? (
              <SkeletonRowList count={4} />
            ) : historyError ? (
              <EmptyState
                icon={AlertCircle}
                title="Could not load history"
                message={historyError}
                action={
                  <button type="button" className="btn" onClick={() => void loadHistory()}>
                    Try again
                  </button>
                }
              />
            ) : !history?.length ? (
              <EmptyState
                icon={Search}
                title="No scans yet"
                message="Your completed scans will appear here."
              />
            ) : (
              <div className="doc-rows">
                {history.map((scan) => (
                  <button
                    key={scan.id}
                    type="button"
                    className={`scan-history-row${
                      result?.id === scan.id ? " is-active" : ""
                    }`}
                    onClick={() => void openScan(scan.id)}
                  >
                    <span className="scan-history-score">
                      {Math.round(scan.score)}
                    </span>
                    <span className="doc-row-main">
                      <span className="doc-row-title">{scan.filename}</span>
                      <span className="doc-row-meta">
                        {formatRelative(scan.created_at)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
