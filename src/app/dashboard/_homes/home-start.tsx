import Link from "next/link";
import { ArrowDown, ArrowRight, CalendarPlus, type LucideIcon } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { CheckFirst } from "@/components/dashboard/check-first";

export interface HomeTile {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** How many things are waiting there. */
  badge?: number;
  /** Where to go first right now. */
  first?: boolean;
}

/** The next lesson to book, in words for this person (see homeNudge). */
export interface HomeNudge {
  title: string;
  detail: string;
  /** Opens the times, with the suggested one ready. */
  href: string;
  /** "Tomorrow at 5:00 PM": the soonest open time. */
  when: string | null;
  /** They work with more than one person: a way to pick someone else. */
  others: boolean;
}

/** Under the "Do this next" card: a way to book when that isn’t the next step anyway, then one tap to everything else. */
export function HomeStart({ detail, canBook, tiles, nudge, first }: { detail: string; canBook: boolean; tiles: HomeTile[]; nudge?: HomeNudge | null; first?: boolean }) {
  return (
    <section className="mb-10 animate-rise" aria-labelledby="home-start">
      {!canBook && (
        <h2 id="home-start" className="sr-only">
          Shortcuts
        </h2>
      )}
      {canBook && <div className="mb-3 flex flex-col gap-4 rounded-2xl border border-line bg-card p-5 shadow-card sm:flex-row sm:items-center sm:p-6">
        <span className="hidden size-12 shrink-0 place-items-center rounded-2xl bg-pine-50 text-pine-800 sm:grid" aria-hidden>
          <CalendarPlus className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          {first && <CheckFirst className="mb-1.5 inline-block" />}
          <h2 id="home-start" className="text-lg font-semibold">
            {nudge?.title ?? "When’s your next session?"}
          </h2>
          <p className="mt-0.5 text-sm text-muted">{nudge?.detail ?? detail}</p>
          {nudge?.when && (
            <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-2">
              Soonest open time: <strong className="font-semibold text-ink">{nudge.when}</strong>
              <ArrowRight className="hidden size-4 text-pine-700 sm:block" strokeWidth={2.5} aria-hidden />
              <ArrowDown className="size-4 text-pine-700 sm:hidden" strokeWidth={2.5} aria-hidden />
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-center gap-2">
            <LinkButton href={nudge?.href ?? "/dashboard/book"} size="lg" variant="secondary" className="w-full sm:w-auto">
              <CalendarPlus className="size-5" aria-hidden /> Book your next session
            </LinkButton>
            {nudge?.others && (
              <Link href="/dashboard/book" className="text-[13px] font-medium text-ink-2 underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                Book with someone else
              </Link>
            )}
        </div>
      </div>}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(({ href, label, hint, icon: Icon, badge, first: here }) => (
          <li key={href}>
            <Link href={href} className="flex h-full flex-col rounded-2xl border border-line bg-card p-4 transition hover:border-line-2 hover:shadow-lift">
              <span className="flex items-center justify-between">
                <Icon className="size-5 text-pine-700" strokeWidth={1.8} aria-hidden />
                {!!badge && (
                  <span className="min-w-5 rounded-full bg-ink px-1.5 py-0.5 text-center text-[11px] font-semibold leading-none text-white">
                    {badge > 99 ? "99+" : badge}
                    <span className="sr-only"> new</span>
                  </span>
                )}
              </span>
              <span className="mt-3 text-[15px] font-semibold">{label}</span>
              <span className="mt-0.5 text-[13px] text-muted">{hint}</span>
              {here && <CheckFirst className="mt-2 self-start" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
