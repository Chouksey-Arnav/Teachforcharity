// A tutor gets a student and both book: Home steps → Get a student → request → the student's own emailed link → yes →
// the family books, the tutor proposes, the family accepts. Then "not now", and notifications all the way to the device.
// Runs on its own: cleanup.sql + setup.sql first. The server also needs VAPID keys and
// NODE_OPTIONS="--require ./tests/e2e/push-relay.cjs".
import http from "node:http";
import { createRequire } from "node:module";
import { createECDH, randomBytes } from "node:crypto";
import { AxeBuilder } from "@axe-core/playwright";
import { BASE, browser, clearInbox, inbox, login, passwordSignIn, closeAskParent, PW, shot, sql, step, waitForEmail } from "./common.mjs";

const ece = createRequire(import.meta.url)("http_ece");
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const fits = async (page, where) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sideways scroll on ${where}`);
const accessible = async (page, where) => {
  await page.waitForTimeout(800); // after the entry animation: half-faded text reads as low contrast
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`);
  expect(!bad.length, `accessibility on ${where}: ${bad.join("; ")}`);
};
const FAMILY = "e2e-family@tfac-e2e.test";
const TUTOR = "e2e-tutor@tfac-e2e.test";
const PHONE = { width: 375, height: 800 };

await clearInbox();
await sql(`update public.app_settings set self_matching = false, tutor_requests = true;
do $$ declare fam uuid; tut uuid; tut2 uuid; clar uuid; flute uuid; tpt uuid; s uuid; r record; begin
  select id into clar from public.subjects where slug = 'clarinet';
  select id into flute from public.subjects where slug = 'flute';
  select id into tpt from public.subjects where slug = 'trumpet';
  select id into fam from public.profiles where email = '${FAMILY}';
  select id into tut from public.profiles where email = '${TUTOR}';
  select id into tut2 from public.profiles where email = 'e2e-tutor2@tfac-e2e.test';
  update public.profiles set onboarded_at = now(), account_kind = case when id = fam then 'parent' else account_kind end, terms_version = (select terms_version from public.app_settings), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (fam, tut, tut2);
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 3, grade = 11, school = 'Green Level High School', bio = 'I play clarinet in the school wind ensemble.', guardian_name = 'Priya', guardian_email = 'parent@tfac-e2e.test',
    guardian_approved_at = now(), guardian_approved_name = 'Priya', session_minutes = '{30,45}', meet_url = 'https://meet.google.com/abc-defg-hij', availability = '{mon_evening,tue_evening,thu_evening,sat_morning,sun_evening}' where user_id in (tut, tut2);
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (tut, clar, 'advanced', 6, 'school', '{beginner}'), (tut2, tpt, 'advanced', 6, 'school', '{beginner}');
  for r in select * from (values ('Leo', clar, true), ('Ava', clar, true), ('Nia', flute, true), ('Zed', clar, false)) v(name, subject, consent) loop
    insert into public.students (family_id, first_name, grade, availability) values (fam, r.name, 7, '{mon_evening,thu_evening}') returning id into s;
    insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s, r.subject, 'beginner', 1, true);
    if r.consent then insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone, ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
      values (fam, s, (select consent_version from public.app_settings), 'Pat Parent', 'Mother', '919-555-0100', true, true, true, true, true, true, 'Pat Parent'); end if;
  end loop;
end $$;`);
const linkIn = (mail) => mail.html.match(/href="([^"]*\/request\/[^"]+)"/)?.[1].replace(/&amp;/g, "&");
const pairs = async () => Number(await sql(`select count(*) from teacherships t join profiles p on p.id = t.family_id where p.email = '${FAMILY}' and t.status = 'active'`));

// ---- The stand-in push service, and a device registered with it ----
const keys = createECDH("prime256v1");
keys.generateKeys();
const auth = randomBytes(16);
const endpoint = "https://web.push.apple.com/e2e-device";
const device = { deliver: null, status: 201, got: [] };
const relay = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", async () => {
    res.writeHead(device.status).end();
    if (device.status !== 201) return;
    const text = ece.decrypt(Buffer.concat(parts), { version: "aes128gcm", privateKey: keys, authSecret: auth.toString("base64url") }).toString();
    device.got.push(JSON.parse(text));
    await device.deliver?.(text);
  });
});
await new Promise((r) => relay.listen(9099, "127.0.0.1", r));

const b = await browser();
let n = 0;
try {
  // ---- The tutor's Home: every step opens its page ----
  const { page: tut } = await login(b, TUTOR, PHONE);
  await tut.goto(`${BASE}/dashboard`);
  await fits(tut, "tutor home");
  await accessible(tut, "tutor home");
  await shot(tut, "request-01-tutor-home");
  await tut.locator("#next-step summary").click();
  await tut.getByRole("listitem").getByRole("link", { name: /First lesson/ }).click();
  await tut.waitForURL("**/dashboard/lessons");
  await tut.goto(`${BASE}/dashboard`);
  await tut.locator("#next-step").getByRole("link", { name: "See students" }).click();
  await tut.waitForURL("**/dashboard/find-students");
  step("the tutor's Home steps are links: First lesson and Get a student open their pages");

  // ---- Get a student ----
  const card = (page, name) => page.locator("article", { hasText: name });
  await card(tut, "Leo").waitFor();
  await card(tut, "Ava").waitFor();
  expect((await card(tut, "Nia").count()) === 0, "a flute student under the clarinet tutor's instruments");
  expect((await card(tut, "Zed").count()) === 0, "a student without a parent's approval is listed");
  expect((await tut.locator("main").getByText(/score|% match|great fit/i).count()) === 0, "match scores still show");
  await fits(tut, "Get a student");
  await accessible(tut, "Get a student");
  await shot(tut, "request-02-your-instruments");
  await tut.getByRole("link", { name: /^All students/ }).click();
  await card(tut, "Nia").getByText("isn’t on your profile").waitFor();
  expect((await card(tut, "Nia").getByRole("button").count()) === 0, "can request a student whose instrument they don't teach");
  expect((await card(tut, "Zed").count()) === 0, "a student without a parent's approval is under All students");
  await shot(tut, "request-03-all");
  await tut.getByLabel("Search students").fill("flute");
  await tut.getByRole("button", { name: "Search" }).click();
  await card(tut, "Leo").waitFor({ state: "detached" });
  await card(tut, "Nia").waitFor();
  const { page: tut2 } = await login(b, "e2e-tutor2@tfac-e2e.test");
  await tut2.goto(`${BASE}/dashboard/find-students`);
  await tut2.getByText("Nobody who plays Trumpet is looking yet").waitFor();
  await card(tut2, "Leo").waitFor();
  await shot(tut2, "request-04-nobody-on-my-instrument");
  step("students on the tutor's instrument first, All students beside it, and All students when there's nobody on theirs");

  // ---- Asking ----
  await tut.goto(`${BASE}/dashboard/find-students`);
  await card(tut, "Leo").getByRole("button", { name: "Request Leo" }).click();
  await card(tut, "Leo").getByLabel("Note to Leo").fill("Call me at 919-555-0123");
  await card(tut, "Leo").getByRole("button", { name: "Send request" }).click();
  await card(tut, "Leo").getByText(/can’t include/).waitFor();
  await card(tut, "Leo").getByLabel("Note to Leo").fill("Hi Leo, I would love to help you with band music!");
  await card(tut, "Leo").getByRole("button", { name: "Send request" }).dblclick();
  await card(tut, "Leo").getByText(/Requested\. We emailed/).waitFor();
  await card(tut, "Ava").getByRole("button", { name: "Request Ava" }).click();
  await card(tut, "Ava").getByRole("button", { name: "Send request" }).click();
  await card(tut, "Ava").getByText(/Requested\. We emailed/).waitFor();
  await fits(tut, "requested cards");
  await accessible(tut, "requested cards");
  await shot(tut, "request-05-requested");
  const mail = await waitForEmail(FAMILY, /Maya R\. would like to teach Leo Clarinet/);
  await waitForEmail(FAMILY, /Maya R\. would like to teach Ava Clarinet/);
  expect((await inbox(FAMILY)).filter((m) => /teach Leo/.test(m.subject)).length === 1, "a double tap emailed twice");
  expect((await pairs()) === 0, "asking alone made a pair");
  step("a request emails the student once, contact details are refused, and nothing is set up yet");

  // ---- The student's own link, on a phone that isn't signed in ----
  const link = linkIn(mail);
  expect(link?.startsWith(`${BASE}/request/`), `no request link in the email: ${link}`);
  const phone = await (await b.newContext({ viewport: PHONE })).newPage();
  phone.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await closeAskParent(phone);
  for (let i = 0; i < 2; i++) await phone.goto(link);
  await phone.getByRole("heading", { name: /Maya R\. would like to teach Leo/ }).waitFor();
  await phone.getByText("love to help you with band music").waitFor();
  expect((await pairs()) === 0, "opening the link answered it");
  await fits(phone, "the request page");
  await accessible(phone, "the request page");
  await shot(phone, "request-06-link");
  const bad = await (await b.newContext()).newPage();
  await bad.goto(link.slice(0, -3) + "abc");
  await bad.getByRole("heading", { name: "This link doesn’t work" }).waitFor();
  await phone.getByRole("button", { name: "Yes, learn with Maya R." }).dblclick();
  await phone.getByText("You’re all set").waitFor();
  expect((await pairs()) === 1, "yes didn't make exactly one pair");
  await phone.goto(link);
  await phone.getByText("You’re all set").waitFor();
  await fits(phone, "the yes page");
  await accessible(phone, "the yes page");
  await shot(phone, "request-07-yes");
  await waitForEmail(TUTOR, /new student/i);
  step("the link works with no sign-in, opening it answers nothing, a changed link is refused, and yes pairs them once");

  // ---- The family books ----
  await phone.getByRole("link", { name: "Pick a first lesson time" }).click();
  await phone.waitForURL("**/login**");
  await passwordSignIn(phone, FAMILY, PW);
  await phone.waitForURL("**/dashboard/tutors/*student=*");
  const times = phone.getByRole("radiogroup", { name: /^Start times/ });
  await times.getByRole("radio").first().click();
  await fits(phone, "booking");
  await shot(phone, "request-08-book");
  await phone.locator("form").getByRole("button", { name: /^(Book it|Send request to Maya)/ }).first().dblclick();
  await phone.getByRole("heading", { name: /booked|Request sent/ }).waitFor();
  await shot(phone, "request-09-booked");
  expect((await sql(`select count(*) from sessions s join profiles p on p.id = s.family_id where p.email = '${FAMILY}'`)) === "1", "a double tap booked twice");
  if ((await sql(`select status from sessions s join profiles p on p.id = s.family_id where p.email = '${FAMILY}'`)) === "pending") {
    await tut.goto(`${BASE}/dashboard/lessons?tab=action`);
    await tut.locator("article", { hasText: "Leo" }).getByRole("button", { name: "Confirm" }).click();
    await tut.getByText("Booked!").waitFor();
  }
  expect((await sql(`select status from sessions s join profiles p on p.id = s.family_id where p.email = '${FAMILY}'`)) === "scheduled", "the first lesson isn't booked");
  step("after signing in they land on the booking page, and a double tap books one lesson");

  // ---- The tutor proposes, the family accepts ----
  await tut.goto(`${BASE}/dashboard/my-students`);
  await tut.getByRole("link", { name: "Get a new student" }).waitFor();
  await tut.getByRole("button", { name: "Propose a time" }).click();
  await tut.getByRole("radiogroup", { name: /^Start times/ }).getByRole("radio").first().click();
  await tut.getByLabel(/follow the lesson rules/).check();
  await shot(tut, "request-10-propose");
  await tut.getByRole("button", { name: "Send proposal" }).click();
  await waitForEmail(FAMILY, /Maya R\. proposed/);
  await phone.goto(`${BASE}/dashboard/lessons?tab=action`);
  await phone.locator("article", { hasText: "suggested this time" }).getByRole("button", { name: "Confirm" }).click();
  await phone.getByText("Booked!").waitFor();
  expect((await sql(`select count(*) from sessions s join profiles p on p.id = s.family_id where p.email = '${FAMILY}' and s.status = 'scheduled'`)) === "2", "the proposal isn't booked");
  step("the tutor proposes a second time and the family accepts it");

  // ---- Not now, from Home ----
  await phone.goto(`${BASE}/dashboard`);
  const ask = phone.locator("#requests article", { hasText: "Ava" });
  await ask.waitFor();
  await fits(phone, "family home with a request");
  await accessible(phone, "family home with a request");
  await shot(phone, "request-11-family-home");
  await ask.getByRole("button", { name: "Not now" }).click();
  await ask.waitFor({ state: "detached" });
  await phone.goto(linkIn((await inbox(FAMILY)).find((m) => /teach Ava/.test(m.subject))));
  await phone.getByText("You said not now").waitFor();
  await tut.goto(`${BASE}/dashboard/find-students`);
  await card(tut, "Ava").getByText("Ava said not right now.").waitFor();
  await card(tut, "Leo").getByRole("link", { name: /Your student/ }).waitFor();
  expect((await pairs()) === 1, "not now made a pair");
  step("not now closes the request on Home, on the link and for the tutor");

  // ---- Notifications: app → push service → service worker → on screen → back to the page ----
  const ctx = await b.newContext({ viewport: PHONE });
  await ctx.grantPermissions(["notifications"], { origin: BASE });
  // Only the browser's sign-up with its push service is stood in for; the rest is real.
  await ctx.addInitScript(
    ({ endpoint, p256dh, auth }) => {
      let on = localStorage.getItem("e2e-push") === "1";
      const sub = { endpoint, options: {}, toJSON: () => ({ endpoint, keys: { p256dh, auth } }), unsubscribe: async () => ((on = false), localStorage.removeItem("e2e-push"), true) };
      PushManager.prototype.getSubscription = async () => (on ? sub : null);
      PushManager.prototype.subscribe = async () => ((on = true), localStorage.setItem("e2e-push", "1"), sub);
    },
    { endpoint, p256dh: keys.getPublicKey("base64url"), auth: auth.toString("base64url") },
  );
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await page.goto(`${BASE}/login`);
  await passwordSignIn(page, TUTOR, PW);
  await page.waitForURL("**/dashboard");
  const cdp = await ctx.newCDPSession(page);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => (registrationId = e.registrations.find((r) => !r.isDeleted)?.registrationId ?? registrationId));
  await cdp.send("ServiceWorker.enable");
  device.deliver = (data) => cdp.send("ServiceWorker.deliverPushMessage", { origin: BASE, registrationId, data });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title));

  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await page.getByRole("button", { name: "Send a test" }).click();
  await page.getByText("Did you see it pop up?").waitFor();
  expect((await shown()).includes("Test notification"), "the page asks if they saw it but no notification is showing");
  await fits(page, "home with notifications");
  await accessible(page, "home with notifications");
  await shot(page, "request-12-notifications");
  for (let i = 0; i < 4; i++) {
    const before = device.got.length;
    await page.getByRole("button", { name: "Send a test" }).click();
    await page.getByRole("button", { name: "Checking this device…" }).waitFor();
    await page.getByText("Did you see it pop up?").waitFor();
    expect(device.got.length === before + 1, "a test wasn't sent exactly once");
  }
  expect((await sql(`select last_sent_at is not null from push_subscriptions where endpoint = '${endpoint}'`)) === "t", "the send wasn't recorded");
  // Only the person can say whether it popped up.
  await page.getByRole("button", { name: "No, nothing showed" }).click();
  await page.getByText("your device is hiding it").waitFor();
  await fits(page, "the steps for a device that hides notifications");
  await accessible(page, "the steps for a device that hides notifications");
  await shot(page, "request-13-notifications-hidden");
  await page.getByRole("button", { name: "Test again in a few seconds" }).click();
  await page.getByText(/Click on another app/).waitFor();
  await page.getByText("Did you see it pop up?").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Yes, I saw it" }).click();
  await page.getByText("Great, notifications work on this device.").waitFor();
  step("Send a test on Home works five times out of five, and only says so once the device showed it");

  // A real event: the family writes, the tutor's device buzzes.
  const thread = await sql(`select t.id from threads t join profiles p on p.id = t.tutor_id where p.email = '${TUTOR}'`);
  const before = device.got.length;
  await sql(`select private.enqueue_email('${TUTOR}', 'Maya', 'match_made', jsonb_build_object('role','tutor','by','request','student_name','Leo','subject','Clarinet','thread_id','${thread}'), 'e2e-push-event')`);
  const cron = await fetch(`${BASE}/api/cron/email`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(cron.ok, `email worker: ${cron.status}`);
  for (let i = 0; i < 40 && device.got.length === before; i++) await page.waitForTimeout(250);
  expect(device.got.at(-1)?.title === "You have a new student: Leo", `no notification for a real event: ${JSON.stringify(device.got.at(-1))}`);
  await page.getByRole("status").getByRole("link", { name: /You have a new student: Leo/ }).waitFor();
  await page.getByRole("button", { name: "Dismiss" }).click();
  step("a real event reaches the device too, and shows on the open page");

  // Sent but never arrives: it must not claim success.
  const deliver = device.deliver;
  device.deliver = null;
  await page.getByRole("button", { name: "Send a test" }).click();
  await page.getByText(/never reached this device/).waitFor({ timeout: 40000 });
  device.deliver = deliver;
  await page.getByRole("button", { name: "Send a test" }).click();
  await page.getByText("Did you see it pop up?").waitFor();
  step("a test that never arrives says so, and the next one works");
  console.log("TUTOR REQUEST E2E PASSED");
} catch (e) {
  // What everyone was looking at when it broke.
  for (const c of b.contexts()) for (const p of c.pages()) await shot(p, `request-failed-${++n}`).catch(() => {});
  throw e;
} finally {
  await b.close();
  relay.close();
}
