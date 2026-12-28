import Link from "next/link";
import { CalendarPlus, type LucideIcon } from "lucide-react";
import { LinkButton } from "@/components/ui/button";

export interface HomeTile {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** How many things are waiting there. */
  badge?: number;
}

/** The top of Home: one big button to book, then one tap to everything else. */
export function HomeStart({ detail, canBook, tiles }: { detail: string; canBook: boolean; tiles: HomeTile[] }) {
  return (
    <section className="mb-10 animate-rise" aria-labelledby="home-start">
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5 shadow-card sm:flex-row sm:items-center sm:p-6">
        <span className="hidden size-12 shrink-0 place-items-center rounded-2xl bg-pine-50 text-pine-800 sm:grid" aria-hidden>
          <CalendarPlus className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="home-start" className="text-lg font-semibold">
            {canBook ? "When’s your next session?" : "Book your next session"}
          </h2>
          <p className="mt-0.5 text-sm text-muted">{detail}</p>
        </div>
        {canBook && (
          <LinkButton href="/dashboard/book" size="lg" className="w-full sm:w-auto">
            <CalendarPlus className="size-5" aria-hidden /> Book your next session
          </LinkButton>
        )}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(({ href, label, hint, icon: Icon, badge }) => (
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
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
