"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChipGroup } from "@/components/forms/chip-group";
import { ChoiceCards } from "@/components/forms/choice-cards";
import { Button } from "@/components/ui/button";
import { answerMatchQuestion } from "@/app/actions/onboarding";
import { EXPLAIN_STYLES, FREE_TIME_CHOICES, GOALS, INTERESTS, TEACHING_STYLES, slotsForChoices } from "@/lib/constants";
import type { MatchQuestionKey } from "@/lib/matching/questions";

/**
 * One matching question at a time, answered in a tap or two, each one re-ranking the tutors below. Nothing here is
 * required and any of it can be skipped; the full profile page still has every question.
 */
export function MatchQuestion({ studentId, name, missing }: { studentId: string; name: string | null; missing: MatchQuestionKey[] }) {
  const router = useRouter();
  const [skipped, setSkipped] = useState<MatchQuestionKey[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const q = missing.find((k) => !skipped.includes(k));
  if (!q) return null;

  const skip = () => {
    setPicked([]);
    setError(null);
    setSkipped((s) => [...s, q]);
  };
  const save = (values: string[]) =>
    start(async () => {
      setError(null);
      const r = await answerMatchQuestion({ studentId, question: q, values: q === "availability" ? slotsForChoices(values) : values }).catch(() => null);
      if (!r?.ok) return setError(r?.error.message ?? "Something went wrong. Please try again.");
      setPicked([]);
      router.refresh();
    });

  const you = name ?? "you";
  const chips = (options: { value: string; label: string }[], max?: number) => (
    <>
      <ChipGroup max={max} value={picked} onChange={setPicked} options={options} />
      <Button size="sm" className="mt-4" pending={pending} disabled={!picked.length} onClick={() => save(picked)}>
        Save
      </Button>
    </>
  );
  const body = {
    availability: { title: name ? `When is ${name} usually free?` : "When are you usually free?", field: () => chips(FREE_TIME_CHOICES.map((c) => ({ value: c.key, label: c.label }))) },
    goals: { title: name ? `What does ${name} want to work on?` : "What do you want to work on?", field: () => chips(GOALS.map((g) => ({ value: g.key, label: g.label })), 3) },
    interests: { title: name ? `What music does ${name} love?` : "What music do you love?", field: () => chips(INTERESTS.map((i) => ({ value: i.key, label: i.label })), 6) },
    learning_style: {
      title: `What kind of lesson suits ${you} best?`,
      field: () => <ChoiceCards name="mq-ls" value={null} onChange={(v) => save([v])} columns={3} size="sm" choices={TEACHING_STYLES.map((t) => ({ value: t.key, label: t.label }))} />,
    },
    explain_style: {
      title: name ? `How does ${name} learn something new?` : "How do you learn something new?",
      field: () => <ChoiceCards name="mq-es" value={null} onChange={(v) => save([v])} columns={3} size="sm" choices={EXPLAIN_STYLES.map((t) => ({ value: t.key, label: t.label }))} />,
    },
  }[q];

  return (
    <aside className="mb-8 rounded-2xl border border-line bg-card p-5" aria-label="Better matches" aria-busy={pending}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] text-muted">Quick question for better matches</p>
          <h2 className="mt-0.5 text-lg font-semibold">{body.title}</h2>
        </div>
        <button type="button" onClick={skip} disabled={pending} className="shrink-0 py-1 text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          Skip
        </button>
      </div>
      <div key={q} className="mt-4 animate-fade">
        {body.field()}
      </div>
      {error && (
        <p className="mt-3 text-sm text-clay-700" role="alert">
          {error}
        </p>
      )}
    </aside>
  );
}
