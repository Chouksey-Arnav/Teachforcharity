"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { answerRequest } from "@/app/actions/requests";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

/** Yes / Not now to a tutor's request, on the emailed link's page and on Home. */
export function AnswerRequest({ token, tutorName, size = "sm" }: { token: string; tutorName: string; size?: "sm" | "lg" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [pending, start] = useTransition();
  const send = (accept: boolean) => {
    setChoice(accept);
    start(async () => {
      setError(null);
      const r = await answerRequest({ token, accept });
      if (r && !r.ok) setError(r.error.message);
      router.refresh();
    });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size={size} pending={pending && choice === true} disabled={pending} onClick={() => send(true)}>
          <Check className="size-4" /> Yes, learn with {tutorName}
        </Button>
        <Button size={size} variant="secondary" pending={pending && choice === false} disabled={pending} onClick={() => send(false)}>
          Not now
        </Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
