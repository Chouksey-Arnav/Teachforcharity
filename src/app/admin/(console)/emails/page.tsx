import type { Metadata } from "next";
import { adminDb } from "@/lib/admin/session";
import { AdminPage, Empty, Panel, StatusBadge, Tabs, ago, when } from "@/components/admin/ui";
import { EmailActions, SendNow, TestEmailForm } from "@/components/admin/email-actions";
import { senderInfo } from "@/lib/email/sender";
import { describeTemplate } from "@/lib/admin/activity-text";
import { Notice } from "@/components/ui/notice";

export const metadata: Metadata = { title: "Emails" };

export default async function EmailsPage({ searchParams }: PageProps<"/admin/emails">) {
  const sp = await searchParams;
  const status = sp.status === "failed" || sp.status === "queued" || sp.status === "sent" ? sp.status : "";
  const db = await adminDb();
  let query = db.from("email_outbox").select("id, to_email, template, status, attempts, last_error, created_at, sent_at, send_after").order("id", { ascending: false }).limit(200);
  if (status) query = query.eq("status", status);
  const { data } = await query;
  const sender = senderInfo();
  const missing = sender.missing;

  return (
    <AdminPage title="Emails" description="Every email the program sends goes through this queue, with automatic retries. Nothing is lost or sent twice." actions={<SendNow />}>
      <Panel title="Delivery" className="mb-4">
        <dl className="mb-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[9rem_1fr]">
          <dt className="text-muted">Sends from</dt>
          <dd className="font-medium break-all">{sender.from}</dd>
          {sender.login && (
            <>
              <dt className="text-muted">{sender.gmail ? "Signed in to Gmail as" : "Mail login"}</dt>
              <dd className="break-all">{sender.login}</dd>
            </>
          )}
          <dt className="text-muted">Status</dt>
          <dd>
            {missing.length ? (
              <span className="text-clay-700">Not set up: missing {missing.join(", ")} on Vercel</span>
            ) : (
              <span className="text-pine-800">Set up ({sender.label})</span>
            )}
          </dd>
          <dt className="text-muted">Backup sender</dt>
          <dd>{sender.backup ?? "None"}</dd>
        </dl>
        {sender.gmailMismatch && (
          <Notice tone="warning" className="mb-3">
            Gmail only sends as the account it’s signed in to, so emails will show {sender.login} as the sender, not {sender.address}. Make EMAIL_FROM and SMTP_USER the same address on Vercel.
          </Notice>
        )}
        {sender.freeMailbox && (
          <Notice tone="warning" className="mb-3">
            {sender.address} is a free mailbox address, which Brevo can’t authenticate, so these emails will be rejected or land in spam. Use an address on the program’s own domain as BREVO_SENDER_EMAIL on Vercel.
          </Notice>
        )}
        <p className="mb-2 text-xs text-muted">Sign-in codes, lesson emails and emails to form sign-ups all come from this address. Send yourself a test to check it:</p>
        <TestEmailForm />
      </Panel>
      <Tabs
        active={status}
        items={[
          { key: "", label: "All", href: "/admin/emails" },
          { key: "queued", label: "Queued", href: "/admin/emails?status=queued" },
          { key: "sent", label: "Sent", href: "/admin/emails?status=sent" },
          { key: "failed", label: "Failed", href: "/admin/emails?status=failed" },
        ]}
      />
      {!data?.length ? (
        <Empty>No emails.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
          {data.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[13px]">
              <div className="min-w-0">
                <p className="font-medium">{describeTemplate(e.template)}</p>
                <p className="truncate text-xs text-muted">
                  to {e.to_email} · {when(e.created_at)}
                  {e.sent_at ? ` · sent ${ago(e.sent_at)}` : ""}
                  {e.attempts > 1 ? ` · ${e.attempts} attempts` : ""}
                </p>
                {e.last_error && <p className="text-xs text-clay-700">Last error: {e.last_error}</p>}
              </div>
              <span className="flex items-center gap-2">
                <StatusBadge status={e.status} />
                {e.status === "failed" && <EmailActions id={e.id} />}
              </span>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
