import { LiveRefresh } from "@/components/dashboard/live-refresh";
import { StaffMessages } from "@/app/dashboard/messages/staff/[id]/messages";
import { Reply } from "@/app/dashboard/messages/staff/[id]/reply";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

/**
 * Messages from the program team, for someone who hasn't finished signing up. The dashboard
 * (and the link in the email) sends them here, so this is where they read and answer.
 */
export async function ProgramMessages() {
  const viewer = await getViewer();
  if (!viewer || viewer.onboarded) return null;
  const supabase = await createClient();
  const { data: threads } = await supabase.rpc("family_comms_threads");
  if (!threads?.length) return null;
  const conversations = await Promise.all(
    threads.map(async (t) => {
      const { data } = await supabase.rpc("family_comms_messages", { p_thread: t.thread_id });
      if (data?.length && t.unread) await supabase.rpc("family_comms_mark_read", { p_thread: t.thread_id });
      return { ...t, messages: data ?? [] };
    }),
  );
  return (
    <>
      {conversations.filter((c) => c.messages.length).map((c) => (
        <section key={c.thread_id} aria-label="Messages from Teach for a Cause" className="mb-8 overflow-hidden rounded-2xl border border-line bg-card">
          <header className="border-b border-line px-4 py-3">
            <h2 className="font-semibold">Message from Teach for a Cause</h2>
            <p className="text-xs text-muted">{c.student_name ? `About ${c.student_name}. ` : ""}You can answer here, then carry on signing up below.</p>
          </header>
          <div role="log" aria-label="Messages" tabIndex={0} className="max-h-80 overflow-y-auto bg-paper/50 p-4">
            <StaffMessages messages={c.messages} />
          </div>
          <Reply threadId={c.thread_id} />
        </section>
      ))}
      <LiveRefresh userId={viewer.id} />
    </>
  );
}
