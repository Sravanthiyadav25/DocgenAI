import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { apiErrorMessage } from "../api/client";
import { deleteLogo, updateBranding, uploadLogo } from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import {
  AlertCircle,
  CircleCheck,
  RotateCcw,
  Sparkles,
  Trash2,
} from "../components/icons";
import { notifyLogoUpdated, useUserLogo } from "../hooks/useUserLogo";

const DEFAULT_COLOR = "#2563eb";
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg"];

function initials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "O";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function SettingsPage() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const savedLogoUrl = useUserLogo(user?.letterhead_logo_url);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [orgName, setOrgName] = useState(user?.org_name ?? "");
  const [brandColor, setBrandColor] = useState(user?.brand_color ?? "");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOrgName(user?.org_name ?? "");
    setBrandColor(user?.brand_color ?? "");
  }, [user?.id]);

  useEffect(() => {
    if (!logoFile) {
      setFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  if (!user) return null;

  const previewLogoUrl = filePreviewUrl ?? savedLogoUrl;
  const displayName = orgName.trim() || "Your organization";
  const displayColor = HEX_COLOR.test(brandColor) ? brandColor : DEFAULT_COLOR;

  function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);

    if (file.size > MAX_LOGO_BYTES) {
      setError("Logo must be 2 MB or smaller.");
      setLogoFile(null);
      event.target.value = "";
      return;
    }
    if (file.type && !ALLOWED_LOGO_TYPES.includes(file.type)) {
      setError("Logo must be a PNG or JPEG image.");
      setLogoFile(null);
      event.target.value = "";
      return;
    }
    setLogoFile(file);
  }

  function handleDiscard() {
    setOrgName(user?.org_name ?? "");
    setBrandColor(user?.brand_color ?? "");
    setLogoFile(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleRemoveLogo() {
    setError(null);
    setRemovingLogo(true);
    try {
      updateUser(await deleteLogo());
      notifyLogoUpdated();
      setLogoFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.success("Logo removed.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setRemovingLogo(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedColor = brandColor.trim();
    if (trimmedColor && !HEX_COLOR.test(trimmedColor)) {
      setError("Brand color must be a valid hex value such as #2563eb.");
      return;
    }

    setSaving(true);
    try {
      let updated = await updateBranding({
        org_name: orgName.trim() || null,
        brand_color: trimmedColor ? trimmedColor.toLowerCase() : null,
      });
      updateUser(updated);

      if (logoFile) {
        updated = await uploadLogo(logoFile);
        updateUser(updated);
        notifyLogoUpdated();
        setLogoFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }

      setOrgName(updated.org_name ?? "");
      setBrandColor(updated.brand_color ?? "");
      toast.success("Branding saved.");
    } catch (err) {
      const message = apiErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <h1>Branding settings</h1>
          <p className="muted">
            Add your organization name, color, and logo to generated documents.
          </p>
        </div>
      </div>

      <div className="settings-layout">
        <form className="card settings-form" onSubmit={handleSubmit}>
          <div className="settings-section">
            <h3>Organization</h3>
            <label className="field">
              <span className="field-label">Organization name</span>
              <input
                type="text"
                value={orgName}
                maxLength={200}
                placeholder="Acme Inc."
                onChange={(event) => {
                  setError(null);
                  setOrgName(event.target.value);
                }}
              />
              <span className="field-hint">
                Displayed in document headers and covers.
              </span>
            </label>
          </div>

          <div className="settings-section">
            <h3>Brand color</h3>
            <label className="field">
              <span className="field-label">Accent color</span>
              <div className="color-input-row">
                <input
                  type="color"
                  className="color-picker"
                  value={displayColor}
                  aria-label="Choose brand color"
                  onChange={(event) => {
                    setError(null);
                    setBrandColor(event.target.value);
                  }}
                />
                <input
                  type="text"
                  className="color-hex-input"
                  value={brandColor}
                  maxLength={7}
                  placeholder={DEFAULT_COLOR}
                  spellCheck={false}
                  onChange={(event) => {
                    setError(null);
                    setBrandColor(event.target.value);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setError(null);
                    setBrandColor("");
                  }}
                  disabled={!brandColor}
                >
                  Use default
                </button>
              </div>
              <span className="field-hint">
                Used for headings, rules, and certificate borders. Leave blank for
                the default style.
              </span>
            </label>
          </div>

          <div className="settings-section">
            <h3>Logo</h3>
            <div className="logo-setting">
              <div className="brand-logo-frame" style={{ borderColor: displayColor }}>
                {previewLogoUrl ? (
                  <img src={previewLogoUrl} alt="Organization logo preview" />
                ) : (
                  <span
                    className="brand-logo-placeholder"
                    style={{ background: displayColor }}
                  >
                    {initials(displayName)}
                  </span>
                )}
              </div>
              <div className="logo-setting-copy">
                <label className="btn btn-sm logo-upload-btn">
                  Choose logo
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={handleLogoChange}
                  />
                </label>
                <p className="muted small">
                  PNG or JPEG, up to 2 MB. Uploading a new logo replaces the old
                  one.
                </p>
                {savedLogoUrl && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleRemoveLogo}
                    disabled={saving || removingLogo}
                  >
                    <Trash2 size={14} />
                    Remove logo
                  </button>
                )}
                {logoFile && (
                  <p className="logo-file-name">
                    <CircleCheck size={14} /> {logoFile.name}
                  </p>
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="form-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save branding"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleDiscard}
              disabled={saving}
            >
              <RotateCcw size={16} />
              Discard changes
            </button>
          </div>
        </form>

        <aside className="card branding-preview" aria-label="Branding preview">
          <h3>Preview</h3>
          <div className="branding-preview-sheet">
            <span
              className="branding-preview-bar"
              style={{ background: displayColor }}
            />
            <div className="branding-preview-head">
              {previewLogoUrl ? (
                <img
                  className="branding-preview-logo"
                  src={previewLogoUrl}
                  alt=""
                />
              ) : (
                <span
                  className="brand-logo-placeholder"
                  style={{ background: displayColor }}
                >
                  {initials(displayName)}
                </span>
              )}
              <div>
                <p className="branding-preview-org">{displayName}</p>
                <p className="branding-preview-doc">Document title</p>
              </div>
            </div>
            <div className="branding-preview-body">
              <span className="preview-line preview-line-lg" />
              <span className="preview-line" />
              <span className="preview-line" />
              <span
                className="preview-line preview-line-accent"
                style={{ background: displayColor }}
              />
              <span className="preview-line" />
              <span className="preview-line preview-line-sm" />
            </div>
          </div>
          <p className="branding-preview-note">
            <Sparkles size={14} />
            Branding is applied when you next export a document; already-exported
            files are unchanged.
          </p>
        </aside>
      </div>
    </div>
  );
}
