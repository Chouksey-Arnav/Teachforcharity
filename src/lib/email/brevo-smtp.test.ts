import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:net";
import { SMTPServer } from "smtp-server";
import { simpleParser, type ParsedMail } from "mailparser";
import { emailProvider, sendWithBackup } from "./provider";
import { brevoSmtpProvider } from "./brevo-smtp";
import { senderInfo } from "./sender";
import { renderEmail } from "./templates";
import { sendEmailCode, sendFailure } from "../auth/email-code";
import { drainOutbox } from "./worker";

// Real SMTP servers on localhost stand in for Brevo's relay and the backup mailbox.
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../supabase/admin", () => ({ createServiceClient: () => ({ rpc }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const BREVO_PORT = 2588;
const BACKUP_PORT = 2589;
const DROP_PORT = 2590;
const CLOSED_PORT = 2591;
let brevo: SMTPServer;
let backup: SMTPServer;
let dropper: Server;
let brevoInbox: ParsedMail[] = [];
let backupInbox: ParsedMail[] = [];
let brevoRefuses: { at: "MAIL" | "RCPT" | "DATA"; code: number } | null = null;

const refusal = (code: number) => Object.assign(new Error("refused"), { responseCode: code });

function server(opts: { starttls: boolean; inbox: () => ParsedMail[]; refuses: () => typeof brevoRefuses }) {
  return new SMTPServer({
    disabledCommands: opts.starttls ? [] : ["STARTTLS"],
    onAuth: (a, _s, cb) => (a.username === "login@smtp-brevo.com" && a.password === "xsmtpsib-good" ? cb(null, { user: "u" }) : cb(new Error("Invalid login"))),
    onMailFrom: (_a, _s, cb) => (opts.refuses()?.at === "MAIL" ? cb(refusal(opts.refuses()!.code)) : cb()),
    onRcptTo: (_a, _s, cb) => (opts.refuses()?.at === "RCPT" ? cb(refusal(opts.refuses()!.code)) : cb()),
    onData(stream, _s, cb) {
      simpleParser(stream).then((m) => {
        if (opts.refuses()?.at === "DATA") return cb(refusal(opts.refuses()!.code));
        opts.inbox().push(m);
        cb();
      }, cb);
    },
  });
}

beforeAll(async () => {
  brevo = server({ starttls: true, inbox: () => brevoInbox, refuses: () => brevoRefuses });
  backup = server({ starttls: false, inbox: () => backupInbox, refuses: () => null });
  brevo.on("error", () => {});
  // Takes the whole message, then hangs up without saying whether it was accepted.
  dropper = createServer((s) => {
    let data = false;
    s.on("error", () => {});
    s.write("220 hi\r\n");
    s.on("data", (b) => {
      const t = b.toString();
      if (data) return void (t.includes("\r\n.\r\n") && s.destroy());
      if (/^EHLO/i.test(t)) s.write("250-x\r\n250 AUTH PLAIN\r\n");
      else if (/^AUTH/i.test(t)) s.write("235 ok\r\n");
      else if (/^DATA/i.test(t)) { data = true; s.write("354 go\r\n"); }
      else s.write("250 ok\r\n");
    });
  });
  await Promise.all([
    new Promise<void>((r) => brevo.listen(BREVO_PORT, "127.0.0.1", r)),
    new Promise<void>((r) => backup.listen(BACKUP_PORT, "127.0.0.1", r)),
    new Promise<void>((r) => dropper.listen(DROP_PORT, "127.0.0.1", r)),
  ]);
});
afterAll(async () => {
  await Promise.all([new Promise<void>((r) => brevo.close(r)), new Promise<void>((r) => backup.close(r)), new Promise<void>((r) => dropper.close(() => r()))]);
});

beforeEach(() => {
  brevoInbox = [];
  backupInbox = [];
  brevoRefuses = null;
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
  vi.stubEnv("EMAIL_PROVIDER", "brevo-smtp");
  vi.stubEnv("EMAIL_FALLBACK_PROVIDER", "");
  vi.stubEnv("BREVO_SMTP_HOST", "127.0.0.1");
  vi.stubEnv("BREVO_SMTP_PORT", String(BREVO_PORT));
  vi.stubEnv("BREVO_SMTP_LOGIN", "login@smtp-brevo.com");
  vi.stubEnv("BREVO_SMTP_KEY", "xsmtpsib-good");
  vi.stubEnv("BREVO_SENDER_EMAIL", "lessons@example.test");
  vi.stubEnv("BREVO_SENDER_NAME", "Teach for a Cause");
  // The test server's certificate is self-signed.
  vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
  for (const m of ["info", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function useBackup() {
  vi.stubEnv("EMAIL_FALLBACK_PROVIDER", "smtp");
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", String(BACKUP_PORT));
  vi.stubEnv("SMTP_SECURE", "false");
  vi.stubEnv("SMTP_USER", "login@smtp-brevo.com");
  vi.stubEnv("SMTP_PASS", "xsmtpsib-good");
  vi.stubEnv("EMAIL_FROM", "backup@example.test");
}

const code = renderEmail("verification_code", { code: "123456", purpose: "signup", minutes: 10, recipient_first: "Pat" })!;
const msg = { to: "parent@example.test", toName: "Pat Parent", email: code, tag: "otp" };
const sendError = () => brevoSmtpProvider.send(msg).then(() => null, (e: unknown) => e);

describe("Brevo SMTP relay", () => {
  it("is what EMAIL_PROVIDER=brevo-smtp picks, and the default", () => {
    expect(emailProvider().name).toBe("brevo-smtp");
    vi.stubEnv("EMAIL_PROVIDER", " Brevo_SMTP ");
    expect(emailProvider().name).toBe("brevo-smtp");
    vi.stubEnv("EMAIL_PROVIDER", "");
    expect(emailProvider().name).toBe("brevo-smtp");
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    expect(emailProvider().name).toBe("smtp");
    vi.stubEnv("EMAIL_PROVIDER", "brevo");
    expect(emailProvider().name).toBe("brevo");
  });

  it("delivers the sign-in code from the verified sender, tagged for Brevo's logs", async () => {
    await brevoSmtpProvider.send(msg);
    expect(brevoInbox).toHaveLength(1);
    expect(brevoInbox[0].from?.value[0]).toMatchObject({ address: "lessons@example.test", name: "Teach for a Cause" });
    expect(brevoInbox[0].text).toContain("123456");
    expect(brevoInbox[0].headers.get("x-mailin-tag")).toBe("otp");
  });

  it("refuses to send the key over a connection that can't be encrypted", async () => {
    vi.stubEnv("BREVO_SMTP_PORT", String(BACKUP_PORT)); // no STARTTLS there
    expect(await sendError()).toBeInstanceOf(Error);
    expect(backupInbox).toHaveLength(0);
  });

  it("names every missing setting", () => {
    for (const k of ["BREVO_SMTP_LOGIN", "BREVO_SMTP_KEY", "BREVO_SENDER_EMAIL"]) vi.stubEnv(k, "");
    expect(brevoSmtpProvider.missingConfig()).toEqual(["BREVO_SMTP_LOGIN", "BREVO_SMTP_KEY", "BREVO_SENDER_EMAIL"]);
  });

  it("catches a Brevo API key pasted in place of the SMTP key", () => {
    vi.stubEnv("BREVO_SMTP_KEY", "xkeysib-abc");
    expect(brevoSmtpProvider.missingConfig()).toEqual(["BREVO_SMTP_KEY (this is an API key; use an SMTP key)"]);
  });
});

describe("was it delivered?", () => {
  it("no, when the server couldn't be reached: safe to retry", async () => {
    vi.stubEnv("BREVO_SMTP_PORT", String(CLOSED_PORT));
    const e = await sendError();
    expect(e).toBeInstanceOf(Error);
    expect(brevoSmtpProvider.isAmbiguousFailure(e)).toBe(false);
  });

  it("no, when the server refused it", async () => {
    brevoRefuses = { at: "DATA", code: 451 };
    expect(brevoSmtpProvider.isAmbiguousFailure(await sendError())).toBe(false);
  });

  it("maybe, when the connection dropped after the message was handed over", async () => {
    useBackup();
    vi.stubEnv("SMTP_PORT", String(DROP_PORT));
    const { smtpProvider } = await import("./smtp");
    const e = await smtpProvider.send(msg).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect(smtpProvider.isAmbiguousFailure(e)).toBe(true);
  });
});

describe("what a person sees when Brevo SMTP won't send their code", () => {
  const shown = async () => sendFailure(await sendError(), brevoSmtpProvider).code;
  it("a wrong key or unverified sender is our setup, not their fault", async () => {
    brevoRefuses = { at: "MAIL", code: 550 };
    expect(await shown()).toBe("EMAIL_NOT_CONFIGURED");
    vi.stubEnv("BREVO_SMTP_KEY", "xsmtpsib-wrong");
    expect(await shown()).toBe("EMAIL_NOT_CONFIGURED");
  });
  it("a refused address asks them to check it; a temporary refusal asks them to wait", async () => {
    brevoRefuses = { at: "RCPT", code: 550 };
    expect(sendFailure(await sendError(), brevoSmtpProvider).message).toContain("check it");
    brevoRefuses = { at: "MAIL", code: 451 };
    expect(await shown()).toBe("SEND_BUSY");
  });
});

describe("queued emails", () => {
  const request = {
    id: 7, to_email: "tutor@example.test", to_name: "Maya Rivera", template: "session_requested",
    payload: { recipient_first: "Maya", student_name: "Leo", family_first: "Pat", subject: "Clarinet", when: "Thursday at 7 PM ET", minutes: 45, weeks: 1, session_id: "s-1" },
  };
  const queue = (...rows: object[]) => {
    let left = [...rows];
    rpc.mockImplementation(async (fn: string, args: { p_limit?: number }) => {
      if (fn !== "claim_outbox") return { data: null, error: null };
      const batch = left.slice(0, args.p_limit);
      left = left.slice(args.p_limit);
      return { data: batch, error: null };
    });
  };
  const finished = () => rpc.mock.calls.filter(([fn]) => fn === "finish_outbox").map(([, a]) => a);

  it("a lesson request reaches the tutor through Brevo SMTP", async () => {
    queue(request);
    expect(await drainOutbox()).toMatchObject({ provider: "brevo-smtp", sent: 1, failed: 0 });
    expect(brevoInbox[0].to && !Array.isArray(brevoInbox[0].to) && brevoInbox[0].to.value[0].address).toBe("tutor@example.test");
    expect(brevoInbox[0].text).toContain("Leo");
    expect(finished()).toEqual([{ p_id: 7, p_ok: true, p_error: undefined }]);
  });

  it("goes through the backup when Brevo definitely refused it, and says so in the activity log", async () => {
    useBackup();
    brevoRefuses = { at: "MAIL", code: 550 };
    queue(request);
    expect(await drainOutbox()).toMatchObject({ sent: 1, failed: 0 });
    expect(backupInbox).toHaveLength(1);
    expect(rpc.mock.calls.find(([fn]) => fn === "log_app_event")?.[1]).toMatchObject({ p_action: "email.backup_used" });
  });

  it("goes through the backup when a Brevo setting is missing, and still reports what's missing", async () => {
    useBackup();
    vi.stubEnv("BREVO_SMTP_KEY", "");
    queue(request);
    expect(await drainOutbox()).toMatchObject({ configured: true, missing: ["BREVO_SMTP_KEY"], sent: 1, failed: 0 });
    expect(backupInbox).toHaveLength(1);
  });

  it("waits in the queue when Brevo isn't set up and there's no backup", async () => {
    vi.stubEnv("BREVO_SMTP_KEY", "");
    queue(request);
    expect(await drainOutbox()).toMatchObject({ configured: false, claimed: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("is queued to retry when Brevo is unreachable and there's no backup", async () => {
    vi.stubEnv("BREVO_SMTP_PORT", String(CLOSED_PORT));
    queue(request);
    expect(await drainOutbox()).toMatchObject({ sent: 0, failed: 1 });
    expect(finished()[0]).toMatchObject({ p_id: 7, p_ok: false });
  });

  it("never uses the backup for bulk outreach", async () => {
    useBackup();
    brevoRefuses = { at: "MAIL", code: 550 };
    queue({ ...request, template: "form_outreach", payload: { subject: "Hi", body: "Hello" } });
    await drainOutbox();
    expect(backupInbox).toHaveLength(0);
  });

  it("sends a backlog a few at a time until the queue is empty", async () => {
    queue(...Array.from({ length: 23 }, (_, i) => ({ ...request, id: i + 1 })));
    expect(await drainOutbox(8)).toMatchObject({ claimed: 23, sent: 23 });
    expect(Math.max(...rpc.mock.calls.filter(([fn]) => fn === "claim_outbox").map(([, a]) => a.p_limit))).toBeLessThanOrEqual(10);
  });
});

describe("sign-in codes", () => {
  const send = () => sendEmailCode({ email: "parent@example.test", purpose: "signin" });
  const logged = () => rpc.mock.calls.filter(([fn]) => fn === "log_app_event").map(([, a]) => a);
  beforeEach(() => vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key"));

  it("go through Brevo, with nothing to report", async () => {
    useBackup();
    expect(await send()).toEqual({ ok: true });
    expect(brevoInbox).toHaveLength(1);
    expect(backupInbox).toHaveLength(0);
    expect(logged()).toEqual([]);
  });

  it("record it when a wrong Brevo key means the backup sent the code, without the code or address", async () => {
    useBackup();
    vi.stubEnv("BREVO_SMTP_KEY", "xsmtpsib-wrong");
    expect(await send()).toEqual({ ok: true });
    expect(backupInbox).toHaveLength(1);
    expect(logged()).toMatchObject([{ p_action: "email.backup_used", p_data: { template: "verification_code", provider: "brevo-smtp", backup: "smtp" } }]);
    const sentCode = /\b\d{6}\b/.exec(backupInbox[0].text ?? "")![0];
    expect(JSON.stringify(logged())).not.toContain(sentCode);
    expect(JSON.stringify(logged())).not.toContain("parent@example.test");
  });

  it("still go out through the backup when a Brevo setting is missing", async () => {
    useBackup();
    vi.stubEnv("BREVO_SMTP_LOGIN", "");
    expect(await send()).toEqual({ ok: true });
    expect(backupInbox).toHaveLength(1);
  });

  it("say it's our setup when Brevo isn't set up and there's no backup", async () => {
    vi.stubEnv("BREVO_SMTP_LOGIN", "");
    expect(await send()).toMatchObject({ ok: false, error: { code: "EMAIL_NOT_CONFIGURED" } });
  });
});

describe("sending twice", () => {
  it("only happens for emails where a duplicate is harmless", async () => {
    useBackup();
    const unsure = { name: "brevo" as const, missingConfig: () => [], send: async () => { throw new Error("timeout"); }, isAmbiguousFailure: () => true };
    expect(await sendWithBackup(msg, { provider: unsure })).toMatchObject({ ok: false, unknown: true });
    expect(backupInbox).toHaveLength(0);
    expect(await sendWithBackup(msg, { provider: unsure, duplicateOk: true })).toMatchObject({ ok: true, via: "smtp" });
    expect(backupInbox).toHaveLength(1);
  });
});

describe("the sender shown in the admin console", () => {
  it("is the Brevo sender, with a warning for a free mailbox address", () => {
    vi.stubEnv("EMAIL_FROM", "old@gmail.com");
    expect(senderInfo()).toMatchObject({ address: "lessons@example.test", from: "Teach for a Cause <lessons@example.test>", freeMailbox: false });
    vi.stubEnv("BREVO_SENDER_EMAIL", "someone@gmail.com");
    expect(senderInfo().freeMailbox).toBe(true);
  });
});
