import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, MessageCircle } from "lucide-react";
import { BackLink } from "@/components/dashboard/back-link";
import { requireViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getMyPractice, getMySessions, getStudentKinds } from "@/lib/data";
import { easternDate, lastDays, practiceByStudent, practiceMatrix } from "@/lib/practice";
import { PracticeLegend, PracticeMatrix, PracticeWeek } from "@/components/dashboard/practice-week";
import { SESSION_STATUS_LABEL } from "@/lib/constants";
import { formatWhen } from "@/lib/time";
import { PracticeBoard } from "@/components/dashboard/practice-board";
import { PracticeComposer } from "@/components/dashboard/practice-fields";
import { Badge as StatusBadge, sessionTone } from "@/components/ui/badge";
import { EXPLAIN_STYLES, LEVEL_INFO, TEACHING_STYLES, goalLabel, type Level } from "@/lib/constants";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { SlotGrid } from "@/components/forms/slot-grid";

export const metadata: Metadata = { title: "Student profile" };

type StudentForTutor = {
  id: string;
  first_name: string;
  grade: number;
  goals: string[];
  learning_style: string | null;
  explain_style: string | null;
  availability: string[];
  preferred_minutes: number;
  notes: string | null;
  parent_first: string;
  consent_on_file: boolean;
  lessons_together: number;
  subjects: { subject_id: string; name: string; level: Level; years_playing: number | null; in_school_program: boolean }[];
};

export default async function TutorStudentPage({ params }: PageProps<"/dashboard/my-students/[id]">) {
  const viewer = await requireViewer(["tutor"]);
  const { id } = await params;
  const supabase = await createClient();
  // One round of queries: the rest are scoped to this tutor by RLS, so loading them before the access check reveals nothing.
  const [{ data, error }, { data: thread }, kinds, practice, sessions] = await Promise.all([
    supabase.rpc("student_profile_for_tutor", { p_student: id }),
    supabase.from("threads").select("id").eq("student_id", id).eq("tutor_id", viewer.id).maybeSingle(),
    getStudentKinds(supabase),
    getMyPractice(supabase, { studentId: id }),
    getMySessions(supabase, "all", 500),
  ]);
  if (error || !data) notFound();
  const s = data as unknown as StudentForTutor;
  const selfManaged = kinds.get(id) === "student";
  const together = sessions.filter((x) => x.student_id === id && x.tutor_id === viewer.id);
  const nowIso = new Date().toISOString();
  const next = together.filter((x) => x.status === "scheduled" && x.end_at > nowIso).sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  const canAssign = together.some((x) => ["scheduled", "completed", "confirmed", "verified"].includes(x.status));
  // Two weeks, day by day: the student's whole practice, then task by task.
  const fortnight = lastDays(14);
  const progress = practiceByStudent(practice, 14).get(id);
  const matrix = practiceMatrix(practice, fortnight);

  return (
    <>
      <BackLink href="/dashboard/my-students" label="My students" />
      <div className="mb-8 flex flex-wrap items-center gap-5">
        <Avatar name={s.first_name} size={72} />
        <div className="flex-1">
          <h1 className="display text-5xl">{s.first_name}</h1>
          <p className="mt-1 text-muted">
            {s.grade}th grade · {selfManaged ? "Manages their own account (a parent approved it and can read messages)" : `Parent: ${s.parent_first}`} ·{" "}
            {s.lessons_together} lesson{s.lessons_together === 1 ? "" : "s"} together
          </p>
        </div>
        {thread && (
          <Link href={`/dashboard/messages/${thread.id}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-ink shadow-[0_10px_26px_-12px_rgb(22_32_28/0.55)] transition-[transform,box-shadow] hover:-translate-y-px px-5 text-sm font-semibold text-cream">
            <MessageCircle className="size-4" /> {selfManaged ? `Message ${s.first_name}` : "Message family"}
          </Link>
        )}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h2 className="font-semibold">Instruments</h2>
          <ul className="mt-3 space-y-3">
            {s.subjects.map((x) => (
              <li key={x.subject_id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{x.name}</span>
                <span className="flex gap-1.5">
                  <Badge tone="pine">{LEVEL_INFO[x.level].label}</Badge>
                  {x.years_playing !== null && <Badge>{x.years_playing === 0 ? "< 1 yr" : `${x.years_playing}${x.years_playing >= 3 ? "+" : ""} yr`}</Badge>}
                  {x.in_school_program && <Badge>School band/orch.</Badge>}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-muted">{LEVEL_INFO[s.subjects[0]?.level ?? "beginner"].student}</p>
        </Card>
        <Card className="p-6">
          <h2 className="font-semibold">How {s.first_name} learns</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div>
              <dt className="text-muted">Wants to work on</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">{s.goals.length ? s.goals.map((g) => <Badge key={g}>{goalLabel(g)}</Badge>) : "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Lesson style</dt>
              <dd>{TEACHING_STYLES.find((t) => t.key === s.learning_style)?.label ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Learns best by</dt>
              <dd>{EXPLAIN_STYLES.find((t) => t.key === s.explain_style)?.label ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Preferred length</dt>
              <dd>{s.preferred_minutes} minutes</dd>
            </div>
          </dl>
          {s.notes && <p className="mt-4 rounded-xl bg-paper-2 px-4 py-3 text-sm text-ink-2">“{s.notes}”</p>}
        </Card>
        <section id="practice" className="scroll-mt-24 lg:col-span-2" aria-labelledby="practice-title">
          <h2 id="practice-title" className="display mb-3 text-[28px]">
            {s.first_name}’s <em>practice</em>
          </h2>
          {progress?.hasTasks && (
            <Card className="mb-4 animate-rise p-5 sm:p-6">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="eyebrow">Day by day · last 14 days</p>
                  <p className="mt-1 text-[14px] text-ink-2">
                    Practised on <strong className="font-semibold text-ink">{progress.activeDays}</strong> of 14 days
                    {progress.streak > 1 && <> · {progress.streak} days in a row</>}
                    {progress.overdue > 0 && <span className="text-clay-700"> · {progress.overdue} overdue</span>}
                  </p>
                </div>
                <PracticeLegend />
              </div>
              <PracticeWeek days={progress.days} className="mt-4" label={`${s.first_name}'s practice, last 14 days`} />
              {matrix.length > 0 && (
                <details className="mt-4" open={matrix.length <= 6}>
                  <summary className="cursor-pointer text-[13px] font-semibold text-muted hover:text-ink">Task by task</summary>
                  <div className="mt-3 animate-fade">
                    <PracticeMatrix rows={matrix} days={fortnight} />
                  </div>
                </details>
              )}
            </Card>
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="h-fit p-5 sm:p-6">
              <p className="eyebrow mb-3">Send to {s.first_name}’s board</p>
              {canAssign ? (
                <PracticeComposer studentId={s.id} studentName={s.first_name} nextLesson={next ? easternDate(0, new Date(next.start_at)) : null} idPrefix={`student-${s.id}`} />
              ) : (
                <p className="text-sm text-muted">Once you have a lesson booked together, you can send practice tasks and notes here.</p>
              )}
            </Card>
            <div>
              {practice.length ? (
                <PracticeBoard items={practice} view="tutor" />
              ) : (
                <p className="rounded-2xl border border-dashed border-line-2 px-5 py-6 text-sm text-muted">
                  Nothing on {s.first_name}’s board yet. Tasks you send show up here, and you’ll see each one get ticked off.
                </p>
              )}
            </div>
          </div>
        </section>
        {together.length > 0 && (
          <Card className="p-6 lg:col-span-2">
            <h2 className="font-semibold">Lessons together</h2>
            <ul className="mt-3 divide-y divide-line">
              {together.map((x) => (
                <li key={x.id}>
                  <Link href={`/dashboard/lessons/${x.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 text-sm hover:bg-paper/70">
                    <span className="min-w-0 flex-1 truncate">
                      <strong className="font-medium">{formatWhen(x.start_at)}</strong>
                      <span className="text-muted"> · {x.subject_name}</span>
                    </span>
                    <StatusBadge tone={sessionTone(x.status)} dot>
                      {SESSION_STATUS_LABEL[x.status] ?? x.status}
                    </StatusBadge>
                    <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card className="p-6 lg:col-span-2">
          <h2 className="font-semibold">When you’re both free</h2>
          <p className="mb-3 text-xs text-muted">Gold = both free · green = you only · light = {s.first_name} only</p>
          <SlotGrid value={viewer.tutor?.availability ?? []} highlight={s.availability} readOnly />
        </Card>
      </div>
    </>
  );
}
