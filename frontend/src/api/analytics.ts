import { api } from "./client";
import type { AnalyticsData } from "../types";

export async function getAnalytics(): Promise<AnalyticsData> {
  const { data } = await api.get<AnalyticsData>("/dashboard/analytics");
  return data;
}
