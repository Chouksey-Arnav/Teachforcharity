// Run after journey.mjs (needs CRON_SECRET, the app's value). Speed-runs teacherships on a phone
// (375 px), as the family and as the tutor, counting taps:
//   book again from Home in two taps (instant) · move a lesson in one of the tutor's open times ·
//   the tutor asks to move one and the family says yes · the tutor switches instant booking off and
//   the family sees "Request" instead · a request nobody answers ends and the family is told.
// Every screen is checked for sideways scrolling.
import { BASE, MAILPIT, browser, login, shot, sql, step, waitForEmail } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const CRON = process.env.CRON_SECRET;
expect(CRON, "set CRON_SECRET to the app's value");
const drain = () => fetch(`${BASE}/api/cron/email`, { headers: { authorization: `Bearer ${CRON}` } });
const mom = await sql(`select email from profiles where email like 'e2e-journey-mom-%' order by created_at desc limit 1`);
expect(mom, "run journey.mjs first");
const MAYA = "e2e-tutor@tfac-e2e.test";
/** The calendar file attached to an email, as it arrived. */
const calendarFile = async (mail) => {
  const a = (mail.attachments ?? []).find((x) => /\.ics$/.test(x.FileName));
  expect(a, `no calendar file on "${mail.subject}"`);
  const body = await (await fetch(`${MAILPIT}/api/v1/message/${mail.id}/part/${a.PartID}`)).text();
  expect(a.ContentType.startsWith("text/calendar"), `sent as ${a.ContentType}`);
  return body.replace(/\r\n /g, "");
};
const PHONE = { width: 375, height: 812 };

// Maya teaches Leo (the journey booked and held lessons); she's free every evening and books instantly.
const EVENINGS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].flatMap((d) => [`${d}_afternoon`, `${d}_early_evening`, `${d}_evening`]);
await sql(`update tutor_profiles set availability = '{${EVENINGS.join(",")}}', instant_book = true, min_notice_hours = 12, max_students = 3
           where user_id = (select id from profiles where email = '${MAYA}')`);
const pair = `tutor_id = (select id from profiles where email = '${MAYA}') and family_id = (select id from profiles where email = '${mom}')`;
expect((await sql(`select count(*) from teacherships where ${pair} and status = 'active'`)) === "1", "the journey's lessons didn't start a teachership");
await sql(`update teacherships set instant_book = true where ${pair}`);
// Earlier tests move lessons to odd times (journey) or cancel them (safety pauses Maya). Make the last
// lesson a normal one, the most recent day possible at 5:00 PM, so "Book again" has a usual time to suggest.
await sql(`do $$ declare v uuid := (select id from sessions where ${pair} and status in ('completed', 'confirmed', 'verified') order by start_at desc limit 1);
  begin
    for d in 1..20 loop
      begin
        update sessions set start_at = ((current_date - d)::timestamp + time '17:00') at time zone 'America/New_York',
                            end_at = ((current_date - d)::timestamp + time '17:45') at time zone 'America/New_York' where id = v;
        exit;
      exception when exclusion_violation then null; -- Maya taught someone else then; try another day
      end;
    end loop;
  end $$`);

const b = await browser();
let taps = 0;
const tap = async (locator) => {
  taps++;
  await locator.click();
};
const noSideScroll = async (page, where) => {
  const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw <= w, `${where} scrolls sideways on a phone (${sw} > ${w})`);
};

try {
  // ---------- 1. Book again from Home: two taps, booked instantly ----------
  const { ctx: fctx, page: fam } = await login(b, mom, PHONE);
  await fam.goto(`${BASE}/dashboard`);
  await noSideScroll(fam, "home");
  const card = fam.locator("section", { has: fam.getByRole("heading", { name: /tutors?$/ }) }).locator("article", { hasText: "Maya" });
  await card.waitFor();
  const before = Number(await sql(`select count(*) from sessions where ${pair} and status = 'scheduled'`));
  taps = 0;
  await tap(card.getByRole("button", { name: /^Book .+ with Maya/ }));
  await card.getByText("It’s booked as soon as you tap Yes").waitFor();
  await shot(fam, "teachership-01-book-again-confirm", false);
  const suggested = (await card.getByText(/ · \d+:\d\d [AP]M/).first().innerText()).split(" · ").slice(0, 2).join(" · ");
  // Maya is free every day and there are lessons booked weeks ahead: it still offers the coming days, not the day after the last one.
  expect(/^(Today|Tomorrow)/.test(suggested), `book again suggested ${suggested}`);
  await tap(card.getByRole("button", { name: "Yes, book it" }));
  // The confirmation names the lesson just booked, not the next suggestion that replaces it.
  await card.getByText(`Booked: ${suggested}`).waitFor();
  expect(taps === 2, `book again took ${taps} taps`);
  expect(Number(await sql(`select count(*) from sessions where ${pair} and status = 'scheduled'`)) === before + 1, "book again didn't book");
  expect((await sql(`select bool_and(booked_instantly) from (select booked_instantly from sessions where ${pair} order by created_at desc limit 1) x`)) === "t", "it wasn't instant");
  await waitForEmail("e2e-tutor@tfac-e2e.test", /^Booked:/);
  step(`book again from Home: ${taps} taps, booked instantly, Maya emailed`);

  // ---------- 2. Move a lesson to another open time: it just moves ----------
  const newest = await sql(`select id from sessions where ${pair} and status = 'scheduled' order by created_at desc limit 1`);
  const oldStart = await sql(`select start_at from sessions where id = '${newest}'`);
  await fam.goto(`${BASE}/dashboard/lessons?tab=upcoming&focus=${newest}`);
  await noSideScroll(fam, "lessons");
  const lesson = fam.locator(`#lesson-${newest}`);
  taps = 0;
  await tap(lesson.getByRole("button", { name: "Move", exact: true }));
  const picker = lesson.getByRole("radiogroup", { name: /^Start times/ });
  await picker.getByRole("radio").first().waitFor();
  // The time it's already at isn't offered as a new one.
  const [day, at] = (await sql(`select to_char(start_at at time zone 'America/New_York', 'FMMonth FMDD|FMHH12:MI AM') from sessions where id = '${newest}'`)).split("|");
  const listed = (await picker.getAttribute("aria-label")).endsWith(day) ? await picker.getByRole("radio").allInnerTexts() : [];
  expect(!listed.includes(at), `offered to move the lesson to ${day}, ${at}, where it already is`);
  await tap(picker.getByRole("radio").first());
  await lesson.getByText("Moves right away.").waitFor();
  await noSideScroll(fam, "move panel");
  await shot(fam, "teachership-02-move-panel", false);
  await tap(lesson.getByRole("button", { name: "Move it" }));
  await fam.getByText("Moved!").waitFor();
  expect((await sql(`select start_at from sessions where id = '${newest}'`)) !== oldStart, "the lesson didn't move");
  expect((await sql(`select count(*) from session_events where session_id = '${newest}' and note like 'Moved from%'`)) === "1", "move not logged");
  step(`family moved a lesson to another open time in ${taps} taps; it moved in place (same lesson, hours intact)`);

  // ---------- 3. The tutor asks to move one; the family says yes ----------
  const { ctx: tctx, page: tutor } = await login(b, MAYA, PHONE);
  await tutor.goto(`${BASE}/dashboard/lessons?tab=upcoming&focus=${newest}`);
  const tl = tutor.locator(`#lesson-${newest}`);
  await tl.getByRole("button", { name: "Move", exact: true }).click();
  const tp = tl.getByRole("radiogroup", { name: /^Start times/ });
  await tp.getByRole("radio").first().waitFor();
  await tp.getByRole("radio").last().click();
  await tl.getByText(/will be asked\. Your lesson stays at the old time/).waitFor();
  await tl.getByRole("button", { name: "Ask to move" }).click();
  await tutor.getByText("Asked!").waitFor();
  const asked = await sql(`select move_start_at from sessions where id = '${newest}'`);
  expect(asked, "the move wasn't asked");
  await fam.goto(`${BASE}/dashboard/lessons?tab=action`);
  const ask = fam.locator(`#lesson-${newest}`);
  await ask.getByText(/asked to move this to/).waitFor();
  await shot(fam, "teachership-03-family-asked-to-move", false);
  // The time changes between the family reading it and their yes arriving: nothing moves, and the card shows the new time.
  let changed = false;
  await fam.route("**/dashboard/lessons**", async (route) => {
    if (route.request().method() === "POST" && !changed) {
      changed = true;
      await sql(`update sessions set move_start_at = move_start_at - interval '30 minutes' where id = '${newest}'`);
    }
    await route.continue();
  });
  await ask.getByRole("button", { name: "Yes, move it" }).click();
  await ask.getByText("The time changed since you opened this").waitFor();
  expect((await sql(`select start_at <> '${asked}'::timestamptz and move_start_at is not null from sessions where id = '${newest}'`)) === "t", "a yes to an old time moved the lesson");
  const shown = await sql(`select to_char(move_start_at at time zone 'America/New_York', 'FMHH12:MI AM') from sessions where id = '${newest}'`);
  await ask.getByText(shown).first().waitFor();
  await fam.unroute("**/dashboard/lessons**");
  await sql(`update sessions set move_start_at = '${asked}' where id = '${newest}'`);
  await fam.reload();
  await ask.getByRole("button", { name: "Yes, move it" }).click();
  await fam.getByText("Moved!").first().waitFor();
  expect((await sql(`select start_at = '${asked}'::timestamptz and move_start_at is null from sessions where id = '${newest}'`)) === "t", "accepted move not applied");
  await waitForEmail("e2e-tutor@tfac-e2e.test", /^Lesson moved to/);
  // The family said yes, so their calendar gets the new time too.
  expect((await calendarFile(await waitForEmail(mom, /^Lesson moved to/))).includes(`UID:${newest}@`), "the family's calendar wasn't sent the new time");
  step("tutor asked to move a lesson (it stayed booked meanwhile); the family said yes; Maya was told");

  // ---------- 4. The roster: instant booking off for Leo → the family sees "Request" ----------
  await tutor.goto(`${BASE}/dashboard/my-students`);
  await noSideScroll(tutor, "my students");
  const leo = tutor.locator("article", { hasText: "Leo" }).first();
  await leo.getByText("Instant booking").waitFor();
  await leo.getByRole("button", { name: "Booking" }).click();
  await leo.getByRole("button", { name: "Turn off" }).click();
  await leo.getByText("They’ll send you requests to answer.").waitFor();
  await shot(tutor, "teachership-04-roster", false);
  await fam.goto(`${BASE}/dashboard`);
  const card2 = fam.locator("section", { has: fam.getByRole("heading", { name: /tutors?$/ }) }).locator("article", { hasText: "Maya" });
  await card2.getByRole("button", { name: /^Request .+ with Maya|^Ask Maya/ }).or(card2.getByRole("link", { name: /^Ask Maya/ })).first().waitFor();
  await sql(`update teacherships set instant_book = true where ${pair}`);
  step("tutor turned instant booking off for Leo from My students; the family's button became Request");

  // ---------- 5. A request nobody answers ends, and the family is told ----------
  const ids = (await sql(`select student_id || ',' || subject_id || ',' || tutor_id || ',' || family_id from sessions where ${pair} limit 1`)).split(",");
  const pend = await (sql(`insert into sessions (student_id, subject_id, tutor_id, family_id, start_at, duration_minutes, end_at, status, proposed_by)
    values ('${ids[0]}', '${ids[1]}', '${ids[2]}', '${ids[3]}', date_trunc('hour', now()) + interval '6 days 2 hours', 45, date_trunc('hour', now()) + interval '6 days 2 hours 45 minutes', 'pending', 'family')
    returning id`).then((out) => out.split("\n")[0]));
  await sql(`update sessions set respond_by = now() - interval '1 minute' where id = '${pend}'`);
  await sql(`select private.run_maintenance()`);
  await drain();
  await waitForEmail(mom, /^No answer in time/);
  await fam.goto(`${BASE}/dashboard/lessons?tab=history&focus=${pend}`);
  await fam.locator(`#lesson-${pend}`).getByText("Ran out of time").waitFor();
  await fam.goto(`${BASE}/dashboard/updates`);
  await fam.getByText(/No answer from Maya/).first().waitFor();
  await noSideScroll(fam, "updates");
  step("a request nobody answered ended; the family got an email, an Update and a plain 'Ran out of time'");

  // ---------- 6. A cancelled lesson comes off the tutor's calendar ----------
  await fam.goto(`${BASE}/dashboard/lessons?tab=upcoming&focus=${newest}`);
  await lesson.getByRole("button", { name: "Cancel lesson" }).click();
  await lesson.getByRole("button", { name: "Confirm cancel" }).click();
  const until = Date.now() + 20000;
  while ((await sql(`select status from sessions where id = '${newest}'`)) !== "cancelled" && Date.now() < until) await fam.waitForTimeout(250);
  const off = await waitForEmail(MAYA, /^Cancelled:/);
  const file = await calendarFile(off);
  expect(file.includes("METHOD:CANCEL") && file.includes(`UID:${newest}@`), "the cancellation can't take the lesson off a calendar");
  step("the family cancelled; Maya's email takes the lesson off her calendar");

  await fctx.close();
  await tctx.close();
  console.log("TEACHERSHIP E2E PASSED");
} finally {
  await b.close();
}
