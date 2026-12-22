import { SlidersHorizontal } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import type { FamilyStudent } from "@/lib/data";

/**
 * The questions the short sign-up leaves out (free times, goals, learning
 * style), offered once lessons are already open. Disappears when they're answered.
 */
export function BetterMatches({ student, isStudent }: { student: FamilyStudent; isStudent: boolean }) {
  const missing = [
    !student.availability.length && "free times",
    !student.goals.length && "goals",
    !student.learning_style && "learning style",
  ].filter((x): x is string => Boolean(x));
  if (!missing.length) return null;
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : missing[0];
  return (
    <aside className="mb-6 flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 sm:flex-row sm:items-center sm:gap-4">
      <SlidersHorizontal className="hidden size-5 shrink-0 text-muted sm:block" aria-hidden />
      <p className="flex-1 text-[13.5px] leading-relaxed text-ink-2">
        <strong className="font-semibold text-ink">Want sharper matches?</strong> Add {isStudent ? "your" : `${student.first_name}’s`} {list}. It’s optional and takes about a minute.
      </p>
      <LinkButton href={`/dashboard/students/${student.id}#better-matches`} size="sm" variant="secondary" className="self-start">
        Add details
      </LinkButton>
    </aside>
  );
}
