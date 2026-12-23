/** The optional matching questions, most useful first (by weight in the score). */
export const MATCH_QUESTIONS = ["availability", "goals", "learning_style", "explain_style", "interests"] as const;
export type MatchQuestionKey = (typeof MATCH_QUESTIONS)[number];

type Answers = { [K in MatchQuestionKey]: string[] | string | null };

export function missingQuestions(s: Answers): MatchQuestionKey[] {
  return MATCH_QUESTIONS.filter((k) => !s[k]?.length);
}
