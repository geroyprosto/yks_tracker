import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiError } from "./http";

export const desktopStudyInput = z.object({
  section: z.enum(["status", "study", "tasks", "topics", "topic_history", "practice", "exams", "days"]).default("status"),
  from_date: z.iso.date().optional(),
  to_date: z.iso.date().optional(),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).max(2147483547).default(0),
  snapshot_id: z.uuid().optional(),
}).strict();

type DesktopFilters = z.infer<typeof desktopStudyInput>;
const maxPageBytes = 48 * 1024;

// Large pages can exceed the host's tool response budget. Keep complete rows
// and resume from the first omitted row, even if the RPC returned its last page.
function boundedPage(page: Record<string, unknown>, offset: number) {
  const rows = page.rows;
  if (!Array.isArray(rows) || Buffer.byteLength(JSON.stringify(page)) <= maxPageBytes) return page;
  let length = rows.length;
  while (length > 1) {
    length = Math.floor(length / 2);
    const smaller = { ...page, rows: rows.slice(0, length), next_offset: offset + length };
    if (Buffer.byteLength(JSON.stringify(smaller)) <= maxPageBytes) return smaller;
  }
  throw new ApiError(413, "DESKTOP_ROW_TOO_LARGE", "Masaüstü kaydı yanıt sınırını aşıyor.");
}

/** Only the authenticated MCP handler supplies ownerId. The RPC projects allowed study fields. */
export async function getDesktopStudyData(client: SupabaseClient, ownerId: string, input: DesktopFilters) {
  const { from_date, to_date, section } = input;
  if (from_date && to_date && from_date > to_date) {
    throw new ApiError(400, "INVALID_INPUT", "Bitiş tarihi başlangıçtan önce olamaz.");
  }
  const { data, error } = await client.rpc("mcp_desktop_study_data", {
    p_user_id: ownerId,
    p_filters: input,
  });
  if (error || !data || data.source !== "yksim_desktop" || typeof data.available !== "boolean" || data.code === "denied") {
    throw new ApiError(502, "DESKTOP_READ_FAILED", "Masaüstü kayıtlarına erişilemedi.");
  }
  if (!data.available || data.code === "snapshot_changed") {
    if (data.code !== "not_synced" && data.code !== "snapshot_changed") {
      throw new ApiError(502, "DESKTOP_UNAVAILABLE", "Masaüstü kayıtları doğrulanamadı.");
    }
    return { source: "yksim_desktop", available: false, code: data.code };
  }
  if (input.snapshot_id && data.snapshot_id !== input.snapshot_id) {
    return { source: "yksim_desktop", available: false, code: "snapshot_changed" };
  }
  if (data.section !== section || !data.snapshot_id ||
      (section === "status" ? data.rows != null : !Array.isArray(data.rows) || data.rows.length > input.limit)) {
    throw new ApiError(502, "DESKTOP_INVALID_PAGE", "Beklenen masaüstü kayıtları alınamadı.");
  }
  return boundedPage(data, input.offset);
}
