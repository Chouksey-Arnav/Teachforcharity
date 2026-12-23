// Run after journey.mjs. A brand-new family on a 375 px phone: the short sign-up (three screens), only
// same-instrument tutors, booking with a time someone else takes first, a double tap, a tutor's proposal to
// a student they've never met, an instrument nobody teaches, and the admin's one-page view with names hidden.
import { BASE, adminLogin, browser, login, shot, sql, step } from "./common.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const PHONE = { width: 375, height: 812 };
const FAMILY = "e2e-family@tfac-e2e.test";
const fits = async (page, where) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} scrolls sideways at 375px`);
const family = `(select id from profiles where email = '${FAMILY}')`;

async function instrument(page, query, name) {
  await page.getByPlaceholder(/Search or type an instrument/).fill(query);
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByText("Developing", { exact: true }).click();
  await page.getByRole("checkbox", { name: /have this instrument at home/ }).check();
}

try {
  const { ctx, page } = await login(b, FAMILY, PHONE);
  await page.waitForURL("**/onboarding");

  // ---- Screen 1: the student ----
  await page.getByText("Step 2 of 4").first().waitFor();
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByText("Add your student’s first name.").waitFor();
  await page.getByLabel("Student’s first name").fill("Nia");
  await page.getByRole("button", { name: "Not in North Carolina?" }).click();
  await page.getByRole("link", { name: "Join the waitlist" }).waitFor();
  await page.getByRole("button", { name: "Not in North Carolina?" }).click();
  await page.getByRole("button", { name: "6th" }).click();
  await page.getByLabel(/One sentence about/).fill("Text me at 919-555-0100");
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByText(/leave phone numbers out/i).waitFor();
  await page.getByLabel(/One sentence about/).fill("Just started and loves movie music.");
  await fits(page, "sign-up screen 1");
  await shot(page, "newcomer-01-student");
  await page.getByRole("button", { name: /Continue/ }).click();

  // ---- Screen 2: the instrument. Leaving and coming back picks up here ----
  await page.getByPlaceholder(/Search or type an instrument/).waitFor();
  await page.reload();
  await instrument(page, "clar", "Clarinet");
  expect((await page.getByText("How long have they played?").count()) === 0, "the short sign-up still asks for years");
  await fits(page, "sign-up screen 2");
  await shot(page, "newcomer-02-instrument");
  await page.getByRole("button", { name: /Continue/ }).click();

  // ---- Screen 3: the waiver can't be skipped ----
  await page.getByRole("button", { name: "Check all" }).waitFor();
  await page.goto(`${BASE}/dashboard/tutors`);
  await page.waitForURL("**/onboarding");
  await page.getByRole("button", { name: /Sign & find tutors/ }).click();
  await page.getByText(/Please check every box/).waitFor();
  await page.getByRole("button", { name: "Check all" }).click();
  await page.getByLabel("Relationship to student").selectOption("Father");
  await page.getByLabel(/reachable at during lessons/).fill("(919) 555-0123");
  await page.getByLabel("Signature").fill("Somebody Else");
  await page.getByRole("button", { name: /Sign & find tutors/ }).click();
  await page.getByText(/needs to match your name exactly/).waitFor();
  await page.getByLabel("Signature").fill("Pat Parent");
  await page.getByRole("button", { name: /Sign & find tutors/ }).click();
  await page.getByText(/confirm you’re the parent or legal guardian/).waitFor();
  await page.getByRole("checkbox", { name: /parent or legal guardian/ }).check();
  await fits(page, "the waiver");
  await shot(page, "newcomer-03-waiver");
  await page.getByRole("button", { name: /Sign & find tutors/ }).click();
  await page.waitForURL("**/dashboard/tutors**", { timeout: 20000 });
  await page.getByText("You’re all set!").waitFor();
  expect((await sql(`select notes || '/' || coalesce((select years_playing::text from student_subjects ss where ss.student_id = s.id), 'null') || '/' || private.has_consent(s.id) from students s where family_id = ${family}`)) === "Just started and loves movie music./null/true", "sign-up not saved as entered");
  step("three-screen sign-up on a phone; the waiver can’t be skipped; a reload picks up where they left off");

  // ---- Matches: same instrument only, extra questions optional ----
  await page.getByText("Want sharper matches?").waitFor();
  await fits(page, "matches");
  await shot(page, "newcomer-04-matches");
  step("matches straight after signing; the deeper questions are optional");

  // ---- A tutor proposes to a student they've never met (used to fail with "Student not found") ----
  const { ctx: tctx, page: tutor } = await login(b, "e2e-tutor@tfac-e2e.test");
  await tutor.goto(`${BASE}/dashboard/find-students`);
  const card = tutor.locator("article", { hasText: "Nia" }).first();
  await card.getByRole("button", { name: "Propose a time" }).click();
  await card.getByRole("radiogroup", { name: /^Start times/ }).getByRole("radio").first().waitFor();
  await shot(tutor, "newcomer-05-tutor-proposes");
  step("a tutor sees open times for a brand-new student");

  // ---- Booking: someone else takes the time while the page is open ----
  await page.getByRole("link", { name: "Maya R.", exact: true }).first().click();
  await page.waitForURL("**/dashboard/tutors/**");
  await page.getByText("You both join the video call").waitFor();
  expect(await page.evaluate(() => document.getElementById("book").getBoundingClientRect().top + window.scrollY < 700), "on a phone the booking form is buried below the tutor's details");
  expect(await page.getByRole("button", { name: "Pick a time first" }).isDisabled(), "the button is live with no time");
  const times = page.getByRole("radiogroup", { name: /^Start times/ });
  await times.getByRole("radio").first().click();
  await page.getByText("You’re requesting").waitFor();
  await fits(page, "the booking form");
  await shot(page, "newcomer-06-booking");
  const label = await times.getByRole("radio").first().textContent();
  const day = (await times.getAttribute("aria-label")).replace("Start times on ", "").replace(/^\w+, /, "");
  // Another family's lesson lands on that time.
  await sql(`with t as (select ((to_timestamp('${day} ' || extract(year from now()) || ' ${label.trim()}', 'FMMonth DD YYYY HH12:MI AM'))::timestamp at time zone 'America/New_York') as s)
    insert into sessions (tutor_id, family_id, student_id, subject_id, start_at, end_at, duration_minutes, status, proposed_by)
    select x.tutor_id, x.family_id, x.student_id, x.subject_id, case when t.s < now() then t.s + interval '1 year' else t.s end, (case when t.s < now() then t.s + interval '1 year' else t.s end) + interval '45 minutes', 45, 'scheduled', 'family'
    from (select * from sessions order by created_at limit 1) x, t`).catch((e) => { throw new Error("couldn't stage the clash: " + e.message.slice(0, 400)); });
  await page.getByRole("button", { name: /^Send request to Maya/ }).click();
  await page.getByText(/That time isn’t open any more/).waitFor();
  await shot(page, "newcomer-07-time-taken");
  expect((await sql(`select count(*) from sessions where family_id = ${family}`)) === "0", "a clashing request was created");
  step("a time taken by someone else is refused, explained, and the open times refresh");

  await times.getByRole("radio").first().click();
  await page.getByRole("button", { name: /^Send request to Maya/ }).dblclick();
  await page.getByRole("heading", { name: "Request sent" }).waitFor();
  await page.waitForTimeout(800);
  expect((await sql(`select count(*) from sessions where family_id = ${family} and status = 'pending'`)) === "1", "a double tap made two requests");
  await fits(page, "request sent");
  await shot(page, "newcomer-08-request-sent");
  step("request sent; a double tap makes exactly one");

  // ---- The other side accepts; both sides see it ----
  await tutor.goto(`${BASE}/dashboard/lessons?tab=action`);
  await tutor.locator("article", { hasText: "Nia" }).getByRole("button", { name: "Accept" }).click();
  await tutor.getByText("Booked!").waitFor();
  await page.goto(`${BASE}/dashboard/lessons?tab=upcoming`);
  await page.locator("article", { hasText: "Maya" }).getByText(/Join opens/).waitFor();
  expect((await sql(`select status from sessions where family_id = ${family}`)) === "scheduled", "not booked");
  step("the tutor accepts and both sides see the lesson");

  // ---- An instrument nobody teaches: no substitutes, a waitlist instead ----
  await page.goto(`${BASE}/dashboard/students/new`);
  await page.getByLabel(/first name/i).first().fill("Theo");
  await page.getByRole("button", { name: "7th" }).click();
  await instrument(page, "trump", "Trumpet");
  await page.getByRole("button", { name: "Check all" }).click();
  await page.getByLabel("Relationship to student").selectOption("Father");
  await page.getByLabel("Signature").fill("Pat Parent");
  await page.getByRole("button", { name: /^(Save|Add)/ }).last().click();
  await page.waitForURL((u) => !u.pathname.endsWith("/new"), { timeout: 20000 });
  const theo = await sql(`select id from students where first_name = 'Theo' and family_id = ${family}`);
  expect(theo, "a second student couldn't be added without the optional answers");
  await page.goto(`${BASE}/dashboard/tutors?student=${theo}`);
  await page.getByText("No trumpet tutors yet").waitFor();
  expect((await page.getByText("Maya R.").count()) === 0, "a clarinet tutor was offered to a trumpet student");
  await shot(page, "newcomer-09-no-tutor");
  const maya = await sql(`select id from profiles where email = 'e2e-tutor@tfac-e2e.test'`);
  await page.goto(`${BASE}/dashboard/tutors/${maya}?student=${theo}`);
  await page.getByText("Maya doesn’t teach Theo’s instrument.").waitFor();
  step("a trumpet student never sees a clarinet tutor as a match, and can’t book one");
  await tctx.close();
  await ctx.close();

  // ---- The admin's one-page view ----
  const { ctx: actx, page: admin } = await adminLogin(b);
  await admin.goto(`${BASE}/admin/program`);
  await admin.getByText("safe to screenshot").waitFor();
  const text = await admin.locator("main").innerText();
  for (const secret of ["Nia", "Theo", "Leo", "Maya", "Pat Parent", "Dana", "@"]) expect(!text.includes(secret), `the screenshot-safe page shows "${secret}"`);
  expect(/Signed/.test(text) && !/T\d\d:\d\d/.test(text), "the admin page shows raw values");
  await shot(admin, "newcomer-10-admin-program");
  await admin.getByRole("link", { name: "Show names" }).click();
  await admin.getByRole("link", { name: /Nia/ }).first().waitFor();
  expect((await admin.getByLabel("Family sign-up link").inputValue()).endsWith("/signup?role=family"), "wrong sign-up link");
  await admin.setViewportSize(PHONE);
  await admin.goto(`${BASE}/admin/program`);
  await fits(admin, "the admin page");
  await shot(admin, "newcomer-11-admin-program-phone");
  await actx.close();
  step("the admin sees everything on one page, names hidden until asked for");
  console.log("NEWCOMER E2E PASSED");
} finally {
  await b.close();
}
