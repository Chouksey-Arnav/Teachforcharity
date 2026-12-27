// The admin does the matching: approve a tutor, match a student in two taps, message both, end the match.
// Runs on its own: cleanup.sql + setup.sql first, and the server set up as for admin-signin.mjs.
import { execFileSync } from "node:child_process";
import { ADMIN_PW, BASE, browser, login, shot, step } from "./common.mjs";

const DB = process.env.LOCAL_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/127\.0\.0\.1|localhost/.test(DB)) throw new Error("Local database only.");
const sql = (q) => execFileSync("psql", [DB, "-qAtX", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const noSideScroll = async (page, where) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll on ${where}`);

sql(`update public.app_settings set self_matching = false, tutor_requests = false, require_tutor_approval = true;
do $$ declare fam uuid; tut uuid; tut2 uuid; clar uuid; s uuid; begin
  select id into clar from public.subjects where slug = 'clarinet';
  select id into fam from public.profiles where email = 'e2e-family@tfac-e2e.test';
  select id into tut from public.profiles where email = 'e2e-tutor@tfac-e2e.test';
  select id into tut2 from public.profiles where email = 'e2e-tutor2@tfac-e2e.test';
  update public.profiles set onboarded_at = now(), account_kind = case when id = fam then 'parent' else account_kind end, terms_version = (select terms_version from public.app_settings), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (fam, tut, tut2);
  update public.tutor_profiles set grade = 11, school = 'Green Level High School', bio = 'I play clarinet.', guardian_name = 'Priya', guardian_email = 'parent@tfac-e2e.test', session_minutes = '{30,45}',
    guardian_last_invited_at = now() - interval '3 days', meet_url = 'https://meet.google.com/abc-defg-hij', availability = '{mon_evening,tue_evening,thu_evening,sat_morning,sun_evening}' where user_id in (tut, tut2);
  update public.tutor_profiles set guardian_approved_at = now(), guardian_approved_name = 'Priya', status = 'pending' where user_id = tut;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (tut, clar, 'advanced', 6, 'school', '{beginner}'), (tut2, clar, 'advanced', 6, 'school', '{beginner}');
  insert into public.students (family_id, first_name, grade, availability) values (fam, 'Leo', 7, '{mon_evening,thu_evening}') returning id into s;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s, clar, 'beginner', 1, true);
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone, ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
    values (fam, s, (select consent_version from public.app_settings), 'Pat Parent', 'Mother', '919-555-0100', true, true, true, true, true, true, 'Pat Parent');
end $$;`);

const b = await browser();
try {
  const { page: fam } = await login(b, "e2e-family@tfac-e2e.test", { width: 375, height: 800 });
  await fam.goto(`${BASE}/dashboard`);
  await fam.getByText("We’re finding Leo a tutor").waitFor();
  await noSideScroll(fam, "family home");
  await shot(fam, "match-01-family-waiting");
  await fam.goto(`${BASE}/dashboard/tutors`);
  await fam.waitForURL((u) => u.pathname === "/dashboard");
  step("an unmatched family is told we're on it, and can't browse tutors");

  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await page.goto(`${BASE}/admin/login`);
  await page.getByLabel("Admin password").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Open the console" }).click();
  await page.waitForURL((u) => u.pathname === "/admin");
  await page.getByRole("heading", { name: "Home" }).waitFor();
  await shot(page, "match-02-admin-home");

  await page.goto(`${BASE}/admin/match`);
  await page.getByText("No approved clarinet tutor yet.").waitFor();
  await shot(page, "match-03-before");
  const approve = page.locator("#approve li", { hasText: "Maya Rodriguez" });
  await approve.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("button", { name: "Match Leo with Maya Rodriguez" }).waitFor();
  expect((await page.locator("#approve li", { hasText: "Sam Okafor" }).getByRole("button", { name: "Approve" }).count()) === 0, "a tutor without their parent's OK can be approved");
  step("approving a tutor takes one tap; one whose parent hasn't agreed can't be approved");
  await page.locator("#approve li", { hasText: "Sam Okafor" }).getByRole("button", { name: "Remind parent" }).click();
  await page.locator("#approve li", { hasText: "Sam Okafor" }).getByText(/last emailed \d+s ago/).waitFor();
  step("a tutor's parent can be reminded");

  await page.getByRole("button", { name: "Match Leo with Maya Rodriguez" }).click();
  await page.getByText("Both free: Mon evening, Thu evening").waitFor();
  await shot(page, "match-04-confirm");
  await page.getByRole("button", { name: "Yes, match them" }).click();
  await page.getByText("Leo is matched with Maya Rodriguez. Both were emailed.").waitFor();
  await page.locator("#current").getByText("nothing booked").waitFor();
  await shot(page, "match-05-done");
  step("matching takes two taps");

  await fam.goto(`${BASE}/dashboard`);
  await fam.getByRole("heading", { name: "Your family’s tutors" }).waitFor();
  await shot(fam, "match-06-family-matched");
  await fam.goto(`${BASE}/dashboard/tutors`);
  await fam.waitForURL("**/dashboard/tutors/*");
  await fam.getByRole("heading", { name: /Maya/ }).first().waitFor();
  expect((await fam.getByText("match score").count()) === 0, "the algorithm's score still shows");
  await shot(fam, "match-07-family-tutor");
  step("the family sees their tutor and can pick a time");

  await page.goto(`${BASE}/admin/communications`);
  await page.getByLabel("To", { exact: true }).selectOption({ label: "Maya Rodriguez" });
  await page.getByRole("textbox", { name: "Message" }).fill("Thanks for volunteering, Maya!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Sent.", { exact: true }).waitFor();
  await page.getByLabel("To", { exact: true }).selectOption("families");
  await page.getByRole("textbox", { name: "Message" }).fill("Welcome to every family.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("button", { name: "Yes, send to all 1" }).click();
  await page.getByText("about Leo").waitFor();
  await shot(page, "match-08-messages");
  const { page: tut } = await login(b, "e2e-tutor@tfac-e2e.test", { width: 375, height: 800 });
  await tut.goto(`${BASE}/dashboard/messages`);
  await tut.getByRole("link", { name: /Teach for a Cause/ }).filter({ hasText: "volunteering" }).click();
  await tut.getByText("Thanks for volunteering, Maya!").last().waitFor();
  await tut.getByLabel("Reply to Teach for a Cause").fill("Happy to help!");
  await tut.getByRole("button", { name: "Send reply" }).click();
  await tut.getByRole("log").getByText("Happy to help!").waitFor();
  await noSideScroll(tut, "tutor's program message");
  await shot(tut, "match-09-tutor-reads");
  await page.goto(`${BASE}/admin/communications`);
  await page.getByRole("link", { name: /Maya Rodriguez/ }).click();
  await page.getByText("Happy to help!").waitFor();
  await page.getByRole("textbox", { name: "Reply" }).fill("See you soon.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.locator("ol").getByText("See you soon.").waitFor();
  await shot(page, "match-10-thread");
  step("the admin and a tutor can write to each other; a message to everyone asks first");
  await tut.goto(`${BASE}/dashboard/find-students`);
  await tut.waitForURL((u) => u.pathname === "/dashboard/my-students");
  await tut.getByText("Leo").first().waitFor();

  for (const [name, path] of [["home", "/admin"], ["match", "/admin/match"], ["messages", "/admin/communications"]]) {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${BASE}${path}`);
    await noSideScroll(page, path);
    await shot(page, `match-11-phone-${name}`);
  }
  await page.getByRole("button", { name: "Open admin menu" }).click();
  await shot(page, "match-12-phone-menu", false);
  await page.setViewportSize({ width: 1280, height: 860 });

  await page.goto(`${BASE}/admin/match`);
  await page.locator("#current").getByRole("button", { name: "End match" }).click();
  await page.getByPlaceholder("Reason (only you see this)").fill("Testing");
  await page.getByRole("button", { name: "End and cancel lessons" }).click();
  await page.getByRole("button", { name: "Match Leo with Maya Rodriguez" }).waitFor();
  const th = sql("select t.id from public.threads t join public.profiles p on p.id = t.family_id where p.email = 'e2e-family@tfac-e2e.test'");
  await fam.goto(`${BASE}/dashboard/messages/${th}`);
  await fam.getByText("you’re no longer matched").waitFor();
  await noSideScroll(fam, "closed conversation");
  step("ending a match puts the student back in line and closes the conversation");
} finally {
  await b.close();
  sql("update public.app_settings set tutor_requests = true, require_tutor_approval = false");
}
