import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_DB_UPDATES, ADMIN_SETUP, isMissingFunction, missingAdminDbUpdates } from "./setup";

describe("admin setup checks", () => {
  afterEach(() => {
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
    expect(missing?.map((u) => u.marker)).toEqual(["admin_gate_allowed", "admin_outreach_test"]);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe("https://example.supabase.co/rest/v1/");
  });

  it("says it can't tell when the check fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    expect(await missingAdminDbUpdates()).toBeNull();
    expect(ADMIN_DB_UPDATES).toHaveLength(3);
  });
});
