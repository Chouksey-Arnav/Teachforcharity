"use client";
import { useEffect, useRef } from "react";
import { newPageToken } from "@/app/actions/auth";
import { PAGE_TOKEN, RENEW_MS, RETRY_MS, TOO_SOON, TOUCHED, TRAP } from "@/lib/auth/form-guard-fields";
import type { ActionState } from "@/lib/errors";

// Not "input": ticking a box from a script fires a trusted one.
const REAL_INPUT = ["pointerdown", "touchstart", "keydown", "click"] as const;

/**
 * The page's half of src/lib/auth/form-guard.ts. `guarded` wraps an action that
 * emails a code; `withToken` is for "Send a new code". Both try again when the page
 * is too new for the server, so nobody is refused for being quick.
 */
export function useFormGuard(token: string) {
  const page = useRef({ token, since: 0 });
  useEffect(() => {
    page.current = { token, since: Date.now() };
  }, [token]);

  // Browsers mark real input as trusted; a script's el.click() isn't. userActivation alone won't do: automation
  // tools switch it on. It only covers what a person did before this page finished loading, on a slow Chromebook.
  const touched = useRef(false);
  useEffect(() => {
    touched.current ||= navigator.userActivation?.hasBeenActive ?? false;
    const note = (e: Event) => {
      touched.current ||= e.isTrusted;
    };
    for (const type of REAL_INPUT) window.addEventListener(type, note, { capture: true, passive: true });
    return () => {
      for (const type of REAL_INPUT) window.removeEventListener(type, note, { capture: true });
    };
  }, []);

  const withToken = async <R extends ActionState<unknown>>(call: (token: string) => Promise<R>): Promise<R> => {
    if (Date.now() - page.current.since > RENEW_MS) {
      const fresh = await newPageToken().catch(() => null);
      if (fresh) page.current = { token: fresh, since: Date.now() };
    }
    const first = await call(page.current.token);
    if (!first || first.ok || first.error.code !== TOO_SOON) return first;
    await new Promise((done) => setTimeout(done, RETRY_MS));
    return call(page.current.token);
  };

  const guarded =
    <S extends ActionState<unknown>>(action: (prev: S, form: FormData) => Promise<S>) =>
    (prev: S, form: FormData): Promise<S> => {
      form.set(TOUCHED, touched.current ? "1" : "0");
      return withToken((pageToken) => {
        form.set(PAGE_TOKEN, pageToken);
        return action(prev, form);
      });
    };

  return { guarded, withToken };
}

/** The box only bots fill in: off screen, skipped by Tab, screen readers and password managers. */
export function HiddenBox() {
  return (
    <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
      <label>
        Website
        <input type="text" name={TRAP} tabIndex={-1} autoComplete="off" data-1p-ignore data-bwignore data-lpignore="true" data-form-type="other" />
      </label>
    </div>
  );
}
