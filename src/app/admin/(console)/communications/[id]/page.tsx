import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AdminPage, Empty, Panel, when } from "@/components/admin/ui";
import { CommunicationsCompose } from "@/components/admin/communications-compose";
import { CommunicationsRead } from "@/components/admin/communications-read";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/cn";
import { byEmail, communicationsDb, withLabel } from "../data";

export const metadata: Metadata = { title: "Conversation" };

export default async function CommunicationThreadPage({ params }: PageProps<"/admin/communications/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const db = await communicationsDb();
  const [threadResult, messagesResult] = await Promise.all([db.thread(id), db.messages(id)]);
  const thread = threadResult.data?.[0];
  if (!threadResult.error && !thread) notFound();
  const failed = threadResult.error || messagesResult.error || !thread;
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/admin/communications" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Messages
      </Link>
      {failed ? (
        <Notice tone="danger">Couldn’t load this conversation. Refresh the page to try again.</Notice>
      ) : (
        <AdminPage title={thread.family_name || "Conversation"} description={[withLabel(thread).replace(/^a/, "A"), byEmail(thread.audience) && thread.contact].filter(Boolean).join(" · ")}>
          {thread.unread_admin && <CommunicationsRead threadId={id} />}
          <Panel>
            {messagesResult.data?.length ? (
              <ol className="space-y-3">
                {messagesResult.data.map((m) => (
                  <li key={m.id} className={cn("flex", m.sender_side === "admin" ? "justify-end" : "justify-start")}>
                    <div className={cn("max-w-[90%] rounded-2xl px-3.5 py-2 text-[13.5px] sm:max-w-[80%]", m.sender_side === "admin" ? "bg-mint/55" : "bg-paper-2")}>
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
                      <p className="mt-1 text-xs text-muted">
                        {m.sender_name || (m.sender_side === "admin" ? "Admin" : thread.family_name)} · {when(m.created_at)} ET
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>No messages yet.</Empty>
            )}
            <div className="mt-4 border-t border-line pt-4">
              {thread.can_reply ? (
                <CommunicationsCompose to={`thread:${id}`} email={byEmail(thread.audience)} tutor={thread.audience === "tutor"} />
              ) : (
                <Notice tone="info">You can’t reply here right now: the account was removed, moved to another family, a parent’s approval ended, or there’s no parent email any more.</Notice>
              )}
            </div>
          </Panel>
        </AdminPage>
      )}
    </div>
  );
}
