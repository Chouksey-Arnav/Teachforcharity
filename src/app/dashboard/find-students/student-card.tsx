"use client";
import { useState, useTransition } from "react";
import { Clock3, Send } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { goalLabel, interestLabel, LEVEL_INFO, type Level } from "@/lib/constants";
import { requestStudent } from "@/app/actions/requests";
import { messageViolation } from "@/lib/moderation";

/** Where this tutor stands with a student. */
export type RequestState = "open" | "waiting" | "declined" | "yours";

export interface StudentCardData {
  id: string;
  firstName: string;
  grade: number;
  county: string | null;
  subjects: { subjectId: string; name: string; level: Level }[];
  goals: string[];
  interests: string[];
  hasTutor: boolean;
  state: RequestState;
  /** The student's instruments that are on this tutor's profile too. */
  teachable: { subjectId: string; name: string }[];
}

export function StudentCard({ s, blocked }: { s: StudentCardData; blocked: boolean }) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState(s.teachable[0]?.subjectId ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = () => {
    const bad = note.trim() ? messageViolation(note) : null;
    if (bad) return setError(`Your note can’t include ${bad}.`);
    start(async () => {
      setError(null);
      // On success the page refreshes and the card shows "waiting for an answer".
      const r = await requestStudent({ studentId: s.id, subjectId: subject, note });
      if (r && !r.ok) setError(r.error.message);
      else setOpen(false);
    });
  };

  return (
    <article className="flex flex-col rounded-2xl border border-line bg-card p-5 shadow-card">
      <div className="flex items-start gap-4">
        <Avatar name={s.firstName} size={48} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold">{s.firstName}</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            {s.grade}th grade{s.county ? ` · ${s.county} County` : ""} · {s.hasTutor ? "has a tutor" : "no tutor yet"}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {s.subjects.map((x) => (
              <Badge key={x.subjectId}>
                {x.name} · {LEVEL_INFO[x.level]?.label ?? x.level}
              </Badge>
            ))}
          </div>
        </div>
      </div>
      {(s.goals.length > 0 || s.interests.length > 0) && (
        <p className="mt-3 text-[13px] leading-snug text-muted">
          {s.goals.length > 0 && <>Wants: {s.goals.map((g) => goalLabel(g).toLowerCase()).join(", ")}. </>}
          {s.interests.length > 0 && <>Likes: {s.interests.map((i) => interestLabel(i).toLowerCase()).join(", ")}.</>}
        </p>
      )}

      <div className="mt-auto pt-4">
        {s.state === "yours" ? (
          <LinkButton href={`/dashboard/my-students/${s.id}`} size="sm" variant="secondary">
            Your student: open
          </LinkButton>
        ) : s.state === "waiting" ? (
          <p role="status" className="flex items-center gap-2 text-[13.5px] font-medium text-ink-2">
            <Clock3 className="size-4 shrink-0" aria-hidden /> Requested. We emailed their link, and you’ll hear as soon as they say yes.
          </p>
        ) : s.state === "declined" ? (
          <p className="text-[13.5px] text-muted">{s.firstName} said not right now.</p>
        ) : !s.teachable.length ? (
          <p className="text-[13.5px] text-muted">Plays an instrument that isn’t on your profile.</p>
        ) : open ? (
          <form
            noValidate
            className="animate-fade space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {s.teachable.length > 1 && (
              <Select aria-label="Instrument" value={subject} onChange={(e) => setSubject(e.target.value)}>
                {s.teachable.map((o) => (
                  <option key={o.subjectId} value={o.subjectId}>
                    {o.name}
                  </option>
                ))}
              </Select>
            )}
            <Textarea aria-label={`Note to ${s.firstName}`} placeholder="Optional: say hi. No contact info." value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} className="min-h-16" />
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="flex gap-2">
              <Button type="submit" size="sm" pending={pending}>
                <Send className="size-4" /> Send request
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button size="sm" disabled={blocked} onClick={() => setOpen(true)}>
            Request {s.firstName}
          </Button>
        )}
      </div>
    </article>
  );
}
