/**
 * Hours as every page shows them: 45 minutes is "0.75", never rounded to "0.8".
 * The one formatter, so two pages can't disagree about the same lessons.
 */
export function formatHours(minutes: number): string {
  return String(Math.round((minutes / 60) * 100) / 100);
}

/** `verifier_org` in words. "Automatic": verified when the student confirmed, and nobody has reviewed it by hand. */
export function verifierLabel(v: string | null | undefined): string {
  if (!v || v === "Automatic") return "the program, automatically";
  return v === "Program admin" ? "the program administrator" : v;
}
