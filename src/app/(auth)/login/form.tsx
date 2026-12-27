"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { requestSignInCode, signIn, signInWithCode } from "@/app/actions/auth";
import { HiddenBox, useFormGuard } from "@/components/auth/form-guard";
import { CodeStep } from "@/components/auth/code-step";
import { Field, Input } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/secret-inputs";
import { Submit } from "@/components/ui/submit";
import { FormMessage } from "@/components/ui/notice";

const linkClass = "text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink";

/** Email, then the code we send. Anyone who set a password can use it instead. */
export function LoginForm({ next, addingTutor, token }: { next: string; addingTutor?: boolean; token: string }) {
  const [mode, setMode] = useState<"email" | "code" | "password">("email");
  const [email, setEmail] = useState("");
  const { guarded, withToken } = useFormGuard(token);
  const [sendState, send] = useActionState(guarded(requestSignInCode), null);
  const [codeState, verify] = useActionState(signInWithCode, null);
  const [pwState, withPassword] = useActionState(signIn, null);

  useEffect(() => {
    if (sendState?.ok) setMode("code");
  }, [sendState]);

  if (mode === "code")
    return (
      <form action={verify} className="mt-8" noValidate>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="email" value={email.trim().toLowerCase()} />
        {addingTutor && <input type="hidden" name="add" value="tutor" />}
        <CodeStep email={email.trim()} purpose="signin" withToken={withToken} error={codeState && !codeState.ok ? codeState.error.message : null} onBack={() => setMode("email")}>
          <Submit className="w-full" size="lg" pendingText="Checking…">
            Continue
          </Submit>
        </CodeStep>
      </form>
    );

  const password = mode === "password";
  return (
    <form action={password ? withPassword : send} className="mt-8 space-y-5">
      <input type="hidden" name="next" value={next} />
      <HiddenBox />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      {password && (
        <div className="animate-fade">
          <Field label="Password" htmlFor="password">
            <PasswordInput id="password" name="password" autoComplete="current-password" required />
          </Field>
          <div className="mt-3 text-right">
            <Link href="/forgot-password" className={linkClass}>
              Forgot password?
            </Link>
          </div>
        </div>
      )}
      <FormMessage state={password ? pwState : sendState && !sendState.ok ? sendState : null} />
      <Submit className="w-full" size="lg" pendingText={password ? "Signing in…" : "Sending code…"}>
        {password ? "Sign in" : "Email me a code"}
      </Submit>
      <p className="text-center">
        <button type="button" onClick={() => setMode(password ? "email" : "password")} className={`${linkClass} py-1.5`}>
          {password ? "Email me a code instead" : "Use my password instead"}
        </button>
      </p>
    </form>
  );
}
