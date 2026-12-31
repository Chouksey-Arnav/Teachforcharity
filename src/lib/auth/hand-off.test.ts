import { describe, expect, it } from "vitest";
import { createServerClient } from "@supabase/ssr";
import { HAND_OFF_MINUTES, makeHandOff, readHandOff, serverRefused, type HandOff } from "./hand-off";

const h: HandOff = { userId: "11111111-1111-4111-8111-111111111111", tokenHash: "abc", type: "email", next: "/admin", console: true };
const T0 = Date.UTC(2026, 11, 31);

describe("the hand-off cookie", () => {
  it("carries the details for 5 minutes", () => {
    const v = makeHandOff(h, "key", T0);
    expect(readHandOff(v, "key", T0 + 1000)).toEqual(h);
    expect(readHandOff(v, "key", T0 + HAND_OFF_MINUTES * 60_000)).toBeNull();
  });
  it("can't be invented or changed: it can open the admin console", () => {
    const [, exp, sig] = makeHandOff({ ...h, console: false }, "key", T0).split(".");
    const forged = Buffer.from(JSON.stringify(h)).toString("base64url");
    expect(readHandOff(`${forged}.${exp}.${sig}`, "key", T0)).toBeNull();
    expect(readHandOff(makeHandOff(h, "other", T0), "key", T0)).toBeNull();
    expect(readHandOff(makeHandOff(h, "key", T0), undefined, T0)).toBeNull();
    for (const bad of [undefined, "", "a.b", "a.b.c"]) expect(readHandOff(bad, "key", T0)).toBeNull();
  });
});

describe("telling a refused server from a refused token", () => {
  // Through the real library, because its error names are what this relies on.
  const errorFor = async (respond: () => Promise<Response>) => {
    const db = createServerClient("http://supabase.test", "k", { cookies: { getAll: () => [], setAll() {} }, global: { fetch: respond } });
    return (await db.auth.verifyOtp({ type: "email", token_hash: "x" })).error;
  };
  const json = (status: number, code: string) => async () => new Response(JSON.stringify({ code, message: code }), { status, headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" } });

  it("hands off on Cloudflare's page, a rate limit, an outage or no answer", async () => {
    expect(serverRefused(await errorFor(async () => new Response("<!doctype html><title>Error 1015</title>", { status: 429, headers: { "content-type": "text/html" } })))).toBe(true);
    expect(serverRefused(await errorFor(json(429, "over_request_rate_limit")))).toBe(true);
    expect(serverRefused(await errorFor(async () => new Response("bad gateway", { status: 502 })))).toBe(true);
    expect(serverRefused(await errorFor(async () => Promise.reject(new TypeError("fetch failed"))))).toBe(true);
  });
  it("doesn't when Supabase said no, or there was no error", async () => {
    expect(serverRefused(await errorFor(json(403, "otp_expired")))).toBe(false);
    expect(serverRefused(null)).toBe(false);
  });
});
