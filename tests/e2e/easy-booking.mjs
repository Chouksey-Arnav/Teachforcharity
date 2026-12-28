// Run after journey.mjs. Booking on a 375 px phone, counting taps:
//   a suggested time and one more tap books it · changing the length keeps the chosen time · a double tap books
//   once · the lesson's page shows who joined, and the other side's time only after both have answered.
import { BASE, browser, login, shot, sql, step } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const mom = await sql(`select email from profiles where email like 'e2e-journey-mom-%' order by created_at desc limit 1`);
expect(mom, "run journey.mjs first");
const MAYA = "e2e-tutor@tfac-e2e.test";
const pair = `tutor_id = (select id from profiles where email = '${MAYA}') and family_id = (select id from profiles where email = '${mom}')`;
const EVENINGS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].flatMap((d) => [`${d}_afternoon`, `${d}_early_evening`, `${d}_evening`]);
await sql(`update tutor_profiles set availability = '{${EVENINGS.join(",")}}', session_minutes = '{30,45,60}', instant_book = true, min_notice_hours = 12
           where user_id = (select id from profiles where email = '${MAYA}')`);
await sql(`update teacherships set instant_book = true where ${pair}`);
// Leave room for two more: at most three lessons ahead.
await sql(`update sessions set status = 'cancelled' where id in (select id from sessions where ${pair} and status = 'scheduled' order by start_at offset 1)`);
const ahead = async () => Number(await sql(`select count(*) from sessions where ${pair} and status = 'scheduled' and start_at > now()`));

const b = await browser();
try {
  const { ctx, page } = await login(b, mom, { width: 375, height: 812 });
  const tutorId = await sql(`select id from profiles where email = '${MAYA}'`);
  const before = await ahead();
  await page.goto(`${BASE}/dashboard/tutors/${tutorId}`);
  const quick = page.getByRole("group", { name: "Suggested times" }).getByRole("button");
  await quick.first().waitFor();
  expect((await quick.count()) === 3, `expected 3 suggested times, got ${await quick.count()}`);

  // ---------- Two taps ----------
  await quick.nth(1).click();
  expect((await quick.nth(1).getAttribute("aria-pressed")) === "true", "the suggested time isn't selected");
  expect((await page.getByRole("radiogroup", { name: /^Start times/ }).getByRole("radio", { checked: true }).count()) === 1, "the calendar doesn't show the suggested time");
  const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw <= w, `booking scrolls sideways on a phone (${sw} > ${w})`);
  const picked = await quick.nth(1).innerText();
  await page.getByRole("radiogroup", { name: "Lesson length" }).getByRole("radio", { name: "30 minutes" }).click();
  expect((await page.getByRole("radiogroup", { name: /^Start times/ }).getByRole("radio", { checked: true }).count()) === 1, "changing the length lost the chosen time");
  step(`one tap picks a time (${picked.replace(/\s+/g, " ")}); a shorter lesson keeps it`);
  // The button follows along at the bottom of the phone, so nobody scrolls to find it.
  await page.evaluate(() => document.getElementById("book").scrollIntoView());
  const bar = page.getByRole("group", { name: "Your lesson" });
  await bar.getByRole("button", { name: "Book it" }).waitFor();
  await shot(page, "easy-01-confirm-bar", false);
  // In the page itself: the phone tabs have a "Book" of their own.
  expect((await page.locator("main").getByRole("link", { name: "Book", exact: true }).count()) === 0, "two booking bars at once");
  await page.locator("[data-book-submit]").scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 600);
  await bar.waitFor({ state: "detached" });
  await page.evaluate(() => document.getElementById("book").scrollIntoView());
  await bar.getByRole("button", { name: "Book it" }).dblclick();
  await page.getByRole("heading", { name: /booked/ }).waitFor();
  await page.waitForTimeout(800);
  expect((await ahead()) === before + 1, `a double tap booked ${(await ahead()) - before} lessons`);
  step("the second tap books it, once, even when tapped twice");

  // ---------- Who joined ----------
  const id = await sql(`select id from sessions where ${pair} and status = 'scheduled' order by start_at limit 1`);
  // Lessons the earlier tests put in the past can fall on the same hours, depending on the time of day.
  await sql(`update sessions set start_at = start_at - interval '60 days', end_at = end_at - interval '60 days' where start_at < now() and end_at > now() - interval '8 hours'`);
  await sql(`update sessions set start_at = now() - interval '6 hours', end_at = now() - interval '315 minutes', duration_minutes = 45,
    tutor_join_ack_at = now() - interval '362 minutes', family_join_ack_at = now() - interval '358 minutes', tutor_verdict_seen_at = now() where id = '${id}'`);
  await page.goto(`${BASE}/dashboard/lessons/${id}`);
  await page.getByText(/^You opened the lesson at/).waitFor();
  expect((await page.getByText(/^Maya R\. opened the lesson at/).count()) === 0, "the tutor's side shows before the family answered");
  await sql(`update sessions set status = 'confirmed', family_attendance = 'present', family_attendance_at = now(), tutor_logged_at = now() where id = '${id}'`);
  await page.reload();
  await page.getByText(/^Maya R\. opened the lesson at/).waitFor();
  await shot(page, "easy-02-who-joined");
  step("the lesson's page shows who joined, and the other side only once both have answered");
  await ctx.close();
  console.log("EASY BOOKING E2E PASSED");
} finally {
  await b.close();
}
