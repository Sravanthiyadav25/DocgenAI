import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  FileText,
  Inbox,
  Loader2,
  Sparkles,
  Wand2,
} from "../components/icons";
import { useToast } from "../components/Toast";
import PhotosPanel from "../components/PhotosPanel";
import { EmptyState, LoadingRow } from "../components/ui/Primitives";
import type { DocumentType, GenerateRequest, ImageSelection } from "../types";
import { formatElapsed, useElapsed } from "../hooks/useElapsed";
import { categoryIcon, categoryLabel } from "../utils/documents";

const TITLE_MAX = 300;
/** Sections shown per step before moving to the next chunk. */
const SECTIONS_PER_STEP = 3;

type Stage = "form" | "generating";

interface Step {
  id: number;
  label: string;
}

export default function GenerateDocumentPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [docType, setDocType] = useState<DocumentType | null>(null);
  const [loadingType, setLoadingType] = useState(true);
  const [typeError, setTypeError] = useState<string | null>(null);

  const [stage, setStage] = useState<Stage>("form");
  const [stepIndex, setStepIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);

  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [images, setImages] = useState<ImageSelection[]>([]);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const elapsedMs = useElapsed(stage === "generating", attempt);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoadingType(true);
    setTypeError(null);
    api
      .get<DocumentType>(`/document-types/${id}`)
      .then(({ data }) => {
        if (!active) return;
        setDocType(data);
        const initial: Record<string, string> = {};
        for (const s of data.sections) initial[s.key] = "";
        setFieldValues(initial);
      })
      .catch((err) => {
        if (active) setTypeError(apiErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoadingType(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  /**
   * Sections are grouped into chunks so long templates stay readable. A
   * template with fewer sections than the chunk size gets a single step.
   */
  const steps = useMemo<Step[]>(() => {
    const sections = docType?.sections ?? [];
    const count = Math.max(1, Math.ceil(sections.length / SECTIONS_PER_STEP));
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      label: `Section ${i + 1}`,
    }));
  }, [docType]);

  const chunks = useMemo(() => {
    const sections = docType?.sections ?? [];
    if (sections.length === 0) return [];
    const out: DocumentType["sections"][] = [];
    for (let i = 0; i < sections.length; i += SECTIONS_PER_STEP) {
      out.push(sections.slice(i, i + SECTIONS_PER_STEP));
    }
    return out;
  }, [docType]);

  const currentSections = chunks[stepIndex] ?? [];
  const isLastStep = stepIndex === steps.length - 1;
  const isFirstStep = stepIndex === 0;
  const imagesUploading = images.some((item) => item.status === "uploading");

  const completion = useMemo(() => {
    const sections = docType?.sections ?? [];
    if (sections.length === 0) return { filled: 0, required: 0, total: 0, ready: false };
    let filled = 0;
    let required = 0;
    let requiredFilled = 0;
    for (const s of sections) {
      if (s.required) required += 1;
      const has = Boolean((fieldValues[s.key] ?? "").trim());
      if (has) filled += 1;
      if (s.required && has) requiredFilled += 1;
    }
    return {
      filled,
      required,
      total: sections.length,
      ready: required === 0 ? filled > 0 : requiredFilled === required,
    };
  }, [docType, fieldValues]);

  const updateField = useCallback((key: string, value: string) => {
    setFieldValues((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  function validateStep(): boolean {
    if (!docType) return false;
    const errors: Record<string, string> = {};

    if (isFirstStep && !title.trim()) {
      errors.__title = "Give the document a title.";
    }

    for (const section of currentSections) {
      if (section.required && !(fieldValues[section.key] ?? "").trim()) {
        errors[section.key] = `${section.title} is required`;
      }
    }

    setFieldErrors(errors);
    if (errors.__title) setTitleError(errors.__title);
    return Object.keys(errors).length === 0;
  }

  function goNext() {
    if (!validateStep()) {
      toast.error("Please fill in the required fields.");
      return;
    }
    setTitleError(null);
    setStepIndex((i) => Math.min(i + 1, steps.length - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goBack() {
    setStepIndex((i) => Math.max(i - 1, 0));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function jumpToStep(index: number) {
    // Only allow jumping backwards, so a step is never skipped unvalidated.
    if (index < stepIndex) {
      setStepIndex(index);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function handleGenerate() {
    if (!docType || !id) return;
    if (!validateStep()) {
      toast.error("Please fill in the required fields.");
      return;
    }

    const cleanedValues: Record<string, string> = {};
    for (const [key, value] of Object.entries(fieldValues)) {
      if (value.trim()) cleanedValues[key] = value.trim();
    }

    setAttempt((n) => n + 1);
    setGenerationError(null);
    setStage("generating");
    setSubmitting(true);

    try {
      const payload: GenerateRequest = {
        document_type_id: id,
        title: title.trim(),
        field_values: cleanedValues,
        images: images
          .filter((item) => item.id && item.status === "ready")
          .map((item) => ({
            id: item.id as string,
            caption: item.caption.trim() || undefined,
            section_key: item.sectionKey || undefined,
          })),
      };
      const { data } = await api.post("/documents/generate", payload);
      toast.success("Document generated successfully.");
      navigate(`/documents/${data.id}`, { replace: true });
    } catch (err) {
      const message = apiErrorMessage(err);
      setGenerationError(message);
      toast.error(message);
      // Return to the form so the user can adjust and retry; the timer resets.
      setStage("form");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingType) {
    return (
      <div className="page">
        <LoadingRow label="Loading document type…" />
      </div>
    );
  }

  if (typeError || !docType) {
    return (
      <div className="page">
        <EmptyState
          icon={Inbox}
          title="Document type unavailable"
          message={typeError ?? "This document type could not be found."}
          action={
            <button
              type="button"
              className="btn"
              onClick={() => navigate("/document-types")}
            >
              Back to Document Types
            </button>
          }
        />
      </div>
    );
  }

  const TypeIcon = categoryIcon(docType.category);

  if (stage === "generating") {
    return (
      <div className="page generate-page">
        <div className="generating-panel" role="status" aria-live="polite">
          <span className="stat-card-icon" aria-hidden="true">
            <Sparkles size={20} />
          </span>
          <h2>Generating your document</h2>
          <p className="muted">
            The AI is writing each section of{" "}
            <strong>{title.trim() || docType.name}</strong>. This can take up to a minute.
          </p>

          {/*
            The generate endpoint is synchronous, so the real percentage is
            unknown until it returns. The bar is therefore indeterminate and
            only the elapsed timer conveys progress.
          */}
          <div className="generating-bar">
            <div className="generating-bar-fill" />
          </div>
          <span className="generating-elapsed">{`Elapsed ${formatElapsed(elapsedMs)}`}</span>
          <span className="result-count">
            Keep this tab open. You can safely come back to this page.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="page generate-page">
      <div className="page-head">
        <div>
          <h1>Generate document</h1>
          <p className="muted">
            <span className={`badge badge-cat cat-${docType.category}`}>
              <TypeIcon size={12} />
              {categoryLabel(docType.category)}
            </span>{" "}
            · {docType.name}
          </p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => navigate("/document-types")}
        >
          <ArrowLeft size={15} />
          Back
        </button>
      </div>

      <div className="step-meta">
        <span>
          Step {stepIndex + 1} of {steps.length} · {completion.filled} of{" "}
          {completion.total} sections filled
        </span>
        <span>{Math.round((completion.filled / Math.max(1, completion.total)) * 100)}%</span>
      </div>
      <div className="progress-track" aria-hidden="true">
        <div
          className="progress-fill"
          style={{
            width: `${
              ((stepIndex + (isLastStep ? 1 : 0)) / Math.max(1, steps.length)) * 100
            }%`,
          }}
        />
      </div>

      <div className="stepper" role="group" aria-label="Form steps">
        {steps.map((step, index) => {
          const done = index < stepIndex;
          const current = index === stepIndex;
          return (
            <button
              key={step.id}
              type="button"
              className={[
                "stepper-item",
                current ? "is-current" : "",
                done ? "is-done" : "",
                index < stepIndex ? "is-clickable" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-current={current ? "step" : undefined}
              disabled={!current && !done}
              onClick={() => jumpToStep(index)}
            >
              <span className="stepper-index">
                {done ? <Check size={11} /> : index + 1}
              </span>
              <span>{step.label}</span>
            </button>
          );
        })}
      </div>

      {generationError && (
        <div className="alert alert-error">{generationError}</div>
      )}

      <div className="page-split">
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (isLastStep) handleGenerate();
            else goNext();
          }}
        >
          {isFirstStep && (
            <div className="field-row">
              <label className="field">
                <span>
                  Document title <span className="field-required">*</span>
                </span>
                <input
                  type="text"
                  maxLength={TITLE_MAX}
                  placeholder="e.g. Q3 Business Report"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (titleError) setTitleError(null);
                  }}
                  aria-invalid={titleError ? true : undefined}
                />
              </label>
              <span className="char-counter">{title.length} / {TITLE_MAX}</span>
            </div>
          )}

          {titleError && isFirstStep && (
            <span className="field-error">{titleError}</span>
          )}

          <h2 className="section-heading">
            {isFirstStep ? "Section content" : steps[stepIndex].label}
          </h2>
          <p className="muted">
            {isLastStep
              ? "Review your entries, then generate. The AI writes the full document from these details."
              : "Fill in the details for each section. Required fields are marked."}
          </p>

          {currentSections.map((section) => (
            <label className="field" key={section.key}>
              <span>
                {section.title}
                {section.required && <span className="field-required"> *</span>}
              </span>
              {section.description_for_ai && (
                <span className="field-hint">{section.description_for_ai}</span>
              )}
              <textarea
                rows={4}
                placeholder={
                  section.description_for_ai || `Enter content for ${section.title}`
                }
                value={fieldValues[section.key] ?? ""}
                onChange={(e) => updateField(section.key, e.target.value)}
                aria-invalid={fieldErrors[section.key] ? true : undefined}
              />
              {fieldErrors[section.key] && (
                <span className="field-error">{fieldErrors[section.key]}</span>
              )}
            </label>
          ))}

          {isLastStep && (
            <PhotosPanel
              sections={docType.sections.map((section) => ({
                key: section.key,
                title: section.title,
              }))}
              value={images}
              onChange={setImages}
              disabled={submitting}
            />
          )}

          <div className="actions">
            {!isFirstStep && (
              <button
                type="button"
                className="btn"
                onClick={goBack}
                disabled={submitting}
              >
                <ArrowLeft size={15} />
                Back
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || imagesUploading || (isLastStep && !completion.ready)}
            >
              {isLastStep ? (
                <>
                  <Wand2 size={15} />
                  {submitting ? "Generating…" : "Generate document"}
                </>
              ) : (
                <>
                  Continue
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
        </form>

        <aside className="side-stack">
          <div className="checklist">
            <span className="checklist-title">Sections</span>
            {(docType.sections ?? []).map((section) => {
              const filled = Boolean((fieldValues[section.key] ?? "").trim());
              const isCurrent = currentSections.some((s) => s.key === section.key);
              return (
                <button
                  key={section.key}
                  type="button"
                  className={[
                    "checklist-item",
                    filled ? "is-done" : "",
                    !filled && isCurrent ? "is-current" : "",
                    isCurrent ? "is-clickable" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => {
                    const index = chunks.findIndex((c) =>
                      c.some((s) => s.key === section.key),
                    );
                    if (index >= 0) {
                      setStepIndex(index);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                  }}
                >
                  {filled ? (
                    <CircleCheck size={15} />
                  ) : isCurrent ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <FileText size={15} />
                  )}
                  <span className="checklist-label">{section.title}</span>
                  {section.required && !filled && (
                    <span className="field-required">*</span>
                  )}
                </button>
              );
            })}
          </div>

          {docType.description && (
            <div className="card">
              <h3 className="panel-title" style={{ marginBottom: 8 }}>
                About this template
              </h3>
              <p className="muted">{docType.description}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}