"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { SubjectOption } from "@/components/forms/instrument-picker";
import { StudentInstrumentsEditor, studentInstrumentsError, type StudentInstrumentItem } from "@/components/forms/student-instruments";
import { GradePicker } from "@/components/forms/grade-picker";
import { LegalLink } from "@/components/forms/consent-form";
import { finishStudentOnboarding, resendGuardianInvite, saveStudentInstruments, startStudent } from "@/app/actions/onboarding";
import { formatRelative } from "@/lib/time";
import { SITE } from "@/lib/site";
import { AskParentPopup } from "@/components/ask-parent-popup";
import { WizardShell } from "./wizard-shell";

const FAILED = "Something went wrong. Check your connection and try again.";

/** Only when sign-up was cut off before the parent was emailed (or the Terms changed): the same questions again. */
export function StudentStart({ firstName, guardianName, guardianEmail }: { firstName: string; guardianName: string; guardianEmail: string }) {
  const [v, setV] = useState({ firstName, guardianName, guardianEmail });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      noValidate
      className="mx-auto max-w-md animate-rise space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!agreed) return setError("Please check the box to continue.");
        start(async () => {
          const r = await startStudent({ ...v, acceptTerms: true }).catch(() => null);
          setError(r?.ok ? null : r?.error.message ?? FAILED);
        });
      }}
    >
      <h1 className="display text-[clamp(34px,5vw,52px)]">
        Who’s your <em>parent?</em>
      </h1>
      <p className="text-muted">We’ll email them a button to say yes. Your lessons unlock as soon as they press it.</p>
      <Field label="Your first name" htmlFor="st-name">
        <Input id="st-name" value={v.firstName} onChange={(e) => setV({ ...v, firstName: e.target.value })} autoComplete="given-name" maxLength={40} />
      </Field>
      <Field label="Your parent or guardian’s name" htmlFor="st-gname">
        <Input id="st-gname" value={v.guardianName} onChange={(e) => setV({ ...v, guardianName: e.target.value })} autoComplete="off" maxLength={120} />
      </Field>
      <Field label="Their email" htmlFor="st-gemail">
        <Input id="st-gemail" type="email" value={v.guardianEmail} onChange={(e) => setV({ ...v, guardianEmail: e.target.value })} autoComplete="off" />
      </Field>
      <Checkbox
        checked={agreed}
        onChange={(e) => setAgreed(e.target.checked)}
        label={
          <>
            I agree to the <LegalLink href="/legal/terms">Terms</LegalLink> and <LegalLink href="/legal/privacy">Privacy Policy</LegalLink>, and I authorize{" "}
            {SITE.name} to ask my parent or guardian to approve my account.
          </>
        }
      />
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" size="lg" className="w-full" pending={pending}>
        Email my parent
      </Button>
    </form>
  );
}

const EVERY_MS = 8_000;
const WATCH_MS = 30 * 60_000;

/** Waiting for the parent's tap. Refreshes itself, so the next screen appears the moment they approve. */
export function StudentWaiting({ guardian, deleteOn }: { guardian: { name: string; email: string; last_invited_at: string }; deleteOn: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(guardian.name);
  const [email, setEmail] = useState(guardian.email);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const started = Date.now();
    const check = () => document.visibilityState === "visible" && router.refresh();
    const tick = setInterval(() => (Date.now() - started > WATCH_MS ? clearInterval(tick) : check()), EVERY_MS);
    // Coming back to the tab (after showing Mom the email) checks right away.
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);

  const send = () =>
    start(async () => {
      const r = await resendGuardianInvite({ name, email }).catch(() => null);
      setNote(r?.ok ? { ok: true, text: r.message ?? "Sent!" } : { ok: false, text: r?.error.message ?? FAILED });
      if (r?.ok) setEditing(false);
    });

  return (
    <div className="mx-auto max-w-lg animate-rise text-center">
      <AskParentPopup who="student" parentName={guardian.name} parentEmail={guardian.email} sentAt={guardian.last_invited_at} />
      <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-pine-50 text-pine-700">
        <MailCheck className="size-7" aria-hidden />
      </span>
      <h1 className="display mt-5 text-[clamp(34px,5vw,52px)]">
        One <em>yes</em> to go
      </h1>
      <p className="mt-4 text-[16.5px] leading-relaxed text-muted" role="status">
        We emailed <strong className="break-all text-ink">{guardian.email}</strong> {formatRelative(guardian.last_invited_at)}. Ask{" "}
        {guardian.name.split(" ")[0]} to open it and tap the button. This page moves on by itself when they do.
      </p>
      {editing ? (
        <form
          noValidate
          className="mt-7 space-y-4 rounded-2xl border border-line bg-card p-5 text-left"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Field label="Parent’s name" htmlFor="gs-name">
            <Input id="gs-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Parent’s email" htmlFor="gs-email">
            <Input id="gs-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" pending={pending} className="w-full">
            Send
          </Button>
        </form>
      ) : (
        <div className="mt-7 flex flex-wrap justify-center gap-2.5">
          <Button onClick={send} pending={pending}>
            Send it again
          </Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Fix the email
          </Button>
        </div>
      )}
      {note && (
        <Notice tone={note.ok ? "success" : "danger"} className="mt-5 text-left">
          {note.text}
        </Notice>
      )}
      <p className="mt-8 text-[13px] leading-relaxed text-muted">
        Nothing there? Check the spam folder. If nobody approves by {deleteOn}, we delete your account and everything in it.
      </p>
    </div>
  );
}

/** Approved. The only two things matching needs: grade and instrument. */
export function StudentFinish({
  id,
  firstName,
  grade: initialGrade,
  instruments,
  subjects,
}: {
  id: string;
  firstName: string;
  grade: number | null;
  instruments: StudentInstrumentItem[];
  subjects: SubjectOption[];
}) {
  const router = useRouter();
  const [grade, setGrade] = useState(initialGrade);
  const [items, setItems] = useState(instruments);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <WizardShell
      steps={["Your account", "Your parent", "Your instrument"]}
      step={2}
      title={
        <>
          You’re approved! What do you <em>play?</em>
        </>
      }
      description="Last step. We’ll show you tutors who teach the same instrument."
      nextLabel="Find my tutor"
      error={error}
      pending={pending}
      onNext={() => {
        if (!grade) return setError("Choose your grade.");
        const e = studentInstrumentsError(items);
        if (e) return setError(e);
        start(async () => {
          setError(null);
          try {
            const saved = await saveStudentInstruments({ studentId: id, items: items.map((i) => ({ ...i, level: i.level!, hasInstrument: true as const })) });
            if (saved && !saved.ok) return setError(saved.error.message);
            const done = await finishStudentOnboarding({ grade });
            if (done && !done.ok) return setError(done.error.message);
            router.push("/dashboard/tutors?welcome=1");
          } catch {
            setError(FAILED);
          }
        });
      }}
    >
      <div className="space-y-7">
        <GradePicker label="Your grade this school year" grades={[6, 7, 8]} value={grade} onChange={setGrade} />
        <StudentInstrumentsEditor quick self subjects={subjects} items={items} onChange={setItems} studentName={firstName} />
      </div>
    </WizardShell>
  );
}
