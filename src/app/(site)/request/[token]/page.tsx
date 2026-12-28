import type { Metadata } from "next";
import type { ReactNode } from "react";
import { verifyRequestToken } from "@/lib/links";
import { createServiceClient } from "@/lib/supabase/admin";
import { Avatar } from "@/components/ui/avatar";
import { LinkButton } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswerRequest } from "@/components/dashboard/answer-request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "A tutor’s request", robots: { index: false, follow: false }, referrer: "no-referrer" };

interface Request {
  state: "open" | "accepted" | "declined" | "expired" | "ended" | "unavailable";
  student_id: string;
  student_name: string;
  /** The student has their own account (not a parent's). */
  self: boolean;
  tutor_id: string;
  tutor_name: string;
  tutor_avatar: string | null;
  tutor_grade: number | null;
  tutor_bio: string | null;
  subject_id: string;
  subject: string;
  note: string | null;
  years_playing: number | null;
}

function Shell({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="lm-wash">
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6 sm:py-20">
        <p className="eyebrow">Tutor request</p>
        <h1 className="display mt-3 text-4xl sm:text-5xl">{title}</h1>
        {children}
      </div>
    </div>
  );
}

/**
 * Opened from the "a tutor would like to teach you" email. Viewing the page
 * changes nothing (email scanners open links); answering takes a button press.
 */
export default async function TutorRequestPage({ params, searchParams }: PageProps<"/request/[token]">) {
  const token = decodeURIComponent((await params).token);
  const check = verifyRequestToken(token);
  const db = createServiceClient();
  const r = check.ok && db ? ((await db.rpc("tutor_request_for_link", { p_request: check.id })).data as unknown as Request | null) : null;
  if (!r)
    return (
      <Shell title={!check.ok && check.reason === "expired" ? "This link has expired" : "This link doesn’t work"}>
        <p className="mt-3 text-muted">Requests waiting for an answer are on your home page too.</p>
        <LinkButton href="/dashboard" className="mt-6">
          Open my home page
        </LinkButton>
      </Shell>
    );

  // Wording only: the parent of a student with their own account gets the same link and buttons.
  const parent = r.self && (await searchParams).for === "parent";
  const self = r.self && !parent;
  const who = self ? "you" : r.student_name;
  return (
    <Shell
      title={
        r.state === "accepted" ? (
          <>
            {r.tutor_name} is {self ? "your" : `${r.student_name}’s`} <em>tutor</em>
          </>
        ) : (
          <>
            {r.tutor_name} would like to teach <em>{who}</em>
          </>
        )
      }
    >
      <div className="mt-6 animate-rise rounded-2xl border border-line bg-card p-5 shadow-card">
        <div className="flex items-center gap-4">
          <Avatar name={r.tutor_name} path={r.tutor_avatar} size={56} />
          <div className="min-w-0">
            <p className="font-semibold">{r.tutor_name}</p>
            <p className="text-sm text-muted">
              Volunteer {r.subject} tutor{r.tutor_grade ? ` · ${r.tutor_grade}th grade` : ""}
              {r.years_playing ? ` · ${r.years_playing} year${r.years_playing === 1 ? "" : "s"} playing` : ""}
            </p>
          </div>
        </div>
        {r.tutor_bio && <p className="mt-4 whitespace-pre-line text-[15px] text-ink-2">{r.tutor_bio}</p>}
        {r.note && r.state === "open" && <p className="mt-4 rounded-xl bg-paper-2/70 px-4 py-3 text-[15px] text-ink-2">“{r.note}”</p>}
      </div>
      {r.state === "open" ? (
        <>
          <div className="mt-6">
            <AnswerRequest token={token} tutorName={r.tutor_name} size="lg" />
          </div>
          <p className="mt-5 text-sm text-muted">
            Lessons are free and online. Saying yes lets you message each other and pick a first lesson time. Nothing is booked yet, and you can stop at any time.
          </p>
        </>
      ) : r.state === "accepted" ? (
        <>
          <Notice tone="success" className="mt-6" title="You’re all set">
            {parent ? `${r.student_name} can pick a first lesson time now.` : "Pick a time that works for the first lesson, or say hello first."} {r.tutor_name} knows the answer is yes.
          </Notice>
          {!parent && (
            <LinkButton href={`/dashboard/tutors/${r.tutor_id}?student=${r.student_id}&subject=${r.subject_id}`} size="lg" className="mt-5">
              Pick a first lesson time
            </LinkButton>
          )}
        </>
      ) : (
        <Notice tone="info" className="mt-6" title={r.state === "declined" ? "You said not now" : "This request is closed"}>
          {r.state === "declined"
            ? "Nothing else to do. If you change your mind, tell the program team."
            : r.state === "expired"
              ? "It waited 14 days for an answer. The tutor can send a new one."
              : r.state === "ended"
                ? "These lessons have ended. The program team can help you find another tutor."
                : "This tutor isn’t available right now. The program team can help you find another."}
        </Notice>
      )}
    </Shell>
  );
}
