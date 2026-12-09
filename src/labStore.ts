import { useSyncExternalStore } from 'react'

/**
 * Variant lab: flip between design variants of each element inside the live scene.
 * On in dev, or with `?lab` in the URL. Choices persist in the query string (e.g. ?lab&balloon=B).
 */
export const LAB_ELEMENTS: Record<string, { label: string; options: Record<string, string>; reload?: boolean }> = {
  // Wave 1 · balloons: B colour + C behaviour · throw: A elastic grab + B blueprint aim · miss: A sulk (2026-12-09). Wave 1 done.
  // Wave 2 · door: B volume, smoothed (2026-12-09).
  // Wave 2 · environment: A distance (2026-12-09).
  // Wave 2 · progression: C milestones (2026-12-09).
  // Wave 2 · intro hand-off: C dots → world (2026-12-09). Wave 2 done.
  // Wave 3 · relief: B homecoming (2026-12-09).
  // Wave 3 · intro: kept the current signal-lost intro (2026-12-09). Wave 3 done.
  // Wave 3 · sound: B living world (2026-12-09).
  // Wave 3 · HUD: B blueprint sheet (2026-12-09).
  // Extra wave · strings: B curling ribbon + C touches water (2026-12-09).
  // Extra wave · cursor: C touch light + B's hover brackets (2026-12-09).
  // Extra wave · confetti: C light to stars (2026-12-09).
  // Extra wave · type: B Fraunces inflated serif; partners mixed — B2 DM Mono notes in play, B1 B612 Mono on success (2026-12-09).
  // Extra wave · door base: A shallows — planted in the water, lapping rings, light over the waves (2026-12-09).
  // Extra wave · door material: C paper lantern, given washi, patches and a tide line (2026-12-09).
}

export type LabKey = string
type Choices = Record<string, string>

const params = new URLSearchParams(location.search)
export const LAB_ON = import.meta.env.DEV || params.has('lab')

let choices: Choices = Object.fromEntries(
  Object.entries(LAB_ELEMENTS).map(([k, e]) => [k, params.get(k) || Object.keys(e.options)[0]]),
)
const listeners = new Set<() => void>()

export const lab = {
  get: () => choices,
  set(key: LabKey, value: string) {
    choices = { ...choices, [key]: value }
    const q = new URLSearchParams(location.search)
    q.set(key, String(value))
    history.replaceState(null, '', `${location.pathname}?${q}`)
    if (LAB_ELEMENTS[key]?.reload) return location.reload()
    listeners.forEach((l) => l())
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export function useLab(key: LabKey): string {
  return useSyncExternalStore(lab.subscribe, () => choices[key])
}
