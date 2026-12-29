"use client";
import { useState, useTransition } from "react";
import { CheckCircle2, ClipboardPaste, ExternalLink } from "lucide-react";
import { answerMatchQuestion, saveMeetLink, saveTutorAvailability } from "@/app/actions/onboarding";
import { ChipGroup } from "@/components/forms/chip-group";
import { SlotGrid } from "@/components/forms/slot-grid";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { FREE_TIME_CHOICES, slotsForChoices } from "@/lib/constants";
import type { ActionState } from "@/lib/errors";
import { findMeetUrl, meetProblem } from "@/lib/meet";

const FAILED = "Something went wrong. Check your connection and try again.";

/** Saves, then the page refreshes by itself and Home moves on to the next step. */
function useSave() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (fn: () => Promise<ActionState<unknown>>) =>
    start(async () => {
      setError(null);
      const r = await fn().catch(() => null);
      if (!r?.ok) setError(r?.error.message ?? FAILED);
    });
  return { error, setError, pending, save };
}

function Problem({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <p className="mt-3 text-sm text-clay-700" role="alert">
      {children}
    </p>
  );
}

/** Make a link, copy it, paste it: without leaving Home for the long Profile page. */
export function MeetForm() {
  const [value, setValue] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const { error, pending, save } = useSave();
  const good = findMeetUrl(value);
  const paste = async () => {
    try {
      setValue(await navigator.clipboard.readText());
      setHint(null);
    } catch {
      setHint("Your browser didn’t let us paste. Press and hold in the box, then tap Paste.");
    }
  };
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (good) save(() => saveMeetLink({ url: good }));
      }}
    >
      <ol className="space-y-5">
        <Mini n={1} title="Open Google Meet">
          <a href="https://meet.google.com/" target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md")}>
            <ExternalLink className="size-4" aria-hidden /> Open Google Meet
          </a>
        </Mini>
        <Mini n={2} title="Make a link and copy it">
          <p className="text-[14px] leading-relaxed text-muted">Tap “New meeting”, then the choice to make one for later. Copy the link it gives you.</p>
        </Mini>
        <Mini n={3} title="Paste it here">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start">
            <Field label={<span className="sr-only">Meet link</span>} htmlFor="ns-meet" className="min-w-0 flex-1 !space-y-0" error={meetProblem(value) ?? undefined}>
              <Input id="ns-meet" value={value} onChange={(e) => setValue(e.target.value)} placeholder="meet.google.com/abc-defg-hij" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(meetProblem(value))} />
            </Field>
            {good ? (
              <Button type="submit" pending={pending} className="h-12">
                Save my link
              </Button>
            ) : (
              <Button type="button" variant="secondary" className="h-12" onClick={paste}>
                <ClipboardPaste className="size-4" aria-hidden /> Paste
              </Button>
            )}
          </div>
          <p role="status" className="mt-2 flex items-center gap-1.5 text-[13px] text-pine-800 empty:hidden">
            {good && (
              <>
                <CheckCircle2 className="size-4 shrink-0" aria-hidden /> That’s a Google Meet link. Now save it.
              </>
            )}
          </p>
          {hint && <p className="mt-2 text-[13px] text-muted">{hint}</p>}
          <Problem>{error}</Problem>
        </Mini>
      </ol>
      <p className="mt-5 border-t border-line pt-4 text-[13px] leading-relaxed text-muted">School Google accounts often block this, or stop people outside your school from joining. If yours does, use a personal Google account.</p>
    </form>
  );
}

function Mini({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-[12px] font-semibold text-white" aria-hidden>
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="mb-2 text-[15px] font-semibold leading-6">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** Free times in a tap or two. `studentId`: a family's student. Without it, the tutor's own, with the exact grid one tap away. */
export function FreeTimesForm({ studentId }: { studentId?: string }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [exact, setExact] = useState<string[] | null>(null);
  const { error, pending, save } = useSave();
  const slots = exact ?? slotsForChoices(picked);
  return (
    <div>
      {exact ? <SlotGrid value={exact} onChange={setExact} /> : <ChipGroup value={picked} onChange={setPicked} options={FREE_TIME_CHOICES.map((c) => ({ value: c.key, label: c.label }))} />}
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          size="lg"
          className="w-full sm:w-auto"
          pending={pending}
          disabled={!slots.length}
          onClick={() => save(() => (studentId ? answerMatchQuestion({ studentId, question: "availability", values: slots }) : saveTutorAvailability({ slots })))}
        >
          Save my times
        </Button>
        <button type="button" onClick={() => setExact(exact ? null : slots)} className="text-sm font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
          {exact ? "Back to quick choices" : "Pick exact days and times"}
        </button>
      </div>
      <Problem>{error}</Problem>
    </div>
  );
}
