// The admin writes to one person at a time: a tutor and a parent who haven't finished signing up (they answer
// on the sign-up page, live), a student, and parents without an account, by email, which the child never sees.
// Runs on its own: cleanup.sql + setup.sql first, and the server set up as for admin-signin.mjs.
import { adminLogin, BASE, browser, clearInbox, login, shot, sql, step, waitForEmail } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const noSideScroll = async (page, where) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll on ${where}`);
const PHONE = { width: 375, height: 800 };

await sql(`do $$ declare kid uuid := gen_random_uuid(); s uuid; begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
    select instance_id, kid, aud, role, 'e2e-kid@tfac-e2e.test', encrypted_password, now(), raw_app_meta_data, '{"role":"family","full_name":"Kit Kid"}', now(), now(), '', '', '', '' from auth.users where email = 'e2e-family@tfac-e2e.test';
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), kid, jsonb_build_object('sub', kid::text, 'email', 'e2e-kid@tfac-e2e.test', 'email_verified', true), 'email', kid::text, now(), now(), now());
  update public.profiles set account_kind = 'student', onboarded_at = now(), terms_version = (select terms_version from public.app_settings), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id = kid;
  update public.profiles set account_kind = 'parent' where email = 'e2e-family@tfac-e2e.test';
  update public.tutor_profiles set guardian_name = 'Priya Rodriguez', guardian_email = 'tutor-parent@tfac-e2e.test' where user_id = (select id from public.profiles where email = 'e2e-tutor@tfac-e2e.test');
  insert into public.students (family_id, first_name, grade) values (kid, 'Kit', 7) returning id into s;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at) values (s, kid, 'Kim Kidparent', 'kid-parent@tfac-e2e.test', repeat('ab', 32), now() + interval '20 days');
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone, ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
    values (kid, s, (select consent_version from public.app_settings), 'Kim Kidparent', 'Mother', '919-555-0100', true, true, true, true, true, true, 'Kim Kidparent');
end $$;`);
await clearInbox();

const b = await browser();
try {
  const { page } = await adminLogin(b);
  const write = async (label, text) => {
    await page.goto(`${BASE}/admin/communications`);
    await page.getByLabel("To", { exact: true }).selectOption({ label });
    await page.getByRole("textbox", { name: "Message" }).fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page.getByText("Sent.", { exact: true }).waitFor();
  };

  // 1. A tutor who hasn't finished signing up.
  await write("Maya Rodriguez", "Please finish signing up, Maya.");
  const mail = await waitForEmail("e2e-tutor@tfac-e2e.test", /New message from/);
  expect(!mail.text.includes("Please finish"), "the message is quoted in the tutor's email");
  await waitForEmail("tutor-parent@tfac-e2e.test", /copy of our message to Maya/);
  const link = new URL(mail.text.match(/https?:\/\/\S+\/dashboard\/messages\/staff\/[0-9a-f-]{36}/)[0]).pathname;
  const { page: tut } = await login(b, "e2e-tutor@tfac-e2e.test", PHONE);
  await tut.goto(`${BASE}${link}`);
  await tut.waitForURL((u) => u.pathname === "/onboarding");
  await tut.getByRole("log").getByText("Please finish signing up, Maya.").waitFor();
  await page.goto(`${BASE}/admin/communications`);
  await page.waitForTimeout(1500); // let the console's live channel join
  await tut.getByLabel("Reply to Teach for a Cause").fill("Call me at 919-555-0133");
  await tut.getByRole("button", { name: "Send reply" }).click();
  await tut.getByText(/Not sent\. For everyone/).waitFor();
  await tut.getByLabel("Reply to Teach for a Cause").fill("Doing it tonight!");
  await tut.getByRole("button", { name: "Send reply" }).click();
  await tut.getByRole("log").getByText("Doing it tonight!").waitFor();
  await noSideScroll(tut, "sign-up page with a message");
  await shot(tut, "messages-01-tutor-signup");
  const alert = await waitForEmail("e2e-admin@tfac-e2e.test", /^Maya \(tutor\) answered your message$/);
  expect(!alert.text.includes("Doing it tonight"), "the answer is quoted in the admin's alert");
  const thread = await sql("select t.id from public.admin_communication_threads t join public.profiles p on p.id = t.family_id where p.email = 'e2e-tutor@tfac-e2e.test' and not t.to_guardian");
  expect(alert.text.includes(`/admin/communications/${thread}`), "the admin's alert doesn't open the conversation");
  await page.getByRole("link", { name: /Maya Rodriguez.*New.*Doing it tonight!/ }).waitFor({ timeout: 10000 });
  await shot(page, "messages-02-admin-live");
  await page.getByRole("link", { name: /Maya Rodriguez.*Doing it tonight!/ }).click();
  await page.locator("ol").getByText("Doing it tonight!").waitFor();
  await page.getByRole("textbox", { name: "Reply" }).fill("Thank you!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.locator("ol").getByText("Thank you!").waitFor();
  await tut.getByRole("log").getByText("Thank you!").waitFor({ timeout: 10000 });
  step("a tutor still signing up reads the message, answers, and both sides see each other live");

  // 2. A parent whose child isn't approved.
  await write("Pat Parent", "Can I help you finish, Pat?");
  const { page: fam } = await login(b, "e2e-family@tfac-e2e.test", PHONE);
  await fam.goto(`${BASE}/dashboard`);
  await fam.getByRole("log").getByText("Can I help you finish, Pat?").waitFor();
  await fam.getByLabel("Reply to Teach for a Cause").fill("Yes please.");
  await fam.getByRole("button", { name: "Send reply" }).click();
  await fam.getByRole("log").getByText("Yes please.").waitFor();
  step("a parent still signing up can be written to, and answers");

  // 3. A student, then parents by email.
  await write("Kit Kid", "Hi Kit!").catch(async () => write("Kit", "Hi Kit!"));
  await write("Priya Rodriguez (Maya Rodriguez’s parent)", "Private note about Maya.");
  await write("Kim Kidparent (Kit’s parent)", "Private note about Kit.");
  for (const [to, text] of [["tutor-parent@tfac-e2e.test", "Private note about Maya."], ["kid-parent@tfac-e2e.test", "Private note about Kit."]]) {
    const m = await waitForEmail(to, /^A message from Teach for a Cause/);
    expect(m.text.includes(text) && m.text.includes("/contact"), `the email to ${to} misses the message or a way to answer`);
  }
  const { page: kid } = await login(b, "e2e-kid@tfac-e2e.test", PHONE);
  await kid.goto(`${BASE}/dashboard`);
  await kid.getByRole("link", { name: /Messages.*1/ }).first().waitFor();
  await kid.goto(`${BASE}/dashboard/updates`);
  await kid.getByText("Teach for a Cause sent you a message").first().waitFor();
  await shot(kid, "messages-03-student-updates");
  await kid.goto(`${BASE}/dashboard/messages`);
  await kid.getByText("Hi Kit!").first().waitFor();
  expect((await kid.getByText("Private note").count()) === 0, "the student sees the note to their parent");
  await tut.goto(`${BASE}/onboarding`);
  await tut.getByRole("log").getByText("Thank you!").waitFor();
  expect((await tut.getByText("Private note").count()) === 0, "the tutor sees the note to their parent");
  const hidden = await sql("select string_agg(id::text, ',') from public.admin_communication_threads where to_guardian");
  for (const id of hidden.split(",")) {
    const r = await kid.goto(`${BASE}/dashboard/messages/staff/${id}`);
    expect(r.status() === 404 || (await kid.getByText("Private note").count()) === 0, "the parent's conversation opens for the student");
    expect((await kid.getByText("Private note").count()) === 0, "the parent's conversation shows to the student");
  }
  step("a student reads theirs; parents without an account get the text by email and the child never sees it");

  // 4. The console, wide and on a phone.
  await page.goto(`${BASE}/admin/communications`);
  await page.getByText("Kit’s parent, by email").waitFor();
  await shot(page, "messages-04-admin");
  await page.getByRole("link", { name: /Kim Kidparent/ }).click();
  await page.getByText("kid-parent@tfac-e2e.test").waitFor();
  await shot(page, "messages-05-parent-thread");
  const tutorId = await sql("select id from public.profiles where email = 'e2e-tutor@tfac-e2e.test'");
  await page.goto(`${BASE}/admin/people/${tutorId}`);
  await page.getByRole("link", { name: "Message parent" }).click();
  await page.waitForURL("**/admin/communications?to=tutor_parent:*");
  expect((await page.getByLabel("To", { exact: true }).inputValue()) === `tutor_parent:${tutorId}`, "Message parent doesn't pick the parent");
  await page.setViewportSize(PHONE);
  await page.goto(`${BASE}/admin/communications`);
  await page.getByText("Kit’s parent, by email").waitFor();
  await noSideScroll(page, "admin messages");
  await shot(page, "messages-06-admin-phone");
  step("the console says who each conversation is with, and fits a phone");
} finally {
  await b.close();
}
