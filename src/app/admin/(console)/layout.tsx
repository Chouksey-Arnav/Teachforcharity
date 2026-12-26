import type { Metadata } from "next";
import { LogOut, Send } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";
import { AdminMobileBar, AdminSideNav, PeopleSearch } from "@/components/admin/nav";
import { AdminLiveProvider, LiveStatus } from "@/components/admin/live";
import { adminDb, requireAdmin } from "@/lib/admin/session";
import { AccountSwitch } from "@/components/account-switch";
import { canSwitchFrom } from "@/lib/admin/switch";
import { adminLogout } from "@/app/actions/admin";
import { missingAdminDbUpdates } from "@/lib/admin/setup";
import { Notice } from "@/components/ui/notice";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  const db = await adminDb();
  const [r, f, c, missingUpdates, linked] = await Promise.all([
    db.from("incidents").select("id", { count: "exact", head: true }).neq("status", "resolved"),
    db.from("moderation_flags").select("id", { count: "exact", head: true }).eq("status", "open").in("severity", ["high", "critical"]),
    db.from("contact_messages").select("id", { count: "exact", head: true }).eq("status", "new"),
    db.auth.getSession().then(({ data }) => missingAdminDbUpdates(data.session?.access_token)),
    canSwitchFrom(me.userId!, "admin"),
  ]);
  const counts = { reports: r.count ?? 0, flags: f.count ?? 0, inbox: c.count ?? 0 };

  return (
    <AdminLiveProvider>
    <div className="app-shell admin-compact min-h-dvh bg-paper lg:grid lg:grid-cols-[216px_1fr]">
      <a href="#main" className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-line bg-paper-2 px-2.5 py-4 lg:flex">
        <Logo href="/admin" className="px-2" />
        <AccountSwitch here="admin" linked={linked} className="mx-1 mt-4" />
        <LinkButton href="/admin/outreach#compose" size="sm" className="mx-1 mt-3 shrink-0">
          <Send className="size-3.5" /> Write an email
        </LinkButton>
        <PeopleSearch className="mx-1 mt-2" />
        <div className="mt-4 flex-1">
          <AdminSideNav counts={counts} />
        </div>
        <form action={adminLogout}>
          <p className="truncate px-2.5 text-xs text-faint" title={me.email ?? undefined}>
            {me.email}
          </p>
          <button className="app-nav-item mt-1 w-full text-muted">
            <LogOut className="size-4" /> Sign out
          </button>
        </form>
      </aside>
      <div className="lm-wash min-w-0">
        <AdminMobileBar counts={counts} linked={linked} />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl px-3 pb-10 pt-2 outline-none sm:px-5 lg:px-7 lg:pt-3">
          <div className="mb-2 flex justify-end">
            <LiveStatus />
          </div>
          {!!missingUpdates?.length && (
            <Notice tone="warning" title="Some of the console isn’t switched on in the database yet" className="mb-4">
              These database updates haven’t been run on Supabase, so the parts they power won’t load:{" "}
              {missingUpdates.map((u) => `${u.what} (${u.file})`).join("; ")}.
            </Notice>
          )}
          {children}
        </main>
      </div>
    </div>
    </AdminLiveProvider>
  );
}
