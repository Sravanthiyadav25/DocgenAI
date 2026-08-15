import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, apiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import type {
  DocumentCategory,
  DocumentType,
  DocumentTypeCreate,
  SectionSchemaItem,
} from "../types";

const CATEGORY_OPTIONS: Array<{ value: DocumentCategory; label: string }> = [
  { value: "academic", label: "Academic" },
  { value: "institutional", label: "Institutional" },
  { value: "professional", label: "Professional" },
  { value: "certificate", label: "Certificate" },
  { value: "custom", label: "Custom" },
];

const CATEGORY_LABELS: Record<DocumentCategory, string> = Object.fromEntries(
  CATEGORY_OPTIONS.map((o) => [o.value, o.label]),
) as Record<DocumentCategory, string>;

function blankSection(): SectionSchemaItem {
  return { key: "", title: "", description_for_ai: "", required: true };
}

export default function DocumentTypesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [types, setTypes] = useState<DocumentType[]>([]);
  const [category, setCategory] = useState<DocumentCategory | "">("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: "",
    description: "",
    category: "academic" as DocumentCategory,
  });
  const [sections, setSections] = useState<SectionSchemaItem[]>([blankSection()]);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await api.get<DocumentType[]>(
        `/document-types?${params.toString()}`,
      );
      setTypes(data);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [category, search]);

  useEffect(() => {
    load();
  }, [load]);

  function applySearch() {
    setSearch(searchInput);
  }

  function updateSection(index: number, patch: Partial<SectionSchemaItem>) {
    setSections((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const cleanSections = sections.filter((s) => s.key.trim() && s.title.trim());
    if (cleanSections.length === 0) {
      setFormError("Add at least one section with a key and title.");
      return;
    }
    const payload: DocumentTypeCreate = {
      name: form.name,
      description: form.description || undefined,
      category: form.category,
      sections: cleanSections,
    };
    try {
      await api.post("/document-types", payload);
      setShowCreate(false);
      setForm({ name: "", description: "", category: "academic" });
      setSections([blankSection()]);
      load();
    } catch (err) {
      setFormError(apiErrorMessage(err));
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Document Types</h1>
          <p className="muted">
            Templates that define the sections an AI-generated document must contain.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "Cancel" : "New document type"}
          </button>
        )}
      </div>

      {isAdmin && showCreate && (
        <form className="panel" onSubmit={handleCreate}>
          <h2>New document type</h2>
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

          <h3>Sections</h3>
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
              + Add section
            </button>
            <button type="submit" className="btn btn-primary">
              Create
            </button>
          </div>
        </form>
      )}

      <div className="toolbar">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as DocumentCategory | "")}
        >
          <option value="">All categories</option>
          {CATEGORY_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          type="search"
          placeholder="Search document types…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && applySearch()}
        />
        <button type="button" className="btn" onClick={applySearch}>
          Search
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <p className="muted">Loading…</p>
      ) : types.length === 0 ? (
        <p className="muted">No document types found.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Category</th>
              <th>Description</th>
              <th>Sections</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.id}>
                <td className="strong">{t.name}</td>
                <td>
                  <span className="badge">{CATEGORY_LABELS[t.category]}</span>
                </td>
                <td className="muted">{t.description ?? "—"}</td>
                <td>{t.sections.length}</td>
                <td className="muted">{t.is_system_default ? "System" : "Custom"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
