import "server-only";
import { emailProvider } from "./provider";

/**
 * Who the program's emails come from, for the admin console. Gmail only sends
 * as the signed-in account (or an alias set up in Gmail), so a different
 * EMAIL_FROM gets rewritten to the login address: flag that.
 */
export function senderInfo() {
  const provider = emailProvider();
  const missing = provider.missingConfig();
  const name = process.env.EMAIL_FROM_NAME || "Teach for a Cause";
  const address = (process.env.EMAIL_FROM ?? "").trim();
  const login = provider.name === "smtp" ? (process.env.SMTP_USER ?? "").trim() : "";
  const gmail = provider.name === "smtp" && /gmail\.com$/i.test(process.env.SMTP_HOST ?? "");
  const gmailMismatch = gmail && address !== "" && login !== "" && address.toLowerCase() !== login.toLowerCase();
  return {
    provider: provider.name,
    missing,
    from: `${name} <${address || "the program’s address"}>`,
    address,
    login,
    gmail,
    gmailMismatch,
  };
}
