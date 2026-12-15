"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/** One-click unsubscribe for form sign-ups. Anyone with the emailed link can use it; the database matches the token. */
export async function unsubscribeFormContact(token: string): Promise<boolean> {
  if (!z.string().uuid().safeParse(token).success) return false;
  const db = await createClient();
  const { data, error } = await db.rpc("form_contact_unsubscribe", { p_token: token });
  if (error) {
    console.error("[outreach] unsubscribe failed:", error.message);
    return false;
  }
  return Boolean(data);
}
