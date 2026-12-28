import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { AdminPage, Empty, JumpBar, Panel, PersonLink, ago, when } from "@/components/admin/ui";
import { ApproveButton, EndMatchButton, MatchDesk, RemindParentButton } from "@/components/admin/match-desk";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { adminDb } from "@/lib/admin/session";
import { getBoard } from "@/lib/admin/board";
import { approvals, missing, needs, notReady } from "@/lib/admin/match-board";

export const metadata: Metadata = { title: "Match & approve" };

const messageLink = "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-2 hover:bg-paper-2 hover:text-ink";

/** The two decisions the admin makes, on one page: who may teach, and who teaches whom. */
export default async function MatchPage() {
  const db = await adminDb();
  const [board, { data: settings }] = await Promise.all([getBoard(), db.from("app_settings").select("require_tutor_approval").maybeSingle()]);
  if (!board)
    return (
      <AdminPage title="Match & approve">
        <Notice tone="danger">Couldn’t load your students and tutors. Refresh the page to try again.</Notice>
      </AdminPage>
    );
  const waiting = needs(board);
  const tutors = approvals(board);
  const stuck = notReady(board);

  return (
    <AdminPage title="Match & approve" description="You decide who teaches whom. Both sides are emailed as soon as you match them.">
      <JumpBar
        items={[
          { href: "#match", label: `Match students (${waiting.length})` },
          { href: "#approve", label: `Approve tutors (${tutors.length})` },
          { href: "#current", label: `Current matches (${board.pairs.length})` },
        ]}
      />

      <div className="grid gap-4">
        <Panel id="match" title="Match students" flush>
          <MatchDesk board={board} />
          {stuck.length > 0 && (
            <div className="border-t border-ink/[0.08] px-3.5 py-3 text-[13px] text-muted">
              <p className="font-medium text-ink-2">Can’t be matched yet</p>
              <ul className="mt-1 space-y-1">
                {stuck.map(({ student, why }) => (
                  <li key={student.id}>
                    <PersonLink id={student.family_id} name={student.name} /> · {why === "parent" ? "waiting for a parent to approve (we remind them by email)" : "hasn’t picked an instrument"}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel id="approve" title="Approve tutors" flush>
          {tutors.length ? (
            <ul className="divide-y divide-line">
              {tutors.map((t) => {
                const todo = missing(t);
                return (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-3">
                    <div className="min-w-0 text-[13px]">
                      <p className="flex flex-wrap items-center gap-2 text-[14px]">
                        <PersonLink id={t.id} name={t.name} />
                        {t.status === "paused" ? <Badge tone="clay">Paused</Badge> : todo.length ? <Badge tone="brass">Waiting on them</Badge> : <Badge tone="pine">Ready to approve</Badge>}
                      </p>
                      <p className="mt-0.5 text-muted">{[t.subjects.map((s) => s.name).join(", ") || "No instrument yet", t.grade && `Grade ${t.grade}`, t.school].filter(Boolean).join(" · ")}</p>
                      {todo.length > 0 && <p className="mt-0.5 text-ink-2">Still needs: {todo.join(", ")}</p>}
                      {!t.parent_approved && t.parent_email && (
                        <p className="mt-0.5 break-words text-muted">
                          {t.parent_name || "Parent"} ({t.parent_email}) · last emailed {ago(t.parent_asked_at)}
                        </p>
                      )}
                      {!t.parent_approved && !t.parent_email && <p className="mt-0.5 text-muted">No parent email yet, so there’s nobody to remind. Message the tutor to finish signing up.</p>}
                      {t.status === "paused" && t.reason && <p className="mt-0.5 text-muted">Paused: {t.reason}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!todo.length && <ApproveButton tutorId={t.id} label={t.status === "paused" ? "Reactivate" : "Approve"} />}
                      {t.status === "pending" && !t.parent_approved && t.parent_email && <RemindParentButton tutorId={t.id} />}
                      <Link href={`/admin/communications?to=tutor:${t.id}`} className={messageLink}>
                        <MessageSquare className="size-3.5" /> Message
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-3.5 py-3 text-[13px] text-muted">Every tutor is approved.</p>
          )}
          <p className="border-t border-ink/[0.08] px-3.5 py-2.5 text-[12.5px] text-muted">
            {settings?.require_tutor_approval
              ? "Tutors wait here for you once their parent approves."
              : "Right now tutors are approved automatically once their parent says yes and the account check passes."}{" "}
            <Link href="/admin/settings" className="text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
              Change this
            </Link>
          </p>
        </Panel>

        <Panel id="current" title="Current matches" flush>
          {board.pairs.length ? (
            <ul className="divide-y divide-line">
              {board.pairs.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-3">
                  <div className="min-w-0 text-[13px]">
                    <p className="text-[14px]">
                      <PersonLink id={p.family_id} name={p.student_name} /> with <PersonLink id={p.tutor_id} name={p.tutor_name} />
                    </p>
                    <p className="mt-0.5 text-muted">
                      {p.subject} · {p.lessons} lesson{p.lessons === 1 ? "" : "s"} · {p.next_lesson ? `next ${when(p.next_lesson)}` : "nothing booked"} · matched {ago(p.started)}
                    </p>
                  </div>
                  <EndMatchButton id={p.id} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="p-3.5">
              <Empty>No matches yet. They show up here as you make them.</Empty>
            </div>
          )}
          <p className="border-t border-ink/[0.08] px-3.5 py-2.5 text-[12.5px] text-muted">A match with no lessons for 45 days ends by itself, and the student comes back to the list above.</p>
        </Panel>
      </div>
    </AdminPage>
  );
}
