// Reusable user journeys for the browser tests.
import { BASE, PW, codeIn, expect, login, shot, sql, waitForEmail } from "./common.mjs";

/** Walks a tutor account (already created by setup.sql) through onboarding. */
export async function tutorOnboard(b, email, { instrumentQuery, instrumentName, levels, school, meet, guardian, name, shots = false, ownAlias }) {
  const { ctx, page } = await login(b, email);
  await page.waitForURL("**/onboarding");
  await page.getByRole("button", { name: "11th" }).click();
  await page.getByLabel("High school").fill(school);
  // Asked only when sign-up couldn't record it (setup.sql accounts skip the sign-up page).
  const terms = page.getByRole("checkbox", { name: /I agree to the/ });
  if (await terms.count()) await terms.check();
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByPlaceholder(/Search or type an instrument/).fill(instrumentQuery);
  await page.getByRole("button", { name: instrumentName, exact: true }).click();
  await page.getByLabel("Years playing").selectOption("5");
  await page.getByLabel("Highest ensemble you’ve made").selectOption("all_district");
  await page.getByText("Strong", { exact: true }).click();
  for (const l of levels) await page.getByRole("button", { name: l, exact: true }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByLabel("Parent or guardian’s name").fill(guardian.name);
  if (ownAlias) {
    await page.getByLabel("Their email").fill(ownAlias);
    await page.getByRole("button", { name: /Agree & ask my parent/ }).click();
    await page.getByText(/must be different from your own/).waitFor();
  }
  await page.getByLabel("Their email").fill(guardian.email);
  if (shots) await shot(page, "tutor-agreement");
  await page.getByRole("button", { name: /Agree & ask my parent/ }).click();
  try {
    await page.getByText("You’re all signed up!").waitFor({ timeout: 20000 });
  } catch (e) {
    await shot(page, `tutor-onboard-failed-${email.split("@")[0]}`);
    throw e;
  }
  if (shots) await shot(page, "tutor-done", false);

  // Finish setup right on Home: free times in one tap, then the Meet link takes its place.
  await page.goto(`${BASE}/dashboard`);
  const next = page.locator("#next-step");
  await next.getByRole("heading", { name: "Add the times you’re free" }).waitFor();
  await next.getByRole("button", { name: "Weekday evenings" }).click();
  await next.getByRole("button", { name: "Save my times" }).click();
  await next.getByRole("heading", { name: "Add your Google Meet link" }).waitFor();
  await page.goto(`${BASE}/dashboard/messages`);
  await page.getByRole("link", { name: /Do this next: Add your Google Meet link/ }).click();
  // Google's share button copies a whole sentence, not just the link.
  await next.getByLabel("Meet link").fill(`To join the video meeting, click this link: ${meet}`);
  await next.getByRole("button", { name: "Save my link" }).click();
  await next.getByRole("heading", { name: "Add your Google Meet link" }).waitFor({ state: "hidden" });
  await page.goto(`${BASE}/dashboard/profile`);
  const card = (id) => page.locator(id);
  await card("#free-times").getByRole("button", { name: /Saturday morning/ }).click();
  await card("#free-times").getByRole("button", { name: /Save/ }).click();
  await card("#free-times").getByText("Saved").waitFor();
  await card("#teaching").getByRole("button", { name: "Strong fundamentals" }).click();
  await card("#teaching").getByRole("button", { name: "Audition prep" }).click();
  await card("#teaching").getByText("I like a clear plan and routine each lesson").click();
  await card("#teaching").getByText("Mostly by demonstrating on my instrument").click();
  await card("#teaching").getByRole("button", { name: "3", exact: true }).click();
  await card("#teaching").getByRole("button", { name: /Save/ }).click();
  await card("#teaching").getByText("Saved").waitFor();
  expect((await card("#meet").getByLabel("Meet link").inputValue()).endsWith(meet.split("/").pop()), "the Meet link saved on Home isn't in Profile");
  await ctx.close();
}

/** The tutor's parent approves from the emailed link. */
export async function tutorParentApproves(b, guardian, tutorFirst) {
  const mail = await waitForEmail(guardian.email, new RegExp(`${tutorFirst} needs your OK`));
  const href = mail.html.match(/href="([^"]*\/guardian\/tutor\/[0-9a-f]{64})"/)?.[1];
  if (!href) throw new Error("no approval link in the tutor's parent email");
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(href);
  await page.getByRole("heading", { name: `${tutorFirst} wants to volunteer` }).waitFor();
  await page.getByRole("button", { name: `I’m ${tutorFirst}’s parent, and I approve` }).click();
  await page.getByRole("heading", { name: `${tutorFirst} is approved to volunteer` }).waitFor();
  return { ctx, page, href };
}

/** A student who doesn't know their parent's email gets a link to text them. Returns the link. */
export async function studentTextsParent(b, first) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const kid = await ctx.newPage();
  await kid.goto(`${BASE}/signup?role=student`);
  await kid.getByLabel("Your first name").fill(first);
  await kid.getByRole("button", { name: /Get a link to text them/ }).click();
  await kid.getByRole("button", { name: "Get my link" }).click();
  const url = await kid.getByLabel("Your invitation link").inputValue();
  await ctx.close();
  return url;
}

/** A parent makes an account from the invitation page: name, email, one box, a code. */
export async function parentSignsUp(page, href, { first, name, email }) {
  await page.goto(href);
  await page.getByRole("link", { name: `Approve ${first}` }).first().click();
  await page.waitForURL("**/signup?**");
  await page.getByText(`${first} asked you to sign them up`).waitFor();
  await page.getByLabel(/Your full name/).fill(name);
  await page.getByLabel("Your email").fill(email);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Verification code").fill(codeIn(await waitForEmail(email, /is your .* code/)));
  await page.waitForURL("**/onboarding", { timeout: 20000 });
  // The rest of the suite signs in with the shared test password.
  await sql(`update auth.users set encrypted_password = extensions.crypt('${PW}', extensions.gen_salt('bf')) where email = '${email}'`);
}

/** The parent's three screens: the student, the instrument, one tap. */
export async function parentOnboards(page, { phone } = {}) {
  await page.getByRole("button", { name: "7th" }).click();
  await page.getByLabel(/One sentence about/).fill("Shy at first, loves movie music.");
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByPlaceholder(/Search or type an instrument/).fill("clarinet");
  await page.getByRole("button", { name: "Clarinet", exact: true }).click();
  await page.getByText("Developing", { exact: true }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByText(/Lessons need an instrument at home/).waitFor();
  await page.getByRole("checkbox", { name: /have this instrument at home/ }).check();
  await page.getByRole("button", { name: /Continue/ }).click();
  if (phone) await page.getByLabel(/Best number to reach you/).fill(phone);
  await page.getByRole("button", { name: "I approve" }).click();
  await page.waitForURL("**/dashboard/**", { timeout: 20000 });
}

export const BASE_URL = BASE;
