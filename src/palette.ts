import { Color } from 'three'

/** Four world states, from lost night to calm warm home (see ART_DIRECTION.md §2).
 *  Dusk keeps contrast; day colours stay deep enough that 3/3 never blows out (Wave 2, 2026-12-09). */
const STOPS = [
  { skyTop: '#010207', skyBottom: '#0B1240', fog: '#070B24', water: '#05060E', glow: '#FFB23F', orb: '#3A4699', ambient: '#1E2A6E' },
  { skyTop: '#1A1452', skyBottom: '#A48FE0', fog: '#4B3F93', water: '#1B1442', glow: '#FFB547', orb: '#C9B8F0', ambient: '#5F50A8' },
  { skyTop: '#8E6AA8', skyBottom: '#F6C3A1', fog: '#D99A8E', water: '#6E4763', glow: '#FFC46B', orb: '#FFD9B8', ambient: '#F2B48A' },
  { skyTop: '#6AAFC8', skyBottom: '#EFCDAA', fog: '#E0BC9A', water: '#16808C', glow: '#FFC274', orb: '#FFF1DC', ambient: '#FFDDB8' },
] as const



export type Key = keyof (typeof STOPS)[number]
const parse = (stops: readonly Record<Key, string>[]) =>
  stops.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, new Color(v)])) as Record<Key, Color>)
const parsed = parse(STOPS)

/** Writes the palette value for progress t∈[0,1] into `out`. */
export function sample(key: Key, t: number, out: Color) {
  const set = parsed
  const x = Math.min(Math.max(t, 0), 1) * (set.length - 1)
  const i = Math.min(Math.floor(x), set.length - 2)
  return out.copy(set[i][key]).lerp(set[i + 1][key], x - i)
}
