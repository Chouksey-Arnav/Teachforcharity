// Admin console sign-in: the footer disclaimer line is the only way in, then one admin password.
// The app server must run with ADMIN_EMAIL=e2e-admin@tfac-e2e.test and ADMIN_PASSWORD set to
// ADMIN_PW (see common.mjs). The password lock and outreach are also covered, without a browser,
// by src/app/actions/admin-console.integration.test.ts against the same local stack.
import { ADMIN_PW, BASE, browser, shot, step } from "./common.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));

  // Right-clicking empty space no longer does anything special.
  await page.goto(`${BASE}/`);
  const box = await page.locator("body").boundingBox();
  await page.mouse.click(box.width - 6, 400, { button: "right" });
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname === "/", "right-click still navigates");

  // The footer disclaimer opens the locked sign-in page.
  await page.getByText("Not affiliated with or endorsed by any school").click();
  await page.waitForURL("**/admin/login");
  step("the footer disclaimer opens /admin/login; right-click does nothing");

  // Going straight to the console without the password bounces back.
  await page.goto(`${BASE}/admin/people`);
  await page.waitForURL("**/admin/login?next=*");

  await page.getByLabel("Admin password").fill("wrong-password-1");
  await page.getByRole("button", { name: "Open the console" }).click();
  await page.getByText("That password isn’t right").waitFor();
  step("wrong password refused");

  await page.getByLabel("Admin password").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Open the console" }).click();
  await page.waitForURL((u) => u.pathname === "/admin/people");
  await page.goto(`${BASE}/admin`);
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.getByText(/^Live/).first().waitFor({ timeout: 15000 });
  step("password opens the console where you were headed, and the console connects live");
  await shot(page, "admin-01-overview");

  await page.goto(`${BASE}/admin/outreach`);
  await page.getByRole("heading", { name: "Form sign-ups" }).waitFor();
  await shot(page, "admin-02-outreach");
  step("form sign-ups page opens");

  await page.goto(`${BASE}/admin/activity`);
  await page.locator("li", { hasText: "Admin signed in" }).first().waitFor();
  step("sign-in recorded in the activity log");
  await ctx.close();
  console.log("ADMIN SIGN-IN E2E PASSED");
} finally {
  await b.close();
}
