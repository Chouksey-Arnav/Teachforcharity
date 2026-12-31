"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/errors";
import { ADMIN_COOKIE, adminCookieKey, adminCookieOptions, makeAdminCookie } from "@/lib/admin/gate";
import { rememberTutor, signedInUserId } from "@/lib/admin/switch";
import { logAppEvent } from "@/lib/audit";
import { currentHandOff, forgetHandOff } from "@/lib/auth/hand-off";
import { recordSignInDevice } from "@/lib/auth/sign-in-device";
import { startAccount } from "@/lib/auth/start-account";
import { safeNext } from "@/lib/redirect";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** The browser has spent the token (src/lib/auth/hand-off.ts): check it's really that account, then do what the server would have done. */
export async function finishHandOff(): Promise<ActionState> {
  const h = await currentHandOff();
  if (!h || (await signedInUserId()) !== h.userId) return { ok: false, error: { message: "We couldn’t finish signing you in. Please start again.", code: "HAND_OFF_FAILED" } };

  await forgetHandOff();
  if (h.newAccount) await startAccount(await createClient(), h.newAccount);
  if (h.pair) await rememberTutor(h.pair.adminId, h.pair.tutorId);
  if (h.leaving) await createServiceClient()?.auth.admin.signOut(h.leaving, "local").catch(() => {});
  else await recordSignInDevice(h.userId);
  if (h.console) {
    const key = adminCookieKey();
    if (key) (await cookies()).set(ADMIN_COOKIE, makeAdminCookie(h.userId, key), adminCookieOptions());
  }
  if (h.log) await logAppEvent(h.userId, h.log.action, h.log.target, h.userId, h.log.data);
  redirect(safeNext(h.next));
}
