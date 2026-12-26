import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { ADMIN_COOKIE_MAX_AGE, adminCookieKey, adminPasswordHash, adminPasswordIdentity, adminPlainPassword, checkAdminPassword, hashAdminPassword, makeAdminCookie, makeLinkCookie, readAdminCookie, readLinkCookie, verifyAdminPassword } from "./gate";

const KEY = Buffer.from("k".repeat(32));
const USER = "11111111-2222-3333-4444-555555555555";

describe("admin password", () => {
  it("accepts the password a hash was made from and nothing else", () => {
    const h = hashAdminPassword("correct horse battery staple", randomBytes(16), 16384);
    expect(verifyAdminPassword("correct horse battery staple", h)).toBe(true);
    expect(verifyAdminPassword("correct horse battery stapl", h)).toBe(false);
    expect(verifyAdminPassword("", h)).toBe(false);
    expect(verifyAdminPassword(undefined, h)).toBe(false);
    expect(verifyAdminPassword("x".repeat(201), h)).toBe(false);
  });

  it("never matches a malformed or weakened hash", () => {
    expect(verifyAdminPassword("a", "plaintext")).toBe(false);
    expect(verifyAdminPassword("a", "scrypt$1024$8$1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA")).toBe(false);
    expect(verifyAdminPassword("a", "bcrypt$1$2$3$4$5")).toBe(false);
  });

  it("uses ADMIN_PASSWORD_HASH when set and the built-in hash otherwise", () => {
    expect(adminPasswordHash("  scrypt$custom ")).toBe("scrypt$custom");
    expect(adminPasswordHash(undefined)).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(adminPasswordHash("")).toBe(adminPasswordHash(undefined));
  });

  it("keeps no plain-text password in the built-in default", () => {
    expect(adminPasswordHash(undefined)).not.toMatch(/arnav/i);
  });
});

describe("admin cookie", () => {
  it("round-trips the user id until it expires", () => {
    const now = Date.UTC(2026, 11, 15);
    const c = makeAdminCookie(USER, KEY, now);
    expect(readAdminCookie(c, KEY, now)).toBe(USER);
    expect(readAdminCookie(c, KEY, now + (ADMIN_COOKIE_MAX_AGE - 1) * 1000)).toBe(USER);
    expect(readAdminCookie(c, KEY, now + ADMIN_COOKIE_MAX_AGE * 1000)).toBeNull();
  });

  it("rejects a tampered, foreign or missing cookie", () => {
    const c = makeAdminCookie(USER, KEY);
    expect(readAdminCookie(c.replace(USER, "99999999-2222-3333-4444-555555555555"), KEY)).toBeNull();
    expect(readAdminCookie(c, Buffer.from("x".repeat(32)))).toBeNull();
    expect(readAdminCookie(c.slice(0, -2), KEY)).toBeNull();
    expect(readAdminCookie(undefined, KEY)).toBeNull();
    expect(readAdminCookie(c, null)).toBeNull();
  });

  it("stops working when the admin password changes", () => {
    const c = makeAdminCookie(USER, KEY, Date.now(), "scrypt$old");
    expect(readAdminCookie(c, KEY, Date.now(), "scrypt$old")).toBe(USER);
    expect(readAdminCookie(c, KEY, Date.now(), "scrypt$new")).toBeNull();
  });

  it("derives a signing key from the service key, or uses ADMIN_SESSION_SECRET", () => {
    expect(adminCookieKey({})).toBeNull();
    const a = adminCookieKey({ SUPABASE_SERVICE_ROLE_KEY: "svc" });
    expect(a?.length).toBe(32);
    expect(adminCookieKey({ SUPABASE_SERVICE_ROLE_KEY: "svc", ADMIN_SESSION_SECRET: "s".repeat(40) })?.toString()).toBe("s".repeat(40));
    // too short to trust: falls back to the derived key
    expect(adminCookieKey({ SUPABASE_SERVICE_ROLE_KEY: "svc", ADMIN_SESSION_SECRET: "short" })).toEqual(a);
  });
});

describe("ADMIN_PASSWORD", () => {
  const PLAIN = "a placeholder password for tests";
  it("is read from the environment, trimmed, and ignored when blank", () => {
    expect(adminPlainPassword(`  ${PLAIN}\n`)).toBe(PLAIN);
    expect(adminPlainPassword("   ")).toBeNull();
    expect(adminPlainPassword(undefined)).toBeNull();
  });
  it("when set, only that password opens the console", () => {
    expect(checkAdminPassword(PLAIN, PLAIN)).toBe(true);
    expect(checkAdminPassword(PLAIN + " ", PLAIN)).toBe(false);
    expect(checkAdminPassword(PLAIN.toUpperCase(), PLAIN)).toBe(false);
    expect(checkAdminPassword("", PLAIN)).toBe(false);
    expect(checkAdminPassword(undefined, PLAIN)).toBe(false);
    expect(checkAdminPassword("x".repeat(201), PLAIN)).toBe(false);
  });
  it("when not set, falls back to the hash", () => {
    const h = hashAdminPassword("hash-only password", randomBytes(16), 16384);
    const prev = process.env.ADMIN_PASSWORD_HASH;
    process.env.ADMIN_PASSWORD_HASH = h;
    try {
      expect(checkAdminPassword("hash-only password", null)).toBe(true);
      expect(checkAdminPassword(PLAIN, null)).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.ADMIN_PASSWORD_HASH;
      else process.env.ADMIN_PASSWORD_HASH = prev;
    }
  });
  it("changing it signs console sessions out, and the cookie never holds it", () => {
    const c = makeAdminCookie(USER, KEY, Date.now(), adminPasswordIdentity(PLAIN));
    expect(c).not.toContain(PLAIN);
    expect(readAdminCookie(c, KEY, Date.now(), adminPasswordIdentity(PLAIN))).toBe(USER);
    expect(readAdminCookie(c, KEY, Date.now(), adminPasswordIdentity("a different password"))).toBeNull();
    expect(readAdminCookie(c, KEY, Date.now(), adminPasswordIdentity(null))).toBeNull();
    expect(adminPasswordIdentity(PLAIN)).not.toContain(PLAIN);
  });
});

describe("staying signed in", () => {
  it("lasts 30 days and renews once it is a day old", async () => {
    const { ADMIN_COOKIE_MAX_AGE, adminCookieDueForRenewal } = await import("./gate");
    expect(ADMIN_COOKIE_MAX_AGE).toBe(30 * 24 * 60 * 60);
    const t0 = Date.UTC(2026, 11, 1);
    const cookie = makeAdminCookie("0b5f8c9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", KEY, t0, "env:x");
    expect(adminCookieDueForRenewal(cookie, t0 + 60_000)).toBe(false);
    expect(adminCookieDueForRenewal(cookie, t0 + 25 * 3600_000)).toBe(true);
    // Still valid at day 29, gone after day 30.
    expect(readAdminCookie(cookie, KEY, t0 + 29 * 86400_000, "env:x")).not.toBeNull();
    expect(readAdminCookie(cookie, KEY, t0 + 30 * 86400_000 + 1000, "env:x")).toBeNull();
    expect(adminCookieDueForRenewal("garbage")).toBe(false);
  });
});

describe("tutor and admin link cookie", () => {
  const link = { adminId: USER, tutorId: "99999999-8888-7777-6666-555555555555", linkedAt: 1_700_000_000 };
  const now = Date.UTC(2026, 11, 15);
  it("round-trips until it expires, and keeps when it was first linked", () => {
    const c = makeLinkCookie(link, KEY, now);
    expect(readLinkCookie(c, KEY, now)).toEqual(link);
    expect(readLinkCookie(c, KEY, now + (ADMIN_COOKIE_MAX_AGE + 1) * 1000)).toBeNull();
  });
  it("refuses a swapped tutor, another key, a changed password, and the console cookie in its place", () => {
    const c = makeLinkCookie(link, KEY, now);
    expect(readLinkCookie(c.replace(link.tutorId, USER), KEY, now)).toBeNull();
    expect(readLinkCookie(c, Buffer.from("x".repeat(32)), now)).toBeNull();
    expect(readLinkCookie(c, KEY, now, "another password")).toBeNull();
    expect(readLinkCookie(makeAdminCookie(USER, KEY, now), KEY, now)).toBeNull();
    expect(readAdminCookie(c, KEY, now)).toBeNull();
    expect(readLinkCookie(undefined, KEY, now)).toBeNull();
  });
});
