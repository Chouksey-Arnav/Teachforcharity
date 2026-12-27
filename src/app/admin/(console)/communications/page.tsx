import type { Metadata } from "next";
import Link from "next/link";
import { AdminPage, Panel, ago } from "@/components/admin/ui";
import { CommunicationsCompose } from "@/components/admin/communications-compose";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getBoard } from "@/lib/admin/board";
import { communicationsDb } from "./data";

export const metadata: Metadata = { title: "Messages" };
const PAGE_SIZE = 50;

/** Write to a family, a tutor or everyone, and read what they answered. */
export default async function CommunicationsPage({ searchParams }: PageProps<"/admin/communications">) {
  const sp = await searchParams;
  const n = Number(sp.page);
  const page = Number.isSafeInteger(n) && n > 0 && n < 10_000 ? n : 1;
  const db = await communicationsDb();
  const [board, threads] = await Promise.all([getBoard(), db.threads(PAGE_SIZE, (page - 1) * PAGE_SIZE)]);
  const choices = {
    families: (board?.students ?? []).filter((s) => s.can_message).map((s) => ({ value: `family:${s.id}`, label: `${s.family_name || s.family_email} (${s.name})` })).sort((a, b) => a.label.localeCompare(b.label)),
    tutors: (board?.tutors ?? []).map((t) => ({ value: `tutor:${t.id}`, label: t.name || t.email })),
  };
  const asked = typeof sp.to === "string" ? sp.to : "";
  const initial = [...choices.families, ...choices.tutors].some((c) => c.value === asked) ? asked : "";
  const unreachable = (board?.students ?? []).filter((s) => !s.can_message).length;
  const rows = threads.data ?? [];
  const pages = Math.ceil(Number(rows[0]?.total_count ?? 0) / PAGE_SIZE);

  return (
    <AdminPage title="Messages" description="Write to families and tutors, and read their answers.">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="New message">
          {board ? <CommunicationsCompose key={initial} choices={choices} initial={initial} /> : <Notice tone="danger">Couldn’t load the list of people. Refresh the page to try again.</Notice>}
          {unreachable > 0 && (
            <p className="mt-3 text-[12.5px] text-muted">
              {unreachable} student{unreachable === 1 ? " isn’t" : "s aren’t"} listed because a parent hasn’t approved yet.
            </p>
          )}
        </Panel>
        <Panel title="Conversations" flush>
          {threads.error ? (
            <div className="p-3.5">
              <Notice tone="danger">Couldn’t load conversations. Refresh the page to try again.</Notice>
            </div>
          ) : rows.length ? (
            <ul className="divide-y divide-line">
              {rows.map((t) => (
                <li key={t.thread_id}>
                  <Link href={`/admin/communications/${t.thread_id}`} className="block px-3.5 py-2.5 text-[13px] hover:bg-paper">
                    <span className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-semibold">{t.family_name || "Unnamed"}</span>
                        <span className="shrink-0 text-muted">{t.student_id ? `about ${t.student_name}` : "Tutor"}</span>
                        {t.unread_admin && <Badge tone="brass" dot>New</Badge>}
                      </span>
                      <span className="shrink-0 text-xs text-muted">{ago(t.last_message_at)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-ink-2">{t.last_body}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3.5 py-3 text-[13px] text-muted">{page > 1 ? "Nothing on this page." : "No conversations yet."}</p>
          )}
          {(page > 1 || page < pages) && (
            <nav aria-label="Conversation pages" className="flex gap-2 border-t border-line p-3">
              {page > 1 && <LinkButton href={`/admin/communications?page=${page - 1}`} variant="secondary" size="sm">Newer</LinkButton>}
              {page < pages && <LinkButton href={`/admin/communications?page=${page + 1}`} variant="secondary" size="sm">Older</LinkButton>}
            </nav>
          )}
        </Panel>
      </div>
    </AdminPage>
  );
}
