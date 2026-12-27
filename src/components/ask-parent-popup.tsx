"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Megaphone, MessageCircle, X } from "lucide-react";
import { resendGuardianInvite, resendTutorGuardianRequest, updateTutorGuardian } from "@/app/actions/onboarding";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { askParentDue, askParentText, parseAsked } from "@/lib/ask-parent";
import { SITE } from "@/lib/site";

const KEY = "tfac-asked-parent";
const CHECK_MS = 30_000;

/**
 * "Go tell your parent right now": opens as soon as the approval email is sent, on each new visit, and hourly while
 * the page stays open. Always closable. The page stops rendering it once the parent answers.
 */
export function AskParentPopup({ who, parentName, parentEmail, sentAt }: { who: "student" | "tutor"; parentName: string; parentEmail: string; sentAt: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [fixing, setFixing] = useState(false);
  const [name, setName] = useState(parentName);
  const [email, setEmail] = useState(parentEmail);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [pending, start] = useTransition();
  // If the browser won't save it, remember for as long as the page is open.
  const memory = useRef<string | null>(null);

  useEffect(() => {
    const openIfDue = (interrupting: boolean) => {
      const d = ref.current;
      if (!d || d.open || document.visibilityState !== "visible") return;
      let raw = memory.current;
      try {
        raw = sessionStorage.getItem(KEY) ?? raw;
      } catch {}
      if (!askParentDue(parseAsked(raw), sentAt, Date.now())) return;
      // Wait for a better moment: they're typing, or another dialog is up.
      if (document.querySelector("dialog[open]")) return;
      if (interrupting && document.activeElement?.matches("input, textarea, select, [contenteditable]")) return;
      setCopied(null);
      d.showModal();
    };
    openIfDue(false);
    const check = () => openIfDue(true);
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [sentAt]);

  const close = () => {
    memory.current = JSON.stringify({ at: Date.now(), sentAt });
    try {
      sessionStorage.setItem(KEY, memory.current);
    } catch {}
    setFixing(false);
    setError(null);
    ref.current?.close();
  };

  const text = async () => {
    const message = askParentText(who, SITE.name, parentEmail);
    if (typeof navigator.share === "function") {
      // Closing the share sheet without sending isn't an error.
      const failed = await navigator.share({ text: message }).then(() => false, (e: unknown) => (e as Error)?.name !== "AbortError");
      if (!failed) return;
    }
    await navigator.clipboard.writeText(message).then(() => setCopied("yes"), () => setCopied("failed"));
  };

  const save = async () => {
    if (who === "student") return resendGuardianInvite({ name, email });
    const saved = await updateTutorGuardian({ name, email });
    // For a tutor, saving emails only a new address. The same one needs asking for.
    return saved?.ok && email.trim().toLowerCase() === parentEmail.toLowerCase() ? resendTutorGuardianRequest() : saved;
  };
  const send = () =>
    start(async () => {
      const r = await save().catch(() => null);
      if (!r?.ok) return setError(r?.error.message ?? "Something went wrong. Check your connection and try again.");
      setError(null);
      setFixing(false);
    });

  const parent = parentName.trim().split(/\s+/)[0] || "your parent";
  return (
    <dialog
      ref={ref}
      aria-labelledby="ask-parent-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto w-[min(92vw,28rem)] rounded-[28px] border border-ink/10 bg-cream p-0 text-ink shadow-pop backdrop:bg-ink/40 backdrop:backdrop-blur-sm open:animate-rise"
    >
      <div className="relative p-6 text-center sm:p-8">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-mint text-pine-800">
          <Megaphone className="size-7" aria-hidden />
        </span>
        <h2 id="ask-parent-title" className="display mt-4 text-[28px]">
          Go tell your parent <em>right now</em>
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
          We emailed <strong className="break-all text-ink">{parentEmail}</strong>. One tap from {parent} and you can start {who === "tutor" ? "tutoring" : "learning"}. It takes them a minute.
        </p>

        {fixing ? (
          <form
            noValidate
            className="mt-6 animate-fade space-y-4 text-left"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <Field label="Parent’s name" htmlFor="ap-name">
              <Input id="ap-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
            </Field>
            <Field label="Parent’s email" htmlFor="ap-email">
              <Input id="ap-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            </Field>
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="flex gap-2.5">
              <Button type="submit" pending={pending} className="flex-1">
                Save & send
              </Button>
              <Button type="button" variant="ghost" onClick={() => setFixing(false)}>
                Back
              </Button>
            </div>
          </form>
        ) : (
          <div className="mt-6 space-y-2.5">
            <Button type="button" size="lg" className="w-full" onClick={close}>
              I’m asking them now
            </Button>
            <Button type="button" variant="secondary" size="lg" className="w-full" onClick={text}>
              <MessageCircle className="size-4" aria-hidden /> Text them
            </Button>
            <p role="status" className="text-sm text-pine-800 empty:hidden">
              {copied === "yes" ? "Message copied. Paste it into a text to your parent." : copied === "failed" ? "We couldn’t copy the message. Just ask them to check their email." : ""}
            </p>
            <button
              type="button"
              className="mx-auto block py-1.5 text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
              onClick={() => {
                setName(parentName);
                setEmail(parentEmail);
                setError(null);
                setFixing(true);
              }}
            >
              Wrong email?
            </button>
          </div>
        )}
        <button type="button" onClick={close} aria-label="Close" className="absolute right-4 top-4 rounded-full p-2 text-muted transition hover:bg-ink/5 hover:text-ink">
          <X className="size-4" />
        </button>
      </div>
    </dialog>
  );
}
