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

## Limits that protect the mail account

- At most 2,000 people per send and 10 sends an hour per admin.
- Before sending, the console shows exactly how many people it will reach. If the
  list changed in the meantime (someone unsubscribed or signed up), nothing is sent
  and the new count is shown.
- Gmail SMTP sends about 500 emails a day. For more, switch `EMAIL_PROVIDER` to Brevo
  with a verified domain (SETUP.md).
