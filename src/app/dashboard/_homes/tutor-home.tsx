import Link from "next/link";
import { ArrowUpRight, BadgeCheck, CalendarDays, Clock3, Hourglass, MessageCircle, PauseCircle, Users } from "lucide-react";
import { getPublicConfig, type Viewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getBookPairs, getMyPractice, getMySessions, getMyStudents, getMyThreads, getMyUpdates, getUnreadFromPeople } from "@/lib/data";
import { practiceByStudent } from "@/lib/practice";
import { formatHours } from "@/lib/hours";
import { checkFirst, homeNudge, isIdle, mostDue } from "@/lib/next-lesson";
import { bestSlot, friendlyDay } from "@/lib/slots";
import { formatTime } from "@/lib/time";
import { getProposeSlots } from "@/app/actions/lessons";
import { PracticeOverview } from "@/components/dashboard/practice-overview";
import { UpdatesPreview } from "@/components/dashboard/updates-preview";
import { PageHeader } from "@/components/dashboard/page-header";
import { LessonCard } from "@/components/dashboard/lesson-card";
import { AcceptingToggle } from "@/components/dashboard/accepting-toggle";
import { Notice } from "@/components/ui/notice";
import { TutorGuardianStatus } from "./tutor-guardian-status";
import { AccountCheckPanel, type CheckStatus } from "./account-check-panel";
import { LinkButton } from "@/components/ui/button";
import { HomeStart, type HomeNudge } from "./home-start";
import { greeting } from "./greeting";
import { PushCard } from "@/components/dashboard/push-toggle";
import { SetupSteps, type SetupStep } from "@/components/dashboard/setup-steps";

function Stat({ icon: Icon, label, value, hint, href }: { icon: typeof Clock3; label: string; value: string; hint?: string; href: string }) {
  return (
    <Link href={href} className="group block rounded-2xl border border-line bg-card p-5 transition hover:border-line-2 hover:shadow-lift">
      <span className="flex items-center justify-between">
        <Icon className="size-5 text-pine-700" strokeWidth={1.8} />
        <ArrowUpRight className="size-4 text-faint opacity-0 transition group-hover:opacity-100" />
      </span>
      <p className="display mt-3 text-4xl">{value}</p>
      <p className="mt-1 text-sm text-ink-2">{label}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </Link>
  );
}

export async function TutorHome({ viewer, passwordUpdated, welcome }: { viewer: Viewer; passwordUpdated?: boolean; welcome?: boolean }) {
  const supabase = await createClient();
  const first = viewer.profile.full_name.split(" ")[0] || "there";
  const [action, upcoming, all, { data: checkData }, updates, roster, practice, config, threads, pairs, fromPeople, { data: verifyCode }] = await Promise.all([
    getMySessions(supabase, "action"),
    getMySessions(supabase, "upcoming", 200),
    getMySessions(supabase, "all", 500),
    supabase.rpc("my_account_check"),
    getMyUpdates(supabase, { role: "tutor", isStudent: false }, 20),
    getMyStudents(supabase),
    getMyPractice(supabase),
    getPublicConfig(),
    getMyThreads(supabase),
    getBookPairs("tutor", viewer.id, first),
    getUnreadFromPeople(),
    supabase.rpc("my_verify_code", { p_action: "get" }),
  ]);
  // Off: only the admin pairs students with tutors.
  const canRequest = Boolean(config?.tutor_requests || config?.self_matching);
  const hasStudent = roster.some((r) => r.teachership_status === "active");
  const byStudent = practiceByStudent(practice);
  const practiceRows = roster
    .filter((r) => r.teachership_status === "active")
    .map((r) => ({ id: r.student_id, name: r.first_name, practice: byStudent.get(r.student_id) }));
  const check = checkData as { status: string; checked_at: string | null; hints: string[] } | null;
  const hints = check?.hints ?? [];
  const t = viewer.tutor!;
  const sum = (st: string[]) => all.filter((s) => st.includes(s.status)).reduce((a, s) => a + s.duration_minutes, 0);
  // Verified the moment the student confirms.
  const verified = sum(["verified"]);
  const awaitingStudent = sum(["completed"]);
  const activeStudents = roster.filter((r) => r.teachership_status === "active").length;
  // What's ahead, ones still waiting for the family's answer included. Ones waiting for this tutor are under "Needs your attention".
  const booked = upcoming.filter((u) => u.status === "scheduled");
  const comingUp = upcoming.filter((u) => u.status === "scheduled" || !u.awaiting_me);
  const unread = threads.filter((x) => x.unread).length;
  const canBook = hasStudent && t.status === "active";
  const start = checkFirst({ unread: fromPeople, idle: canBook && pairs.some((p) => isIdle(p)) });
  const due = canBook ? mostDue(pairs) : null;
  let nudge: HomeNudge | null = null;
  if (due) {
    const open = await getProposeSlots({ studentId: due.studentId });
    const data = open?.ok ? open.data : undefined;
    const slot = data && data.room !== 0 ? bestSlot(data.byMinutes[data.minutes.includes(45) ? 45 : data.minutes[0]] ?? []) : null;
    nudge = {
      ...homeNudge(due, { reader: "tutor", student: due.student, tutor: first }),
      href: `/dashboard/book?student=${due.studentId}`,
      when: slot ? `${friendlyDay(slot.date)} at ${formatTime(slot.start)}` : null,
      others: pairs.length > 1,
    };
  }
  const has = (st: string[]) => all.some((s) => st.includes(s.status));
  const profileDone = Boolean(viewer.profile.avatar_path && t.bio);
  // Asked here instead of at sign-up. Nobody can see a tutor until both are in (activate_tutor_if_ready checks).
  const needsTimes = !t.availability.length;
  const needsMeet = !t.meet_url;
  const ready = !needsTimes && !needsMeet;
  const profileNudge = profileDone ? {} : { href: "/dashboard/profile", cta: "Add a photo & intro" };
  // Where a new tutor stands, in the order it happens. Each step says who it's waiting on.
  const steps: SetupStep[] = [
    {
      label: "Finish your setup",
      detail: needsTimes
        ? `Tap the times you’re usually free${needsMeet ? ", then add your Google Meet link" : ""}. Families can’t see you until you do.`
        : "Add the Google Meet link you’ll teach on. Families can’t see you until you do.",
      done: ready,
      href: needsTimes ? "/dashboard/profile#free-times" : "/dashboard/profile#meet",
      cta: needsTimes ? "Add free times" : "Add Meet link",
    },
    {
      label: "Parent approves",
      detail: `Your parent approves from the email we sent them.${profileDone ? "" : " While you wait, add a photo and a short intro: families pick tutors with both far more often."}`,
      done: Boolean(t.guardian_approved_at),
      ...profileNudge,
    },
    {
      label: "Account check",
      detail: "Our automated account check reviews your profile, usually within minutes of your parent’s OK. Anything it can’t clear goes to a person on the team.",
      done: t.status === "active" || (ready && check?.status === "verified"),
      ...profileNudge,
    },
    {
      label: "Visible to families",
      detail: t.status === "active" ? "You’ve paused new students. Turn “Taking new students” back on so you can take on a student." : "We’ll email you the moment your profile is live.",
      done: t.status === "active" && t.accepting_students,
      href: "/dashboard/profile",
      cta: "Tutor profile",
    },
    canRequest
      ? { label: "Get a student", detail: "See the students who still need a tutor for your instrument and ask to teach one. They get an email and say yes or no.", done: hasStudent, href: "/dashboard/find-students", cta: "Get a student" }
      : { label: "Get a student", detail: "The program team matches you with a student who plays your instrument, and emails you.", done: hasStudent, href: "/dashboard/my-students", cta: "My students" },
    {
      label: "First lesson",
      detail: "Propose a time to your student, or accept their request under Lessons. Log it truthfully once it’s over.",
      done: has(["completed", "confirmed", "verified", "disputed", "rejected"]),
      ...(hasStudent && !has(["pending", "scheduled"]) ? { href: "/dashboard/my-students", cta: "Propose a time" } : { href: "/dashboard/lessons", cta: "See lessons" }),
    },
    { label: "Hours verified", detail: "Your student confirms you were there, and the hours count right away.", done: has(["confirmed", "verified"]), href: "/dashboard/hours", cta: "See hours" },
  ];

  const setupSteps = (t.status === "active" || t.status === "pending") && <SetupSteps title="Where you are" steps={steps} />;

  return (
    <>
      <PageHeader
        eyebrow={greeting()}
        title={`Hi, ${first}`}
        description="Your requests, lessons, your students’ practice, and your hours."
        actions={t.status === "active" ? <AcceptingToggle accepting={t.accepting_students} /> : undefined}
      />
      {passwordUpdated && <Notice tone="success" className="mb-6">Your password was updated.</Notice>}
      {welcome && (
        <Notice tone="success" className="mb-6 animate-rise" title={t.status === "active" ? "You’re live!" : "You’re all set up!"}>
          {t.status === "active"
            ? canRequest
              ? "Next, get a student: see who still needs a tutor for your instrument and ask to teach one."
              : "The program team can now match you with a student. You’ll get an email when they do."
            : t.guardian_approved_at && !ready
              ? "Your parent already approved you. One thing left: finish your setup below, and families will be able to find you."
              : t.guardian_approved_at
              ? "Your parent already approved you. Our automated account check is reviewing your profile, usually within minutes, and we’ll email you the moment families can see you."
              : `We just emailed ${t.guardian_email || "your parent or guardian"} a button to approve you.${ready ? "" : " While you wait, finish your setup below."} After that, our automated account check reviews your profile, usually within minutes, and we’ll email you the moment families can see you.`}
        </Notice>
      )}
      {t.status === "pending" && !t.guardian_approved_at && (
        <TutorGuardianStatus guardianName={t.guardian_name ?? ""} guardianEmail={t.guardian_email ?? ""} lastSent={t.guardian_last_invited_at} />
      )}
      {((t.status === "pending" && t.guardian_approved_at && ready) || t.status === "active") && (
        <AccountCheckPanel status={(check?.status as CheckStatus | undefined) ?? null} checkedAt={check?.checked_at ?? null} hints={hints} live={t.status === "active"} />
      )}
      {t.status === "paused" && (
        <Notice tone="warning" className="mb-6" title="Your profile is paused">
          Families can’t see you or request lessons right now{t.status_reason ? `: ${t.status_reason}` : "."} The program team will be in touch.
        </Notice>
      )}
      {t.status === "removed" && (
        <Notice tone="danger" className="mb-6" title="Your tutor profile is no longer active">
          If you believe this is a mistake, please contact the program administrator.
        </Notice>
      )}

      {/* Nobody to teach yet: where they stand comes first. */}
      {!hasStudent && setupSteps}

      <HomeStart
        canBook={canBook}
        nudge={nudge}
        first={start === "book"}
        detail={hasStudent ? "Pick a time and send it. Your student gets an email, and it’s booked once they say yes." : "This opens as soon as you have a student."}
        tiles={[
          { href: "/dashboard/lessons", label: "Lessons", hint: action.length ? "Waiting for you" : "Requests and booked", icon: CalendarDays, badge: action.length },
          { href: "/dashboard/messages", label: "Messages", hint: "Students and families", icon: MessageCircle, badge: unread, first: start === "messages" },
          { href: "/dashboard/my-students", label: "My students", hint: "Practice and next lessons", icon: Users },
          { href: "/dashboard/hours", label: "Verified hours", hint: `${formatHours(verified)} so far`, icon: Clock3 },
        ]}
      />

      {action.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <span className="size-2 rounded-full bg-brass-500" /> Needs your attention
            </h2>
            <Link href="/dashboard/lessons?tab=action" className="text-sm text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
              See all
            </Link>
          </div>
          <div className="grid gap-4">
            {action.slice(0, 4).map((s) => (
              <LessonCard key={s.id} s={s} />
            ))}
          </div>
        </section>
      )}

      <section className="mb-10">
        <h2 className="mb-3 text-lg font-semibold">Coming up</h2>
        {comingUp.length ? (
          <div className="grid gap-4">
            {comingUp.slice(0, 3).map((s) => (
              <LessonCard key={s.id} s={s} />
            ))}
            {comingUp.length > 3 && (
              <Link href="/dashboard/lessons?tab=upcoming" className="justify-self-start text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
                See all {comingUp.length}
              </Link>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-line-2 px-5 py-6 text-sm text-muted">
            {t.status === "active" ? hasStudent ? "Nothing booked yet. Pick a time above and send it." : "No lessons booked yet. When a student requests a time, you’ll get an email." : "Lessons will appear here once your profile is active."}
          </div>
        )}
      </section>

      <div className="mb-10 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat href="/dashboard/lessons?tab=history" icon={BadgeCheck} label="Lessons taught" value={String(all.filter((s) => ["completed", "confirmed", "verified"].includes(s.status)).length)} hint="Every one you’ve logged" />
        <Stat href="/dashboard/lessons?tab=history" icon={Hourglass} label="Awaiting student check-in" value={formatHours(awaitingStudent)} hint="Logged, not yet confirmed" />
        <Stat href="/dashboard/my-students" icon={Users} label="Active students" value={`${activeStudents}/${t.max_students}`} hint="Change your limit in Profile" />
        <Stat href="/dashboard/lessons?tab=upcoming" icon={CalendarDays} label="Upcoming lessons" value={String(booked.length)} hint="See your schedule" />
      </div>

      {verified > 0 && (
        <section aria-labelledby="home-hours" className="mb-10 flex flex-col gap-3 rounded-2xl border border-line bg-card p-5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 id="home-hours" className="flex items-center gap-2 text-[15px] font-semibold">
              <BadgeCheck className="size-4 text-pine-700" aria-hidden /> {formatHours(verified)} verified {verified === 60 ? "hour" : "hours"} on your record
            </h2>
            <p className="mt-1 text-sm text-muted">{verifyCode ? "Your online record is live. Send the link to a school or honor-society advisor." : "Make a link so a school or honor-society advisor can check them online."}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {verifyCode && (
              <LinkButton href={`/verify/${verifyCode}`} target="_blank" size="sm">
                Check these hours online
              </LinkButton>
            )}
            <LinkButton href="/dashboard/hours#online" size="sm" variant={verifyCode ? "secondary" : "primary"}>
              {verifyCode ? "Copy the link" : "Check these hours online"}
            </LinkButton>
          </div>
        </section>
      )}

      {hasStudent && setupSteps}

      {/* Nice to have, so below booking and lessons. */}
      {ready && !t.teaching_style && (
        <Notice
          tone="info"
          className="mb-6"
          title="Say how you like to teach"
          action={<LinkButton href="/dashboard/profile#teaching" size="sm" variant="secondary">Add it</LinkButton>}
        >
          A few taps, and students who’ll click with your style see you first.
        </Notice>
      )}
      {t.status === "active" && hints.length > 0 && (
        <Notice tone="info" className="mb-6" title="Make your profile stronger">
          <ul className="list-disc space-y-0.5 pl-5">
            {hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </Notice>
      )}

      <PracticeOverview students={practiceRows} />

      {canRequest && t.status === "active" && (
        <section className="mb-10 flex flex-col gap-4 rounded-2xl border border-pine-200 bg-pine-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold text-pine-900">{hasStudent ? "Get another student" : "Get a student"}</p>
            <p className="text-sm text-pine-800/80">See who still needs a tutor for your instrument, and ask to teach one.</p>
          </div>
          <LinkButton href="/dashboard/find-students" size="sm">
            See students
          </LinkButton>
        </section>
      )}

      <UpdatesPreview items={updates} />
      <PushCard publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY} />


      <p className="mt-10 flex items-center gap-2 text-xs text-muted">
        <PauseCircle className="size-4" /> Need a break? Turn off “Accepting new students” — your current students can still book with you.
      </p>
    </>
  );
}
