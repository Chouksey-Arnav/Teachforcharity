"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { endMatch, matchStudent, remindTutorParent } from "@/app/actions/admin-match";
import { setTutorStatus } from "@/app/actions/admin";
import { AdminButton } from "@/components/admin/admin-button";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { LEVEL_INFO, slotLabel } from "@/lib/constants";
import { almost, needs, options, type Board, type Need, type Option } from "@/lib/admin/match-board";

const first = (name: string) => name.split(" ")[0];
const SHOW = 4;

/** Every waiting student, each with the tutors who teach their instrument. Match, confirm, done. */
export function MatchDesk({ board }: { board: Board }) {
  // Lives here because a student's row disappears once they're matched.
  const [done, setDone] = useState<string | null>(null);
  const list = needs(board);
  return (
    <>
      {done && (
        <div className="p-3.5 pb-0" role="status">
          <Notice tone="success">{done}</Notice>
        </div>
      )}
      {list.length ? (
        <ul className="divide-y divide-line">
          {list.map((n) => (
            <NeedRow key={`${n.student.id}:${n.subject.id}`} board={board} need={n} onDone={setDone} />
          ))}
        </ul>
      ) : (
        <p className="px-3.5 py-3 text-[13px] text-muted">Every student who can be matched has a tutor.</p>
      )}
    </>
  );
}

function NeedRow({ board, need, onDone }: { board: Board; need: Need; onDone: (m: string) => void }) {
  const { student, subject } = need;
  const all = options(board, need);
  const [more, setMore] = useState(false);
  const soon = almost(board, subject.id);
  return (
    <li className="px-3.5 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[15px] font-semibold">
          <Link href={`/admin/people/${student.family_id}`} className="underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
            {student.name}
          </Link>{" "}
          <span className="font-normal text-ink-2">
            needs a {subject.name.toLowerCase()} tutor
          </span>
        </p>
        {student.can_message && (
          <Link href={`/admin/communications?to=family:${student.id}`} className="text-[13px] text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
            Message family
          </Link>
        )}
      </div>
      <p className="mt-0.5 text-[13px] text-muted">
        {[LEVEL_INFO[subject.level]?.label, student.grade && `Grade ${student.grade}`, student.county && `${student.county} County`, `Family: ${student.family_name || student.family_email}`].filter(Boolean).join(" · ")}
      </p>
      {student.notes && <p className="mt-0.5 text-[13px] text-muted">Note: {student.notes}</p>}

      {all.length ? (
        <ul className="mt-2.5 divide-y divide-line rounded-xl border border-ink/10">
          {(more ? all : all.slice(0, SHOW)).map((o) => (
            <TutorOption key={o.tutor.id} need={need} option={o} onDone={onDone} />
          ))}
          {!more && all.length > SHOW && (
            <li className="px-3 py-2">
              <Button size="sm" variant="ghost" onClick={() => setMore(true)}>
                Show {all.length - SHOW} more
              </Button>
            </li>
          )}
        </ul>
      ) : (
        <p className="mt-2 text-[13px] text-ink-2">No approved {subject.name.toLowerCase()} tutor yet.</p>
      )}
      {soon.length > 0 && (
        <p className="mt-2 text-[13px] text-muted">
          Could teach {first(student.name)} once approved: {soon.map((t) => t.name).join(", ")}.{" "}
          <a href="#approve" className="text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
            See what they need
          </a>
        </p>
      )}
    </li>
  );
}

function TutorOption({ need, option, onDone }: { need: Need; option: Option; onDone: (m: string) => void }) {
  const { tutor, shared, teachesLevel, seats, blocked } = option;
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      setError(null);
      const r = await matchStudent({ studentId: need.student.id, tutorId: tutor.id, subjectId: need.subject.id });
      if (r?.ok) onDone(`${need.student.name} is matched with ${tutor.name}. Both were emailed.`);
      else setError(r?.error.message ?? "That didn’t work. Please try again.");
    });
  const facts = [
    shared === null ? "Free times not given" : shared.length ? `${shared.length} free time${shared.length === 1 ? "" : "s"} in common` : "No free times in common",
    teachesLevel ? null : `Doesn’t list ${LEVEL_INFO[need.subject.level]?.label.toLowerCase()} students`,
    blocked === "full" ? `Full (${tutor.students} of ${tutor.max_students} students)` : `${seats} open spot${seats === 1 ? "" : "s"}`,
    blocked === "not_accepting" ? "Not taking new students" : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5">
      <div className="min-w-0 flex-1 basis-48 text-[13px]">
        <Link href={`/admin/people/${tutor.id}`} className="text-[14px] font-semibold underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
          {tutor.name}
        </Link>
        <p className="mt-0.5 text-muted">{facts.join(" · ")}</p>
        {asking && shared && shared.length > 0 && <p className="mt-0.5 animate-fade text-ink-2">Both free: {shared.map(slotLabel).join(", ")}</p>}
        {error && (
          <p role="alert" className="mt-1 text-clay-700">
            {error}
          </p>
        )}
      </div>
      {blocked ? null : asking ? (
        <span className="flex flex-wrap items-center gap-2">
          <Button size="sm" pending={pending} onClick={go} autoFocus>
            Yes, match them
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </span>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setAsking(true)} aria-label={`Match ${need.student.name} with ${tutor.name}`}>
          Match
        </Button>
      )}
    </li>
  );
}

export function ApproveButton({ tutorId, label }: { tutorId: string; label: string }) {
  return <AdminButton label={label} variant="primary" run={() => setTutorStatus({ tutorId, status: "active" })} />;
}
export function RemindParentButton({ tutorId }: { tutorId: string }) {
  return <AdminButton label="Remind parent" doneLabel="Reminder sent" run={() => remindTutorParent(tutorId)} />;
}
export function EndMatchButton({ id }: { id: string }) {
  return <AdminButton label="End match" variant="ghost" askReason reasonPlaceholder="Reason (only you see this)" confirmLabel="End and cancel lessons" run={(reason) => endMatch({ id, reason })} />;
}
