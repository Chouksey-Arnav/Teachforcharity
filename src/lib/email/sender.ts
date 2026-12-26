import "server-only";
import { emailProvider, fallbackProvider } from "./provider";

export const PROVIDER_LABELS = { "brevo-smtp": "Brevo SMTP", brevo: "Brevo API", smtp: "SMTP" } as const;

/**
 * Who the program's emails come from, for the admin console. Gmail only sends
 * as the signed-in account (or an alias set up in Gmail), so a different
 * EMAIL_FROM gets rewritten to the login address: flag that. Brevo can't
 * authenticate mail from a free mailbox address, so those get rejected or
 * land in spam: flag that too.
 */
export function senderInfo() {
  const provider = emailProvider();
  const missing = provider.missingConfig();
  const mailbox = provider.name === "smtp";
  const name = (mailbox ? process.env.EMAIL_FROM_NAME : process.env.BREVO_SENDER_NAME) || "Teach for a Cause";
  const address = ((mailbox ? process.env.EMAIL_FROM : process.env.BREVO_SENDER_EMAIL) ?? "").trim();
  const login = mailbox ? (process.env.SMTP_USER ?? "").trim() : "";
  const gmail = mailbox && /gmail\.com$/i.test(process.env.SMTP_HOST ?? "");
  const gmailMismatch = gmail && address !== "" && login !== "" && address.toLowerCase() !== login.toLowerCase();
  const freeMailbox = !mailbox && /@(gmail|googlemail|yahoo|ymail|aol|outlook|hotmail|live|msn|icloud|me|mac|proton|protonmail)\.[a-z.]+$/i.test(address);
  const backup = fallbackProvider();
  return {
    provider: provider.name,
    label: gmail ? "Gmail" : PROVIDER_LABELS[provider.name],
    missing,
    from: `${name} <${address || "the program’s address"}>`,
    address,
    login,
    gmail,
    gmailMismatch,
    freeMailbox,
    backup: backup ? PROVIDER_LABELS[backup.name] : null,
  };
}
