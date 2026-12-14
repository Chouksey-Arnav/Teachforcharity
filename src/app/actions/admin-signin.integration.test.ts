/**
 * The admin sign-in actions, run for real against the LOCAL Supabase stack and
 * its Mailpit inbox (npx supabase start). Skipped unless LOCAL_SUPABASE=1:
 *
 *   LOCAL_SUPABASE=1 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY=<local anon key> SUPABASE_SERVICE_ROLE_KEY=<local service key> \
 *   EMAIL_PROVIDER=smtp SMTP_HOST=127.0.0.1 SMTP_PORT=54325 SMTP_USER=local SMTP_PASS=local EMAIL_FROM=noreply@tfac-e2e.test \
 *   npx vitest run src/app/actions/admin-signin.integration.test.ts
 *
 * Covers: a stranger's email is refused; the admin email gets a code, not a
 * password box; a wrong code sets nothing; the right code creates the account,
 * makes it an admin and signs in; next time the password works on its own;
 * a wrong password is refused; "set a new password" proves the inbox again.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";

const LOCAL = process.env.LOCAL_SUPABASE === "1";
const ADMIN = "local-admin@tfac-e2e.test";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = "http://127.0.0.1:54324";

// A cookie jar standing in for the browser, shared across "requests".
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => {
      if (value) jar.set(name, value);
      else jar.delete(name);
    },
    delete: (name: string) => jar.delete(name),
  }),
  headers: async () => new Headers({ "x-real-ip": "127.0.0.1" }),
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

const sql = (q: string) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
async function latestCode(to: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=1`);
    const { messages = [] } = (await r.json()) as { messages?: { ID: string }[] };
    if (messages[0]) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json()) as { Text?: string };
      const code = full.Text?.match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no code emailed to ${to}`);
}
async function redirectOf(p: Promise<unknown>): Promise<string | unknown> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof Redirect) return e.to;
    throw e;
  }
}
function cleanup() {
  sql(`delete from auth.users where email = '${ADMIN}'; delete from public.email_codes where email = '${ADMIN}'; delete from public.email_code_sends where email = '${ADMIN}';`);
}

describe.skipIf(!LOCAL)("admin sign-in (local stack)", { timeout: 30_000 }, () => {
  let actions: typeof import("./admin");
  beforeAll(async () => {
    process.env.ADMIN_EMAIL = ADMIN;
    cleanup();
    await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
    actions = await import("./admin");
  });
  afterAll(cleanup);

  it("refuses an email that isn't an admin", async () => {
    const r = await actions.adminCheckEmail(null, form({ email: "someone@example.org" }));
    expect(r).toMatchObject({ ok: false, error: { message: "That email isn’t an admin account." } });
  });

  it("emails the admin a code the first time, and asks for no password yet", async () => {
    const r = await actions.adminCheckEmail(null, form({ email: ` ${ADMIN.toUpperCase()} ` }));
    expect(r).toEqual({ ok: true, data: { email: ADMIN, step: "code" } });
    expect(sql(`select count(*) from auth.users where email = '${ADMIN}'`)).toBe("0");
  });

  it("sets nothing with a wrong code", async () => {
    const code = await latestCode(ADMIN);
    const wrong = code === "000000" ? "111111" : "000000";
    const r = await actions.adminSetPassword(null, form({ email: ADMIN, code: wrong, password: "Admin-pass-2026", confirm: "Admin-pass-2026" }));
    expect(r).toMatchObject({ ok: false });
    expect(sql(`select count(*) from auth.users where email = '${ADMIN}'`)).toBe("0");
  });

  it("creates the account with the right code, makes it an admin and signs in", async () => {
    const code = await latestCode(ADMIN);
    const to = await redirectOf(actions.adminSetPassword(null, form({ email: ADMIN, code, password: "Admin-pass-2026", confirm: "Admin-pass-2026" })));
    expect(to).toBe("/admin");
    expect(sql(`select role from public.profiles where email = '${ADMIN}'`)).toBe("admin");
    expect([...jar.keys()].some((k) => k.includes("auth-token"))).toBe(true);
  });

  it("asks for the password next time, and accepts only the right one", async () => {
    jar.clear();
    expect(await actions.adminCheckEmail(null, form({ email: ADMIN }))).toEqual({ ok: true, data: { email: ADMIN, step: "password" } });
    const bad = await actions.adminPasswordSignIn(null, form({ email: ADMIN, password: "Wrong-pass-2026" }));
    expect(bad).toMatchObject({ ok: false });
    expect(await redirectOf(actions.adminPasswordSignIn(null, form({ email: ADMIN, password: "Admin-pass-2026", next: "/admin/people" })))).toBe("/admin/people");
  });

  it("lets the admin set a new password only after a fresh emailed code, signing out other devices", async () => {
    jar.clear();
    const sessionsBefore = Number(sql(`select count(*) from auth.sessions s join auth.users u on u.id = s.user_id where u.email = '${ADMIN}'`));
    expect(sessionsBefore).toBeGreaterThan(0);
    await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
    // A second code inside a minute is refused (the database's rate limit), so age the last one first.
    expect(await actions.adminRequestCode({ email: ADMIN })).toMatchObject({ ok: false });
    sql(`delete from public.email_code_sends where email = '${ADMIN}'; delete from public.email_codes where email = '${ADMIN}';`);
    expect(await actions.adminRequestCode({ email: ADMIN })).toEqual({ ok: true, data: { email: ADMIN, step: "code" } });
    const code = await latestCode(ADMIN);
    expect(await redirectOf(actions.adminSetPassword(null, form({ email: ADMIN, code, password: "Newer-pass-2026", confirm: "Newer-pass-2026" })))).toBe("/admin");
    // Only the session just opened by the reset is left.
    expect(sql(`select count(*) from auth.sessions s join auth.users u on u.id = s.user_id where u.email = '${ADMIN}'`)).toBe("1");
    jar.clear();
    expect(await actions.adminPasswordSignIn(null, form({ email: ADMIN, password: "Admin-pass-2026" }))).toMatchObject({ ok: false });
    expect(await redirectOf(actions.adminPasswordSignIn(null, form({ email: ADMIN, password: "Newer-pass-2026" })))).toBe("/admin");
  });

  it("won't send a code or set a password for a stranger", async () => {
    expect(await actions.adminRequestCode({ email: "someone@example.org" })).toMatchObject({ ok: false });
    const r = await actions.adminSetPassword(null, form({ email: "someone@example.org", code: "123456", password: "Admin-pass-2026", confirm: "Admin-pass-2026" }));
    expect(r).toMatchObject({ ok: false, error: { message: "That email isn’t an admin account." } });
  });
});
