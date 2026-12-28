import type { Metadata } from "next";
import type { ReactNode } from "react";
import { verifyAnswerToken } from "@/lib/links";
import { lessonOutcome, type LessonQuestion } from "@/lib/lesson-question";
import { createServiceClient } from "@/lib/supabase/admin";
import { AnswerLesson } from "@/components/dashboard/answer-lesson";
import { LessonFacts } from "@/components/dashboard/lesson-question";
import { LinkButton } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confirm a lesson", robots: { index: false, follow: false }, referrer: "no-referrer" };

function Shell({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="lm-wash">
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6 sm:py-20">
        <p className="eyebrow">Your lesson</p>
        <h1 className="display mt-3 text-4xl sm:text-5xl">{title}</h1>
        {children}
      </div>
    </div>
  );
}

/**
 * Opened from a lesson email. Viewing the page changes nothing (email scanners
 * open links); answering takes a button press. Afterwards, and from old
 * emails, the same page says how it stands.
 */
export default async function LessonLinkPage({ params }: PageProps<"/lesson/[token]">) {
  const token = decodeURIComponent((await params).token);
  const check = verifyAnswerToken(token);
  const db = createServiceClient();
  const q = check.ok && db ? ((await db.rpc("lesson_question", { p_session: check.id, p_side: check.side })).data as unknown as LessonQuestion | null) : null;

  if (!check.ok || !q)
    return (
      <Shell title={!check.ok && check.reason === "expired" ? "This link has expired" : "This link doesn’t work"}>
        <p className="mt-3 text-muted">Anything waiting for your answer is in your account too.</p>
        <LinkButton href="/dashboard/lessons" className="mt-6">
          Sign in to see your lessons
        </LinkButton>
      </Shell>
    );

  const { side } = check;
  const signsIn = side !== "guardian";
  if (!q.question) {
    const o = lessonOutcome(q, side);
    return (
      <Shell title={o.title}>
        <div className="mt-6">
          <LessonFacts q={q} side={side} />
        </div>
        <Notice tone={o.tone} className="mt-5">
          {o.body}
        </Notice>
        {signsIn && (
          <LinkButton href={`/dashboard/lessons/${q.id}`} variant="secondary" className="mt-5">
            Open in my account
          </LinkButton>
        )}
      </Shell>
    );
  }

  const move = q.question === "move";
  return (
    <Shell
      title={
        move ? (
          <>
            Move this <em>lesson</em>?
          </>
        ) : (
          <>
            Confirm {q.weeks > 1 ? "these" : "this"} <em>{q.weeks > 1 ? "lessons" : "lesson"}</em>?
          </>
        )
      }
    >
      <div className="mt-6">
        <LessonFacts q={q} side={side} />
      </div>
      <div className="mt-6">
        <AnswerLesson token={token} question={q.question} start={move ? q.move_start_at! : q.start_at} minutes={move ? (q.move_minutes ?? q.minutes) : q.minutes} />
      </div>
      {!move &&
        (signsIn ? (
          <LinkButton href={`/dashboard/lessons/${q.id}`} variant="ghost" className="mt-2 w-full sm:w-auto">
            Suggest another time
          </LinkButton>
        ) : (
          <p className="mt-4 text-sm text-muted">Need a different time? {q.student_name} can suggest one from their account.</p>
        ))}
    </Shell>
  );
}
