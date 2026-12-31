"use client";
import { useEffect, useRef } from "react";
import m from "./motion.module.css";
import { motionCanvas, STILL } from "./motion";

type Mark = { x: number; y: number; seed: number; bulk: number };

/** Faint marks that brighten in a soft ring, like a note ringing out. It trails the cursor and wanders when left alone. */
export function SoundRing() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ink = getComputedStyle(canvas).color;
    let marks: Mark[] = [];
    let built = "";
    let cx = 0;
    let cy = 0;
    let px = 0;
    let py = 0;
    let clock = 0;
    let movedAt = -99;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const box = canvas.getBoundingClientRect();
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      if (x < 0 || y < 0 || x > box.width || y > box.height) return;
      px = x;
      py = y;
      movedAt = clock;
    };
    window.addEventListener("pointermove", move, { passive: true });
    const stop = motionCanvas(
      canvas,
      ({ ctx, w, h, t, dt }) => {
        clock = t;
        if (built !== `${w}x${h}`) {
          if (!built) {
            cx = w * 0.74;
            cy = h / 2;
          }
          built = `${w}x${h}`;
          marks = [];
          const step = Math.max(24, Math.sqrt((w * h) / 1300));
          for (let y = step / 2; y < h; y += step)
            for (let x = step / 2; x < w; x += step)
              marks.push({
                x: x + (Math.random() - 0.5) * step * 0.9,
                y: y + (Math.random() - 0.5) * step * 0.9,
                seed: Math.random() * 6.28,
                bulk: 0.6 + Math.random() * 0.8,
              });
        }
        const resting = t - movedAt > 2.5;
        const ease = 1 - Math.exp(-1.2 * dt); // the same speed at 60 and 120 frames a second
        cx += ((resting ? w * (0.5 + 0.34 * Math.cos(t * 0.23)) : px) - cx) * ease;
        cy += ((resting ? h * (0.5 + 0.2 * Math.sin(t * 0.31)) : py) - cy) * ease;
        const base = Math.min(w, h) * 0.34;
        const band = base * 0.36;
        const radius = base * (1 + 0.16 * Math.sin(t * 1.1) + 0.07 * Math.cos(t * 2.3));
        ctx.strokeStyle = ink;
        ctx.lineCap = "round";
        for (const k of marks) {
          const x = k.x + Math.sin(t * 0.6 + k.seed) * 3;
          const y = k.y + Math.cos(t * 0.5 + k.seed * 1.7) * 3;
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy) || 1;
          const near = Math.exp(-(((dist - radius) / band) ** 2));
          const from = near * 16;
          const to = from + 0.1 + near * 5 * k.bulk;
          ctx.globalAlpha = 0.14 + 0.72 * near;
          ctx.lineWidth = 0.9 + 2 * near * k.bulk;
          ctx.beginPath();
          ctx.moveTo(x + (dx / dist) * from, y + (dy / dist) * from);
          ctx.lineTo(x + (dx / dist) * to, y + (dy / dist) * to);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      },
      window.matchMedia(STILL).matches,
    );
    return () => {
      stop();
      window.removeEventListener("pointermove", move);
    };
  }, []);
  return <canvas ref={ref} className={m.soundRing} aria-hidden />;
}
