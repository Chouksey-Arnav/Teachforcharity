"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { answerLesson } from "@/app/actions/answer-lesson";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { NewTimePanel } from "@/components/dashboard/lesson-card";
import type { MySession } from "@/lib/data";

/**
 * Confirm or Decline, for the time shown. Used by the emailed link's page and
 * the signed-in lesson page. When the answer is in, the page itself changes to
 * say what happened.
 */
export function AnswerLesson({ token, question, start, minutes }: { token: string; question: "lesson" | "move"; start: string; minutes: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [pending, begin] = useTransition();
  const send = (accept: boolean) => {
    setChoice(accept);
    begin(async () => {
      setError(null);
      const r = await answerLesson({ token, question, accept, start, minutes });
      if (r && !r.ok) setError(r.error.message);
      // Also after an error: someone else may have answered, or the time changed.
      router.refresh();
    });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <Button size="lg" className="sm:min-w-44" pending={pending && choice === true} disabled={pending} onClick={() => send(true)}>
          <Check className="size-4" /> {question === "move" ? "Yes, move it" : "Confirm"}
        </Button>
        <Button size="lg" variant="secondary" className="sm:min-w-44" pending={pending && choice === false} disabled={pending} onClick={() => send(false)}>
          {question === "move" ? "Keep the old time" : "Decline"}
        </Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}

/** "Suggest another time", signed in only: opens the time picker right under the question. */
export function SuggestTime({ s }: { s: MySession }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button variant="ghost" className="mt-2 w-full sm:w-auto" onClick={() => setOpen(true)}>
        Suggest another time
      </Button>
    );
  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-card">
      <NewTimePanel
        s={s}
        purpose="counter"
        isWeekly={(s.pending_weeks ?? 1) > 1}
        weeks={s.pending_weeks ?? 1}
        otherFirst={s.my_side === "tutor" ? s.student_name : s.tutor_name.split(" ")[0]}
        onClose={() => setOpen(false)}
        onDone={() => router.refresh()}
      />
    </div>
  );
}
