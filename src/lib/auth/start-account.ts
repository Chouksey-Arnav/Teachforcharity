import "server-only";
import type { createClient } from "../supabase/server";
import { kickEmails } from "../email/kick";
import { syncTermsVersion } from "../legal-version";
import type { NewAccount } from "./hand-off";

/**
 * A new account's first steps, run as that account.
 * The box they checked covers the Terms (and, for a parent, being 18+ and the guardian).
 * If a call fails, onboarding asks again: it won't finish without them.
 */
export async function startAccount(supabase: Awaited<ReturnType<typeof createClient>>, d: NewAccount) {
  await syncTermsVersion();
  if (d.role === "student") {
    const { error } = await supabase.rpc("student_start", {
      p_first_name: d.fullName,
      p_guardian_name: d.guardianName,
      p_guardian_email: d.guardianEmail,
    });
    if (error) console.error("[auth] student_start failed:", error.code, error.message);
    kickEmails();
    return;
  }
  const { error } = await supabase.rpc("accept_terms", { p_kind: "terms" });
  if (error) console.error("[auth] accept_terms failed:", error.message);
  if (d.role === "family") {
    const { error: attestErr } = await supabase.rpc("attest_guardian");
    if (attestErr) console.error("[auth] attest_guardian failed:", attestErr.message);
  }
}
