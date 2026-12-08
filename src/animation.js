export const easeInOut = t => t * t * (3 - 2 * t);

// Returns a cancel function so resetting during a bend cannot revive an old circle.
export function animate({ duration = 1800, update, complete = () => {} }) {
  let frame;
  let cancelled = false;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  function tick(now) {
    if (cancelled) return;
    const progress = reducedMotion ? 1 : Math.min(1, (now - start) / duration);
    update(easeInOut(progress));
    if (progress < 1) frame = requestAnimationFrame(tick);
    else complete();
  }
  frame = requestAnimationFrame(tick);
  return () => { cancelled = true; cancelAnimationFrame(frame); };
}

