import { api } from "./client";
import type {
  Approval,
  CustomConfirmRequest,
  CustomProposeRequest,
  DocumentOut,
  ReviewQueueItem,
  StructureProposal,
} from "../types";

export async function submitDocument(documentId: string): Promise<DocumentOut> {
  const { data } = await api.post<DocumentOut>(`/documents/${documentId}/submit`);
  return data;
}

export async function approveDocument(
  documentId: string,
  remarks?: string,
): Promise<DocumentOut> {
  const { data } = await api.post<DocumentOut>(`/documents/${documentId}/approve`, {
    remarks: remarks?.trim() || null,
  });
  return data;
}

export async function rejectDocument(
  documentId: string,
  remarks: string,
): Promise<DocumentOut> {
  const { data } = await api.post<DocumentOut>(`/documents/${documentId}/reject`, {
    remarks: remarks.trim(),
  });
  return data;
}

export async function listApprovals(documentId: string): Promise<Approval[]> {
  const { data } = await api.get<Approval[]>(`/documents/${documentId}/approvals`);
  return data;
}

export async function getReviewQueue(): Promise<ReviewQueueItem[]> {
  const { data } = await api.get<ReviewQueueItem[]>("/documents/review-queue");
  return data;
}

export async function proposeCustomStructure(
  payload: CustomProposeRequest,
): Promise<StructureProposal> {
  const { data } = await api.post<StructureProposal>(
    "/documents/generate/custom/propose",
    payload,
  );
  return data;
}

export async function confirmCustomDocument(
  payload: CustomConfirmRequest,
): Promise<DocumentOut> {
  const { data } = await api.post<DocumentOut>(
    "/documents/generate/custom/confirm",
    payload,
  );
  return data;
}

export async function restoreDocumentVersion(
  documentId: string,
  versionNumber: number,
): Promise<DocumentOut> {
  const { data } = await api.post<DocumentOut>(
    `/documents/${documentId}/versions/${versionNumber}/restore`,
  );
  return data;
}
