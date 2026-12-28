import { CalendarDays, Music2, Repeat } from "lucide-react";
import type { AnswerSide } from "@/lib/links";
import { lessonWhen, lessonWho, type LessonQuestion } from "@/lib/lesson-question";
import { formatWhen } from "@/lib/time";

/** Who, what and when, big enough to check at a glance before answering. */
export function LessonFacts({ q, side }: { q: LessonQuestion; side: AnswerSide }) {
  const move = q.question === "move" && q.move_start_at;
  const now = lessonWhen(q.start_at, q.minutes, q.weeks, q.until);
  const when = move ? lessonWhen(move, q.move_minutes ?? q.minutes) : now;
  return (
    <div className="animate-rise space-y-3 rounded-2xl border border-line bg-card p-5 shadow-card">
      <p className="flex items-start gap-2.5 text-[17px] font-semibold">
        <Music2 className="mt-1 size-4 shrink-0 text-pine-700" aria-hidden /> {lessonWho(q, side)}
      </p>
      <div className="flex items-start gap-2.5 text-[16px]">
        <CalendarDays className="mt-1 size-4 shrink-0 text-pine-700" aria-hidden />
        <p>
          <strong className="font-semibold">{when.day}</strong>
          <span className="block">{when.time}</span>
          {move && (
            <span className="mt-1 block text-[14px] text-muted">
              Now booked for {now.day}, {now.time}
            </span>
          )}
        </p>
      </div>
      {q.question === "lesson" && q.weeks > 1 && (
        <p className="flex items-start gap-2.5 text-[14px] text-ink-2">
          <Repeat className="mt-0.5 size-4 shrink-0 text-pine-700" aria-hidden /> One answer covers all {q.weeks} weeks.
        </p>
      )}
      {q.note && q.question && <p className="rounded-xl bg-paper-2/70 px-4 py-3 text-[15px] text-ink-2">“{q.note}”</p>}
      {q.question && q.respond_by && <p className="text-[13.5px] text-muted">Please answer by {formatWhen(q.respond_by)}.</p>}
    </div>
  );
}
