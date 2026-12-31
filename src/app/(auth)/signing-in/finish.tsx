"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { finishHandOff } from "@/app/actions/hand-off";
import { Button, LinkButton, Spinner } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { createClient } from "@/lib/supabase/client";

export function FinishSignIn({ tokenHash, type, startAgain }: { tokenHash: string; type: "email" | "magiclink"; startAgain: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const started = useRef(false);

  const finish = useCallback(() => {
    setError(null);
    start(async () => {
      try {
        // On a second try the token may already be spent and this browser signed in, so the server always has the last word.
        const { error: verifyErr } = await createClient().auth.verifyOtp({ type, token_hash: tokenHash });
        if (verifyErr) console.error("[auth] could not finish signing in:", verifyErr.message);
        const r = await finishHandOff();
        if (r && !r.ok) setError(r.error.message);
      } catch (e) {
        // A redirect travels as an error: let Next.js have it.
        if (typeof e === "object" && e && "digest" in e) throw e;
        setError("We couldn’t reach the sign-in service. Check your connection and try again.");
      }
    });
  }, [tokenHash, type]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    finish();
  }, [finish]);

  return (
    <div className="animate-rise">
      <h1 className="display text-5xl">
        Signing you <em>in</em>
      </h1>
      {error ? (
        <div className="mt-6 space-y-4">
          <Notice tone="danger">{error}</Notice>
          <Button className="w-full" pending={pending} onClick={finish}>
            Try again
          </Button>
          <LinkButton href={startAgain} variant="secondary" className="w-full">
            Start again
          </LinkButton>
        </div>
      ) : (
        <p role="status" className="mt-4 flex items-center gap-2.5 text-muted">
          <Spinner className="size-4" /> One moment…
        </p>
      )}
    </div>
  );
}
