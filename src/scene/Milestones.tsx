import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { sample } from '../palette'
import { DOOR } from './config'

/*
 * Wave 2 · progression: "milestones" (2026-12-09). Each score unlocks something in the world, not just a colour:
 *   1/3 the mist lifts (Environment.tsx) and a lantern lights on the lone-tree island
 *   2/3 the sun breaks the horizon behind the tree, and a path of light draws itself from the island to the door
 *   3/3 home answers back: a soft beam rises from the island
 */

/** Piecewise-linear lookup over the four world states. */
function stops(p: number, v: [number, number, number, number]) {
  const x = THREE.MathUtils.clamp(p, 0, 1) * 3
  const i = Math.min(Math.floor(x), 2)
  return THREE.MathUtils.lerp(v[i], v[i + 1], x - i)
}

function discTexture(soft: number) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(soft, 'rgba(255,255,255,1)')
  grad.addColorStop(Math.min(soft + 0.08, 1), 'rgba(255,255,255,0.25)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/* ── the sun, rising behind the far cloud banks, right of the door ── */
export const SUN_X = 38.5
export const SUN_Z = -79
/** Sun centre height per world state: hidden · glow under the banks · breaking the horizon · low and soft. */
export const sunHeight = (p: number) => stops(p, [-8, -2.6, 0.9, 5.5])

function Sun({ gate }: { gate: () => number }) {
  const disc = useMemo(() => discTexture(0.42), [])
  const glow = useMemo(() => discTexture(0.0), [])
  const g = useRef<THREE.Group>(null!)
  const dm = useRef<THREE.SpriteMaterial>(null!)
  const gm = useRef<THREE.SpriteMaterial>(null!)
  const hm = useRef<THREE.SpriteMaterial>(null!)
  const show = useRef(0)
  useFrame((_, dt) => {
    const p = live.progress
    show.current = THREE.MathUtils.damp(show.current, gate(), 1.2, dt)
    g.current.position.y = sunHeight(p)
    const S = THREE.MathUtils.smoothstep
    dm.current.color.setRGB(1.0, 0.86, 0.62).multiplyScalar((1.5 - 0.4 * THREE.MathUtils.smoothstep(p, 0.7, 1)) * show.current)
    sample('glow', p, gm.current.color)
    gm.current.opacity = (S(p, 0.08, 0.33) * 0.55 + S(p, 0.5, 0.7) * 0.25) * (1 - 0.45 * S(p, 0.75, 1)) * show.current
    sample('glow', p, hm.current.color)
    hm.current.opacity = S(p, 0.15, 0.5) * (1 - 0.6 * S(p, 0.7, 1)) * 0.5 * show.current
  })
  return (
    <group ref={g} position={[SUN_X, -8, SUN_Z]}>
      <sprite scale={70} renderOrder={-0.59}>
        <spriteMaterial ref={hm} map={glow} transparent depthWrite={false} fog={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite scale={22} renderOrder={-0.58}>
        <spriteMaterial ref={gm} map={glow} transparent depthWrite={false} fog={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite scale={7.5} renderOrder={-0.57}>
        <spriteMaterial ref={dm} map={disc} transparent depthWrite={false} fog={false} toneMapped={false} />
      </sprite>
    </group>
  )
}

/* ── one warm light on the lone-tree island: home answers back ── */
export const ISLAND = new THREE.Vector3(29.3, 1.75, -63.9)
function Lantern({ on }: { on: () => number }) {
  const tex = useMemo(() => discTexture(0.0), [])
  const m = useRef<THREE.SpriteMaterial>(null!)
  const core = useRef<THREE.SpriteMaterial>(null!)
  const a = useRef(0)
  useFrame((_, dt) => {
    a.current = THREE.MathUtils.damp(a.current, on(), 1.6, dt)
    const t = now()
    const flicker = 0.88 + 0.08 * Math.sin(t * 7.3) + 0.04 * Math.sin(t * 13.1)
    m.current.opacity = a.current * 0.7 * flicker * (1 - live.progress * 0.5)
    core.current.opacity = a.current * flicker
  })
  return (
    <group position={ISLAND}>
      <sprite scale={10} renderOrder={-0.4}>
        <spriteMaterial ref={m} map={tex} color="#FFB45A" transparent depthWrite={false} fog={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite scale={1.3} renderOrder={-0.39}>
        <spriteMaterial ref={core} map={tex} color={new THREE.Color(2.2, 1.6, 0.9)} transparent depthWrite={false} fog={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  )
}

/* ── a path of light drawing itself across the water, island → door ── */
const PATH = /* glsl */ `
  uniform vec3 uColor; uniform float uReveal, uTime, uStrength; varying vec2 vUv;
  void main(){
    float x = abs(vUv.x - 0.5) * 2.0;
    float v = vUv.y;                                   // 0 at the island → 1 at the door
    float core = exp(-x * x * 18.0) + exp(-x * x * 3.0) * 0.35;
    float drawn = smoothstep(uReveal, uReveal - 0.04, v);
    float pulses = 0.65 + 0.35 * sin(v * 60.0 - uTime * 3.0);
    float ends = smoothstep(0.0, 0.03, v) * smoothstep(1.0, 0.96, v);
    gl_FragColor = vec4(uColor * core * drawn * pulses * ends * uStrength, 1.0);
  }`
function LightPath({ reveal }: { reveal: () => number }) {
  const { geo, pos, rotZ } = useMemo(() => {
    const a = new THREE.Vector3(ISLAND.x, 0.03, ISLAND.z + 1)
    const b = new THREE.Vector3(DOOR.pos.x + 1.2, 0.03, DOOR.pos.z + 2.2)   // lands at the threshold, in view
    const len = a.distanceTo(b)
    const geo = new THREE.PlaneGeometry(2.4, len)
    const dir = b.clone().sub(a).normalize()
    return { geo, pos: a.clone().lerp(b, 0.5), rotZ: Math.atan2(dir.x, dir.z) + Math.PI }
  }, [])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uColor: { value: new THREE.Color() }, uReveal: { value: 0 }, uTime: { value: 0 }, uStrength: { value: 1 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        fragmentShader: PATH,
      }),
    [],
  )
  useFrame(() => {
    sample('glow', live.progress, mat.uniforms.uColor.value)
    mat.uniforms.uReveal.value = reveal() * 1.06
    mat.uniforms.uTime.value = now()
    mat.uniforms.uStrength.value = 2.4 - live.progress * 0.9
  })
  // plane +Y runs island → door after this rotation, so uv.y = 0 sits at the island
  return <mesh geometry={geo} material={mat} position={pos} rotation={[-Math.PI / 2, 0, rotZ]} renderOrder={1} />
}

/* ── home blooms: a soft beam rising from the island ── */
const BEAM = /* glsl */ `
  uniform vec3 uColor; uniform float uA; varying vec2 vUv;
  void main(){
    float x = abs(vUv.x - 0.5) * 2.0;
    float a = exp(-x * x * 6.0) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.04, vUv.y);
    gl_FragColor = vec4(uColor * a * uA, 1.0);
  }`
function HomeBeam({ on }: { on: () => number }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        fog: false,
        uniforms: { uColor: { value: new THREE.Color() }, uA: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        fragmentShader: BEAM,
      }),
    [],
  )
  const a = useRef(0)
  useFrame((_, dt) => {
    a.current = THREE.MathUtils.damp(a.current, on(), 0.9, dt)
    mat.uniforms.uColor.value.setRGB(1.0, 0.85, 0.6)
    mat.uniforms.uA.value = a.current * 0.9
  })
  return (
    <mesh material={mat} position={[ISLAND.x, ISLAND.y + 14, ISLAND.z - 0.5]} renderOrder={-0.35}>
      <planeGeometry args={[3.2, 28]} />
    </mesh>
  )
}

/** World time when each milestone was reached (scores arrive in order). */
function useMilestones() {
  const at = useRef([-1, -1, -1, -1])
  useFrame(() => {
    const c = store.get().cleared
    for (let k = 1; k <= 3; k++) if (c >= k && at.current[k] < 0) at.current[k] = now() + 0.45
    for (let k = c + 1; k <= 3; k++) at.current[k] = -1
  })
  return (k: number, dur = 1.4) => {
    const t0 = at.current[k]
    if (t0 < 0) return 0
    return THREE.MathUtils.clamp((now() - t0) / dur, 0, 1)
  }
}

export function Milestones() {
  const m = useMilestones()
  return (
    <>
      <Sun gate={() => m(2)} />
      <Lantern on={() => m(1)} />
      <LightPath reveal={() => m(2, 1.8)} />
      <HomeBeam on={() => m(3)} />
    </>
  )
}
