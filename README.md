# Teach for a Cause

Free, one-on-one band and orchestra lessons for North Carolina middle schoolers, taught over Google Meet by high school volunteers who earn verified volunteer hours.

> **Changing any UI? Read [MUST_READ.md](MUST_READ.md) first.** Every screen uses the HeyLemon design system (Source Serif 4 / Inter / Geist Mono, cream and ink pills, soft spring animations).

> **Which database? Always "Teach For Charity" (Supabase project `nkpdiglnyqgblqcqvbdp`). Never use the "Chouksey Family" Supabase account or any project in it**, not even to read or test a connection. If more than one Supabase connector is available, list the projects first and use only the one that has Teach For Charity. See [DATABASE_SYNC.md](DATABASE_SYNC.md).

**Stack:** Next.js 16 (App Router) · Supabase (Postgres, Auth, Storage, Realtime, pg_cron) · Brevo (transactional email) · Vercel.

## What’s in here

| Area | Where |
|---|---|
| Database schema, security (RLS), and all program rules | `supabase/migrations/` |
| Database tests (run every role, then roll back) | `supabase/tests/*.sql` |
| Browser end-to-end tests against the local stack | `tests/e2e/` |
| Matching algorithm + property-based stress tests | `src/lib/matching/` |
| Email templates, Brevo worker, calendar invites | `src/lib/email/` |
| Public site, legal pages | `src/app/(site)/`, `src/content/legal.tsx` |
| Questionnaires (student, parent + tutor onboarding) | `src/app/onboarding/` |
| Message safety scanner (rule-based, no AI/API) + tests | `src/lib/safety/` |
| Automated tutor account check (identity, profile, every message, conduct, attendance) + tests | `src/lib/verification/`, `/admin/checks` |
| Parent approval links & parent portal | `src/app/(site)/guardian/` |
| Admin console (opened from the footer disclaimer line, one admin password checked against a hash, live updates over a private Realtime channel) | `src/app/admin/`, `src/lib/admin/`, `src/components/admin/live.tsx` |
| Google Form sign-ups and email to them (CSV import or automatic, unsubscribe link in every email) | `src/app/admin/(console)/outreach/`, `src/lib/outreach/`, `src/app/api/forms/google/`, `docs/GOOGLE_FORMS.md` |
| Phone notifications (web push) and the installable app | `src/lib/push/`, `public/sw.js`, `src/app/manifest.ts` |
| Updates (the bell): one feed per account, and when messages are worth an email | `supabase/migrations/20261012000100_updates.sql`, `src/lib/updates.ts`, `/dashboard/updates` |
| Dashboards (student/parent, tutor, partner reviewer) | `src/app/dashboard/` |

## How the system is designed

- **The database is the referee.** Every rule — consent before lessons, no double-booking, 8 AM–10 PM lesson window, tutor capacity, message filtering, the log → confirm → verify hour chain, auto-pausing a tutor on a safety report — is enforced in Postgres functions. The website can’t bypass them, and neither can someone calling the API directly.
- **Contact details never cross roles.** Families see a tutor’s first name + last initial, never their email/phone/guardian info; tutors never see a family’s contact info or last name; the Google Meet link is only handed out from 15 minutes before a booked lesson until 15 minutes after, after the family confirms a parent is nearby, and never by email.
- **Students, parents and tutors all register themselves, and a parent approves every minor.** There are no passwords to make up: a 6-digit emailed code signs people up and in (a password is optional). A student gives their first name and email and their parent's name and email. Until the parent presses "I approve" on the private link we email them (`/guardian/<token>`), the database refuses everything else about that student, including their grade (`student_data_needs_consent`, `supabase/migrations/20261223120000_easy_signup.sql`), and the account is deleted after 14 days. A parent can also register and add the student, or open a link the student texts them (`/invite/<token>`). Approving is one tap: the name, version, time and browser are recorded and a copy is emailed. Optional matching questions come one at a time on Home, and the ranking learns from tutors a student goes back to (`src/lib/matching/`). To change the Terms or Privacy Policy in a way people must accept, edit `src/content/legal.tsx` and bump `src/content/legal-version.ts`; the deployed site updates the database itself. Parents can read every message and withdraw consent at any time.
- **Tutors need their parent's approval and must pass the automated account check** before families can see them. Nobody approves tutors by hand. The check (`src/lib/verification/`) runs when a tutor signs up or edits their profile, hourly for anyone waiting, and over every tutor account daily. It reads names and parent details (catching self-approval through Gmail dot or +tag aliases), the bio, school and Meet link, every message in the tutor's conversations from the last 30 days (one by one and as whole conversations, including a student telling the tutor to stop), open flags and reports, and attendance. Verified tutors go live on their own. Exceptions go to **Admin → Account checks**, and serious signals pause the tutor. An admin making a tutor live clears those findings so the daily run doesn't undo it, and the check never lifts a pause. The parent approves from an emailed link and can withdraw it from the same link.
- **Tutors ask, students answer.** An approved tutor sees every student whose parent approved lessons (first name, grade, county, instruments; their own instruments first) on **Get a student** and can request one who plays an instrument they teach. The student's account, and the parent of a student with their own account, get an email with a signed 14-day link (`/request/<token>`, `src/lib/links.ts`); opening it changes nothing, and “Yes” creates the teachership so both can message and book. “Not now” stands for 90 days, a student has at most 5 open requests and a tutor sends at most 10 a day. Admins can still match people by hand. `app_settings.tutor_requests` switches requests off; `self_matching` (families browsing and the scoring algorithm) stays off (`supabase/migrations/20261230000100_tutor_requests_and_push.sql`).
- **One tap to the exact question.** Whatever tells someone about a lesson opens that lesson, never a list. Emails that need an answer carry a signed 14-day link for that person and that lesson (`/lesson/<token>`): “Confirm this lesson?” with Confirm and Decline, no sign-in. Opening it changes nothing, an answer only counts for the time on the screen, and afterwards the same page says what happened. The parent of a student with their own account gets the same emails and buttons, and the first answer counts. Alerts, phone notifications and the lesson lines in Messages open the same question at `/dashboard/lessons/<id>`, where they can also suggest another time (`src/lib/lesson-question.ts`, `supabase/migrations/20270101000100_one_tap_answers.sql`).
- **Teacherships are the roster.** A tutor and student start a teachership when the student says yes to a request, an admin matches them, or their first lesson is booked (`supabase/migrations/20261016000100_teacherships.sql`). It decides capacity (requests never use a seat), the tutor's "My students" and the family's "Your tutors". Inside one, a family books the tutor's open times instantly (the tutor can switch that off per student or for everyone) and can move a booked lesson, or ask to move it, without losing it. Every request has an answer-by time with one reminder halfway, and if it runs out both sides are told. New students need 12 hours' notice; pairings end after 45 days with nothing booked. **At most 3 lessons ahead** (booked or asked for) per tutor and student, enforced by a trigger on `sessions` so every path that creates a lesson obeys it (`supabase/migrations/20261021000100_daily_practice_and_booking_horizon.sql`); the booking screens show how many places are left.
- **Homework, day by day.** A tutor's practice tasks are either done once or practised **every day** until they're due (usually the next lesson). A daily task gets one tick a day, on that day, never backfilled (`practice_checks`). The tutor's Home and My students show each student's week as a strip of days, a student's page shows the last 14 days task by task, and ticks arrive live over realtime. The logic is pure and property-tested (`src/lib/practice.ts`).
- **Volunteer hours count the moment both sides agree.** The tutor logs the lesson and confirms the log is truthful. The student's (or parent's) account is then emailed a link to confirm it without signing in (one reminder a day later; if the tutor hasn’t logged it an hour after it ended, the link goes out anyway and the answer counts once they do), and is asked "Was your tutor there?" the next time it opens the site; the first answer counts. Yes counts as student-verified and the tutor sees "you're good to go". No marks the lesson disputed: it never counts, the tutor sees "your student said you weren't there", and admins are alerted with whether each side opened the lesson. Automatic verifying is a switch, `app_settings.auto_verify_hours`: on (the default), a Yes makes the hours verified right away, marked "Automatic" on every record so nobody is named as having reviewed them; off, they wait for the partner or an admin. Either way a person can sign lessons off or reject them (**Verify hours** for the partner, **Admin → Lessons → Verified**), and sees who opened each one on the site and when (`src/lib/attendance.ts`). Lessons themselves are never audio or video recorded: the Terms, Privacy Policy and parent consent promise that. Only verified hours go on the printable record and its online link.
- **Every message is scanned** by a rule-based pipeline (`src/lib/safety/`) right after it's sent and again on a schedule. It needs no AI or outside API. It handles text normalisation (look-alike letters, leetspeak, spaced-out words), a music-aware lexicon, negation, and conversation-level patterns. Flags land in the admin console.
- **Everything is logged by the database**, including sign-ins, consent changes, tutor status, reports, flags and admin logins, in an append-only activity log that the admin console reads.
- **Everything lands in Updates; only some of it is emailed.** Every message, lesson change, practice note and "was your tutor there?" answer becomes an update (the bell, with a badge on every screen). Messages roll up per conversation. Chat messages are not emailed when sent: every 2 minutes the database decides, per person, whether one bundled email is worth it — 3+ unread messages, one unread for an hour, or a message about booking or changing a lesson. Never for something already read (an open conversation reads messages as they arrive), at most one every 3 hours and 4 a day, and not 9 PM–7 AM unless there's a lesson in the next day. Every email the program sends to an account also becomes an update, so nothing lives only in an inbox.
- **Emails use an outbox.** Actions queue emails in the database; a worker sends them (Brevo SMTP, with an optional backup) with retries and de-duplication, so an email is never lost or sent twice. Opted-in devices get a phone notification for the same events, after the email is sent.
- **Keeping lessons going.** Three days after a lesson, if the student has nothing booked or asked for, their account gets one email (`rebook_reminder`; a student with their own account and their parent each get one). It goes out 9 AM to 9 PM Eastern, once per lesson, after every lesson. The same three days put "Check here first" next to **Book a session**; unread messages come before it (`src/lib/next-lesson.ts`).
- **One tutor per student.** A student with an active tutor isn't listed under **Get a student**, can't be requested, and can't accept a second request. Only an admin match adds another tutor.
- **No money, ever.** Donations are a link-out to the partner nonprofit’s own page.

## Local development

```bash
cp .env.example .env.local   # fill in values (see docs/SETUP.md)
npm install
npm run dev                  # http://localhost:3000
npm test                     # unit + property tests (matching, safety scanner, open times, time zones, emails, signed links, push)
npm run typecheck
```

The full local stack (database, auth, a local mail inbox) runs with `npx supabase start`. Point `.env.local` at it with `EMAIL_PROVIDER=smtp` and SMTP host `127.0.0.1`, port `54325`. Run the database tests with `psql` against `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, and the browser tests with `node tests/e2e/journey.mjs` (see the header of each file).

## Deploying & configuring

1. **[docs/SETUP.md](docs/SETUP.md)** — Supabase auth settings, email, Vercel env vars, signing in as admin, scheduled jobs. Do this first.
2. **[docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md)** — what must be true before real families use it.
3. **[docs/SEO.md](docs/SEO.md)** — search and AI-crawler setup: what the code already does, and the few steps only the site owner can do (Search Console, Bing, IndexNow).
4. **[docs/DOMAIN.md](docs/DOMAIN.md)** — connecting a custom domain through Cloudflare later.
