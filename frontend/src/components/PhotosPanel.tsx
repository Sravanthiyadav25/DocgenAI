import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { deleteImage, updateImageCaption, uploadImage } from "../api/images";
import { apiErrorMessage } from "../api/client";
import { AlertCircle, Loader2, Plus, Trash2 } from "../components/icons";
import type { ImageOut, ImageSelection } from "../types";

const MAX_IMAGES = 25;

interface SectionOption {
  key: string;
  title: string;
}

interface PhotosPanelProps {
  documentId?: string;
  sections: SectionOption[];
  value: ImageSelection[];
  onChange: (next: ImageSelection[]) => void;
  disabled?: boolean;
  onUploaded?: (image: ImageOut) => void;
}

let selectionSequence = 0;

function nextLocalId(): string {
  selectionSequence += 1;
  return `photo-${selectionSequence}`;
}

function captionFromFileName(name: string): string {
  return name.replace(/\.[^.]+$/, "") || name;
}

export default function PhotosPanel({
  documentId,
  sections,
  value,
  onChange,
  disabled = false,
  onUploaded,
}: PhotosPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const valueRef = useRef(value);
  const mountedRef = useRef(true);
  const urlsRef = useRef(new Set<string>());
  const canceledRef = useRef(new Set<string>());
  const captionTimers = useRef<Record<string, number>>({});
  const onChangeRef = useRef(onChange);
  const onUploadedRef = useRef(onUploaded);
  const [dragging, setDragging] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onUploadedRef.current = onUploaded;
  }, [onUploaded]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timer of Object.values(captionTimers.current)) {
        window.clearTimeout(timer);
      }
      captionTimers.current = {};
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current.clear();
    };
  }, []);

  const emit = useCallback((next: ImageSelection[]) => {
    valueRef.current = next;
    onChangeRef.current(next);
  }, []);

  const patchSelection = useCallback(
    (localId: string, patch: Partial<ImageSelection>) => {
      emit(
        valueRef.current.map((item) =>
          item.localId === localId ? { ...item, ...patch } : item,
        ),
      );
    },
    [emit],
  );

  const scheduleCaptionSave = useCallback(
    (item: ImageSelection, caption: string) => {
      const imageId = item.id;
      if (!imageId) return;
      const previous = captionTimers.current[item.localId];
      if (previous) window.clearTimeout(previous);
      captionTimers.current[item.localId] = window.setTimeout(() => {
        delete captionTimers.current[item.localId];
        void updateImageCaption(imageId, caption)
          .then(() => {
            if (mountedRef.current) patchSelection(item.localId, { error: undefined });
          })
          .catch((error) => {
            if (mountedRef.current) {
              patchSelection(item.localId, { error: apiErrorMessage(error) });
            }
          });
      }, 350);
    },
    [patchSelection],
  );

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      if (disabled) return;
      const incoming = Array.from(files);
      if (incoming.length === 0) return;

      const available = MAX_IMAGES - valueRef.current.length;
      if (available <= 0) {
        setPanelError(`You can attach up to ${MAX_IMAGES} images.`);
        return;
      }

      const accepted: File[] = [];
      let invalidCount = 0;
      let skippedCount = 0;
      for (const file of incoming) {
        if (!file.type.startsWith("image/")) {
          invalidCount += 1;
        } else if (accepted.length >= available) {
          skippedCount += 1;
        } else {
          accepted.push(file);
        }
      }

      const messages: string[] = [];
      if (invalidCount > 0) {
        messages.push(
          `${invalidCount} non-image file${invalidCount === 1 ? "" : "s"} skipped.`,
        );
      }
      if (skippedCount > 0) {
        messages.push(`Only ${MAX_IMAGES} images can be attached.`);
      }
      setPanelError(messages.length > 0 ? messages.join(" ") : null);
      if (accepted.length === 0) return;

      const additions: ImageSelection[] = accepted.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        urlsRef.current.add(previewUrl);
        return {
          localId: nextLocalId(),
          id: null,
          previewUrl,
          fileName: file.name,
          caption: captionFromFileName(file.name),
          sectionKey: "",
          status: "uploading",
          progress: 0,
        };
      });
      emit([...valueRef.current, ...additions]);

      accepted.forEach((file, index) => {
        const selection = additions[index];
        void uploadImage(file, selection.caption, documentId, (progress) => {
          if (!mountedRef.current || canceledRef.current.has(selection.localId)) return;
          patchSelection(selection.localId, { progress });
        })
          .then((image) => {
            if (!mountedRef.current) return;
            if (canceledRef.current.has(selection.localId)) {
              void deleteImage(image.id).catch(() => undefined);
              return;
            }
            onUploadedRef.current?.(image);
            patchSelection(selection.localId, {
              id: image.id,
              caption: image.caption || selection.caption,
              status: "ready",
              progress: 100,
            });
          })
          .catch((error) => {
            if (!mountedRef.current || canceledRef.current.has(selection.localId)) return;
            patchSelection(selection.localId, {
              status: "error",
              error: apiErrorMessage(error),
            });
          });
      });
    },
    [disabled, documentId, emit, patchSelection],
  );

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!disabled) addFiles(event.dataTransfer.files);
  }

  function removeItem(item: ImageSelection) {
    if (disabled) return;
    canceledRef.current.add(item.localId);
    const timer = captionTimers.current[item.localId];
    if (timer) {
      window.clearTimeout(timer);
      delete captionTimers.current[item.localId];
    }
    if (urlsRef.current.has(item.previewUrl)) {
      URL.revokeObjectURL(item.previewUrl);
      urlsRef.current.delete(item.previewUrl);
    }
    if (item.id) {
      void deleteImage(item.id).catch((error) => {
        if (mountedRef.current) {
          setPanelError(`Could not remove an image: ${apiErrorMessage(error)}`);
        }
      });
    }
    emit(valueRef.current.filter((candidate) => candidate.localId !== item.localId));
  }

  return (
    <div className={`photo-panel${disabled ? " is-disabled" : ""}`}>
      <label
        className={[
          "photo-dropzone",
          dragging ? "is-dragging" : "",
          disabled ? "is-disabled" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          className="photo-file-input"
          type="file"
          accept="image/*"
          multiple
          disabled={disabled || value.length >= MAX_IMAGES}
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <span className="photo-drop-icon" aria-hidden="true">
          <Plus size={18} />
        </span>
        <strong>Drop photos here or choose files</strong>
        <span className="muted">
          {value.length} / {MAX_IMAGES} images · uploads start immediately
        </span>
      </label>

      {panelError && (
        <div className="photo-panel-error" role="alert">
          <AlertCircle size={14} />
          {panelError}
        </div>
      )}

      {value.length > 0 && (
        <div className="photo-list">
          {value.map((item) => (
            <div className="photo-item" key={item.localId}>
              <div className="photo-thumb">
                <img src={item.previewUrl} alt="" />
                {item.status === "uploading" && (
                  <span className="photo-progress">{item.progress}%</span>
                )}
              </div>
              <div className="photo-item-body">
                <input
                  className="photo-caption"
                  type="text"
                  aria-label={`Caption for ${item.fileName}`}
                  placeholder="Caption"
                  value={item.caption}
                  disabled={disabled || item.status === "uploading"}
                  onChange={(event) => {
                    const caption = event.target.value;
                    patchSelection(item.localId, { caption });
                    scheduleCaptionSave(item, caption);
                  }}
                />
                <div className="photo-item-controls">
                  <select
                    className="photo-section-select"
                    aria-label={`Place ${item.fileName} in`}
                    value={item.sectionKey}
                    disabled={disabled || item.status !== "ready"}
                    onChange={(event) =>
                      patchSelection(item.localId, {
                        sectionKey: event.target.value,
                      })
                    }
                  >
                    <option value="">Best fit</option>
                    {sections.map((section) => (
                      <option key={section.key} value={section.key}>
                        {section.title}
                      </option>
                    ))}
                  </select>
                  <span
                    className={`photo-status photo-status-${item.status}`}
                  >
                    {item.status === "uploading" ? (
                      <>
                        <Loader2 size={12} className="spin" />
                        Uploading
                      </>
                    ) : item.status === "ready" ? (
                      "Ready"
                    ) : (
                      "Failed"
                    )}
                  </span>
                </div>
                {item.error && (
                  <span className="photo-item-error" role="alert">
                    <AlertCircle size={12} />
                    {item.error}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="icon-btn photo-remove"
                aria-label={`Remove ${item.fileName}`}
                disabled={disabled}
                onClick={() => removeItem(item)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
