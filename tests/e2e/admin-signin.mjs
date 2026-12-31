// Admin console sign-in: the footer disclaimer line is the only way in, then one admin password.
// The app server must run with ADMIN_EMAIL=e2e-admin@tfac-e2e.test and ADMIN_PASSWORD set to
// ADMIN_PW (see common.mjs). The password lock and outreach are also covered, without a browser,
// by src/app/actions/admin-console.integration.test.ts against the same local stack.
import { ADMIN_PW, BASE, browser, codeIn, shot, sql, step, waitForEmail } from "./common.mjs";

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
  await page.getByRole("heading", { name: "Home" }).waitFor();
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
  // Signed in as an admin, the public site still doesn't show it: only the footer line leads there.
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 860 });
    for (const path of ["/", "/how-it-works"]) {
      await page.goto(`${BASE}${path}`);
      if (width < 1024) await page.getByRole("button", { name: "Open menu" }).click();
      const text = await page.locator("body").innerText();
      expect(!/\badmin\b/i.test(text), `"admin" shows on ${path} at ${width}px`);
      expect((await page.locator('a[href^="/admin"]').count()) === 1, `more than the footer line links to the console on ${path}`);
    }
    await shot(page, `admin-06-public-${width}`, false);
  }
  step("an admin on the public site sees no sign of the console above the footer");
  await ctx.close();

  // ---- Create your own admin account, on a phone ----
  const mine = `e2e-new-admin-${Date.now()}@tfac-e2e.test`;
  const phone = await b.newContext({ viewport: { width: 375, height: 812 } });
  const p = await phone.newPage();
  p.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await p.goto(`${BASE}/admin/login`);
  await shot(p, "admin-03-door");
  await p.getByRole("button", { name: "Create an admin account" }).click();
  await p.getByLabel("Your full name").fill("Nora Lead");
  await p.getByLabel("Your email").fill(mine);
  await p.getByLabel("Admin password").fill("wrong-password-2");
  await p.getByRole("button", { name: "Continue" }).click();
  await p.getByText("That password isn’t right").waitFor();
  expect((await p.getByLabel("Your email").inputValue()) === mine, "a wrong password wiped the form");
  await p.getByLabel("Admin password").fill(ADMIN_PW);
  await shot(p, "admin-04-create");
  await p.getByRole("button", { name: "Continue" }).click();
  await p.getByRole("heading", { name: "Check your email" }).waitFor();
  await shot(p, "admin-05-code");
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "scrolls sideways at 375px");
  await p.getByLabel("Verification code").fill(codeIn(await waitForEmail(mine, /is your .* code/)));
  await p.waitForURL((u) => u.pathname === "/admin", { timeout: 20000 });
  await p.getByRole("heading", { name: "Home" }).waitFor();
  expect((await sql(`select role || '/' || full_name from profiles where email = '${mine}'`)) === "admin/Nora Lead", "not an admin");
  step("a new admin registers with the admin password and an emailed code, and lands in the console");
  await phone.close();
  console.log("ADMIN SIGN-IN E2E PASSED");
} finally {
  await b.close();
}
