/**
 * The admin console's password lock and its emails to form sign-ups, run for
 * real against the LOCAL Supabase stack (npx supabase start). Skipped unless
 * LOCAL_SUPABASE=1:
 *
 *   LOCAL_SUPABASE=1 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY=<local anon key> SUPABASE_SERVICE_ROLE_KEY=<local service key> \
 *   EMAIL_PROVIDER=smtp SMTP_HOST=127.0.0.1 SMTP_PORT=54325 SMTP_USER=x SMTP_PASS=x EMAIL_FROM=noreply@tfac-e2e.test \
 *   npx vitest run src/app/actions/admin-console.integration.test.ts
 *
 * The test makes its own random admin password and gives it to the app as
 * ADMIN_PASSWORD, the same way a deployment sets its own on Vercel.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const LOCAL = process.env.LOCAL_SUPABASE === "1";
const ADMIN = "local-admin@tfac-e2e.test";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const PASSWORD = `test-${randomBytes(9).toString("base64url")}`;

// A cookie jar standing in for the browser, shared across "requests".
const jar = new Map<string, string>();
let ip = "127.0.0.1";
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    has: (name: string) => jar.has(name),
    set: (name: string, value: string) => {
      if (value) jar.set(name, value);
      else jar.delete(name);
    },
    delete: (name: string) => jar.delete(name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": `${ip}, 10.0.0.1` }),
}));
class Redirect extends Error {
  constructor(public to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/email/kick", () => ({ kickEmails: () => {} }));

const sql = (q: string) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
async function redirectOf(p: Promise<unknown>): Promise<string | unknown> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof Redirect) return e.to;
    throw e;
  }
}
function cleanup() {
  sql(`delete from auth.users where email = '${ADMIN}' or email like '%@admin-reg.test';
       delete from public.email_codes where email like '%@admin-reg.test';
       delete from public.email_code_sends where email like '%@admin-reg.test';
       delete from private.admin_gate_attempts;
       delete from public.email_outbox where template = 'form_outreach';
       delete from public.outreach_campaigns; delete from public.form_contacts where email like '%@outreach-e2e.test';
       delete from public.audit_log where action like 'email.test_%' and data->>'to' like '%@outreach-e2e.test';`);
}

describe.skipIf(!LOCAL)("admin console lock and outreach (local stack)", { timeout: 60_000 }, () => {
  let actions: typeof import("./admin");
  let outreach: typeof import("./outreach");
  let session: typeof import("@/lib/admin/session");
  let unsubscribe: typeof import("./unsubscribe");
  beforeAll(async () => {
    process.env.ADMIN_EMAIL = ADMIN;
    process.env.ADMIN_PASSWORD = PASSWORD;
    delete process.env.ADMIN_PASSWORD_HASH;
    cleanup();
    actions = await import("./admin");
    outreach = await import("./outreach");
    session = await import("@/lib/admin/session");
    unsubscribe = await import("./unsubscribe");
  });
  afterAll(cleanup);

  it("names a missing database update instead of blaming email", async () => {
    const reload = async () => {
      sql(`notify pgrst, 'reload schema'`);
      await new Promise((r) => setTimeout(r, 1500));
    };
    sql(`alter function public.admin_gate_allowed(text) rename to admin_gate_allowed_hidden`);
    try {
      await reload();
      const r = await actions.adminUnlock(null, form({ password: PASSWORD }));
      expect(r).toMatchObject({ ok: false, error: { code: "ADMIN_DB_MISSING" } });
      expect(JSON.stringify(r)).not.toMatch(/email sign-up/i);
      expect(jar.has("tfac_admin")).toBe(false);
      const { missingAdminDbUpdates } = await import("@/lib/admin/setup");
      // Without an admin's token the check can't see admin-only functions either, so only this one is certain.
      expect((await missingAdminDbUpdates())?.map((u) => u.marker)).toContain("admin_gate_allowed");
    } finally {
      sql(`alter function public.admin_gate_allowed_hidden(text) rename to admin_gate_allowed`);
      await reload();
    }
  });

  it("refuses a wrong password, sets nothing and logs the try", async () => {
    const r = await actions.adminUnlock(null, form({ password: "not-it" }));
    expect(r).toMatchObject({ ok: false, error: { message: "That password isn’t right." } });
    expect(jar.has("tfac_admin")).toBe(false);
    expect([...jar.keys()].some((k) => k.startsWith("sb-"))).toBe(false);
    expect(Number(sql(`select count(*) from public.audit_log where action = 'admin.password_failed' and created_at > now() - interval '1 minute'`))).toBeGreaterThan(0);
    expect(sql(`select count(*) from auth.users where email = '${ADMIN}'`)).toBe("0");
  });

  it("the right password creates the admin account, signs it in and unlocks the console", async () => {
    expect(await redirectOf(actions.adminUnlock(null, form({ password: PASSWORD, next: "/admin/people" })))).toBe("/admin/people");
    expect(sql(`select p.role from public.profiles p join auth.users u on u.id = p.id where u.email = '${ADMIN}'`)).toBe("admin");
    expect(jar.has("tfac_admin")).toBe(true);
    expect((await session.getAdminSession()).state).toBe("ok");
    // Nothing was emailed to sign in.
    expect(sql(`select count(*) from public.email_outbox where to_email = '${ADMIN}' and template <> 'new_sign_in'`)).toBe("0");
  });

  it("the same account is used again next time", async () => {
    const before = sql(`select id from auth.users where email = '${ADMIN}'`);
    jar.clear();
    expect(await redirectOf(actions.adminUnlock(null, form({ password: PASSWORD, next: "https://evil.example/admin" })))).toBe("/admin");
    expect(sql(`select id from auth.users where email = '${ADMIN}'`)).toBe(before);
  });

  describe("creating your own admin account", () => {
    const NEW = `lead-${randomBytes(4).toString("hex")}@admin-reg.test`;
    const who = { fullName: "Nora Lead", email: NEW, password: PASSWORD };
    const role = (email: string) => sql(`select p.role from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`);
    // The subject starts with the code; the newest message comes first.
    const inbox = async (to: string) =>
      ((await (await fetch(`${process.env.MAILPIT_URL ?? "http://127.0.0.1:54324"}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()) as { messages: { Subject: string }[] }).messages.filter((m) =>
        /^\d{6} /.test(m.Subject),
      );
    const code = async (to: string) => (await inbox(to))[0]?.Subject.slice(0, 6) ?? "";
    let saved: [string, string][];
    beforeAll(() => {
      saved = [...jar];
      jar.clear();
    });
    afterAll(() => {
      jar.clear();
      for (const [k, v] of saved) jar.set(k, v);
    });

    it("sends nothing and creates nothing without the admin password", async () => {
      const r = await actions.adminRegister(null, form({ ...who, password: "guess" }));
      expect(r).toMatchObject({ ok: false, error: { message: "That password isn’t right." } });
      expect(await inbox(NEW)).toHaveLength(0);
      expect(role(NEW)).toBe("");
    });

    it("with the password and the emailed code, creates the account and opens the console", async () => {
      expect(await actions.adminRegister(null, form(who))).toEqual({ ok: true });
      expect(role(NEW)).toBe("");
      // The code alone isn't enough: step 2 checks the password again.
      expect(await actions.adminRegisterVerify(null, form({ ...who, password: "guess", code: await code(NEW) }))).toMatchObject({ ok: false });
      expect(await actions.adminRegisterVerify(null, form({ ...who, code: (await code(NEW)) === "000000" ? "000001" : "000000" }))).toMatchObject({ ok: false, error: { code: "INVALID" } });
      expect(role(NEW)).toBe("");
      expect(jar.size).toBe(0);
      expect(await redirectOf(actions.adminRegisterVerify(null, form({ ...who, next: "/admin/people", code: await code(NEW) })))).toBe("/admin/people");
      expect(role(NEW)).toBe("admin");
      expect(await session.getAdminSession()).toMatchObject({ state: "ok", email: NEW, name: "Nora Lead" });
    });

    it("a code works once", async () => {
      expect(await actions.adminRegisterVerify(null, form({ ...who, code: await code(NEW) }))).toMatchObject({ ok: false, error: { code: "MISSING" } });
    });

    it("the password reopens the console as the same person, not as the shared account", async () => {
      jar.delete("tfac_admin");
      expect((await session.getAdminSession()).state).toBe("locked");
      expect(await redirectOf(actions.adminUnlock(null, form({ password: PASSWORD })))).toBe("/admin");
      expect(await session.getAdminSession()).toMatchObject({ state: "ok", email: NEW });
    });

    it("registering again just signs in", async () => {
      const id = sql(`select id from auth.users where email = '${NEW}'`);
      jar.clear();
      expect(await actions.adminRegister(null, form(who))).toEqual({ ok: true });
      expect(await redirectOf(actions.adminRegisterVerify(null, form({ ...who, code: await code(NEW) })))).toBe("/admin");
      expect(sql(`select id from auth.users where email = '${NEW}'`)).toBe(id);
    });

    it("never turns a tutor or parent into an admin", async () => {
      const { createServiceClient } = await import("@/lib/supabase/admin");
      for (const r of ["tutor", "family"]) {
        const email = `${r}@admin-reg.test`;
        await createServiceClient()!.auth.admin.createUser({ email, email_confirm: true, user_metadata: { role: r, full_name: "Someone Else" } });
        expect(await actions.adminRegister(null, form({ ...who, email }))).toMatchObject({ ok: false, error: { code: "ADMIN_EMAIL_TAKEN" } });
        expect(role(email)).toBe(r);
      }
    });
  });

  it("needs both the console cookie and the admin session", async () => {
    const cookie = jar.get("tfac_admin")!;
    jar.delete("tfac_admin");
    expect((await session.getAdminSession()).state).toBe("locked");
    const forged = cookie.slice(0, -3) + "AAA";
    jar.set("tfac_admin", forged);
    expect((await session.getAdminSession()).state).toBe("locked");
    const sb = [...jar.keys()].filter((k) => k.startsWith("sb-"));
    const saved = sb.map((k) => [k, jar.get(k)!] as const);
    for (const k of sb) jar.delete(k);
    jar.set("tfac_admin", cookie);
    expect((await session.getAdminSession()).state).toBe("signed_out");
    for (const [k, v] of saved) jar.set(k, v);
    expect((await session.getAdminSession()).state).toBe("ok");
  });

  it("stays signed in for 30 days, renewing the pass as the console is used, and turns away a bad pass", async () => {
    const { NextRequest } = await import("next/server");
    const { updateSession } = await import("@/lib/supabase/proxy");
    const gate = await import("@/lib/admin/gate");
    const visit = (admin: string | null, path = "/admin/people") => {
      const cookie = [...jar].filter(([k]) => k !== "tfac_admin").map(([k, v]) => `${k}=${v}`);
      if (admin) cookie.push(`tfac_admin=${admin}`);
      return updateSession(new NextRequest(`http://localhost${path}`, { headers: { cookie: cookie.join("; ") } }));
    };
    const fresh = jar.get("tfac_admin")!;
    const uid = fresh.split(".")[1];
    const key = gate.adminCookieKey()!;

    // A pass from today: straight in, nothing reissued.
    let res = await visit(fresh);
    expect(res.headers.get("location")).toBeNull();
    expect(res.cookies.get("tfac_admin")).toBeUndefined();

    // A pass from 20 days ago still works, and comes back renewed for another 30 days.
    res = await visit(gate.makeAdminCookie(uid, key, Date.now() - 20 * 86400_000));
    expect(res.headers.get("location")).toBeNull();
    const renewed = res.cookies.get("tfac_admin");
    expect(renewed?.maxAge).toBe(30 * 24 * 60 * 60);
    expect(renewed?.httpOnly).toBe(true);
    expect(gate.readAdminCookie(renewed!.value, key, Date.now() + 29 * 86400_000)).toBe(uid);

    // An expired pass, someone else's pass, a forged pass or no pass: back to the password page.
    for (const bad of [gate.makeAdminCookie(uid, key, Date.now() - 31 * 86400_000), gate.makeAdminCookie("00000000-0000-4000-8000-000000000000", key), fresh.slice(0, -3) + "AAA", null]) {
      res = await visit(bad);
      expect(res.headers.get("location")).toContain("/admin/login");
    }
  });

  it("imports form responses, emails them and leaves out anyone who unsubscribed", async () => {
    const csv = [
      "Timestamp,Email Address,Full name,Grade",
      "12/14/2026 9:05:00,ada@outreach-e2e.test,Ada Lovelace,7",
      "12/14/2026 9:06:00,ben@outreach-e2e.test,Ben Ortiz,6",
      "12/14/2026 9:07:00,bad-email,Nobody,6",
    ].join("\n");
    const imp = await outreach.importFormContacts({ text: csv, formName: "E2E form" });
    expect(imp).toMatchObject({ ok: true, data: { added: 2, updated: 0 } });
    expect((await outreach.importFormContacts({ text: csv, formName: "E2E form" }))).toMatchObject({ ok: true, data: { added: 0, updated: 2 } });

    const token = sql(`select unsubscribe_token from public.form_contacts where email = 'ben@outreach-e2e.test'`);
    // Unsubscribe as a stranger (no session at all).
    const saved = new Map(jar);
    jar.clear();
    expect(await unsubscribe.unsubscribeFormContact(token)).toBe(true);
    expect(await unsubscribe.unsubscribeFormContact("00000000-0000-0000-0000-000000000000")).toBe(false);
    for (const [k, v] of saved) jar.set(k, v);

    const count = await outreach.countOutreach({ audience: "form", form: "E2E form" });
    expect(count).toEqual({ ok: true, data: { count: 1 } });
    // A stale confirmation sends nothing.
    expect(await outreach.sendOutreach({ audience: "form", form: "E2E form", subject: "Hi {first_name}", body: "Welcome!", expected: 2 })).toMatchObject({ ok: false });
    expect(sql(`select count(*) from public.email_outbox where template = 'form_outreach'`)).toBe("0");

    const sent = await outreach.sendOutreach({ audience: "form", form: "E2E form", subject: "Hi {first_name}", body: "Welcome!", expected: 1 });
    expect(sent).toMatchObject({ ok: true, data: { sent: 1 } });
    expect(sql(`select to_email || ' ' || (payload->>'subject') from public.email_outbox where template = 'form_outreach'`)).toBe("ada@outreach-e2e.test Hi {first_name}");
    expect(sql(`select count(*) from public.form_contacts where email = 'ada@outreach-e2e.test' and last_emailed_at is not null`)).toBe("1");
    expect(sql(`select recipients from public.outreach_campaigns`)).toBe("1");
  });

  it("sends a test copy only to the admin, and adds one person by email", async () => {
    const t = await outreach.sendOutreachTest({ subject: "Hello {first_name}", body: "Testing" });
    expect(t).toMatchObject({ ok: true, data: { to: ADMIN } });
    expect(sql(`select count(*) from public.email_outbox where template = 'form_outreach' and to_email = '${ADMIN}' and (payload->>'test')::boolean`)).toBe("1");
    expect(await outreach.addFormContact({ email: "zed@outreach-e2e.test", name: "Zed" })).toMatchObject({ ok: true });
    expect(sql(`select source from public.form_contacts where email = 'zed@outreach-e2e.test'`)).toBe("manual");
    expect(await outreach.addFormContact({ email: "nope" })).toMatchObject({ ok: false });
  });

  it("delivers the queued emails through the real mail sender, from the program's address, and logs it", async () => {
    // The local stack's mail catcher (Mailpit) stands in for Gmail.
    const MAIL = "http://127.0.0.1:54324/api/v1";
    await fetch(`${MAIL}/messages`, { method: "DELETE" });
    const { drainOutbox } = await import("@/lib/email/worker");
    const res = await drainOutbox();
    expect(res).toMatchObject({ configured: true });
    expect(sql(`select count(*) from public.email_outbox where template = 'form_outreach' and status <> 'sent'`)).toBe("0");
    const list = (await (await fetch(`${MAIL}/messages`)).json()) as { messages: { ID: string; Subject: string; From: { Address: string; Name: string }; To: { Address: string }[] }[] };
    const ada = list.messages.find((m) => m.To[0]?.Address === "ada@outreach-e2e.test");
    expect(ada?.Subject).toBe("Hi Ada");
    expect(ada?.From).toMatchObject({ Address: process.env.EMAIL_FROM, Name: "Teach for a Cause" });
    const test = list.messages.find((m) => m.To[0]?.Address === ADMIN && m.Subject.startsWith("[Test]"));
    expect(test?.Subject).toBe("[Test] Hello Test");
    const headers = (await (await fetch(`${MAIL}/message/${ada!.ID}/headers`)).json()) as Record<string, string[]>;
    expect(headers["List-Unsubscribe"]?.[0]).toMatch(/\/api\/unsubscribe\?t=/);
    expect(headers["List-Unsubscribe-Post"]?.[0]).toBe("List-Unsubscribe=One-Click");
    // Nobody who unsubscribed got anything.
    expect(list.messages.some((m) => m.To[0]?.Address === "ben@outreach-e2e.test")).toBe(false);

    // The Settings test email goes out and leaves a line in the activity log.
    const sent = await actions.sendTestEmail("check@outreach-e2e.test");
    expect(sent).toMatchObject({ ok: true });
    expect(sql(`select count(*) from public.audit_log where action = 'email.test_sent' and data->>'to' = 'check@outreach-e2e.test'`)).toBe("1");
    const after = (await (await fetch(`${MAIL}/messages`)).json()) as { messages: { To: { Address: string }[] }[] };
    expect(after.messages.some((m) => m.To[0]?.Address === "check@outreach-e2e.test")).toBe(true);
  });

  it("outreach refuses a session that hasn't entered the password", async () => {
    const cookie = jar.get("tfac_admin")!;
    jar.delete("tfac_admin");
    await expect(redirectOf(outreach.countOutreach({ audience: "all" }))).resolves.toBe("/admin/login");
    jar.set("tfac_admin", cookie);
  });

  it("slows down guessing: 8 wrong tries lock that address out, even with the right password", async () => {
    ip = "203.0.113.9";
    for (let i = 0; i < 8; i++) expect(await actions.adminUnlock(null, form({ password: `guess-${i}` }))).toMatchObject({ ok: false });
    expect(await actions.adminUnlock(null, form({ password: PASSWORD }))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/Too many/) } });
    ip = "198.51.100.4";
    expect(await redirectOf(actions.adminUnlock(null, form({ password: PASSWORD })))).toBe("/admin");
  });

  it("changing ADMIN_PASSWORD signs the console out and only the new one works", async () => {
    const cookie = jar.get("tfac_admin")!;
    process.env.ADMIN_PASSWORD = `${PASSWORD}-changed`;
    try {
      expect((await session.getAdminSession()).state).toBe("locked");
      ip = "192.0.2.77";
      expect(await actions.adminUnlock(null, form({ password: PASSWORD }))).toMatchObject({ ok: false });
      expect(await redirectOf(actions.adminUnlock(null, form({ password: `${PASSWORD}-changed` })))).toBe("/admin");
      expect(jar.get("tfac_admin")).not.toBe(cookie);
    } finally {
      process.env.ADMIN_PASSWORD = PASSWORD;
    }
    expect(await redirectOf(actions.adminUnlock(null, form({ password: PASSWORD })))).toBe("/admin");
  });

  it("signing out removes the console cookie", async () => {
    expect(await redirectOf(actions.adminLogout())).toBe("/admin/login");
    expect(jar.has("tfac_admin")).toBe(false);
  });
});
