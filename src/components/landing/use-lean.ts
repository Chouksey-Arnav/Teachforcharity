"use client";
import { useEffect, type RefObject } from "react";
import { MOVES, whileMatches } from "./motion";

const K = Math.PI * 2; // one swing a second
const DAMPING = 0.6;

/** Tilts `inner` a few degrees toward the cursor on a spring while it is over `outer`. Mouse only. */
export function useLean(outer: RefObject<HTMLElement | null>, inner: RefObject<HTMLElement | null>, tilt = 4) {
  useEffect(() => {
    const card = outer.current;
    const face = inner.current;
    if (!card || !face) return;
    return whileMatches(`(hover: hover) and (pointer: fine) and ${MOVES}`, () => {
      let goal = [0, 0];
      const at = [0, 0];
      const speed = [0, 0];
      let raf = 0;
      let last = 0;
      const tick = (now: number) => {
        let time = Math.min(Math.max(now - last, 0) / 1000, 0.05);
        last = now;
        for (; time > 0; time -= 0.008) {
          const dt = Math.min(time, 0.008); // small steps keep the spring stable
          for (const i of [0, 1]) {
            speed[i] += (K * K * (goal[i] - at[i]) - 2 * DAMPING * K * speed[i]) * dt;
            at[i] += speed[i] * dt;
          }
        }
        const moving = Math.abs(goal[0] - at[0]) + Math.abs(goal[1] - at[1]) + Math.abs(speed[0]) + Math.abs(speed[1]) > 0.002;
        face.style.transform = moving || goal[0] || goal[1] ? `perspective(1100px) rotateX(${-at[1] * tilt}deg) rotateY(${at[0] * tilt}deg)` : "";
        raf = moving ? requestAnimationFrame(tick) : 0;
      };
      const wake = () => {
        if (raf) return;
        last = performance.now();
        raf = requestAnimationFrame(tick);
      };
      const move = (e: PointerEvent) => {
        const box = card.getBoundingClientRect();
        goal = [((e.clientX - box.left) / box.width) * 2 - 1, ((e.clientY - box.top) / box.height) * 2 - 1];
        wake();
      };
      const leave = () => {
        goal = [0, 0];
        wake();
      };
      card.addEventListener("pointermove", move);
      card.addEventListener("pointerleave", leave);
      return () => {
        cancelAnimationFrame(raf);
        face.style.transform = "";
        card.removeEventListener("pointermove", move);
        card.removeEventListener("pointerleave", leave);
      };
    });
  }, [outer, inner, tilt]);
}
