# Setup guide

The Supabase database (**Teach For Charity**, project ref `nkpdiglnyqgblqcqvbdp`, us-east-2) is already fully migrated and seeded. These steps connect everything else. Budget ~30 minutes.

---

## 1. Deploy to Vercel

1. vercel.com → **Add New → Project** → import `chouksey-arnav/teachforcharity`. Framework is detected as Next.js; no build settings to change.
2. **Settings → Environment Variables** — add these for *Production* and *Preview*:

| Name | Value | Secret? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://nkpdiglnyqgblqcqvbdp.supabase.co` | no |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `sb_publishable_ccii317AbhJ8WyokT9V5Cg_S8_khA3N` | no (public by design) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → **secret / service_role** key | **YES** |
| `NEXT_PUBLIC_SITE_URL` | `https://www.teachforacause.com` (with `www`, no trailing slash) | no |
| `NEXT_PUBLIC_CONTACT_EMAIL` | the address families should contact | no |
| `EMAIL_PROVIDER` | `brevo-smtp` in production (default when unset). `brevo` is Brevo's HTTP API; `smtp` is any other mailbox, for testing | no |
| `BREVO_SMTP_LOGIN` | Brevo → **SMTP & API → SMTP** → the login shown there (not your Brevo account email) | no |
| `BREVO_SMTP_KEY` | an **SMTP key** from the same page. Not the API key (`xkeysib-`) | **YES** |
| `BREVO_SENDER_EMAIL` | an address on the domain you authenticated in Brevo, e.g. `lessons@teachforacause.com` | no |
| `BREVO_SENDER_NAME` | `Teach for a Cause` | no |
| `SMTP_HOST` | *smtp only* — e.g. `smtp.gmail.com` | no |
| `SMTP_PORT` | *smtp only* — `587` (default) or `465` | no |
| `SMTP_SECURE` | *smtp only, optional* — leave unset; `465` implies TLS, `587` uses STARTTLS | no |
| `SMTP_USER` | *smtp only* — the SMTP login (for Gmail: your Gmail address) | no |
| `SMTP_PASS` | *smtp only* — for Gmail a 16-char **App Password** (needs 2-Step Verification) | **YES** |
| `EMAIL_FROM` | *smtp only* — From address (for Gmail: the same Gmail address) | no |
| `EMAIL_FROM_NAME` | *smtp only, optional* — `Teach for a Cause` | no |
| `BREVO_API_KEY` | *`brevo` only* — Brevo → **SMTP & API → API Keys** (starts `xkeysib-`) | **YES** |
| `EMAIL_FALLBACK_PROVIDER` | *optional* — a second sender (not the same as `EMAIL_PROVIDER`), e.g. `smtp` for the old Gmail. Used when the main one fails, for codes and queued emails, but never for bulk emails to form sign-ups | no |
| `CRON_SECRET` | any long random string (e.g. `openssl rand -hex 32`) | **YES** |
| `SUPABASE_CRON_SECRET` | the secret Supabase's scheduled jobs send (§5). Must equal the Vault secret `tfac_cron_secret` | **YES** |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | *optional, phone notifications* — from `npx web-push generate-vapid-keys` | no |
| `VAPID_PRIVATE_KEY` | *optional* — the private half of the same pair. Never change it once set (every device would silently stop getting notifications) | **YES** |
| `VAPID_SUBJECT` | *optional* — `mailto:` your program address | no |
| `ADMIN_PASSWORD` | your own admin console password, 12+ characters (§4) | **YES** |

> **`ADMIN_PASSWORD`** is the admin console password (§4). Set it to your own password, 12+ characters, server only.

3. Redeploy after adding variables.

> Set the Brevo variables first and `EMAIL_PROVIDER=brevo-smtp` last: they're ignored until then. To undo, set `EMAIL_PROVIDER=smtp` and redeploy. After deploying, use **Admin → Emails → Send test email** to confirm delivery.

> Never put the service-role key, SMTP password, Brevo key, or cron secret in any `NEXT_PUBLIC_` variable or commit them to git.

---

## 2. Supabase Auth settings (Dashboard → Authentication)

### URL configuration
- **Site URL:** your production URL (same as `NEXT_PUBLIC_SITE_URL`).
- **Redirect URLs:** add `https://YOUR-URL/**` and `http://localhost:3000/**`. When you add a custom domain later, add it here too.

### Sign-up and password-reset emails are sent by the app, not Supabase
The site emails a **6-digit code** through the same provider as every other
email (`EMAIL_PROVIDER`: Brevo SMTP in production). The account
is created in Supabase only **after** the code is entered, already confirmed,
and the person is signed straight in. Nothing to configure in Supabase's email
templates or SMTP for this — the app never asks Supabase to send email.

How it's protected (all in `supabase/migrations/…0700_email_codes.sql`):
- only a keyed hash of each code is stored; codes expire after 10 minutes;
- 5 wrong tries kills the code; max 1 code/minute and 5/hour per email, 100/hour per IP (a whole school shares one);
- the password is set by whoever enters the code, so nobody can pre-register someone else's email;
- a password reset signs the account out on every other device.

Requires `SUPABASE_SERVICE_ROLE_KEY` plus the email provider variables above. If
either is missing, sign-up shows "Email sign-up isn’t available right now" and
the server log says exactly which variable is missing.

**Bots.** The forms that email a code (`/login`, `/signup`, `/forgot-password`, "Send a new code") ignore submissions that look automated (`src/lib/auth/form-guard.ts`): a hidden box filled in, no signed token from a page we made, or a page nobody touched. The bot sees the usual "Check your email", and **Admin → Activity** shows "Bot stopped from emailing a stranger" with the reason. IP addresses play no part, because a school can share one. Anyone refused by mistake gets a code from "Send a new code".

### Password & security
- **Turn off public sign-ups:** Authentication → Sign In / Providers → **Allow new users to sign up: OFF**. The site creates every account itself after the emailed code (with the service-role key, which isn't affected by this switch). Leaving it on lets anyone with the public key create accounts directly through the API, skipping the emailed code and the breached-password check. **Don't** turn off the **Email** provider itself (Authentication → Sign In / Providers → Email). That switch also disables password sign-in and would lock everyone out.
- Authentication → Providers → Email: keep **Confirm email** ON. Minimum password length 8.
- Turn on **leaked password protection** (Authentication → Attack Protection). The site already checks passwords against known breaches when they're set; this is a second check inside Supabase.

---

## 3. Brevo

Codes and every other email go through Brevo's SMTP relay. Follow `DOMAIN.md` §3: authenticate the domain, create the sender and an SMTP key, allow Vercel's changing addresses, set the variables, then send a test.

**What gets emailed.** Lesson requests, tutor offers and proposals, bookings, new times, declines, moves, cancellations, reminders, parent approvals, tutor status changes, verified hours and safety alerts. The database queues each one in the same transaction as the change, so a request can't be saved without its email. It's sent within seconds; if that fails, it goes through the backup sender (if set) and otherwise retries for about half an hour, then shows under **Admin → Emails → Failed** with a Retry button.

---

## 4. The admin console (`/admin`)

**Getting in.** The site has no visible admin link. Scroll to the bottom of any public page and click the footer line that starts “Not affiliated with or endorsed by any school…”. It opens `/admin/login`, which asks for one thing: the admin password. You can also type `/admin/login` directly. The link is only a door; the lock is the password.

1. **The admin password.** The server checks it; it is never in the code or the browser. A correct password signs in the program's admin account (`smartcrickai@gmail.com`, or `ADMIN_EMAIL`), creating it and making it an admin the first time, and sets a signed, httpOnly cookie that lasts 30 days and renews itself each day the console is used, so the admin signs in once per browser. A console left unused for 30 days, signing out, or changing ADMIN_PASSWORD asks for the password again. Every admin page and action checks that cookie and the admin role on the server, and the database checks the role again on its own. Wrong guesses are logged, and 8 wrong tries from one address (or 60 from everyone) in 15 minutes lock the page for 15 minutes.
2. **Set your own password before launch.** In Vercel, **Settings → Environment Variables**, add `ADMIN_PASSWORD` (Production; never with a `NEXT_PUBLIC_` prefix) with any password you like, 12 characters or more, then redeploy. To change it later, edit it and redeploy; that signs every console session out. If you'd rather Vercel not store the password itself, set `ADMIN_PASSWORD_HASH` from `npm run admin:hash` instead; `ADMIN_PASSWORD` wins if both are set. Until either is set, the built-in password works, and its hash is readable in the public repository. **Admin → Settings & health** shows which one is in use.
3. **Alert emails.** **Admin → Settings & health**: add at least one **alert email**. Safety reports and serious safety-scan flags are emailed there. Until one is set, nobody is notified.
4. **More admins.** On `/admin/login`, **Create an admin account** takes a name, an email and the admin password, then a code sent to that email, and opens the console as that person, so the activity log shows who did what. An email that already belongs to a tutor, parent or student is refused. The Admin role can also be given under **Admin → Settings**. Changing ADMIN_PASSWORD locks everyone out of the console but doesn’t remove anyone’s Admin role: when someone leaves the team, change their role in Settings too.

**The migrations.** `20261214000100_admin_live.sql` (live updates) and `20261215000100_admin_gate_outreach.sql` (password throttle, form sign-ups, outreach email) must both be applied for the console to sign in.

**Live updates.** The console updates the moment the database changes. The database sends a tiny ping (just the table name) on a private Realtime channel, `admin:live`, that only a signed-in admin can join, and the open page re-reads its data. If the connection drops, the status in the top right says so and the page re-reads every 30 seconds until it's back. Nothing to configure; it uses the project's built-in Realtime.

Partner reviewers (who verify volunteer hours) are regular accounts. Ask them to sign up, then enter their email under **Admin → Settings → Partner reviewers**. Reviewers don't need two-factor. They can only see and verify hours.

---

## 5. Scheduled jobs (email every 2 minutes, safety scan hourly)

Emails from user actions go out immediately. Reminder emails and retries are queued every 15 minutes by the database. Vercel's free plan only runs cron **once a day**, so Supabase calls the app instead:

| Job | Schedule | Calls |
|---|---|---|
| `tfac-maintenance` | every 15 min | database only: expires requests, queues reminders (a waiting student's or tutor's parent hears every other day from day 1, 7 times at most; the student or tutor is told to go and ask them after 1 and 5 hours, daily for a week, then every other day until day 13), deletes student accounts not approved in 14 days |
| `tfac-program-jobs` | every 15 min | database only: deletes parent invitations older than 14 days, queues the Sunday parent summary (from 4 PM ET) |
| `tfac-email-drain` | every 2 min | `/api/cron/email` |
| `tfac-safety-scan` | hourly | `/api/cron/safety` |

Migration `20260927000400_scheduled_jobs.sql` enables `pg_net` and schedules the two HTTP jobs. They read two Vault secrets and do nothing until both exist. **These are already set on the production project.** For a new project, run this in the SQL Editor:

```sql
select vault.create_secret('https://YOUR-URL', 'tfac_site_url');            -- no trailing slash
select vault.create_secret('SAME-VALUE-AS-SUPABASE_CRON_SECRET', 'tfac_cron_secret');
```

To change the URL (for example after adding a custom domain):

```sql
select vault.update_secret(id, 'https://new-domain.org') from vault.secrets where name = 'tfac_site_url';
```

To rotate the secret, update `tfac_cron_secret` the same way, set the same value in Vercel as `SUPABASE_CRON_SECRET`, and redeploy.

**Admin → Settings & health** shows each job's last run, and whether any messages are waiting to be scanned. Vercel's daily crons in `vercel.json` stay on as a backup.

---

## 6. Set the current cause

**Admin → Settings → Partner & cause**. DOC NC is pre-filled but marked **not confirmed**, with no donation link. Only add a donation URL the nonprofit gives you, and only tick “Partnership confirmed” once they’ve formally agreed.

---

## 7. Verify it works

- Run `supabase/tests/e2e_program_test.sql` in the SQL Editor. Expected output: `ERROR: ALL TESTS PASSED (rolled back): ...` (it deliberately errors to roll back all test data).
- Sign up a test tutor and family with real inboxes you control, and walk one lesson through request → accept → log → confirm → verify.
- Run `supabase/tests/v2_program_test.sql` and `supabase/tests/v3_program_test.sql` the same way (v3: admin role, parent-first sign-up, the student's note and invitation page, email-verified consent, tutor parent approval, Meet gating, weekly lessons, email confirmations, waitlist, hour verification links, push).
- On the sign-up page choose **student** with a parent email you control: the student can't make an account, and the parent gets an invitation. Open the invitation page from that email, sign up as the parent, add the student and sign consent: tutor matches and lesson requests unlock straight away.
- Sign up a test tutor with a parent email you control and approve from the emailed parent link, then approve the tutor in **Admin → People**.
- **Admin → Emails** should show everything as `sent`. **Admin → Settings & health** should be all green.

## Plan limits worth knowing
- **Supabase Free** pauses a project after 7 days without activity and has no backups. Before real families rely on it, move to **Pro ($25/mo)** — you get daily backups and no pausing.
- **Vercel Hobby** is for non-commercial use; a free volunteer program fits, but confirm against Vercel’s current terms.
