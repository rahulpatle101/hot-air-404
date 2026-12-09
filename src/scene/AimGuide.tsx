import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { DOOR } from './config'
import { predictFlight, type Prediction } from './throwModel'

/**
 * Blueprint aim (board pins 23, 6, 37, 0): while you flick, an honest predicted trajectory is
 * drawn as one signal-orange line with time ticks, annotated like a technical diagram
 * (speed, launch angle, time to door). When the path finds the door it turns warm-solid and
 * corner brackets lock onto the frame. The last plan lingers and fades after release.
 */

const N = 64
const ORANGE = new THREE.Color('#FF5A1F')
const GOLD = new THREE.Color('#FFD08A')

export function AimGuide() {
  const line = useRef<any>(null)
  const ticks = useRef<THREE.Points>(null!)
  const brackets = useRef<any>(null)
  const label = useRef<HTMLDivElement>(null!)
  const labelAnchor = useRef<THREE.Group>(null!)
  const leader = useRef<any>(null)
  const scratch = useMemo<THREE.Vector3[]>(() => [], [])
  const buf = useMemo(() => new Float32Array(N * 3), [])
  const tickGeo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3))
    return g
  }, [])
  const tickMat = useMemo(
    () => new THREE.PointsMaterial({ size: 0.07, color: ORANGE.clone(), transparent: true, depthWrite: false, toneMapped: false }),
    [],
  )
  const plan = useRef<{ pred: Prediction | null; at: number; held: boolean }>({ pred: null, at: -100, held: false })
  const col = useMemo(() => new THREE.Color(), [])
  const leaderBuf = useMemo(() => new Float32Array(6), [])

  // door corner brackets (lock-on), drawn once as segments
  const bracketPts = useMemo(() => {
    const { pos, width: W, height: H } = DOOR
    const x0 = pos.x - W / 2 - 0.35, x1 = pos.x + W / 2 + 0.35, y0 = pos.y + 0.05, y1 = pos.y + H + 0.35, z = pos.z + 0.3, L = 0.5
    const s: [number, number, number][] = []
    const corner = (x: number, y: number, dx: number, dy: number) => s.push([x + dx * L, y, z], [x, y, z], [x, y, z], [x, y + dy * L, z])
    corner(x0, y1, 1, -1); corner(x1, y1, -1, -1); corner(x0, y0, 1, 1); corner(x1, y0, -1, 1)
    return s
  }, [])

  useFrame(() => {
    if (!label.current || !line.current || !leader.current || !brackets.current) return // Html/Line mount a frame late
    const on = store.get().phase === 'play'
    const a = live.aim
    const t = now()
    const st = plan.current

    if (on && a.active && a.speed > 0) {
      st.pred = predictFlight(a.x, a.y, a.z, a.vx, a.vy, a.vz, store.get().misses, scratch)
      st.at = t
      st.held = true
    } else if (st.held && !a.active) {
      st.held = false
      st.at = t // released: start the linger/fade from now
    }

    const age = t - st.at
    const vis = on && st.pred ? (a.active ? Math.max(0, 1 - Math.max(0, age - 0.35) / 0.4) : Math.max(0, 1 - age / 1.2)) : 0
    const show = vis > 0.01 && !!st.pred
    line.current.visible = show
    ticks.current.visible = show
    labelAnchor.current.visible = show
    if (leader.current) leader.current.visible = show
    label.current.style.opacity = show ? String(vis) : '0'
    const isIn = st.pred?.result === 'in'
    brackets.current.visible = show && isIn
    if (!show || !st.pred) return

    // resample the prediction into a fixed-size line buffer
    const pts = st.pred.points
    for (let i = 0; i < N; i++) {
      const f = (i / (N - 1)) * (pts.length - 1)
      const i0 = Math.floor(f), i1 = Math.min(pts.length - 1, i0 + 1)
      const p0 = pts[i0], p1 = pts[i1], k = f - i0
      buf[i * 3] = p0.x + (p1.x - p0.x) * k
      buf[i * 3 + 1] = p0.y + (p1.y - p0.y) * k
      buf[i * 3 + 2] = p0.z + (p1.z - p0.z) * k
    }
    line.current.geometry.setPositions(buf)
    col.copy(isIn ? GOLD : ORANGE)
    const m = line.current.material
    m.color.copy(col).multiplyScalar(isIn ? 1.6 : 1.2)
    m.opacity = vis * (isIn ? 1 : 0.85)
    m.dashed = !isIn
    m.dashOffset -= 0.01

    // time ticks every ~0.25s of flight (points are sampled every 3 sim steps = 0.05s)
    const tp = tickGeo.attributes.position as THREE.BufferAttribute
    let n = 0
    for (let i = 5; i < pts.length && n < 24; i += 5) tp.setXYZ(n++, pts[i].x, pts[i].y, pts[i].z)
    for (let i = n; i < 24; i++) tp.setXYZ(i, 0, -50, 0)
    tp.needsUpdate = true
    tickMat.color.copy(col).multiplyScalar(1.4)
    tickMat.opacity = vis

    // annotation at the apex, with a leader line up to the tag
    let apex = pts[0]
    for (const p of pts) if (p.y > apex.y) apex = p
    labelAnchor.current.position.set(apex.x + 0.25, apex.y + 0.75, apex.z)
    leaderBuf.set([apex.x, apex.y, apex.z, apex.x + 0.25, apex.y + 0.7, apex.z])
    leader.current.geometry.setPositions(leaderBuf)
    leader.current.material.color.copy(col)
    leader.current.material.opacity = vis * 0.8
    const theta = Math.round((Math.atan2(a.vy || 0.001, Math.hypot(a.vx, a.vz)) * 180) / Math.PI)
    label.current.dataset.state = isIn ? 'in' : 'wide'
    label.current.innerHTML = `<b>${isIn ? 'IN · HOME' : 'WIDE'}</b><span>v ${a.speed.toFixed(1)} m/s</span><span>θ ${theta}°</span><span>t ${st.pred.time.toFixed(1)}s</span>`
  })

  return (
    <>
      <Line ref={line} points={Array.from({ length: N }, () => [0, -50, 0] as [number, number, number])} color={ORANGE} lineWidth={1.6} dashed dashSize={0.18} gapSize={0.12} transparent opacity={0} depthWrite={false} />
      <points ref={ticks} geometry={tickGeo} material={tickMat} frustumCulled={false} />
      <Line ref={leader} points={[[0, -50, 0], [0, -51, 0]]} color={ORANGE} lineWidth={1} transparent opacity={0} />
      <Line ref={brackets} points={bracketPts} segments color={GOLD.clone().multiplyScalar(1.8)} lineWidth={1.6} transparent opacity={0.95} />
      <group ref={labelAnchor}>
        <Html className="aim-wrap" zIndexRange={[6, 0]}>
          <div ref={label} className="aim-tag" />
        </Html>
      </group>
    </>
  )
}
