import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { apiErrorMessage, apiErrorStatus } from "../api/client";
import { confirmCustomDocument, proposeCustomStructure } from "../api/documents";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleCheck,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "../components/icons";
import { useToast } from "../components/Toast";
import PhotosPanel from "../components/PhotosPanel";
import { formatElapsed, useElapsed } from "../hooks/useElapsed";
import type {
  CustomConfirmRequest,
  ImageSelection,
  SectionSchemaItem,
} from "../types";

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 2000;
const SECTION_TITLE_MAX = 200;
const SECTION_DESCRIPTION_MAX = 1000;
const KEY_MAX = 100;
const STEP_LABELS = ["Describe", "Structure", "Details"] as const;

type Step = 0 | 1 | 2;
type GeneratingMode = "propose" | "confirm" | null;
type EditableSection = SectionSchemaItem & { id: string };

let sectionSequence = 0;

function nextSectionId(): string {
  sectionSequence += 1;
  return `custom-section-${sectionSequence}`;
}

function toEditable(section: SectionSchemaItem): EditableSection {
  return { ...section, id: nextSectionId() };
}

function slugify(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, KEY_MAX) || "section"
  );
}

function uniqueKey(root: string, used: Set<string>): string {
  const base = root.slice(0, KEY_MAX) || "section";
  if (!used.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const tail = `_${suffix}`;
    const candidate = `${base.slice(0, KEY_MAX - tail.length)}${tail}`;
    if (!used.has(candidate)) return candidate;
  }
}

function normalizeSections(items: EditableSection[]): EditableSection[] {
  const used = new Set<string>();
  return items.map((item) => {
    const key = uniqueKey(slugify(item.key || item.title), used);
    used.add(key);
    return {
      ...item,
      key,
      title: item.title.slice(0, SECTION_TITLE_MAX),
      description_for_ai: item.description_for_ai.slice(0, SECTION_DESCRIPTION_MAX),
    };
  });
}

function requestMessage(error: unknown, titleClash = false): string {
  const status = apiErrorStatus(error);
  if (status !== null && [429, 502, 503, 504].includes(status)) {
    return "The AI service is busy or unavailable. Your input is saved — please retry.";
  }
  if (status === 409 && titleClash) {
    return "That title is already in use. Go back and choose another title.";
  }
  return apiErrorMessage(error);
}

export default function CustomDocumentPage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [step, setStep] = useState<Step>(0);
  const [generatingMode, setGeneratingMode] = useState<GeneratingMode>(null);
  const [attempt, setAttempt] = useState(0);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [proposeError, setProposeError] = useState<string | null>(null);

  const [sections, setSections] = useState<EditableSection[]>([]);
  const [structureError, setStructureError] = useState<string | null>(null);

  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [images, setImages] = useState<ImageSelection[]>([]);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const elapsedMs = useElapsed(generatingMode !== null, attempt);
  const imagesUploading = images.some((item) => item.status === "uploading");

  const completion = useMemo(() => {
    const filled = sections.filter((section) =>
      Boolean((fieldValues[section.key] ?? "").trim()),
    ).length;
    return {
      filled,
      total: sections.length,
      progress: Math.round(((step + 1) / STEP_LABELS.length) * 100),
    };
  }, [fieldValues, sections, step]);

  function validateDescribe(): boolean {
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    let valid = true;

    if (!cleanTitle) {
      setTitleError("Give the custom document a title.");
      valid = false;
    }
    if (!cleanDescription) {
      setDescriptionError("Describe what the document should contain.");
      valid = false;
    }
    if (!valid) toast.error("Add a title and description to continue.");
    return valid;
  }

  async function handlePropose(event: FormEvent) {
    event.preventDefault();
    if (!validateDescribe()) return;

    setAttempt((n) => n + 1);
    setProposeError(null);
    setGeneratingMode("propose");

    try {
      const result = await proposeCustomStructure({
        title: title.trim(),
        description: description.trim(),
      });
      setSections(result.sections.map(toEditable));
      setFieldValues({});
      setFieldErrors({});
      setStructureError(null);
      setStep(1);
    } catch (error) {
      const message = requestMessage(error);
      setProposeError(message);
      toast.error(message);
    } finally {
      setGeneratingMode(null);
    }
  }

  function updateSection(index: number, patch: Partial<SectionSchemaItem>) {
    const current = sections[index];
    const merged: EditableSection = { ...current, ...patch };
    if (patch.title !== undefined && patch.key === undefined) {
      merged.key = slugify(patch.title);
    }

    const normalized = normalizeSections(
      sections.map((section, i) => (i === index ? merged : section)),
    );
    const oldKey = current.key;
    const newKey = normalized[index].key;

    if (oldKey !== newKey) {
      setFieldValues((previous) => {
        const values = { ...previous };
        const value = values[oldKey] ?? "";
        delete values[oldKey];
        values[newKey] = value;
        return values;
      });
      setFieldErrors((previous) => {
        const errors = { ...previous };
        const value = errors[oldKey];
        delete errors[oldKey];
        if (value) errors[newKey] = value;
        return errors;
      });
    }

    setSections(normalized);
    setStructureError(null);
  }

  function addSection() {
    const index = sections.length + 1;
    setSections((previous) =>
      normalizeSections([
        ...previous,
        toEditable({
          key: `section_${index}`,
          title: `Section ${index}`,
          description_for_ai: "",
          required: true,
        }),
      ]),
    );
    setStructureError(null);
  }

  function removeSection(index: number) {
    const removed = sections[index];
    setSections((previous) =>
      normalizeSections(previous.filter((_, i) => i !== index)),
    );
    setFieldValues((previous) => {
      const values = { ...previous };
      delete values[removed.key];
      return values;
    });
  }

  function moveSection(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const reordered = [...sections];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setSections(normalizeSections(reordered));
  }

  function validateStructure(): boolean {
    if (sections.length === 0) {
      setStructureError("Add at least one section before continuing.");
      toast.error("Add at least one section before continuing.");
      return false;
    }
    if (sections.some((section) => !section.title.trim() || !section.key.trim())) {
      setStructureError("Every section needs a title and key.");
      toast.error("Every section needs a title and key.");
      return false;
    }
    setStructureError(null);
    return true;
  }

  function continueToDetails() {
    if (!validateStructure()) return;
    const values: Record<string, string> = {};
    for (const section of sections) {
      values[section.key] = fieldValues[section.key] ?? "";
    }
    setFieldValues(values);
    setFieldErrors({});
    setConfirmError(null);
    setStep(2);
  }

  function validateFields(): boolean {
    const errors: Record<string, string> = {};
    let hasValue = false;

    for (const section of sections) {
      const value = fieldValues[section.key] ?? "";
      if (value.trim()) hasValue = true;
      if (section.required && !value.trim()) {
        errors[section.key] = `${section.title} is required`;
      }
    }
    if (!hasValue) errors.__all = "Enter content for at least one section.";

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast.error("Please complete the required details.");
      return false;
    }
    return true;
  }

  async function handleConfirm(event: FormEvent) {
    event.preventDefault();
    if (!validateFields()) return;

    const cleanedValues: Record<string, string> = {};
    for (const section of sections) {
      const value = (fieldValues[section.key] ?? "").trim();
      if (value) cleanedValues[section.key] = value;
    }

    setAttempt((n) => n + 1);
    setConfirmError(null);
    setGeneratingMode("confirm");

    try {
      const payload: CustomConfirmRequest = {
        title: title.trim(),
        description: description.trim(),
        sections: sections.map((section) => ({
          key: section.key.trim(),
          title: section.title.trim(),
          description_for_ai: section.description_for_ai.trim(),
          required: section.required,
        })),
        field_values: cleanedValues,
        images: images
          .filter((item) => item.id && item.status === "ready")
          .map((item) => ({
            id: item.id as string,
            caption: item.caption.trim() || undefined,
            section_key: item.sectionKey || undefined,
          })),
      };
      const data = await confirmCustomDocument(payload);
      toast.success("Custom document generated successfully.");
      navigate(`/documents/${data.id}`, { replace: true });
    } catch (error) {
      const message = requestMessage(error, true);
      setConfirmError(message);
      toast.error(message);
    } finally {
      setGeneratingMode(null);
    }
  }

  function handlePageBack() {
    if (step === 0) {
      navigate("/document-types");
      return;
    }
    setStep((step - 1) as Step);
  }

  if (generatingMode) {
    return (
      <div className="page generate-page">
        <div className="generating-panel" role="status" aria-live="polite">
          <span className="stat-card-icon" aria-hidden="true">
            <Sparkles size={20} />
          </span>
          <h2>
            {generatingMode === "propose"
              ? "Designing your structure"
              : "Writing your document"}
          </h2>
          <p className="muted">
            {generatingMode === "propose"
              ? "The AI is turning your description into a section structure."
              : `The AI is writing each section of ${title.trim() || "your document"}.`}
          </p>
          <div className="generating-bar">
            <div className="generating-bar-fill" />
          </div>
          <span className="generating-elapsed">{`Elapsed ${formatElapsed(elapsedMs)}`}</span>
          <span className="result-count">Keep this tab open until it finishes.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="page generate-page">
      <div className="page-head">
        <div>
          <h1>Custom document</h1>
          <p className="muted">Describe it, shape the sections, then let AI write it.</p>
        </div>
        <button type="button" className="btn" onClick={handlePageBack}>
          <ArrowLeft size={15} />
          {step === 0 ? "Cancel" : "Back"}
        </button>
      </div>

      <div className="step-meta">
        <span>
          Step {step + 1} of {STEP_LABELS.length} · {STEP_LABELS[step]}
        </span>
        <span>{completion.progress}%</span>
      </div>
      <div className="progress-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: `${completion.progress}%` }} />
      </div>

      <div className="stepper" role="group" aria-label="Custom document steps">
        {STEP_LABELS.map((label, index) => {
          const done = index < step;
          const current = index === step;
          return (
            <button
              key={label}
              type="button"
              className={[
                "stepper-item",
                current ? "is-current" : "",
                done ? "is-done" : "",
                done ? "is-clickable" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-current={current ? "step" : undefined}
              disabled={!done}
              onClick={() => {
                if (done) setStep(index as Step);
              }}
            >
              <span className="stepper-index">
                {done ? <Check size={11} /> : index + 1}
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div className="page-split">
        {step === 0 && (
          <form className="card" onSubmit={handlePropose}>
            {proposeError && <div className="alert alert-error">{proposeError}</div>}

            <div className="field-row">
              <label className="field">
                <span>
                  Document title <span className="field-required">*</span>
                </span>
                <input
                  type="text"
                  maxLength={TITLE_MAX}
                  placeholder="e.g. Vendor Risk Assessment"
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setTitleError(null);
                  }}
                  aria-invalid={titleError ? true : undefined}
                />
              </label>
              <span className="char-counter">{title.length} / {TITLE_MAX}</span>
            </div>
            {titleError && <span className="field-error">{titleError}</span>}

            <label className="field">
              <span>
                What should this document contain?{" "}
                <span className="field-required">*</span>
              </span>
              <textarea
                rows={6}
                maxLength={DESCRIPTION_MAX}
                placeholder="Describe the purpose, audience, tone and the information each section should cover..."
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setDescriptionError(null);
                }}
                aria-invalid={descriptionError ? true : undefined}
              />
            </label>
            <div className="field-row">
              <span className="field-hint">
                Be specific — this guides the AI’s proposed sections.
              </span>
              <span className="char-counter">
                {description.length} / {DESCRIPTION_MAX}
              </span>
            </div>
            {descriptionError && (
              <span className="field-error">{descriptionError}</span>
            )}

            <div className="actions">
              <button type="submit" className="btn btn-primary">
                <Wand2 size={15} />
                Propose structure
              </button>
            </div>
          </form>
        )}

        {step === 1 && (
          <form
            className="card"
            onSubmit={(event) => {
              event.preventDefault();
              continueToDetails();
            }}
          >
            {structureError && <div className="alert alert-error">{structureError}</div>}
            <h2 className="section-heading">Review the proposed sections</h2>
            <p className="muted">
              Rename, remove, add or reorder sections. Keys are generated from titles.
            </p>

            {sections.length === 0 ? (
              <div className="alert alert-error">
                The AI did not return any sections. Add one manually below.
              </div>
            ) : (
              sections.map((section, index) => (
                <div className="section-row" key={section.id}>
                  <label className="field">
                    <span>Title</span>
                    <input
                      type="text"
                      maxLength={SECTION_TITLE_MAX}
                      value={section.title}
                      onChange={(event) =>
                        updateSection(index, { title: event.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Key</span>
                    <input
                      type="text"
                      maxLength={KEY_MAX}
                      value={section.key}
                      onChange={(event) =>
                        updateSection(index, { key: slugify(event.target.value) })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>AI note</span>
                    <input
                      type="text"
                      maxLength={SECTION_DESCRIPTION_MAX}
                      value={section.description_for_ai}
                      placeholder="What should go here?"
                      onChange={(event) =>
                        updateSection(index, {
                          description_for_ai: event.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={section.required}
                      onChange={(event) =>
                        updateSection(index, { required: event.target.checked })
                      }
                    />
                    Required
                  </label>
                  <div className="queue-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Move section up"
                      disabled={index === 0}
                      onClick={() => moveSection(index, -1)}
                    >
                      <ChevronDown size={16} style={{ transform: "rotate(180deg)" }} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Move section down"
                      disabled={index === sections.length - 1}
                      onClick={() => moveSection(index, 1)}
                    >
                      <ChevronDown size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove section"
                      disabled={sections.length === 1}
                      onClick={() => removeSection(index)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))
            )}

            <div className="actions">
              <button type="button" className="btn" onClick={addSection}>
                <Plus size={15} />
                Add section
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={sections.length === 0}
              >
                Continue
                <ArrowRight size={15} />
              </button>
            </div>
          </form>
        )}

        {step === 2 && (
          <form className="card" onSubmit={handleConfirm}>
            {confirmError && <div className="alert alert-error">{confirmError}</div>}
            {fieldErrors.__all && (
              <div className="alert alert-error">{fieldErrors.__all}</div>
            )}
            <h2 className="section-heading">Add the source details</h2>
            <p className="muted">
              Enter the facts for each section. The AI expands them into full document text.
            </p>

            {sections.map((section) => (
              <label className="field" key={section.id}>
                <span>
                  {section.title}
                  {section.required && <span className="field-required"> *</span>}
                </span>
                {section.description_for_ai && (
                  <span className="field-hint">{section.description_for_ai}</span>
                )}
                <textarea
                  rows={4}
                  placeholder={`Enter content for ${section.title}`}
                  value={fieldValues[section.key] ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    setFieldValues((previous) => ({
                      ...previous,
                      [section.key]: value,
                    }));
                    setFieldErrors((previous) => {
                      if (!previous[section.key]) return previous;
                      const errors = { ...previous };
                      delete errors[section.key];
                      delete errors.__all;
                      return errors;
                    });
                  }}
                  aria-invalid={fieldErrors[section.key] ? true : undefined}
                />
                {fieldErrors[section.key] && (
                  <span className="field-error">{fieldErrors[section.key]}</span>
                )}
              </label>
            ))}

            <PhotosPanel
              sections={sections.map((section) => ({
                key: section.key,
                title: section.title,
              }))}
              value={images}
              onChange={setImages}
              disabled={generatingMode === "confirm"}
            />

            <div className="actions">
              <button type="button" className="btn" onClick={() => setStep(1)}>
                <ArrowLeft size={15} />
                Back
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={imagesUploading}
              >
                <Wand2 size={15} />
                Generate custom document
              </button>
            </div>
          </form>
        )}

        <aside className="side-stack">
          <div className="checklist">
            <span className="checklist-title">Sections</span>
            {sections.length === 0 ? (
              <span className="muted">The proposed structure appears here.</span>
            ) : (
              sections.map((section) => {
                const filled = Boolean((fieldValues[section.key] ?? "").trim());
                return (
                  <div className="checklist-item" key={section.id}>
                    {filled ? <CircleCheck size={15} /> : <FileText size={15} />}
                    <span className="checklist-label">{section.title}</span>
                    {section.required && !filled && (
                      <span className="field-required">*</span>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="card">
            <h3 className="panel-title" style={{ marginBottom: 8 }}>
              Completion
            </h3>
            <p className="muted">
              {completion.filled} of {completion.total} sections filled
              {step > 0 && ` · step ${step + 1} of ${STEP_LABELS.length}`}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
