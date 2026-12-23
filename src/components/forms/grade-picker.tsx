"use client";
import { cn } from "@/lib/cn";

/** Big one-tap grade buttons, shared by all three sign-ups. */
export function GradePicker({ label, grades, value, onChange }: { label: string; grades: number[]; value: number | null; onChange: (g: number) => void }) {
  return (
    <div role="group" aria-label={label}>
      <p className="text-sm font-medium" aria-hidden>
        {label}
      </p>
      <div className={cn("mt-2 grid gap-2 sm:max-w-md", grades.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
        {grades.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={value === g}
            onClick={() => onChange(g)}
            className={cn(
              "h-14 rounded-xl border text-lg font-medium transition",
              value === g ? "border-ink bg-ink text-cream" : "border-line bg-card hover:border-line-2",
            )}
          >
            {g}th
          </button>
        ))}
      </div>
    </div>
  );
}
