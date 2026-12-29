import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CalendarDays, ListChecks } from "lucide-react";
import { requireViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getMyPractice, getMySessions, markLessonSeen } from "@/lib/data";
import { easternDate } from "@/lib/practice";
import { formatDate, formatTime, formatWhen } from "@/lib/time";
import { BackLink } from "@/components/dashboard/back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { LessonCard } from "@/components/dashboard/lesson-card";
import { AnswerLesson, SuggestTime } from "@/components/dashboard/answer-lesson";
import { LessonFacts } from "@/components/dashboard/lesson-question";
import { LinkButton } from "@/components/ui/button";
import { questionFromSession } from "@/lib/lesson-question";
import { signAnswerToken } from "@/lib/links";
import { PracticeBoard } from "@/components/dashboard/practice-board";
import { PracticeComposer } from "@/components/dashboard/practice-fields";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Lesson" };

type Step = { at: string; from_status: string | null; to_status: string; note: string | null; by_side: string };

/** What each step of a lesson's life means, in the reader's words. */
function stepLabel(s: Step, isTutor: boolean, other: string): string {
  switch (s.to_status) {
    case "pending":
      return s.from_status === "pending" ? "New time suggested" : s.by_side === "tutor" ? (isTutor ? "You proposed this lesson" : `${other} proposed this lesson`) : isTutor ? `${other} requested this lesson` : "You requested this lesson";
    case "scheduled":
      return "Booked";
    case "completed":
      return isTutor ? "You logged the lesson" : `${other} logged the lesson`;
    case "confirmed":
      return isTutor ? `${other} confirmed you were there` : `You confirmed ${other} was there`;
    case "verified":
      return s.by_side === "system" ? "Hours verified automatically" : "Hours verified by the program";
    case "disputed":
      return isTutor ? `${other} said you weren’t there` : `You said ${other} wasn’t there`;
    case "rejected":
      return "Hours not verified";
    case "cancelled":
      return "Cancelled";
    case "declined":
      return "Declined";
    case "expired":
      return "Request expired";
    default:
      return s.to_status;
  }
}

export default async function LessonPage({ params }: PageProps<"/dashboard/lessons/[id]">) {
  const viewer = await requireViewer(["family", "tutor"]);
  const { id } = await params;
  const supabase = await createClient();
  const [all, practice, { data: steps }, { data: opened }] = await Promise.all([
    getMySessions(supabase, "all", 500),
    getMyPractice(supabase, { sessionId: id }),
    supabase.rpc("lesson_timeline", { p_session: id }),
    supabase.rpc("lesson_attendance", { p_session: id }),
    // However they got here (a notification, an email), the alert about this lesson is seen.
    markLessonSeen(supabase, id),
  ]);
  const s = all.find((x) => x.id === id);
  if (!s) {
    // A later week of a request that's answered as a whole: its first waiting week asks the question.
    const { data: week } = await supabase.from("sessions").select("series_id").eq("id", id).maybeSingle();
    const first = week?.series_id ? all.find((x) => x.series_id === week.series_id && x.status === "pending") : undefined;
    if (first) redirect(`/dashboard/lessons/${first.id}`);
    notFound();
  }
  const isTutor = s.my_side === "tutor";
  const other = isTutor ? s.student_name : s.tutor_name;
  const next = all
    .filter((x) => x.tutor_id === s.tutor_id && x.student_id === s.student_id && x.status === "scheduled" && x.end_at > new Date().toISOString() && x.id !== s.id)
    .sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  const happened = ["completed", "confirmed", "verified"].includes(s.status);
  const ended = new Date(s.end_at).getTime() <= Date.now();
  // Who opened the lesson from the site. The other side's time only arrives once both have answered.
  const joins = [
    { who: isTutor ? "You" : other, at: opened?.[0]?.tutor_joined_at },
    { who: isTutor ? other : "You", at: opened?.[0]?.family_joined_at },
  ].filter((j) => j.at);
  const nextDate = next ? easternDate(0, new Date(next.start_at)) : null;
  const back = <BackLink href="/dashboard/lessons" label="Lessons" />;

  // Something to answer: ask that, and only that, with the buttons right there.
  const q = questionFromSession(s, viewer.profile.account_kind === "student");
  const token = q && signAnswerToken(s.id, s.my_side);
  const question = q && token && (
    <div className="max-w-xl">
      <LessonFacts q={q} side={s.my_side} />
      <div className="mt-5">
        <AnswerLesson
          token={token}
          question={q.question!}
          start={q.question === "move" ? q.move_start_at! : q.start_at}
          minutes={q.question === "move" ? (q.move_minutes ?? q.minutes) : q.minutes}
        />
      </div>
    </div>
  );
  if (question && q.question === "lesson")
    return (
      <>
        {back}
        <PageHeader title={q.weeks > 1 ? "Confirm these lessons?" : "Confirm this lesson?"} />
        {question}
        <div className="max-w-xl">
          <SuggestTime s={s} />
        </div>
      </>
    );
  // The other questions a lesson can ask are on its card; the title asks them in words.
  const asks = question
    ? "Move this lesson?"
    : s.awaiting_me && ended
      ? isTutor
        ? `Did your lesson with ${other} happen?`
        : `Was ${other} at the lesson?`
      : null;
  const retry = s.status === "declined" || s.status === "expired" || s.status === "cancelled";

  return (
    <>
      <BackLink href={isTutor ? `/dashboard/my-students/${s.student_id}` : "/dashboard/lessons?tab=history"} label={isTutor ? s.student_name : "Lessons"} />
      <PageHeader
        eyebrow={formatDate(s.start_at)}
        title={
          asks ?? (
            <>
              {s.subject_name} with <em>{isTutor ? s.student_name : s.tutor_name}</em>
            </>
          )
        }
        description={`${formatTime(s.start_at)}–${formatTime(s.end_at)} ET · ${s.duration_minutes} minutes`}
      />

      {question && <div className="mb-8">{question}</div>}
      <LessonCard s={s} asked={Boolean(question)} />
      {retry && (
        <LinkButton
          href={isTutor ? `/dashboard/my-students/${s.student_id}` : `/dashboard/tutors/${s.tutor_id}?student=${s.student_id}&subject=${s.subject_id}#book`}
          className="mt-4"
        >
          Pick another time
        </LinkButton>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.25fr]">
        <Card className="h-fit p-5 sm:p-6">
          <p className="eyebrow">What happened</p>
          {steps?.length ? (
            <ol className="mt-4 space-y-4">
              {(steps as Step[]).map((st, i) => (
                <li key={i} className="flex gap-3">
                  <span className="w-6 shrink-0 pt-0.5 font-mono text-[11px] text-faint">{String(i + 1).padStart(2, "0")}</span>
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-medium">{stepLabel(st, isTutor, other)}</p>
                    <p className="text-[12.5px] text-muted">{formatWhen(st.at)}</p>
                    {st.note && st.to_status !== "pending" && <p className="mt-1 text-[13px] text-ink-2">“{st.note}”</p>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 text-sm text-muted">Nothing here yet.</p>
          )}
          {joins.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <p className="eyebrow">Who joined</p>
              <ul className="mt-2 space-y-1 text-[13.5px] text-ink-2">
                {joins.map((j) => (
                  <li key={j.who}>
                    {j.who} opened the lesson at {formatTime(j.at!)} ET
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12.5px] text-muted">Only the time is saved. Lessons are never audio or video recorded.</p>
            </div>
          )}
          {next && (
            <Link href={`/dashboard/lessons/${next.id}`} className="mt-6 flex items-center gap-3 rounded-2xl bg-paper-2/70 px-4 py-3 text-sm transition hover:bg-paper-2">
              <CalendarDays className="size-4 shrink-0 text-pine-700" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">Next lesson together</span>
                <strong className="font-medium">{formatWhen(next.start_at)}</strong>
              </span>
              <ArrowRight className="size-4 text-faint" aria-hidden />
            </Link>
          )}
        </Card>

        <section aria-labelledby="lesson-practice">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 id="lesson-practice" className="display text-[26px]">
              Practice from this lesson
            </h2>
            {!isTutor && practice.length > 0 && (
              <Link href="/dashboard/practice" className="shrink-0 text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                Whole board
              </Link>
            )}
          </div>
          {practice.length > 0 ? (
            <PracticeBoard items={practice} view={isTutor ? "tutor" : "family"} />
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-dashed border-line-2 px-5 py-5 text-sm text-muted">
              <ListChecks className="mt-0.5 size-5 shrink-0 text-faint" aria-hidden />
              <p>
                {isTutor
                  ? happened
                    ? `No practice yet. Add tasks below and they go straight to ${s.student_name}’s board.`
                    : ended && s.status === "scheduled"
                      ? "Log this lesson (above) and you can add practice in the same step."
                      : "You can add practice once the lesson has happened."
                  : `${s.tutor_name} hasn’t left practice for this lesson.`}
              </p>
            </div>
          )}
          {isTutor && happened && (
            <Card className="mt-4 p-5 sm:p-6">
              <p className="eyebrow mb-3">Add practice for {s.student_name}</p>
              <PracticeComposer studentId={s.student_id} studentName={s.student_name} sessionId={s.id} nextLesson={nextDate} idPrefix={`lesson-${s.id}`} />
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
