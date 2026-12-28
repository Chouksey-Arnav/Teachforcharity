import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed links for one-tap actions in emails ("Yes, the lesson happened",
 * "Yes, I'd like this tutor"). Stateless: the token is `<id>.<expiry>.<HMAC>`,
 * keyed with a server-only secret, so nothing is stored and resending a
 * reminder never invalidates an earlier email. Anyone holding the link can only
 * answer that one lesson or request, and only until it expires. The purpose is
 * part of the signature, so one kind of link never works as the other.
 */
const LESSON_LINK_DAYS = 30;
/** As long as the database keeps a request open (private.request_open). */
const REQUEST_LINK_DAYS = 14;
/** Long enough to look back at what happened; the question itself closes much sooner. */
const ANSWER_LINK_DAYS = 14;
/** Whose link it is. "guardian" is the parent of a student who has their own account. */
export type AnswerSide = "family" | "tutor" | "guardian";
const SIDES: AnswerSide[] = ["family", "tutor", "guardian"];
type Purpose = "confirm" | "request" | `answer-${AnswerSide}`;

function key(): string | null {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return k ? `tfac-lesson-link:${k}` : null;
}

function mac(k: string, purpose: Purpose, id: string, exp: number): string {
  return createHmac("sha256", k).update(`${purpose}:${id}:${exp}`).digest("base64url");
}

function sign(purpose: Purpose, id: string, days: number, now: number): string | null {
  const k = key();
  if (!k || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const exp = Math.floor(now / 1000) + days * 86400;
  return `${id}.${exp}.${mac(k, purpose, id, exp)}`;
}

type Check = { ok: true; id: string } | { ok: false; reason: "invalid" | "expired" };

function verify(purpose: Purpose, token: string, now: number): Check {
  const k = key();
  const m = /^([0-9a-f-]{36})\.(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!k || !m) return { ok: false, reason: "invalid" };
  const [, id, expStr, given] = m;
  const want = Buffer.from(mac(k, purpose, id, Number(expStr)));
  const got = Buffer.from(given);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: "invalid" };
  if (Number(expStr) * 1000 < now) return { ok: false, reason: "expired" };
  return { ok: true, id };
}

/** A token for confirming `sessionId`, or null when the server key isn't configured (emails then link to the dashboard). */
export const signLessonToken = (sessionId: string, now = Date.now()) => sign("confirm", sessionId, LESSON_LINK_DAYS, now);

export type LessonTokenCheck = { ok: true; sessionId: string } | { ok: false; reason: "invalid" | "expired" };

export function verifyLessonToken(token: string, now = Date.now()): LessonTokenCheck {
  const c = verify("confirm", token, now);
  return c.ok ? { ok: true, sessionId: c.id } : c;
}

/** A token for answering one tutor's request to teach a student. */
export const signRequestToken = (requestId: string, now = Date.now()) => sign("request", requestId, REQUEST_LINK_DAYS, now);
export const verifyRequestToken = (token: string, now = Date.now()) => verify("request", token, now);

/** A token for one side of one lesson: answer a request, or a request to move it. */
export const signAnswerToken = (sessionId: string, side: AnswerSide, now = Date.now()) => sign(`answer-${side}`, sessionId, ANSWER_LINK_DAYS, now);

export type AnswerTokenCheck = { ok: true; id: string; side: AnswerSide } | { ok: false; reason: "invalid" | "expired" };

/** The side is part of the signature, so it can't be changed: only one of the three can match. */
export function verifyAnswerToken(token: string, now = Date.now()): AnswerTokenCheck {
  for (const side of SIDES) {
    const c = verify(`answer-${side}`, token, now);
    if (c.ok) return { ok: true, id: c.id, side };
    if (c.reason === "expired") return c;
  }
  return { ok: false, reason: "invalid" };
}
