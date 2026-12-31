// One person who is both a tutor and the admin: prove both once, then switch with one tap.
// Same server settings as admin-signin.mjs. Run cleanup.sql + setup.sql first.
import { ADMIN_PW, BASE, PW, browser, passwordSignIn, shot, sql, step } from "./common.mjs";

const TUTOR = "e2e-tutor@tfac-e2e.test";
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const at = (path) => (u) => u.pathname === path;
await sql(`update public.profiles set onboarded_at = now(), terms_version = (select terms_version from public.app_settings) where email in ('${TUTOR}', 'e2e-tutor2@tfac-e2e.test')`);

const b = await browser();
const open = async (viewport) => {
  const ctx = await b.newContext({ viewport });
  ctx.setDefaultTimeout(12000);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  return { ctx, page };
};
const signInTutor = async (page, email = TUTOR) => {
  await passwordSignIn(page, email, PW);
  await page.waitForURL(at("/dashboard"));
};
const unlock = async (page) => {
  await page.getByLabel("Admin password").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Open the console" }).click();
};
/** Nothing in the tutor's account or on the public site mentions the console: the footer line is the only door. */
const footerDoor = async (page) => {
  expect((await page.getByText(/\badmin\b/i).filter({ visible: true }).count()) === 0, `"Admin" shows on ${page.url()}`);
  await page.goto(`${BASE}/`);
  expect((await page.getByText(/\badmin\b/i).filter({ visible: true }).count()) === 0, '"Admin" shows on the home page');
  await page.getByText("Not affiliated with or endorsed by any school").click();
  await page.waitForURL(at("/admin/login"));
};
const toAdmin = async (page) => {
  await footerDoor(page);
  await page.getByRole("button", { name: "Switch to Admin" }).click();
};
const toTutor = (page) => page.getByRole("button", { name: "Switch to Tutor" }).filter({ visible: true }).first();
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "scrolls sideways");

try {
  // ---- Computer: tutor first, then the admin password once ----
  const { ctx, page } = await open({ width: 1280, height: 860 });
  await page.goto(`${BASE}/login`);
  await signInTutor(page);
  expect((await page.getByRole("button", { name: "Switch to Admin" }).count()) === 0, "an ordinary tutor sees the switch");
  await page.goto(`${BASE}/admin/login`);
  await unlock(page);
  await page.waitForURL(at("/admin"));
  await shot(page, "switch-01-admin", false);
  for (let i = 0; i < 3; i++) {
    await toTutor(page).click();
    await page.waitForURL(at("/dashboard"));
    if (!i) await shot(page, "switch-02-tutor", false);
    await toAdmin(page);
    await page.waitForURL(at("/admin"));
  }
  step("the password is asked for once; after that one tap goes back and forth, and only the footer line leads to the console");
  const open_sessions = await sql(`select count(*) from auth.sessions s join auth.users u on u.id = s.user_id where u.email = 'e2e-admin@tfac-e2e.test'`);
  expect(open_sessions === "1", `left ${open_sessions} admin sessions open`);

  // Links into the other account.
  await page.goto(`${BASE}/dashboard/lessons?x=1`);
  await page.waitForURL(at("/switch"));
  await shot(page, "switch-03-tutor-link", false);
  await page.getByRole("button", { name: "Switch to Tutor and open it" }).click();
  await page.waitForURL((u) => u.pathname === "/dashboard/lessons" && u.search === "?x=1");
  await toAdmin(page);
  await page.waitForURL(at("/admin"));
  await page.goto(`${BASE}/dashboard`);
  await page.waitForURL(at("/switch"));
  for (const opens of ["/login", "/dashboard?from=app"]) {
    await page.goto(`${BASE}${opens}`);
    await page.waitForURL(at("/admin"));
  }
  await toTutor(page).click();
  await page.waitForURL(at("/dashboard"));
  await page.goto(`${BASE}/admin/people`);
  await page.waitForURL(at("/admin/login"));
  await shot(page, "switch-04-admin-link", false);
  await page.getByRole("button", { name: "Switch to Admin" }).click();
  await page.waitForURL(at("/admin/people"));
  step("a lesson link opened in the console, and an admin link opened as a tutor, each take one tap");

  // Losing the console cookie means the password again, not a way round it.
  await toTutor(page).click();
  await page.waitForURL(at("/dashboard"));
  await ctx.clearCookies({ name: "tfac_admin" });
  await footerDoor(page);
  await unlock(page);
  await page.waitForURL(at("/admin"));
  step("without the console cookie the admin password is asked for again");

  // Signing out of one signs out of both.
  await toTutor(page).click();
  await page.waitForURL(at("/dashboard"));
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.waitForURL(at("/"));
  const left = (await ctx.cookies()).filter((c) => /^tfac_(admin|switch)$/.test(c.name));
  expect(left.length === 0, `sign-out left ${left.map((c) => c.name)}`);
  // The next tutor on this computer gets no way in.
  await page.goto(`${BASE}/login`);
  await signInTutor(page, "e2e-tutor2@tfac-e2e.test");
  expect((await page.getByRole("button", { name: "Switch to Admin" }).count()) === 0, "the next tutor on this computer can switch to admin");
  await ctx.close();
  step("signing out ends the switch for the next person on this computer");

  // ---- Phone: console first, then add the tutor account ----
  const m = await open({ width: 375, height: 760 });
  await m.page.goto(`${BASE}/admin/login`);
  await unlock(m.page);
  await m.page.waitForURL(at("/admin"));
  await m.page.getByRole("button", { name: "Open admin menu" }).click();
  await m.page.getByRole("link", { name: "Add your tutor account" }).filter({ visible: true }).click();
  await m.page.waitForURL(at("/login"));
  await m.page.getByRole("heading", { name: "Add your tutor account" }).waitFor();
  await shot(m.page, "switch-05-add-tutor", false);
  await signInTutor(m.page);
  await noSideScroll(m.page);
  await shot(m.page, "switch-06-phone-tutor", false);
  await toAdmin(m.page);
  await m.page.waitForURL(at("/admin"));
  await noSideScroll(m.page);
  await shot(m.page, "switch-07-phone-admin", false);
  await m.page.getByRole("button", { name: "Open admin menu" }).click();
  await shot(m.page, "switch-08-phone-menu", false);
  await m.page.keyboard.press("Escape");
  step("on a phone: add the tutor account from the console menu, then switch from the footer line");

  // "Sign out everywhere" on another device, for either account, ends the switch this phone remembers.
  const mark = (email, on) => sql(`update auth.users set raw_app_meta_data = (raw_app_meta_data - 'switch_valid_after') || ${on ? "jsonb_build_object('switch_valid_after', extract(epoch from now())::bigint + 1)" : "'{}'::jsonb"} where email = '${email}'`);
  for (const email of ["e2e-admin@tfac-e2e.test", TUTOR]) {
    await mark(email, true);
    await toTutor(m.page).click();
    await m.page.waitForURL(at("/login"));
    await mark(email, false);
    await m.page.goto(`${BASE}/admin`);
  }
  step("after signing out everywhere from either account, the tutor account asks for a real sign-in");
  await m.ctx.close();
  console.log("ACCOUNT SWITCH E2E PASSED");
} finally {
  await b.close();
}
