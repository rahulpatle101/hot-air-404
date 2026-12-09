import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { Line, useGLTF } from '@react-three/drei'
import { BallCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { actions, live, now, registerMiss, registerScore, store } from '../store'
import { play, playMiss, playThrow, scoreRate } from '../sfx'
import { BALLOON_SCALE, DOOR, PORTRAIT } from './config'
import { makeFoilMaterial, makeFoilUniforms } from './foil'
import { launchVelocity, predictFlight } from './throwModel'
import { trackDrop, trackGrab, trackResolved, trackThrow } from '../analytics/session'
import { INFLATE_DELAY } from '../introFx'
import { ISLAND } from './Milestones'
import { BalloonString } from './BalloonString'

type Mode = 'idle' | 'held' | 'flying' | 'return' | 'scored'

const SCALE = BALLOON_SCALE
const RADIUS = 0.5 * (BALLOON_SCALE / 2.6)
const KINEMATIC_POSITION = 2


const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0) // drag plane (held balloon)
const lookPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0) // cursor attention (idle balloons)
const ray = new THREE.Raycaster()
const hit = new THREE.Vector3()
const v3 = new THREE.Vector3()
const steer = new THREE.Vector3()
const v3b = new THREE.Vector3()
const dest = new THREE.Vector3()
const clamp = THREE.MathUtils.clamp
const predScratch: THREE.Vector3[] = [] // analytics: was a throw aimed in or wide?
const corner = new THREE.Vector3()

function easeOutBack(x: number) {
  const c1 = 1.9
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

export function Balloon({ index, char, home }: { index: number; char: string; home: [number, number, number] }) {
  const { scene } = useGLTF(`/models/digit_${char}.glb`)
  const geometry = useMemo(() => {
    let g: THREE.BufferGeometry | null = null
    scene.traverse((o) => {
      if (!g && (o as THREE.Mesh).isMesh) g = (o as THREE.Mesh).geometry.clone()
    })
    const geo = g! as THREE.BufferGeometry
    geo.rotateX(Math.PI / 2) // Blender XY glyph → face the camera
    geo.center()
    geo.computeVertexNormals()
    geo.computeBoundingBox()
    return geo
  }, [scene])

  // where the string ties on: the glyph's actual lowest point (a 4's stem, not the bbox centre)
  const anchor = useMemo(() => {
    const pos = geometry.attributes.position as THREE.BufferAttribute
    const bb = geometry.boundingBox!
    const band = (bb.max.y - bb.min.y) * 0.03
    let x = 0, n = 0
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < bb.min.y + band) { x += pos.getX(i); n++ }
    return new THREE.Vector3(n ? x / n : 0, bb.min.y + band * 0.3, 0)
  }, [geometry])
  const anchorW = useMemo(() => new THREE.Vector3(), [])
  // invisible hit box over the glyph's bounds, a touch padded, so you can grab it anywhere on its silhouette
  const hitBox = useMemo(() => {
    const bb = geometry.boundingBox!
    const size = bb.getSize(new THREE.Vector3())
    return {
      center: bb.getCenter(new THREE.Vector3()),
      size: [size.x * 1.06, size.y * 1.04, Math.max(size.z * 1.6, 0.05)] as [number, number, number],
    }
  }, [geometry])

  // coloured holo foil (board pins 3, 8, 1, 12): heat-seal seam, pleats, satin grain, thin-film iridescence
  const foil = useMemo(() => {
    const depth = geometry.boundingBox!.max.z
    const uniforms = makeFoilUniforms()
    const holo = ['#9DAEFF', '#C9A8FF', '#FFC4B0'][index] // cobalt-lilac → lilac → blush: a 4·0·4 gradient
    return { uniforms, mat: makeFoilMaterial({ depth, color: holo, roughness: 0.16, iridescence: 1, uniforms }).mat }
  }, [geometry, index])
  const tailMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#D9DEE8', metalness: 1, roughness: 0.35, envMapIntensity: 1.4 }), [])
  const meshRef = useRef<THREE.Mesh>(null!)
  const wobble = useRef(0)
  const grabOffset = useRef(new THREE.Vector3())
  const tether = useRef(new THREE.Vector3())
  const tetherLine = useRef<any>(null)
  const tetherBuf = useMemo(() => new Float32Array(6), [])
  const missAt = useRef(-100)
  const pointerHit = useMemo(() => new THREE.Vector3(), [])

  const body = useRef<RapierRigidBody>(null!)
  const visual = useRef<THREE.Group>(null!)
  const mode = useRef<Mode>('idle')
  const history = useRef<{ t: number; x: number; y: number }[]>([])
  const throwAt = useRef(0)
  const guided = useRef(false)
  const assistKind = useRef<'none' | 'magnet' | 'guided'>('none') // analytics: which assist a throw had
  const squash = useRef(0)
  const scored = useRef({ at: 0, from: new THREE.Vector3() })
  const homeK = useRef(-1) // relief B: seconds into the homecoming flight (-1 = not started)
  const hover = useRef(0)
  const hovering = useRef(false)
  // curling satin ribbon, faintly tinted to the foil, its tip resting on the water
  const str = useMemo(() => new BalloonString(index, ['#9DAEFF', '#C9A8FF', '#FFC4B0'][index]), [index])
  useEffect(() => () => str.dispose(), [str])
  const pressLocal = useRef(new THREE.Vector3())
  const press = useRef({ w: 0, v: 0 })

  const setMode = (m: Mode) => {
    mode.current = m
    body.current?.setLinearDamping(m === 'flying' ? 0.22 : 0)
  }

  const launch = (vx: number, vy: number, vz: number, method: 'flick' | 'keyboard' = 'flick') => {
    const p = body.current.translation()
    const misses = store.get().misses
    assistKind.current = guided.current ? 'guided' : misses >= 2 ? 'magnet' : 'none'
    trackThrow(index, method, Math.hypot(vx, vy, vz), predictFlight(p.x, p.y, p.z, vx, vy, vz, misses, predScratch).result === 'in' ? 'in' : 'wide')
    body.current.setLinvel({ x: vx, y: vy, z: vz }, true)
    throwAt.current = now()
    if (live.firstThrowAt === Infinity) live.firstThrowAt = now()
    setMode('flying')
    playThrow(Math.hypot(vx, vy, vz))
  }

  // keyboard / reduced-motion: an assisted throw that always finds the door
  useEffect(() => {
    actions.guided.set(index, () => {
      if (mode.current === 'scored' || mode.current === 'flying') return false
      guided.current = true
      const p = body.current.translation()
      v3.copy(DOOR.center).sub(p as THREE.Vector3).normalize().multiplyScalar(7.5)
      launch(v3.x, v3.y + 2.2, v3.z, 'keyboard')
      return true
    })
    if (import.meta.env.DEV) {
      // dev-only: simulate a flick with a given on-plane pointer velocity (units/s)
      const w = window as any
      w.__throw = w.__throw || {}
      w.__throw[index] = (vx: number, vy: number) => {
        const t = now()
        history.current = [{ t: t - 0.08, x: 0, y: 0 }, { t, x: vx * 0.08, y: vy * 0.08 }]
        mode.current = 'held'
        release()
      }
      // dev-only: grab / release without real pointer input (for testing hold feel)
      w.__grab = w.__grab || {}
      w.__grab[index] = () => {
        plane.constant = -body.current.translation().z
        grabOffset.current.set(0, 0.2, 0)
        history.current = []
        setMode('held')
        squash.current = -0.6
        wobble.current = 0.6
      }
      w.__release = w.__release || {}
      w.__release[index] = () => release()
      w.__probe = w.__probe || {}
      w.__probe[index] = () => {
        const q = body.current.translation(), u = body.current.linvel()
        const r = (n: number) => Math.round(n * 100) / 100
        return `${mode.current} p(${r(q.x)},${r(q.y)},${r(q.z)}) v(${r(u.x)},${r(u.y)},${r(u.z)})`
      }
    }
    return () => void actions.guided.delete(index)
  }, [index])

  const release = () => {
    document.body.style.cursor = ''
    const cur = live.cursor
    if (cur.held === index) {
      cur.held = -1
      cur.releasedAt = now()
      cur.rx = cur.gx
      cur.ry = cur.gy
    }
    const h = history.current
    if (mode.current !== 'held') return setMode('return')
    const lv = h.length < 2 ? null : launchVelocity(h)
    if (!lv) {
      trackDrop(index) // let go without a flick
      return setMode('return')
    }
    // elastic release "snap": squash along the throw, then a jiggle
    squash.current = -Math.min(1, 0.35 + lv.speed * 0.05)
    wobble.current = 1
    launch(lv.vx, lv.vy, lv.vz)
  }

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (store.get().phase !== 'play' || mode.current === 'scored') return
    e.stopPropagation()
    guided.current = false
    plane.constant = -body.current.translation().z
    // hold the balloon where you grabbed it, not by its centre
    grabOffset.current.copy(e.point).sub(body.current.translation() as THREE.Vector3).setZ(0)
    pressLocal.current.copy(meshRef.current.worldToLocal(e.point.clone()))
    pressLocal.current.z = geometry.boundingBox!.max.z * 0.8 // the hit box sits proud of the foil: press onto its front
    live.cursor.held = index
    trackGrab(index)
    history.current = []
    setMode('held')
    squash.current = -0.6
    wobble.current = Math.max(wobble.current, 0.6)
    play('crinkle', { volume: 0.8 })
    document.body.style.cursor = 'grabbing'
    const up = () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      release()
    }
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  useFrame(({ camera, pointer, size }, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30)
    const b = body.current
    if (!b) return
    const t = now()
    const p = b.translation()
    const v = b.linvel()
    const { misses } = store.get()

    switch (mode.current) {
      case 'idle':
      case 'return': {
        // critically-damped-ish spring to a bobbing hover point
        let k = mode.current === 'idle' ? 14 : 3.5
        const c = 2 * Math.sqrt(k) * (mode.current === 'idle' ? 0.55 : 0.9)
        const sm = t - missAt.current
        let hy = home[1] + Math.sin(t * 0.9 + index * 2.1) * 0.09
        let hx = home[0] + Math.sin(t * 0.45 + index) * 0.05
        if (mode.current === 'return') {
          // sulk: brake in mid-air and look back first, then drift home on a lazy, wandering path
          if (sm < 0.9) k = 0.15
          hx += Math.sin(t * 2.1 + index) * 0.45
          hy += Math.sin(t * 1.3) * 0.12
        }
        const cc = k < 1 ? 1.6 : c // braking: plain air drag instead of the homing spring's damping
        const ax = k * (hx - p.x) - cc * v.x
        const ay = k * (hy - p.y) - cc * v.y
        const az = k * (home[2] - p.z) - cc * v.z
        b.setLinvel({ x: v.x + ax * dt, y: v.y + ay * dt, z: v.z + az * dt }, true)
        if (mode.current === 'return' && Math.hypot(hx - p.x, hy - p.y, home[2] - p.z) < 0.25) setMode('idle')
        break
      }
      case 'held': {
        ray.setFromCamera(pointer, camera)
        if (ray.ray.intersectPlane(plane, hit)) {
          hit.y = clamp(hit.y, 0.7, 4.5)
          history.current.push({ t, x: hit.x, y: hit.y })
          if (history.current.length > 12) history.current.shift()
          // soft, slightly under-damped spring from the grab point: the balloon trails your hand,
          // overshoots a touch when you stop, and swings like something with weight (pin 24)
          const tx = hit.x - grabOffset.current.x * 0.6, ty = hit.y - grabOffset.current.y * 0.6, tz = -plane.constant
          const k = 120, c = 2 * Math.sqrt(k) * 0.42
          b.setLinvel({ x: v.x + (k * (tx - p.x) - c * v.x) * dt, y: v.y + (k * (ty - p.y) - c * v.y) * dt, z: v.z + (k * (tz - p.z) - c * v.z) * dt }, true)
          tether.current.set(hit.x, hit.y, tz)
          // publish the "if you let go now" launch for aim previews
          const lv = launchVelocity(history.current)
          const a = live.aim
          a.active = true; a.index = index; a.x = p.x; a.y = p.y; a.z = p.z
          a.vx = lv?.vx ?? 0; a.vy = lv?.vy ?? 0; a.vz = lv?.vz ?? 0; a.speed = lv?.speed ?? 0
        }
        break
      }
      case 'flying': {
        const age = t - throwAt.current
        // buoyant drift: a little sink, plus aim assist after repeated misses
        let ax = 0
        let ay = -0.85
        let az = 0
        // near the door, a soft magnet catches close-enough throws; after 2 misses it reaches further
        const lateral = Math.hypot(p.x - DOOR.center.x, p.y - DOOR.center.y)
        const nearDoor = p.z < DOOR.pos.z + 6.5 && lateral < 3.6
        const assist = guided.current ? 3.2 : misses >= 2 && p.z < -0.5 ? 1.6 : nearDoor ? 1.5 : 0
        if (assist > 0) {
          steer.set(DOOR.center.x - p.x, DOOR.center.y - p.y, DOOR.pos.z - 1 - p.z).normalize()
          const sp = Math.max(Math.hypot(v.x, v.y, v.z), 5)
          ax += (steer.x * sp - v.x) * assist
          ay += (steer.y * sp - v.y) * assist + 0.85
          az += (steer.z * sp - v.z) * assist
        }
        b.setLinvel({ x: v.x + ax * dt, y: v.y + ay * dt, z: v.z + az * dt }, true)
        live.nearDoor = Math.max(live.nearDoor, clamp(1 - (p.z - DOOR.pos.z) / 9, 0, 1) * (lateral < 5 ? 1 : 0.4))

        if (p.z < DOOR.pos.z) {
          const inside = Math.abs(p.x - DOOR.pos.x) < DOOR.width / 2 + 0.2 && p.y - DOOR.pos.y > 0.2 && p.y - DOOR.pos.y < DOOR.height + 0.1
          if (inside) {
            setMode('scored')
            scored.current.at = t
            scored.current.from.set(p.x, p.y, p.z)
            b.setBodyType(KINEMATIC_POSITION, true)
            play('bell', { rate: scoreRate(store.get().cleared), volume: 0.65, reverb: 0.4, jitter: false })
            trackResolved(index, 'score', assistKind.current)
            registerScore()
          } else miss()
        } else {
          const speed = Math.hypot(v.x, v.y, v.z)
          const out = Math.abs(p.x) > 14 || p.y > 10 || p.z > 9
          if (age > 5.5 || out || (age > 1.4 && speed < 0.9)) miss()
        }
        break
      }
      case 'scored': {
        // relief · homecoming: come back out of the door, line up as 404, then drift home to the island
        const hc = !store.get().reduced && live.doneAt < Infinity ? t - live.doneAt - 0.2 - index * 0.35 : -1
        if (hc > 0) {
          if (homeK.current < 0) { b.setEnabled(true); str.reset() }
          homeK.current = hc
          const e1 = 1 - Math.pow(1 - clamp(hc / 2.2, 0, 1), 3)
          const slot = v3b.set(DOOR.pos.x - 2.4 + index * 1.3, DOOR.pos.y + DOOR.height + 0.9 + Math.sin(t * 0.9 + index * 2) * 0.08, DOOR.pos.z + 1.2)
          v3.set(DOOR.pos.x + (index - 1) * 0.3, DOOR.center.y, DOOR.pos.z - 1.5).lerp(slot, e1)
          const s2 = Math.max(0, hc - 3.2)
          if (s2 > 0) {
            // rise first, then drift out over the water and up the island's beam of light
            const f = 1 - Math.exp(-s2 / 9)
            const fe = f * f * (3 - 2 * f)
            dest.set(ISLAND.x - 2 + index * 2, ISLAND.y + 17 + index * 0.6 * (index === 1 ? 1 : 0), ISLAND.z + 1)
            v3.lerp(dest, fe)
            v3.x += Math.sin(t * 0.6 + index) * 0.25 * (1 - fe)
          }
          b.setNextKinematicTranslation(v3)
          break
        }
        const k = Math.min(1, (t - scored.current.at) / 1.3)
        const e = 1 - Math.pow(1 - k, 3)
        v3.copy(scored.current.from).lerp(DOOR.center.clone().setZ(DOOR.pos.z - 3), e)
        b.setNextKinematicTranslation(v3)
        if (k >= 1 && b.isEnabled()) b.setEnabled(false)
        break
      }
    }

    if (mode.current !== 'held' && live.aim.index === index) live.aim.active = false

    // ---- visual layer: inflate intro, tilt, squash, hover sheen ----
    const material = foil.mat
    const g = visual.current
    const ik = clamp((t - live.introAt - INFLATE_DELAY - index * 0.2) / 1.15, 0, 1)
    const infl = store.get().reduced ? ik : easeOutBack(ik)
    const homing = mode.current === 'scored' && homeK.current > 0
    g.visible = ik > 0 && (homing || !(mode.current === 'scored' && t - scored.current.at > 1.3))

    squash.current = THREE.MathUtils.damp(squash.current, 0, 5, dt)
    const held = mode.current === 'held' ? 1 : 0
    // stretch along the drag velocity while held
    const stretchV = held ? clamp(Math.hypot(v.x, v.y) * 0.018, 0, 0.16) : 0
    const sq = squash.current * 0.14 + held * 0.04 - stretchV * (Math.abs(v.y) > Math.abs(v.x) ? 1 : -1)
    const shrink = homing ? 0.7 * (1 - Math.pow(1 - clamp(homeK.current / 1.4, 0, 1), 3)) : mode.current === 'scored' ? 1 - Math.min(1, (t - scored.current.at) / 1.3) : 1
    g.scale.set(
      SCALE * (0.55 + 0.45 * infl) * (1 + sq) * shrink,
      SCALE * (0.55 + 0.45 * infl) * (1 - sq) * shrink,
      SCALE * (0.04 + 0.96 * infl) * (1 + sq) * shrink,
    )
    // ---- character (board pins 2, 4): attention, breath, sag, cheer, nerves ----
    let lookY = 0, lookX = 0, droop = 0, stretch = 0, hop = 0, nerves = 0
    if (!store.get().reduced) {
      const idle = mode.current === 'idle' || mode.current === 'return'
      if (idle && store.get().phase === 'play') {
        // lean toward the cursor, like it's curious about you
        ray.setFromCamera(pointer, camera)
        lookPlane.constant = -p.z
        if (ray.ray.intersectPlane(lookPlane, pointerHit)) {
          lookY = clamp((pointerHit.x - p.x) * 0.18, -0.55, 0.55)
          lookX = clamp(-(pointerHit.y - p.y) * 0.12, -0.3, 0.3)
        }
      }
      // a sibling just made it: turn to watch the door and bounce
      const sinceScore = t - live.lastScoreAt
      if (idle && sinceScore < 2.6) {
        const k = Math.sin(Math.min(1, sinceScore / 2.6) * Math.PI)
        lookY = THREE.MathUtils.lerp(lookY, 0.7, k)
        hop = Math.abs(Math.sin(sinceScore * 7)) * Math.exp(-sinceScore * 1.6) * 0.18
      }
      // after its own miss: deflate a little, droop, then re-inflate
      const sinceMiss = t - missAt.current
      if (sinceMiss < 3.2) {
        const sag = sinceMiss < 0.3 ? sinceMiss / 0.3 : Math.max(0, 1 - (sinceMiss - 1.8) / 1.4)
        droop = sag
      }
      if (sinceMiss < 2.8) {
        // look back at the door it missed… then turn away, head down
        const toDoor = clamp((DOOR.pos.x - p.x) * 0.25, -0.9, 0.9)
        if (sinceMiss < 0.95) { lookY = toDoor; lookX = -0.1 }
        else { lookY = -toDoor * 0.5; lookX = 0.32 * Math.min(1, (sinceMiss - 0.95) / 0.4) * (1 - Math.max(0, (sinceMiss - 2.2) / 0.6)) }
      }
      // nervous shiver as it approaches the door
      if (mode.current === 'flying' && p.z < DOOR.pos.z + 5) nerves = 1 - clamp((p.z - DOOR.pos.z) / 5, 0, 1)
      stretch = hover.current * 0.05
      foil.uniforms.uBreath.value = Math.sin(t * 1.25 + index * 2.4) * (1 - droop)
    } else foil.uniforms.uBreath.value = 0
    wobble.current = THREE.MathUtils.damp(wobble.current, 0, 2.6, dt)
    foil.uniforms.uWobble.value = store.get().reduced ? 0 : wobble.current
    foil.uniforms.uWobblePhase.value = t * 17
    g.scale.y *= 1 + stretch - droop * 0.09
    g.scale.x *= 1 - stretch * 0.4 + droop * 0.03

    g.rotation.z = THREE.MathUtils.damp(g.rotation.z, clamp(-v.x * 0.07, -0.5, 0.5) + Math.sin(t * 0.7 + index) * 0.04 + droop * 0.16 * (index % 2 ? 1 : -1) + Math.sin(t * 38) * 0.045 * nerves, 9, dt)
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, clamp(v.z * 0.03 - v.y * 0.04, -0.4, 0.4) + lookX + droop * 0.22, 6, dt)
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, Math.sin(t * 0.5 + index * 1.3) * 0.08 + held * 0.15 + lookY, 4, dt)

    const hv = hovering.current && mode.current === 'idle' ? 1 : 0
    hover.current = THREE.MathUtils.damp(hover.current, hv, 8, dt)
    g.position.y = hover.current * 0.14
    g.scale.multiplyScalar(1 + hover.current * 0.04)
    material.roughness = 0.16 - hover.current * 0.06
    g.position.y += hop - droop * 0.06

    // ---- cursor: publish the grab point (for the touch light) and this balloon's outline (hover brackets) ----
    const cur = live.cursor
    if (cur.held === index && mode.current !== 'held') cur.held = -1
    const toWorld = (v: THREE.Vector3) => v.multiply(g.scale).applyEuler(g.rotation).add(g.position).add(p as THREE.Vector3)
    const toPx = (v: THREE.Vector3, out: { x: number; y: number }) => {
      v.project(camera)
      out.x = (v.x * 0.5 + 0.5) * size.width
      out.y = (-v.y * 0.5 + 0.5) * size.height
    }
    if (cur.held === index) {
      toWorld(corner.copy(pressLocal.current))
      cur.gwx = corner.x; cur.gwy = corner.y; cur.gwz = corner.z
      const o = { x: 0, y: 0 }
      toPx(corner, o)
      cur.gx = o.x; cur.gy = o.y
    }
    if (cur.over === index) {
      const bb = geometry.boundingBox!
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      const o = { x: 0, y: 0 }
      for (let k = 0; k < 8; k++) {
        corner.set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z)
        toPx(toWorld(corner), o)
        x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y); x1 = Math.max(x1, o.x); y1 = Math.max(y1, o.y)
      }
      Object.assign(cur.rects[index], { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
    }
    // a fingertip dimple while held, which pops back out past flat on release
    const pr = press.current
    const pTarget = mode.current === 'held' && !store.get().reduced ? 1 : 0
    pr.v += (180 * (pTarget - pr.w) - 2 * Math.sqrt(180) * 0.32 * pr.v) * dt
    pr.w += pr.v * dt
    foil.uniforms.uPress.value.set(pressLocal.current.x, pressLocal.current.y, pressLocal.current.z, pr.w)

    // ---- string: curling ribbon down to the water ----
    anchorW.copy(anchor).multiply(g.scale).applyEuler(g.rotation).add(g.position)
    const strVisible = g.visible && (mode.current !== 'scored' || homing)
    str.update(p.x + anchorW.x, p.y + anchorW.y, p.z + anchorW.z, dt, t, strVisible, Math.min(1, ik * 2), clamp(p.x / 6, -0.8, 0.8))
    // a thin taut line from your hand to the grab point
    if (tetherLine.current) {
      const show = mode.current === 'held'
      tetherLine.current.visible = show
      if (show) {
        tetherBuf.set([tether.current.x, tether.current.y, tether.current.z, p.x + grabOffset.current.x * g.scale.x / SCALE, p.y + grabOffset.current.y * g.scale.y / SCALE + g.position.y, p.z])
        tetherLine.current.geometry.setPositions(tetherBuf)
      }
    }
  })

  function miss() {
    missAt.current = now()
    wobble.current = 0.8
    // sulk (board pins 2, 4): a soft thud and a little two-note "aw"
    playMiss()
    trackResolved(index, 'miss', assistKind.current)
    registerMiss()
    guided.current = false
    setMode('return')
  }

  return (
    <>
    <Line ref={tetherLine} points={[[0, -50, 0], [0, -51, 0]]} color="#FFE7C2" lineWidth={1.4} transparent opacity={0.85} dashed={false} />
    <primitive object={str.object} />
    <RigidBody
      ref={body}
      colliders={false}
      position={home}
      lockRotations
      gravityScale={0}
      ccd
      onCollisionEnter={({ other }) => {
        const v = body.current?.linvel()
        const s = v ? Math.hypot(v.x, v.y, v.z) : 0
        squash.current = Math.min(1, 0.3 + s * 0.12)
        wobble.current = Math.max(wobble.current, Math.min(1, 0.25 + s * 0.15))
        if (s > 1.2 && other.rigidBodyObject?.name !== 'floor') play('squeak', { volume: Math.min(0.5, s / 10) })
      }}
    >
      <BallCollider args={[RADIUS]} restitution={0.55} friction={0.1} />
      <group ref={visual}>
        <mesh ref={meshRef} geometry={geometry} material={foil.mat} />
        {/* the grab target: the digit's whole outline, gaps and counters included (the 0's hole, the 4's notch) */}
        <mesh
          position={hitBox.center}
          onPointerDown={onDown}
          onPointerOver={() => {
            hovering.current = true
            live.cursor.over = index
            if (mode.current !== 'held') document.body.style.cursor = 'grab'
          }}
          onPointerOut={() => {
            hovering.current = false
            if (live.cursor.over === index) live.cursor.over = -1
            if (mode.current !== 'held') document.body.style.cursor = ''
          }}
        >
          <boxGeometry args={hitBox.size} />
          <meshBasicMaterial visible={false} />
        </mesh>
        {/* crimped valve tail where the string ties on (board pin 8) */}
        <group position={anchor}>
          {/* pinched neck, a crimp, then the little flared fin of the valve */}
          <mesh position={[0, -0.006, 0]} material={tailMat}>
            <cylinderGeometry args={[0.009, 0.004, 0.016, 10, 1, true]} />
          </mesh>
          <mesh position={[0, -0.016, 0]} material={tailMat}>
            <sphereGeometry args={[0.0048, 10, 8]} />
          </mesh>
          <mesh position={[0, -0.028, 0]} rotation={[0, 0.6, 0.12]} scale={[1, 1, 0.25]} material={tailMat}>
            <coneGeometry args={[0.011, 0.02, 12, 1, false]} />
          </mesh>
        </group>
      </group>
    </RigidBody>
    </>
  )
}

useGLTF.preload('/models/digit_4.glb')
useGLTF.preload('/models/digit_0.glb')
