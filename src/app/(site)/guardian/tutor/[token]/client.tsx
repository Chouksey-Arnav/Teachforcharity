"use client";
import { useState, useTransition } from "react";
import { ShieldCheck } from "lucide-react";
import { tutorGuardianApprove, tutorGuardianWithdraw } from "@/app/actions/guardian";
import { Button } from "@/components/ui/button";
import { LegalLink } from "@/components/forms/consent-form";
import { SigningAs } from "@/components/forms/signing-as";
import { Notice } from "@/components/ui/notice";

/** One tap: the page above says what volunteering involves, and the button is the signature. */
export function TutorGuardianApprove({ token, tutorFirst, guardianName }: { token: string; tutorFirst: string; guardianName: string }) {
  const [name, setName] = useState(guardianName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await tutorGuardianApprove({ token, name });
          // The action revalidates this page, so it re-renders as approved.
          if (r && !r.ok) return setError(r.error.message);
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      }}
    >
      <SigningAs id="tg-name" name={name} onChange={setName} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" size="lg" pending={pending} className="w-full">
        <ShieldCheck className="size-4 shrink-0" /> I’m {tutorFirst}’s parent, and I approve
      </Button>
      <p className="text-[13px] leading-relaxed text-muted">
        Tapping the button is your electronic signature. It confirms you’re {tutorFirst}’s parent or legal guardian, you’re 18 or older, you understand how lessons
        work as described above, and you allow {tutorFirst} to volunteer under the <LegalLink href="/legal/tutor-agreement">Tutor Agreement</LegalLink> and{" "}
        <LegalLink href="/legal/code-of-conduct">Code of Conduct</LegalLink> {tutorFirst} signed. You can withdraw anytime from this page.
      </p>
    </form>
  );
}

export function TutorGuardianWithdraw({ token, tutorFirst }: { token: string; tutorFirst: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <Button
        variant="danger"
        pending={pending}
        onClick={() => {
          if (!window.confirm(`Withdraw your approval? ${tutorFirst}’s profile will be paused and upcoming lessons cancelled.`)) return;
          start(async () => {
            const r = await tutorGuardianWithdraw({ token });
            // On success the action re-renders this page in its withdrawn state, replacing this button.
            if (r?.ok) window.scrollTo({ top: 0, behavior: "smooth" });
            else setMsg({ ok: false, text: r?.error.message ?? "Something went wrong." });
          });
        }}
      >
        Withdraw approval
      </Button>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice>}
    </div>
  );
}
