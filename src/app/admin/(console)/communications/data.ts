import "server-only";
import { adminDb } from "@/lib/admin/session";

export type Thread = {
  /** family_name is who the conversation is with; student_name is who it's about, if anyone. */
  audience: "tutor" | "student" | "parent" | "tutor_parent" | "student_parent";
  thread_id: string; student_id: string | null; student_name: string | null; family_name: string | null;
  last_message_at: string | null; last_body: string | null; unread_admin: boolean;
};
export type ThreadListItem = Thread & { total_count: number | string };
export type ThreadDetail = Thread & { can_reply: boolean; contact: string | null };
/** Someone the admin can write to. `${audience}:${id}` is what sendProgramMessage() takes. */
export type Person = { grp: "tutors" | "students" | "parents"; audience: "tutor" | "family" | "parent" | "tutor_parent" | "student_parent"; id: string; name: string; about: string | null; email: string; can_message: boolean };
export type Message = { id: string; sender_name: string | null; sender_side: "admin" | "family"; body: string; created_at: string };
/** Parents without an account are written to by email, and their child doesn't see it. */
export const byEmail = (audience: string) => audience === "tutor_parent" || audience === "student_parent";
/** Who a conversation is with, next to their name. */
export function withLabel(t: Thread): string {
  if (byEmail(t.audience)) return `${t.student_name || (t.audience === "tutor_parent" ? "a tutor" : "a student")}’s parent, by email`;
  if (t.audience === "parent") return t.student_name ? `about ${t.student_name}` : "Parent";
  return t.audience === "student" ? "Student" : "Tutor";
}
type Result<T> = { data: T[] | null; error: { message: string } | null };

// These RPCs are deployed alongside this workspace. Keep their contract local until
// the generated Supabase types are regenerated from the migrated database.
export async function communicationsDb() {
  const db = await adminDb();
  const rpc = db.rpc.bind(db) as unknown as <T>(name: string, args: Record<string, string | number>) => Promise<Result<T>>;
  return {
    people: () => rpc<Person>("admin_comms_people", {}),
    threads: (limit: number, offset: number) => rpc<ThreadListItem>("admin_comms_threads", { p_limit: limit, p_offset: offset }),
    thread: (thread: string) => rpc<ThreadDetail>("admin_comms_thread", { p_thread: thread }),
    messages: (thread: string) => rpc<Message>("admin_comms_messages", { p_thread: thread }),
  };
}
