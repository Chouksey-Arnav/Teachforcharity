"use client";
import { useId, useState, useTransition } from "react";
import { sendProgramMessage } from "@/app/actions/admin-match";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/notice";
import type { ActionState } from "@/lib/errors";
import { MESSAGE_MAX } from "@/lib/moderation";

type Choice = { value: string; label: string };

/** Write to one person or everyone. With `to` it's a reply; otherwise it asks who. */
export function CommunicationsCompose({ to, choices, initial = "" }: { to?: string; choices?: { families: Choice[]; tutors: Choice[] }; initial?: string }) {
  const id = useId();
  const [target, setTarget] = useState(to ?? initial);
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const everyone = target === "families" ? choices?.families.length : target === "tutors" ? choices?.tutors.length : null;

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
              <option value="families" disabled={!choices?.families.length}>All families ({choices?.families.length ?? 0})</option>
              <option value="tutors" disabled={!choices?.tutors.length}>All tutors ({choices?.tutors.length ?? 0})</option>
            </optgroup>
            {!!choices?.families.length && <optgroup label="Families">{choices.families.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</optgroup>}
            {!!choices?.tutors.length && <optgroup label="Tutors">{choices.tutors.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</optgroup>}
          </Select>
        </Field>
      )}
      <Field htmlFor={`${id}-body`} label={to ? "Reply" : "Message"} hint="They read it on the site and get an email saying it’s there. A tutor’s parent gets a copy.">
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
