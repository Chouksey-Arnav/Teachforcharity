import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Compass, Search } from "lucide-react";
import { getPublicConfig, requireViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getMyStudents, getTutor, listStudentsForTutor, type DirectoryStudent } from "@/lib/data";
import { PageHeader } from "@/components/dashboard/page-header";
import { Empty } from "@/components/ui/empty";
import { Notice } from "@/components/ui/notice";
import { Button, LinkButton } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { StudentCard, type RequestState, type StudentCardData } from "./student-card";

export const metadata: Metadata = { title: "Get a student" };

const PAGE = 30;
/** The database's rules: a request waits 14 days for an answer, and a "not now" stands for 90. */
const OPEN_DAYS = 14;
const DECLINED_DAYS = 90;

/** Every approved student, starting with the ones who play the tutor's instruments. No scores: the tutor picks, the student answers. */
export default async function GetStudentPage({ searchParams }: PageProps<"/dashboard/find-students">) {
  const viewer = await requireViewer(["tutor"]);
  const config = await getPublicConfig();
  if (!config?.tutor_requests && !config?.self_matching) redirect("/dashboard/my-students");
  const sp = await searchParams;
  const t = viewer.tutor!;
  if (t.status !== "active") {
    return (
      <>
        <PageHeader title="Get a student" />
        <Notice tone="warning" title="Your profile isn’t live yet" action={<LinkButton href="/dashboard" size="sm" variant="secondary">See what’s left</LinkButton>}>
          {t.status === "paused" ? `It’s paused${t.status_reason ? `: ${t.status_reason}` : "."} ` : ""}
          You’ll see students here as soon as it is.
        </Notice>
      </>
    );
  }

  const supabase = await createClient();
  const [me, { students }, roster, { data: asked }] = await Promise.all([
    getTutor(supabase, viewer.id),
    listStudentsForTutor(supabase, { limit: 500 }),
    getMyStudents(supabase),
    supabase.from("tutor_offers").select("student_id, status, created_at, answered_at").eq("tutor_id", viewer.id).order("created_at", { ascending: false }),
  ]);
  if (!me) return <Notice tone="danger">We couldn’t load your tutor profile. Refresh the page.</Notice>;

  const mine = new Set(me.subjects.map((s) => s.subjectId));
  const plays = (s: DirectoryStudent) => s.subjects.some((x) => mine.has(x.subjectId));
  const active = new Set(roster.filter((r) => r.teachership_status === "active").map((r) => r.student_id));
  const daysAgo = (iso: string | null) => (iso ? (Date.now() - Date.parse(iso)) / 86400000 : Infinity);
  const stateOf = (id: string): RequestState => {
    if (active.has(id)) return "yours";
    // Newest first, so the first one is what stands.
    const last = asked?.find((a) => a.student_id === id);
    if (last?.status === "pending" && daysAgo(last.created_at) < OPEN_DAYS) return "waiting";
    if (last?.status === "declined" && daysAgo(last.answered_at) < DECLINED_DAYS) return "declined";
    return "open";
  };

  const matching = students.filter(plays);
  // Nobody on their instruments yet: open on everyone instead of an empty page.
  const view = sp.show === "all" || (sp.show !== "mine" && matching.length === 0) ? "all" : "mine";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60).trim() : "";
  const term = q.toLowerCase();
  const list = (view === "mine" ? matching : students)
    .filter((s) => !term || s.firstName.toLowerCase().includes(term) || (s.county ?? "").toLowerCase().includes(term) || s.subjects.some((x) => x.name.toLowerCase().includes(term)))
    // Theirs to teach first, then whoever has no tutor yet.
    .sort((a, b) => Number(plays(b)) - Number(plays(a)) || Number(a.tutorCount > 0) - Number(b.tutorCount > 0) || a.firstName.localeCompare(b.firstName));
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const shown = list.slice((page - 1) * PAGE, page * PAGE).map(
    (s): StudentCardData => ({
      id: s.id,
      firstName: s.firstName,
      grade: s.grade,
      county: s.county,
      subjects: s.subjects.map((x) => ({ subjectId: x.subjectId, name: x.name, level: x.level })),
      goals: s.goals,
      interests: s.interests ?? [],
      hasTutor: s.tutorCount > 0,
      state: stateOf(s.id),
      teachable: s.subjects.filter((x) => mine.has(x.subjectId)).map((x) => ({ subjectId: x.subjectId, name: x.name })),
    }),
  );

  const spots = Math.max(0, me.maxStudents - me.activeStudents);
  const blocked = !me.acceptingStudents
    ? "Turn on “Taking new students” on your home page to request students."
    : spots === 0
      ? "You’re at your student limit. Raise it on your profile to request more."
      : null;
  const names = me.subjects.map((s) => s.name);
  const instruments = names.length > 2 ? "your instruments" : names.join(" or ");
  const href = (patch: Record<string, string>) => `/dashboard/find-students?${new URLSearchParams({ show: view, ...(q ? { q } : {}), ...patch })}`;

  return (
    <>
      <PageHeader
        title="Get a student"
        description="Everyone here has a parent’s approval and still needs a tutor. Request a student and we email them their own link. When they say yes, you can message and book right away."
      />
      {blocked && (
        <Notice tone="warning" className="mb-6" action={<LinkButton href={me.acceptingStudents ? "/dashboard/profile" : "/dashboard"} size="sm" variant="secondary">Change it</LinkButton>}>
          {blocked}
        </Notice>
      )}

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Which students" className="flex rounded-full border border-line bg-paper-2/70 p-0.5">
          {(
            [
              ["mine", "Your instruments", matching.length],
              ["all", "All students", students.length],
            ] as const
          ).map(([id, label, n]) => (
            <Link
              key={id}
              href={href({ show: id })}
              aria-current={view === id ? "page" : undefined}
              className={cn("flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13.5px] font-medium", view === id ? "bg-card text-ink shadow-card ring-1 ring-line" : "text-muted hover:text-ink")}
            >
              {label} <span className="tabular-nums text-muted">{n}</span>
            </Link>
          ))}
        </nav>
        <form action="/dashboard/find-students" className="flex gap-2 sm:w-80">
          <input type="hidden" name="show" value={view} />
          <Input name="q" type="search" defaultValue={q} aria-label="Search students" placeholder="Name, county or instrument" />
          <Button type="submit" variant="secondary" aria-label="Search">
            <Search className="size-4" />
          </Button>
        </form>
      </div>

      {view === "all" && matching.length === 0 && students.length > 0 && (
        <Notice tone="info" className="mb-5" title={`Nobody who plays ${instruments} is looking yet`} action={<LinkButton href="/dashboard/profile" size="sm" variant="secondary">Edit instruments</LinkButton>}>
          Here’s everyone else. You can request anyone who plays an instrument on your profile, so add any others you can teach.
        </Notice>
      )}

      {shown.length === 0 ? (
        <Empty icon={<Compass className="size-5" />} title={q ? "No students found" : "No students yet"}>
          {q ? (
            <>
              Nobody here matches “{q}”. <Link href={`/dashboard/find-students?show=${view}`} className="underline underline-offset-2">Clear the search</Link>
            </>
          ) : view === "mine" ? (
            `Nobody who plays ${instruments} is looking yet. Look at All students, or check back soon.`
          ) : (
            "Students show up here as soon as their parent approves. Check back soon."
          )}
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((s) => (
            <StudentCard key={s.id} s={s} blocked={Boolean(blocked)} />
          ))}
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-2" aria-label="Pagination">
          {page > 1 && <LinkButton href={href({ page: String(page - 1) })} variant="secondary" size="sm">Previous</LinkButton>}
          <span className="px-3 text-sm text-muted">Page {page} of {pages}</span>
          {page < pages && <LinkButton href={href({ page: String(page + 1) })} variant="secondary" size="sm">Next</LinkButton>}
        </nav>
      )}
    </>
  );
}
