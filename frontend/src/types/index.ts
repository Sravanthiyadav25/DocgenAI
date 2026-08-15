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

export interface SectionSchemaItem {
  key: string;
  title: string;
  description_for_ai: string;
  required: boolean;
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
