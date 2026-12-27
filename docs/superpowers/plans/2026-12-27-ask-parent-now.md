# Ask your parent, now: implementation plan

**Spec:** `docs/superpowers/specs/2026-12-27-ask-parent-now-design.md`. Run natively, test first.

- [x] **Database.** `supabase/migrations/20261229000100_approval_nudges.sql`: `private.approval_nudges`, `private.nudge_slot(interval)`,
  `private.send_approval_nudges(timestamptz)`; the two existing reminder functions email the parent only. Test: `v18_approval_nudges_test.sql`; v15 and v16 keep the parent's schedule.
- [x] **Emails.** `student_consent_reminder` and `tutor_guardian_reminder` read right an hour in. Test: `templates.test.ts`.
- [x] **Pop-up.** `src/lib/ask-parent.ts` (when it's due, the text message) with unit tests; `src/components/ask-parent-popup.tsx`,
  mounted in the student waiting screen and the dashboard layout. Test: `tests/e2e/ask-parent.mjs`.
- [x] **Words.** Privacy Policy sentence, `docs/SETUP.md`, `tests/e2e/README.md`.

Order: the emails use existing templates, so the migration can follow the deploy (the Privacy Policy sentence should be live first).

Review focus: overnight sign-up; resend just before a reminder; changed address; parent withdrew; typing when the hourly pop-up is due.
