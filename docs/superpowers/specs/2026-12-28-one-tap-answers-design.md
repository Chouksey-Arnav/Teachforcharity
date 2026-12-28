# One tap to the exact question

Goal: whatever tells someone about a lesson (email, phone notification, alert, chat) opens that exact lesson, with a clear
Confirm or Decline. As little navigation as possible, for busy parents above all.

## Approaches considered

1. **Confirm straight from the email link.** Rejected: email scanners open links, and would book lessons nobody agreed to.
2. **Point everything at the lesson page, sign-in needed.** Simple, but a signed-out parent meets a login first, and the
   parent of a student with their own account has no login at all.
3. **One question per page, from a signed link in email and by lesson id inside the app (chosen, approved by the owner).**

## What people see

- `/lesson/<token>` (email, no sign-in): "Confirm this lesson?", who, what, when, **Confirm** / **Decline**. Opening it changes
  nothing. After an answer the same page says Booked or Declined; old links say what happened.
- `/dashboard/lessons/<id>` (alerts, notifications, chat): the same question, plus "Suggest another time".
- Chat: lesson lines are links, and the bar on top always shows a waiting question before a booked lesson.
- Moves ("Move this lesson?"), did it happen, logging, and tutor requests open their exact question too.

## Rules

- A link answers for one side of one lesson, for 14 days (requests themselves close after 48 hours at most).
- An answer names the time it was given for. If the time changed, nothing is booked and the new time is shown.
- One answer covers every week of a weekly request, and the page says so.
- A student with their own account: the parent gets the same emails and buttons, and the first answer counts. The other
  one is told. A parent's link can never do more than the student's own account can.

## Left out

Suggesting a time without signing in; "was the tutor there?" stays the student's own answer; no changes to the menus.

## Database, in two steps

`20270101000100` (functions; before merging) and `20270101000200` (more emails to parents; after the deploy, because the old
templates would show those parents a button to a page they can't open).
