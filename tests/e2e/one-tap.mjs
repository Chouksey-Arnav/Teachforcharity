// One tap to the exact question. A parent on a phone, never signed in, answers from the email; the chat, the alerts and the
// parent page open the same question. A time that changed, old and forged links, both people answering, moving a lesson.
// Runs on its own: cleanup.sql + setup.sql first (needs CRON_SECRET).
import { AxeBuilder } from "@axe-core/playwright";
import { BASE, browser, clearInbox, closeAskParent, inbox, login, shot, sql, step, waitForEmail } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const CRON = process.env.CRON_SECRET;
expect(CRON, "set CRON_SECRET to the app's value");
const drain = () => fetch(`${BASE}/api/cron/email`, { headers: { authorization: `Bearer ${CRON}` } });
const MOM = "e2e-family@tfac-e2e.test"; // a parent's account (student Ava)
const KID = "e2e-tutor2@tfac-e2e.test"; // turned into a student's own account (Leo)
const DANA = "dana@tfac-e2e.test"; // Leo's parent: no account at all
const TUTOR = "e2e-tutor@tfac-e2e.test";
// A missing button should fail fast.
const WAIT = 8000;
const PARENT_PAGE = "e2e0".repeat(16);
const PHONE = { width: 375, height: 800 };
const checked = async (page, where) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll on ${where}`);
  await page.waitForTimeout(800); // after the entry animation: half-faded text reads as low contrast
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`);
  expect(!bad.length, `accessibility on ${where}: ${bad.join("; ")}`);
  await shot(page, `one-tap-${where.replace(/\W+/g, "-")}`);
};

await clearInbox();
await sql(`do $$ declare t uuid; mom uuid; kid uuid; clar uuid; ava uuid; leo uuid; begin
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
/** Does something as a signed-in person, through the database's own rules, then sends the emails. */
const as = async (who, call) => {
  const r = await id(`select set_config('request.jwt.claims', '{"sub":"${who}","role":"authenticated"}', false); select ${call}`);
  await drain();
  return r;
};
const day = (n, time = "17:00") => `(((current_date + ${n})::timestamp + time '${time}') at time zone 'America/New_York')`;
const clar = "(select id from subjects where slug = 'clarinet')";
const student = (name) => `(select s.id from students s join profiles p on p.id = s.family_id where s.first_name = '${name}' and p.email like '%tfac-e2e.test')`;
const propose = (name, n, weeks = 1) => as(tutorId, `tutor_propose_session(${student(name)}, ${clar}, ${day(n)}, 30, null, ${weeks}, true)`);
const status = (s) => id(`select status from sessions where id = '${s}'`);
const linkIn = (mail) => mail.html.match(/href="([^"]*\/lesson\/[^"]+)"/)?.[1].replace(/&amp;/g, "&");
const latest = async (to, re) => linkIn(await waitForEmail(to, re));
const heading = (page, name) => page.getByRole("heading", { level: 1, name }).waitFor();

const b = await browser();
try {
  const phone = await (await b.newContext({ viewport: PHONE })).newPage();
  phone.setDefaultTimeout(WAIT);
  phone.on("pageerror", (e) => console.log("  [pageerror]", e.message));

  // ---- Email → Confirm, never signed in ----
  const first = await propose("Ava", 3);
  const link = await latest(MOM, /proposed a Clarinet/);
  expect(link?.startsWith(`${BASE}/lesson/`), `no answer link in the email: ${link}`);
  for (let i = 0; i < 2; i++) await phone.goto(link);
  await heading(phone, "Confirm this lesson?");
  await phone.getByText("Clarinet for Ava with Maya R.").waitFor();
  expect((await status(first)) === "pending", "opening the link answered it");
  await checked(phone, "confirm");
  await phone.getByRole("button", { name: "Confirm" }).dblclick();
  await heading(phone, "This lesson is booked");
  expect((await status(first)) === "scheduled", "not booked");
  await checked(phone, "booked");
  await phone.goto(link);
  await heading(phone, "This lesson is booked");
  expect((await phone.getByRole("button", { name: /Confirm|Decline/ }).count()) === 0, "an old link still asks");
  await phone.goto(link.slice(0, -3) + "abc");
  await heading(phone, "This link doesn’t work");
  step("a signed-out parent opens the email and confirms in one tap; old and forged links do nothing");

  // ---- A parent of a student with their own account ----
  await clearInbox();
  const weekly = await propose("Leo", 4, 3);
  const dana = await latest(DANA, /proposed weekly Clarinet/);
  await phone.goto(dana);
  await heading(phone, "Confirm these lessons?");
  await phone.getByText("One answer covers all 3 weeks.").waitFor();
  await checked(phone, "parent weekly");
  // The time changes while the parent has the page open.
  await sql(`update sessions set start_at = start_at + interval '30 minutes', end_at = end_at + interval '30 minutes' where series_id = (select series_id from sessions where id = '${weekly}')`);
  await phone.getByRole("button", { name: "Confirm" }).click();
  await phone.getByText("The time changed since you opened this").waitFor();
  await phone.getByText(/5:30 PM ET/).waitFor();
  expect((await status(weekly)) === "pending", "booked a time the parent never saw");
  await checked(phone, "time changed");
  await phone.getByRole("button", { name: "Decline" }).click();
  await heading(phone, "Declined");
  expect((await status(weekly)) === "declined", "not declined");
  await phone.goto(await latest(KID, /proposed weekly Clarinet/));
  await heading(phone, "Declined");
  step("the parent of a student with their own account gets the same buttons, a changed time is shown first, and the student's link says Declined");

  // ---- The student, signed in: alert, chat and lesson page ----
  await clearInbox();
  const { page: kid } = await login(b, KID, PHONE);
  kid.setDefaultTimeout(WAIT);
  await kid.goto(`${BASE}/dashboard/updates`);
  await kid.getByText(/Your parent/).first().waitFor();
  await propose("Leo", 5);
  await kid.goto(`${BASE}/dashboard/updates`);
  await kid.getByText("Maya R. wants to teach you a lesson").first().click();
  await kid.waitForURL(/\/dashboard\/lessons\/[0-9a-f-]{36}$/);
  await heading(kid, "Confirm this lesson?");
  await checked(kid, "signed in");
  await kid.getByRole("button", { name: "Suggest another time" }).click();
  await kid.getByRole("radiogroup", { name: /^Start times/ }).waitFor();
  await checked(kid, "another time");
  await kid.goto(kid.url());
  await kid.getByRole("button", { name: "Confirm" }).click();
  await kid.getByText(/Join opens/).first().waitFor();
  step("the alert opens the exact question, suggesting another time is right there, and Confirm books it");

  const next = await propose("Leo", 8);
  const thread = await id(`select id from threads where tutor_id = '${tutorId}' and student_id = ${student("Leo")}`);
  await kid.goto(`${BASE}/dashboard/messages/${thread}`);
  await kid.getByRole("link", { name: /Answer$/ }).waitFor(); // a booked lesson never hides it
  await checked(kid, "chat");
  await kid.getByRole("link", { name: /Confirm or decline/ }).click();
  await kid.waitForURL(`**/dashboard/lessons/${next}`);
  // The parent answers first, from the parent page, while the student is looking.
  await phone.goto(`${BASE}/guardian/${PARENT_PAGE}`);
  await phone.getByRole("link", { name: "Confirm or decline" }).first().click();
  await heading(phone, "Confirm this lesson?");
  await phone.getByRole("button", { name: "Confirm" }).click();
  await heading(phone, "This lesson is booked");
  const late = kid.getByRole("button", { name: "Decline" });
  if (await late.isVisible()) await late.click({ timeout: 2000 }).catch(() => {});
  await kid.getByText(/Join opens/).first().waitFor();
  expect((await status(next)) === "scheduled", "the second answer undid the first");
  step("the chat line opens the exact question, and when both answer, the first one counts");

  // ---- Moving a lesson, and the tutor's side ----
  await clearInbox();
  await as(tutorId, `move_lesson('${next}', ${day(8, "18:00")}, 30, 'I have a concert')`);
  await phone.goto(await latest(DANA, /move/i));
  await heading(phone, "Move this lesson?");
  await phone.getByText(/Now booked for/).waitFor();
  await checked(phone, "move");
  await phone.getByRole("button", { name: "Yes, move it" }).click();
  await heading(phone, "This lesson is booked");
  await phone.getByText(/6:00 PM ET/).waitFor();
  const asked = await as(kidId, `request_session(${student("Leo")}, '${tutorId}', ${clar}, ${day(10)}, 30, null, 1)`);
  await phone.goto(await latest(TUTOR, /Leo wants a Clarinet lesson/));
  await heading(phone, "Confirm this lesson?");
  await phone.getByText("Clarinet with Leo").waitFor();
  await phone.getByRole("link", { name: "Suggest another time" }).click();
  await phone.waitForURL("**/login**");
  await phone.goBack();
  await phone.getByRole("button", { name: "Decline" }).click();
  await heading(phone, "Declined");
  expect((await status(asked)) === "declined", "the tutor's answer wasn't saved");
  await clearInbox();
  await drain();
  step("moving a lesson and the tutor's own requests are answered the same way");

  // ---- A tutor asking to teach: the alert opens that request, and only for its own family ----
  const other = await id(`select gen_random_uuid()`);
  await kid.goto(`${BASE}/dashboard/requests/${other}`);
  await kid.waitForURL("**/dashboard#requests");
  step("a request that isn't theirs goes Home instead");
} finally {
  await b.close();
}
console.log("ONE TAP PASSED");
