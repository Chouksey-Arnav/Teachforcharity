import { LEGAL_DOCS } from "@/content/legal";

/**
 * Every public, indexable page: the single source for the sitemap, llms.txt and the IndexNow script.
 * Private areas (dashboard, admin, onboarding, token links) never belong here.
 */
export interface PublicPage {
  path: string;
  title: string;
  summary: string;
  priority: number;
  changeFrequency: "weekly" | "monthly" | "yearly";
  /** ISO date of the last real content change, when we know one (legal documents carry their effective date). */
  lastModified?: string;
}

function isoDate(text: string): string | undefined {
  const t = Date.parse(`${text} 12:00 UTC`);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().slice(0, 10);
}

// /cause is left out: it only exists once a confirmed partner has a donation page (lib/cause.ts), and the nav links it then.
export const PUBLIC_PAGES: PublicPage[] = [
  { path: "/", title: "Home", summary: "What Teach for a Cause is, who it is for, and how to start.", priority: 1, changeFrequency: "weekly" },
  { path: "/how-it-works", title: "How it works", summary: "How students and tutors are matched, how lessons are scheduled, and how volunteer hours are verified.", priority: 0.9, changeFrequency: "monthly", lastModified: "2026-10-21" },
  { path: "/safety", title: "Safety & consent", summary: "Parent consent, message filtering, the Google Meet window and how concerns are handled.", priority: 0.9, changeFrequency: "monthly" },
  { path: "/volunteer", title: "Become a tutor", summary: "High school musicians: teach middle schoolers for free and earn verified volunteer hours.", priority: 0.9, changeFrequency: "monthly" },
  { path: "/faq", title: "Questions & answers", summary: "Answers for parents, students and tutors: cost, eligibility, what a lesson needs, switching tutors and volunteer hours.", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-10-21" },
  { path: "/about", title: "About", summary: "Who runs Teach for a Cause, why it exists, and how to reach the program team.", priority: 0.7, changeFrequency: "monthly" },
  { path: "/contact", title: "Contact", summary: "Ask a question or report a concern to the program team, no account needed.", priority: 0.6, changeFrequency: "yearly" },
  { path: "/waitlist", title: "Join the waitlist", summary: "Get one email when a tutor for your instrument joins, or when the program reaches your state or grade.", priority: 0.5, changeFrequency: "yearly" },
  { path: "/signup", title: "Create an account", summary: "Register as a student, a parent or a tutor. A parent approves every student and tutor before anything unlocks.", priority: 0.8, changeFrequency: "yearly" },
  ...LEGAL_DOCS.map((d) => ({ path: `/legal/${d.slug}`, title: d.title, summary: d.summary, priority: 0.3, changeFrequency: "yearly" as const, lastModified: isoDate(d.effective) })),
];

/** Paths crawlers should never fetch: signed-in areas, APIs and one-time token links. */
export const PRIVATE_PATHS = ["/dashboard/", "/admin/", "/onboarding/", "/api/", "/auth/", "/invite/", "/confirm/", "/lesson/", "/request/", "/verify/", "/guardian/", "/waitlist/leave/"];
