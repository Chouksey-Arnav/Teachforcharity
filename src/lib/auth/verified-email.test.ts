import { describe, expect, it } from "vitest";
import { VERIFIED_EMAIL_MINUTES, makeVerifiedEmail, readVerifiedEmail } from "./verified-email";

describe("verified email cookie", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  const good = makeVerifiedEmail(" New.Person@Example.org ", "k", now);

  it("proves the one address it was made for", () => {
    expect(readVerifiedEmail(good, "k", now)).toBe("new.person@example.org");
  });

  it("runs out", () => {
    expect(readVerifiedEmail(good, "k", now + VERIFIED_EMAIL_MINUTES * 60_000 - 1000)).not.toBeNull();
    expect(readVerifiedEmail(good, "k", now + VERIFIED_EMAIL_MINUTES * 60_000)).toBeNull();
  });

  it("can't be changed to another address, extended, or signed with another key", () => {
    const [email, exp, sig] = good.split(".");
    expect(readVerifiedEmail(`${Buffer.from("victim@example.org").toString("base64url")}.${exp}.${sig}`, "k", now)).toBeNull();
    expect(readVerifiedEmail(`${email}.${Number(exp) + 9999}.${sig}`, "k", now)).toBeNull();
    expect(readVerifiedEmail(good, "other", now)).toBeNull();
    for (const bad of [undefined, "", "a.b", "a.b.c", `${good}.x`]) expect(readVerifiedEmail(bad, "k", now)).toBeNull();
    expect(readVerifiedEmail(good, undefined, now)).toBeNull();
  });
});
