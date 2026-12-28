import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Check, MessageSquareLock, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { signAnswerToken } from "@/lib/links";
import type { LessonQuestion } from "@/lib/lesson-question";
import { LinkButton } from "@/components/ui/button";
import { Badge, sessionTone } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { goalLabel, interestLabel, LEVEL_INFO, SESSION_STATUS_LABEL, type Level } from "@/lib/constants";
import { formatDate, formatTime, formatWhen } from "@/lib/time";
import { cn } from "@/lib/cn";
import { LegalLink } from "@/components/forms/consent-form";
import { SITE } from "@/lib/site";
import { GuardianApprove, GuardianControls, GuardianPhone, GuardianReport } from "./client";
import { RequestLinkForm } from "../request-link-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Parent page",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

interface GuardianData {
  guardian: { name: string; email: string };
  account: { name: string; email: string; created_at: string };
  consent_version: string;
  student: {
    id: string;
    first_name: string;
    grade: number | null;
    county: string | null;
    goals: string[];
    interests: string[];
    availability: string[];
    subjects: { name: string; level: Level }[];
  };
  consent: {
    signed_at: string;
    guardian_name: string;
    relationship: string;
    phone: string | null;
    version: string;
    /** Whether this consent currently unlocks lessons. */
    active: boolean;
  } | null;
  lessons: { id: string; status: string; start_at: string; minutes: number; subject: string; tutor: string }[];
  threads: { id: string; tutor: string; tutor_id: string; messages: { from: "tutor" | "student" | "system"; body: string; at: string }[] }[];
}

export default async function GuardianPage({ params }: PageProps<"/guardian/[token]">) {
  const { token } = await params;
  const valid = /^[0-9a-f]{64}$/.test(token);
  const supabase = await createClient();
  const { data } = valid ? await supabase.rpc("guardian_view", { p_token: token }) : { data: null };
  const d = data as unknown as GuardianData | null;

  if (!d)
    return (
      <div className="lm-wash"><div className="mx-auto max-w-xl px-4 py-16 sm:px-6 sm:py-24">
        <p className="eyebrow">Parent page</p>
        <h1 className="display mt-3 text-4xl sm:text-5xl">This link has expired</h1>
        <p className="mt-4 text-[16px] leading-relaxed text-muted">
          Parent links work for 30 days, and each new link replaces the last one. Enter your email and we’ll send a fresh link if it’s on file.
        </p>
        <div className="mt-8">
          <RequestLinkForm />
        </div>
      </div></div>
    );

  const s = d.student;
  const name = s.first_name;
  // Lessons waiting for an answer: the parent of a student with their own account can answer too.
  const db = createServiceClient();
  const waiting = db
    ? (
        await Promise.all(
          d.lessons
            .filter((l) => (l.status === "pending" || l.status === "scheduled") && Date.parse(l.start_at) > Date.now())
            .map(async (l) => (await db.rpc("lesson_question", { p_session: l.id, p_side: "guardian" })).data as unknown as LessonQuestion | null),
        )
      ).filter((q) => q?.question)
    : [];
  const asking = new Map(waiting.map((q) => [q!.id, q!]));
  const { data: staffMessages } = await supabase.rpc("guardian_comms", { p_token: token });

  return (
    <div className="lm-wash"><div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-16">
      <p className="eyebrow">Private parent page · {d.guardian.email}</p>
      <h1 className="display mt-3 text-4xl sm:text-6xl">
        {d.consent ? `${name}’s lessons` : `${name} wants free music lessons`}
      </h1>

      {d.consent ? (
        <>
          <Notice tone="success" className="mt-6" title={`Approved on ${formatDate(d.consent.signed_at)}`}>
            Signed by {d.consent.guardian_name}. That’s all we need from you. You’ll get an email whenever {name} books a lesson or a tutor reaches out.
          </Notice>
          {!d.consent.phone && <GuardianPhone token={token} studentName={name} />}
          {/* Student summary */}
          <section className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-line bg-card p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">What {name} told us</p>
              <dl className="mt-3 space-y-2 text-sm">
                <Row k="Grade" v={s.grade ? `${s.grade}th` : "Not yet"} />
                {s.county && <Row k="County" v={s.county} />}
                <Row k="Instruments" v={s.subjects.map((x) => `${x.name} (${LEVEL_INFO[x.level]?.label ?? x.level})`).join(", ") || "Not yet"} />
                {s.goals.length > 0 && <Row k="Goals" v={s.goals.map(goalLabel).join(", ")} />}
                {s.interests.length > 0 && <Row k="Likes" v={s.interests.map(interestLabel).join(", ")} />}
                <Row k="Account email" v={d.account.email} />
              </dl>
            </div>
            <Facts
              title="What tutors can see"
              items={["First name and grade", "Instruments, level, goals, and when they’re free", "Never: last name, email, school, or your contact info"]}
            />
          </section>
        </>
      ) : (
        <>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-muted">
            {name} signed up for {SITE.name}: free one-on-one band and orchestra lessons over Google Meet, taught by high school musicians. {name} can’t message
            anyone or book a lesson until you approve. It takes one tap.
          </p>
          <section className="mt-8 rounded-3xl border border-line bg-paper-2/50 p-4 sm:p-8">
            <GuardianApprove token={token} studentName={name} guardianName={d.guardian.name} />
          </section>
        </>
      )}

      {!d.consent && (
        <>
          <section className="mt-10 grid gap-4 sm:grid-cols-2">
            <Facts title="What we have so far" items={[`${name}’s first name and email`, "Your name and email", "Nothing else. We ask for grade and instrument only after you approve."]} />
            <Facts
              title="What tutors will see"
              items={["First name and grade", "Instruments, level, goals, and when they’re free", "Never: last name, email, school, or your contact info"]}
            />
          </section>
          <p className="mt-5 text-sm leading-relaxed text-muted">
            We use this only to run lessons and keep them safe. We never sell it or show ads. You can read every message, see every lesson, withdraw, or delete
            everything from this page at any time. See <LegalLink href="/safety">how we keep students safe</LegalLink>.
          </p>

          <section className="mt-10">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Trash2 className="size-5 text-clay-700" /> Don’t want {name} to use this?
            </h2>
            <p className="mt-1 text-sm text-muted">
              You can simply ignore the email — unapproved accounts are deleted automatically after 14 days. Or delete it right now:
            </p>
            <div className="mt-4">
              <GuardianControls token={token} studentName={name} consented={false} />
            </div>
          </section>
        </>
      )}

      {d.consent && (
        <>
          <section className="mt-10">
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <CalendarDays className="size-5 text-pine-700" /> Lessons
            </h2>
            {d.lessons.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-line-2 px-5 py-6 text-sm text-muted">No lessons yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
                {d.lessons.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
                    <div>
                      <p className="text-sm font-medium">
                        {l.subject} with {l.tutor}
                      </p>
                      <p className="text-xs text-muted">
                        {formatWhen(l.start_at)} · {l.minutes} min
                      </p>
                    </div>
                    {asking.has(l.id) ? (
                      <LinkButton href={`/lesson/${encodeURIComponent(signAnswerToken(l.id, "guardian") ?? "")}`} size="sm">
                        {asking.get(l.id)!.question === "move" ? "Move or keep" : "Confirm or decline"}
                      </LinkButton>
                    ) : (
                      <Badge tone={sessionTone(l.status)}>{SESSION_STATUS_LABEL[l.status] ?? l.status}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-10">
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <MessageSquareLock className="size-5 text-pine-700" /> Messages
            </h2>
            <p className="mt-1 text-sm text-muted">Every conversation {name} has on the site, read-only. Messages removed by our safety system aren’t shown.</p>
            {staffMessages && staffMessages.length > 0 && (
              <details className="mt-3 overflow-hidden rounded-2xl border border-line bg-card">
                <summary className="cursor-pointer px-4 py-3 font-medium">With Teach for a Cause · {staffMessages.length} messages</summary>
                <ol className="max-h-[28rem] space-y-2 overflow-y-auto border-t border-line bg-paper/60 p-4">
                  {staffMessages.map((m) => (
                    <li key={m.id} className={cn("max-w-[85%] rounded-2xl px-3.5 py-2 text-sm", m.sender_side === "family" ? "ml-auto bg-pine-700 text-white" : "bg-card ring-1 ring-line")}>
                      <span className="mb-0.5 block text-[11px] opacity-70">{m.sender_side === "family" ? name : "Teach for a Cause"}</span>
                      <span className="whitespace-pre-wrap break-words">{m.body}</span>
                      <span className="mt-0.5 block text-[10px] opacity-60">{formatDate(m.created_at)} · {formatTime(m.created_at)}</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {d.threads.length === 0 && !staffMessages?.length ? (
              <p className="mt-3 rounded-2xl border border-dashed border-line-2 px-5 py-6 text-sm text-muted">No conversations yet.</p>
            ) : (
              <div className="mt-3 space-y-4">
                {d.threads.map((t) => (
                  <details key={t.id} className="group overflow-hidden rounded-2xl border border-line bg-card" open={d.threads.length === 1}>
                    <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 sm:px-5">
                      <span className="font-medium">With {t.tutor}</span>
                      <span className="text-xs text-muted">{t.messages.length} messages</span>
                    </summary>
                    <ol className="max-h-[28rem] space-y-2 overflow-y-auto border-t border-line bg-paper/60 p-4">
                      {t.messages.map((m, i) => (
                        <li
                          key={i}
                          className={cn(
                            "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm",
                            m.from === "system" ? "mx-auto bg-paper-2 text-center text-xs text-muted" : m.from === "student" ? "ml-auto bg-pine-700 text-white" : "bg-card ring-1 ring-line",
                          )}
                        >
                          {m.from !== "system" && <span className="mb-0.5 block text-[11px] opacity-70">{m.from === "student" ? name : t.tutor}</span>}
                          <span className="whitespace-pre-wrap break-words">{m.body}</span>
                          <span className="mt-0.5 block text-[10px] opacity-60">
                            {formatDate(m.at)} · {formatTime(m.at)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                ))}
              </div>
            )}
          </section>

          <section className="mt-10 rounded-3xl border border-line bg-card p-5 sm:p-8">
            <h2 className="text-xl font-semibold">Report a concern</h2>
            <p className="mt-1 text-sm text-muted">Goes straight to the program team. A safety report about a tutor pauses them immediately.</p>
            <div className="mt-5">
              <GuardianReport token={token} tutors={d.threads.map((t) => ({ id: t.tutor_id, name: t.tutor }))} />
            </div>
          </section>

          <section className="mt-10">
            <h2 className="text-xl font-semibold">Your choices</h2>
            <div className="mt-4">
              <GuardianControls token={token} studentName={name} consented />
            </div>
          </section>
        </>
      )}

      <p className="mt-12 text-xs leading-relaxed text-faint">
        This page is private to you. Don’t forward the link — anyone with it can read {name}’s messages. It expires 30 days after it was sent; you
        can always <Link href="/guardian" className="underline underline-offset-2">get a new link</Link>.
      </p>
    </div></div>
  );
}

function Facts({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-2xl border border-line bg-card p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
      <ul className="mt-3 space-y-2 text-sm text-ink-2">
        {items.map((t) => (
          <li key={t} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-pine-600" aria-hidden /> {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2">
      <dt className="text-muted">{k}</dt>
      <dd className="break-words text-ink">{v}</dd>
    </div>
  );
}
