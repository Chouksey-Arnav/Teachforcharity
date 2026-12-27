// Bots that make the site email strangers, and people who must not be mistaken for them.
// Local stack + Mailpit. Every address is e2e-bots-*@tfac-e2e.test.
import { BASE, browser, clearInbox, codeIn, inbox, sql, step, waitForEmail } from "./common.mjs";

const b = await browser();
const run = Date.now();
const at = (who) => `e2e-bots-${who}-${run}@tfac-e2e.test`;
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const failures = [];
const check = async (name, fn) => {
  try {
    await fn();
    step(name);
  } catch (e) {
    failures.push(name);
    console.log("✗", name, "—", e.message.split("\n")[0]);
  }
};
const sends = (email) => sql(`select count(*) from public.email_code_sends where email = '${email}'`);
/** No code was made, and nothing reached the inbox. */
const nothingSent = async (email) => {
  await new Promise((r) => setTimeout(r, 1500));
  expect((await sends(email)) === "0" && (await inbox(email)).length === 0, `${email} was emailed`);
};
const open = async (path, viewport = { width: 375, height: 812 }) => {
  const ctx = await b.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  return { ctx, page };
};
const codeBox = (page) => page.getByText("We sent a 6-digit code to").waitFor({ timeout: 15000 });
/** What a form-filling bot does: fill every box it finds, tick every box, press the button. No real input. */
const scriptFill = (page, email, everything) =>
  page.evaluate(
    ([email, everything]) => {
      for (const el of document.querySelectorAll("form input")) {
        if (el.type === "hidden") continue;
        if (el.type === "checkbox") {
          el.click();
          continue;
        }
        if (!everything && el.closest("[aria-hidden]")) continue;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, el.type === "email" ? email : "Avery Stone");
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
      document.querySelector("form button[type=submit]").click();
    },
    [email, everything],
  );

try {
  await clearInbox();
  await sql(`delete from public.audit_log where action = 'auth.bot_blocked'`);

  await check("a plain form post of the sign-in page (curl) emails nobody", async () => {
    const html = await (await fetch(`${BASE}/login`)).text();
    const fd = new FormData();
    for (const [tag] of html.matchAll(/<input[^>]*>/g)) {
      const name = /name="([^"]*)"/.exec(tag)?.[1];
      if (name) fd.set(name, (/value="([^"]*)"/.exec(tag)?.[1] ?? "").replaceAll("&quot;", '"'));
    }
    fd.set("email", at("curl"));
    await fetch(`${BASE}/login`, { method: "POST", body: fd, headers: { origin: BASE } });
    await nothingSent(at("curl"));
  });

  await check("calling the server action directly, with no page behind it, emails nobody", async () => {
    const { ctx, page } = await open("/login");
    let sent;
    await page.route("**/login", async (route) => {
      const req = route.request();
      if (req.method() !== "POST") return route.continue();
      sent = { headers: req.headers(), body: req.postDataBuffer().toString("latin1") };
      await route.abort();
    });
    await page.getByLabel("Email").fill(at("seed"));
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.waitForTimeout(4000);
    expect(sent, "never saw the request");
    // The same request for someone else, without the page's token.
    const body = sent.body.replaceAll(at("seed"), at("replay")).replace(/(name="[^"]*pageToken"\r\n\r\n)[^\r]*/g, "$1");
    const headers = Object.fromEntries(Object.entries(sent.headers).filter(([k]) => ["next-action", "next-router-state-tree", "content-type", "accept"].includes(k)));
    const res = await fetch(`${BASE}/login`, { method: "POST", headers: { ...headers, origin: BASE }, body: Buffer.from(body, "latin1") });
    expect(res.ok && /"ok":true/.test(await res.text()), "a blocked call should answer like a sent one");
    await ctx.close();
    await nothingSent(at("replay"));
  });

  for (const [who, everything] of [["filler", true], ["careful", false]])
    await check(`a scripted browser that ${everything ? "fills in every box" : "skips the hidden box"} sees “Check your email” at sign-up, then sign-in, and emails nobody`, async () => {
      const { ctx, page } = await open("/signup?role=tutor");
      await scriptFill(page, at(who), everything);
      await page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 15000 });
      await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
      await scriptFill(page, at(who), everything);
      await codeBox(page);
      await ctx.close();
      await nothingSent(at(who));
    });

  await check("a bot with real clicks and keys that fills in the hidden box emails nobody", async () => {
    const { ctx, page } = await open("/login");
    await page.getByLabel("Email").fill(at("trap"));
    await page.locator("input[name=website]").fill("https://spam.example", { force: true, timeout: 3000 });
    await page.getByRole("button", { name: "Email me a code" }).click();
    await codeBox(page);
    await ctx.close();
    await nothingSent(at("trap"));
  });

  await check("the admin's activity log counts the blocks, with no stranger's address in it", async () => {
    expect(Number(await sql(`select count(*) from public.audit_log where action = 'auth.bot_blocked'`)) >= 5, "blocks not logged");
    expect((await sql(`select count(*) from public.audit_log where action = 'auth.bot_blocked' and data::text like '%tfac-e2e%'`)) === "0", "an address was logged");
  });

  await check("a whole class on one school network, as fast as autofill goes, all get their codes", async () => {
    await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        const { ctx, page } = await open("/login");
        await page.getByLabel("Email").fill(at(`kid${i}`));
        await page.keyboard.press("Enter");
        await codeBox(page);
        expect(codeIn(await waitForEmail(at(`kid${i}`), / code/)), "no code");
        await ctx.close();
      }),
    );
  });

  await check("a person whose password manager filled the hidden box gets a code from “Send a new code”", async () => {
    const ctx = await b.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();
    await page.clock.install();
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await page.getByLabel("Email").fill(at("manager"));
    await page.locator("input[name=website]").fill("mine", { force: true, timeout: 3000 });
    await page.getByRole("button", { name: "Email me a code" }).click();
    await codeBox(page);
    expect((await sends(at("manager"))) === "0", "should have been blocked first");
    for (let i = 0; i < 61; i++) await page.clock.runFor(1000);
    await page.getByRole("button", { name: "Send a new code" }).click();
    await page.getByText("A new code is on its way").waitFor();
    expect(codeIn(await waitForEmail(at("manager"), / code/)), "no code");
    await ctx.close();
  });

  await check("a tab left open since yesterday still works", async () => {
    const ctx = await b.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();
    await page.clock.install();
    await page.goto(`${BASE}/forgot-password`, { waitUntil: "networkidle" });
    await page.clock.fastForward("20:00:00");
    const renewed = page.waitForRequest((r) => r.method() === "POST" && !r.postData()?.includes("tfac-e2e"), { timeout: 5000 });
    await page.getByLabel("Email").fill(at("yesterday"));
    await page.getByRole("button", { name: "Send code" }).click();
    await (await renewed).response();
    await new Promise((r) => setTimeout(r, 3000)); // the server's clock isn't the page's
    await page.clock.runFor(4000);
    await page.getByText("If an account exists for").waitFor();
    expect((await sends(at("yesterday"))) === "1", "the reset wasn't handled");
    await ctx.close();
  });

  await check("the hidden box is out of sight, out of tab order and hidden from screen readers", async () => {
    const { ctx, page } = await open("/signup?role=student");
    const trap = page.locator("input[name=website]");
    expect((await trap.getAttribute("tabindex", { timeout: 3000 })) === "-1", "reachable with Tab");
    expect((await page.getByRole("textbox", { name: /website/i }).count()) === 0, "screen readers can find it");
    const box = await trap.boundingBox();
    expect(!box || box.x + box.width <= 0 || box.width <= 1, "it shows on screen");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "sideways scroll");
    await ctx.close();
  });
} finally {
  await b.close();
}
if (failures.length) {
  console.error(`\n${failures.length} failed`);
  process.exit(1);
}
console.log("\nALL GOOD");
