"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { adminCheckEmail, adminPasswordSignIn, adminRequestCode, adminSetPassword } from "@/app/actions/admin";
import { Field, Input } from "@/components/ui/field";
import { CodeInput, PasswordInput } from "@/components/ui/secret-inputs";
import { Submit } from "@/components/ui/submit";
import { Notice } from "@/components/ui/notice";

type Step = "email" | "password" | "code";

const COPY: Record<Step, { title: string; body: (email: string) => string }> = {
  email: { title: "Admin console", body: () => "Program team only. Enter the admin email to continue. Every attempt is logged." },
  password: { title: "Enter your password", body: (e) => `Signing in as ${e}.` },
  code: { title: "Set your password", body: (e) => `We emailed a 6-digit code to ${e}. Enter it with the password you want to use from now on.` },
};

/** Email first; then a password, or an emailed code plus a new password. */
export function AdminSignIn({ next }: { next: string }) {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const copy = COPY[step];

  return (
    <>
      <h1 className="lm-h3 mt-5">{copy.title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">{copy.body(email)}</p>
      {step === "email" && (
        <EmailStep
          onDone={(e, s) => {
            setEmail(e);
            setStep(s);
          }}
        />
      )}
      {step === "password" && <PasswordStep email={email} next={next} onNeedCode={() => setStep("code")} />}
      {step === "code" && <CodeStep email={email} next={next} />}
      {step !== "email" && (
        <button
          type="button"
          onClick={() => setStep("email")}
          className="mt-5 w-full border-t border-ink/[0.08] pt-4 text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Use a different email
        </button>
      )}
    </>
  );
}

function EmailStep({ onDone }: { onDone: (email: string, step: "password" | "code") => void }) {
  const [state, action] = useActionState(adminCheckEmail, null);
  useEffect(() => {
    if (state?.ok && state.data) onDone(state.data.email, state.data.step);
  }, [state, onDone]);
  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" autoFocus required />
      </Field>
      {state && !state.ok && <Notice tone="danger">{state.error.message}</Notice>}
      <Submit className="w-full" pendingText="Checking…">
        Continue
      </Submit>
    </form>
  );
}

function PasswordStep({ email, next, onNeedCode }: { email: string; next: string; onNeedCode: () => void }) {
  const [state, action] = useActionState(adminPasswordSignIn, null);
  const [sending, start] = useTransition();
  const [sendError, setSendError] = useState<string | null>(null);
  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="email" value={email} autoComplete="username" />
      <Field label="Password" htmlFor="password">
        <PasswordInput id="password" name="password" autoComplete="current-password" autoFocus required />
      </Field>
      {state && !state.ok && <Notice tone="danger">{state.error.message}</Notice>}
      {sendError && <Notice tone="danger">{sendError}</Notice>}
      <Submit className="w-full" pendingText="Signing in…">
        Sign in
      </Submit>
      <button
        type="button"
        disabled={sending}
        onClick={() =>
          start(async () => {
            setSendError(null);
            const r = await adminRequestCode({ email });
            if (r?.ok) onNeedCode();
            else if (r && !r.ok) setSendError(r.error.message);
          })
        }
        className="w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline disabled:opacity-60"
      >
        {sending ? "Sending a code…" : "Forgot it? Email me a code to set a new one"}
      </button>
    </form>
  );
}

function CodeStep({ email, next }: { email: string; next: string }) {
  const [state, action] = useActionState(adminSetPassword, null);
  const [code, setCode] = useState("");
  const [resending, start] = useTransition();
  const [resent, setResent] = useState<string | null>(null);
  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="email" value={email} autoComplete="username" />
      <Field label="6-digit code" htmlFor="code">
        <CodeInput id="code" name="code" value={code} onValueChange={setCode} autoFocus required />
      </Field>
      <Field label="New password" htmlFor="password" hint="At least 8 characters, with a letter and a number.">
        <PasswordInput id="password" name="password" autoComplete="new-password" required />
      </Field>
      <Field label="Type it again" htmlFor="confirm">
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required />
      </Field>
      {state && !state.ok && <Notice tone="danger">{state.error.message}</Notice>}
      {resent && <Notice>{resent}</Notice>}
      <Submit className="w-full" pendingText="Saving…">
        Save password and sign in
      </Submit>
      <button
        type="button"
        disabled={resending}
        onClick={() =>
          start(async () => {
            const r = await adminRequestCode({ email });
            setResent(r?.ok ? "We sent a new code. Use the newest email." : (r?.error.message ?? null));
          })
        }
        className="w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline disabled:opacity-60"
      >
        {resending ? "Sending…" : "Send a new code"}
      </button>
    </form>
  );
}
