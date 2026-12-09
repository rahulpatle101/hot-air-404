import { useSyncExternalStore } from 'react'

export type Phase = 'glitch' | 'play' | 'done' | 'leaving'

export type State = {
  phase: Phase
  cleared: number
  misses: number // consecutive misses, resets on score
  sound: boolean
  reduced: boolean
}

const reduced =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

let state: State = { phase: 'glitch', cleared: 0, misses: 0, sound: true, reduced }
const listeners = new Set<() => void>()

export const store = {
  get: () => state,
  set(patch: Partial<State>) {
    state = { ...state, ...patch }
    listeners.forEach((l) => l())
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(state))
}

export const now = () => performance.now() / 1000

/** Mutable per-frame values shared by scene components (never trigger React renders). */
export const live = {
  /** smoothed world progress 0..1 */
  progress: 0,
  introAt: Infinity,
  lastScoreAt: -100,
  lastMissAt: -100,
  leaveAt: Infinity,
  /** when the relief screen arrived */
  doneAt: Infinity,
  /** relief: pointer/focus is on the door button (0/1) */
  doorHover: 0,
  /** sound: how close a flying balloon is to the door (0..1); the door's hum swells with it */
  nearDoor: 0,
  /** set on the first real throw; hides the guide arc */
  firstThrowAt: Infinity,
  /** the balloon being held right now and the launch velocity a release would give (aim previews) */
  aim: { active: false, index: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0 },
  /** custom cursor: pointer, hover/hold, the grab point on screen and in the world, balloon outlines */
  cursor: {
    x: 0, y: 0, inCanvas: false, touch: false,
    over: -1, held: -1,
    gx: 0, gy: 0, gwx: 0, gwy: 0, gwz: 0,
    releasedAt: -100, rx: 0, ry: 0,
    rects: [0, 1, 2].map(() => ({ x: 0, y: 0, w: 0, h: 0 })),
  },
}

/** Imperative hooks registered by balloons, used by the keyboard / reduced-motion UI. */
export const actions = {
  /** returns true if the balloon actually launched */
  guided: new Map<number, () => boolean>(),
  guideAll() {
    this.guided.forEach((fn) => fn())
  },
}

export function registerScore() {
  const cleared = state.cleared + 1
  live.lastScoreAt = now()
  store.set({ cleared, misses: 0 })
  if (cleared >= 3) setTimeout(() => { live.doneAt = now(); store.set({ phase: 'done' }) }, 1300)
}

export function registerMiss() {
  live.lastMissAt = now()
  store.set({ misses: state.misses + 1 })
}
