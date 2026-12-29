// Run after journey.mjs (it cancels Leo's booked lessons). Getting from one lesson to the next:
//   Home says which lesson they just did and has the soonest time ready · the arrow on the booking form points at it ·
//   "Check here first" sits next to Book a session after 3 days with nothing booked, and moves to Messages when one is unread ·
//   the reminder email 3 days after a lesson opens the booking form · the tutor gets the same on their side ·
//   a request still waiting shows under Coming up · a student with a tutor isn't offered to anyone else.
import { BASE, browser, login, shot, sql, step, waitForEmail } from "./common.mjs";
import AxeBuilder from "@axe-core/playwright";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const MAYA = "e2e-tutor@tfac-e2e.test";
const OTHER = "e2e-tutor2@tfac-e2e.test";
const mom = await sql(`select p.email from sessions s join profiles p on p.id = s.family_id join profiles t on t.id = s.tutor_id where t.email = '${MAYA}' order by s.created_at limit 1`);
const pair = `tutor_id = (select id from profiles where email = '${MAYA}') and family_id = (select id from profiles where email = '${mom}')`;
const thread = await sql(`select id from threads where tutor_id = (select id from profiles where email = '${MAYA}') and student_id = (select student_id from sessions where ${pair} limit 1)`);
const PHONE = { width: 375, height: 812 };

// One lesson, four days ago; nothing booked; nothing unread.
await sql(`update sessions set status = 'cancelled' where ${pair} and status in ('pending', 'scheduled')`);
await sql(`update sessions set start_at = now() - interval '4 days', end_at = now() - interval '4 days' + interval '45 minutes' where ${pair} and status = 'verified'`);
await sql(`update threads set tutor_last_read_at = now(), family_last_read_at = now() where id = '${thread}'`);
await sql(`delete from email_outbox where template = 'rebook_reminder'`);
expect((await sql(`select count(*) from sessions where ${pair} and status = 'verified'`)) === "1", "expected exactly one lesson so far");

const accessible = async (page, where) => {
  await page.waitForTimeout(700);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(!violations.length, `${where}: ${violations.map((v) => `${v.id} (${v.nodes[0].html.slice(0, 120)})`).join(", ")}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} scrolls sideways`);
};

const b = await browser();
try {
  // ---------- The family, on a phone ----------
  const { ctx: fctx, page: fam } = await login(b, mom, PHONE);
  await fam.goto(`${BASE}/dashboard`);
  const start = fam.locator("section[aria-labelledby=home-start]");
  await start.getByRole("heading", { name: "Leo just did their first lesson!" }).waitFor();
  await start.getByText("Let’s get the second one booked now.").waitFor();
  expect((await start.getByText("Check here first").count()) === 1, "the booking card isn't marked");
  const offered = (await start.locator("strong").innerText()).trim();
  await accessible(fam, "family home on a phone");
  await shot(fam, "next-01-family-home");
  await start.getByRole("link", { name: "Book your next session" }).click();
  await fam.waitForURL(/\/dashboard\/tutors\/.+slot=.+#book$/);
  await fam.getByText("Leo had a great first lesson with Maya. Let’s do another one!").waitFor();
  await fam.getByText("This one’s the soonest, and it’s picked for you").waitFor();
  const quick = fam.getByRole("group", { name: "Suggested times" }).getByRole("button");
  expect((await quick.first().getAttribute("aria-pressed")) === "true", "the suggested time isn't the one picked");
  // The suggestions are the soonest open days, in order: no open day before or between them is skipped.
  const open = await fam.getByRole("group", { name: "Day" }).getByRole("button", { disabled: false }).allInnerTexts();
  const picks = await quick.allInnerTexts();
  expect(picks.length === 3 && open.length > 0, "no suggestions");
  const day = (t) => (/Today|Tomorrow/.test(t) ? null : t.match(/\d+/)[0]);
  if (day(picks[1])) expect(open.slice(0, 2).some((o) => o.includes(day(picks[1]))), `suggested ${picks[1]} before the soonest open days ${open.slice(0, 2)}`);
  await accessible(fam, "booking form on a phone");
  await shot(fam, "next-02-family-book");
  step(`family Home and the booking form name the lesson and offer the soonest time (${offered})`);

  // ---------- The tutor, on a laptop ----------
  const { ctx: tctx, page: tut } = await login(b, MAYA);
  await tut.goto(`${BASE}/dashboard`);
  await tut.getByRole("heading", { name: "You just did your first lesson with Leo!" }).waitFor();
  const menu = tut.getByRole("navigation", { name: "Dashboard" });
  expect((await menu.getByRole("link", { name: /Book a session.*Check here first/ }).count()) === 1 && (await menu.getByText("Check here first").count()) === 1, "the menu doesn't point at booking");
  await accessible(tut, "tutor home");
  await shot(tut, "next-03-tutor-home");
  await tut.getByRole("link", { name: "Book your next session" }).click();
  await tut.waitForURL(/\/dashboard\/book\?student=/);
  await tut.getByText("You had a great first lesson with Leo. Let’s do another one!").waitFor();
  await tut.getByText("Tap this one, it’s the soonest").waitFor();
  await accessible(tut, "tutor's book page");
  await shot(tut, "next-04-tutor-book");
  await tut.getByRole("group", { name: "Suggested times" }).getByRole("button").first().click();
  await tut.getByRole("checkbox", { name: /follow the lesson rules/ }).check();
  await tut.getByRole("button", { name: "Send proposal" }).click();
  for (let i = 0; i < 40 && (await sql(`select count(*) from sessions where ${pair} and status = 'pending'`)) !== "1"; i++) await tut.waitForTimeout(250);
  // Asked for, not answered yet: it still shows, and nothing says "check here first" about booking.
  await tut.goto(`${BASE}/dashboard`);
  await tut.locator("section", { has: tut.getByRole("heading", { name: "Coming up" }) }).getByText(/Waiting for Leo/).first().waitFor();
  expect((await tut.getByText("Check here first").count()) === 0, "still nudging with a lesson waiting for an answer");
  step("tutor Home and Book say the same on their side, and the time they sent shows under Coming up while it waits");

  // ---------- A message comes first ----------
  await sql(`update sessions set status = 'cancelled' where ${pair} and status = 'pending'`);
  await sql(`update profiles set messaging_terms_version = (select messaging_terms_version from app_settings), messaging_terms_accepted_at = now() where email = '${mom}'`);
  await sql(`select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email = '${mom}'), 'role', 'authenticated')::text, false); select public.send_message('${thread}', null, 'Leo loved the lesson, thank you!')`);
  await tut.goto(`${BASE}/dashboard`);
  await menu.getByRole("link", { name: /Messages.*Check here first/ }).waitFor();
  expect((await menu.getByText("Check here first").count()) === 1, "two places are both first");
  await tut.locator("section[aria-labelledby=home-start]").getByRole("link", { name: /Messages.*Check here first/ }).waitFor();
  await shot(tut, "next-05-messages-first");
  step("an unread message takes over \"Check here first\", in the menu and on Home");

  // ---------- The reminder ----------
  const noon = `(((now() at time zone 'America/New_York')::date + time '12:00') at time zone 'America/New_York')`;
  await sql(`select private.send_rebook_reminders(${noon}); select private.send_rebook_reminders(${noon})`);
  expect((await sql(`select count(*) from email_outbox where template = 'rebook_reminder' and to_email = '${mom}'`)) === "1", "not reminded exactly once");
  expect((await fetch(`${BASE}/api/cron/email`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })).ok, "email worker");
  const mail = await waitForEmail(mom, /Ready for Leo's next lesson with Maya\?/);
  expect(/Leo had a great first lesson with Maya/.test(mail.text), "the email isn't personal");
  const link = mail.html.match(/href="([^"]*\/dashboard\/tutors\/[^"]+)"/)[1].replaceAll("&amp;", "&");
  await fam.goto(link);
  await fam.getByText("Leo had a great first lesson with Maya. Let’s do another one!").waitFor();
  await fam.getByText("Tap this one, it’s the soonest").waitFor();
  await fam.goto(`${BASE}/dashboard/updates`);
  await fam.getByText("Time for Leo’s next lesson with Maya R.").waitFor();
  await shot(fam, "next-06-update", false);
  step("one reminder email, and its button opens the booking form; it's in Updates too");

  // ---------- Leo has a tutor, so nobody else is offered him ----------
  await sql(`insert into tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels)
    select p.id, s.id, 'advanced', 5, 'school', '{beginner,developing,intermediate}' from profiles p, subjects s where p.email = '${OTHER}' and s.slug = 'clarinet' on conflict do nothing`);
  await sql(`update app_settings set tutor_requests = true; update profiles set role = 'tutor', onboarded_at = now(), terms_accepted_at = now(), terms_version = (select terms_version from app_settings) where email = '${OTHER}'; update tutor_profiles set status = 'active', accepting_students = true where user_id = (select id from profiles where email = '${OTHER}')`);
  const { ctx: octx, page: other } = await login(b, OTHER);
  await other.goto(`${BASE}/dashboard/find-students?show=all`);
  await other.getByRole("heading", { name: "Get a student" }).waitFor();
  expect((await other.locator("article", { hasText: "Leo" }).count()) === 0, "a student with a tutor is still offered");
  await sql(`update teacherships set status = 'ended', ended_at = now() where ${pair}`);
  await other.reload();
  await other.locator("article", { hasText: "Leo" }).waitFor();
  await sql(`update teacherships set status = 'active', ended_at = null where ${pair}`);
  step("a student with a tutor isn't on another tutor's list, and is again once that ends");

  for (const c of [fctx, tctx, octx]) await c.close();
  console.log("NEXT LESSON E2E PASSED");
} catch (e) {
  let n = 0;
  for (const c of b.contexts()) for (const p of c.pages()) await shot(p, `next-failed-${++n}`).catch(() => {});
  throw e;
} finally {
  await b.close();
}
