/**
 * The inbox an address really delivers to: "kid+mom@gmail.com" and "k.id@gmail.com"
 * both land in kid@gmail.com. Used so nobody can name themselves as their own parent.
 * Same rule as private.mailbox_key in the database, which has the final say.
 */
export function mailboxKey(email: string): string {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  const base = local.split("+")[0];
  return domain === "gmail.com" || domain === "googlemail.com" ? `${base.replace(/\./g, "")}@gmail.com` : `${base}@${domain}`;
}

export const sameMailbox = (a: string, b: string) => mailboxKey(a) === mailboxKey(b);
