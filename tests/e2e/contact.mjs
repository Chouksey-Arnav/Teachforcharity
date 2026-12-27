// The public contact form, signed out: every topic goes through with "I am a…" left blank, and with it filled in.
// Runs on its own: cleanup.sql + setup.sql first.
import { BASE, browser, sql, step, waitForEmail } from "./common.mjs";

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const email = `e2e-contact-${Date.now()}@tfac-e2e.test`;
// The form allows 5 an hour per network, and this sends 6 from one.
const clear = () => sql("delete from public.contact_messages where email like 'e2e-contact-%@tfac-e2e.test'");
await clear();
const b = await browser();
try {
  const page = await (await b.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  const topics = ["question", "concern", "school", "partner", "other"];
  for (const [topic, role] of [...topics.map((t) => [t, ""]), ["question", "parent"]]) {
    await clear();
    await page.goto(`${BASE}/contact`);
    await page.locator(`label:has(input[name=topic][value=${topic}])`).click();
    await page.getByLabel("Your name").fill("Casey Contact");
    await page.getByLabel("Email we can reply to").fill(email);
    if (role) await page.locator("select[name=role]").selectOption(role);
    await page.locator("textarea[name=message]").fill(`Hello, this is about ${topic}.`);
    await page.locator("form:has(textarea[name=message]) button[type=submit]").click();
    let row = "";
    for (let i = 0; i < 24 && !row; i++) {
      await page.waitForTimeout(250);
      row = await sql(`select topic || '/' || coalesce(role, 'blank') from public.contact_messages where email = '${email}'`);
    }
    expect(row === `${topic}/${role || "blank"}`, `"${topic}" with role "${role || "blank"}" wasn't saved (got "${row}"): ${(await page.locator("[role=alert], [role=status]").allInnerTexts()).join(" ")}`);
    await page.locator("textarea[name=message]").waitFor({ state: "detached" });
  }
  step("every topic reaches the team with the optional role blank, and one with it filled in");
  await waitForEmail("e2e-admin@tfac-e2e.test", /message|contact/i);
  step("admins are emailed that a message arrived");
  console.log("CONTACT E2E PASSED");
} finally {
  await b.close();
  await clear();
}
