"use client";
import { useEffect, useRef, type ReactNode } from "react";
import m from "./motion.module.css";
import { MOVES, part, scrub, whileMatches } from "./motion";

/** Must match the media query around `.how` in motion.module.css. */
const PINNED = `(min-width: 1024px) and (min-height: 660px) and ${MOVES}`;

/**
 * "How it works" as one walk: on a big enough screen, scrolling down moves sideways through the three steps while the
 * room goes from dark to light and each photo gains its colour. The CSS works out every size, so nothing jumps when
 * this loads. Phones, short windows, reduced motion and no JavaScript get the plain grid.
 */
export function HowScene({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const section = ref.current;
    if (!section) return;
    return whileMatches(PINNED, () => {
      const track = section.querySelector<HTMLElement>("[data-track]");
      if (!track) return () => {};
      const cards = Array.from(section.querySelectorAll<HTMLElement>("article"));
      let far = 0;
      let mids: number[] = [];
      let shown = 0;
      const paint = (scrolled: number) => {
        shown = scrolled;
        const p = Math.min(scrolled / 0.94, 1); // rest a moment on the last step
        section.style.setProperty("--p", p.toFixed(4));
        section.style.setProperty("--room", part(p, 0.5, 0.88).toFixed(3));
        section.style.setProperty("--intro-on", (1 - part(p, 0.26, 0.48)).toFixed(3));
        cards.forEach((card, i) => {
          const x = mids[i] - far * p;
          card.toggleAttribute("data-lit", x > 0 && x < window.innerWidth * 0.8);
        });
      };
      const measure = () => {
        far = Math.max(0, track.offsetWidth - window.innerWidth);
        const left = track.getBoundingClientRect().left;
        mids = cards.map((c) => {
          const box = c.getBoundingClientRect();
          return box.left - left + box.width / 2;
        });
        paint(shown);
      };
      const ro = new ResizeObserver(measure);
      ro.observe(track);
      measure();
      const stop = scrub(section, paint);
      // Tabbing back to a link that has slid away brings the start of the scene back.
      const onFocus = () => {
        if (shown > 0.2) window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY - 72, behavior: "instant" });
      };
      section.addEventListener("focusin", onFocus);
      return () => {
        ro.disconnect();
        stop();
        section.removeEventListener("focusin", onFocus);
        for (const name of ["--p", "--room", "--intro-on"]) section.style.removeProperty(name);
        cards.forEach((c) => c.removeAttribute("data-lit"));
      };
    });
  }, []);
  return (
    <section id="how" ref={ref} className={m.how}>
      <div className={m.view}>
        <div className={m.track} data-track>
          <svg className={m.howStaff} viewBox="0 0 1200 200" preserveAspectRatio="none" aria-hidden>
            {[60, 80, 100, 120, 140].map((y) => (
              <path
                key={y}
                d={`M0 ${y} C 160 ${y - 60}, 300 ${y + 55}, 460 ${y} S 760 ${y - 50}, 900 ${y + 8} S 1120 ${y + 30}, 1200 ${y - 10}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.25"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {children}
        </div>
      </div>
    </section>
  );
}
