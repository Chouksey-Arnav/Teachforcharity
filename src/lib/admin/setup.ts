import "server-only";
import type { ActionError } from "@/lib/errors";

/**
 * Setup checks for the admin console, so a missing piece shows up as a plain
 * message that names it, not as a generic "try again later".
 *
 * The console needs six database updates that live in supabase/migrations.
 * Each one is detected by a function it creates.
 */
export const ADMIN_DB_UPDATES: { file: string; marker: string; what: string }[] = [
  { file: "20261214000100_admin_live.sql", marker: "admin_signin_promote", what: "admin sign-in and the live dashboard" },
  { file: "20261215000100_admin_gate_outreach.sql", marker: "admin_gate_allowed", what: "the admin password check and form sign-up emails" },
  { file: "20261217000100_outreach_test_and_add.sql", marker: "admin_outreach_test", what: "test emails and adding one person" },
  { file: "20261228000100_admin_matching.sql", marker: "admin_match_board", what: "matching, approvals and messages to tutors" },
  { file: "20261231000100_admin_people_sync.sql", marker: "admin_data_checks", what: "the same people counted on every page, and the data checks" },
  { file: "20270104000100_admin_messages_everyone.sql", marker: "admin_comms_people", what: "messages to every parent" },
];

/** True when a Supabase RPC failed because the database function isn't there yet. */
export function isMissingFunction(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  return /could not find the function|function .* does not exist/i.test(err.message ?? "");
}

export const ADMIN_SETUP: Record<"env" | "database" | "auth" | "account", ActionError> = {
  env: {
    message: "The admin console isn’t set up on this site yet: the server is missing its Supabase service key (SUPABASE_SERVICE_ROLE_KEY on Vercel).",
    code: "ADMIN_ENV_MISSING",
  },
  database: {
    message: "The admin console isn’t switched on in the database yet. Its database updates need to be run on Supabase, then this page will work.",
    code: "ADMIN_DB_MISSING",
  },
  auth: {
    message: "The password is right, but Supabase couldn’t sign the admin account in. Please try again in a minute.",
    code: "ADMIN_AUTH_FAILED",
  },
  account: {
    message: "The password is right, but the admin account couldn’t be looked up in Supabase. Please try again in a minute.",
    code: "ADMIN_ACCOUNT_LOOKUP_FAILED",
  },
};

/**
 * Which admin database updates are missing, read from the database's own list
 * of callable functions. That list only shows functions the caller may run, and
 * some markers are callable only by the server (service role) while others only
 * by a signed-in admin, so both views are combined: pass the admin's access
 * token when there is one. Returns null when the check itself can't run.
 */
let cached: { at: number; value: typeof ADMIN_DB_UPDATES | null } | null = null;

export async function missingAdminDbUpdates(userToken?: string | null): Promise<typeof ADMIN_DB_UPDATES | null> {
  // Checked at most once a minute per server instance once everything is in place.
  if (cached && cached.value?.length === 0 && Date.now() - cached.at < 60_000) return cached.value;
  const value = await readMissing(userToken ?? null);
  cached = { at: Date.now(), value };
  return value;
}

/** Forget the last answer (tests, or after running an update). */
export function resetAdminSetupCache() {
  cached = null;
}

async function callablePaths(url: string, apikey: string, bearer: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/`, {
      headers: { apikey, Authorization: `Bearer ${bearer}`, Accept: "application/openapi+json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const spec = (await res.json()) as { paths?: Record<string, unknown> };
    return spec.paths ?? {};
  } catch {
    return null;
  }
}

async function readMissing(userToken: string | null): Promise<typeof ADMIN_DB_UPDATES | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const [server, admin] = await Promise.all([
    callablePaths(url, key, key),
    userToken && anon ? callablePaths(url, anon, userToken) : Promise.resolve(null),
  ]);
  if (!server || (userToken && anon && !admin)) return null;
  const paths = { ...server, ...(admin ?? {}) };
  return ADMIN_DB_UPDATES.filter((u) => !(`/rpc/${u.marker}` in paths));
}
