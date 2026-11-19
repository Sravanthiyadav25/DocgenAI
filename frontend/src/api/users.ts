import { api } from "./client";
import type { BrandingUpdate, User } from "../types";

export async function updateBranding(payload: BrandingUpdate): Promise<User> {
  const { data } = await api.put<User>("/users/me/branding", payload);
  return data;
}

export async function uploadLogo(file: File): Promise<User> {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post<User>("/users/me/logo", form);
  return data;
}

export async function fetchMyLogo(): Promise<Blob> {
  const { data } = await api.get<Blob>("/users/me/logo", {
    responseType: "blob",
  });
  return data;
}

export async function deleteLogo(): Promise<User> {
  const { data } = await api.delete<User>("/users/me/logo");
  return data;
}
