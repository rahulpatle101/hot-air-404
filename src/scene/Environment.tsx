import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { sample } from '../palette'
import { DOOR } from './config'
import { introStars } from '../introFx'

/* Wave 2 · environment: "Distance" (2026-12-09) — stars, a layered horizon with a lone-tree island, low mist. See ART_DIRECTION.md. */

const NOISE = /* glsl */ `
  float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return vnoise(p)*0.55 + vnoise(p*2.03+7.1)*0.3 + vnoise(p*4.1+3.7)*0.15; }`

const WORLD_VERT = /* glsl */ `varying vec3 vW; varying vec2 vUv;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`

const palette = () => ({
  uTop: { value: new THREE.Color() },
  uBottom: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uP: { value: 0 },
  uTime: { value: 0 },
})
function updatePalette(u: Record<string, THREE.IUniform>) {
  const p = live.progress
  sample('skyTop', p, u.uTop.value)
  sample('skyBottom', p, u.uBottom.value)
  sample('fog', p, u.uFog.value)
  sample('glow', p, u.uGlow.value)
  u.uP.value = p
  u.uTime.value = now()
}

/* ── shared: stars that fade out as the world warms ─────────────────── */
export function Stars() {
  const gl = useThree((s) => s.gl)
  const { geo, mat } = useMemo(() => {
    const N = 900
    const pos = new Float32Array(N * 3)
    const seed = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const el = 0.035 + Math.pow(Math.random(), 1.3) * 1.25
      const az = Math.random() * Math.PI * 2
      const R = 74
      pos.set([Math.cos(el) * Math.sin(az) * R, Math.sin(el) * R, -Math.cos(el) * Math.cos(az) * R], i * 3)
      seed[i] = Math.random()
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uNight: { value: 1 }, uTime: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float seed; uniform float uTime; uniform float uPx; varying float vA; varying vec3 vC;
        void main(){
          float big = step(0.965, seed);
          float el = normalize(position).y;
          vA = (0.25 + 0.75 * fract(seed * 13.7)) * (0.65 + 0.35 * sin(uTime * (0.6 + seed * 2.4) + seed * 60.0));
          vA *= smoothstep(0.03, 0.2, el) + big * 0.4;
          vC = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.88, 0.75), fract(seed * 7.3));
          gl_PointSize = (1.3 + big * 2.2 + fract(seed * 31.0) * 0.8) * uPx;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight; varying float vA; varying vec3 vC;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.1, d);
          gl_FragColor = vec4(vC * a * vA * uNight * 1.3, 1.0); }`,
    })
    return { geo, mat }
  }, [])
  useFrame(() => {
    mat.uniforms.uNight.value = (1 - THREE.MathUtils.smoothstep(live.progress, 0.05, 0.55)) * introStars()
    mat.uniforms.uTime.value = now()
    mat.uniforms.uPx.value = gl.getPixelRatio()
  })
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={-1} />
}

/* ── horizon layers: cloud banks, far islands and a lone-tree island ── */
const BANK = /* glsl */ `
  uniform vec3 uTop, uBottom, uFog, uGlow; uniform float uP, uTime, uSeed, uKind; varying vec2 vUv;
  ${NOISE}
  void main(){
    float x = vUv.x, y = vUv.y;
    float edge = smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
    vec3 c; float a;
    if (uKind < 0.5) {
      // billowy cloud bank
      float top = 0.3 + 0.38 * fbm(vec3(x * 3.0 + uSeed, uTime * 0.008, uSeed)) * edge + 0.06 * sin(x * 7.0 + uSeed);
      float d = y - top;
      a = smoothstep(0.06, -0.1, d) * edge;
      float rim = smoothstep(-0.2, 0.0, d) * a;
      float inner = fbm(vec3(x * 8.0, y * 5.0, uSeed));
      // night: moonlit silhouettes a touch lighter than the sky · dawn: warm rims, lit from below
      vec3 body = mix(uBottom, uTop, 0.35) * mix(1.7, 1.0, uP) * (0.85 + inner * 0.3);
      c = body + mix(uTop * 0.15, uGlow * 0.35, uP) * rim;
      c = mix(uBottom, c, smoothstep(0.0, 0.3, y));   // melts into the horizon
      a *= 0.85;
    } else {
      // island silhouette: a low mound, and (kind 2) a lone tree on top
      float mound = 0.06 + 0.32 * exp(-((x - 0.5) * 3.2) * ((x - 0.5) * 3.2)) * (0.8 + 0.2 * vnoise(vec3(x * 18.0, uSeed, 0.0)));
      float land = step(y, mound) * edge;
      float tree = 0.0;
      if (uKind > 1.5) {
        vec2 p = vec2((x - 0.52) * 2.5, y);      // aspect of the 10×4 card
        tree += step(abs(p.x), 0.012) * step(y, mound + 0.33) * step(mound - 0.02, y);
        vec2 cc = p - vec2(0.0, mound + 0.42);
        float can = length(cc * vec2(0.9, 1.5)) - 0.2;
        can = min(can, length((cc - vec2(-0.14, -0.04)) * vec2(0.9, 1.5)) - 0.13);
        can = min(can, length((cc - vec2(0.15, -0.03)) * vec2(0.9, 1.5)) - 0.14);
        tree += 1.0 - smoothstep(-0.006, 0.006, can);
      }
      a = clamp(land + tree, 0.0, 1.0);
      c = mix(uBottom * 0.45, mix(uBottom, uTop, 0.5) * 0.7, uP);
    }
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
  }`

function Card({ kind, seed, pos, size }: { kind: number; seed: number; pos: [number, number, number]; size: [number, number] }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms: { ...palette(), uSeed: { value: seed }, uKind: { value: kind } },
        vertexShader: WORLD_VERT,
        fragmentShader: BANK,
      }),
    [kind, seed],
  )
  useFrame(() => {
    updatePalette(mat.uniforms)
  })
  return (
    <mesh position={pos} material={mat} renderOrder={kind === 0 ? -0.6 : -0.5}>
      <planeGeometry args={size} />
    </mesh>
  )
}

export function Horizon() {
  // the lone-tree island sits just left of the door, on the horizon: "home" in the distance
  return (
    <group>
      <Card kind={0} seed={1.3} pos={[-30, 6, -76]} size={[56, 16]} />
      <Card kind={0} seed={4.7} pos={[30, 5.4, -76]} size={[50, 14]} />
      <Card kind={0} seed={8.1} pos={[4, 3.8, -78]} size={[40, 10]} />
      <Card kind={1} seed={2.2} pos={[-20, 1.6, -68]} size={[14, 4]} />
      <Card kind={1} seed={5.5} pos={[44, 1.3, -68]} size={[12, 3]} />
      <Card kind={2} seed={3.1} pos={[29, 2.4, -64]} size={[14, 5.6]} />
    </group>
  )
}

/* ── low mist that hugs the water ─────────────────────────────── */
const MIST = /* glsl */ `
  uniform vec3 uTop, uBottom, uFog, uGlow; uniform float uP, uTime, uLayer, uLift; uniform vec3 uCam; uniform vec2 uDoor;
  varying vec3 vW;
  ${NOISE}
  void main(){
    vec2 q = vW.xz * vec2(0.09, 0.32) + vec2(uTime * (0.025 + uLayer * 0.01), uLayer * 5.3);
    float n = vnoise(vec3(q, uTime * 0.03 + uLayer)) * 0.65 + vnoise(vec3(q * 2.3 + 7.1, uLayer)) * 0.35;
    float a = smoothstep(0.35, 0.75, n);
    float d = length(vW.xz - uCam.xz);
    a *= smoothstep(3.0, 9.0, d) * (1.0 - smoothstep(26.0, 42.0, d));
    a *= mix(0.6, 0.3, uP) * (1.0 - uLayer * 0.2);
    float dd = length(vW.xz - uDoor);
    a *= uLift;
    vec3 c = mix(uFog, uBottom, 0.4) * mix(1.6, 1.05, uP) + uGlow * exp(-dd * dd / 30.0) * 0.8;
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
  }`

export function Mist() {
  const camera = useThree((s) => s.camera)
  const mats = useMemo(
    () =>
      [0, 1].map(
        (l) =>
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            fog: false,
            uniforms: { ...palette(), uLayer: { value: l }, uCam: { value: new THREE.Vector3() }, uDoor: { value: new THREE.Vector2(DOOR.pos.x, DOOR.pos.z) }, uLift: { value: 1 } },
            vertexShader: WORLD_VERT,
            fragmentShader: MIST,
          }),
      ),
    [],
  )
  const lift = useRef(1)
  useFrame((_, dt) => {
    // first milestone: the mist lifts
    lift.current = THREE.MathUtils.damp(lift.current, store.get().cleared >= 1 ? 0.3 : 1, 0.8, dt)
    mats.forEach((m) => {
      updatePalette(m.uniforms)
      m.uniforms.uCam.value.copy(camera.position)
      m.uniforms.uLift.value = lift.current
    })
  })
  return (
    <group>
      {mats.map((m, i) => (
        <mesh key={i} material={m} rotation-x={-Math.PI / 2} position={[2, 0.22 + i * 0.45, -14]} renderOrder={1}>
          <planeGeometry args={[90, 50]} />
        </mesh>
      ))}
    </group>
  )
}
