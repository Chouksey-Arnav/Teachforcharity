"use client";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import { ArrowLeftRight } from "lucide-react";
import { switchToAdmin, switchToTutor } from "@/app/actions/switch";
import { Spinner } from "@/components/ui/button";
import { Submit } from "@/components/ui/submit";
import { cn } from "@/lib/cn";

type Side = "tutor" | "admin";
const NAME = { tutor: "Tutor", admin: "Admin" } as const;
const ACTION = { tutor: switchToTutor, admin: switchToAdmin } as const;
const ADD_TUTOR = "/login?add=tutor";
const ADD_HINT = "Sign in to your tutor account once, then switch with one tap";

const segment = "flex h-8 w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-medium max-lg:h-10 max-lg:text-sm";
const other = cn(segment, "text-muted transition hover:bg-paper-2 hover:text-ink disabled:opacity-70");

function OtherSide({ side }: { side: Side }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-label={`Switch to ${NAME[side]}`} className={other}>
      {pending && <Spinner className="size-3.5" />}
      {NAME[side]}
    </button>
  );
}

/**
 * Tutor | Admin, for the one person who is both: the side you're on is filled
 * in, tapping the other takes you there. Only the console shows it: the tutor
 * dashboard never mentions the console (the way back is the footer line). In
 * the console, `linked` is false until they've signed in to their tutor account once.
 */
export function AccountSwitch({ here, linked = true, className }: { here: Side; linked?: boolean; className?: string }) {
  const cell = (side: Side) =>
    side === here ? (
      <span aria-current="true" className={cn(segment, "bg-ink text-white")}>
        {NAME[side]}
      </span>
    ) : linked ? (
      <form action={ACTION[side]}>
        <OtherSide side={side} />
      </form>
    ) : (
      <Link href={ADD_TUTOR} title={ADD_HINT} aria-label="Add your tutor account" className={other}>
        {NAME[side]}
      </Link>
    );
  return (
    <div role="group" aria-label="Switch between your tutor and admin accounts" className={cn("grid grid-cols-2 gap-0.5 rounded-full border border-line bg-white p-0.5", className)}>
      {cell("tutor")}
      {cell("admin")}
    </div>
  );
}

function QuickButton({ to }: { to: Side }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-label={`Switch to ${NAME[to]}`}
      className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-line bg-white px-2.5 text-xs font-semibold text-ink hover:bg-paper-2 disabled:opacity-70"
    >
      {pending ? <Spinner className="size-3.5" /> : <ArrowLeftRight className="size-3.5" aria-hidden />}
      {NAME[to]}
    </button>
  );
}

/** The same switch for the phone header, so it never takes opening a menu. */
export function QuickSwitch({ to }: { to: Side }) {
  return (
    <form action={ACTION[to]} className="shrink-0">
      <QuickButton to={to} />
    </form>
  );
}

/** One big button, for a page that belongs to the other account. */
export function SwitchAndOpen({ to, next, children }: { to: Side; next: string; children: React.ReactNode }) {
  return (
    <form action={ACTION[to]}>
      <input type="hidden" name="next" value={next} />
      <Submit className="w-full" size="lg" pendingText="Switching…">
        {children}
      </Submit>
    </form>
  );
}
