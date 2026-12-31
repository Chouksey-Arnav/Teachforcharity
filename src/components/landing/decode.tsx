"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import m from "./motion.module.css";
import { onSeen, STILL } from "./motion";

const POOL = "abcdefghkmnoprstuvxyz0123456789<>/{}=;";
const PER_LETTER = 26;
const CHURN = 380;

/** Letters flicker like code, then lock left to right. The real words stay in the page the whole time. */
export function Decode({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [noise, setNoise] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia(STILL).matches) return;
    let raf = 0;
    const stop = onSeen(el, () => {
      const began = performance.now();
      let drawn = -99;
      const tick = (now: number) => {
        const age = now - began;
        if (age > text.length * PER_LETTER + CHURN) return setNoise(null);
        // New characters about 20 times a second, not 60.
        if (now - drawn > 45) {
          drawn = now;
          setNoise(
            [...text]
              .map((c, i) => {
                if (c === " " || age > i * PER_LETTER + CHURN) return c;
                return age < i * PER_LETTER ? "\u00a0" : POOL[Math.floor(Math.random() * POOL.length)];
              })
              .join(""),
          );
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    return () => {
      stop();
      cancelAnimationFrame(raf);
    };
  }, [text]);
  return (
    <span ref={ref} className={m.decode}>
      <span className={cn(noise !== null && "opacity-0")}>{text}</span>
      {noise !== null && (
        <span className={m.noise} aria-hidden>
          {noise}
        </span>
      )}
    </span>
  );
}
