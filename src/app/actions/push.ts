"use server";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { toActionError, type ActionState } from "@/lib/errors";
import { PUSH_COOKIE } from "@/lib/push/cookie";
import { pushConfig, pushToDevices } from "@/lib/push/send";
import { createServiceClient } from "@/lib/supabase/admin";
import { deviceLabel } from "@/lib/auth/device";
import { headers } from "next/headers";


const subscription = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().max(120), auth: z.string().max(40) }),
});

export async function savePushSubscription(input: { subscription: unknown }): Promise<ActionState> {
  const p = subscription.safeParse(input.subscription);
  if (!p.success) return { ok: false, error: { message: "This browser didn’t return a valid subscription." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: p.data.endpoint,
    p_p256dh: p.data.keys.p256dh,
    p_auth: p.data.keys.auth,
    p_label: deviceLabel((await headers()).get("user-agent")).slice(0, 60),
  });
  if (error) return { ok: false, error: toActionError(error) };
  (await cookies()).set(PUSH_COOKIE, String(data), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 400 });
  return { ok: true, message: "Notifications are on for this device." };
}

/** Does this account get notifications on this device? The browser can't tell: its own registration outlives a sign-out. */
export async function isPushDevice(endpoint: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("push_subscriptions").select("id").eq("endpoint", String(endpoint).slice(0, 1000)).maybeSingle();
  return Boolean(data);
}

export async function removePushSubscription(endpoint: string): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) return { ok: false, error: toActionError(error) };
  (await cookies()).delete(PUSH_COOKIE);
  return { ok: true, message: "Notifications are off for this device." };
}

/**
 * Sends a test notification to the device that asked, and only that one: a
 * success on someone's laptop must not look like a success on their phone.
 * `id` comes back from the service worker once the device has shown it.
 */
export async function sendTestPush(input: { endpoint: string; id: string }): Promise<ActionState> {
  const p = z.object({ endpoint: z.string().url().max(1000), id: z.string().uuid() }).safeParse(input);
  if (!p.success) return { ok: false, error: { message: "Something went wrong. Reload the page and try again." } };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, error: { message: "Sign in first." } };
  const db = createServiceClient();
  if (!db || !pushConfig()) return { ok: false, error: { message: "Notifications aren’t set up on the server right now." } };
  const { data: device, error } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", data.user.id).eq("endpoint", p.data.endpoint).maybeSingle();
  if (error) console.error("[push] test lookup failed:", error.message);
  if (!device) return { ok: false, error: { message: "This device isn’t registered any more.", code: "GONE" } };
  const r = await pushToDevices(db, [device], { title: "Notifications work", body: "You’ll get lesson and message alerts here.", url: "/dashboard", tag: `test-${p.data.id.slice(0, 8)}`, ack: p.data.id }, "high");
  if (r.sent) return { ok: true };
  return { ok: false, error: r.gone ? { message: "This device’s registration had expired.", code: "GONE" } : { message: "The notification service didn’t accept it. Try again in a minute." } };
}
