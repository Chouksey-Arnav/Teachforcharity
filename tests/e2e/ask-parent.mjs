// "Go tell your parent right now": the pop-up a waiting student or tutor sees until their parent answers.
import { BASE, PW, browser, clearInbox, codeIn, inbox, passwordSignIn, shot, sql, step, waitForEmail } from "./common.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const stamp = Date.now();
const popupOn = (page) => page.getByRole("dialog", { name: /Go tell your parent/ });
const closed = async (page, why) => {
  await page.waitForTimeout(1500);
  expect(!(await popupOn(page).isVisible()), why);
};
/** As if the pop-up had been closed over an hour ago. */
const anHourLater = (page) =>
  page.evaluate(() => {
    const v = JSON.parse(sessionStorage.getItem("tfac-asked-parent"));
    sessionStorage.setItem("tfac-asked-parent", JSON.stringify({ ...v, at: v.at - 61 * 60_000 }));
  });
const wake = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const watch = (page) => page.on("pageerror", (e) => console.log("  [pageerror]", e.message));

async function student() {
  const kidMail = `e2e-ask-${stamp}@tfac-e2e.test`;
  const mom = `e2e-ask-mom-${stamp}@tfac-e2e.test`;
  const ctx = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    navigator.share = async (d) => void (window.__shared = d);
  });
  const kid = await ctx.newPage();
  watch(kid);
  await kid.goto(`${BASE}/signup?role=student`);
  await kid.getByLabel("Your first name").fill("Leo");
  await kid.getByLabel("Your email").fill(kidMail);
  await kid.getByLabel("Your parent or guardian’s name").fill("Dana Parent");
  await kid.getByLabel("Their email").fill(`wrong-${mom}`);
  await kid.getByRole("checkbox").check();
  await kid.getByRole("button", { name: "Continue" }).click();
  await kid.getByLabel("Verification code").fill(codeIn(await waitForEmail(kidMail, /is your .* code/)));
  const pop = popupOn(kid);
  await pop.waitFor({ timeout: 20000 });
  await pop.getByText(/you can start learning/).waitFor();
  expect(await kid.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "scrolls sideways at 375px");
  await kid.waitForTimeout(700);
  await shot(kid, "ask-01-student", false);

  await pop.getByRole("button", { name: "Text them" }).click();
  const shared = await kid.evaluate(() => window.__shared);
  expect(shared?.text.includes(mom) && !shared.url && !/https?:|guardian/.test(shared.text), `bad text: ${JSON.stringify(shared)}`);

  // Wrong address, fixed inside the pop-up.
  await pop.getByRole("button", { name: "Wrong email?" }).click();
  await pop.getByLabel("Parent’s email").fill("nope");
  await pop.getByRole("button", { name: "Save & send" }).click();
  await pop.getByText("Enter a valid email.").waitFor();
  await shot(kid, "ask-02-fix", false);
  await sql(`update guardians set last_invited_at = last_invited_at - interval '2 minutes' where email = 'wrong-${mom}'`);
  await pop.getByLabel("Parent’s email").fill(mom);
  await pop.getByRole("button", { name: "Save & send" }).click();
  await popupOn(kid).getByText(mom, { exact: true }).waitFor({ timeout: 15000 });
  const mail = await waitForEmail(mom, /asked you to approve|waiting for your OK/);

  await popupOn(kid).getByRole("button", { name: "I’m asking them now" }).click();
  await closed(kid, "didn't close");
  await kid.reload();
  await kid.getByRole("heading", { name: /One yes to go/ }).waitFor();
  await closed(kid, "came back on the same visit");
  step("student: opens when the parent is emailed, texts them without the link, fixes a wrong address, stays closed");

  // An hour later, but not while typing.
  await kid.getByRole("button", { name: "Fix the email" }).click();
  await kid.locator("#gs-name").focus();
  await anHourLater(kid);
  await wake(kid);
  await closed(kid, "interrupted typing");
  await kid.locator("#gs-name").blur();
  await wake(kid);
  await popupOn(kid).waitFor();
  await kid.keyboard.press("Escape");
  await closed(kid, "Escape didn't close it");
  const visit2 = await ctx.newPage();
  await visit2.goto(`${BASE}/onboarding`);
  await popupOn(visit2).waitFor();
  step("student: back after an hour (never mid-typing) and on a new visit");

  const href = mail.html.match(/href="([^"]*\/guardian\/[0-9a-f]{64})"/)[1];
  const pc = await b.newContext();
  const parent = await pc.newPage();
  await parent.goto(href);
  await parent.getByRole("button", { name: /I’m Leo’s parent, and I approve/ }).click();
  await parent.getByText(/Approved on/).waitFor();
  await visit2.bringToFront();
  await visit2.getByRole("heading", { name: /What do you play/ }).waitFor({ timeout: 25000 });
  await closed(visit2, "still there after the parent approved");
  step("student: gone the moment the parent approves");
}

async function tutor() {
  const mail = "e2e-tutor@tfac-e2e.test";
  const dad = `e2e-ask-dad-${stamp}@tfac-e2e.test`;
  const uid = `(select id from profiles where email = '${mail}')`;
  // Signed up a while ago and waiting.
  await sql(`update tutor_profiles set guardian_name = 'Rosa Rodriguez', guardian_email = '${dad}', grade = 11, school = 'Green Level High School',
      availability = '{mon_evening}', meet_url = 'https://meet.google.com/abc-defg-hij' where user_id = ${uid};
    update tutor_profiles set guardian_last_invited_at = now() - interval '5 minutes', guardian_invite_count = 1, status = 'pending' where user_id = ${uid};
    update profiles set full_name = 'Maya Rodriguez', onboarded_at = now(), terms_version = (select terms_version from app_settings) where id = ${uid}`);
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  watch(page);
  await page.goto(`${BASE}/login`);
  await passwordSignIn(page, mail, PW);
  const pop = popupOn(page);
  await pop.waitFor({ timeout: 20000 });
  await pop.getByText(/you can start tutoring/).waitFor();
  await page.waitForTimeout(700);
  await shot(page, "ask-03-tutor", false);
  await pop.getByRole("button", { name: "Close" }).click();
  await page.goto(`${BASE}/dashboard/profile`);
  await closed(page, "followed them to another page after being closed");

  // Sending it again brings it back; so does "Save & send" with the same address, which really sends.
  await page.goto(`${BASE}/dashboard`);
  await page.getByRole("button", { name: "Send the email again" }).click();
  await pop.waitFor({ timeout: 15000 });
  await waitForEmail(dad, /needs your OK|Reminder/i);
  const before = (await inbox(dad)).length;
  await sql(`update tutor_profiles set guardian_last_invited_at = now() - interval '5 minutes' where user_id = ${uid}`);
  await pop.getByRole("button", { name: "Wrong email?" }).click();
  await pop.getByRole("button", { name: "Save & send" }).click();
  await pop.getByRole("button", { name: "I’m asking them now" }).waitFor();
  for (let i = 0; i < 20 && (await inbox(dad)).length <= before; i++) await page.waitForTimeout(500);
  expect((await inbox(dad)).length > before, "Save & send with the same address sent nothing");
  step("tutor: opens on the dashboard, closes for the visit, back when the email is sent again");

  await sql(`update tutor_profiles set guardian_approved_at = now() where user_id = ${uid}`);
  await page.goto(`${BASE}/dashboard/profile`);
  await closed(page, "still there after approval");
  step("tutor: gone once approved");
}

try {
  await clearInbox();
  await Promise.all([student(), tutor()]);
  console.log("ASK PARENT E2E PASSED");
} finally {
  await b.close();
}
