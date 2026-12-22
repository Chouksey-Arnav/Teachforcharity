"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { AdminButton } from "./admin-button";
import { addFormContact, countOutreach, deleteFormContact, importFormContacts, sendOutreach, sendOutreachTest } from "@/app/actions/outreach";
import { parseFormResponses, personalize } from "@/lib/outreach/csv";
import type { ActionState } from "@/lib/errors";

/** Step 1: bring in the people who filled out a Google Form. */
export function ImportContacts() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [formName, setFormName] = useState("");
  const [res, setRes] = useState<ActionState<{ added: number; updated: number; skipped: number }>>(null);
  const [pending, start] = useTransition();
  const preview = useMemo(() => (text.trim() ? parseFormResponses(text, formName) : null), [text, formName]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Open the form’s responses sheet in Google Sheets, then either choose File, Download, Comma-separated values (.csv) and pick that file here, or
        select everything in the sheet and paste it below. The first row must be the questions. People who are already here are updated, never
        duplicated, and anyone who unsubscribed stays unsubscribed.
      </p>
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Which form is this?" htmlFor="form-name" hint="Optional. Lets you email one form’s sign-ups later." optional>
          <Input id="form-name" value={formName} onChange={(e) => setFormName(e.target.value)} maxLength={120} placeholder="e.g. Spring 2027 student sign-up" />
        </Field>
        <label className={buttonClass("secondary", "md", "cursor-pointer")}>
          <Upload className="size-4" /> Choose CSV file
          <input
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 5_000_000) return setRes({ ok: false, error: { message: "That file is too big. Import it in parts of up to 2,000 rows." } });
              setRes(null);
              setText(await f.text());
              if (!formName) setFormName(f.name.replace(/\.(csv|tsv|txt)$/i, "").replace(/\s*\(Responses\)\s*-?\s*.*$/i, "").slice(0, 120));
            }}
          />
        </label>
      </div>
      <Field label="Or paste the responses" htmlFor="responses">
        <Textarea id="responses" rows={6} value={text} onChange={(e) => (setRes(null), setText(e.target.value))} className="font-mono text-[12.5px]" placeholder={"Timestamp,Email Address,Full name,…\n12/14/2026 9:05:00,parent@example.org,Pat Lee,…"} />
      </Field>
      {preview && (
        <div className="rounded-xl border border-line bg-paper-2 px-3.5 py-2 text-[13px]">
          {preview.emailColumn ? (
            <>
              <p className="text-ink">
                <strong>{preview.rows.length}</strong> {preview.rows.length === 1 ? "person" : "people"} found. Email from “{preview.emailColumn}”
                {preview.nameColumns.length ? `, name from “${preview.nameColumns.join("” and “")}”` : ", no name column"}.
                {preview.skipped ? ` ${preview.skipped} row${preview.skipped === 1 ? "" : "s"} without a valid email will be skipped.` : ""}
                {preview.duplicates ? ` ${preview.duplicates} repeat${preview.duplicates === 1 ? "" : "s"} merged.` : ""}
              </p>
              <ul className="mt-2 space-y-0.5 text-[13px] text-muted">
                {preview.rows.slice(0, 5).map((r) => (
                  <li key={r.email} className="truncate">
                    {r.name ? `${r.name} · ` : ""}
                    {r.email}
                  </li>
                ))}
                {preview.rows.length > 5 && <li>and {preview.rows.length - 5} more</li>}
              </ul>
            </>
          ) : (
            <p className="text-clay-700">No email column found. Check that the first row holds the questions.</p>
          )}
        </div>
      )}
      {res && (res.ok ? <Notice tone="success">{res.message}</Notice> : <Notice tone="danger">{res.error.message}</Notice>)}
      <Button
        type="button"
        pending={pending}
        disabled={!preview?.rows.length}
        onClick={() =>
          start(async () => {
            const r = await importFormContacts({ text, formName });
            setRes(r);
            if (r?.ok) {
              setText("");
              router.refresh();
            }
          })
        }
      >
        Import {preview?.rows.length ? `${preview.rows.length} ${preview.rows.length === 1 ? "person" : "people"}` : ""}
      </Button>
    </div>
  );
}

type Audience = "all" | "never_emailed" | "form" | "one";

/** Step 2: write the email and send it from the program's address. */
export function ComposeOutreach({ forms, contacts, from }: { forms: string[]; contacts: { id: string; email: string; name: string | null }[]; from: string }) {
  const router = useRouter();
  const [audience, setAudience] = useState<Audience>("all");
  const [form, setForm] = useState(forms[0] ?? "");
  const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("Hi {first_name},\n\n");
  const [confirming, setConfirming] = useState<number | null>(null);
  const [res, setRes] = useState<ActionState<unknown>>(null);
  const [pending, start] = useTransition();
  const [testing, startTest] = useTransition();
  const target = { audience, form: audience === "form" ? form : undefined, contactId: audience === "one" ? contactId : undefined };
  const sample = contacts.find((c) => (audience === "one" ? c.id === contactId : true))?.name ?? "Pat Lee";
  const reset = () => (setConfirming(null), setRes(null));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Send to" htmlFor="audience">
          <Select id="audience" value={audience} onChange={(e) => (setAudience(e.target.value as Audience), reset())}>
            <option value="all">Everyone who signed up</option>
            <option value="never_emailed">Only people never emailed</option>
            <option value="form" disabled={!forms.length}>
              People from one form
            </option>
            <option value="one" disabled={!contacts.length}>
              One person
            </option>
          </Select>
        </Field>
        {audience === "form" && (
          <Field label="Form" htmlFor="form">
            <Select id="form" value={form} onChange={(e) => (setForm(e.target.value), reset())}>
              {forms.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </Select>
          </Field>
        )}
        {audience === "one" && (
          <Field label="Person" htmlFor="contact">
            <Select id="contact" value={contactId} onChange={(e) => (setContactId(e.target.value), reset())}>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name ? `${c.name} (${c.email})` : c.email}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <Field label="Subject" htmlFor="subject">
        <Input id="subject" value={subject} onChange={(e) => (setSubject(e.target.value), reset())} maxLength={150} />
      </Field>
      <Field label="Message" htmlFor="body" hint="Plain text. A blank line starts a new paragraph. {first_name} and {name} are filled in for each person. An unsubscribe link is added at the bottom.">
        <Textarea id="body" rows={9} value={body} onChange={(e) => (setBody(e.target.value), reset())} maxLength={5000} />
      </Field>
      {subject.trim() && body.trim() && (
        <div className="rounded-xl border border-line bg-white px-3.5 py-2 text-[13px]">
          <p className="text-[12.5px] text-muted">
            Preview for {sample} · from {from}
          </p>
          <p className="mt-1 font-semibold text-ink">{personalize(subject, sample)}</p>
          <p className="mt-2 whitespace-pre-line text-ink-2">{personalize(body, sample)}</p>
        </div>
      )}
      {res && (res.ok ? <Notice tone="success">{res.message}</Notice> : <Notice tone="danger">{res.error.message}</Notice>)}
      {confirming === null && (
        <Button
          type="button"
          variant="secondary"
          pending={testing}
          disabled={!subject.trim() || !body.trim()}
          onClick={() => startTest(async () => setRes(await sendOutreachTest({ subject, body })))}
        >
          Send a test to myself
        </Button>
      )}
      {confirming === null ? (
        <Button
          type="button"
          pending={pending}
          disabled={!subject.trim() || !body.trim()}
          onClick={() =>
            start(async () => {
              const r = await countOutreach(target);
              if (!r?.ok) return setRes(r);
              if (!r.data?.count) return setRes({ ok: false, error: { message: "Nobody matches that choice (people who unsubscribed are left out)." } });
              setConfirming(r.data.count);
            })
          }
        >
          Review and send
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper-2 px-4 py-3">
          <p className="text-sm text-ink">
            Send this to <strong>{confirming}</strong> {confirming === 1 ? "person" : "people"}? It can’t be unsent.
          </p>
          <Button
            type="button"
            pending={pending}
            onClick={() =>
              start(async () => {
                const r = await sendOutreach({ ...target, subject, body, expected: confirming });
                setRes(r);
                setConfirming(null);
                if (r?.ok) {
                  setSubject("");
                  setBody("Hi {first_name},\n\n");
                  router.refresh();
                }
              })
            }
          >
            Send now
          </Button>
          <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

export function RemoveContactButton({ id }: { id: string }) {
  return <AdminButton label="Remove" variant="ghost" run={() => deleteFormContact(id)} />;
}

/** Add one person by email, for someone who signed up outside the form. */
export function AddContact({ forms }: { forms: string[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [form, setForm] = useState("");
  const [res, setRes] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Email" htmlFor="add-email">
          <Input id="add-email" type="email" value={email} onChange={(e) => (setRes(null), setEmail(e.target.value))} maxLength={254} />
        </Field>
        <Field label="Name" htmlFor="add-name" optional>
          <Input id="add-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Form" htmlFor="add-form" optional>
          <Input id="add-form" list="add-form-list" value={form} onChange={(e) => setForm(e.target.value)} maxLength={120} />
          <datalist id="add-form-list">
            {forms.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </Field>
      </div>
      {res && (res.ok ? <Notice tone="success">{res.message}</Notice> : <Notice tone="danger">{res.error.message}</Notice>)}
      <Button
        type="button"
        variant="secondary"
        pending={pending}
        disabled={!email.trim()}
        onClick={() =>
          start(async () => {
            const r = await addFormContact({ email, name, form });
            setRes(r);
            if (r?.ok) {
              setEmail("");
              setName("");
              router.refresh();
            }
          })
        }
      >
        Add person
      </Button>
    </div>
  );
}
