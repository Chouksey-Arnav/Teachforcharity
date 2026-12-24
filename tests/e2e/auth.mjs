// Sign-up, sign-in and account security, against the local stack + Mailpit.
// Creates e2e-auth-*@tfac-e2e.test accounts (removed by cleanup.sql).
import { BASE, browser, clearInbox, codeIn, inbox, passwordSignIn, step, waitForEmail } from "./common.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const email = `e2e-auth-${Date.now()}@tfac-e2e.test`;
const PASSWORD = "Quiet-Oboe-Harbor-2026";
try {
  await clearInbox();
  const ctxA = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const a = await ctxA.newPage();
  a.on("pageerror", (e) => console.log("  [pageerror]", e.message));

  // ---- Sign-up: name, email, one box, no password; the code auto-submits ----
  await a.goto(`${BASE}/signup?role=family`);
  await a.getByLabel(/Your full name/).fill("Casey Parent");
  await a.getByLabel("Your email").fill(email);
  await a.getByRole("button", { name: "Continue" }).click();
  await a.locator("#fullName").waitFor();
  expect((await a.getByRole("heading", { name: "Check your email" }).count()) === 0, "signed up without agreeing to the terms");
  await a.getByRole("checkbox").check();
  await a.getByRole("button", { name: "Continue" }).click();
  await a.getByRole("heading", { name: "Check your email" }).waitFor();
  const code = codeIn(await waitForEmail(email, /is your .* code/));
  expect(code, "no code in the sign-up email");
  await a.getByLabel("Verification code").fill(code);
  await a.waitForURL("**/onboarding", { timeout: 20000 });
  step("sign-up code auto-submits and creates the account");

  // ---- Signing up again with the same email reveals nothing ----
  // (No waiting: the one-a-minute limit only protects a code that still works, and that one was used.)
  const ctxB = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const bp = await ctxB.newPage();
  await bp.goto(`${BASE}/signup?role=family`);
  await bp.getByLabel(/Your full name/).fill("Someone Else");
  await bp.getByLabel("Your email").fill(email);
  await bp.getByRole("checkbox").check();
  await bp.getByRole("button", { name: "Continue" }).click();
  await bp.getByRole("heading", { name: "Check your email" }).waitFor();
  const notice = await waitForEmail(email, /already have/);
  expect(!/\b\d{6}\b/.test(notice.text), "account-exists email contains a code");
  await bp.getByLabel("Verification code").fill("123456");
  await bp.getByText("That code isn’t right").waitFor();
  step("second sign-up with an existing email looks identical and can’t succeed; owner is told by email");

  // ---- Signing in within a minute of signing up: a working code really arrives ----
  // (It used to say "we sent it a 6-digit code" and send nothing.)
  const ctxS = await b.newContext({ viewport: { width: 375, height: 812 } });
  const si = await ctxS.newPage();
  await si.goto(`${BASE}/login`);
  await si.getByLabel("Email").fill(email);
  await si.getByRole("button", { name: "Email me a code" }).click();
  await si.getByLabel("Verification code").waitFor();
  const signInCode = codeIn(await waitForEmail(email, /is your .* code/));
  expect(signInCode && signInCode !== code, "no new sign-in code was emailed");
  // Back and again straight away: the code already in the inbox is the one to use.
  await si.getByRole("button", { name: /Use a different email/ }).click();
  await si.getByRole("button", { name: "Email me a code" }).click();
  await si.getByLabel("Verification code").waitFor();
  await si.getByLabel("Verification code").fill(signInCode);
  await si.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  await waitForEmail(email, /New sign-in/); // a new browser, so the owner is told
  await ctxS.close();
  await clearInbox();
  step("a sign-in code asked for right after signing up arrives and works");

  // ---- A password is optional: set one with a code. A leaked one is refused ----
  const ctxP = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const pw = await ctxP.newPage();
  await pw.goto(`${BASE}/forgot-password`);
  await pw.getByLabel("Email").fill(email);
  await pw.getByRole("button", { name: "Send code" }).click();
  await pw.getByLabel("Verification code").waitFor();
  const reset = await waitForEmail(email, /is your .* code/);
  expect(/password reset code/.test(reset.text), "wrong email for a reset");
  await pw.getByLabel("Verification code").fill(codeIn(reset));
  await pw.getByLabel("New password", { exact: true }).fill("password123"); await pw.getByLabel("Confirm new password").fill("password123");
  await pw.getByRole("button", { name: "Save new password" }).click();
  await pw.getByText("shown up in a data breach").waitFor();
  await pw.getByLabel("New password", { exact: true }).fill(PASSWORD); await pw.getByLabel("Confirm new password").fill(PASSWORD);
  await pw.getByRole("button", { name: "Save new password" }).click();
  await pw.waitForURL((u) => !u.pathname.startsWith("/forgot-password"), { timeout: 20000 });
  await waitForEmail(email, /New sign-in/); // that was a new browser too
  await ctxP.close();
  await clearInbox();
  step("a password can be added with a code; one from a known breach is refused");

  // ---- Wrong password keeps the email; a new device triggers an alert once ----
  await bp.goto(`${BASE}/login`);
  await passwordSignIn(bp, email, "not-the-password-1");
  await bp.getByText(/don’t match/).waitFor();
  expect((await bp.getByLabel("Email").inputValue()) === email, "email wiped after wrong password");
  step("wrong password: error shown, email kept");

  const before = (await inbox(email)).filter((m) => /New sign-in/.test(m.subject)).length;
  expect(before === 0, "sign-up device triggered a new sign-in alert");
  await bp.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await bp.getByRole("button", { name: "Sign in", exact: true }).click();
  await bp.waitForURL((u) => !u.pathname.startsWith("/login"));
  const alert = await waitForEmail(email, /New sign-in/);
  expect(/Chrome on Linux|Chrome on/.test(alert.text), "alert doesn't name the device");
  step("sign-in from a new browser emails a new-device alert");

  // Same browser again: no second alert.
  await ctxB.clearCookies({ name: /auth-token/ });
  await bp.goto(`${BASE}/login`);
  await passwordSignIn(bp, email, PASSWORD);
  await bp.waitForURL((u) => !u.pathname.startsWith("/login"));
  await bp.waitForTimeout(2500);
  const after = (await inbox(email)).filter((m) => /New sign-in/.test(m.subject)).length;
  expect(after === 1, `known device alerted again (${after} alerts)`);
  step("signing in again from the same browser doesn’t alert again");

  // ---- Open-redirect attempt through ?next= ----
  await ctxB.clearCookies({ name: /auth-token/ });
  await bp.goto(`${BASE}/login?next=${encodeURIComponent("/\t/example.org")}`);
  await passwordSignIn(bp, email, PASSWORD);
  await bp.waitForURL((u) => !u.pathname.startsWith("/login"));
  expect(new URL(bp.url()).host === new URL(BASE).host, `redirected off-site to ${bp.url()}`);
  step("?next=/<tab>/example.org stays on the site");

  // Signing out everywhere needs an onboarded account; journey.mjs covers it.
  await ctxA.close();
  await ctxB.close();
  console.log("AUTH E2E PASSED");
} finally {
  await b.close();
}
