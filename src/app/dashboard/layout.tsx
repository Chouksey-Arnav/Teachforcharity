import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, LogOut } from "lucide-react";
import { getPublicConfig, requireViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { Logo } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { MobileChrome, SidebarNav } from "@/components/dashboard/nav";
import { navFor, type NavCounts } from "@/components/dashboard/nav-config";
import { NavTrail } from "@/components/dashboard/back-link";
import { PushBanner } from "@/components/dashboard/push-banner";
import { LiveRefresh } from "@/components/dashboard/live-refresh";
import { AskParentPopup } from "@/components/ask-parent-popup";
import { AccountSwitch } from "@/components/account-switch";
import { canSwitchFrom } from "@/lib/admin/switch";
import { signOut } from "@/app/actions/auth";
import { collapsePendingSeries, getBookPairs, getFamilyStudents, getUnreadFromPeople, type MySession } from "@/lib/data";
import { checkFirst, isIdle } from "@/lib/next-lesson";
import { SetupBar } from "@/components/dashboard/setup-bar";
import { familySetupStep, tutorSetupStep, type NextStep } from "@/lib/next-step";
import { TermsBanner } from "@/components/dashboard/terms-banner";
import { roleLabel } from "@/components/site/account";
import { AttendanceCheckIn, AttendanceVerdicts, type AttendancePrompt, type AttendanceVerdict } from "@/components/dashboard/check-ins";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  const supabase = await createClient();

  if (viewer.role === "admin") redirect("/admin");

  const counts: NavCounts = { action: 0, unread: 0, updates: 0 };
  let prompts: AttendancePrompt[] = [];
  let verdicts: AttendanceVerdict[] = [];
  // Fetched alongside the counts: it doesn't depend on them.
  const configP = getPublicConfig();
  let setup: NextStep | null = null;
  if (viewer.role === "family" || viewer.role === "tutor") {
    // After a lesson: families are asked "was the tutor there?" on their next visit; tutors see the answer.
    const [actions, threads, checkIns, updates, fromPeople, pairs, program] = await Promise.all([
      supabase.rpc("my_sessions", { p_scope: "action", p_limit: 100 }),
      supabase.rpc("my_threads"),
      viewer.role === "family" ? supabase.rpc("my_attendance_prompts") : supabase.rpc("my_attendance_verdicts"),
      supabase.from("updates").select("id", { count: "exact", head: true }).is("read_at", null),
      getUnreadFromPeople(),
      // A tutor who is paused has nobody to book.
      viewer.role === "tutor" && viewer.tutor?.status !== "active" ? [] : getBookPairs(viewer.role, viewer.id, viewer.role === "tutor" ? viewer.profile.full_name.split(" ")[0] || "there" : ""),
      supabase.rpc("family_comms_threads"),
    ]);
    if (viewer.role === "family") prompts = (checkIns.data ?? []) as AttendancePrompt[];
    else verdicts = (checkIns.data ?? []) as AttendanceVerdict[];
    // A pending weekly request is one thing to answer, not one per week.
    counts.action = collapsePendingSeries((actions.data ?? []) as MySession[]).length;
    counts.unread = [...(threads.data ?? []), ...(program.data ?? [])].filter((t) => t.unread).length;
    counts.updates = updates.count ?? 0;
    // Someone they can book with means setup is done, so most visits skip the extra query.
    if (viewer.role === "tutor" && viewer.tutor) {
      const t = viewer.tutor;
      setup = tutorSetupStep({ status: t.status, hasTimes: t.availability.length > 0, hasMeet: Boolean(t.meet_url), parentApproved: Boolean(t.guardian_approved_at) });
    } else if (viewer.role === "family" && !pairs.length) {
      const students = await getFamilyStudents(supabase, viewer.id, await configP);
      setup = familySetupStep({
        isStudent: viewer.profile.account_kind === "student",
        students: students.map((s) => ({ id: s.id, name: s.first_name, hasInstrument: s.subjects.length > 0, approved: s.consentActive, hasTimes: s.availability.length > 0 })),
      });
    }
    counts.first = checkFirst({ unread: fromPeople, idle: pairs.some((p) => isIdle(p)) });
  }
  // Existing users accept revised Terms here; new users accept them during onboarding.
  const config = await configP;
  const termsOutdated =
    (viewer.role === "family" || viewer.role === "tutor") && !!viewer.profile.terms_version && !!config?.terms_version && viewer.profile.terms_version !== config.terms_version;
  const alsoAdmin = viewer.role === "tutor" && (await canSwitchFrom(viewer.id, "tutor"));
  // A tutor nobody can see until their parent answers: the pop-up says to go and ask.
  const t = viewer.tutor;
  const askParent = t && t.status === "pending" && !t.guardian_approved_at && t.guardian_email && t.guardian_last_invited_at ? { name: t.guardian_name ?? "", email: t.guardian_email, sentAt: t.guardian_last_invited_at } : null;
  const nav = navFor(viewer.role, counts, viewer.profile.account_kind, config?.self_matching, config?.tutor_requests);
  const name = viewer.profile.full_name || viewer.email;
  const account = {
    name,
    email: viewer.email,
    avatarPath: viewer.profile.avatar_path,
    roleLabel: roleLabel(viewer),
  };

  return (
    <div className="app-shell min-h-dvh lg:grid lg:grid-cols-[256px_1fr] print:block">
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col print:!hidden overflow-y-auto border-r border-line bg-paper-2 px-3 py-5 lg:flex">
        <Logo href="/dashboard" className="px-2.5" />
        {alsoAdmin && <AccountSwitch here="tutor" className="mt-5" />}
        <div className={`${alsoAdmin ? "mt-5" : "mt-7"} flex flex-1 flex-col`}>
          <SidebarNav nav={nav} />
        </div>
        <Link href="/" className="app-nav-item mt-6 text-[13px] text-muted">
          <ExternalLink className="size-3.5" /> Public website
        </Link>
        <div className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-white p-2.5">
          <Avatar name={name} path={viewer.profile.avatar_path} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-muted">{account.roleLabel}</p>
          </div>
          <form action={signOut}>
            <button className="rounded-lg p-2 text-muted transition hover:bg-paper-2 hover:text-ink" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </aside>

      <div className="lm-wash min-w-0 print:before:hidden">
        <div className="print:hidden">
          <MobileChrome nav={nav} account={account} alsoAdmin={alsoAdmin} />
        </div>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl px-4 pb-28 pt-6 outline-none sm:px-6 lg:px-12 lg:pb-16 lg:pt-12">
          {termsOutdated && <TermsBanner tutor={viewer.role === "tutor"} />}
          {setup && <SetupBar title={setup.title} />}
          <AttendanceVerdicts verdicts={verdicts} />
          {children}
        </main>
      </div>
      <AttendanceCheckIn prompts={prompts} isStudent={viewer.profile.account_kind === "student"} />
      {askParent && <AskParentPopup who="tutor" parentName={askParent.name} parentEmail={askParent.email} sentAt={askParent.sentAt} />}
      <LiveRefresh userId={viewer.id} />
      <PushBanner />
      <NavTrail />
    </div>
  );
}
