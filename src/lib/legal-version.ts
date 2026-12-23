import "server-only";
import { createServiceClient } from "@/lib/supabase/admin";
import { TERMS_VERSION } from "@/content/legal-version";

/**
 * Tells the database which Terms this site shows, so an acceptance is always recorded against the
 * text that was on screen. Called by the email job (every 2 minutes) and at sign-up. A preview
 * deployment shares the live database but isn't what people see, so it never does this.
 */
export async function syncTermsVersion(): Promise<void> {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;
  try {
    const res = await createServiceClient()?.rpc("sync_terms_version", { p_version: TERMS_VERSION });
    const error = res?.error;
    if (error) console.error("[legal] could not sync the Terms version:", error.message);
  } catch (e) {
    console.error("[legal] could not sync the Terms version:", e instanceof Error ? e.message : e);
  }
}
