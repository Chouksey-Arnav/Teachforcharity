# Easy sign-up for everyone

Goal: students, parents and tutors each get in with as few questions as possible, and every legal and safety rule still holds.

## The rule we can't bend

COPPA: a child under 13 can't give consent. So a student *can* register themselves, but until a parent approves we hold only
what the law allows us to hold (first name, the child's email, the parent's name and email), the account is locked, and it is
deleted after 14 days without approval.

## Approaches considered

1. **Student signs up, account fully open.** Rejected: unlawful for under-13s, and it lets strangers' children be messaged.
2. **Student only invites a parent (today).** Lawful, but the student leaves with nothing and the parent does all the work.
3. **Student registers, parent approves with one tap (chosen).** The student does the typing; the parent reads six lines and taps once.

## What each person does

| Who | Before they're in | Later, optional or when needed |
|---|---|---|
| Student | first name, own email, parent's name and email, one "I agree", emailed code. After approval: grade and instrument | goals, music, free times, one question at a time |
| Student's parent | opens the email, reads six points, taps once | phone number, withdraw, delete |
| Parent signing up directly | name, email, "I agree", code; child's name and grade; instrument; one tap to sign | phone, better-match questions |
| Tutor | name, email, "I agree", code; grade and school; instruments; agreement and a parent's email | free times, Meet link (both needed before families see them), teaching style |

- No password at sign-up. Sign in with an emailed code, or a password if one was set. The answer never reveals whether an account exists.
- Public header for signed-out visitors: Register as a student / parent / tutor.
- Approval is always a button press (POST), never a page load, because mail scanners open links.
- Every approval stores the wording version, time, browser and the name shown.
- Consent wording (six points) is unchanged, so `consent_version` stays and nobody has to re-sign. Terms and Privacy become v4.

## Matching

Everything unanswered stays neutral. After sign-up, Home asks one optional question at a time. Ranking also learns from what a
student does: tutors similar to the ones they completed lessons with move up *within* a tier. The shown score doesn't change, so
students and tutors still see the same number.

## Known limits

Email approval proves control of an inbox, not parenthood. A child with a second address could approve themselves. The
confirming email, the account check on tutors, message monitoring and parents' access reduce the harm; they don't remove it.
A lawyer should confirm "email plus" is enough here, because tutors can see a student's first name and message them.
