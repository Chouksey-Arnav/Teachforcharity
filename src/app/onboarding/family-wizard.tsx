"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowRight, Clock, ShieldCheck } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { WizardShell } from "./wizard-shell";
import { PARENT_PHASES, parentPhase } from "@/components/forms/parent-journey";
import { Checkbox, Field, Input } from "@/components/ui/field";
import type { SubjectOption } from "@/components/forms/instrument-picker";
import {
  StudentInstrumentsEditor,
  studentInstrumentsError,
  type StudentInstrumentItem,
} from "@/components/forms/student-instruments";
import { ConsentForm, consentError, type ConsentValues } from "@/components/forms/consent-form";
import { ABOUT_MAX } from "@/lib/constants";
import { saveFamilyAbout, saveStudentBasics, saveStudentInstruments, signConsent } from "@/app/actions/onboarding";
import type { ActionState } from "@/lib/errors";
import { cn } from "@/lib/cn";

interface StudentState {
  id: string | null;
  firstName: string;
  grade: number | null;
  /** Asked later, on the student's profile. Kept here so finishing a half-done sign-up never wipes them. */
  county: string;
  school: string;
  /** One sentence about them, for the tutor. */
  about: string;
  instruments: StudentInstrumentItem[];
}

/**
 * The two-to-three-minute sign-up: who is it for, what do they play, sign the waiver.
 * Only what's needed to match is asked. Goals, learning style and free times are
 * optional afterwards (BetterMatches on Home links to them).
 */
export function FamilyWizard({
  initialStep,
  subjects,
  profile,
  student,
  invitedChild,
}: {
  initialStep: number;
  subjects: SubjectOption[];
  profile: { fullName: string; phone: string };
  student: StudentState | null;
  /** First name of the child who asked this parent to sign up (from the invitation email). */
  invitedChild?: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState(initialStep);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // "Not eligible yet" answers: shown with a way onto the waitlist instead of a dead end, and never saved.
  const [tooYoung, setTooYoung] = useState(false);
  const [outsideNc, setOutsideNc] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [s, setS] = useState<StudentState>(student ?? { id: null, firstName: invitedChild ?? "", grade: null, county: "", school: "", about: "", instruments: [] });
  const [consent, setConsent] = useState<ConsentValues>({
    guardianName: profile.fullName,
    relationship: "",
    phone: profile.phone,
    signature: "",
    acks: [false, false, false, false, false, false],
  });

  const name = s.firstName.trim() || "your student";
  const go = (n: number) => {
    setError(null);
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const run = (fn: () => Promise<ActionState<unknown>>, after: () => void) =>
    start(async () => {
      setError(null);
      try {
        const res = await fn();
        if (res && !res.ok) return setError(res.error.message);
        after();
      } catch {
        setError("Something went wrong. Check your connection and try again.");
      }
    });

  const next = () => {
    switch (step) {
      case 0:
        if (tooYoung) return setError("Lessons are for grades 6–8 for now. Join the waitlist and we’ll email you when that changes.");
        if (outsideNc) return setError("Lessons are for North Carolina families for now. Join the waitlist and we’ll email you if we open up to your state.");
        if (!s.firstName.trim()) return setError("Add your student’s first name.");
        if (!s.grade) return setError("Choose a grade.");
        return run(
          async () => {
            const res = await saveStudentBasics({ id: s.id, firstName: s.firstName, grade: s.grade!, county: s.county as never, school: s.school, about: s.about });
            if (res?.ok && res.data) setS((x) => ({ ...x, id: res.data!.id }));
            return res;
          },
          () => go(1),
        );
      case 1: {
        const e = studentInstrumentsError(s.instruments);
        if (e) return setError(e);
        return run(
          () => saveStudentInstruments({ studentId: s.id!, items: s.instruments.map((i) => ({ ...i, level: i.level!, hasInstrument: true as const })) }),
          () => go(2),
        );
      }
      case 2: {
        const e = consentError(consent);
        if (e) return setError(e);
        if (!agreed) return setError("Please confirm you’re the parent or legal guardian and agree to the Terms.");
        return run(
          async () => {
            const about = await saveFamilyAbout({ fullName: consent.guardianName, phone: consent.phone, isGuardian: true, acceptTerms: true });
            if (about && !about.ok) return about;
            return signConsent({
              studentId: s.id!,
              guardianName: consent.guardianName,
              relationship: consent.relationship,
              phone: consent.phone,
              signature: consent.signature,
              acks: { onlineOnly: true, noRecording: true, reachable: true, incidentProcess: true, freeNoPayment: true, messagingMonitoring: true },
              userAgent: navigator.userAgent,
              finishOnboarding: true,
            });
          },
          () => router.push("/dashboard/tutors?welcome=1"),
        );
      }
    }
  };

  // The bar shows the parent's whole journey (sign-up page included) as four steps: "Step 2 of 4 · Your student".
  const shared = { steps: PARENT_PHASES, step, phase: parentPhase(step + 2), error, pending, onNext: next, onBack: step > 0 ? () => go(step - 1) : undefined };

  if (step === 0)
    return (
      <WizardShell
        {...shared}
        intro={
          <div className="mb-8 flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm text-muted ring-1 ring-line sm:w-fit">
            <Clock className="size-4 text-brass-600" /> About 2 minutes left · three quick screens
          </div>
        }
        title="Who’s taking lessons?"
        description="First name only. We never ask for a student’s last name or photo."
      >
        <div className="space-y-7">
          <Field label="Student’s first name" htmlFor="firstName">
            <Input id="firstName" value={s.firstName} onChange={(e) => setS({ ...s, firstName: e.target.value })} autoComplete="off" maxLength={40} />
          </Field>
          <div>
            <p className="text-sm font-medium" id="grade-label">
              Grade this school year
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2 sm:max-w-sm" role="group" aria-labelledby="grade-label">
              {[6, 7, 8].map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={!tooYoung && s.grade === g}
                  onClick={() => {
                    setTooYoung(false);
                    setS({ ...s, grade: g });
                  }}
                  className={cn(
                    "h-14 rounded-xl border text-lg font-medium transition",
                    !tooYoung && s.grade === g ? "border-ink bg-ink text-cream" : "border-line bg-card hover:border-line-2",
                  )}
                >
                  {g}th
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              <button
                type="button"
                aria-pressed={tooYoung}
                onClick={() => setTooYoung(!tooYoung)}
                className={cn("py-1 text-[13.5px] underline-offset-4 hover:underline", tooYoung ? "font-semibold text-ink" : "text-muted")}
              >
                5th grade or younger?
              </button>
              <button
                type="button"
                aria-pressed={outsideNc}
                onClick={() => setOutsideNc(!outsideNc)}
                className={cn("py-1 text-[13.5px] underline-offset-4 hover:underline", outsideNc ? "font-semibold text-ink" : "text-muted")}
              >
                Not in North Carolina?
              </button>
            </div>
            {tooYoung && (
              <NotYet
                title="Not quite yet, but soon."
                body={`Tutors are matched to middle schoolers in grades 6–8. Join the waitlist and we’ll email you once if that changes, or come back when ${s.firstName.trim() || "your child"} starts 6th grade.`}
                href="/waitlist?reason=grade"
              />
            )}
            {outsideNc && (
              <NotYet
                title="We’re North Carolina only, for now."
                body="Tutors and lessons are set up for North Carolina families. Join the waitlist with your state and we’ll email you once if we open up there."
                href="/waitlist?reason=region"
              />
            )}
          </div>
          <Field label={`One sentence about ${name}`} htmlFor="about" optional hint="Helps their tutor get ready. No last names or contact info, please.">
            <Input
              id="about"
              value={s.about}
              onChange={(e) => setS({ ...s, about: e.target.value })}
              maxLength={ABOUT_MAX}
              autoComplete="off"
              placeholder="Shy at first, loves movie music, wants help reading rhythms."
            />
          </Field>
        </div>
      </WizardShell>
    );

  if (step === 1)
    return (
      <WizardShell {...shared} title={`What does ${name} play?`} description={`We only match ${name} with tutors who teach the same instrument.`}>
        <StudentInstrumentsEditor quick subjects={subjects} items={s.instruments} onChange={(instruments) => setS({ ...s, instruments })} studentName={s.firstName.trim()} />
      </WizardShell>
    );

  return (
    <WizardShell
      {...shared}
      nextLabel="Sign & find tutors"
      title="Sign the parent waiver"
      description={`A parent or guardian signs this before ${name} can have a lesson.`}
      intro={
        <div className="mb-8 flex items-start gap-3 rounded-2xl border border-pine-200 bg-pine-50 p-4 text-sm text-pine-800">
          <ShieldCheck className="mt-0.5 size-5 shrink-0" />
          Last step. Right after you sign, you’ll see {name}’s tutor matches.
        </div>
      }
    >
      <ConsentForm
        studentName={name}
        value={consent}
        onChange={setConsent}
        footer={
          <Checkbox
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            label={
              <>
                I’m {name === "your student" ? "the student" : name}’s parent or legal guardian, I’m 18 or older, and I agree to the{" "}
                <Link href="/legal/terms" target="_blank" className="text-pine-700 underline underline-offset-2">
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link href="/legal/privacy" target="_blank" className="text-pine-700 underline underline-offset-2">
                  Privacy Policy
                </Link>
                .
              </>
            }
          />
        }
      />
    </WizardShell>
  );
}

/** "Not eligible yet": a friendly way onto the waitlist instead of a dead end. */
function NotYet({ title, body, href }: { title: string; body: string; href: string }) {
  return (
    <div className="mt-4 animate-fade rounded-2xl border border-brass-600/30 bg-brass-50 p-4">
      <p className="font-semibold text-brass-800">{title}</p>
      <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{body}</p>
      <LinkButton href={href} size="sm" className="mt-3">
        Join the waitlist <ArrowRight className="size-4" />
      </LinkButton>
    </div>
  );
}
