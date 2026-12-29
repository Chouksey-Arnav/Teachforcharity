import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Hourglass } from "lucide-react";
import type { NextStep } from "@/lib/next-step";
import { LinkButton } from "@/components/ui/button";
import { SetupList, type SetupStep } from "@/components/dashboard/setup-steps";
import { WhatsNext } from "@/components/dashboard/whats-next";
import { cn } from "@/lib/cn";

/**
 * The top of Home: the one thing to do next, with the button (or the form)
 * right there. Everything else on Home is optional reading.
 */
export function NextStepCard({ step, steps, when, badge, children }: { step: NextStep; steps: SetupStep[]; when?: string | null; badge?: React.ReactNode; children?: React.ReactNode }) {
  const done = steps.filter((s) => s.done).length;
  const eyebrow = !step.waiting ? "Do this next" : step.key === "ready" ? "You’re all set" : step.key === "parent" ? "Waiting for your parent’s OK" : "Nothing to do right now";
  return (
    <section id="next-step" aria-labelledby="next-step-title" className="mb-8 scroll-mt-20 overflow-hidden rounded-2xl border border-ink/15 bg-card shadow-lift">
      {/* Keyed: when a step is finished, the next one rises in rather than the words quietly changing. */}
      <div key={step.key} className="animate-rise p-5 sm:p-7">
        <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-pine-800">
          {step.key === "ready" ? <Check className="size-4" strokeWidth={2.6} aria-hidden /> : step.waiting ? <Hourglass className="size-4" aria-hidden /> : <ArrowRight className="size-4" strokeWidth={2.6} aria-hidden />}
          {eyebrow}
          {badge}
        </p>
        <h2 id="next-step-title" className="display mt-2 text-[24px] leading-tight sm:text-[28px]">
          {step.title}
        </h2>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-ink-2">{step.detail}</p>
        {when && (
          <p className="mt-2 text-[15px] text-ink-2">
            Soonest open time: <strong className="font-semibold text-ink">{when}</strong>
          </p>
        )}
        {step.todo && <WhatsNext items={step.todo} className="mt-4 max-w-xl" />}
        {children && <div className="mt-5">{children}</div>}
        {(step.href || step.more) && (
          <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-3", step.href ? "mt-5" : "mt-4")}>
            {step.href && (
              <LinkButton href={step.href} size="lg" className="w-full sm:w-auto">
                {step.cta} <ArrowRight className="size-4" aria-hidden />
              </LinkButton>
            )}
            {step.more && (
              <Link href={step.more.href} className="text-sm font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                {step.more.label}
              </Link>
            )}
          </div>
        )}
      </div>
      {done < steps.length && <Progress steps={steps} done={done} />}
    </section>
  );
}

/** How far along they are, closed until they want it. */
function Progress({ steps, done }: { steps: SetupStep[]; done: number }) {
  return (
    <details className="group border-t border-line bg-paper-2/60">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 text-[13px] text-ink-2 sm:px-7 [&::-webkit-details-marker]:hidden">
        <span className="flex flex-1 gap-1" aria-hidden>
          {steps.map((s) => (
            <span key={s.label} className={cn("h-1.5 max-w-10 flex-1 rounded-full", s.done ? "bg-pine-700" : "bg-line-2")} />
          ))}
        </span>
        <span className="shrink-0 font-medium">
          {done} of {steps.length} done
        </span>
        <span className="flex shrink-0 items-center gap-1 font-semibold text-ink">
          All steps <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </span>
      </summary>
      <SetupList steps={steps} />
    </details>
  );
}
