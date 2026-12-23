import type { FamilyStudent } from "@/lib/data";
import { missingQuestions } from "@/lib/matching/questions";
import { MatchQuestion } from "./match-question";

/** The questions the short sign-up leaves out, asked one at a time once lessons are open. Gone when they're answered. */
export function BetterMatches({ student, isStudent }: { student: FamilyStudent; isStudent: boolean }) {
  const missing = missingQuestions(student);
  return missing.length ? <MatchQuestion studentId={student.id} name={isStudent ? null : student.first_name} missing={missing} /> : null;
}
