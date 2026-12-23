"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";

export interface ConsentValues {
  guardianName: string;
  relationship: string;
  phone: string;
  signature: string;
  acks: boolean[];
}

export const CONSENT_ITEMS = (name: string) => [
  { title: "Online only", body: `All of ${name}’s lessons happen over Google Meet. There are no in-person lessons or meetings.` },
  { title: "No recording", body: "Lessons are never recorded — by the program, the tutor, or our family." },
  {
    title: "A parent is reachable",
    body: "A parent or guardian will be reachable by phone or text for the full length of every lesson (no need to watch it).",
  },
  {
    title: "Reporting concerns",
    body: "We’ll report any concern right away through the site. Reports are reviewed, and a tutor may be paused while that happens. In an emergency we call 911 first.",
  },
  { title: "Free — no payments", body: "Lessons are free. We won’t pay or give gifts to a tutor. Donations to the partner nonprofit are optional and separate." },
  {
    title: "Messaging & volunteers",
    body: "Messages stay on the platform, are filtered and checked automatically for safety (no AI services — our own software), and may be read by program admins. Tutors are high school volunteers whose skill levels are self-reported.",
  },
];

const RELATIONSHIPS = ["Mother", "Father", "Stepparent", "Grandparent", "Legal guardian"];

/** The first thing still missing from the form, said plainly, or null. */
export function consentError(v: ConsentValues): string | null {
  if (v.acks.some((a) => !a)) return "Please check every box in the waiver. “Check all” does it in one tap.";
  if (v.guardianName.trim().length < 2) return "Enter your full name.";
  if (!v.relationship) return "Choose your relationship to the student.";
  if (v.phone.replace(/\D/g, "").replace(/^1/, "").length !== 10) return "Enter a 10-digit phone number we can list as reachable during lessons.";
  if (!v.signature.trim()) return "Type your full name in the signature box to sign.";
  if (v.signature.trim().toLowerCase() !== v.guardianName.trim().toLowerCase()) return `Your signature needs to match your name exactly: ${v.guardianName.trim()}.`;
  return null;
}

export function ConsentForm({
  studentName,
  value,
  onChange,
  footer,
}: {
  studentName: string;
  value: ConsentValues;
  onChange: (v: ConsentValues) => void;
  footer?: ReactNode;
}) {
  const items = CONSENT_ITEMS(studentName);
  const allChecked = value.acks.every(Boolean);
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-line bg-card">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <p className="text-sm font-semibold">I understand and agree that:</p>
          <button
            type="button"
            className="text-xs font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink"
            onClick={() => onChange({ ...value, acks: items.map(() => !allChecked) })}
          >
            {allChecked ? "Uncheck all" : "Check all"}
          </button>
        </div>
        <div className="divide-y divide-line">
          {items.map((it, i) => (
            <div key={it.title} className="px-5 py-3.5">
              <Checkbox
                checked={value.acks[i]}
                onChange={(e) => onChange({ ...value, acks: value.acks.map((a, j) => (j === i ? e.target.checked : a)) })}
                label={<span className="font-medium text-ink">{it.title}</span>}
                description={it.body}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Parent/guardian full name" htmlFor="gname">
          <Input id="gname" value={value.guardianName} onChange={(e) => onChange({ ...value, guardianName: e.target.value })} autoComplete="name" />
        </Field>
        <Field label="Relationship to student" htmlFor="rel">
          <Select id="rel" value={value.relationship} onChange={(e) => onChange({ ...value, relationship: e.target.value })}>
            <option value="">Choose one…</option>
            {RELATIONSHIPS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Phone you’ll be reachable at during lessons" htmlFor="gphone" hint="Tutors never see this number." className="sm:col-span-2">
          <Input id="gphone" type="tel" inputMode="tel" value={value.phone} onChange={(e) => onChange({ ...value, phone: e.target.value })} autoComplete="tel" placeholder="(919) 555-0123" />
        </Field>
      </div>
      <div className="space-y-4 rounded-2xl border border-dashed border-line-2 bg-paper-2/50 p-5">
        {footer}
        <Field label="Signature" htmlFor="sig" hint={`Type your full name exactly as above (“${value.guardianName || "your name"}”). This is your electronic signature.`}>
          <Input
            id="sig"
            value={value.signature}
            onChange={(e) => onChange({ ...value, signature: e.target.value })}
            className="h-14 font-serif text-2xl italic"
            autoComplete="off"
          />
        </Field>
        <p className="text-xs text-muted">
          Read the full{" "}
          <Link href="/legal/consent" target="_blank" className="underline underline-offset-2">
            consent terms
          </Link>
          . We’ll email you a copy. You can withdraw consent anytime.
        </p>
      </div>
    </div>
  );
}
