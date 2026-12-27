/** What each code-sending action does with a bot and with a person: same answer, but only the person's email is sent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendEmailCode = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
const logAppEvent = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/audit", () => ({ logAppEvent }));
vi.mock("@/lib/auth/email-code", async (real) => ({ ...(await real<object>()), sendEmailCode, findAuthUser: async () => ({ id: "u", confirmed: true }) }));

import { makePageToken } from "@/lib/auth/form-guard";
import { PAGE_TOKEN, TOO_SOON, TOUCHED, TRAP } from "@/lib/auth/form-guard-fields";
import { requestPasswordReset, requestSignInCode, resendCode, signUp } from "./auth";

const email = "stranger@example.test";
const tutor = { role: "tutor", fullName: "Avery Stone", email, agree: "on" };
const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};
const proof = () => ({ [TRAP]: "", [PAGE_TOKEN]: makePageToken("test-key", Date.now() - 10_000), [TOUCHED]: "1" });

beforeEach(() => vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe.each([
  ["sign-up", signUp, tutor],
  ["sign-in", requestSignInCode, { email }],
  ["password reset", requestPasswordReset, { email }],
] as const)("%s", (_, action, fields) => {
  it("emails a person, and answers a bot the same without emailing anyone", async () => {
    const real = await action(null, form({ ...fields, ...proof() }));
    expect(real).toMatchObject({ ok: true });
    expect(sendEmailCode).toHaveBeenCalledTimes(1);
    expect(logAppEvent).not.toHaveBeenCalled();
    for (const bot of [{}, { ...proof(), [TRAP]: "x" }, { ...proof(), [TOUCHED]: "0" }])
      expect(await action(null, form({ ...fields, ...bot }))).toEqual(real);
    expect(sendEmailCode).toHaveBeenCalledTimes(1);
  });

  it("asks a page that's only just opened to try again, without emailing or calling it a bot", async () => {
    const quick = { ...fields, ...proof(), [PAGE_TOKEN]: makePageToken("test-key") };
    expect(await action(null, form(quick))).toMatchObject({ ok: false, error: { code: TOO_SOON } });
    expect(sendEmailCode).not.toHaveBeenCalled();
    expect(logAppEvent).not.toHaveBeenCalled();
  });

  it("says what's wrong with the form at once, however new the page is", async () => {
    const wrong = { ...fields, email: "nope", ...proof(), [PAGE_TOKEN]: makePageToken("test-key") };
    const r = await action(null, form(wrong));
    expect(r).toMatchObject({ ok: false });
    expect(r).not.toMatchObject({ error: { code: TOO_SOON } });
  });

  it("notes the block for the admin without the stranger's address", async () => {
    await action(null, form(fields));
    expect(logAppEvent).toHaveBeenCalledWith(null, "auth.bot_blocked", "email", null, expect.objectContaining({ reason: "no_page" }));
    expect(JSON.stringify(logAppEvent.mock.calls)).not.toContain("stranger");
  });

  it("still says our setup is broken when it is, rather than calling everyone a bot", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    await action(null, form(fields));
    expect(sendEmailCode).toHaveBeenCalledTimes(1);
  });
});

describe("send a new code", () => {
  it("answers a direct call the same without emailing anyone", async () => {
    const real = await resendCode({ email, purpose: "signin", pageToken: proof()[PAGE_TOKEN] });
    expect(real).toMatchObject({ ok: true });
    expect(await resendCode({ email, purpose: "signin" })).toEqual(real);
    expect(sendEmailCode).toHaveBeenCalledTimes(1);
  });
});
