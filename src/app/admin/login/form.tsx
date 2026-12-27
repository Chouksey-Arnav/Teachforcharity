"use client";
import { useActionState, useEffect, useState } from "react";
import { adminRegister, adminRegisterVerify, adminUnlock } from "@/app/actions/admin";
import { useFormGuard } from "@/components/auth/form-guard";
import { CodeStep } from "@/components/auth/code-step";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/secret-inputs";
import { Submit } from "@/components/ui/submit";
import { Notice } from "@/components/ui/notice";

/** Open the console with the admin password, or create your own admin account with it. The password is only ever checked on the server. */
export function AdminDoor({ next, token }: { next: string; token: string }) {
  const [creating, setCreating] = useState(false);
  return creating ? <AdminRegister next={next} token={token} onBack={() => setCreating(false)} /> : <AdminSignIn next={next} onCreate={() => setCreating(true)} />;
}

function AdminSignIn({ next, onCreate }: { next: string; onCreate: () => void }) {
  const [state, action] = useActionState(adminUnlock, null);
  return (
    <>
      <h1 className="lm-h3 mt-5">Admin console</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">Program team only. Enter the admin password. Every try is logged.</p>
      <form action={action} className="mt-6 space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="username" value="admin" autoComplete="username" />
        <Field label="Admin password" htmlFor="password">
          <PasswordInput id="password" name="password" autoComplete="current-password" autoFocus required maxLength={200} />
        </Field>
        {state && !state.ok && <Notice tone="danger">{state.error.message}</Notice>}
        <Submit className="w-full" pendingText="Checking…">
          Open the console
        </Submit>
      </form>
      <div className="mt-6 border-t border-line pt-5">
        <p className="mb-3 text-center text-sm text-muted">New to the team?</p>
        <Button type="button" variant="secondary" className="w-full" onClick={onCreate}>
          Create an admin account
        </Button>
      </div>
    </>
  );
}

function AdminRegister({ next, token, onBack }: { next: string; token: string; onBack: () => void }) {
  // The admin password already keeps bots out of step 1; "Send a new code" needs the token.
  const { withToken } = useFormGuard(token);
  const [state, action] = useActionState(adminRegister, null);
  const [verifyState, verify] = useActionState(adminRegisterVerify, null);
  // Carried from step 1 to step 2, where the server checks all of it again.
  const [details, setDetails] = useState({ fullName: "", email: "", password: "" });
  const [step, setStep] = useState<"details" | "code">("details");
  useEffect(() => {
    if (state?.ok) setStep("code");
  }, [state]);

  if (step === "code")
    return (
      <form action={verify} className="animate-rise" noValidate>
        <input type="hidden" name="next" value={next} />
        {Object.entries(details).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <h1 className="lm-h3 mb-5 mt-5">Check your email</h1>
        <CodeStep email={details.email} purpose="signin" withToken={withToken} error={verifyState && !verifyState.ok ? verifyState.error.message : null} onBack={() => setStep("details")}>
          <Submit className="w-full" pendingText="Opening…">
            Open the console
          </Submit>
        </CodeStep>
      </form>
    );

  return (
    <div className="animate-rise">
      <h1 className="lm-h3 mt-5">Create your admin account</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">You need the program’s admin password, so only the team can do this. If this email is already an admin, you’ll be signed in to it.</p>
      <form
        action={(fd: FormData) => {
          setDetails({ fullName: String(fd.get("fullName") ?? ""), email: String(fd.get("email") ?? "").trim().toLowerCase(), password: String(fd.get("password") ?? "") });
          action(fd);
        }}
        className="mt-6 space-y-4"
        noValidate
      >
        <Field label="Your full name" htmlFor="fullName">
          <Input id="fullName" name="fullName" autoComplete="name" defaultValue={details.fullName} key={`n${details.fullName}`} maxLength={120} autoFocus required />
        </Field>
        <Field label="Your email" htmlFor="email" hint="We’ll send a 6-digit code.">
          <Input id="email" name="email" type="email" autoComplete="email" defaultValue={details.email} key={`e${details.email}`} required />
        </Field>
        <Field label="Admin password" htmlFor="password">
          <PasswordInput id="password" name="password" autoComplete="off" required maxLength={200} />
        </Field>
        {state && !state.ok && <Notice tone="danger">{state.error.message}</Notice>}
        <Submit className="w-full" pendingText="Sending code…">
          Continue
        </Submit>
      </form>
      <p className="mt-4 text-center">
        <button type="button" onClick={onBack} className="py-1.5 text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
          Back to sign-in
        </button>
      </p>
    </div>
  );
}
