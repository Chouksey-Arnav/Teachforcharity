// A sixth grader registers themselves on a phone; everything stays locked until their parent taps one button in the
// email; the student's screen moves on by itself; grade + instrument; then one matching question at a time on Home.
// Also: their own inbox can't be the "parent", opening the parent's link approves nothing, and a tutor can too.
import { BASE, browser, clearInbox, closeAskParent, codeIn, inbox, shot, sql, step, waitForEmail } from "./common.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
const stamp = Date.now();
const kidMail = `e2e-kid-${stamp}@tfac-e2e.test`;
const mom = `e2e-kid-mom-${stamp}@tfac-e2e.test`;
const fits = async (page, where) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} scrolls sideways at 375px`);
const kidId = `(select id from profiles where email = '${kidMail}')`;

try {
  await clearInbox();
  const ctx = await b.newContext(PHONE);
  const kid = await ctx.newPage();
  kid.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await closeAskParent(kid);

  // ---- The three buttons at the top ----
  await kid.goto(BASE);
  const bar = kid.getByRole("navigation", { name: "Register", exact: true });
  for (const who of ["student", "parent", "tutor"]) await bar.getByRole("link", { name: `Register as a ${who}` }).waitFor();
  await fits(kid, "home page");
  await shot(kid, "student-01-top-buttons", false);
  await bar.getByRole("link", { name: "Register as a student" }).click();
  await kid.waitForURL("**/signup?role=student");
  expect((await kid.getByLabel(/Password/).count()) === 0, "a password is asked for");
  expect((await kid.getByLabel(/grade/i).count()) === 0, "the grade is asked for before a parent approved");

  // ---- Mistakes are explained and nothing typed is lost ----
  await kid.getByLabel("Your first name").fill("Leo");
  await kid.getByLabel("Your email").fill(kidMail);
  await kid.getByLabel("Your parent or guardian’s name").fill("Dana Parent");
  await kid.getByLabel("Their email").fill(kidMail.replace("@", "+mom@"));
  await kid.getByRole("checkbox").check();
  await kid.getByRole("button", { name: "Continue" }).click();
  await kid.locator("#guardianEmail[aria-invalid=true]").waitFor();
  expect((await kid.getByLabel("Your first name").inputValue()) === "Leo", "typed name lost");
  expect((await inbox(kidMail)).length === 0, "a code went out for a self-approving sign-up");
  await kid.getByLabel("Their email").fill(mom);
  await fits(kid, "student sign-up");
  await shot(kid, "student-02-signup");
  await kid.getByRole("button", { name: "Continue" }).click();
  await kid.getByLabel("Verification code").fill(codeIn(await waitForEmail(kidMail, /is your .* code/)));
  await kid.waitForURL("**/onboarding", { timeout: 20000 });
  await kid.getByRole("heading", { name: /One yes to go/ }).waitFor();
  await kid.getByRole("status").getByText(mom).waitFor();
  await fits(kid, "waiting screen");
  await shot(kid, "student-03-waiting");
  step("student registers in one screen and a code; their own inbox can't be the parent");

  // ---- Locked until the parent says yes ----
  await kid.goto(`${BASE}/dashboard/tutors`);
  await kid.waitForURL("**/onboarding");
  expect((await sql(`select account_kind || '/' || coalesce(grade::text, 'none') || '/' || private.has_consent(s.id) from profiles p join students s on s.family_id = p.id where p.id = ${kidId}`)) === "student/none/false", "something was stored or unlocked before approval");

  const mail = await waitForEmail(mom, /asked you to approve/);
  const href = mail.html.match(/href="([^"]*\/guardian\/[0-9a-f]{64})"/)?.[1];
  expect(href, "no approve link in the parent's email");
  const parentCtx = await b.newContext(PHONE);
  const parent = await parentCtx.newPage();
  parent.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await parent.goto(href);
  const approve = parent.getByRole("button", { name: /I’m Leo’s parent, and I approve/ });
  await approve.waitFor();
  await parent.getByText("Approving as").waitFor();
  expect((await parent.getByRole("checkbox").count()) === 0 && (await parent.getByLabel("Your full name").count()) === 0, "the parent has something to fill in");
  await fits(parent, "parent page");
  await shot(parent, "student-04-parent");
  // Mail scanners open links: that must not approve anything.
  expect((await sql(`select private.has_consent(id) from students where family_id = ${kidId}`)) === "f", "opening the link approved it");
  await parentCtx.clearCookies();

  // The kid opening the link while signed in as themselves is turned away.
  const sneaky = await ctx.newPage();
  await sneaky.goto(href);
  await sneaky.getByRole("button", { name: /I’m Leo’s parent, and I approve/ }).click();
  await sneaky.getByRole("alert").first().waitFor().catch(() => {});
  await sneaky.waitForTimeout(1500);
  expect((await sql(`select private.has_consent(id) from students where family_id = ${kidId}`)) === "f", "a student approved their own account");
  await sneaky.close();
  step("nothing unlocks, opening the link approves nothing, and the student can't press the button for their parent");

  await approve.click();
  await parent.getByText(/Approved on/).waitFor();
  await parent.getByText(/That’s all we need from you/).waitFor();
  expect((await sql(`select method || '/' || guardian_name || '/' || (user_agent is not null) from consents c join students s on s.id = c.student_id where s.family_id = ${kidId}`)) === "one_tap/Dana Parent/true", "the approval wasn't recorded properly");
  await waitForEmail(mom, /Your approval for Leo/);
  await fits(parent, "approved page");
  await shot(parent, "student-05-parent-approved");
  await parent.getByLabel(/Best number to reach you/).fill("919-555-0100");
  await parent.getByRole("button", { name: "Save number" }).click();
  await parent.getByLabel(/Best number to reach you/).waitFor({ state: "detached" });
  step("parent approves with one tap; a copy is emailed; the phone number is optional");

  // ---- The student's screen moves on by itself ----
  await kid.getByRole("heading", { name: /What do you play/ }).waitFor({ timeout: 25000 });
  await kid.getByRole("button", { name: "Find my tutor" }).click();
  await kid.getByText("Choose your grade.").waitFor();
  await kid.getByRole("button", { name: "6th" }).click();
  await kid.getByPlaceholder(/Search or type an instrument/).fill("clar");
  await kid.getByRole("button", { name: "Clarinet", exact: true }).click();
  await kid.getByText("Beginner", { exact: true }).click();
  await kid.getByRole("checkbox", { name: /I have this instrument at home/ }).check();
  await fits(kid, "grade and instrument");
  await shot(kid, "student-06-instrument");
  await kid.getByRole("button", { name: "Find my tutor" }).click();
  await kid.waitForURL("**/dashboard/tutors**", { timeout: 20000 });
  step("approved: the student's page moves on by itself; grade and instrument on one screen");

  // ---- Matching gets better a tap at a time ----
  await kid.getByRole("heading", { name: "When are you usually free?" }).waitFor();
  await kid.getByRole("button", { name: "Weekdays after school" }).click();
  await fits(kid, "matches");
  await shot(kid, "student-07-question");
  await kid.getByRole("button", { name: "Save", exact: true }).click();
  await kid.getByRole("heading", { name: "What do you want to work on?" }).waitFor();
  await kid.getByRole("button", { name: "Skip", exact: true }).click();
  await kid.getByRole("heading", { name: "What kind of lesson suits you best?" }).waitFor();
  await kid.getByText("A clear plan every lesson").click();
  await kid.getByRole("heading", { name: "How do you learn something new?" }).waitFor();
  expect((await sql(`select cardinality(availability) || '/' || learning_style || '/' || cardinality(goals) from students where family_id = ${kidId}`)) === "5/structured/0", "answers not saved");
  step("one optional question at a time; each answer saves and the next appears");

  // ---- Signing in again: just a code ----
  await sql(`delete from email_code_sends where email = '${kidMail}'`);
  const again = await (await b.newContext(PHONE)).newPage();
  await again.goto(`${BASE}/login`);
  await again.getByLabel("Email").fill(kidMail);
  await clearInbox();
  await again.getByRole("button", { name: "Email me a code" }).click();
  const code = codeIn(await waitForEmail(kidMail, /is your .* code/));
  // Asking again within a minute goes on to the box: the code already sent still works.
  await again.goto(`${BASE}/login`);
  await again.getByLabel("Email").fill(kidMail);
  await again.getByRole("button", { name: "Email me a code" }).click();
  await again.getByLabel("Verification code").fill(code);
  await again.waitForURL("**/dashboard**", { timeout: 20000 });
  step("signs back in with an emailed code");

  // ---- An unknown address gets a code too, and goes on to register ----
  const stranger = `e2e-nobody-${stamp}@tfac-e2e.test`;
  const who = await (await b.newContext(PHONE)).newPage();
  await who.goto(`${BASE}/login`);
  await who.getByLabel("Email").fill(stranger);
  await who.getByRole("button", { name: "Email me a code" }).click();
  await who.getByLabel("Verification code").waitFor();
  await who.getByLabel("Verification code").fill(codeIn(await waitForEmail(stranger, /is your .* code/)));
  // A new student who tapped "Sign in" by mistake: who they are and their parent, then the same waiting room.
  await who.getByRole("link", { name: /Register as a student/ }).click();
  await who.getByLabel("Your first name").fill("Robin");
  await who.getByLabel("Your parent or guardian’s name").fill("Rae Parent");
  await who.getByLabel("Their email").fill(`e2e-nobody-parent-${stamp}@tfac-e2e.test`);
  await who.getByRole("checkbox").check();
  await who.getByRole("button", { name: "Create my account" }).click();
  await who.waitForURL("**/onboarding", { timeout: 20000 });
  expect((await sql(`select g.email from guardians g join profiles p on p.id = g.account_id where p.email = '${stranger}'`)) === `e2e-nobody-parent-${stamp}@tfac-e2e.test`, "the parent wasn't asked");
  step("a new student who used “Sign in” gets a code, then registers with no second code");
  console.log("STUDENT SIGN-UP E2E PASSED");
} finally {
  await b.close();
}
