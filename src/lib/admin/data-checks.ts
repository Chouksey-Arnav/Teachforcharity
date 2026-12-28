import "server-only";
import { cache } from "react";
import { adminDb } from "@/lib/admin/session";

/** One thing the database checks about itself (`admin_data_checks()`): the pages agree, nobody is missing, changes arrive live. */
export interface DataCheck { key: string; label: string; ok: boolean; note: string | null }

/** Null when the checks couldn't run, which the pages show as a problem, not as a pass. */
export const getDataChecks = cache(async (): Promise<DataCheck[] | null> => {
  const db = await adminDb();
  const { data, error } = await db.rpc("admin_data_checks");
  if (error) {
    console.error("[admin] data checks:", error.message);
    return null;
  }
  return data as unknown as DataCheck[];
});
