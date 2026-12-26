"use server";
import { redirect } from "next/navigation";
import { switchAccount } from "@/lib/admin/switch";
import { logAppEvent } from "@/lib/audit";
import { safeNext } from "@/lib/redirect";

const inside = (next: string, root: string) => next === root || next.startsWith(`${root}/`) || next.startsWith(`${root}?`);

/** Tutor → admin console. If the 30 days are up, the admin password is asked for once more. */
export async function switchToAdmin(form: FormData) {
  const raw = safeNext(form.get("next"), "/admin");
  const next = inside(raw, "/admin") ? raw : "/admin";
  const id = await switchAccount("admin");
  if (!id) redirect(`/admin/login?password=1&next=${encodeURIComponent(next)}`);
  await logAppEvent(id, "admin.switch_in", "admin", id);
  redirect(next);
}

/** Admin console → the same person's tutor account. If it can't, they sign in to it and it's remembered again. */
export async function switchToTutor(form: FormData) {
  const raw = safeNext(form.get("next"));
  const next = inside(raw, "/dashboard") ? raw : "/dashboard";
  const id = await switchAccount("tutor");
  if (!id) redirect(`/login?add=tutor&next=${encodeURIComponent(next)}`);
  await logAppEvent(id, "admin.switch_out", "profile", id);
  redirect(next);
}
