import "server-only";
import { createHash } from "node:crypto";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { pushContent, type PushContent } from "./content";

export function pushConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || (process.env.NEXT_PUBLIC_CONTACT_EMAIL ? `mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL}` : "");
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

type Device = { id: string; endpoint: string; p256dh: string; auth: string };

/**
 * Buzzes the recipient's opted-in devices for an email that was just sent.
 * Best effort: never throws, and never affects the email. Dead subscriptions
 * (the browser unsubscribed or the app was removed) are deleted.
 *
 * The lookup is a database function on purpose: in production the server key
 * can't read `profiles`, and a direct read there fails without throwing.
 */
export async function pushForEmail(db: SupabaseClient<Database>, toEmail: string, template: string, payload: Record<string, unknown>): Promise<number> {
  const content = pushConfig() ? pushContent(template, payload) : null;
  if (!content) return 0;
  try {
    const { data, error } = await db.rpc("push_devices_for_email", { p_email: toEmail });
    if (error) throw new Error(error.message);
    return (await pushToDevices(db, data ?? [], content, URGENT.has(template) ? "high" : "normal")).sent;
  } catch (e) {
    console.error("[push] lookup failed:", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Someone is waiting on an answer, or a lesson is close. */
const URGENT = new Set(["new_message", "session_reminder", "tutor_request", "session_requested", "session_proposed", "session_countered"]);

/**
 * The tag as a push "topic", so a newer notification replaces an older one still waiting to be delivered.
 * Apple decodes topics as base64 and refuses the whole notification (400 BadWebPushTopic) when that fails,
 * which plain text of the wrong length does ("test-1a2b3c4d"). 24 hashed bytes are always 32 valid characters.
 */
export const pushTopic = (tag: string) => createHash("sha256").update(tag).digest().subarray(0, 24).toString("base64url");

export interface PushResult {
  /** How many devices' push services accepted it. That isn't proof the device showed it. */
  sent: number;
  /** Devices that are gone for good and were forgotten. */
  gone: number;
}

export async function pushToDevices(db: SupabaseClient<Database>, devices: Device[], content: PushContent, urgency: "high" | "normal" = "normal"): Promise<PushResult> {
  const cfg = pushConfig();
  const result: PushResult = { sent: 0, gone: 0 };
  if (!cfg) return result;
  const body = JSON.stringify(content);
  await Promise.all(
    devices.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, body, {
          vapidDetails: cfg,
          TTL: 60 * 60 * 12,
          urgency,
          topic: pushTopic(content.tag),
          timeout: 8000,
        });
      } catch (e) {
        const { statusCode: status, body: reason } = e as { statusCode?: number; body?: string };
        console.error("[push] a device failed:", status ?? (e instanceof Error ? e.message : e), (reason ?? "").slice(0, 200));
        if (status === 404 || status === 410) {
          result.gone++;
          const { error } = await db.from("push_subscriptions").delete().eq("id", d.id);
          if (error) console.error("[push] couldn't forget a device:", error.message);
        }
        return;
      }
      result.sent++;
      const { error } = await db.from("push_subscriptions").update({ last_sent_at: new Date().toISOString() }).eq("id", d.id);
      if (error) console.error("[push] couldn't record a send:", error.message);
    }),
  );
  return result;
}
