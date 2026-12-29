import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarPlus } from "lucide-react";
import { getPublicConfig, requireViewer, type Viewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getBookPairs, getMyStudents, getMyTeacherships } from "@/lib/data";
import { bookNudge, homeNudge, mostDue } from "@/lib/next-lesson";
import { PageHeader } from "@/components/dashboard/page-header";
import { RosterActions } from "@/components/dashboard/roster-actions";
import { Avatar } from "@/components/ui/avatar";
import { LinkButton } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { formatWhen } from "@/lib/time";

export const metadata: Metadata = { title: "Book a session" };

/** "Book your next session": straight to the open times when there's only one person to book with. */
export default async function BookPage({ searchParams }: PageProps<"/dashboard/book">) {
  const viewer = await requireViewer(["family", "tutor"]);
  return viewer.role === "tutor" ? <TutorBook viewer={viewer} asked={(await searchParams).student} /> : <FamilyBook viewer={viewer} />;
}

async function FamilyBook({ viewer }: { viewer: Viewer }) {
  const [tutors, config, pairs] = await Promise.all([getMyTeacherships(await createClient()), getPublicConfig(), getBookPairs("family", viewer.id, "")]);
  const isStudent = viewer.profile.account_kind === "student";
  const href = (t: (typeof tutors)[number]) => `/dashboard/tutors/${t.tutor_id}?student=${t.student_id}&subject=${t.subject_id}#book`;
  if (tutors.length === 1) redirect(href(tutors[0]));
  if (!tutors.length) {
    if (config?.self_matching) redirect("/dashboard/tutors");
    return (
      <>
        <PageHeader title="Book your next session" />
        <Empty icon={<CalendarPlus className="size-5" />} title="You need a tutor first" action={<LinkButton href="/dashboard">See where things stand</LinkButton>}>
          {isStudent ? "As soon as you’re matched, you can book here." : "As soon as your student is matched, you can book here."} We’ll email you.
        </Empty>
      </>
    );
  }
  const due = mostDue(pairs);
  const nudge = due && homeNudge(due, { reader: isStudent ? "student" : "parent", student: due.student, tutor: due.tutor });
  const manyStudents = new Set(tutors.map((t) => t.student_id)).size > 1;
  return (
    <>
      <PageHeader title="Book your next session" description={`${nudge && !due?.ahead ? `${nudge.title} ${nudge.detail} ` : ""}Who is it with? Tap a tutor to see their open times.`} />
      <ul className="grid gap-3 md:grid-cols-2">
        {tutors.map((t) => (
          <li key={t.teachership_id}>
            <Link href={href(t)} className="flex animate-rise items-center gap-3 rounded-2xl border border-line bg-card p-4 shadow-card transition hover:border-line-2 hover:shadow-lift">
              <Avatar name={t.tutor_name} path={t.tutor_avatar} size={48} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{t.tutor_name}</span>
                <span className="block truncate text-[13px] text-muted">
                  {t.subject_name}
                  {manyStudents && ` · for ${t.student_name}`}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

async function TutorBook({ viewer, asked }: { viewer: Viewer; asked: string | string[] | undefined }) {
  const first = viewer.profile.full_name.split(" ")[0] || "there";
  const [all, config, pairs] = await Promise.all([getMyStudents(await createClient()), getPublicConfig(), getBookPairs("tutor", viewer.id, first)]);
  const students = all.filter((s) => s.teachership_status === "active");
  // Home links here for one student: theirs is the one that opens.
  const open = students.length === 1 ? students[0].student_id : asked;
  const canRequest = Boolean(config?.tutor_requests || config?.self_matching);
  return (
    <>
      <PageHeader title="Book your next session" description="Pick a time and send it. Your student gets an email, and it’s booked once they say yes." />
      {students.length ? (
        <ul className="grid max-w-2xl gap-3">
          {students.map((s) => (
            <li key={s.student_id} className="animate-rise rounded-2xl border border-line bg-card p-4 shadow-card">
              <div className="flex items-center gap-3">
                <Avatar name={s.first_name} size={44} />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-semibold">{s.first_name}</h2>
                  <p className="truncate text-[13px] text-muted">{s.next_lesson_at ? `Next: ${formatWhen(s.next_lesson_at)}` : "No lesson booked"}</p>
                </div>
              </div>
              <RosterActions
                teachershipId={s.teachership_id}
                studentId={s.student_id}
                studentName={s.first_name}
                subjectId={s.subject_id}
                instantBook={s.instant_book}
                tutorInstantBook={viewer.tutor?.instant_book ?? true}
                active
                startOpen={s.student_id === open}
                nudge={bookNudge(pairs.find((p) => p.studentId === s.student_id)?.done ?? 0, { reader: "tutor", student: s.first_name, tutor: first })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          icon={<CalendarPlus className="size-5" />}
          title="You need a student first"
          action={canRequest ? <LinkButton href="/dashboard/find-students">Get a student</LinkButton> : <LinkButton href="/dashboard">Back to Home</LinkButton>}
        >
          {canRequest ? "Ask to teach someone who plays your instrument. As soon as they say yes, you can book here." : "The program team matches you with a student, and emails you."}
        </Empty>
      )}
    </>
  );
}
