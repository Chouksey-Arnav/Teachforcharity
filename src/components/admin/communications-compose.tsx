"use client";
import { useId, useState, useTransition } from "react";
import { sendProgramMessage } from "@/app/actions/admin-match";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/notice";
import type { ActionState } from "@/lib/errors";
import { MESSAGE_MAX } from "@/lib/moderation";

type Choice = { value: string; label: string };

type Props =
  | { to: string; /** A parent without an account. */ email: boolean; tutor: boolean; groups?: undefined; families?: undefined; tutors?: undefined; initial?: undefined }
  | { to?: undefined; email?: undefined; tutor?: undefined; groups: { label: string; options: Choice[] }[]; families: number; tutors: number; initial?: string };

/** Write to one person or everyone. With `to` it's a reply; otherwise it asks who. */
export function CommunicationsCompose({ to, email, tutor, groups = [], families = 0, tutors = 0, initial = "" }: Props) {
  const id = useId();
  const [target, setTarget] = useState(to ?? initial);
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const everyone = target === "families" ? families : target === "tutors" ? tutors : null;
  const byEmail = email ?? /^(tutor|student)_parent:/.test(target);
  const toTutor = tutor ?? /^tutors?(:|$)/.test(target);
  const hint = byEmail
    ? "They have no account, so we email them this message. Their child doesn’t see it. The email links to the contact page, so an answer lands in Contact form inbox."
    : `They read it on the site and get an email saying it’s there.${toTutor ? " A tutor’s parent gets a copy." : ""}`;

  function send() {
    start(async () => {
      const r = await sendProgramMessage({ to: target, body });
      setState(r);
      setConfirming(false);
      if (r?.ok) setBody("");
    });
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setState(null);
        if (everyone != null && !confirming) setConfirming(true);
        else send();
      }}
    >
      {!to && (
        <Field htmlFor={`${id}-to`} label="To">
          <Select id={`${id}-to`} value={target} required disabled={pending} onChange={(e) => { setTarget(e.target.value); setConfirming(false); }}>
            <option value="">Choose who to message</option>
            <optgroup label="Everyone">
              <option value="families" disabled={!families}>All families ({families})</option>
              <option value="tutors" disabled={!tutors}>All tutors ({tutors})</option>
            </optgroup>
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.options.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </optgroup>
            ))}
          </Select>
        </Field>
      )}
      <Field htmlFor={`${id}-body`} label={to ? "Reply" : "Message"} hint={hint}>
        <Textarea id={`${id}-body`} value={body} onChange={(e) => { setBody(e.target.value); setConfirming(false); }} disabled={pending} required maxLength={MESSAGE_MAX} rows={4} />
      </Field>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" pending={pending} disabled={!body.trim() || !target}>
          {confirming ? `Yes, send to all ${everyone}` : "Send"}
        </Button>
        {confirming && (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
