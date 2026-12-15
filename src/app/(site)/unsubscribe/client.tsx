"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { unsubscribeFormContact } from "@/app/actions/unsubscribe";

export function UnsubscribeButton({ token }: { token: string }) {
  const [done, setDone] = useState<null | boolean>(null);
  const [pending, start] = useTransition();
  if (done === true)
    return (
      <Notice tone="success" className="mt-6 animate-rise" title="You’re unsubscribed">
        We won’t send you these emails again.
      </Notice>
    );
  return (
    <div className="mt-6 space-y-4">
      {done === false && <Notice tone="danger">We couldn’t find that sign-up. It may already have been removed.</Notice>}
      <Button type="button" pending={pending} onClick={() => start(async () => setDone(await unsubscribeFormContact(token)))}>
        Unsubscribe
      </Button>
    </div>
  );
}
