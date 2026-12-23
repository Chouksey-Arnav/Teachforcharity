import Link from "next/link";
import type { ReactNode } from "react";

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

/**
 * What a parent agrees to when they press the approve button right below this. There is nothing to
 * tick: the button is the signature, so the whole list has to be visible before it (no "read more").
 */
export function ConsentTerms({ studentName }: { studentName: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card">
      <p className="border-b border-line px-5 py-3 text-sm font-semibold">By approving, you agree that:</p>
      <ul className="divide-y divide-line">
        {CONSENT_ITEMS(studentName).map((it) => (
          <li key={it.title} className="px-5 py-3 text-[14px] leading-relaxed text-muted">
            <strong className="font-semibold text-ink">{it.title}.</strong> {it.body}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The sentence next to the approve button that makes the tap a signature. */
export function ApprovalStatement({ studentName, children }: { studentName: string; children?: ReactNode }) {
  return (
    <p className="text-[13px] leading-relaxed text-muted">
      Tapping the button is your electronic signature. It confirms you’re {studentName}’s parent or legal guardian, you’re 18 or older, and you agree to the list
      above, the full{" "}
      <LegalLink href="/legal/consent">consent terms</LegalLink>, the <LegalLink href="/legal/terms">Terms</LegalLink> and the{" "}
      <LegalLink href="/legal/privacy">Privacy Policy</LegalLink>. We’ll email you a copy, and you can withdraw anytime. {children}
    </p>
  );
}

export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} target="_blank" className="text-ink underline underline-offset-2">
      {children}
    </Link>
  );
}
