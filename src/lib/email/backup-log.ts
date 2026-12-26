import "server-only";
import type { createServiceClient } from "../supabase/admin";
import type { EmailProvider } from "./provider";

/**
 * Records in the Activity log that the backup sent an email because the main
 * sender failed. Otherwise everything looks healthy while the main sender is
 * broken. Never pass an address or a code.
 */
export async function logBackupUsed(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  { id, template, provider, backup, error }: { id?: string; template: string; provider: EmailProvider["name"]; backup: EmailProvider["name"]; error: unknown },
): Promise<void> {
  const reason = error instanceof Error ? error.message : String(error);
  const { error: logErr } = await supabase.rpc("log_app_event", {
    p_actor: null as unknown as string,
    p_action: "email.backup_used",
    p_target_type: "email",
    p_target_id: (id ?? null) as unknown as string,
    p_data: { template, provider, backup, reason: reason.slice(0, 200) } as never,
  });
  if (logErr) console.error("[email] could not log the use of the backup sender:", logErr.message);
}
