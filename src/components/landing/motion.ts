/**
 * The landing page's motion engine: small helpers ported from the web motion recipes, with no library.
 * Everything here runs in the browser only, sleeps when nothing changes, and returns its own cleanup.
 */

export const STILL = "(prefers-reduced-motion: reduce)";
export const MOVES = "(prefers-reduced-motion: no-preference)";

/** Turns one stretch of a scene into its own 0 to 1, with soft ends. */
export function part(p: number, from: number, to: number): number {
  const x = Math.min(Math.max((p - from) / (to - from), 0), 1);
  return x * x * (3 - 2 * x);
}

/** 0 to 1 that opens a touch too far, then settles. */
export function overshoot(x: number): number {
  if (x >= 1) return 1;
  const k = Math.max(x, 0) - 1;
  return 1 + 2.1 * k ** 3 + 1.1 * k ** 2;
}

/** How far a section has scrolled, 0 to 1: across the screen (`entering`), or through its own extra height (pinned). */
export function progress(box: { top: number; height: number }, viewport: number, entering: boolean): number {
  const p = entering ? (viewport - box.top) / viewport : -box.top / (box.height - viewport || 1);
  return Math.min(Math.max(p, 0), 1);
}

/** Runs `start` whenever `query` matches and its cleanup whenever it stops, so resizing or changing a setting just works. */
export function whileMatches(query: string, start: () => () => void): () => void {
  const mq = window.matchMedia(query);
  let stop: (() => void) | null = null;
  const update = () => {
    if (mq.matches && !stop) stop = start();
    else if (!mq.matches && stop) {
      stop();
      stop = null;
    }
  };
  update();
  mq.addEventListener("change", update);
  return () => {
    mq.removeEventListener("change", update);
    stop?.();
  };
}

/** Calls `paint(p)` as the page scrolls. The value chases the scroll instead of copying it, which gives it weight. */
export function scrub(section: HTMLElement, paint: (p: number) => void, { entering = false, glide = 7 } = {}): () => void {
  let raf = 0;
  let last = 0;
  const goal = () => progress(section.getBoundingClientRect(), window.innerHeight, entering);
  let shown = goal();
  paint(shown);
  const tick = (now: number) => {
    const to = goal();
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.05);
    last = now;
    shown += (to - shown) * (1 - Math.exp(-glide * dt));
    if (Math.abs(to - shown) < 0.0004) shown = to;
    paint(shown);
    raf = shown === to ? 0 : requestAnimationFrame(tick);
  };
  const wake = () => {
    if (raf || goal() === shown) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  window.addEventListener("scroll", wake, { passive: true });
  window.addEventListener("resize", wake);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener("scroll", wake);
    window.removeEventListener("resize", wake);
  };
}

/** Runs `fn` once, when `el` is a fifth of the way up the screen. */
export function onSeen(el: Element, fn: () => void): () => void {
  const io = new IntersectionObserver(
    (hits) => {
      if (!hits.some((h) => h.isIntersecting)) return;
      io.disconnect();
      fn();
    },
    { rootMargin: "0px 0px -20% 0px" },
  );
  io.observe(el);
  return () => io.disconnect();
}

export type Frame = { ctx: CanvasRenderingContext2D; w: number; h: number; t: number; dt: number };

/** A canvas that is sharp on retina, sleeps off screen and in hidden tabs, and paints one still frame when `still`. */
export function motionCanvas(canvas: HTMLCanvasElement, draw: (f: Frame) => void, still: boolean): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  let w = 0;
  let h = 0;
  let raf = 0;
  let last = 0;
  let t = 4;
  let seen = false;
  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.05);
    last = now;
    t += dt;
    ctx.clearRect(0, 0, w, h);
    if (w && h) draw({ ctx, w, h, t, dt });
    if (seen && !still && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const ro = new ResizeObserver(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    wake();
  });
  const io = new IntersectionObserver((hits) => {
    seen = hits[hits.length - 1].isIntersecting;
    if (seen) wake();
  });
  const onTab = () => {
    if (seen && !document.hidden) wake();
  };
  ro.observe(canvas);
  io.observe(canvas);
  document.addEventListener("visibilitychange", onTab);
  return () => {
    seen = false;
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onTab);
  };
}
