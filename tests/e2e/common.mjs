import { chromium } from "playwright";
export const BASE = process.env.BASE_URL ?? "http://localhost:3000";
export const SHOTS = process.env.SHOTS ?? "./tests/e2e/screenshots";
export const PW = "E2eTest-2026";
// The app server under test must run with ADMIN_EMAIL=e2e-admin@tfac-e2e.test and
// ADMIN_PASSWORD set to this password.
export const ADMIN_PW = process.env.E2E_ADMIN_PASSWORD ?? "E2eAdmin-console-2026";
export async function browser() {
  return chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
}
export async function login(browser, email, viewport = { width: 1360, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && console.log("  [console]", m.text().slice(0, 200)));
  await closeAskParent(page);
  await page.goto(`${BASE}/login`);
  await passwordSignIn(page, email, PW);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  return { ctx, page };
}
/** The "Go tell your parent right now" pop-up (ask-parent.mjs tests it) is closed whenever it gets in the way of another test. */
export async function closeAskParent(page) {
  const popup = page.getByRole("dialog", { name: /Go tell your parent/ });
  await page.addLocatorHandler(popup, () => popup.getByRole("button", { name: "I’m asking them now" }).click());
}
/** Codes are the usual way in; tests with a set password take the "Use my password instead" door. */
export async function passwordSignIn(page, email, password) {
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Use my password instead" }).click();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
export async function shot(page, name, full = true) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full });
}
export function etDate(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}
export const step = (s) => console.log("•", s);
/** Fails the test with `msg` unless `cond` holds. */
export function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) for a base32 secret — what an authenticator app shows. */
export async function totp(secret, at = Date.now()) {
  const { createHmac } = await import("node:crypto");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

// ---- Local Mailpit inbox (npx supabase start) ----
export const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

/** Every message sent to `to` (newest first), with plain-text bodies. */
export async function inbox(to) {
  const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=50`);
  const { messages = [] } = await r.json();
  return Promise.all(
    messages.map(async (m) => {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      return { id: m.ID, attachments: full.Attachments ?? [], subject: m.Subject, text: full.Text ?? "", html: full.HTML ?? "" };
    }),
  );
}

/** Waits for an email to `to` whose subject matches `re`, and returns it. */
export async function waitForEmail(to, re, { timeout = 20000 } = {}) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const hit = (await inbox(to)).find((m) => re.test(m.subject));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email to ${to} matching ${re}`);
}

export async function clearInbox() {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
}

/** The 6-digit code in a verification email. */
export const codeIn = (mail) => mail.text.match(/\b(\d{6})\b/)?.[1];

// ---- Admin console sign-in (email, then password) ----
/** Signs in to /admin as e2e-admin@ in a new context. setup.sql gives it a password, so it goes straight to the password step. */
export async function adminLogin(browser, viewport = { width: 1360, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await page.goto(`${BASE}/admin/login`);
  await page.getByLabel("Admin password").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Open the console" }).click();
  await page.waitForURL((u) => u.pathname === "/admin", { timeout: 20000 });
  return { ctx, page };
}

/** Kept for older scripts: admin sign-in no longer uses an authenticator app. */
export async function forgetAdminSecret() {}

// ---- Direct SQL (local stack only: moving lessons in time, test setup) ----
export const DB_URL = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
export async function sql(query) {
  if (!/127\.0\.0\.1|localhost/.test(DB_URL)) throw new Error("sql() only runs against a local database");
  const { execFileSync } = await import("node:child_process");
  return execFileSync("psql", [DB_URL, "-At", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
}
