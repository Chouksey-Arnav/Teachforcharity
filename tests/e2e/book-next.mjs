// The whole loop, connected: a student books from the big button on Home, the tutor says yes from the email, the session
// ends, the confirm link arrives (with and without the tutor's log), and the tutor's verified hours go up on a page nobody
// reloads. Also: a chat message about booking is emailed within minutes, and sign-in codes arrive through the same sender.
// Runs on its own: cleanup.sql + setup.sql first (needs CRON_SECRET). Takes about a minute.
import { AxeBuilder } from "@axe-core/playwright";
import { BASE, browser, clearInbox, closeAskParent, inbox, login, shot, sql, step, waitForEmail } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const CRON = process.env.CRON_SECRET;
expect(CRON, "set CRON_SECRET to the app's value");
const drain = () => fetch(`${BASE}/api/cron/email`, { headers: { authorization: `Bearer ${CRON}` } });
const MOM = "e2e-family@tfac-e2e.test";
const KID = "e2e-tutor2@tfac-e2e.test"; // turned into a student's own account (Leo)
const DANA = "dana@tfac-e2e.test";
const TUTOR = "e2e-tutor@tfac-e2e.test";
const WAIT = 10000;
const PARENT_PAGE = "e2e1".repeat(16);
const PHONE = { width: 375, height: 800 };
const checked = async (page, where) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll on ${where}`);
  await page.waitForTimeout(800); // after the entry animation: half-faded text reads as low contrast
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`);
  expect(!bad.length, `accessibility on ${where}: ${bad.join("; ")}`);
  await shot(page, `book-next-${where.replace(/\W+/g, "-")}`);
};

await clearInbox();
await sql(`update public.app_settings set self_matching = false, tutor_requests = true; -- as in production
do $$ declare t uuid; mom uuid; kid uuid; clar uuid; ava uuid; leo uuid; begin
  select id into clar from public.subjects where slug = 'clarinet';
  select id into mom from public.profiles where email = '${MOM}';
  select id into t from public.profiles where email = '${TUTOR}';
  select id into kid from public.profiles where email = '${KID}';
  delete from public.tutor_profiles where user_id = kid;
  update public.profiles set role = 'family', account_kind = 'student', full_name = 'Leo Parent' where id = kid;
  update public.profiles set account_kind = 'parent' where id = mom;
  update public.profiles set onboarded_at = now(), terms_version = (select terms_version from public.app_settings), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (t, mom, kid);
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 6, grade = 11, guardian_name = 'Priya', guardian_email = 'parent@tfac-e2e.test', guardian_approved_at = now(), guardian_approved_name = 'Priya',
    session_minutes = '{30,45}', meet_url = 'https://meet.google.com/abc-defg-hij', instant_book = false,
    availability = array(select d || '_' || x from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d, unnest('{early_evening,evening}'::text[]) x) where user_id = t;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (t, clar, 'advanced', 6, 'school', '{beginner}');
  insert into public.students (family_id, first_name, grade) values (mom, 'Ava', 7) returning id into ava;
  select id into leo from public.students where family_id = kid;
  if leo is null then insert into public.students (family_id, first_name, grade) values (kid, 'Leo', 7) returning id into leo; end if;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (ava, clar, 'beginner', 1, true), (leo, clar, 'beginner', 1, true);
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone, ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
    select f, s, (select consent_version from public.app_settings), 'Dana Parent', 'Mother', '919-555-0100', true, true, true, true, true, true, 'Dana Parent' from (values (mom, ava), (kid, leo)) v(f, s);
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at) values (leo, kid, 'Dana Parent', '${DANA}', encode(extensions.digest('${PARENT_PAGE}', 'sha256'), 'hex'), now() + interval '30 days');
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, ava, mom, clar), (t, leo, kid, clar);
end $$;`);
const id = async (q) => (await sql(q)).split("\n").pop();
const user = (email) => id(`select id from profiles where email = '${email}'`);
const [tutorId, kidId] = [await user(TUTOR), await user(KID)];
const student = (name) => `(select s.id from students s join profiles p on p.id = s.family_id where s.first_name = '${name}' and p.email like '%tfac-e2e.test')`;
const status = (s) => id(`select status from sessions where id = '${s}'`);
const linkIn = (mail, kind) => mail.html.match(new RegExp(`href="([^"]*/${kind}/[^"]+)"`))?.[1].replace(/&amp;/g, "&");
const newest = () => id(`select id from sessions where family_id = '${kidId}' order by created_at desc limit 1`);
/** The session is over: it ended this many hours ago. */
const ended = (s, hours) => sql(`update sessions set start_at = now() - interval '${hours} hours 30 minutes', end_at = now() - interval '${hours} hours' where id = '${s}'`);
const confirmMails = async () => (await inbox(KID)).filter((m) => /Did your lesson happen/.test(m.subject));

const b = await browser();
try {
  // ---- Home → "Book your next session" → a time ----
  const { page: kid } = await login(b, KID, PHONE);
  kid.setDefaultTimeout(WAIT);
  await kid.goto(`${BASE}/dashboard`);
  const book = kid.getByRole("link", { name: "Book your next session" });
  await book.waitFor();
  const box = await book.boundingBox();
  expect(box.y + box.height < PHONE.height, `the booking button is below the first screen (${Math.round(box.y + box.height)}px)`);
  await checked(kid, "student home");
  const request = async () => {
    await kid.goto(`${BASE}/dashboard`);
    await kid.getByRole("link", { name: "Book your next session" }).click();
    await kid.waitForURL("**/dashboard/tutors/**");
    const times = kid.getByRole("radiogroup", { name: /^Start times/ });
    await times.getByRole("radio").first().click();
    await kid.locator("[data-book-submit]").click();
    await kid.getByRole("heading", { name: /Request sent/ }).waitFor();
    return newest();
  };
  const first = await request();
  expect((await status(first)) === "pending", "not requested");
  step("student: Home, one tap, a time, sent");

  // ---- The tutor's yes from the email; the student hears ----
  const tutorPhone = await (await b.newContext({ viewport: PHONE })).newPage();
  tutorPhone.setDefaultTimeout(WAIT);
  await tutorPhone.goto(linkIn(await waitForEmail(TUTOR, /wants a Clarinet lesson/), "lesson"));
  await tutorPhone.getByRole("button", { name: "Confirm" }).click();
  await tutorPhone.getByRole("heading", { level: 1, name: "This lesson is booked" }).waitFor();
  await waitForEmail(KID, /Booked: Clarinet lesson/);
  await waitForEmail(DANA, /Booked: Clarinet lesson/);
  step("tutor accepted from the email; student and parent are emailed that it's booked");

  // ---- The session ends and the tutor hasn't logged it: the student still gets the link ----
  await ended(first, 2);
  await sql("select private.ask_after_lessons(false)");
  await drain();
  const early = await waitForEmail(KID, /Did your lesson happen/);
  expect(/is over/.test(early.text) && !/ logged /.test(early.text), "the email says the tutor logged it");
  const phone = await (await b.newContext({ viewport: PHONE })).newPage();
  phone.setDefaultTimeout(WAIT);
  await closeAskParent(phone);
  for (let i = 0; i < 2; i++) await phone.goto(linkIn(early, "confirm"));
  await phone.getByText("you confirm it’s the truth").waitFor();
  expect((await id(`select family_attendance is null from sessions where id = '${first}'`)) === "t", "opening the link answered it");
  await checked(phone, "confirm link");
  await phone.getByRole("button", { name: "Yes, it happened" }).click();
  await phone.getByText(/as soon as they log the lesson/).first().waitFor();
  await phone.goto(linkIn(early, "confirm"));
  await phone.getByText("Confirmed", { exact: true }).waitFor();
  expect((await phone.getByRole("button", { name: "Yes, it happened" }).count()) === 0, "asks again after an answer");
  await checked(phone, "answered link");
  step("no log from the tutor: the link still came, and the answer is kept");

  // ---- The tutor logs it: it counts at once ----
  const { page: tut } = await login(b, TUTOR, PHONE);
  tut.setDefaultTimeout(WAIT);
  const log = async () => {
    await tut.goto(`${BASE}/dashboard/lessons?tab=action`);
    await tut.getByRole("button", { name: /It happened/ }).first().click();
    await tut.getByRole("checkbox", { name: /truth/i }).check();
    await tut.getByRole("button", { name: /^Log lesson/ }).click();
  };
  await log();
  for (let i = 0; i < 20 && (await status(first)) !== "confirmed"; i++) await tut.waitForTimeout(300);
  expect((await status(first)) === "confirmed", `after the log: ${await status(first)}`);
  expect((await confirmMails()).length === 1, "asked again after answering");

  // ---- Second session: the tutor logs first, the student confirms, and the open page updates by itself ----
  const second = await request();
  await sql(`update sessions set status = 'scheduled' where id = '${second}'`);
  await ended(second, 1);
  await log();
  for (let i = 0; i < 20 && (await status(second)) !== "completed"; i++) await tut.waitForTimeout(300);
  await drain();
  for (let i = 0; i < 20 && (await confirmMails()).length < 2; i++) await tut.waitForTimeout(300);
  const mails = await confirmMails();
  expect(mails.length === 2, `${mails.length} confirmation emails, not one per session`);
  await tut.goto(`${BASE}/dashboard`);
  const tile = tut.getByRole("link", { name: /Verified hours/ });
  const before = await tile.innerText();
  await checked(tut, "tutor home");
  const top = await tut.locator("section[aria-labelledby=home-start]").evaluate((el) => el.previousElementSibling?.textContent ?? "");
  expect(!/Say how you like to teach|Make your profile stronger/.test(top), "a nice-to-have notice sits above booking on the tutor's Home");
  await tut.waitForTimeout(1500); // the live connection
  await phone.goto(linkIn(mails.find((m) => / logged /.test(m.text)), "confirm"));
  await phone.getByRole("button", { name: "Yes, it happened" }).click();
  const t0 = Date.now();
  await phone.getByText(/verified hours now/).first().waitFor();
  while ((await tile.innerText()) === before && Date.now() - t0 < 15000) await tut.waitForTimeout(200);
  expect((await tile.innerText()) !== before, `the tutor's hours didn't change on the open page: ${before}`);
  step(`student confirmed; the tutor's open Home went from "${before.split("\n").pop()}" to "${(await tile.innerText()).split("\n").pop()}" in ${((Date.now() - t0) / 1000).toFixed(1)} s, no reload`);
  await phone.getByRole("link", { name: "Book your next session" }).waitFor();

  // ---- A message about booking is emailed within minutes ----
  const thread = await id(`select private.ensure_thread('${tutorId}', ${student("Leo")}, '${kidId}')`);
  await sql(`select set_config('request.jwt.claims', '{"sub":"${kidId}","role":"authenticated"}', false); select public.send_message('${thread}', null, 'Can we book another lesson next week?')`);
  await sql(`update updates set updated_at = updated_at - interval '3 minutes' where user_id = '${tutorId}'; select private.run_update_emails(false)`);
  await drain();
  await waitForEmail(TUTOR, /message about booking/);
  step("a chat message about booking is emailed");

  // ---- Codes use the same sender ----
  const fresh = await (await b.newContext({ viewport: PHONE })).newPage();
  fresh.setDefaultTimeout(WAIT);
  await closeAskParent(fresh);
  await fresh.goto(`${BASE}/login`);
  await fresh.getByLabel("Email").fill(KID);
  await fresh.waitForTimeout(3000); // the form guard turns away anything faster than a person
  await fresh.getByRole("button", { name: /code/i }).first().click();
  const code = (await waitForEmail(KID, /code/i)).text.match(/\b\d{6}\b/)[0];
  await fresh.getByLabel(/code/i).first().fill(code);
  await fresh.waitForURL("**/dashboard**", { timeout: 15000 }).catch(async () => {
    await fresh.getByRole("button", { name: /sign in|continue|verify/i }).first().click();
    await fresh.waitForURL("**/dashboard**");
  });
  step("the sign-in code arrived and worked");
  console.log("ALL BOOK-NEXT TESTS PASSED");
} finally {
  await b.close();
}
