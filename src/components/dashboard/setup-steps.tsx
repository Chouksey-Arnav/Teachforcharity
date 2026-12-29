import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SetupStep {
  label: string;
  /** What it means and who it's waiting on. Shown for the steps still to do. */
  detail: string;
  done: boolean;
  /** Where tapping the step goes. Omit when there's nothing for this person to open. */
  href?: string;
}

/** Every step from signing up to a finished lesson, built from live data. Shown inside the "Do this next" card. */
export function SetupList({ steps }: { steps: SetupStep[] }) {
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="divide-y divide-line border-t border-line bg-card">
      {steps.map((s, i) => {
        const body = (
          <>
            <span
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                s.done ? "bg-pine-700 text-white" : i === current ? "bg-ink text-white" : "bg-paper-2 text-ink-2 ring-1 ring-line",
              )}
            >
              {s.done ? <Check className="size-3.5" strokeWidth={2.6} aria-label="Done" /> : i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[14px] leading-6", s.done ? "text-muted" : "font-semibold text-ink")}>{s.label}</span>
              {!s.done && <span className="block text-[13px] leading-snug text-muted">{s.detail}</span>}
            </span>
          </>
        );
        const row = "flex items-start gap-3 px-5 py-3 sm:px-7";
        return (
          <li key={s.label} aria-current={i === current ? "step" : undefined}>
            {s.href ? (
              <Link href={s.href} className={cn(row, "transition-colors hover:bg-paper-2/70")}>
                {body}
                <ArrowRight className="mt-1 size-4 shrink-0 text-muted" aria-hidden />
              </Link>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
