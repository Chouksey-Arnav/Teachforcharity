import type { Metadata } from "next";
import { CheckCircle2, CircleAlert, XCircle } from "lucide-react";
import { adminDb } from "@/lib/admin/session";
import { AdminPage, Panel, when } from "@/components/admin/ui";
import { SettingsForm, RoleForm } from "@/components/admin/settings-forms";
import { PartnerEditor } from "@/components/admin/partner-editor";
import { emailProvider } from "@/lib/email/provider";
import { SITE } from "@/lib/site";
import { adminPasswordSource } from "@/lib/admin/gate";
import { missingAdminDbUpdates } from "@/lib/admin/setup";
import { getDataChecks } from "@/lib/admin/data-checks";
import { senderInfo } from "@/lib/email/sender";

export const metadata: Metadata = { title: "Settings & health" };

type Health = {
  jobs: { name: string; schedule: string; active: boolean; last_run: { status: string; start: string; message: string } | null }[];
  extensions: string[];
  last_email_sent: string | null;
  oldest_queued_email: string | null;
  last_moderation: { started_at: string; error: string | null } | null;
  unscanned_messages: number;
  settings: { require_tutor_approval: boolean; admin_emails: string[]; consent_version: string };
};

function Check({ ok, warn, label, detail }: { ok: boolean; warn?: boolean; label: string; detail?: string }) {
  const Icon = ok ? CheckCircle2 : warn ? CircleAlert : XCircle;
  return (
    <li className="flex gap-2.5 py-2 text-sm">
      <Icon className={ok ? "mt-0.5 size-4 shrink-0 text-pine-700" : warn ? "mt-0.5 size-4 shrink-0 text-brass-600" : "mt-0.5 size-4 shrink-0 text-clay-700"} />
      <span>
        <span className="font-medium">{label}</span>
        {detail && <span className="block text-xs text-muted">{detail}</span>}
      </span>
    </li>
  );
}

const set = (k: string) => Boolean(process.env[k]?.trim());

export default async function SettingsPage() {
  const db = await adminDb();
  const [{ data: h }, { data: partners }, { data: reviewers }, { data: http }, missingUpdates, checks] = await Promise.all([
    db.rpc("admin_health"),
    db.from("partners").select("*").order("created_at"),
    db.from("profiles").select("id, full_name, email, role").in("role", ["reviewer", "admin"]).order("role"),
    db.rpc("admin_cron_http"),
    db.auth.getSession().then(({ data }) => missingAdminDbUpdates(data.session?.access_token)),
    getDataChecks(),
  ]);
  // pg_cron marks a run "succeeded" once the request is queued; this is what the app actually answered.
  const admins = (reviewers ?? []).filter((r) => r.role === "admin");
  const calls = http as { ok: number; failed: number; last_status: number | null; last_error: string | null; last_at: string | null } | null;
  const callsOk = Boolean(calls && calls.ok > 0 && calls.last_status !== null && calls.last_status < 300);
  const health = h as unknown as Health;
  const job = (n: string) => health.jobs.find((j) => j.name === n);
  const provider = emailProvider();
  const missing = provider.missingConfig();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";

  return (
    <AdminPage title="Settings & health" description="Program settings, who can verify hours, the current partner, and a live check of every part of the deployment.">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Alerts & tutor approval">
          <SettingsForm
            requireApproval={health.settings.require_tutor_approval}
            adminEmails={health.settings.admin_emails.join(", ")}
          />
        </Panel>

        <Panel title="Deployment health" className="scroll-mt-20" >
          <div id="health" />
          <ul className="divide-y divide-line">
            <Check
              ok={admins.length > 0}
              label="At least one admin account"
              detail={`${admins.length} admin${admins.length === 1 ? "" : "s"}. The console opens with the admin password, which signs in the program’s admin account.`}
            />
            <Check
              ok={missingUpdates !== null && missingUpdates.length === 0}
              label="Admin database updates"
              detail={
                missingUpdates === null
                  ? "Couldn’t check the database just now."
                  : missingUpdates.length
                    ? `Not run yet: ${missingUpdates.map((u) => u.file).join(", ")}`
                    : "All admin console updates are in the database."
              }
            />
            <Check ok={set("SUPABASE_SERVICE_ROLE_KEY")} label="Database service key (SUPABASE_SERVICE_ROLE_KEY)" />
            <Check ok={set("NEXT_PUBLIC_SUPABASE_URL") && set("NEXT_PUBLIC_SUPABASE_ANON_KEY")} label="Supabase URL + publishable key" />
            <Check ok={Boolean(siteUrl) && !siteUrl.includes("localhost")} label="Site URL (NEXT_PUBLIC_SITE_URL)" detail={siteUrl || "Not set — email links will point to localhost."} />
            <Check ok={!missing.length} label={`Email provider: ${provider.name}`} detail={missing.length ? `Missing ${missing.join(", ")}` : `Last email sent ${when(health.last_email_sent)}`} />
            {(() => {
              const sender = senderInfo();
              return (
                <Check
                  ok={Boolean(sender.address) && !sender.gmailMismatch && !sender.freeMailbox}
                  warn
                  label="Emails come from"
                  detail={sender.gmailMismatch ? `${sender.from}, but Gmail will show ${sender.login} because EMAIL_FROM and SMTP_USER differ.` : sender.freeMailbox ? `${sender.from}, a free mailbox address Brevo can’t authenticate. Use the program’s own domain.` : sender.from}
                />
              );
            })()}
            <Check ok={set("CRON_SECRET") || set("SUPABASE_CRON_SECRET")} label="Scheduled-job secret (CRON_SECRET / SUPABASE_CRON_SECRET)" />
            <Check
              ok={callsOk}
              warn={!calls || calls.ok + calls.failed === 0}
              label="Database → site connection"
              detail={
                !calls || calls.ok + calls.failed === 0
                  ? "No scheduled calls in the last hour."
                  : `Last hour: ${calls.ok} ok, ${calls.failed} failed · last answer ${calls.last_status ?? "none"} ${when(calls.last_at)}${
                      calls.last_status === 401 ? " — SUPABASE_CRON_SECRET in Vercel doesn’t match the database’s tfac_cron_secret (or needs a redeploy)." : calls.last_error && !callsOk ? ` — ${calls.last_error}` : ""
                    }`
              }
            />
            <Check ok={Boolean(job("tfac-maintenance")?.active)} label="Database maintenance (every 15 min)" detail="Expires stale requests, queues reminders, deletes unapproved student accounts after 14 days." />
            <Check
              ok={Boolean(job("tfac-email-drain")?.active)}
              warn
              label="Email delivery job (every 2 min)"
              detail={job("tfac-email-drain") ? `Last run: ${job("tfac-email-drain")?.last_run?.status ?? "—"} ${when(job("tfac-email-drain")?.last_run?.start)}` : "Not scheduled — emails from reminders only go out when the daily Vercel cron runs. See docs/SETUP.md §5."}
            />
            <Check
              ok={Boolean(job("tfac-safety-scan")?.active)}
              warn
              label="Safety scan job (hourly)"
              detail={`Last scan ${when(health.last_moderation?.started_at)}${health.last_moderation?.error ? ` — error: ${health.last_moderation.error}` : ""} · ${health.unscanned_messages} messages waiting`}
            />
            <Check ok={health.settings.admin_emails.length > 0 || (reviewers ?? []).some((r) => r.role === "admin")} label="Someone receives safety alerts" detail={health.settings.admin_emails.join(", ") || "Add an alert email on the left."} />
            {(() => {
              const pw = adminPasswordSource();
              const strong = pw.source === "hash" || (pw.source === "env" && (pw.length ?? 0) >= 12);
              return (
                <Check
                  ok={strong}
                  warn
                  label="Admin password (ADMIN_PASSWORD)"
                  detail={
                    pw.source === "env"
                      ? strong
                        ? "Your own password is set."
                        : `Your own password is set, but it is only ${pw.length} characters. Use 12 or more.`
                      : pw.source === "hash"
                        ? "Set as a hash (ADMIN_PASSWORD_HASH)."
                        : "Still the built-in password, whose hash is in the public repository. Set ADMIN_PASSWORD on Vercel and redeploy."
                  }
                />
              );
            })()}
            <Check ok={Boolean(SITE.contactEmail)} warn label="Public contact email (NEXT_PUBLIC_CONTACT_EMAIL)" detail={SITE.contactEmail || "Shown in the footer and legal pages."} />
          </ul>
          <p className="mt-3 text-xs text-muted">Values are never shown here — only whether each one is set. Database extensions: {health.extensions.join(", ")}.</p>
        </Panel>
      </div>

      <Panel id="data" title="Data checks" className="mt-4">
        {checks ? (
          <ul className="divide-y divide-line">
            {checks.map((c) => (
              <Check key={c.key} ok={c.ok && c.key !== "test_profiles"} warn={c.key === "test_profiles"} label={c.label} detail={c.note ?? undefined} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-clay-700">The checks couldn’t run. Reload the page to try again.</p>
        )}
        <p className="mt-3 text-xs text-muted">Run against the live database each time this page or Home loads. If one fails, it also shows in To do on Home.</p>
      </Panel>

      <Panel title="Admins" className="mt-4">
        <p className="mb-4 text-sm text-muted">
          The console opens from the footer disclaimer line and asks for the one admin password, which signs in the program’s admin account. People
          given the Admin role below can see admin data in the database too, but they still need that password to open this console.
        </p>
        <ul className="divide-y divide-line text-sm">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {a.full_name || a.email} <span className="text-muted">· {a.email}</span>
              </span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Partner reviewers (verify volunteer hours)" className="mt-4">
        <p className="mb-4 text-sm text-muted">
          Reviewers sign in to the regular site and see only the weekly hours queue. Ask them to create an account first, then enter their email here.
        </p>
        <RoleForm partners={(partners ?? []).map((p) => ({ id: p.id, name: p.name }))} />
        {(reviewers ?? []).some((r) => r.role === "reviewer") && (
          <ul className="mt-4 divide-y divide-line text-sm">
            {(reviewers ?? []).filter((r) => r.role === "reviewer").map((r) => (
              <li key={r.id} className="flex justify-between py-2">
                <span>{r.full_name || r.email}</span>
                <span className="text-muted">
                  {r.role} · {r.email}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Partner & cause" className="mt-4">
        <PartnerEditor partners={partners ?? []} />
      </Panel>
    </AdminPage>
  );
}
