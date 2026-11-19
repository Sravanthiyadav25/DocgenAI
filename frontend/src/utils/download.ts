import axios from "axios";
import { api, apiErrorMessage } from "../api/client";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF_MIME = "application/pdf";

/**
 * Characters that browsers or filesystems reject in a download filename.
 * Includes C0 control characters.
 */
const UNSAFE_FILENAME = /[\\/:*?"<>|\u0000-\u001f]/g;

function exportFilename(
  title: string | null | undefined,
  extension: "docx" | "pdf",
): string {
  const base = (title ?? "").trim().replace(UNSAFE_FILENAME, "").trim();
  const safe = base.length > 0 ? base.slice(0, 120) : "document";
  return `${safe}.${extension}`;
}

/** Builds a safe `.docx` filename from a document title. */
export function docxFilename(title: string | null | undefined): string {
  return exportFilename(title, "docx");
}

/** Builds a safe `.pdf` filename from a document title. */
export function pdfFilename(title: string | null | undefined): string {
  return exportFilename(title, "pdf");
}

async function exportErrorMessage(error: unknown): Promise<string> {
  if (axios.isAxiosError(error)) {
    const data: unknown = error.response?.data;
    if (data instanceof Blob) {
      try {
        const parsed = JSON.parse(await data.text()) as { detail?: unknown };
        if (typeof parsed.detail === "string" && parsed.detail) {
          return parsed.detail;
        }
      } catch {}
    }
  }
  return apiErrorMessage(error);
}

async function downloadExport(
  documentId: string,
  title: string | null | undefined,
  format: "docx" | "pdf",
): Promise<void> {
  let response;
  try {
    response = await api.post(
      `/documents/${documentId}/export?format=${format}`,
      null,
      { responseType: "blob" },
    );
  } catch (err) {
    throw new Error(await exportErrorMessage(err));
  }

  const blob = new Blob([response.data], {
    type: format === "pdf" ? PDF_MIME : DOCX_MIME,
  });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = exportFilename(title, format);
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Give the browser a tick to start the download before releasing the blob.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Requests the DOCX export and triggers a browser download. */
export async function downloadDocumentDocx(
  documentId: string,
  title: string | null | undefined,
): Promise<void> {
  await downloadExport(documentId, title, "docx");
}

/** Requests the PDF export and triggers a browser download. */
export async function downloadDocumentPdf(
  documentId: string,
  title: string | null | undefined,
): Promise<void> {
  await downloadExport(documentId, title, "pdf");
}
