import "server-only";
import { adminDb } from "@/lib/admin/session";

export type Thread = {
  /** Null in a tutor's conversation, where family_name is the tutor's name. */
  thread_id: string; student_id: string | null; student_name: string | null; family_name: string | null;
  last_message_at: string | null; last_body: string | null; unread_admin: boolean;
};
export type ThreadListItem = Thread & { total_count: number | string };
export type ThreadDetail = Thread & { can_reply: boolean };
export type Message = { id: string; sender_name: string | null; sender_side: "admin" | "family"; body: string; created_at: string };
type Result<T> = { data: T[] | null; error: { message: string } | null };

// These RPCs are deployed alongside this workspace. Keep their contract local until
// the generated Supabase types are regenerated from the migrated database.
export async function communicationsDb() {
  const db = await adminDb();
  const rpc = db.rpc.bind(db) as unknown as <T>(name: string, args: Record<string, string | number>) => Promise<Result<T>>;
  return {
    threads: (limit: number, offset: number) => rpc<ThreadListItem>("admin_comms_threads", { p_limit: limit, p_offset: offset }),
    thread: (thread: string) => rpc<ThreadDetail>("admin_comms_thread", { p_thread: thread }),
    messages: (thread: string) => rpc<Message>("admin_comms_messages", { p_thread: thread }),
  };
}
