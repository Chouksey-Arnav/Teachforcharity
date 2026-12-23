/**
 * Teach for a Cause — tutor matching.
 *
 * Principles (from the program spec):
 *  1. Same instrument, or no match. A tutor who doesn't teach the student's
 *     exact instrument is never shown, however good the rest of the fit is.
 *  2. Route by compatibility, not seniority. The most advanced tutor is NOT
 *     automatically the best match — a beginner is best served by a tutor who
 *     wants to teach beginners. Playing level beyond the student's is never
 *     rewarded on its own.
 *  3. Every student who signs up should be matchable. Instead of filtering
 *     tutors out, we sort them into tiers so a family always sees their best
 *     available options and an honest reason for anything less than ideal.
 *  4. Spread the load. Tutors with more open capacity rank higher among
 *     otherwise-equal options, so the same few tutors don't absorb every
 *     request. Remaining ties are broken by a stable per-student hash.
 *  5. Missing answers are neutral. A signal the student didn't answer (free
 *     times, goals, learning style, interests: all optional) is left out and its weight is spread over the others, so an
 *     incomplete profile is never punished or rewarded.
 *  6. Both directions agree. Tutors browsing students see exactly the same
 *     score the student sees for them (rankStudentsForTutor reuses scoreOne).
 *
 *  7. It learns from what works. Once a student has had two or more lessons with a tutor, tutors who teach
 *     like that one move up within their tier. Only the order changes, never the score: both sides still
 *     see the same number (rule 6), and nobody is scored on someone else's lessons.
 *
 * The function is pure and deterministic: same inputs → same output,
 * regardless of the order candidates are passed in.
 */
import { LEVELS, type Level, slotLabel, goalLabel, interestLabel } from "../constants";

export type Tier = "ideal" | "stretch" | "full";

export interface StudentSubject {
  subjectId: string;
  slug: string;
  name: string;
  family: string;
  level: Level;
}

export interface StudentProfile {
  id: string;
  firstName: string;
  goals: string[];
  learningStyle: string | null;
  explainStyle: string | null;
  availability: string[];
  preferredMinutes: number;
  subjects: StudentSubject[];
  interests?: string[];
  county?: string | null;
  /** Tutors this student already has an active lesson relationship with. */
  currentTutorIds?: string[];
  /** Tutors this student went back to (two or more lessons held). What they have in common moves similar tutors up. */
  keptTutorIds?: string[];
}

export interface TutorSubject {
  subjectId: string;
  slug: string;
  name: string;
  family: string;
  ownLevel: Level;
  yearsPlaying: number;
  topEnsemble: string;
  teachLevels: Level[];
}

export interface TutorCandidate {
  tutorId: string;
  displayName: string;
  availability: string[];
  teachingStrengths: string[];
  teachingStyle: string | null;
  explainStyle: string | null;
  sessionMinutes: number[];
  maxStudents: number;
  activeStudents: number;
  acceptingStudents: boolean;
  subjects: TutorSubject[];
  interests?: string[];
  county?: string | null;
  /** Lessons the tutor cancelled with < 24h notice in the last 90 days. */
  lateCancels?: number;
}

export interface ScoreBreakdown {
  level: number;
  availability: number;
  goals: number;
  interests: number;
  style: number;
  capacity: number;
  adjustments: number;
}

export interface MatchResult {
  tutorId: string;
  tier: Tier;
  score: number; // 0–100, rounded
  /** Only instrument and level are known (the short sign-up), so a number out of 100 would promise more than it knows: show the tier alone. */
  basic: boolean;
  canRequest: boolean;
  subject: TutorSubject; // the instrument this match is based on
  sharedSlots: string[];
  sharedGoals: string[];
  sharedInterests: string[];
  reasons: string[];
  cautions: string[];
  breakdown: ScoreBreakdown;
}

export const WEIGHTS = { level: 30, availability: 25, goals: 15, interests: 10, style: 10, capacity: 10 } as const;
const TOTAL_WEIGHT = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
export const TIER_ORDER: Record<Tier, number> = { ideal: 0, stretch: 1, full: 2 };
const TIER_MULTIPLIER: Record<Tier, number> = { ideal: 1, stretch: 0.8, full: 1 };

const levelIndex = (l: Level) => LEVELS.indexOf(l);

/**
 * How well a tutor's chosen teaching range fits the student's level (0..1).
 * Tutors who focus on the student's level score highest; tutors who teach
 * every level still score well; there's no bonus for playing far above.
 */
export function levelFit(studentLevel: Level, teachLevels: Level[]): number {
  if (!teachLevels.includes(studentLevel)) return 0;
  const idx = teachLevels.map(levelIndex);
  const center = (Math.min(...idx) + Math.max(...idx)) / 2;
  const distance = Math.abs(levelIndex(studentLevel) - center); // 0..1.5 when included
  return 1 - distance / 3; // 0.5..1
}

function styleFit(a: string | null, b: string | null): number {
  if (!a || !b) return 0.6;
  if (a === b) return 1;
  if (a === "balanced" || b === "balanced") return 0.7;
  return 0.2;
}

/** Stable 32-bit FNV-1a hash → [0,1). Used only to break exact ties fairly. */
export function tieBreak(studentId: string, tutorId: string): number {
  let h = 0x811c9dc5;
  const s = `${studentId}:${tutorId}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

function listSlots(slots: string[], max = 3): string {
  const labels = slots.slice(0, max).map(slotLabel);
  const extra = slots.length - labels.length;
  return extra > 0 ? `${labels.join(", ")} +${extra} more` : labels.join(", ");
}

function scoreOne(
  student: StudentProfile,
  target: StudentSubject,
  tutor: TutorCandidate,
  subject: TutorSubject,
  tier: Tier,
): MatchResult {
  const reasons: string[] = [];
  const cautions: string[] = [];
  const isCurrent = student.currentTutorIds?.includes(tutor.tutorId) ?? false;

  // Level
  const fit = levelFit(target.level, subject.teachLevels);
  const level =
    tier === "stretch" || (tier === "full" && fit === 0)
      ? WEIGHTS.level * 0.35
      : WEIGHTS.level * fit;
  if (fit > 0) {
    reasons.push(
      subject.teachLevels.length === 1
        ? `Focuses on ${target.level} ${target.name.toLowerCase()} students`
        : `Teaches ${target.level} ${target.name.toLowerCase()}`,
    );
  } else {
    cautions.push(`Usually teaches ${subject.teachLevels.join(", ")} students`);
  }

  // Availability
  const tutorSlots = new Set(tutor.availability);
  const sharedSlots = student.availability.filter((s) => tutorSlots.has(s));
  let availability: number;
  if (student.availability.length === 0) {
    availability = 0; // left out of the score below
    cautions.push("Add your availability to see time overlap");
  } else if (sharedSlots.length === 0) {
    availability = 0;
    cautions.push("No shared times yet — you can still propose one");
  } else {
    availability = WEIGHTS.availability * Math.min(sharedSlots.length, 3) / 3;
    reasons.push(`Free when you are: ${listSlots(sharedSlots)}`);
  }

  // Goals
  const strengths = new Set(tutor.teachingStrengths);
  const sharedGoals = student.goals.filter((g) => strengths.has(g));
  const goals =
    student.goals.length === 0
      ? 0 // left out of the score below
      : (WEIGHTS.goals * sharedGoals.length) / student.goals.length;
  if (sharedGoals.length > 0) reasons.push(`Helps with ${sharedGoals.map((g) => goalLabel(g).toLowerCase()).join(" & ")}`);

  // Style
  const teach = styleFit(student.learningStyle, tutor.teachingStyle);
  const explain = styleFit(student.explainStyle, tutor.explainStyle);
  const styleWeight = (student.learningStyle ? WEIGHTS.style / 2 : 0) + (student.explainStyle ? WEIGHTS.style / 2 : 0);
  const style = (student.learningStyle ? (WEIGHTS.style / 2) * teach : 0) + (student.explainStyle ? (WEIGHTS.style / 2) * explain : 0);
  if (teach === 1 && explain === 1) reasons.push("Teaching style matches how you like to learn");

  // Interests (music the student enjoys). Left out entirely when the student gave none.
  const studentInterests = student.interests ?? [];
  const tutorInterests = new Set(tutor.interests ?? []);
  const sharedInterests = studentInterests.filter((i) => tutorInterests.has(i));
  const interestsApply = studentInterests.length > 0;
  const interests = interestsApply
    ? WEIGHTS.interests * Math.min(1, sharedInterests.length / Math.min(2, studentInterests.length))
    : 0;
  if (sharedInterests.length > 0) reasons.push(`Also into ${sharedInterests.slice(0, 2).map((i) => interestLabel(i).toLowerCase()).join(" & ")}`);

  // Capacity (load balancing)
  const max = Math.max(1, tutor.maxStudents);
  const open = Math.max(0, max - tutor.activeStudents);
  const capacity = isCurrent ? WEIGHTS.capacity : (WEIGHTS.capacity * open) / max;
  if (isCurrent) reasons.unshift(`Already working with ${student.firstName}`);
  else if (tier !== "full" && open > 0 && open === max) reasons.push("Has open spots for new students");

  // Adjustments
  let adjustments = 0;
  if (!tutor.sessionMinutes.includes(student.preferredMinutes)) {
    adjustments -= 3;
    cautions.push(`Offers ${tutor.sessionMinutes.join("/")}-minute lessons`);
  }
  if (student.county && tutor.county && student.county === tutor.county) {
    adjustments += 2;
    reasons.push(`Also from ${tutor.county} County`);
  }
  // Reliability: repeated late cancellations cost a little. Never shown to families (tutors are minors too).
  const late = Math.max(0, tutor.lateCancels ?? 0);
  if (late >= 2) adjustments -= Math.min(6, 2 * (late - 1));

  // Signals the student didn't answer are dropped and the rest are scaled to 100.
  const applicable =
    TOTAL_WEIGHT -
    (interestsApply ? 0 : WEIGHTS.interests) -
    (student.availability.length ? 0 : WEIGHTS.availability) -
    (student.goals.length ? 0 : WEIGHTS.goals) -
    (WEIGHTS.style - styleWeight);
  const base = ((level + availability + goals + interests + style + capacity) * TOTAL_WEIGHT) / applicable;
  const raw = (base + adjustments) * TIER_MULTIPLIER[tier];
  const score = Math.round(Math.max(0, Math.min(100, raw)));

  if (tier === "full") {
    cautions.unshift(tutor.acceptingStudents ? "Schedule is full right now" : "Not taking new students right now");
  }

  return {
    tutorId: tutor.tutorId,
    tier,
    score,
    basic: !student.availability.length && !student.goals.length && !student.learningStyle && !interestsApply,
    canRequest: tier !== "full",
    subject,
    sharedSlots,
    sharedGoals,
    sharedInterests,
    reasons,
    cautions,
    breakdown: {
      level: round1(level),
      availability: round1(availability),
      goals: round1(goals),
      interests: round1(interests),
      style: round1(style),
      capacity: round1(capacity),
      adjustments,
    },
  };
}

/** The most points a perfect resemblance can move a tutor up the order. */
const AFFINITY_POINTS = 10;
/** Alike enough to say so on the card. */
const AFFINITY_SAYS = 0.6;

/** How much a tutor teaches like the ones this student keeps going back to (0..1). */
export function affinity(tutor: TutorCandidate, kept: TutorCandidate[]): number {
  const one = (k: TutorCandidate) => {
    const overlap = k.teachingStrengths.filter((g) => tutor.teachingStrengths.includes(g)).length;
    return (
      0.35 * (k.teachingStyle && k.teachingStyle === tutor.teachingStyle ? 1 : 0) +
      0.35 * (k.explainStyle && k.explainStyle === tutor.explainStyle ? 1 : 0) +
      0.3 * (k.teachingStrengths.length ? overlap / k.teachingStrengths.length : 0)
    );
  };
  return Math.max(0, ...kept.filter((k) => k.tutorId !== tutor.tutorId).map(one));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Ranks tutors for one of the student's instruments.
 *
 * Tiers (in order):
 *  - ideal:   plays the exact instrument, teaches the student's level, has room.
 *  - stretch: plays the exact instrument and has room, but hasn't listed this level.
 *  - full:    plays the exact instrument but has no room right now (shown, not requestable).
 *
 * Tutors who don't teach the instrument are never returned.
 */
export function matchTutors(
  student: StudentProfile,
  targetSubjectId: string,
  candidates: TutorCandidate[],
): MatchResult[] {
  const target = student.subjects.find((s) => s.subjectId === targetSubjectId);
  if (!target) return [];

  const seen = new Set<string>();
  const results: MatchResult[] = [];
  const kept = candidates.filter((c) => student.keptTutorIds?.includes(c.tutorId));
  const lift = new Map<string, number>();

  for (const tutor of candidates) {
    if (seen.has(tutor.tutorId)) continue;
    seen.add(tutor.tutorId);

    const subject = tutor.subjects.find((s) => s.subjectId === targetSubjectId);
    if (!subject) continue;
    const isCurrent = student.currentTutorIds?.includes(tutor.tutorId) ?? false;
    const hasRoom = isCurrent || (tutor.acceptingStudents && tutor.activeStudents < tutor.maxStudents);
    const tier: Tier = !hasRoom ? "full" : subject.teachLevels.includes(target.level) ? "ideal" : "stretch";
    const match = scoreOne(student, target, tutor, subject, tier);
    const like = affinity(tutor, kept);
    lift.set(tutor.tutorId, like * AFFINITY_POINTS);
    if (like >= AFFINITY_SAYS && !isCurrent) match.reasons.unshift("Teaches like a tutor you’ve gone back to");
    results.push(match);
  }

  return results.sort(
    (a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      b.score + lift.get(b.tutorId)! - (a.score + lift.get(a.tutorId)!) ||
      b.score - a.score ||
      tieBreak(student.id, b.tutorId) - tieBreak(student.id, a.tutorId) ||
      a.tutorId.localeCompare(b.tutorId),
  );
}

/** Convenience: the best requestable match per instrument the student plays. */
export function bestMatchesByInstrument(student: StudentProfile, candidates: TutorCandidate[]) {
  return student.subjects.map((s) => ({
    subject: s,
    matches: matchTutors(student, s.subjectId, candidates),
  }));
}

export const TIER_LABEL: Record<Tier, string> = {
  ideal: "Great match",
  stretch: "Possible match",
  full: "Currently full",
};

export interface StudentMatch {
  studentId: string;
  match: MatchResult;
  subject: StudentSubject;
}

/**
 * The tutor's view: which students fit this tutor best. For every student we
 * score each instrument the tutor teaches with the SAME scorer families see,
 * keep the best, and rank.
 * Capacity is scored as the student would see it, but a tutor's own full
 * schedule never hides students from them — the database refuses the offer.
 * Students the tutor can't help with at all are omitted.
 */
export function rankStudentsForTutor(tutor: TutorCandidate, students: StudentProfile[]): StudentMatch[] {
  const open: TutorCandidate = { ...tutor, acceptingStudents: true, activeStudents: Math.min(tutor.activeStudents, Math.max(0, tutor.maxStudents - 1)) };
  const seen = new Set<string>();
  const out: StudentMatch[] = [];
  for (const s of students) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    let best: StudentMatch | null = null;
    for (const subj of s.subjects) {
      const [m] = matchTutors(s, subj.subjectId, [open]);
      if (!m) continue;
      if (!best || TIER_ORDER[m.tier] < TIER_ORDER[best.match.tier] || (m.tier === best.match.tier && m.score > best.match.score)) {
        best = { studentId: s.id, match: m, subject: subj };
      }
    }
    if (best) out.push(best);
  }
  return out.sort(
    (a, b) =>
      TIER_ORDER[a.match.tier] - TIER_ORDER[b.match.tier] ||
      b.match.score - a.match.score ||
      tieBreak(tutor.tutorId, b.studentId) - tieBreak(tutor.tutorId, a.studentId) ||
      a.studentId.localeCompare(b.studentId),
  );
}
