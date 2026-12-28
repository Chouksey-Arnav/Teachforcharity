// Every admin page shows the same people, and a tutor's parent can be reminded from each of them.
// Runs on its own: cleanup.sql + setup.sql first, and the server set up as for admin-signin.mjs.
import { BASE, adminLogin, browser, shot, sql, step } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const noSideScroll = async (page, where) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll on ${where}`);

// A parent with two children and no student sign-ins; a test profile left on an account that became an admin's;
// one tutor whose parent hasn't answered, one who hasn't given a parent's email.
await sql(`do $$ declare fam uuid; adm uuid; t1 uuid; t2 uuid; clar uuid; s uuid; begin
  select id into clar from public.subjects where slug = 'clarinet';
  select id into fam from public.profiles where email = 'e2e-family@tfac-e2e.test';
  select id into adm from public.profiles where email = 'e2e-admin@tfac-e2e.test';
  select id into t1 from public.profiles where email = 'e2e-tutor@tfac-e2e.test';
  select id into t2 from public.profiles where email = 'e2e-tutor2@tfac-e2e.test';
  update public.profiles set onboarded_at = now(), account_kind = 'parent' where id = fam;
  update public.profiles set onboarded_at = now() where id = t1;
  update public.tutor_profiles set grade = 9, guardian_name = 'Priya', guardian_email = 'parent@tfac-e2e.test', guardian_last_invited_at = now() - interval '3 days' where user_id = t1;
  insert into public.students (family_id, first_name, grade) values (fam, 'Leo', 7) returning id into s;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s, clar, 'beginner', 1, true);
  insert into public.students (family_id, first_name, grade) values (fam, 'Mia', 6);
  update public.profiles set role = 'family' where id = adm;
  insert into public.students (family_id, first_name, grade) values (adm, 'Leftover', 8);
  update public.profiles set role = 'admin' where id = adm;
end $$;`);

const b = await browser();
try {
  const { page } = await adminLogin(b, { width: 1440, height: 900 });
  const tab = async (name) => Number((await page.getByRole("link", { name: new RegExp(`^${name} ?\\d+$`) }).innerText()).match(/\d+$/)[0]);
  const totalOf = async (label) => Number(await page.locator("p", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::p[1]").innerText());
  const row = (name) => page.locator("tbody tr", { hasText: name });

  await page.goto(`${BASE}/admin/people?kind=student`);
  await row("Leo").waitFor();
  await row("Mia").waitFor();
  expect((await row("Leftover").count()) === 0, "an admin's test profile is listed");
  const students = await tab("Students");
  const tutors = await tab("Tutors");
  expect((await page.locator("tbody tr").count()) === students, "the Students tab and its number disagree");
  await shot(page, "people-01-students");
  await row("Mia").getByRole("link", { name: "Mia" }).click();
  await page.getByRole("heading", { name: "Pat Parent" }).waitFor();
  await page.getByText("Student · Mia").waitFor();
  step("children a parent added are on the Students tab, and open their parent's page");

  await page.goto(`${BASE}/admin/program`);
  // The page streams in: for a moment its content is there twice, once hidden.
  await page.waitForFunction(() => document.querySelectorAll("#students").length === 1 && !document.querySelector("[hidden] #students"));
  expect((await totalOf("Students signed up")) === students, "All in one place counts different students");
  expect((await totalOf("Tutors signed up")) === tutors, "All in one place counts different tutors");
  await page.locator("#students tbody tr").first().waitFor();
  expect((await page.locator("#students tbody tr").count()) === students, "All in one place lists different students");
  await page.locator("#tutors").getByRole("button", { name: "Remind parent" }).waitFor();
  await page.locator("#tutors").getByText("No parent email yet").waitFor();
  await shot(page, "people-02-program");
  step("All in one place has the same numbers, and the parent's status of every tutor");

  await page.goto(`${BASE}/admin/people`);
  await row("Sam Okafor").getByText("No parent email yet").waitFor();
  await shot(page, "people-03-everyone");
  await row("Maya Rodriguez").getByRole("button", { name: "Remind parent" }).click();
  await row("Maya Rodriguez").getByText(/Emailed \d+s ago/).waitFor();
  expect((await sql("select count(*) from public.email_outbox where to_email = 'parent@tfac-e2e.test' and template = 'tutor_guardian_request'")) === "1", "not exactly one reminder");
  await row("Maya Rodriguez").getByRole("button", { name: "Remind parent" }).click();
  await row("Maya Rodriguez").getByText("Their parent was emailed less than an hour ago.").waitFor();
  expect((await sql("select count(*) from public.email_outbox where to_email = 'parent@tfac-e2e.test' and template = 'tutor_guardian_request'")) === "1", "a second click emailed them again");
  await shot(page, "people-04-reminded");
  await row("Maya Rodriguez").getByRole("link", { name: "Maya Rodriguez" }).click();
  await page.getByRole("button", { name: "Remind parent" }).waitFor();
  await shot(page, "people-05-person");
  step("a parent is reminded once from the People page, and can't be emailed twice in an hour");

  await page.goto(`${BASE}/admin/people?kind=tutor`);
  await page.waitForFunction(() => /Live/.test(document.body.innerText), null, { timeout: 15000 });
  await sql("update public.tutor_profiles set guardian_approved_at = now(), guardian_approved_name = 'Priya' where user_id = (select id from public.profiles where email = 'e2e-tutor@tfac-e2e.test')");
  await row("Maya Rodriguez").getByText("Approved").waitFor({ timeout: 8000 });
  step("when the parent approves, the page changes by itself");

  await page.goto(`${BASE}/admin/settings`);
  await page.getByText("Students match on every page").waitFor();
  await page.getByText(/Leftover \(on e2e-admin/).waitFor();
  await shot(page, "people-06-checks");
  await page.goto(`${BASE}/admin`);
  await page.getByRole("heading", { name: "Home" }).waitFor();
  expect((await page.getByText(/Data check/).count()) === 0, "a data check fails on good data");
  step("the data checks pass");

  await page.setViewportSize({ width: 375, height: 800 });
  for (const p of ["/admin/people", "/admin/people?kind=student", "/admin/program", "/admin/settings"]) {
    await page.goto(`${BASE}${p}`);
    await noSideScroll(page, p);
    await shot(page, `people-07-phone${p.replace(/\W+/g, "-")}`);
  }
  step("no sideways scroll on a phone");
} finally {
  await b.close();
}
