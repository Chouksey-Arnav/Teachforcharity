# Google Form sign-ups in the admin console

**Admin → Form sign-ups** lists everyone who filled out a Teach for a Cause Google
Form and lets an admin email them from the program's address (the same sender as
every other site email: `EMAIL_FROM` / `EMAIL_FROM_NAME` on Vercel). Every email
carries a one-click unsubscribe link, and people who unsubscribe are never emailed
again, even if they are imported again later.

There are two ways to get people in. Use either or both.

## 1. Import (works today, nothing to set up)

1. Open the form in Google Forms, go to **Responses**, and click **View in Sheets**.
2. Either choose **File → Download → Comma-separated values (.csv)**, or select the
   whole sheet and copy it.
3. In **Admin → Form sign-ups → Import Google Form responses**, choose the file or paste.
   Give the form a name (for example "Spring 2027 student sign-up") so you can email
   just that form's people later.
4. Check the preview (which column holds the email, which holds the name), then import.

The first row must be the questions. The email column is found automatically: Google's
own "Email Address" column first, then a question that mentions a parent's or contact
email, then any column that holds email addresses. Other answers are kept with each
person (up to 40 questions, 500 characters each). Importing the same sheet again only
adds new people and fills in blanks; it never creates duplicates.

## 2. Automatic (optional): new answers arrive within a minute

1. Make a random secret of at least 24 characters (for example, run
   `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`).
2. On Vercel, add it as `FORMS_WEBHOOK_SECRET` (Production) and redeploy.
3. In the Google Form, open **⋮ → Apps Script**, paste the script below, and replace
   the two values at the top.
4. In Apps Script, open **Triggers** (the clock icon), **Add Trigger**: function
   `onFormSubmit`, event source **From form**, event type **On form submit**. Save and
   allow the permissions it asks for (it only reads this form's answers and calls your site).

```js
const SITE = "https://YOUR-SITE"; // no trailing slash
const SECRET = "PASTE THE SAME SECRET AS FORMS_WEBHOOK_SECRET";

function onFormSubmit(e) {
  const r = e.response;
  const answers = {};
  let email = r.getRespondentEmail() || "";
  let name = "";
  r.getItemResponses().forEach((ir) => {
    const q = ir.getItem().getTitle();
    const a = ir.getResponse();
    const v = Array.isArray(a) ? a.join(", ") : String(a);
    if (!email && /e-?mail/i.test(q)) email = v;
    else if (!name && /\bname\b/i.test(q)) name = v;
    else answers[q] = v;
  });
  UrlFetchApp.fetch(SITE + "/api/forms/google", {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + SECRET },
    payload: JSON.stringify({
      email,
      name,
      form: FormApp.getActiveForm().getTitle(),
      submitted_at: r.getTimestamp().toISOString(),
      answers,
    }),
    muteHttpExceptions: true,
  });
}
```

The site answers 401 without the right secret and never sends email from this
endpoint; it only adds or updates the person in the list.

## Writing and sending

In **Write an email**, choose who gets it (everyone, people never emailed, one
form, or one person), write a subject and a plain message, and look at the
preview. **Send a test to myself** sends a copy marked [Test] only to the admin
account's own inbox. **Review and send** shows exactly how many people it will
reach; **Send now** sends it. If the list changed in between, nothing is sent.

The email looks like a normal email from the program, not a site notification:
just your message, then a small line saying why they're getting it, the mailing
address (`OUTREACH_MAILING_ADDRESS`), and an unsubscribe link. It also carries
the standard one-click unsubscribe header, so Gmail and other mail apps show
their own Unsubscribe button, and replies go to `EMAIL_REPLY_TO` if set.

**Add one person** adds someone by email who signed up another way.

## Sending from the real Teach for a Cause address

Emails go out through the email settings already on Vercel (`EMAIL_PROVIDER`).
With `smtp` and a Gmail account, a message is genuinely sent by that Gmail
account, so it shows as from that address and passes Gmail's own checks.

- `SMTP_USER` is the Gmail account that signs in; `SMTP_PASS` is a Google App
  Password for it (Google Account, Security, 2-Step Verification, App passwords).
- `EMAIL_FROM` should be the same address. If it's a different one, Gmail shows
  the `SMTP_USER` address instead, unless you add `EMAIL_FROM` in that Gmail
  account under Settings, Accounts, "Send mail as". The admin page warns you
  when the two differ.
- Gmail sends about 500 emails a day. For more, or for a custom domain like
  `hello@teachforacause.org`, switch `EMAIL_PROVIDER` to Brevo and verify the
  domain there (it gives you the DNS records to add).

## Limits that protect the mail account

- At most 2,000 people per send and 10 sends an hour per admin.
- Before sending, the console shows exactly how many people it will reach. If the
  list changed in the meantime (someone unsubscribed or signed up), nothing is sent
  and the new count is shown.
- At most 20 test copies an hour.
