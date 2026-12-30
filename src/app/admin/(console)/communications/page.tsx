import type { Metadata } from "next";
import Link from "next/link";
import { AdminPage, Panel, ago } from "@/components/admin/ui";
import { CommunicationsCompose } from "@/components/admin/communications-compose";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { byEmail, communicationsDb, withLabel, type Person } from "./data";

export const metadata: Metadata = { title: "Messages" };
const PAGE_SIZE = 50;

const choice = (p: Person) => ({ value: `${p.audience}:${p.id}`, label: `${p.name || p.email}${byEmail(p.audience) ? ` (${p.about || "their child"}’s parent)` : p.about ? ` (${p.about})` : ""}` });
const list = (people: Person[]) => people.map(choice).sort((a, b) => a.label.localeCompare(b.label));

/** Write to a tutor, a student, a parent or everyone, and read what they answered. */
export default async function CommunicationsPage({ searchParams }: PageProps<"/admin/communications">) {
  const sp = await searchParams;
  const n = Number(sp.page);
  const page = Number.isSafeInteger(n) && n > 0 && n < 10_000 ? n : 1;
  const db = await communicationsDb();
  const [everybody, threads] = await Promise.all([db.people(), db.threads(PAGE_SIZE, (page - 1) * PAGE_SIZE)]);
  const people = (everybody.data ?? []).filter((p) => p.can_message);
  const groups = [
    { label: "Tutors", options: list(people.filter((p) => p.grp === "tutors")) },
    { label: "Students", options: list(people.filter((p) => p.grp === "students")) },
    { label: "Parents", options: list(people.filter((p) => p.grp === "parents" && !byEmail(p.audience))) },
    { label: "Parents without an account (by email)", options: list(people.filter((p) => byEmail(p.audience))) },
  ].filter((g) => g.options.length);
  const asked = typeof sp.to === "string" ? sp.to : "";
  const initial = groups.some((g) => g.options.some((c) => c.value === asked)) ? asked : "";
  const unreachable = (everybody.data ?? []).length - people.length;
  const rows = threads.data ?? [];
  const pages = Math.ceil(Number(rows[0]?.total_count ?? 0) / PAGE_SIZE);

  return (
    <AdminPage title="Messages" description="Write to any tutor, student or parent, and read their answers.">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="New message">
          {everybody.data ? <CommunicationsCompose key={initial} groups={groups} families={people.filter((p) => p.audience === "family").length} tutors={people.filter((p) => p.audience === "tutor").length} initial={initial} /> : <Notice tone="danger">Couldn’t load the list of people. Refresh the page to try again.</Notice>}
          {unreachable > 0 && (
            <p className="mt-3 text-[12.5px] text-muted">
              {unreachable} student{unreachable === 1 ? " isn’t" : "s aren’t"} listed because a parent hasn’t approved yet. You can write to the parent.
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
                        <span className="truncate text-muted">{withLabel(t)}</span>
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
