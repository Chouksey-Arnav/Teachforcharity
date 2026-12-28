// Accessibility scan (axe-core) of the main pages, as a visitor, a family and a tutor.
// Run after journey.mjs. Fails on serious or critical WCAG 2.1 A/AA issues.
//   npm i --no-save playwright @axe-core/playwright
import { AxeBuilder } from "@axe-core/playwright";
import { BASE, adminLogin, browser, login, sql, step } from "./common.mjs";

const b = await browser();
const problems = [];
async function scan(page, path) {
  await page.goto(BASE + path);
  await page.waitForLoadState("networkidle");
  // Text that is still fading in is measured paler than it is.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  for (const v of r.violations.filter((v) => v.impact === "serious" || v.impact === "critical"))
    problems.push(`${path}: [${v.impact}] ${v.id} — ${v.help} (${v.nodes.length}×: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")})`);
}
try {
  const visitor = await (await b.newContext()).newPage();
  for (const path of ["/", "/how-it-works", "/safety", "/volunteer", "/cause", "/legal/privacy", "/login", "/signup", "/signup?role=family", "/signup?role=student", "/signup?role=tutor", "/admin/login", "/verify/aaaaaaaaaa"])
    await scan(visitor, path);
  // A parent's invitation page (made the way the sign-up form makes it) and an expired one.
  const invitee = `e2e-a11y-${Date.now()}@tfac-e2e.test`;
  await sql(`select public.request_parent_invite('Leo', '${invitee}', null, 'Please say yes, I want to learn trumpet!')`);
  const inviteToken = await sql(`select payload->>'token' from email_outbox where template = 'parent_invite' and to_email = '${invitee}' order by id desc limit 1`);
  for (const path of [`/invite/${inviteToken}`, `/invite/${"0".repeat(64)}`]) await scan(visitor, path);
  step("public pages scanned");
  const mom = await sql(`select email from profiles where email like 'e2e-journey-mom-%' order by created_at desc limit 1`);
  const maya = await sql(`select id from profiles where email = 'e2e-tutor@tfac-e2e.test'`);
  const thread = await sql(`select t.id from threads t join profiles p on p.id = t.family_id where p.email = '${mom}' order by t.created_at limit 1`);
  for (const [who, paths] of [
    [mom, ["/dashboard", "/dashboard/tutors", "/dashboard/tutors?view=all", `/dashboard/tutors/${maya}`, `/dashboard/messages/${thread}`, "/dashboard/lessons", "/dashboard/students", "/dashboard/messages", "/dashboard/profile", "/dashboard/updates", "/dashboard/report"]],
    ["e2e-tutor@tfac-e2e.test", ["/dashboard", "/dashboard/find-students", "/dashboard/lessons?tab=history", "/dashboard/hours", "/dashboard/profile", "/dashboard/updates"]],
  ]) {
    const { ctx, page } = await login(b, who);
    for (const path of paths) await scan(page, path);
    await ctx.close();
  }
  step("family and tutor pages scanned");
  // The short sign-up (stopped at each screen) and the admin's one-page view.
  await sql(`update profiles set onboarded_at = null where email = 'e2e-family@tfac-e2e.test'`);
  const { ctx: nctx, page: newbie } = await login(b, "e2e-family@tfac-e2e.test");
  await newbie.waitForURL("**/onboarding");
  await scan(newbie, "/onboarding");
  await nctx.close();
  const { ctx: actx, page: admin } = await adminLogin(b);
  for (const path of ["/admin", "/admin/program", "/admin/people", "/admin/match", "/admin/settings"]) await scan(admin, path);
  await actx.close();
  step("sign-up and admin overview scanned");
  if (problems.length) {
    console.log(problems.join("\n"));
    throw new Error(`${problems.length} serious accessibility issue(s)`);
  }
  console.log("A11Y SCAN PASSED");
} finally {
  await b.close();
}
