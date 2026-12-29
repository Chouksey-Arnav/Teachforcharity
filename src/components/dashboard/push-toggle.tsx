"use client";
import { useEffect, useState, useTransition } from "react";
import { Bell, BellOff, Send } from "lucide-react";
import { isPushDevice, removePushSubscription, savePushSubscription, sendTestPush } from "@/app/actions/push";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

type State = "loading" | "unsupported" | "ios-install" | "blocked" | "off" | "on";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Rejects if the browser's push service doesn't answer (it can otherwise hang indefinitely). */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !a || (a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]));

/** This device's registration with its push service, made fresh if it belongs to an older server key. */
async function subscribe(publicKey: string, { fresh = false } = {}): Promise<PushSubscription> {
  const reg = await within(10_000, registration());
  await within(10_000, navigator.serviceWorker.ready);
  const key = keyBytes(publicKey);
  const old = await reg.pushManager.getSubscription();
  if (old && !fresh && sameKey(old.options.applicationServerKey, key)) return old;
  if (old) {
    await removePushSubscription(old.endpoint);
    await old.unsubscribe();
  }
  return within(20_000, reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
}

/** Picks up a newer service worker first, so the test runs on the version that reports back. */
async function updateWorker() {
  const reg = await registration();
  await within(8_000, reg.update()).catch(() => undefined);
  const next = reg.installing ?? reg.waiting;
  if (next) await within(5_000, new Promise<void>((done) => next.addEventListener("statechange", () => next.state === "activated" && done()))).catch(() => undefined);
}

/** Resolves when this device says it showed (or failed to show) the test, or "nothing" if it never arrived. */
function listenFor(id: string, ms = 12_000): Promise<"shown" | "refused" | "nothing"> {
  return new Promise((resolve) => {
    const finish = (r: "shown" | "refused" | "nothing") => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", onMessage);
      resolve(r);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "push-shown" && e.data.id === id) finish(e.data.shown ? "shown" : "refused");
    };
    const timer = setTimeout(() => finish("nothing"), ms);
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.startMessages();
  });
}

/** Where the computer or phone itself silences a browser, step by step. No website can see or change these. */
function deviceSteps(): string[] {
  const ua = navigator.userAgent;
  if (/iphone|ipad/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
    return ["Open Settings → Notifications → Teach for a Cause.", "Turn on Allow Notifications, and tick Banners.", "Swipe down from the top right and check that Focus (the moon) is off."];
  if (/android/i.test(ua)) return ["Open Settings → Notifications → App notifications, and allow your browser.", "Check that Do Not Disturb is off."];
  if (/mac os x|macintosh/i.test(ua))
    return [
      "Click the date and time at the top right of your screen. If the test is in that list, it arrived and your Mac just didn’t pop it up.",
      "Open System Settings → Notifications, find Teach for a Cause (or your browser) in the list, turn on Allow notifications and choose Banners or Alerts. “None” means no pop-up.",
      "In System Settings → Focus, check that Do Not Disturb is off. Sharing or recording your screen hides pop-ups too.",
    ];
  if (/windows/i.test(ua)) return ["Open Settings → System → Notifications, and turn on your browser.", "Check that Do not disturb is off."];
  return ["Check your computer’s notification settings for this browser.", "Check that Do Not Disturb is off."];
}

/** Time to look away from this page before the second test: some computers hold a banner back for the window in front. */
const LOOK_AWAY_MS = 8_000;

/**
 * "Notify me on this device": lesson and message alerts as phone/desktop
 * notifications. `compact` is the one-line version on Home.
 */
export function PushToggle({ publicKey, compact = false }: { publicKey: string; compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // After a test this device says it handled: "ask" if they saw it, "missed" for the steps when they didn't.
  // Only the person can tell: a browser reports success even when the computer keeps the pop-up to itself.
  const [seen, setSeen] = useState<"ask" | "missed" | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      setState(sub && (await isPushDevice(sub.endpoint)) ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = () =>
    start(async () => {
      setMsg(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "blocked" : "off");
          return;
        }
        const sub = await subscribe(publicKey);
        const r = await savePushSubscription({ subscription: sub.toJSON() });
        if (!r?.ok) {
          await sub.unsubscribe();
          setMsg({ ok: false, text: r?.error.message ?? "Something went wrong." });
          return;
        }
        setState("on");
        setMsg({ ok: true, text: r.message ?? "Notifications are on." });
      } catch {
        setMsg({ ok: false, text: "We couldn’t turn on notifications in this browser. In a private window, try a regular one. You’ll still get every alert by email." });
      }
    });

  const turnOff = () =>
    start(async () => {
      setMsg(null);
      setSeen(null);
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe().catch(() => undefined);
      }
      setState("off");
      setMsg({ ok: true, text: "Notifications are off for this device." });
    });

  // "Sent" only means the push service took it, and "shown" only that the browser handed it over. The person has the last word.
  const test = ({ lookAway = false } = {}) => {
    // Outside the transition, so the last result clears right away instead of standing in for this one.
    setMsg(null);
    setSeen(null);
    setWaiting(lookAway);
    start(async () => {
      try {
        await updateWorker();
        if (lookAway) await new Promise((done) => setTimeout(done, LOOK_AWAY_MS));
        setWaiting(false);
        for (const lastTry of [false, true]) {
          const sub = lastTry ? await subscribe(publicKey, { fresh: true }) : await subscribe(publicKey);
          if (lastTry) {
            const saved = await savePushSubscription({ subscription: sub.toJSON() });
            if (!saved?.ok) throw new Error("not saved");
          }
          const id = crypto.randomUUID();
          const heard = listenFor(id);
          const r = await sendTestPush({ endpoint: sub.endpoint, id });
          if (r && !r.ok && r.error.code !== "GONE") return setMsg({ ok: false, text: r.error.message });
          const result = r?.ok ? await heard : "nothing";
          if (result === "shown") return setSeen("ask");
          if (result === "refused") return setSeen("missed");
          // Nothing came: register this device afresh and try once more.
        }
        setMsg({ ok: false, text: "The test was sent but never reached this device. Check your internet connection (a VPN or school network can block notifications) and try again. You’ll still get every alert by email." });
      } catch {
        setState("off");
        setMsg({ ok: false, text: "This device’s registration had stopped working, so we cleared it. Turn notifications on again to finish." });
      }
    });
  };

  if (state === "loading") return <p className={cn("text-sm text-muted", !compact && "mt-5")}>Checking this device…</p>;

  return (
    <div className={cn("space-y-3", !compact && "mt-5")}>
      {state === "ios-install" && (
        <p className="text-sm text-ink-2">
          On iPhone and iPad, first add this site to your Home Screen: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Open it from there and come back to this page.
        </p>
      )}
      {state === "unsupported" && <p className="text-sm text-ink-2">This browser can’t show notifications. You’ll still get every alert by email.</p>}
      {state === "blocked" && (
        <p className="text-sm text-ink-2">Notifications are blocked for this site. Allow them in your browser’s site settings, then reload this page.</p>
      )}
      {state === "off" && (
        <Button size={compact ? "sm" : "md"} pending={pending} onClick={turnOn}>
          <Bell className="size-4" /> Turn on notifications
        </Button>
      )}
      {state === "on" && (
        <div className="flex flex-wrap gap-2">
          <Button size={compact ? "sm" : "md"} variant="secondary" pending={pending} onClick={() => test()}>
            <Send className="size-4" /> {pending ? "Checking this device…" : "Send a test"}
          </Button>
          {!compact && (
            <Button variant="ghost" disabled={pending} onClick={turnOff}>
              <BellOff className="size-4" /> Turn off on this device
            </Button>
          )}
        </div>
      )}
      {waiting && (
        <p role="status" className="text-sm font-semibold text-ink">
          Click on another app or your desktop now. The test arrives in a few seconds, at the top right on a Mac.
        </p>
      )}
      {seen === "ask" && (
        <div role="status" className="animate-fade rounded-xl bg-paper-2/60 px-3.5 py-3">
          <p className="text-sm font-semibold">The test reached this device. Did you see it pop up?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { setSeen(null); setMsg({ ok: true, text: "Great, notifications work on this device." }); }}>
              Yes, I saw it
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setSeen("missed")}>
              No, nothing showed
            </Button>
          </div>
        </div>
      )}
      {seen === "missed" && (
        <div role="status" className="animate-fade rounded-xl bg-paper-2/60 px-3.5 py-3 text-sm text-ink-2">
          <p className="font-semibold text-ink">It arrived, but your device is hiding it. Only you can change that:</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            {deviceSteps().map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
          <Button size="sm" className="mt-3" pending={pending} onClick={() => test({ lookAway: true })}>
            <Send className="size-4" /> Test again in a few seconds
          </Button>
          <p className="mt-1.5 text-[13px] text-muted">Switch to another app after you tap it: some computers don’t pop up alerts for the page you’re looking at.</p>
        </div>
      )}
      {msg && (
        <p role="status" className={msg.ok ? "text-sm text-pine-800" : "text-sm text-clay-700"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

/** Home's notifications row. Renders nothing when the server has no push keys. */
export function PushCard({ publicKey }: { publicKey?: string }) {
  if (!publicKey) return null;
  return (
    <section aria-labelledby="home-push" className="mb-10 flex flex-col gap-3 rounded-2xl border border-line bg-card p-5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 sm:max-w-sm">
        <h2 id="home-push" className="flex items-center gap-2 text-[15px] font-semibold">
          <Bell className="size-4" aria-hidden /> Notifications on this device
        </h2>
        <p className="mt-1 text-sm text-muted">Lesson requests, bookings and reminders as they happen, and a nudge when messages are waiting.</p>
      </div>
      <div className="min-w-0 sm:max-w-md">
        <PushToggle publicKey={publicKey} compact />
      </div>
    </section>
  );
}
