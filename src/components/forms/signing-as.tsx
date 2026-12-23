"use client";
import { useState } from "react";
import { Field, Input } from "@/components/ui/field";

/**
 * The name an approval is recorded under. Already filled in, so the usual case is no typing at all;
 * a child who typed "Mom" as their parent's name gets the box open instead.
 */
export function SigningAs({ name, onChange, id }: { name: string; onChange: (v: string) => void; id: string }) {
  const [open, setOpen] = useState(!/\S\s+\S/.test(name.trim()));
  if (open)
    return (
      <Field label="Your full name" htmlFor={id}>
        <Input id={id} value={name} onChange={(e) => onChange(e.target.value)} autoComplete="name" maxLength={120} />
      </Field>
    );
  return (
    <p className="text-[15px] text-ink-2">
      Approving as <strong className="font-semibold text-ink">{name}</strong>.{" "}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="py-1.5 text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink"
      >
        Not your name?
      </button>
    </p>
  );
}
