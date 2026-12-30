import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_DB_UPDATES, ADMIN_SETUP, isMissingFunction, missingAdminDbUpdates, resetAdminSetupCache } from "./setup";

describe("admin setup checks", () => {
  afterEach(() => {
    resetAdminSetupCache();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("recognises a database function that isn't there yet", () => {
    expect(isMissingFunction({ code: "PGRST202", message: "Could not find the function public.admin_gate_allowed(p_key) in the schema cache" })).toBe(true);
    expect(isMissingFunction({ code: "42883", message: "function public.admin_gate_allowed(text) does not exist" })).toBe(true);
    expect(isMissingFunction({ code: "PGRST000", message: "connection refused" })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
  });

  it("never blames email for a sign-in problem", () => {
    for (const e of Object.values(ADMIN_SETUP)) expect(e.message).not.toMatch(/email sign-up/i);
  });

  it("lists the updates whose functions the database doesn't offer", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ paths: { "/rpc/admin_signin_promote": {} } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const missing = await missingAdminDbUpdates();
    expect(missing?.map((u) => u.marker)).toEqual(["admin_gate_allowed", "admin_outreach_test", "admin_match_board", "admin_data_checks", "admin_comms_people"]);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe("https://example.supabase.co/rest/v1/");
  });

  it("combines the server's view with the signed-in admin's, since each sees different functions", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("Authorization");
      // The server sees its own sign-in helpers; the admin sees the admin-only functions.
      const paths = auth === "Bearer service-key" ? { "/rpc/admin_signin_promote": {}, "/rpc/admin_gate_allowed": {} } : { "/rpc/admin_outreach_test": {}, "/rpc/admin_match_board": {}, "/rpc/admin_data_checks": {}, "/rpc/admin_comms_people": {} };
      return new Response(JSON.stringify({ paths }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await missingAdminDbUpdates("user-token")).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("says it can't tell when the check fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    expect(await missingAdminDbUpdates()).toBeNull();
    expect(ADMIN_DB_UPDATES).toHaveLength(6);
  });
});
