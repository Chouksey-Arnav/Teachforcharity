// Admin console sign-in: right-click entry, email first, then password.
// Needs setup.sql (e2e-admin@ is an admin with a password, e2e-family@ is not).
// The first-time path (emailed code, then a new password) is covered by
// src/app/actions/admin-signin.integration.test.ts against the same local stack.
import { BASE, PW, browser, shot, step } from "./common.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));

  // Right-click on a link keeps the browser's menu (no navigation).
  await page.goto(`${BASE}/`);
  const link = page.getByRole("link").first();
  await link.click({ button: "right" });
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname === "/", "right-clicking a link left the page");
  // Right-click on empty background opens the admin sign-in.
  const box = await page.locator("body").boundingBox();
  await page.mouse.click(box.width - 6, 400, { button: "right" });
  await page.waitForURL("**/admin/login");
  step("right-click on empty space opens /admin/login, right-click on a link does not");

  await page.getByLabel("Email").fill("e2e-family@tfac-e2e.test");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("isn’t an admin account").waitFor();
  step("a non-admin email is refused at the first step");

  await page.getByLabel("Email").fill("e2e-admin@tfac-e2e.test");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("heading", { name: "Enter your password" }).waitFor();
  await page.getByLabel("Password", { exact: true }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("That password isn’t right").waitFor();
  step("wrong password refused");

  await page.getByLabel("Password", { exact: true }).fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => u.pathname === "/admin");
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.getByText(/^Live/).first().waitFor({ timeout: 15000 });
  step("password opens the console, and the console connects live");
  await shot(page, "admin-01-overview");

  await page.goto(`${BASE}/admin/activity`);
  await page.locator("li", { hasText: "Admin · login" }).first().waitFor();
  step("sign-in recorded in the activity log");
  await ctx.close();
  console.log("ADMIN SIGN-IN E2E PASSED");
} finally {
  await b.close();
}
