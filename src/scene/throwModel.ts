import * as THREE from 'three'
import { DOOR } from './config'

const clamp = THREE.MathUtils.clamp

export type Sample = { t: number; x: number; y: number }

/**
 * The paper-toss mapping, shared by release and every aim preview so the preview never lies:
 * pointer velocity over the last ~120ms → launch velocity (an upward flick becomes forward depth).
 */
export function launchVelocity(h: Sample[]) {
  if (h.length < 2) return null
  const last = h[h.length - 1]
  const ref = h.find((s) => last.t - s.t <= 0.12 && s !== last) ?? h[h.length - 2]
  const dt = Math.max(last.t - ref.t, 1 / 120)
  const vx = (last.x - ref.x) / dt
  const vy = (last.y - ref.y) / dt
  const speed = Math.hypot(vx, vy)
  if (speed < 1.4) return null
  const out = {
    vx: clamp(vx * 0.55, -7, 7),
    vy: clamp(vy * 0.2, -2.5, 3.2),
    vz: -clamp(Math.max(vy, 0) * 0.8 + Math.abs(vx) * 0.25 + speed * 0.1, 0, 11),
    speed: 0,
  }
  out.speed = Math.hypot(out.vx, out.vy, out.vz)
  return out
}

export type Prediction = { points: THREE.Vector3[]; result: 'in' | 'miss'; time: number }

/**
 * Integrates the same flight model the balloon uses (sink, linear damping, near-door magnet)
 * so the blueprint line shows where a release would really go.
 */
export function predictFlight(x: number, y: number, z: number, vx: number, vy: number, vz: number, misses: number, out: THREE.Vector3[]): Prediction {
  const dt = 1 / 60
  const damping = 0.22
  let n = 0
  const push = () => {
    if (!out[n]) out[n] = new THREE.Vector3()
    out[n++].set(x, y, z)
  }
  push()
  for (let i = 1; i < 60 * 5.5; i++) {
    const t = i * dt
    let ax = 0, ay = -0.85, az = 0
    const lateral = Math.hypot(x - DOOR.center.x, y - DOOR.center.y)
    const nearDoor = z < DOOR.pos.z + 6.5 && lateral < 3.6
    const assist = misses >= 2 && z < -0.5 ? 1.6 : nearDoor ? 1.5 : 0
    if (assist > 0) {
      let sx = DOOR.center.x - x, sy = DOOR.center.y - y, sz = DOOR.pos.z - 1 - z
      const l = Math.hypot(sx, sy, sz) || 1
      sx /= l; sy /= l; sz /= l
      const sp = Math.max(Math.hypot(vx, vy, vz), 5)
      ax += (sx * sp - vx) * assist
      ay += (sy * sp - vy) * assist + 0.85
      az += (sz * sp - vz) * assist
    }
    vx += ax * dt; vy += ay * dt; vz += az * dt
    const d = 1 / (1 + dt * damping)
    vx *= d; vy *= d; vz *= d
    x += vx * dt; y += vy * dt; z += vz * dt
    if (i % 3 === 0) push()
    if (z < DOOR.pos.z) {
      push()
      const inside = Math.abs(x - DOOR.pos.x) < DOOR.width / 2 + 0.2 && y - DOOR.pos.y > 0.2 && y - DOOR.pos.y < DOOR.height + 0.1
      return { points: out.slice(0, n), result: inside ? 'in' : 'miss', time: t }
    }
    const speed = Math.hypot(vx, vy, vz)
    if (Math.abs(x) > 14 || y > 10 || z > 9 || y < 0.1 || (t > 1.4 && speed < 0.9)) break
  }
  push()
  return { points: out.slice(0, n), result: 'miss', time: 5.5 }
}
