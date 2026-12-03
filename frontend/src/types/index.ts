export type Role = "member" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  org_name: string | null;
  letterhead_logo_url: string | null;
  brand_color: string | null;
  created_at: string;
}

export type DocumentCategory =
  | "academic"
  | "institutional"
  | "professional"
  | "certificate"
  | "custom";

export interface TableHint {
  caption: string;
  columns: string[];
}

export interface SectionSchemaItem {
  key: string;
  title: string;
  description_for_ai: string;
  required: boolean;
  table?: TableHint | null;
}

export interface DocumentType {
  id: string;
  name: string;
  description: string | null;
  category: DocumentCategory;
  sections: SectionSchemaItem[];
  is_system_default: boolean;
  created_by: string | null;
  created_at: string;
}

export interface DocumentTypeCreate {
  name: string;
  description?: string | null;
  category: DocumentCategory;
  sections: SectionSchemaItem[];
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface SignupRequest {
  name: string;
  email: string;
  password: string;
  org_name?: string | null;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: User;
}

export interface ImageOut {
  id: string;
  document_id: string | null;
  caption: string;
  mime: string;
  width: number | null;
  height: number | null;
  size_bytes: number;
  created_at: string;
}

export interface ImageInput {
  id: string;
  caption?: string;
  section_key?: string;
}

export interface ImageSelection {
  localId: string;
  id: string | null;
  previewUrl: string;
  fileName: string;
  caption: string;
  sectionKey: string;
  status: "uploading" | "ready" | "error";
  progress: number;
  error?: string;
}

export interface GenerateRequest {
  document_type_id: string;
  title: string;
  field_values: Record<string, string>;
  images?: ImageInput[];
}

export interface CustomProposeRequest {
  title: string;
  description: string;
}

export interface StructureProposal {
  sections: SectionSchemaItem[];
}

export interface CustomConfirmRequest {
  title: string;
  description: string;
  sections: SectionSchemaItem[];
  field_values: Record<string, string>;
  images?: ImageInput[];
}

export interface DocumentOut {
  id: string;
  user_id: string;
  document_type_id: string;
  title: string;
  status: string;
  content_json: { content: Record<string, string> } | null;
  docx_path: string | null;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface BrandingUpdate {
  org_name: string | null;
  brand_color: string | null;
}

export interface DocumentListItemOut extends DocumentOut {
  document_type_name: string | null;
}

export interface DocumentTypeRef {
  id: string;
  name: string;
  category: string;
  sections: SectionSchemaItem[];
}

export interface DocumentDetailOut extends DocumentOut {
  document_type: DocumentTypeRef | null;
  version_count: number | null;
  images: ImageOut[];
}

export interface VersionListItem {
  id: string;
  version_number: number;
  edited_by: string | null;
  changed_sections: string[];
  created_at: string;
}

export interface VersionDetail {
  id: string;
  version_number: number;
  content_json: { content: Record<string, string> } | null;
  edited_by: string | null;
  created_at: string;
}

export interface SectionRegenerateResponse {
  section_key: string;
  text: string;
}

export interface Comment {
  id: string;
  document_id: string;
  section_key: string | null;
  user_id: string;
  user_name: string | null;
  comment_text: string;
  created_at: string;
}

export interface PresenceViewer {
  user_id: string;
  user_name: string;
}

export interface PresenceMessage {
  type: "presence";
  count: number;
  viewers: PresenceViewer[];
}

export type ApprovalAction = "submitted" | "approved" | "rejected";

export interface Approval {
  id: string;
  document_id: string;
  reviewer_id: string;
  reviewer_name: string | null;
  action: ApprovalAction;
  remarks: string | null;
  created_at: string;
}

export interface ReviewQueueItem extends DocumentListItemOut {
  owner_id: string | null;
  owner_name: string | null;
  owner_email: string | null;
  submitted_at: string | null;
}

export interface MonthCount {
  month: string;
  count: number;
}

export interface NamedCount {
  name: string;
  count: number;
  category: DocumentCategory | null;
}

export interface CategoryCount {
  category: DocumentCategory;
  count: number;
}

export interface StatusCounts {
  draft: number;
  submitted: number;
  approved: number;
}

export interface AnalyticsTotals {
  users: number;
  documents: number;
  versions: number;
}

export interface AnalyticsData {
  documents_per_month: MonthCount[];
  documents_by_type: NamedCount[];
  documents_by_category: CategoryCount[];
  documents_by_status: StatusCounts;
  average_versions_per_document: number;
  average_approval_hours: number | null;
  totals: AnalyticsTotals;
}

export interface ScanSection {
  key: string;
  title: string;
  required: boolean;
}

export interface ScanQualityDimension {
  score: number;
  comment: string;
}

export interface ScanBreakdown {
  structure_score: number;
  quality_score: number;
  sections_found: ScanSection[];
  sections_missing: ScanSection[];
  quality_dimensions: Record<string, ScanQualityDimension>;
  ocr_confidence: number | null;
  ocr_note: string | null;
}

export interface ScanFeedback {
  issues: string[];
  suggestions: string[];
}

export interface ScanOut {
  id: string;
  user_id: string;
  document_type_id: string | null;
  document_id: string | null;
  filename: string;
  score: number;
  breakdown: ScanBreakdown;
  feedback: ScanFeedback;
  created_at: string;
}
