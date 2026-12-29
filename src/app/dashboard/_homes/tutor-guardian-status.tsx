"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { resendTutorGuardianRequest, updateTutorGuardian } from "@/app/actions/onboarding";
import { Field, Input } from "@/components/ui/field";
import { formatRelative } from "@/lib/time";

/** Inside the "Do this next" card. Tutor waiting for their parent's approval: who we emailed, and a resend button. */
export function TutorGuardianStatus({ guardianName, guardianEmail, lastSent }: { guardianName: string; guardianEmail: string; lastSent: string | null }) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(guardianName);
  const [email, setEmail] = useState(guardianEmail);
  const [pending, start] = useTransition();
  return (
    <div>
      <p className="text-[14px] leading-relaxed text-ink-2">
        We emailed {guardianName || "your parent or guardian"} at <strong className="break-all">{guardianEmail}</strong>
        {lastSent ? ` ${formatRelative(lastSent)}` : ""}. Nothing there? Check the spam folder.
      </p>
      {editing && (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[1fr_1.3fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await updateTutorGuardian({ name, email });
              setNote(r?.ok ? { ok: true, text: r.message ?? "Sent!" } : { ok: false, text: r?.error.message ?? "Something went wrong." });
              if (r?.ok) setEditing(false);
            });
          }}
        >
          <Field label="Parent’s name" htmlFor="tgs-name">
            <Input id="tgs-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Parent’s email" htmlFor="tgs-email">
            <Input id="tgs-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" className="h-12" pending={pending}>
            Save & send
          </Button>
        </form>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          pending={pending}
          onClick={() =>
            start(async () => {
              const r = await resendTutorGuardianRequest();
              setNote(r?.ok ? { ok: true, text: r.message ?? "Sent!" } : { ok: false, text: r?.error.message ?? "Something went wrong." });
            })
          }
        >
          Send the email again
        </Button>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-sm text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
            Use a different email
          </button>
        )}
        {note && (
          <span className={note.ok ? "text-sm text-pine-800" : "text-sm text-clay-700"} role="status">
            {note.text}
          </span>
        )}
      </div>
    </div>
  );
}
