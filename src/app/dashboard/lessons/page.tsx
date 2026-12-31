import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { requireViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getMySessions, markAreaSeen } from "@/lib/data";
import { PageHeader } from "@/components/dashboard/page-header";
import { LessonCard } from "@/components/dashboard/lesson-card";
import { ScrollToFocus } from "@/components/dashboard/scroll-to-focus";
import { Notice } from "@/components/ui/notice";
import { Empty } from "@/components/ui/empty";
import { LinkButton } from "@/components/ui/button";
import { WhatsNext } from "@/components/dashboard/whats-next";
import { afterBooked } from "@/lib/next-step";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Lessons" };

/** Why "Join Google Meet" sent someone back here (see lessons/[id]/join/route.ts). */
const JOIN_ERRORS: Record<string, string> = {
  NO_ACK: "Please tick the confirmation box first.",
  TOO_EARLY: "You can join from 15 minutes before the lesson starts.",
  TOO_LATE: "This lesson has ended. If it happened, log or confirm it below.",
  NOT_SCHEDULED: "This lesson isn’t booked any more — it may have been cancelled.",
  CONSENT_REQUIRED: "Parent consent for this student isn’t active, so the lesson can’t go ahead.",
  TUTOR_UNAVAILABLE: "This tutor isn’t available right now. If something seems wrong, send them a message or report a concern.",
  NOT_FOUND: "We couldn’t find that lesson.",
  ERROR: "Something went wrong. Please try again.",
};

/** Confirmations for actions that move a lesson out of the list it was in (see LessonCard). */
const JUST_DONE: Record<string, [string, string]> = {
  countered: ["New time sent.", "We let them know. You’ll see their answer here and in Updates."],
  declined: ["Declined.", "We let them know, so they can pick another time or tutor."],
  cancelled: ["Cancelled.", "We let them know. It’s listed under Past. If it’s in your calendar, delete it there too."],
  moved: ["Moved!", "The lesson is at its new time, and we let them know."],
  "move-asked": ["Asked!", "Your lesson stays at the old time until they say yes. We’ll tell you either way."],
  kept: ["Kept the old time.", "The lesson stays where it was, and we let them know."],
};

export default async function LessonsPage({ searchParams }: PageProps<"/dashboard/lessons">) {
  const viewer = await requireViewer(["family", "tutor"]);
  const sp = await searchParams;
  const supabase = await createClient();
  const [action, upcoming, history] = await Promise.all([
    getMySessions(supabase, "action"),
    getMySessions(supabase, "upcoming"),
    getMySessions(supabase, "history", 200),
    // Being here means lesson updates are seen (the bell stops counting them).
    markAreaSeen(supabase, "lessons"),
  ]);
  const focus = typeof sp.focus === "string" ? sp.focus : undefined;
  const booked = sp.booked === "1" ? upcoming.find((s) => s.id === focus && s.status === "scheduled") : undefined;
  const requested = typeof sp.tab === "string" ? sp.tab : undefined;
  let tab = requested ?? (action.length ? "action" : "upcoming");
  if (focus && !requested) {
    tab = action.some((s) => s.id === focus) ? "action" : upcoming.some((s) => s.id === focus) ? "upcoming" : history.some((s) => s.id === focus) ? "history" : tab;
  }
  const lists = { action, upcoming, history } as const;
  const list = lists[tab as keyof typeof lists] ?? upcoming;
  const tabs = [
    { key: "action", label: "Needs you", count: action.length },
    { key: "upcoming", label: "Upcoming", count: upcoming.length },
    { key: "history", label: "Past", count: history.length },
  ];

  return (
    <>
      <PageHeader
        title="Lessons"
        description={
          viewer.role === "tutor"
            ? "Answer requests, join lessons, and log them afterward so your hours count."
            : "Requests, booked lessons, and confirmations — all in one place. Times are Eastern."
        }
        actions={viewer.role === "family" ? <LinkButton href="/dashboard/tutors">Book a lesson</LinkButton> : undefined}
      />
      {sp.booked === "1" && (
        <Notice tone="success" className="mb-6 animate-rise" title="Booked!">
          {booked ? (
            <WhatsNext items={afterBooked(booked.start_at, viewer.role === "tutor" ? "tutor" : viewer.profile.account_kind === "student" ? "student" : "parent", booked.tutor_name.split(" ")[0])} className="mt-2" />
          ) : (
            "Confirmation emails are on their way. You can join from Home 15 minutes before it starts."
          )}
        </Notice>
      )}
      {typeof sp.done === "string" && JUST_DONE[sp.done] && (
        <Notice tone="success" className="mb-6 animate-rise" title={JUST_DONE[sp.done][0]}>
          {JUST_DONE[sp.done][1]}
        </Notice>
      )}
      {typeof sp.join === "string" && JOIN_ERRORS[sp.join] && (
        <Notice tone="warning" className="mb-6" title="Couldn’t open the lesson">
          {JOIN_ERRORS[sp.join]}
        </Notice>
      )}
      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/dashboard/lessons?tab=${t.key}`}
            className={cn(
              "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition",
              tab === t.key ? "border-pine-700 font-medium text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {t.label}
            {t.count > 0 && (
              <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] font-semibold", t.key === "action" ? "bg-brass-500 text-pine-950" : "bg-paper-3 text-ink-2")}>
                {t.count}
              </span>
            )}
          </Link>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty icon={<CalendarDays className="size-5" />} title={tab === "action" ? "You’re all caught up" : tab === "upcoming" ? "Nothing scheduled yet" : "No past lessons yet"}>
          {tab === "upcoming" && viewer.role === "family" && "Open your tutor and pick a time. They’ll get an email right away."}
          {tab === "upcoming" && viewer.role === "tutor" && "When a family requests a lesson, it shows up under “Needs you” and in your email."}
        </Empty>
      ) : tab === "upcoming" ? (
        // Booked lessons and requests still waiting for an answer are never mixed together.
        <div className="space-y-8">
          {[
            { key: "booked", title: "Booked", rows: list.filter((s) => s.status !== "pending") },
            { key: "waiting", title: "Waiting for an answer", rows: list.filter((s) => s.status === "pending") },
          ]
            .filter((g) => g.rows.length)
            .map((g) => (
              <section key={g.key} aria-labelledby={`group-${g.key}`}>
                <h2 id={`group-${g.key}`} className="eyebrow mb-3">
                  {g.title} · {g.rows.length}
                </h2>
                <div className="grid gap-4">
                  {g.rows.map((s) => (
                    <LessonCard key={s.id} s={s} focus={s.id === focus} />
                  ))}
                </div>
              </section>
            ))}
        </div>
      ) : (
        <div className="grid gap-4">
          {list.map((s) => (
            <LessonCard key={s.id} s={s} focus={s.id === focus} />
          ))}
        </div>
      )}
      {focus && <ScrollToFocus id={`lesson-${focus}`} />}
    </>
  );
}
