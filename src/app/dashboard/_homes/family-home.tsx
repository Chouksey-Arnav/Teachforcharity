import Link from "next/link";
import { ArrowRight, CalendarDays, HandHeart, ListChecks, MessageCircle, ShieldAlert, Sparkles, UserRound } from "lucide-react";
import type { Viewer } from "@/lib/viewer";
import { getPublicConfig } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { getBookPairs, getBookingRoom, getCandidates, getCurrentTutorIds, getFamilyStudents, getKeptTutorIds, getMyOffers, getMyPractice, getMySessions, getMyTeacherships, getMyThreads, getMyUpdates, getOpenSlotsByTutor, getUnreadFromPeople, roomWith, studentBusy, toStudentProfile } from "@/lib/data";
import { dailyEnded } from "@/lib/practice";
import { bestSlot, bookAgainSlot, defaultMinutes, friendlyDay, openSlots } from "@/lib/slots";
import { checkFirst, homeNudge, isIdle, mostDue } from "@/lib/next-lesson";
import { BetterMatches } from "@/components/dashboard/better-matches";
import { UpdatesPreview } from "@/components/dashboard/updates-preview";
import { PracticeBoard } from "@/components/dashboard/practice-board";
import { HomeStart, type HomeNudge } from "./home-start";
import { NextLessonSection, YourTutors, type MyTutor } from "./family-sections";
import { matchTutors } from "@/lib/matching";
import { LEVEL_INFO } from "@/lib/constants";
import { PageHeader } from "@/components/dashboard/page-header";
import { LessonCard } from "@/components/dashboard/lesson-card";
import { TutorCard } from "@/components/dashboard/tutor-card";
import { CauseCard } from "@/components/site/sections";
import { causeReady } from "@/lib/cause";
import { Notice } from "@/components/ui/notice";
import { Empty } from "@/components/ui/empty";
import { LinkButton } from "@/components/ui/button";
import { greeting } from "./greeting";
import { SetupSteps, type SetupStep } from "@/components/dashboard/setup-steps";
import { AnswerRequest } from "@/components/dashboard/answer-request";
import { PushCard } from "@/components/dashboard/push-toggle";
import { signRequestToken } from "@/lib/links";
import { GuardianStatus } from "./guardian-status";
import { Avatar } from "@/components/ui/avatar";
import { formatDate, formatRelative, formatTime } from "@/lib/time";

export async function FamilyHome({ viewer, welcome }: { viewer: Viewer; welcome?: boolean }) {
  const supabase = await createClient();
  const config = await getPublicConfig();
  const isStudent = viewer.profile.account_kind === "student";
  // Off: the admin matches, so no suggestions from the algorithm.
  const selfMatching = config?.self_matching ?? false;
  const [students, action, upcoming, history, offers, { data: guardian }, practice, updates, teacherships, room, threads, pairs, fromPeople] = await Promise.all([
    getFamilyStudents(supabase, viewer.id, config),
    getMySessions(supabase, "action"),
    getMySessions(supabase, "upcoming", 100),
    getMySessions(supabase, "all", 50),
    getMyOffers(supabase),
    isStudent
      ? supabase.from("guardians").select("name, email, last_invited_at").eq("account_id", viewer.id).maybeSingle()
      : Promise.resolve({ data: null }),
    getMyPractice(supabase),
    getMyUpdates(supabase, { role: "family", isStudent }, 20),
    getMyTeacherships(supabase),
    getBookingRoom(supabase),
    getMyThreads(supabase),
    getBookPairs("family", viewer.id, ""),
    getUnreadFromPeople(),
  ]);
  // The board on Home: groups that still have something to do (notes show with their tasks).
  const openGroups = new Set(
    practice.filter((p) => p.kind === "task" && (p.repeat === "daily" ? !dailyEnded(p) : !p.done_at)).map((p) => `${p.tutor_id}:${p.student_id}`),
  );
  const homePractice = practice.filter((p) => openGroups.has(`${p.tutor_id}:${p.student_id}`));

  // Top matches for each student's first instrument.
  const matchSets = await Promise.all(
    (selfMatching ? students : [])
      .filter((s) => s.subjects.length && (s.consent || isStudent))
      .slice(0, 3)
      .map(async (s) => {
        const target = s.subjects[0];
        const [cands, current, kept] = await Promise.all([
          getCandidates(supabase, target.subject_id),
          getCurrentTutorIds(supabase, s.id),
          getKeptTutorIds(supabase, s.id),
        ]);
        // Current tutors have their own "Your tutors" row, so suggest others here.
        const matches = matchTutors(toStudentProfile(s, current, kept), target.subject_id, cands)
          .filter((m) => m.canRequest && !current.includes(m.tutorId))
          .slice(0, 3);
        const picked = matches.map((m) => ({ m, t: cands.find((c) => c.tutorId === m.tutorId)! }));
        const slots = await getOpenSlotsByTutor(supabase, picked.map((p) => p.t), s, studentBusy(upcoming, s.id));
        return { student: s, target, matches: picked.map((p) => ({ ...p, slots: slots.get(p.t.tutorId) ?? [] })), hasTutor: current.length > 0 };
      }),
  );
  // Approved, with an instrument, and nobody to teach it yet: the program team is on it.
  const waiting = selfMatching ? [] : students.filter((s) => s.consent && s.subjects.length && !offers.some((o) => o.student_id === s.id) && !teacherships.some((t) => t.student_id === s.id));
  const matched = teacherships.length > 0;
  const needsConsent = isStudent ? [] : students.filter((s) => !s.consent);
  const awaitingParent = isStudent && students.some((s) => !s.consent);
  const deleteOn = formatDate(new Date(new Date(viewer.profile.created_at).getTime() + 14 * 86400000));
  const first = viewer.profile.full_name.split(" ")[0] || "there";
  // Each tutor a student works with, and the next lesson to suggest: the soonest open day, at their usual time if it's open.
  const from = new Date();
  const tutors: MyTutor[] = await Promise.all(
    teacherships.map(async (th) => {
      const student = students.find((s) => s.id === th.student_id);
      const minutes = th.last_minutes ?? defaultMinutes(th.session_minutes, student?.preferred_minutes);
      let again: MyTutor["again"] = null;
      // Three lessons ahead already: nothing to suggest until one happens.
      const full = roomWith(room, th.tutor_id, th.student_id) === 0;
      if (!th.blocked && !full) {
        // Look from the last lesson already booked (a weekly run can reach weeks ahead) for four more weeks.
        const latest = upcoming.filter((u) => u.tutor_id === th.tutor_id && u.student_id === th.student_id && u.status === "scheduled").map((u) => u.start_at).sort().pop();
        const searchFrom = new Date(Math.max(from.getTime(), latest ? Date.parse(latest) : 0));
        const { data: tb } = await supabase.rpc("tutor_busy_times", { p_tutor: th.tutor_id, p_from: searchFrom.toISOString(), p_to: new Date(searchFrom.getTime() + 30 * 86400000).toISOString() });
        const slots = openSlots({
          tutorAvailability: th.availability,
          studentAvailability: student?.availability ?? [],
          busy: [...(tb ?? []).map((b) => ({ start: b.start_at, end: b.end_at })), ...studentBusy(upcoming, th.student_id)],
          minutes,
          days: Math.min(89, Math.ceil((searchFrom.getTime() - from.getTime()) / 86400000) + 29),
          leadHours: th.min_notice_hours,
        });
        const pick = th.last_start_at ? bookAgainSlot(th.last_start_at, slots, latest) : bestSlot(slots);
        again = pick ? { date: pick.date, time: pick.time, start: pick.start } : null;
      }
      return {
        teachershipId: th.teachership_id,
        tutorId: th.tutor_id,
        name: th.tutor_name,
        avatar: th.tutor_avatar,
        studentId: th.student_id,
        studentName: th.student_name,
        subjectId: th.subject_id,
        subjectName: th.subject_name,
        threadId: th.thread_id,
        nextLessonAt: th.next_lesson_at,
        instant: th.instant,
        blocked: th.blocked === "consent" || th.blocked === "tutor_unavailable" ? th.blocked : full ? "full" : null,
        again,
        firstLesson: !th.last_start_at,
        minutes,
      };
    }),
  );
  const unread = threads.filter((t) => t.unread).length;
  const start = checkFirst({ unread: fromPeople, idle: pairs.some((p) => isIdle(p)) });
  // The person to book with next, in words for whoever is reading, with their soonest open time ready to tap.
  const due = mostDue(pairs);
  const dueSlot = due && tutors.find((t) => t.tutorId === due.tutorId && t.studentId === due.studentId)?.again;
  const nudge: HomeNudge | null = due && {
    ...homeNudge(due, { reader: isStudent ? "student" : "parent", student: due.student, tutor: due.tutor }),
    href: `/dashboard/tutors/${due.tutorId}?student=${due.studentId}&subject=${due.subjectId}${dueSlot ? `&slot=${encodeURIComponent(dueSlot.start)}` : ""}#book`,
    when: dueSlot ? `${friendlyDay(dueSlot.date)} at ${formatTime(dueSlot.start)}` : null,
    others: pairs.length > 1,
  };
  const consented = students.length > 0 && students.every((s) => s.consent);
  const verified = students.length > 0 && students.every((s) => s.consentActive);
  const requested = history.length > 0;
  const hadLesson = history.some((s) => ["completed", "confirmed", "verified"].includes(s.status));
  const steps: SetupStep[] = isStudent
    ? [
        { label: "Make your music profile", detail: "Tell us your instrument and when you’re free.", done: students.some((s) => s.subjects.length), href: "/dashboard/students", cta: "Finish profile" },
        { label: "Parent approves", detail: "Your parent opens the email we sent and taps one button.", done: verified },
        ...(selfMatching
          ? [{ label: "Request a lesson", detail: "Pick a tutor you like and ask for a time.", done: requested, href: "/dashboard/tutors", cta: "Find tutors" }]
          : [
              { label: "Get your tutor", detail: "Say yes when a tutor asks to teach you, or the program team matches you. You’ll get an email.", done: matched || requested, ...(offers.length ? { href: "#requests", cta: "Answer" } : matched ? { href: "/dashboard/tutors" } : {}) },
              { label: "Book a lesson", detail: "Open your tutor and tap a time that works.", done: requested, ...(matched ? { href: "/dashboard/tutors", cta: "Pick a time" } : {}) },
            ]),
        { label: "Have your first lesson", detail: "Join from Lessons when it’s time. Afterward, we’ll ask you here if your tutor was there.", done: hadLesson, href: "/dashboard/lessons", cta: "See lessons" },
      ]
    : [
        { label: "Add your student", detail: "Their grade, instrument and level.", done: students.length > 0, href: "/dashboard/students/new", cta: "Add a student" },
        { label: "Approve lessons", detail: "Read the short list and tap once. Lessons can’t be booked until you do.", done: consented, href: "/dashboard/students", cta: "Approve" },
        ...(selfMatching
          ? [{ label: "Request a lesson", detail: "Open a matched tutor and pick a time — they’re emailed right away.", done: requested, href: "/dashboard/tutors", cta: "Find tutors" }]
          : [
              { label: "Get a tutor", detail: "Say yes when a tutor asks to teach your student, or the program team matches them. You’ll get an email.", done: matched || requested, ...(offers.length ? { href: "#requests", cta: "Answer" } : matched ? { href: "/dashboard/tutors" } : {}) },
              { label: "Book a lesson", detail: "Open the tutor and tap a time. They’re emailed right away.", done: requested, ...(matched ? { href: "/dashboard/tutors", cta: "Pick a time" } : {}) },
            ]),
        { label: "First lesson", detail: "After the lesson, the site asks whether the tutor was there — your answer is how their hours count.", done: hadLesson, href: "/dashboard/lessons", cta: "See lessons" },
      ];

  const setupSteps = <SetupSteps title={isStudent ? "Getting started" : "Getting your student started"} steps={steps} />;

  return (
    <>
      <PageHeader eyebrow={greeting()} title={`Hi, ${first}`} description={isStudent ? "Everything you need is on this page." : "Everything about lessons is on this page."} />

      {welcome && (
        <Notice tone="success" className="mb-6" title="You’re all set up!">
          {!selfMatching
            ? `Your profile is ready. ${awaitingParent ? "Once your parent approves, the" : "The"} program team will match ${isStudent ? "you" : "your student"} with a tutor and email you.`
            : awaitingParent
            ? "Your profile is ready. Below are tutors who match you best — you can request a lesson as soon as your parent approves."
            : "Your profile is ready. Below are your best tutor matches."}
        </Notice>
      )}

      {awaitingParent && <GuardianStatus guardian={guardian} deleteOn={deleteOn} />}

      {/* Nobody to book with yet: what to do next comes before everything else. */}
      {!matched && !selfMatching && setupSteps}

      <HomeStart
        canBook={matched || selfMatching}
        nudge={nudge}
        first={start === "book"}
        detail={
          !matched
            ? selfMatching
              ? "Pick a tutor and a time. We email them right away."
              : "This opens as soon as there’s a tutor to book with."
            : tutors.length === 1
              ? `Tap one of ${tutors[0].name.split(" ")[0]}’s open times, and we email them right away.`
              : "Pick a tutor, then tap a time. We email them right away."
        }
        tiles={[
          { href: "/dashboard/lessons", label: "Lessons", hint: action.length ? "Waiting for your answer" : "Booked and past", icon: CalendarDays, badge: action.length },
          { href: "/dashboard/messages", label: "Messages", hint: "Talk with your tutor", icon: MessageCircle, badge: unread, first: start === "messages" },
          { href: "/dashboard/practice", label: "Practice", hint: isStudent ? "What to work on" : "Homework and notes", icon: ListChecks },
          { href: "/dashboard/students", label: isStudent ? "My music profile" : "Students & consent", hint: isStudent ? "Instruments and free times" : "Details and approval", icon: UserRound },
        ]}
      />

      {waiting.length > 0 && (
        <Notice tone="info" className="mb-6" title={isStudent ? "We’re finding you a tutor" : `We’re finding ${waiting.map((s) => s.first_name).join(" and ")} a tutor`}>
          {config?.tutor_requests
            ? `Tutors who play ${isStudent ? "your" : "the same"} instrument can ask to teach ${isStudent ? "you" : "them"}, and the program team can match you too. You’ll get an email either way.`
            : `The program team picks someone who teaches ${isStudent ? "your" : "the same"} instrument and has room. You’ll get an email as soon as you’re matched.`}
        </Notice>
      )}

      {offers.length > 0 && (
        <section id="requests" className="mb-10 scroll-mt-20" aria-labelledby="requests-title">
          <h2 id="requests-title" className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <HandHeart className="size-5 text-pine-700" aria-hidden /> {offers.length === 1 ? "A tutor wants" : "Tutors who want"} to teach {isStudent ? "you" : "your student"}
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {offers.map((o) => {
              // The same link their email has: one page and one way to answer.
              const token = signRequestToken(o.id);
              return (
                <article key={o.id} className="flex gap-3 rounded-2xl border border-line bg-card p-4 shadow-card">
                  <Avatar name={o.tutor_name} path={o.tutor_avatar} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <strong>{o.tutor_name}</strong> would like to teach {isStudent ? "you" : o.student_name} {o.subject_name}
                    </p>
                    {o.note && <p className="mt-1 line-clamp-2 text-[13px] text-muted">“{o.note}”</p>}
                    <p className="mb-3 mt-1 text-xs text-faint">
                      {formatRelative(o.created_at)}
                      {token && (
                        <>
                          {" · "}
                          <Link href={`/request/${encodeURIComponent(token)}`} className="underline underline-offset-2">
                            See who they are
                          </Link>
                        </>
                      )}
                    </p>
                    {token && <AnswerRequest token={token} tutorName={o.tutor_name} />}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {needsConsent.length > 0 && (
        <Notice
          tone="warning"
          className="mb-6"
          title={`Your approval is needed for ${needsConsent.map((s) => s.first_name).join(" and ")}`}
          action={<LinkButton href="/dashboard/students" size="sm" variant="secondary">Approve</LinkButton>}
        >
          Lessons can’t be requested until a parent or guardian approves. It’s one tap.
        </Notice>
      )}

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
            {action.slice(0, 3).map((s) => (
              <LessonCard key={s.id} s={s} />
            ))}
          </div>
        </section>
      )}

      {(selfMatching || matched || upcoming.length > 0) && <NextLessonSection upcoming={upcoming} isStudent={isStudent} />}
      <YourTutors tutors={tutors} isStudent={isStudent} multipleStudents={students.length > 1} />

      {(matched || selfMatching) && setupSteps}

      {selfMatching && students.filter((s) => s.subjects.length && s.consent).slice(0, 1).map((s) => <BetterMatches key={s.id} student={s} isStudent={isStudent} />)}

      {homePractice.length > 0 && (
        <section className="mb-10" aria-labelledby="home-practice">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 id="home-practice" className="text-lg font-semibold">
              {isStudent ? "Your practice" : "Practice this week"}
            </h2>
            <Link href="/dashboard/practice" className="shrink-0 text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
              Practice board
            </Link>
          </div>
          <PracticeBoard items={homePractice} view="family" limit={4} showStudent={students.length > 1} />
        </section>
      )}

      {students.length === 0 ? (
        <Empty icon={<Sparkles className="size-5" />} title="Add your student" action={<LinkButton href="/dashboard/students/new">Add a student</LinkButton>}>
          {selfMatching ? "Tell us about your middle schooler to see their tutor matches." : "Tell us about your middle schooler, and we’ll match them with a tutor."}
        </Empty>
      ) : (
        matchSets.filter((x) => x.matches.length || !x.hasTutor).map(({ student, target, matches, hasTutor }) => (
          <section key={student.id} className="mb-10">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="display text-3xl">
                  {hasTutor ? (isStudent ? "More tutors for you" : `More tutors for ${student.first_name}`) : isStudent ? "Your top matches" : `Top matches for ${student.first_name}`}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {target.name} · {LEVEL_INFO[target.level].label}
                  {student.subjects.length > 1 && ` · plus ${student.subjects.length - 1} more instrument${student.subjects.length > 2 ? "s" : ""}`}
                </p>
              </div>
              <LinkButton href={`/dashboard/tutors?student=${student.id}`} variant="ghost" size="sm">
                All matches <ArrowRight className="size-4" />
              </LinkButton>
            </div>
            {matches.length ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {matches.map(({ m, t, slots }) => (
                  <TutorCard key={t.tutorId} tutor={t} match={m} slots={slots} href={`/dashboard/tutors/${t.tutorId}?student=${student.id}&subject=${target.subject_id}`} />
                ))}
              </div>
            ) : (
              <Notice tone="info" title={`No ${target.name.toLowerCase()} tutors are available yet`}>
                New tutors join regularly, and the program team can see which instruments families are waiting on. Check back soon — we’ll show matches here the moment one is available.
              </Notice>
            )}
          </section>
        ))
      )}

      <UpdatesPreview items={updates} />

      <PushCard publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY} />

      <section className="mb-10 rounded-2xl border border-line bg-card p-5 sm:flex sm:items-center sm:gap-5">
        <ShieldAlert className="size-6 shrink-0 text-clay-700" />
        <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-2 sm:mt-0">
          {isStudent ? (
            <>
              <strong>Stay safe:</strong> keep every message on this site, never share your phone, address, or social media, and have a parent
              nearby during lessons. If anything ever feels weird or uncomfortable,{" "}
              <Link href="/dashboard/report" className="font-medium text-clay-700 underline underline-offset-2">tell us</Link> — you won’t get in trouble.
            </>
          ) : (
            <>
              <strong>During every lesson,</strong> a parent or guardian must be reachable by phone or text. Lessons are never recorded. If anything
              ever feels off, <Link href="/dashboard/report" className="font-medium text-clay-700 underline underline-offset-2">report a concern</Link> right
              away.
            </>
          )}
        </p>
      </section>

      {causeReady(config) && <CauseCard config={config} />}
    </>
  );
}
