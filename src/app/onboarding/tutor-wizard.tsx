"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { WizardShell } from "./wizard-shell";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { GradePicker } from "@/components/forms/grade-picker";
import { LegalLink } from "@/components/forms/consent-form";
import type { SubjectOption } from "@/components/forms/instrument-picker";
import { TutorInstrumentsEditor, tutorInstrumentsError, type TutorInstrumentItem } from "@/components/forms/tutor-instruments";
import { saveTutorAbout, saveTutorInstruments, signTutorAgreement } from "@/app/actions/onboarding";
import type { ActionState } from "@/lib/errors";

const STEPS = ["About you", "Instruments", "Agreement"];

export interface TutorWizardProfile {
  fullName: string;
  grade: number | null;
  school: string;
  county: string;
  bio: string;
  guardianName: string;
  guardianEmail: string;
  guardianPhone: string;
  instruments: TutorInstrumentItem[];
}

const AGREEMENT = [
  "I’ll teach only on my Google Meet link — never in person — and I will never record a lesson or screenshot a student.",
  "I’ll keep every conversation on this platform and never ask for or share personal contact info, and never accept money or gifts.",
  "I’ll show up on time, cancel early through the dashboard if I must, and log every lesson honestly.",
  "I’ll report any concern right away, and I understand I can be paused while a concern is reviewed.",
];

/**
 * Three short screens. How they teach, free times and the Meet link wait for the dashboard, while their
 * parent gets the email; nobody can see a tutor until those last two are in.
 */
export function TutorWizard({
  initialStep,
  subjects,
  profile,
  termsAccepted,
}: {
  initialStep: number;
  subjects: SubjectOption[];
  profile: TutorWizardProfile;
  /** They ticked the box at sign-up. Asked again only if recording it failed. */
  termsAccepted: boolean;
}) {
  const [step, setStep] = useState(initialStep);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const [p, setP] = useState(profile);
  const [acceptTerms, setAcceptTerms] = useState(termsAccepted);

  const set = (patch: Partial<TutorWizardProfile>) => setP((x) => ({ ...x, ...patch }));
  const go = (n: number) => {
    setError(null);
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const run = (fn: () => Promise<ActionState<unknown>>, after: (res: ActionState<unknown>) => void) =>
    start(async () => {
      setError(null);
      try {
        const res = await fn();
        if (res && !res.ok) return setError(res.error.message);
        after(res);
      } catch {
        setError("Something went wrong. Check your connection and try again.");
      }
    });

  const next = () => {
    switch (step) {
      case 0:
        if (!p.grade) return setError("Choose your grade.");
        if (!acceptTerms) return setError("Please agree to the Terms and Privacy Policy.");
        return run(
          () => saveTutorAbout({ fullName: p.fullName, grade: p.grade!, school: p.school, county: p.county as never, bio: p.bio, ...(termsAccepted ? {} : { acceptTerms: true as const }) }),
          () => go(1),
        );
      case 1: {
        const e = tutorInstrumentsError(p.instruments);
        if (e) return setError(e);
        return run(
          () =>
            saveTutorInstruments({
              items: p.instruments.map((i) => ({ ...i, ownLevel: i.ownLevel!, topEnsemble: i.topEnsemble as "school" })),
            }),
          () => go(2),
        );
      }
      case 2:
        return run(
          () =>
            signTutorAgreement({
              signature: p.fullName,
              guardianName: p.guardianName,
              guardianEmail: p.guardianEmail,
              guardianPhone: p.guardianPhone,
            }),
          // The confirmation lives on the dashboard: the action refreshes the session cookie, which
          // re-renders this page, and a finished account is sent to the dashboard anyway.
          () => router.replace("/dashboard?welcome=1"),
        );
    }
  };

  const shared = { steps: STEPS, step, error, pending, onNext: next, onBack: step > 0 ? () => go(step - 1) : undefined };

  if (step === 0)
    return (
      <WizardShell
        {...shared}
        title="Where do you go to school?"
        description="Families see your first name and last initial, grade and school."
      >
        <div className="space-y-6">
          <GradePicker label="Your grade" grades={[9, 10, 11, 12]} value={p.grade} onChange={(grade) => set({ grade })} />
          <Field label="High school" htmlFor="school">
            <Input id="school" value={p.school} onChange={(e) => set({ school: e.target.value })} placeholder="Green Level High School" autoComplete="off" />
          </Field>
          {!termsAccepted && (
          <div className="rounded-2xl border border-line bg-card p-4">
            <Checkbox
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              label={
                <>
                  I agree to the{" "}
                  <LegalLink href="/legal/terms">Terms of Service</LegalLink>{" "}
                  and{" "}
                  <LegalLink href="/legal/privacy">Privacy Policy</LegalLink>
                  .
                </>
              }
            />
          </div>
          )}
        </div>
      </WizardShell>
    );

  if (step === 1)
    return (
      <WizardShell
        {...shared}
        title="What do you play?"
        description="Only list instruments you actually play well. Your answers are shown to families as self-reported."
      >
        <TutorInstrumentsEditor subjects={subjects} items={p.instruments} onChange={(instruments) => set({ instruments })} />
      </WizardShell>
    );

  return (
    <WizardShell
      {...shared}
      signing
      nextLabel="Agree & ask my parent"
      title="Your promise as a tutor"
      description="These rules keep students, and you, safe. Then your parent gets an email with one button to approve you."
    >
      <div className="space-y-6">
        <div className="rounded-2xl border border-line bg-card">
          <p className="border-b border-line px-5 py-3 text-sm font-semibold">You agree that:</p>
          <ul className="divide-y divide-line">
            {AGREEMENT.map((a) => (
              <li key={a} className="px-5 py-3 text-[14.5px] leading-relaxed text-ink-2">
                {a}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Parent or guardian’s name" htmlFor="gn">
            <Input id="gn" value={p.guardianName} onChange={(e) => set({ guardianName: e.target.value })} autoComplete="off" placeholder="First and last name" maxLength={120} />
          </Field>
          <Field label="Their email" htmlFor="ge" hint="Families can’t see you until they approve.">
            <Input id="ge" type="email" value={p.guardianEmail} onChange={(e) => set({ guardianEmail: e.target.value })} autoComplete="off" />
          </Field>
        </div>
        <p className="text-[13px] leading-relaxed text-muted">
          Tapping “Agree & ask my parent” is your electronic signature as <strong className="font-semibold text-ink">{p.fullName}</strong> on the{" "}
          <LegalLink href="/legal/tutor-agreement">Tutor Agreement</LegalLink>, <LegalLink href="/legal/code-of-conduct">Code of Conduct</LegalLink> and{" "}
          <LegalLink href="/legal/messaging">Messaging Guidelines</LegalLink>.
        </p>
      </div>
    </WizardShell>
  );
}
