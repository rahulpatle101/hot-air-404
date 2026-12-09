import { live, now, store } from './store'

/*
 * Intro hand-off · "Dots → world" (locked 2026-12-09).
 * The halftone dots drift up into the night's stars while three clusters become the balloons.
 * Reduced motion keeps the plain fade-out intro.
 */
export const handoffOn = () => !store.get().reduced

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** The 3D stars take over from the drifting intro dots (0→1). */
export function introStars(): number {
  if (!handoffOn()) return 1
  return ss(0.5, 1.7, now() - live.introAt)
}

/** Seconds after the hand-off before the balloons start inflating (lets the clusters arrive). */
export const INFLATE_DELAY = 0.35

/** Screen-space targets for the 2D intro, published by the scene every frame (CSS px). */
export const screenTargets = {
  ready: false,
  balloons: [0, 1, 2].map(() => ({ x: 0, y: 0 })),
  door: { x: 0, y: 0 },
  /** the door opening on screen (relief: the door is the button) */
  doorRect: { x: 0, y: 0, w: 0, h: 0 },
  horizonY: 0,
}
