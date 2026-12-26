import "server-only";
import type { EmailProvider } from "./provider";
import { sendSmtp, smtpMayHaveDelivered } from "./smtp";

const env = (key: string) => (process.env[key] ?? "").trim();

/**
 * Brevo's SMTP relay: the production sender for codes and every other email.
 * Selected with EMAIL_PROVIDER=brevo-smtp. The login and SMTP key come from
 * Brevo → SMTP & API → SMTP; the key is not the API key.
 */
export const brevoSmtpProvider: EmailProvider = {
  name: "brevo-smtp",
  missingConfig() {
    const missing = ["BREVO_SMTP_LOGIN", "BREVO_SMTP_KEY", "BREVO_SENDER_EMAIL"].filter((key) => !env(key));
    if (env("BREVO_SMTP_KEY").startsWith("xkeysib-")) missing.push("BREVO_SMTP_KEY (this is an API key; use an SMTP key)");
    return missing;
  },
  send(msg) {
    const port = Number(env("BREVO_SMTP_PORT") || 587);
    return sendSmtp(
      {
        host: env("BREVO_SMTP_HOST") || "smtp-relay.brevo.com",
        port,
        secure: port === 465,
        // Never send the key over a connection that couldn't be encrypted.
        requireTLS: true,
        auth: { user: env("BREVO_SMTP_LOGIN"), pass: env("BREVO_SMTP_KEY") },
      },
      { name: env("BREVO_SENDER_NAME") || "Teach for a Cause", address: env("BREVO_SENDER_EMAIL") },
      msg,
      { "X-Mailin-Tag": msg.tag || "transactional" },
    );
  },
  isAmbiguousFailure: smtpMayHaveDelivered,
};
