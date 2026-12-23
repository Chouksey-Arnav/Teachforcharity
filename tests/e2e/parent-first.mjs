// A middle schooler who doesn't know their parent's email texts them a link; the parent opens the invitation page,
// signs up with a code, adds the student and approves with one tap; lessons unlock at once.
import { BASE, browser, clearInbox, shot, step, waitForEmail } from "./common.mjs";
import { parentOnboards, parentSignsUp, studentTextsParent } from "./flows.mjs";

const b = await browser();
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const mom = `e2e-pf-mom-${Date.now()}@tfac-e2e.test`;
try {
  await clearInbox();
  const href = await studentTextsParent(b, "Leo");
  expect(/\/invite\/[0-9a-f]{64}$/.test(href), "no invitation link");
  step("student gets a link to text a parent (no account)");

  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await page.goto(href);
  await page.getByText("Will you say yes?").waitFor();
  await shot(page, "pf-01-invitation-page");
  // Phone width: no sideways scrolling.
  const phone = await (await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })).newPage();
  await phone.goto(href);
  await phone.getByText("Will you say yes?").waitFor();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "invitation page scrolls sideways at 375px");
  await phone.context().close();

  await parentSignsUp(page, href, { first: "Leo", name: "Dana Parent", email: mom });
  step("parent signs up from the invitation with a code, no password");
  expect((await page.getByLabel("Student’s first name").inputValue()) === "Leo", "child’s name not pre-filled from the invitation");
  await parentOnboards(page);
  step("parent adds the student and approves with one tap, without giving a phone number");

  const receipt = await waitForEmail(mom, /Your approval for Leo/);
  expect(!/will call you|Reachable at/i.test(receipt.text), "receipt promises a call or shows an empty phone row");
  await page.goto(`${BASE}/dashboard/students`);
  await page.getByText(/by Dana Parent/).waitFor();
  await shot(page, "pf-02-approved");
  step("approval is active straight away and a copy is emailed");
  await ctx.close();
  console.log("PARENT-FIRST E2E PASSED");
} finally {
  await b.close();
}
