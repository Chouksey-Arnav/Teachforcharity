import { describe, expect, it } from "vitest";
import { MIN_SECONDS, TOKEN_MINUTES, botReason, makePageToken } from "./form-guard";
import { PAGE_TOKEN, RENEW_MS, RETRY_MS, TOUCHED, TRAP } from "./form-guard-fields";

const KEY = "k";
const opened = Date.parse("2026-12-27T12:00:00Z");
const token = makePageToken(KEY, opened);
const after = (seconds: number) => opened + seconds * 1000;
const person = { [TRAP]: "", [PAGE_TOKEN]: token, [TOUCHED]: "1" };

describe("telling a person from a form-filling bot", () => {
  it("lets a person through, from the shortest wait to a tab left open", () => {
    expect(botReason(person, KEY, after(MIN_SECONDS))).toBeNull();
    expect(botReason(person, KEY, after(TOKEN_MINUTES * 60))).toBeNull();
  });

  it("catches the hidden box being filled in", () => {
    expect(botReason({ ...person, [TRAP]: "https://spam.example" }, KEY, after(10))).toBe("hidden_box");
  });

  it("catches a post that never opened the page, or made its token up", () => {
    const [issued, sig] = token.split(".");
    for (const bad of [undefined, null, "", "a.b", "a.b.c", `${Number(issued) - 60}.${sig}`, `${issued}.${sig}x`, makePageToken("other", opened)])
      expect(botReason({ ...person, [PAGE_TOKEN]: bad }, KEY, after(10))).toBe("no_page");
  });

  it("catches a post sent faster than the page itself allows", () => {
    expect(botReason(person, KEY, after(MIN_SECONDS - 1))).toBe("too_fast");
    expect(botReason(person, KEY, after(-600))).toBe("too_fast");
  });

  it("stops one token from being reused all day", () => {
    expect(botReason(person, KEY, after(TOKEN_MINUTES * 60 + 1))).toBe("old_page");
  });

  it("catches a script pressing the button on a page nobody touched", () => {
    expect(botReason({ ...person, [TOUCHED]: "0" }, KEY, after(10))).toBe("untouched");
    expect(botReason({ ...person, [TOUCHED]: undefined }, KEY, after(10))).toBe("untouched");
  });

  it("has the page retry late enough and renew early enough that no person ever hits the time limits", () => {
    expect(RETRY_MS).toBeGreaterThan(MIN_SECONDS * 1000);
    expect(RENEW_MS).toBeLessThan((TOKEN_MINUTES / 2) * 60_000 + 1);
  });
});
