# Database

The migrations in `migrations/` are the source of truth for the production project (`nkpdiglnyqgblqcqvbdp`), and also rebuild the database from scratch on a **new** project (`supabase db push`, in filename order). How to keep the two in sync: [`DATABASE_SYNC.md`](../DATABASE_SYNC.md).

- `…0100_core_schema` — tables, enums, constraints (incl. no-double-booking exclusion constraints), indexes
- `…0200_security` — signup hook, row-level security on every table, column-level grants
- `…0300_program_logic` — every business rule as a Postgres function (onboarding, consent gate, scheduling, messaging filter, hour verification, safety reports, admin tools, email outbox, maintenance)
- `…0400_storage_realtime_cron_seed` — avatar bucket, realtime, pg_cron maintenance job, instruments, quick-message templates, current partner
- `…0500_related_instruments` — related-instrument groups (no longer used: matching is the same instrument only since `20261222224537`)
- `…0600_review_fixes` — no student hard-deletes, log only after a lesson ends, capacity re-checked on accept, no automatic resend of emails with unknown delivery state

- `…20261007000200_public_waitlist_contact` — public tutor counts per instrument, the no-account waitlist (emailed once when a matching tutor goes live), the public contact form, invitation links a student copies for a parent, and their retention job

- `…20261009000100_message_gate` — the rebuilt message gate (`private.gate_check`, generated from `src/lib/safety/gate.ts`: look-alike letters, invisible characters, leetspeak, spaced letters, spelled-out numbers, plus secrecy/probing/photo/romance requests). Blocked chat messages are recorded in `message_blocks` and flag the safety team. **Never edit the generated block by hand:** change `gate.ts`, then run `GATE_WRITE=1 npx vitest run src/lib/safety/gate-sql.test.ts` (it rewrites the block and `tests/message_gate_test.sql`; the normal test run fails if they drift).
- `…20261009000200_practice_board` — homework tasks and notes from tutor to student (`assignments`, `assign_practice`, `my_practice`, `set_practice_done`), the tutor's `my_students` list, the per-side `lesson_timeline`, admin hiding, and a privacy fix (lesson event notes are no longer readable by the other side)
- `…20261021000100_daily_practice_and_booking_horizon` — daily practice tasks (`assignments.repeat`, one tick per day in `practice_checks`, readable by each side and on realtime; `assign_practice` gains `p_daily`, `my_practice` gains `repeat`/`created_on`/`checks`, old versions renamed `*_v1` and closed), at most 3 upcoming lessons per tutor and student (trigger `sessions_upcoming_limit` plus clear messages in `request_session`/`tutor_propose_session`, `my_booking_room()` for the screens), and `health_check()` for `/api/health`. `tests/v8_daily_practice_test.sql` covers it
- `…20261222224537_quick_signup_and_overview` — the short sign-up (years playing is optional), same-instrument matching enforced by the database, two booking fixes (accepting re-reads the tutor's row; withdrawing an already expired request says so), a description on every table, the `overview` schema and `admin_program_board()`
- `…20261223120000_easy_signup` — students register themselves but stay locked and empty until a parent approves (`student_data_needs_consent`), one-tap approvals, code sign-in, tutors live only with free times and a Meet link, `sync_terms_version`. Covered by `tests/v13_easy_signup_test.sql`
- `…20261224180000_codes_and_attendance_record` — asking for a sign-in code right after a sign-up code no longer makes people wait, and reviewers and admins see who opened each lesson and when (`lesson_attendance`, `review_queue`, `admin_list_sessions`). Covered by `tests/v14_codes_and_attendance_test.sql`
- `20261223015500_overview_open_spots` — in the overview, an instrument is covered only when a tutor has an open spot, and only needs a tutor when a student is waiting for one
- `20261228000100_admin_matching` — the admin matches students with tutors (`/admin/match`); families and tutors can't find each other themselves, and program messages reach tutors too. The matching algorithm (`src/lib/matching/`) and its pages are kept but off. To turn them back on: `update public.app_settings set self_matching = true;`. Covered by `tests/v17_admin_matching_test.sql`
- `20270104000100_admin_messages_everyone` — the admin can write to every person one at a time: parents with an account even before their child is approved, and parents without one (a tutor’s, or a student account’s) by email, in a conversation (`to_guardian`) the child can never see. `admin_comms_people()` lists everyone. Covered by `tests/v25_admin_messages_everyone_test.sql`
- `20270105000100_reply_alerts` — when someone answers the program, every admin is emailed that there’s an answer (`staff_reply`: who, never the text; at most one per conversation every 10 minutes). Run it after the site that has the email is live. Covered by `tests/v26_reply_alerts_test.sql`

## Seeing everything in one place

- **On the site:** Admin → **All in one place** (`/admin/program`). Names are hidden until you press *Show names*, so it is safe to screenshot.
- **In Supabase:** Table Editor → switch the schema from `public` to **`overview`**. Five read-only views with plain-English columns and no names, emails or phone numbers: `program_totals`, `students`, `tutors`, `lessons`, `instruments`. They can't be reached through the API. Don't screenshot the `public` tables: they hold children's names and parents' contact details.

To change production, follow [`DATABASE_SYNC.md`](../DATABASE_SYNC.md). **Never run `supabase db push` against production:** its history records different version numbers from these filenames, so it would try to run old migrations again.

`tests/e2e_program_test.sql` exercises all of it as real roles (including attacks) and rolls back.

`tests/v12_quick_signup_and_overview_test.sql` covers the short sign-up, same-instrument matching, booking and the overview's privacy. `tests/booking_race.sh` (local only) has many people book, accept, move and cancel at the same moment.

`tests/message_gate_test.sql` holds the database gate to the same corpus as the site's (same rule, byte-identical normalized text), and `tests/v5_practice_board_test.sql` covers blocked-attempt recording and the practice board as real roles.
