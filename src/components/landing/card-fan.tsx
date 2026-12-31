"use client";
import Image from "next/image";
import { useEffect, useRef } from "react";
import m from "./motion.module.css";
import { MOVES, overshoot, scrub, whileMatches } from "./motion";

const PHOTOS = [
  { src: "/images/guitar.jpg", at: "72% 50%" },
  { src: "/images/piano.jpg", at: "50% 50%" },
  { src: "/images/saxophone.jpg", at: "60% 60%" },
  { src: "/images/violinist.jpg", at: "72% 50%" },
  { src: "/images/sax-section.jpg", at: "38% 50%" },
];
const MIDDLE = (PHOTOS.length - 1) / 2;

/** Five instrument photos that open like a hand of cards as the last section scrolls in. Open by default without scripts. */
export function CardFan() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    return whileMatches(MOVES, () => {
      const stop = scrub(box, (p) => box.style.setProperty("--open", overshoot((p - 0.12) / 0.5).toFixed(4)), { entering: true });
      return () => {
        stop();
        box.style.removeProperty("--open");
      };
    });
  }, []);
  return (
    <div ref={ref} className={m.fan} aria-hidden>
      {PHOTOS.map(({ src, at }, i) => (
        <div key={src} style={{ "--k": i - MIDDLE, "--z": 9 - Math.abs(i - MIDDLE) } as React.CSSProperties}>
          <Image src={src} alt="" fill sizes="(max-width: 760px) 90px, 190px" style={{ objectPosition: at }} />
        </div>
      ))}
    </div>
  );
}
