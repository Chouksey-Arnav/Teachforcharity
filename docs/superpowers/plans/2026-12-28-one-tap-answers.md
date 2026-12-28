# One-tap answers: implementation plan

**Spec:** `docs/superpowers/specs/2026-12-28-one-tap-answers-design.md`. Built in one session.

1. **Database** — `lesson_question(p_session, p_side)` and `answer_lesson_by_link(p_session, p_side, p_question, p_accept, p_start, p_minutes)`,
   server only. They call the existing `respond_session` / `answer_move` as the account, so every rule stays in one place.
   Tests: `supabase/tests/v21_one_tap_answers_test.sql`.
2. **Links** — `signAnswerToken(id, side)`, `verifyAnswerToken(token) -> { id, side }` in `src/lib/links.ts`.
3. **Page** — `src/lib/lesson-question.ts` (wording, pure), `answerLesson` action, `/lesson/[token]`, and the question on `/dashboard/lessons/[id]`.
4. **Everything points there** — emails, `updates.ts`, `push/content.ts`, chat, the parent page, `/dashboard/requests/[id]`.
5. **Browser test** — `tests/e2e/one-tap.mjs`.

**Review focus:** the time changed after the email; parent and student answer at once; a double tap; another side's or a forged
link; a weekly request opened from a later week; an expired request the 15-minute job hasn't closed yet.
