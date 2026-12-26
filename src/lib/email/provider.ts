import "server-only";
import type { RenderedEmail } from "./templates";
import { brevoProvider } from "./brevo";
import { brevoSmtpProvider } from "./brevo-smtp";
import { smtpProvider } from "./smtp";

export interface OutgoingEmail {
  to: string;
  toName?: string | null;
  email: RenderedEmail;
  /** A label for the provider's logs ("otp" for sign-in codes). */
  tag?: string;
}

export interface EmailProvider {
  name: "brevo-smtp" | "brevo" | "smtp";
  /** Env vars this provider still needs (empty = ready). */
  missingConfig(): string[];
  send(msg: OutgoingEmail): Promise<void>;
  /** True when a failure may still have been delivered, so it must not be retried automatically. */
  isAmbiguousFailure(e: unknown): boolean;
}

const PROVIDERS = [brevoSmtpProvider, brevoProvider, smtpProvider];

function named(value: string | undefined): EmailProvider | null {
  const name = (value ?? "").trim().toLowerCase().replace(/_/g, "-");
  return PROVIDERS.find((p) => p.name === name) ?? null;
}

/**
 * EMAIL_PROVIDER picks the sender: "brevo-smtp" (Brevo's SMTP relay, the
 * default), "brevo" (Brevo's HTTP API) or "smtp" (any other mailbox, e.g. Gmail).
 */
export function emailProvider(): EmailProvider {
  return named(process.env.EMAIL_PROVIDER) ?? brevoSmtpProvider;
}

/**
 * A second sender (EMAIL_FALLBACK_PROVIDER, different from EMAIL_PROVIDER),
 * used when the main one fails. Null when unset or not ready.
 */
export function fallbackProvider(): EmailProvider | null {
  const p = named(process.env.EMAIL_FALLBACK_PROVIDER);
  if (!p || p.name === emailProvider().name || p.missingConfig().length) return null;
  return p;
}

export type SendResult =
  /** `mainError` is set when the main sender failed and the backup sent it. */
  | { ok: true; via: EmailProvider["name"]; mainError?: unknown }
  /** `unknown`: it may have been delivered, so it must not be retried automatically. */
  | { ok: false; error: unknown; unknown: boolean };

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Sends through the main sender, then the backup if that failed. The backup is
 * skipped when the first try may have been delivered, unless a duplicate is
 * harmless (`duplicateOk`, e.g. the same sign-in code twice).
 */
export async function sendWithBackup(
  msg: OutgoingEmail,
  { provider = emailProvider(), duplicateOk = false }: { provider?: EmailProvider; duplicateOk?: boolean } = {},
): Promise<SendResult> {
  try {
    const missing = provider.missingConfig();
    if (missing.length) throw new Error(`${provider.name} is missing ${missing.join(", ")}`);
    await provider.send(msg);
    return { ok: true, via: provider.name };
  } catch (error) {
    const unknown = provider.isAmbiguousFailure(error);
    const backup = unknown && !duplicateOk ? null : fallbackProvider();
    if (!backup) return { ok: false, error, unknown };
    try {
      await backup.send(msg);
      console.warn(`[email] sent by the backup (${backup.name}) after ${provider.name} failed:`, text(error));
      return { ok: true, via: backup.name, mainError: error };
    } catch (e) {
      console.error(`[email] backup sender ${backup.name} also failed:`, text(e));
      return { ok: false, error, unknown: unknown || backup.isAmbiguousFailure(e) };
    }
  }
}
