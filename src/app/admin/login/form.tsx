"use client";
import { useActionState } from "react";
import { adminUnlock } from "@/app/actions/admin";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/secret-inputs";
import { Submit } from "@/components/ui/submit";
import { Notice } from "@/components/ui/notice";

/** One field: the admin password. It is checked on the server; nothing about it is in this page. */
export function AdminSignIn({ next }: { next: string }) {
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
    </>
  );
}
