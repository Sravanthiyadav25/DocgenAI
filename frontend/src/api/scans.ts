import { api } from "./client";
import type { ScanOut } from "../types";

export type ScanTarget =
  | { kind: "document_type"; id: string }
  | { kind: "document"; id: string };

export async function listScans(): Promise<ScanOut[]> {
  const { data } = await api.get<ScanOut[]>("/scans");
  return data;
}

export async function getScan(scanId: string): Promise<ScanOut> {
  const { data } = await api.get<ScanOut>(`/scans/${scanId}`);
  return data;
}

export async function scanDocument(file: File, target: ScanTarget): Promise<ScanOut> {
  const form = new FormData();
  form.append("file", file);
  if (target.kind === "document_type") {
    form.append("document_type_id", target.id);
  } else {
    form.append("document_id", target.id);
  }
  const { data } = await api.post<ScanOut>("/scans", form);
  return data;
}
