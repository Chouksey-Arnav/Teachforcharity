"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";

/** A notification that arrived while the site is open, on the page itself: computers often don't pop up alerts for the window in front. */
export function PushBanner() {
  const [note, setNote] = useState<{ title: string; body: string; url: string } | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== "push") return;
      const { title, body, url } = e.data;
      if (typeof title === "string" && typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) setNote({ title, body: typeof body === "string" ? body : "", url });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.startMessages();
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  return (
    // Always there, so screen readers announce what lands in it.
    <div role="status" className="pointer-events-none fixed inset-x-3 top-16 z-50 flex justify-center sm:left-auto sm:right-5 lg:top-5 print:hidden">
      {note && (
        <div className="pointer-events-auto flex w-full max-w-sm animate-rise items-start gap-3 rounded-2xl border border-line bg-card p-4 shadow-pop">
          <Bell className="mt-0.5 size-4 shrink-0 text-pine-700" aria-hidden />
          <Link href={note.url} onClick={() => setNote(null)} className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{note.title}</span>
            {note.body && <span className="mt-0.5 block text-[13px] text-muted">{note.body}</span>}
          </Link>
          <button type="button" onClick={() => setNote(null)} aria-label="Dismiss" className="-m-1 rounded-full p-1 text-muted hover:bg-paper-2">
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
