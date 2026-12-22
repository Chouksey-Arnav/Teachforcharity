"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The link in a box that selects itself, with a Copy button (and a fallback when the browser blocks copying). */
export function CopyLink({ url, label }: { url: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <div>
      <div className="flex gap-2">
        <input
          readOnly
          aria-label={label}
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="h-9 min-w-0 flex-1 rounded-full border border-ink/14 bg-white/85 px-4 text-[13px] focus:border-ink/40 focus:outline-none focus:ring-4 focus:ring-glow/50"
        />
        <Button
          type="button"
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setState("copied");
              setTimeout(() => setState("idle"), 2000);
            } catch {
              setState("manual");
            }
          }}
        >
          {state === "copied" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {state === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="mt-1.5 text-[12px] text-muted" aria-live="polite">
        {state === "manual" ? "Your browser blocked copying. Tap the link and copy it by hand." : "Works in a text, an email or a flyer."}
      </p>
    </div>
  );
}
