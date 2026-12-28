# Browser end-to-end tests

Drive the real site in Chromium against the **local** Supabase stack (they read the local mail inbox and use `psql` for a few shortcuts, so never point them at production).

| Test | Covers |
|---|---|
| `admin-signin.mjs` | admin sign-in: right-click on empty space opens it, a non-admin email is refused, wrong password refused, the password opens the console and it connects live, creating your own admin account with the password and an emailed code |
| `admin-matching.mjs` | the admin does the matching, with tutor requests switched off: a family waiting on a phone, one-tap approval (refused without the parent's), remind a parent, match in two taps, message one tutor and every family, a reply, and ending the match closes the conversation |
| `admin-people.mjs` | the admin pages agree with each other: children a parent added are on the Students tab, a test profile on an admin's account isn't counted, the same totals in All in one place, reminding a tutor's parent from People (once an hour at most), an approval showing up live, and the data checks |
| `tutor-request.mjs` | the main way students and tutors meet: the tutor's Home steps open their pages, Get a student (own instruments, All students), a request, the student's own emailed link on a phone with no sign-in, yes, the family books, the tutor proposes and the family accepts, “not now”; then notifications from the app through a stand-in push service to the real service worker (start the server with VAPID keys and `NODE_OPTIONS="--require ./tests/e2e/push-relay.cjs"`; needs `CRON_SECRET`) |
| `one-tap.mjs` | needs `CRON_SECRET`: a parent on a 375 px phone who never signed in confirms, declines and moves lessons from the email; the time changing while the page is open, old and forged links; the parent of a student with their own account; the alert, the chat line and the parent page opening the exact question; parent and student both answering |
| `book-next.mjs` | needs `CRON_SECRET`: the whole loop on a 375 px phone. “Book your next session” on Home, the tutor's yes from the email, the confirm link after the session (with and without the tutor's log), the tutor's verified hours going up on an open page, a chat message about booking emailed, and a sign-in code |
| `contact.mjs` | the public contact form on a phone, signed out: every topic is saved with “I am a…” left blank, and admins are emailed |
| `account-switch.mjs` | one person who is both tutor and admin: prove both once, then one tap each way (sidebar, phone header, links into the other account); signing out, a lost console cookie and "sign out everywhere" all end it |
| `admin-live.mjs` | no browser needed (needs `NEXT_PUBLIC_SUPABASE_ANON_KEY`): only a two-factor admin can join the console's live channel, a family account and a password-only admin are refused, and a change reaches the admin in under a second with no row data |
| `student-signup.mjs` | a sixth grader on a 375 px phone: the register buttons, sign-up with a code, locked until the parent's one tap (opening the link or pressing it as the student approves nothing), grade and instrument, one matching question at a time, signing back in with a code |
| `ask-parent.mjs` | the "Go tell your parent right now" pop-up on a 375 px phone (student) and a laptop (tutor): opens once the parent is emailed, stays closed on the same visit, returns on a new visit, an hour later and after another email, waits while someone types, fixes a wrong address, shares a text with no approval link, and goes away when the parent approves |
| `auth.mjs` | sign-up codes, optional passwords (breached ones refused), no account enumeration, sign-in and sign-up each working when the other was meant, new-device alerts, safe redirects |
| `bots.mjs` | bots that use the code forms to email strangers (a plain post, a direct call to the server action, scripted browsers, the hidden box filled in) see “Check your email” and nothing is sent; people sharing one network, a filled-in hidden box and a day-old tab still get their codes |
| `parent-first.mjs` | a student texts a parent a link; the parent opens the invitation page, signs up with a code and approves with one tap, and lessons unlock at once |
| `tutor-approval.mjs` | a tutor's parent approves (and withdraws) from the emailed link; admin approval |
| `journey.mjs` | the whole program: weekly booking from open times, counter-offer, joining only in the window, practice notes, one-tap email confirmation, verification, the public hours link |
| `sync.mjs` | run after `updates.mjs` (it writes to the conversation the earlier tests expect to be new; needs `NEXT_PUBLIC_SUPABASE_ANON_KEY`, the local publishable key): live sync with no reloads. Each side sits on a page while the other acts: chat both ways, the Updates bell, a tutor's proposal reaching the family, the family accepting and cancelling reaching the tutor |
| `teachership.mjs` | run after `journey.mjs` (needs `CRON_SECRET`): on a 375 px phone, book again from Home in two taps (instant), move a lesson to another open time, the tutor asks to move one and the family says yes, the tutor switches instant booking off from My students, and a request nobody answers ends with an email, an Update and "Ran out of time"; no sideways scroll anywhere |
| `newcomer.mjs` | run after `journey.mjs`: a brand-new family on a 375 px phone. The three-screen sign-up (nothing required can be skipped, contact info is refused, a reload resumes), same-instrument matches only, a time someone else takes first, a double tap, a tutor able to request them straight away, an instrument nobody teaches, and the admin’s one-page view with no names on it |
| `practice.mjs` | run after `journey.mjs`: the tutor sends a daily and a one-off task (Daily spotted from the wording, due before the next lesson), the family ticks them on a 375 px phone, the tutor's Home updates live, the student's page shows 14 days task by task, and with 3 lessons ahead the booking form and Book again explain the limit; no sideways scroll |
| `safety.mjs` | run after `journey.mjs`: every public page, messaging filter, a partner reviewer, report → auto-pause → reactivate, every page on a phone |
| `student-experience.mjs` | run after `journey.mjs`: finding a tutor (search, day/schedule filters, sort kept in the URL), booking from a time on a tutor card, messaging from a profile, home next lesson + “Your tutors”, phone layout |
| `landing.mjs` | run after `journey.mjs`: the landing page's first screen on five sizes (what it is, one sign-up choice per person, sign in), each choice opening the right sign-up, the signed-in "welcome back" top (next lesson, one tap to the dashboard), signing out from it, an unfinished sign-up sent back to finish |
| `easy-booking.mjs` | run last (it cancels lessons and leaves one confirmed): on a 375 px phone, a suggested time and the booking bar that follows along book a lesson, a double tap books once, changing the length keeps the time, and the lesson page shows who joined (the other side only after both have answered) |
| `a11y.mjs` | run after `journey.mjs`: axe-core scan (WCAG 2.1 AA) of public and signed-in pages |
| `updates.mjs` | run after `journey.mjs` and `safety.mjs` (needs `CRON_SECRET`): a burst of messages is one update and no email; Home → badge → Updates → tap → conversation; read messages are never emailed, 3 unread ones become one bundled email; the phone bell and Mark all as read; the tutor sees the family's confirmation |

```bash
npx supabase start                        # local stack; .env.local points at it (see README)
npm run build && npm start                # or npm run dev
npm i --no-save playwright @axe-core/playwright
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f tests/e2e/cleanup.sql -f tests/e2e/setup.sql
node tests/e2e/journey.mjs                # then safety.mjs, student-experience.mjs, teachership.mjs, practice.mjs, landing.mjs, a11y.mjs, updates.mjs, sync.mjs and easy-booking.mjs  (in this order)
```

Run `cleanup.sql` + `setup.sql` before each of the other tests. Test accounts are on `@tfac-e2e.test` with password `E2eTest-2026`. If Chromium isn't found, set `CHROME_PATH`.
