"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient, createRealtimeClient } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

/**
 * Keeps the admin console in step with the database.
 *
 * The database broadcasts a tiny ping on the private channel "admin:live"
 * whenever one of the program's tables changes (migration
 * 20261214000100_admin_live.sql). The ping only says which table changed, never
 * what's in it. On a ping this re-reads the current page as the signed-in
 * admin, so row-level security still decides what the console shows.
 *
 * Only an admin session can join the channel; the database checks
 * that when the browser joins. If the connection drops, the console falls back
 * to re-reading every 30 seconds until it's back.
 */

export type LiveEvent = { id: string; table: string; op: string; at: number };
type LiveState = { status: "connecting" | "live" | "offline"; events: LiveEvent[]; lastByTable: Record<string, number> };

const LiveContext = createContext<LiveState>({ status: "connecting", events: [], lastByTable: {} });
export const useAdminLive = () => useContext(LiveContext);

const FALLBACK_POLL_MS = 30_000;
const BACKSTOP_POLL_MS = 120_000; // jobs that change nothing in a watched table (health checks) still show up
const DEBOUNCE_MS = 700;
const MAX_EVENTS = 40;

export function AdminLiveProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<LiveState["status"]>("connecting");
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [lastByTable, setLastByTable] = useState<Record<string, number>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => router.refresh(), DEBOUNCE_MS);
  }, [router]);

  useEffect(() => {
    let closed = false;
    let channel: RealtimeChannel | null = null;
    let wasDown = false;

    void createRealtimeClient().then((supabase) => {
      if (closed) return;
      channel = supabase
        .channel("admin:live", { config: { private: true } })
        .on("broadcast", { event: "change" }, ({ payload }) => {
          const p = (payload ?? {}) as { table?: unknown; op?: unknown; id?: unknown };
          const table = typeof p.table === "string" ? p.table : "unknown";
          const op = typeof p.op === "string" ? p.op : "change";
          const at = Date.now();
          setEvents((prev) => [{ id: typeof p.id === "string" ? p.id : `${table}-${at}`, table, op, at }, ...prev].slice(0, MAX_EVENTS));
          setLastByTable((prev) => ({ ...prev, [table]: at }));
          refresh();
        })
        .subscribe((s) => {
          if (closed) return;
          if (s === "SUBSCRIBED") {
            setStatus("live");
            if (wasDown) refresh(); // catch anything missed while disconnected
            wasDown = false;
          } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
            setStatus("offline");
            wasDown = true;
          }
        });
    });

    return () => {
      closed = true;
      if (timer.current) clearTimeout(timer.current);
      if (channel) void createClient().removeChannel(channel);
    };
  }, [refresh]);

  // Polling: frequent while the live channel is down, rare as a backstop while it's up.
  useEffect(() => {
    const every = status === "live" ? BACKSTOP_POLL_MS : FALLBACK_POLL_MS;
    const tick = () => document.visibilityState === "visible" && router.refresh();
    const id = setInterval(tick, every);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [status, router]);

  return <LiveContext.Provider value={{ status, events, lastByTable }}>{children}</LiveContext.Provider>;
}

/** Top-right status: "Live" with a green dot, or the fallback state. Click to re-read now. */
export function LiveStatus() {
  const router = useRouter();
  const { status, events } = useAdminLive();
  const [pending, start] = useTransition();
  const now = useNow(5000);
  const last = events[0]?.at;
  const label = pending
    ? "Refreshing…"
    : status === "live"
      ? last && now - last < 60_000
        ? `Live · last change ${ago(now - last)}`
        : "Live"
      : status === "connecting"
        ? "Connecting…"
        : "Reconnecting · checking every 30s";

  return (
    <button
      type="button"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      className="flex items-center gap-1.5 rounded-full px-2 py-1 text-[11.5px] text-muted transition hover:bg-paper-2 hover:text-ink disabled:opacity-70"
      title={status === "live" ? "Connected to the database. Pages update the moment something changes. Click to re-read now." : "Not connected live right now. Click to re-read now."}
    >
      {pending ? (
        <RotateCw className="size-3.5 animate-spin" />
      ) : (
        <span className={cn("inline-flex size-2 rounded-full", status === "live" ? "bg-pine-600" : status === "connecting" ? "bg-brass-500" : "bg-clay-700")} />
      )}
      <span aria-live="polite">{label}</span>
    </button>
  );
}

/** What each table means to an admin. Tables not listed show their raw name. */
export const TABLE_LABEL: Record<string, string> = {
  profiles: "Accounts",
  tutor_profiles: "Tutor profiles",
  tutor_subjects: "Tutor instruments",
  tutor_verifications: "Account checks",
  tutor_guardian_links: "Tutor parent approvals",
  tutor_offers: "Tutor offers",
  students: "Students",
  student_subjects: "Student instruments",
  guardians: "Parents",
  consents: "Parent consents",
  parent_invites: "Parent invitations",
  teacherships: "Pairings",
  sessions: "Lessons",
  session_events: "Lesson history",
  lesson_series: "Weekly lessons",
  assignments: "Practice tasks",
  practice_checks: "Practice ticks",
  threads: "Conversations",
  messages: "Messages",
  message_blocks: "Blocked messages",
  moderation_flags: "Safety flags",
  incidents: "Reports",
  contact_messages: "Contact form",
  instrument_waitlist: "Waitlist",
  interest_signups: "Interest sign-ups",
  email_outbox: "Emails",
  audit_log: "Activity log",
  partners: "Partners",
  subjects: "Instruments",
  app_settings: "Settings",
  admin_communication_threads: "Staff conversations",
  admin_communication_messages: "Staff messages",
  form_contacts: "Form sign-ups",
  outreach_campaigns: "Emails to form sign-ups",
};

const OP_LABEL: Record<string, string> = { insert: "added", update: "changed", delete: "removed", truncate: "cleared" };

/** A running list of changes as the database reports them, newest first. */
export function LiveFeed() {
  const { status, events } = useAdminLive();
  const now = useNow(5000);
  if (!events.length) {
    return (
      <p className="p-4 text-sm text-muted">
        {status === "live" ? "Connected. Changes will appear here the moment they happen." : status === "connecting" ? "Connecting to the database…" : "Not connected live. Pages still re-read every 30 seconds."}
      </p>
    );
  }
  return (
    <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
      {events.map((e) => (
        <li key={e.id} className="flex animate-fade items-center justify-between gap-3 px-4 py-2 text-sm">
          <span className="min-w-0 truncate">
            <span className="font-medium">{TABLE_LABEL[e.table] ?? e.table}</span> <span className="text-muted">{OP_LABEL[e.op] ?? e.op}</span>
          </span>
          <span className="shrink-0 text-[12px] tabular-nums text-faint">{ago(now - e.at)}</span>
        </li>
      ))}
    </ul>
  );
}

/** One tile per table: how many rows the database holds now, lit up briefly when it changes. */
export function TableTiles({ tiles }: { tiles: { table: string; count: number | null; href?: string }[] }) {
  const { lastByTable } = useAdminLive();
  const now = useNow(1000);
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {tiles.map((t) => {
        const changed = lastByTable[t.table];
        const fresh = changed !== undefined && now - changed < 8000;
        const body = (
          <div className={cn("h-full rounded-2xl border px-3.5 py-3 transition-colors duration-700", fresh ? "border-ink/25 bg-paper-2" : "border-line bg-paper")}>
            <p className="text-[12.5px] font-medium text-muted">{TABLE_LABEL[t.table] ?? t.table}</p>
            <p className="mt-1.5 font-serif text-[24px] font-[560] leading-none tabular-nums text-ink">{t.count === null ? "—" : t.count.toLocaleString()}</p>
            <p className="mt-1 text-[11.5px] text-muted">{changed !== undefined ? `changed ${ago(now - changed)}` : t.count === null ? "read through the console pages" : " "}</p>
          </div>
        );
        return (
          <li key={t.table}>
            {t.href ? (
              <a href={t.href} className="block transition-transform hover:-translate-y-px">
                {body}
              </a>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

/** "just now", "12s ago", "3m ago", "2h ago". */
function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}
