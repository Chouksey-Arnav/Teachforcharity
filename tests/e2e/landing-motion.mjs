// The home page's motion: it plays, it plays backwards, and it gets out of the way for phones, keyboards, reduced
// motion and no JavaScript. Signed out only, so it needs the app running but no test accounts.
//   npm i --no-save playwright @axe-core/playwright
import assert from "node:assert/strict";
import { AxeBuilder } from "@axe-core/playwright";
import { BASE, browser, step } from "./common.mjs";

const b = await browser();
const DESKTOP = { width: 1440, height: 900 };

async function open(options) {
  const ctx = await b.newContext({ viewport: DESKTOP, ...options });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat|did not match/i.test(m.text()) && errors.push(m.text()));
  await page.goto(BASE + "/");
  await page.getByRole("heading", { level: 1, name: "Free music lessons from someone who was just in your seat." }).waitFor();
  return { ctx, page, errors };
}
const jump = async (page, y, wait = 1300) => {
  await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
  await page.waitForTimeout(wait);
};
const how = (page) =>
  page.locator("#how").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top + scrollY, height: r.height, p: Number(el.style.getPropertyValue("--p") || 0), lit: el.querySelectorAll("[data-lit]").length };
  });
const sideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function readToEnd(page) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 450) await jump(page, y, 120);
  await jump(page, h, 1500);
}
/** Text a reader would miss: anything still see-through once it has had its chance to arrive. */
const invisible = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main h1, main h2, main h3, main p, main a, main li")]
      .filter((el) => !el.closest("[aria-hidden]") && el.textContent.trim())
      .filter((el) => {
        let o = 1;
        for (let n = el; n && n !== document.body; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
        return o < 0.95;
      })
      .map((el) => el.textContent.trim().slice(0, 50)),
  );

try {
  {
    const { ctx, page, errors } = await open();
    const { top, height } = await how(page);
    assert.ok(height > 1700, `the scene should be pinned on a desktop (height ${height})`);
    await jump(page, top);
    assert.ok((await how(page)).p < 0.001, "starts at the first step"); // the scroll position is rounded to a pixel
    await jump(page, top + height - DESKTOP.height);
    const end = await how(page);
    assert.equal(end.p, 1, "ends at the last step");
    assert.ok(end.lit >= 1, "the last step has its colour");
    const last = await page.locator("#how article").last().boundingBox();
    assert.ok(last.x > 0 && last.x + last.width < DESKTOP.width && last.y > 72 && last.y + last.height < DESKTOP.height, "the last step is fully on screen");
    assert.equal((await page.locator("#how").boundingBox()).height, height, "the script never changes the section's height");
    // Tabbing back to the scene's own link must bring it back into view.
    await page.getByRole("link", { name: "The full details" }).focus();
    await page.waitForTimeout(1500);
    const link = await page.getByRole("link", { name: "The full details" }).boundingBox();
    assert.ok(link.x >= 0 && link.y >= 0 && link.y < DESKTOP.height, "a focused link is on screen");
    assert.ok((await how(page)).p < 0.001, "the scene runs backwards");
    assert.ok((await sideScroll(page)) <= 0, "no sideways scroll");
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  step("desktop: the scene walks through all three steps, back again, and never loses keyboard focus");

  for (const viewport of [{ width: 1024, height: 660 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 2560, height: 1300 }]) {
    const { ctx, page } = await open({ viewport });
    const { top, height } = await how(page);
    for (const [at, n] of [[0, 0], [1, 2]]) {
      await jump(page, top + (height - viewport.height) * at);
      const box = await page.locator("#how article").nth(n).boundingBox();
      const label = `${viewport.width}×${viewport.height} step ${n + 1}`;
      assert.ok(box.y >= 72 && box.y + box.height <= viewport.height, `${label}: fits between the header and the bottom (${box.y} to ${box.y + box.height})`);
      if (n === 2) assert.ok(box.x >= 0 && box.x + box.width <= viewport.width, `${label}: fully in view`);
    }
    assert.ok((await sideScroll(page)) <= 0, `${viewport.width}: no sideways scroll`);
    await ctx.close();
  }
  step("every desktop size: cards fit between the header and the bottom of the window");

  for (const viewport of [{ width: 1280, height: 600 }, { width: 820, height: 1180 }, { width: 375, height: 812 }, { width: 320, height: 640 }]) {
    const { ctx, page, errors } = await open({ viewport, hasTouch: viewport.width < 1000 });
    const pinned = await page.locator("#how [data-track]").evaluate((el) => getComputedStyle(el.parentElement).position === "sticky");
    assert.equal(pinned, false, `${viewport.width}×${viewport.height}: not pinned`);
    await readToEnd(page);
    assert.ok((await sideScroll(page)) <= 0, `${viewport.width}: no sideways scroll`);
    assert.deepEqual(await invisible(page), [], `${viewport.width}: everything arrived`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  step("phones, tablets and short windows: the plain grid, no sideways scroll, nothing left invisible");

  for (const [label, options] of [["reduced motion", { reducedMotion: "reduce" }], ["no JavaScript", { javaScriptEnabled: false }]]) {
    const { ctx, page } = await open(options);
    await page.waitForTimeout(1800);
    const pinned = await page.locator("#how [data-track]").evaluate((el) => getComputedStyle(el.parentElement).position === "sticky");
    assert.equal(pinned, false, `${label}: not pinned`);
    assert.deepEqual(await invisible(page), [], `${label}: everything is readable without scrolling`);
    await ctx.close();
  }
  step("reduced motion and no JavaScript: a still page with every word visible");

  for (const viewport of [DESKTOP, { width: 375, height: 812 }]) {
    const { ctx, page } = await open({ viewport });
    await readToEnd(page);
    const { top, height } = await how(page);
    const stops = viewport.width > 1000 ? [0, top, top + (height - viewport.height) * 0.6, top + height - viewport.height] : [0];
    for (const y of stops) {
      await jump(page, y, 1500);
      const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      assert.equal(bad.length, 0, `${viewport.width} at ${Math.round(y)}: ${bad.map((v) => `${v.id} (${v.nodes.map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")})`).join("; ")}`);
    }
    await ctx.close();
  }
  step("accessibility: no serious issues at any point in the scene");
  console.log("LANDING MOTION E2E PASSED");
} finally {
  await b.close();
}
