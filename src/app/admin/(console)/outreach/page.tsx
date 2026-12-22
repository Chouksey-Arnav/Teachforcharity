import type { Metadata } from "next";
import { adminDb } from "@/lib/admin/session";
import { AdminPage, Empty, JumpBar, Panel, SearchBox, Stat, ago, when } from "@/components/admin/ui";
import { AddContact, ComposeOutreach, ImportContacts, RemoveContactButton } from "@/components/admin/outreach";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { senderInfo } from "@/lib/email/sender";

export const metadata: Metadata = { title: "Form sign-ups" };

type Contact = { id: string; email: string; full_name: string | null; form_name: string | null; source: string; submitted_at: string | null; created_at: string; last_emailed_at: string | null; unsubscribed_at: string | null };
type Campaign = { id: string; subject: string; audience: string; form_name: string | null; recipients: number; created_at: string };

const AUDIENCE: Record<string, string> = { all: "Everyone", never_emailed: "Never emailed", form: "One form", one: "One person" };

/** People who filled out a Teach for a Cause Google Form, and the emails the program sends them. Updates live with the rest of the console. */
export default async function OutreachPage({ searchParams }: PageProps<"/admin/outreach">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const db = await adminDb();
  let list = db
    .from("form_contacts")
    .select("id, email, full_name, form_name, source, submitted_at, created_at, last_emailed_at, unsubscribed_at", { count: "exact" })
    .order("created_at", { ascending: false })
    .limit(300);
  if (q) {
    const like = `%${q.replace(/[%_,()]/g, " ")}%`;
    list = list.or(`email.ilike.${like},full_name.ilike.${like},form_name.ilike.${like}`);
  }
  const [contactsRes, totals, unsub, emailed, campaignsRes, formsRes, recentOutbox] = await Promise.all([
    list,
    db.from("form_contacts").select("*", { count: "exact", head: true }),
    db.from("form_contacts").select("*", { count: "exact", head: true }).not("unsubscribed_at", "is", null),
    db.from("form_contacts").select("*", { count: "exact", head: true }).not("last_emailed_at", "is", null),
    db.from("outreach_campaigns").select("id, subject, audience, form_name, recipients, created_at").order("created_at", { ascending: false }).limit(20),
    db.from("form_contacts").select("form_name").not("form_name", "is", null).limit(5000),
    db.from("email_outbox").select("dedupe_key, status").eq("template", "form_outreach").order("created_at", { ascending: false }).limit(5000),
  ]);

  if (contactsRes.error && /form_contacts/.test(contactsRes.error.message)) {
    return (
      <AdminPage title="Form sign-ups">
        <Empty>This page needs the database migration 20261215000100_admin_gate_outreach.sql. Apply it in the Supabase SQL editor, then reload.</Empty>
      </AdminPage>
    );
  }

  const contacts = (contactsRes.data ?? []) as Contact[];
  const campaigns = (campaignsRes.data ?? []) as Campaign[];
  const forms = [...new Set((formsRes.data ?? []).map((r) => r.form_name as string))].sort();
  const delivery = new Map<string, { sent: number; failed: number; waiting: number }>();
  for (const r of recentOutbox.data ?? []) {
    const id = r.dedupe_key?.split(":")[1];
    if (!id) continue;
    const d = delivery.get(id) ?? { sent: 0, failed: 0, waiting: 0 };
    if (r.status === "sent") d.sent++;
    else if (r.status === "failed") d.failed++;
    else d.waiting++;
    delivery.set(id, d);
  }
  const sender = senderInfo();
  const provider = { name: sender.provider };
  const missing = sender.missing;
  const from = sender.from;
  const webhookOn = Boolean(process.env.FORMS_WEBHOOK_SECRET?.trim());
  const gmailMismatch = sender.gmailMismatch;
  const noAddress = !(process.env.OUTREACH_MAILING_ADDRESS ?? "").trim();

  return (
    <AdminPage
      title="Form sign-ups"
      description="Everyone who filled out a Teach for a Cause Google Form, and email to them from the program’s address. People who unsubscribe are never emailed again."
    >
      <JumpBar
        items={[
          { href: "#compose", label: "Write an email" },
          { href: "#import", label: "Import sign-ups" },
          { href: "#add", label: "Add one person" },
          { href: "#sent", label: "Sent" },
          { href: "#people", label: "People" },
        ]}
      />
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="Sign-ups" value={totals.count ?? 0} />
        <Stat label="Emailed at least once" value={emailed.count ?? 0} tone="good" />
        <Stat label="Unsubscribed" value={unsub.count ?? 0} />
        <Stat label="Emails sent from here" value={campaigns.reduce((n, c) => n + c.recipients, 0)} hint="Last 20 sends" />
      </div>

      {missing.length > 0 && (
        <div className="mb-3">
          <Notice tone="danger">
            Email isn’t set up in this deployment ({provider.name}: missing {missing.join(", ")}). Sends will wait in the queue until it is.
          </Notice>
        </div>
      )}

      {gmailMismatch && (
        <div className="mb-3">
          <Notice tone="warning">
            Emails are sent through the Gmail account in SMTP_USER, but EMAIL_FROM is a different address. Gmail will show the SMTP_USER address as the
            sender unless EMAIL_FROM is added in that Gmail account under Settings, Accounts, “Send mail as”.
          </Notice>
        </div>
      )}
      {noAddress && (
        <div className="mb-3">
          <Notice tone="warning">
            Add the program’s mailing address as OUTREACH_MAILING_ADDRESS on Vercel. US law (CAN-SPAM) expects one in emails like these, and it makes them look
            more trustworthy. It appears in small print at the bottom.
          </Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Write an email" id="compose">
          {totals.count ? (
            <ComposeOutreach forms={forms} contacts={contacts.filter((c) => !c.unsubscribed_at).map((c) => ({ id: c.id, email: c.email, name: c.full_name }))} from={from} />
          ) : (
            <Empty>
              Nobody to email yet. <a href="#import" className="underline underline-offset-4">Import your form’s responses</a> or <a href="#add" className="underline underline-offset-4">add one person</a> first.
            </Empty>
          )}
        </Panel>
        <Panel title="Import Google Form responses" id="import">
          <ImportContacts />
          <p className="mt-3 border-t border-line pt-2.5 text-[12.5px] text-muted">
            {webhookOn
              ? "Automatic import is on: new form answers arrive here within a minute of being submitted."
              : "Want new answers to arrive here by themselves? Add the short script in docs/GOOGLE_FORMS.md to the form and set FORMS_WEBHOOK_SECRET on Vercel."}
          </p>
        </Panel>
      </div>

      <Panel title="Add one person" className="mt-4" id="add">
        <p className="mb-2.5 text-[13px] text-muted">For someone who signed up another way. They get the same unsubscribe link as everyone else.</p>
        <AddContact forms={forms} />
      </Panel>

      <Panel title="Sent" className="mt-4" flush id="sent">
        {!campaigns.length ? (
          <div className="px-3.5 py-3">
            <Empty>Nothing sent yet.</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-ink/[0.08]">
            {campaigns.map((c) => {
              const d = delivery.get(c.id);
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3.5 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{c.subject}</span>
                  <span className="text-muted">
                    {AUDIENCE[c.audience] ?? c.audience}
                    {c.form_name ? `: ${c.form_name}` : ""} · {c.recipients} {c.recipients === 1 ? "person" : "people"}
                  </span>
                  {d && (
                    <span className="flex gap-1.5">
                      {d.sent > 0 && <Badge tone="pine">{d.sent} delivered</Badge>}
                      {d.waiting > 0 && <Badge tone="brass">{d.waiting} sending</Badge>}
                      {d.failed > 0 && <Badge tone="clay">{d.failed} failed</Badge>}
                    </span>
                  )}
                  <span className="text-xs text-faint" title={when(c.created_at)}>
                    {ago(c.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title={`People${contactsRes.count != null && contactsRes.count > contacts.length ? ` (showing ${contacts.length} of ${contactsRes.count})` : ""}`} className="mt-4" flush id="people">
        <div className="border-b border-line px-3.5 pt-2.5">
          <SearchBox action="/admin/outreach" q={q} placeholder="Search by name, email or form" />
        </div>
        {!contacts.length ? (
          <div className="px-3.5 py-3">
            <Empty>{q ? "Nobody matches that search." : "No sign-ups yet."}</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-ink/[0.08]">
            {contacts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3.5 py-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium text-ink">{c.full_name || c.email}</span>
                  {c.full_name && <span className="text-muted"> · {c.email}</span>}
                </span>
                {c.form_name && <span className="text-muted">{c.form_name}</span>}
                {c.unsubscribed_at ? <Badge tone="clay">Unsubscribed</Badge> : c.last_emailed_at ? <Badge tone="pine">Emailed {ago(c.last_emailed_at)}</Badge> : <Badge>Not emailed</Badge>}
                <span className="text-xs text-faint">Signed up {ago(c.submitted_at ?? c.created_at)}</span>
                <RemoveContactButton id={c.id} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </AdminPage>
  );
}
