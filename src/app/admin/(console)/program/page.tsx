import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { Eye, EyeOff } from "lucide-react";
import { adminDb } from "@/lib/admin/session";
import { getBoard } from "@/lib/admin/board";
import { ParentApproval } from "@/components/admin/parent-approval";
import { isMissingFunction } from "@/lib/admin/setup";
import { AdminPage, Empty, JumpBar, Panel, PersonLink, Stat } from "@/components/admin/ui";
import { CopyLink } from "@/components/admin/copy-link";
import { Badge, type Tone } from "@/components/ui/badge";
import { formatDate } from "@/lib/time";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Everything in one place" };

type Board = {
  totals: { label: string; total: number; meaning: string }[];
  instruments: { name: string; family: string; students: number; tutors: number; joining: number; waitlist: number; status: string }[];
  students: { label: string; name: string; person: string | null; grade: number | string | null; instruments: string | null; levels: string | null; waiver: boolean; tutors: number; lessons: number; status: string; joined: string }[];
  tutors: { label: string; name: string; person: string | null; grade: number | string | null; instruments: string | null; students: number; max_students: number; lessons: number; minutes: number; status: string; joined: string }[];
  lessons: { label: string; when: string; student: string; student_name: string; tutor: string; tutor_name: string; instrument: string; minutes: number; status: string }[];
};

const GOOD = new Set(["Taking lessons", "First lesson booked", "Ready to teach", "Ready to book", "Covered", "Signed", "Booked", "Finished", "Confirmed by family", "Hours counted"]);
const STOPPED = new Set(["Removed", "Inactive", "Paused", "Needs a tutor", "Cancelled", "Declined", "Disputed"]);
const tone = (s: string): Tone => (GOOD.has(s) ? "pine" : STOPPED.has(s) ? "clay" : "brass");
const day = (iso: string) => formatDate(iso);
const hours = (minutes: number) => (minutes / 60).toFixed(1).replace(/\.0$/, "");

function Table({ caption, head, rows, empty }: { caption: string; head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="px-3.5 py-3 text-[13px] text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full text-left text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-ink/[0.08] text-[12px] text-muted">
            {head.map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-3.5 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="whitespace-nowrap px-3.5 py-2 tabular-nums">
                  {c ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The whole program on one page. Names are hidden until an admin asks for them,
 * so a screenshot never shows a child's name by accident. The same tables are in
 * Supabase (schema "overview").
 */
export default async function ProgramPage({ searchParams }: PageProps<"/admin/program">) {
  const names = (await searchParams).names === "1";
  const db = await adminDb();
  const [{ data, error }, people] = await Promise.all([db.rpc("admin_program_board"), getBoard()]);
  const tutors = new Map((people?.tutors ?? []).map((t) => [t.id, t]));
  const url = `${SITE.url}/signup?role=family`;
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).catch(() => null);
  const b = data as unknown as Board | null;

  const signup = (
    <Panel id="signup" title="Sign-up link for families" className="mt-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {/* Library-generated SVG from our own URL; no user input reaches it. */}
        {qr && <div className="size-28 shrink-0 rounded-lg bg-white p-1" role="img" aria-label="QR code that opens the family sign-up page" dangerouslySetInnerHTML={{ __html: qr }} />}
        <div className="min-w-0 flex-1">
          <p className="mb-2 max-w-2xl text-[13px] leading-relaxed text-ink-2">
            Send this to parents. It opens the two-minute sign-up: grade, instrument, approve. Then you match them with a tutor. A parent has to do it, because students are under 18.
          </p>
          <CopyLink url={url} label="Family sign-up link" />
        </div>
      </div>
    </Panel>
  );

  if (error || !b)
    return (
      <AdminPage title="Everything in one place">
        <Empty>
          {isMissingFunction(error)
            ? "This page needs one database update. Run supabase/migrations/20261222224537_quick_signup_and_overview.sql on Supabase, then reload."
            : "The program board couldn’t be loaded. Reload the page to try again."}
        </Empty>
        {signup}
      </AdminPage>
    );

  const who = (r: { label: string; name: string; person: string | null }) => (names ? <PersonLink id={r.person} name={r.name} /> : <span className="font-medium">{r.label}</span>);
  const parent = (id: string | null) => {
    const t = id ? tutors.get(id) : undefined;
    return t ? <ParentApproval tutor={t} /> : null;
  };
  const badge = (s: string) => <Badge tone={tone(s)}>{s}</Badge>;

  return (
    <AdminPage
      title="Everything in one place"
      description={names ? "Names are showing. Hide them before you take a screenshot." : "Names are hidden, so this page is safe to screenshot."}
      actions={
        <Link href={names ? "/admin/program" : "/admin/program?names=1"} className="lm-btn lm-btn-glass lm-btn-sm" replace scroll={false}>
          {names ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />} {names ? "Hide names" : "Show names"}
        </Link>
      }
    >
      <JumpBar
        items={[
          { href: "#instruments", label: "Instruments" },
          { href: "#students", label: "Students" },
          { href: "#tutors", label: "Tutors" },
          { href: "#lessons", label: "Lessons" },
          { href: "#signup", label: "Sign-up link" },
        ]}
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {b.totals.map((t) => (
          <Stat key={t.label} label={t.label} value={t.total} hint={<span className="block whitespace-normal leading-snug">{t.meaning}</span>} />
        ))}
      </div>

      <div className="mt-4 space-y-4">
        <Panel id="instruments" title="Instruments" flush>
          <Table
            caption="Instruments"
            head={["Instrument", "Students", "Tutors ready", "Tutors joining", "On the waitlist", "Status"]}
            rows={b.instruments.map((i) => [<span key="n" className="font-medium">{i.name}</span>, i.students, i.tutors, i.joining, i.waitlist, badge(i.status)])}
            empty="No instruments in use yet."
          />
        </Panel>
        <Panel id="students" title={`Students (${b.students.length})`} flush>
          <Table
            caption="Students"
            head={["Student", "Grade", "Instrument", "Level", "Waiver", "Tutors", "Lessons finished", "Status", "Joined"]}
            rows={b.students.map((s) => [who(s), s.grade, s.instruments, s.levels, badge(s.waiver ? "Signed" : "Not yet"), s.tutors, s.lessons, badge(s.status), day(s.joined)])}
            empty="No students yet. Share the sign-up link below."
          />
        </Panel>
        <Panel id="tutors" title={`Tutors (${b.tutors.length})`} flush>
          <Table
            caption="Tutors"
            head={["Tutor", "Grade", "Teaches", "Students now", "Lessons finished", "Volunteer hours", "Status", "Parent", "Joined"]}
            rows={b.tutors.map((t) => [who(t), t.grade, t.instruments, `${t.students} of ${t.max_students}`, t.lessons, hours(t.minutes), badge(t.status), parent(t.person), day(t.joined)])}
            empty="No tutors yet."
          />
        </Panel>
        <Panel id="lessons" title="Lessons" flush>
          <Table
            caption="Lessons"
            head={["Lesson", "When (Eastern)", "Student", "Tutor", "Instrument", "Minutes", "Status"]}
            rows={b.lessons.map((l) => [l.label, l.when, names ? l.student_name : l.student, names ? l.tutor_name : l.tutor, l.instrument, l.minutes, badge(l.status)])}
            empty="No lessons yet. They show up here as soon as a family asks for a time."
          />
        </Panel>
      </div>
      {signup}
    </AdminPage>
  );
}
