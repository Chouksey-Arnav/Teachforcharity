import "server-only";
import { PassThrough } from "node:stream";
import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import type { OutgoingEmail, EmailProvider } from "./provider";

/** True when a failed send had already started handing the message to the server. */
const handedOver = new WeakSet<Error>();

/**
 * One message over one SMTP connection. Connections aren't kept open between
 * messages: a serverless function is frozen when idle, and the next email
 * would go down a dead connection.
 */
export async function sendSmtp(
  options: SMTPTransport.Options,
  from: { name: string; address: string },
  { to, toName, email }: OutgoingEmail,
  headers: Record<string, string> = {},
): Promise<void> {
  const transporter = nodemailer.createTransport({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000, ...options });
  let started = false;
  // Nodemailer opens the message only after connecting and signing in.
  transporter.use("stream", (mail, done) => {
    mail.message.transform(() => {
      started = true;
      return new PassThrough();
    });
    done();
  });
  let info: SMTPTransport.SentMessageInfo;
  try {
    info = await transporter.sendMail({
      from,
      to: toName ? { name: toName, address: to } : to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
      headers: { ...email.headers, ...headers },
      attachments: email.attachments?.map((a) => {
        const content = Buffer.from(a.content, "base64");
        // The type has to name the same method as the file, or some mail apps ignore it.
        const method = a.name.endsWith(".ics") ? (content.toString().match(/^METHOD:([A-Z]+)/m)?.[1] ?? "PUBLISH") : null;
        return { filename: a.name, content, contentType: method ? `text/calendar; charset=utf-8; method=${method}` : undefined };
      }),
    });
  } catch (e) {
    if (started && e instanceof Error) handedOver.add(e);
    throw e;
  }
  const rejected = (info.rejected ?? []).map(String);
  // Log the server's reply (never the address itself) so delivery can be traced in Vercel logs.
  console.info(`[email] ${options.host} ${rejected.length ? "REJECTED" : "accepted"} → *@${to.split("@")[1]} id=${info.messageId} reply="${info.response}"`);
  if (rejected.length) throw new Error(`SMTP server rejected the recipient (${info.response})`);
}

/**
 * Only a message that was being handed over when the connection failed, with no
 * answer from the server, may have been delivered. Failing to connect or sign
 * in, or a clear refusal (a 4xx/5xx reply), means it wasn't: safe to retry.
 */
export function smtpMayHaveDelivered(e: unknown): boolean {
  return e instanceof Error && handedOver.has(e) && !(e as { responseCode?: number }).responseCode;
}

/** Any SMTP mailbox (e.g. a Gmail app password). Selected with EMAIL_PROVIDER=smtp. */
export const smtpProvider: EmailProvider = {
  name: "smtp",
  missingConfig() {
    return ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"].filter((key) => !process.env[key]);
  },
  send(msg) {
    const port = Number(process.env.SMTP_PORT || 587);
    return sendSmtp(
      {
        host: process.env.SMTP_HOST,
        port,
        // 465 = implicit TLS; 587/25 = STARTTLS (upgraded automatically).
        secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      },
      { name: process.env.EMAIL_FROM_NAME || "Teach for a Cause", address: process.env.EMAIL_FROM! },
      msg,
    );
  },
  isAmbiguousFailure: smtpMayHaveDelivered,
};
