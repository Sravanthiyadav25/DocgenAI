import { api } from "./client";
import type { ImageOut } from "../types";

export async function uploadImage(
  file: File,
  caption: string,
  documentId?: string,
  onProgress?: (percent: number) => void,
): Promise<ImageOut> {
  const form = new FormData();
  form.append("file", file);
  form.append("caption", caption);
  if (documentId) form.append("document_id", documentId);

  const { data } = await api.post<ImageOut>("/images", form, {
    onUploadProgress: onProgress
      ? (event) => {
          const total = event.total ?? 0;
          onProgress(
            total > 0 ? Math.min(100, Math.round((event.loaded / total) * 100)) : 0,
          );
        }
      : undefined,
  });
  return data;
}

export async function fetchImageBlob(id: string): Promise<Blob> {
  const { data } = await api.get<Blob>(`/images/${encodeURIComponent(id)}/file`, {
    responseType: "blob",
  });
  return data;
}

export async function updateImageCaption(
  id: string,
  caption: string,
): Promise<ImageOut> {
  const { data } = await api.patch<ImageOut>(`/images/${encodeURIComponent(id)}`, {
    caption,
  });
  return data;
}

export async function deleteImage(id: string): Promise<void> {
  await api.delete(`/images/${encodeURIComponent(id)}`);
}
