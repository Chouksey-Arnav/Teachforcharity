"use client";
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import m from "./motion.module.css";
import { useActive } from "./use-demo";

const PEOPLE = [
  { who: "Tutor", does: "logs it", tone: "bg-lilac" },
  { who: "Family", does: "confirms it", tone: "bg-peach" },
  { who: "Nonprofit", does: "reviews it", tone: "bg-mint" },
];

/** Three people, three wires, one verified hour. The paragraph above says the same thing, so it's hidden from screen readers. */
export function HourWires() {
  const box = useRef<HTMLDivElement>(null);
  const active = useActive(box);
  const [paths, setPaths] = useState<string[]>([]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const base = el.getBoundingClientRect();
      const hub = el.querySelector("[data-hub]")!.getBoundingClientRect();
      const x = hub.left - base.left;
      const y = hub.top - base.top + hub.height / 2;
      setPaths(
        Array.from(el.querySelectorAll("[data-node]"), (node) => {
          const r = node.getBoundingClientRect();
          const a = r.right - base.left;
          const b = r.top - base.top + r.height / 2;
          const half = (a + x) / 2;
          return `M${a} ${b} C${half} ${b} ${half} ${y} ${x} ${y}`;
        }),
      );
    };
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className={cn(m.wires, "rv")} data-active={active || undefined} aria-hidden>
      <svg>
        {paths.map((d, i) => (
          <g key={i} style={{ "--i": i } as React.CSSProperties}>
            <path d={d} />
            <path d={d} pathLength={1} className={m.pulse} />
          </g>
        ))}
      </svg>
      <ul>
        {PEOPLE.map(({ who, does, tone }, i) => (
          <li key={who} data-node className={m.wireNode}>
            <span className={cn("grid size-7 shrink-0 place-items-center rounded-full font-mono text-[12px] text-ink", tone)}>{i + 1}</span>
            <span>
              <b className="font-semibold text-ink">{who}</b> {does}
            </span>
          </li>
        ))}
      </ul>
      <div data-hub className={m.wireHub}>
        <Check className="size-5" strokeWidth={2.6} />
        <span>Verified hour</span>
      </div>
    </div>
  );
}
