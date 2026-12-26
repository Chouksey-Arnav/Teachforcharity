import "server-only";
import { createServiceClient } from "../supabase/admin";
import { renderEmail } from "./templates";
import { emailProvider, sendWithBackup } from "./provider";
import { pushForEmail } from "../push/send";

export interface DrainResult {
  configured: boolean;
  provider: string;
  missing: string[];
  claimed: number;
  sent: number;
  failed: number;
}

/** Each email is its own SMTP connection, and mail servers limit how many can be open at once. */
const BATCH = 10;
/** Stop claiming after this long, so a slow mail server can't leave claimed emails behind when the function's time runs out. */
const MAX_CLAIM_MS = 15_000;

/**
 * Sends queued emails. Safe to call concurrently from many requests: rows are
 * claimed with FOR UPDATE SKIP LOCKED, definite failures retry with exponential
 * backoff (up to 5 attempts), and a message whose delivery state is unknown
 * (the connection dropped mid-message, or the sent state couldn't be recorded) is never resent automatically.
 */
export async function drainOutbox(maxBatches = 8): Promise<DrainResult> {
  const supabase = createServiceClient();
  const provider = emailProvider();
  const missing = [...(supabase ? [] : ["SUPABASE_SERVICE_ROLE_KEY"]), ...provider.missingConfig()];
  const result: DrainResult = { configured: missing.length === 0, provider: provider.name, missing, claimed: 0, sent: 0, failed: 0 };
  if (!supabase || missing.length) return result;

  const startedAt = Date.now();
  for (let batch = 0; batch < maxBatches && Date.now() - startedAt < MAX_CLAIM_MS; batch++) {
    const { data: rows, error } = await supabase.rpc("claim_outbox", { p_limit: BATCH });
    if (error) {
      console.error("[email] claim_outbox failed", error.message);
      break;
    }
    if (!rows || rows.length === 0) break;
    result.claimed += rows.length;

    await Promise.all(
      rows.map(async (row) => {
        const email = renderEmail(row.template, (row.payload ?? {}) as Record<string, unknown>);
        let sent = false;
        let unknown = false;
        let error = "";
        try {
          if (!email) throw new Error(`Unknown email template: ${row.template}`);
          const msg = { to: row.to_email, toName: row.to_name, email };
          // Bulk outreach waits for the main sender rather than going out from the backup mailbox.
          if (row.template === "form_outreach") await provider.send(msg);
          else {
            const r = await sendWithBackup(msg, { provider });
            if (!r.ok) {
              unknown = r.unknown;
              throw r.error;
            }
            if (r.mainError) {
              const reason = r.mainError instanceof Error ? r.mainError.message : String(r.mainError);
              // Otherwise the queue looks healthy while the main sender is broken.
              const { error: logErr } = await supabase.rpc("log_app_event", {
                p_actor: null as unknown as string,
                p_action: "email.backup_used",
                p_target_type: "email",
                p_target_id: String(row.id),
                p_data: { template: row.template, provider: provider.name, backup: r.via, reason: reason.slice(0, 200) } as never,
              });
              if (logErr) console.error("[email] could not log the use of the backup sender:", logErr.message);
            }
          }
          sent = true;
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
          // e.g. a timeout after handing the message over: it may have been delivered.
          unknown ||= provider.isAmbiguousFailure(e);
          console.error(`[email] #${row.id} (${row.template}) failed:`, error);
        }
        if (unknown) {
          result.failed++;
          return; // left in "sending"; claim_outbox surfaces it as failed-unknown
        }
        // Record the outcome. Once the provider has accepted a message, a failure here must
        // never lead to a resend: retry the bookkeeping, and if it still fails the
        // row stays "sending" and claim_outbox marks it failed-unknown, not queued.
        for (let attempt = 0; attempt < 3; attempt++) {
          const { error: finishErr } = await supabase.rpc("finish_outbox", { p_id: row.id, p_ok: sent, p_error: sent ? undefined : error });
          if (!finishErr) break;
          console.error(`[email] #${row.id} could not record ${sent ? "sent" : "failure"}:`, finishErr.message);
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        }
        if (sent) {
          result.sent++;
          // Only after a definite send, so a retried email never buzzes twice.
          await pushForEmail(supabase, row.to_email, row.template, (row.payload ?? {}) as Record<string, unknown>);
        } else result.failed++;
      }),
    );
    if (rows.length < BATCH) break;
  }
  return result;
}
