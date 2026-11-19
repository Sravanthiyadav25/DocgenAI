import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, apiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { FileText, Inbox, Plus, Search, Sparkles, Wand2 } from "../components/icons";
import { FilterChips, Modal, SearchInput } from "../components/ui/Controls";
import { EmptyState, SkeletonCardGrid } from "../components/ui/Primitives";
import type {
  DocumentCategory,
  DocumentType,
  DocumentTypeCreate,
  SectionSchemaItem,
} from "../types";
import { CATEGORY_ORDER, categoryIcon, categoryLabel } from "../utils/documents";

type CategoryFilter = DocumentCategory | "";

const CATEGORY_OPTIONS: Array<{ value: DocumentCategory; label: string }> = [
  { value: "academic", label: "Academic" },
  { value: "institutional", label: "Institutional" },
  { value: "professional", label: "Professional" },
  { value: "certificate", label: "Certificate" },
  { value: "custom", label: "Custom" },
];

const CHIP_OPTIONS: Array<{ id: CategoryFilter; label: string }> = [
  { id: "", label: "All" },
  ...CATEGORY_OPTIONS.map((o) => ({ id: o.value as CategoryFilter, label: o.label })),
];

function blankSection(): SectionSchemaItem {
  return { key: "", title: "", description_for_ai: "", required: true };
}

const INITIAL_FORM = {
  name: "",
  description: "",
  category: "academic" as DocumentCategory,
};

export default function DocumentTypesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "admin";

  const [types, setTypes] = useState<DocumentType[]>([]);
  const [category, setCategory] = useState<CategoryFilter>("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [sections, setSections] = useState<SectionSchemaItem[]>([blankSection()]);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      // The endpoint caps `search` at 100 chars (422 otherwise), so clamp before sending.
      const term = search.trim().slice(0, 100);
      if (term) params.set("search", term);
      const { data } = await api.get<DocumentType[]>(
        `/document-types?${params.toString()}`,
      );
      setTypes(Array.isArray(data) ? data : []);
      setLoadError(null);
    } catch (err) {
      setTypes([]);
      setLoadError(apiErrorMessage(err));
      toast.error(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [category, search, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtersActive = category !== "" || search.trim() !== "";

  function clearFilters() {
    setCategory("");
    setSearch("");
  }

  function closeCreate() {
    setShowCreate(false);
    setFormError(null);
    setForm(INITIAL_FORM);
    setSections([blankSection()]);
  }

  function updateSection(index: number, patch: Partial<SectionSchemaItem>) {
    setSections((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  const sectionSummary = useMemo(() => {
    const clean = sections.filter((s) => s.key.trim() && s.title.trim());
    const required = clean.filter((s) => s.required).length;
    return { total: clean.length, required };
  }, [sections]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const cleanSections = sections.filter((s) => s.key.trim() && s.title.trim());
    if (cleanSections.length === 0) {
      setFormError("Add at least one section with a key and title.");
      return;
    }
    if (!form.name.trim()) {
      setFormError("Give the document type a name.");
      return;
    }

    const payload: DocumentTypeCreate = {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      category: form.category,
      sections: cleanSections,
    };

    setSubmitting(true);
    try {
      await api.post("/document-types", payload);
      toast.success(`Document type "${payload.name}" created.`);
      closeCreate();
      load();
    } catch (err) {
      setFormError(apiErrorMessage(err));
      toast.error(apiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const resultLabel = loading
    ? "Loading…"
    : `${types.length} template${types.length === 1 ? "" : "s"}`;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Document Types</h1>
          <p className="muted">
            Templates that define the sections an AI-generated document must contain.
          </p>
        </div>
        <div className="actions">
          <Link to="/documents/custom" className="btn">
            <Sparkles size={16} />
            Custom document
          </Link>
          {isAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreate(true)}
            >
              <Plus size={16} />
              New document type
            </button>
          )}
        </div>
      </div>

      <div className="filter-bar">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search document types…"
          label="Search document types"
          maxLength={100}
        />
        <FilterChips
          options={CHIP_OPTIONS}
          value={category}
          onChange={setCategory}
          ariaLabel="Filter by category"
        />
        <span className="result-count">{resultLabel}</span>
      </div>

      {loading ? (
        <SkeletonCardGrid count={6} />
      ) : loadError ? (
        <EmptyState
          icon={Inbox}
          title="Could not load document types"
          message={loadError}
          action={
            <button type="button" className="btn" onClick={load}>
              Try again
            </button>
          }
        />
      ) : types.length === 0 ? (
        <EmptyState
          icon={filtersActive ? Search : FileText}
          title={filtersActive ? "No matching templates" : "No document types yet"}
          message={
            filtersActive
              ? "Try a different search term or clear the category filter."
              : "Document types define which sections the AI must fill in."
          }
          action={
            filtersActive ? (
              <button type="button" className="btn" onClick={clearFilters}>
                Clear filters
              </button>
            ) : isAdmin ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={16} />
                Create the first document type
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="card-grid">
          {types.map((t) => {
            const cat = CATEGORY_ORDER.includes(t.category) ? t.category : "custom";
            const CatIcon = categoryIcon(cat);
            return (
              <article className="card type-card lift" key={t.id}>
                <div className="type-card-top">
                  <span
                    className={`cat-icon cat-icon-sm cat-${cat}`}
                    aria-hidden="true"
                  >
                    <CatIcon size={18} />
                  </span>
                  <div className="type-card-heading">
                    <h3 className="type-card-name">{t.name}</h3>
                    <span className="type-card-category">{categoryLabel(cat)}</span>
                  </div>
                </div>

                <p className="type-card-desc">
                  {t.description?.trim() || "No description provided."}
                </p>

                <div className="type-card-foot">
                  <span className="type-card-meta">
                    <FileText size={14} />
                    {t.sections.length} section{t.sections.length === 1 ? "" : "s"}
                  </span>
                  <span className="badge">{t.is_system_default ? "System" : "Custom"}</span>
                  <Link
                    to={`/document-types/${t.id}/generate`}
                    className="btn btn-primary btn-sm"
                  >
                    <Wand2 size={14} />
                    Generate
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={showCreate}
        title="New document type"
        size="lg"
        onClose={closeCreate}
        footer={
          <>
            <span className="result-count">
              {sectionSummary.total} section{sectionSummary.total === 1 ? "" : "s"}
              {sectionSummary.required > 0 && ` · ${sectionSummary.required} required`}
            </span>
            <button type="button" className="btn" onClick={closeCreate}>
              Cancel
            </button>
            <button
              type="submit"
              form="create-type-form"
              className="btn btn-primary"
              disabled={submitting || sectionSummary.total === 0}
            >
              {submitting ? "Creating…" : "Create document type"}
            </button>
          </>
        }
      >
        <form id="create-type-form" onSubmit={handleCreate}>
          {formError && <div className="alert alert-error">{formError}</div>}

          <div className="grid-3">
            <label className="field">
              <span>Name</span>
              <input
                type="text"
                required
                minLength={2}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Category</span>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value as DocumentCategory })
                }
              >
                {CATEGORY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Description</span>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
          </div>

          <h3 className="section-heading">Sections</h3>
          <p className="muted field-hint">
            Each section becomes one AI-written block. The key is used internally; the title is
            the heading shown in the generated document.
          </p>

          {sections.map((section, index) => (
            <div className="section-row" key={index}>
              <label className="field">
                <span>Key</span>
                <input
                  type="text"
                  required
                  value={section.key}
                  onChange={(e) => updateSection(index, { key: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Title</span>
                <input
                  type="text"
                  required
                  value={section.title}
                  onChange={(e) => updateSection(index, { title: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Description for AI</span>
                <input
                  type="text"
                  value={section.description_for_ai}
                  onChange={(e) =>
                    updateSection(index, { description_for_ai: e.target.value })
                  }
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={section.required}
                  onChange={(e) => updateSection(index, { required: e.target.checked })}
                />
                Required
              </label>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setSections((prev) => prev.filter((_, i) => i !== index))}
                disabled={sections.length === 1}
              >
                Remove
              </button>
            </div>
          ))}

          <div className="actions">
            <button
              type="button"
              className="btn"
              onClick={() => setSections((prev) => [...prev, blankSection()])}
            >
              <Plus size={15} />
              Add section
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}