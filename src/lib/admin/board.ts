import "server-only";
import { cache } from "react";
import { adminDb } from "@/lib/admin/session";
import { needs, options, readyToApprove, type Board } from "./match-board";

/** The students, tutors and matches behind the admin's Match and Messages pages. Read once per request. Null if it can't load. */
export const getBoard = cache(async (): Promise<Board | null> => {
  const db = await adminDb();
  const { data, error } = await db.rpc("admin_match_board");
  if (error) {
    console.error("[admin] match board:", error.message);
    return null;
  }
  return data as unknown as Board;
});

/** What's waiting on the admin: matches they could make now, tutors ready to approve, and unread answers. */
export const adminTodo = cache(async () => {
  const db = await adminDb();
  const [board, { data: threads }] = await Promise.all([getBoard(), db.rpc("admin_comms_threads", { p_limit: 100 })]);
  const waiting = board ? needs(board) : [];
  return {
    waiting: waiting.length,
    match: board ? waiting.filter((n) => options(board, n).some((o) => !o.blocked)).length : 0,
    approve: board ? readyToApprove(board).length : 0,
    unapproved: board ? board.tutors.filter((t) => t.status === "pending").length : 0,
    unread: (threads ?? []).filter((t) => t.unread_admin).length,
  };
});
