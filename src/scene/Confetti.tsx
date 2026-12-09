import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { DOOR } from './config'

/**
 * Score "confetti" (2026-12-09): light, not confetti. Each score, the door breathes out warm motes that
 * drift low over the water toward you (doubled in its reflection), then rise slowly and settle into the
 * night sky as new stars, echoing the intro, where the 404's dots became the stars. They fade with the
 * others as day comes. The bell rings and glints stay in Burst.tsx.
 */
export function Confetti() {
  return <Motes />
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/** Score watcher: calls fn(scoreNumber 1..3) once per new score. */
function useOnScore(fn: (n: number) => void) {
  const seen = useRef(live.lastScoreAt)
  const ref = useRef(fn)
  ref.current = fn
  useFrame(() => {
    if (live.lastScoreAt !== seen.current) {
      seen.current = live.lastScoreAt
      if (live.lastScoreAt > 0) ref.current(store.get().cleared)
    }
  })
}

const MOTES = 60 // per score

function Motes() {
  const N = MOTES * 3
  const st = useMemo(
    () =>
      Array.from({ length: N }, () => ({
        on: false, born: 0, dur: 1, phase: 0, size: 0,
        a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(),
      })),
    [N],
  )
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1))
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1))
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
    return g
  }, [N])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uPx: { value: 800 } },
        vertexShader: /* glsl */ `
          attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
          uniform float uPx; varying float vA; varying vec3 vC;
          void main(){
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = max(1.5, aSize * uPx / -mv.z);
            vA = aAlpha; vC = aColor;
          }`,
        fragmentShader: /* glsl */ `
          varying float vA; varying vec3 vC;
          void main(){
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float d2 = dot(p, p);
            float v = exp(-d2 * 5.0) * 0.55 + exp(-d2 * 28.0);
            v *= 1.0 - smoothstep(0.75, 1.0, sqrt(d2));
            gl_FragColor = vec4(vC * v * vA, v * vA);
          }`,
      }),
    [],
  )
  const warm = useMemo(() => new THREE.Color('#FFD39A'), [])
  const star = useMemo(() => new THREE.Color('#EEF1FF'), [])
  const col = useMemo(() => new THREE.Color(), [])
  const P = useMemo(() => new THREE.Vector3(), [])

  useOnScore((n) => {
    if (store.get().reduced) return // reduced motion keeps only the bell rings and glints
    const slot = (n - 1) % 3
    const c = DOOR.center
    for (let j = 0; j < MOTES; j++) {
      const m = st[slot * MOTES + j]
      m.on = true
      m.born = now() + rnd(0, 0.9)
      m.dur = rnd(5.5, 8.5)
      m.phase = rnd(0, Math.PI * 2)
      m.size = rnd(0.13, 0.22)
      // out of the doorway…
      m.a.set(c.x + rnd(-0.45, 0.45) * DOOR.width, DOOR.pos.y + rnd(0.6, DOOR.height - 0.4), DOOR.pos.z + 0.3)
      // …low over the water toward you…
      m.b.set(c.x + rnd(-6, 3), rnd(0.3, 1.1), DOOR.pos.z + rnd(5, 10))
      // …then up into the night sky, as a new star
      const el = rnd(0.16, 0.62), az = rnd(-0.45, 0.5)
      const R = 70
      m.c.set(Math.cos(el) * Math.sin(az) * R, Math.sin(el) * R, -Math.cos(el) * Math.cos(az) * R)
    }
  })

  useFrame((state) => {
    const t = now()
    const pos = geo.attributes.position as THREE.BufferAttribute
    const size = geo.attributes.aSize as THREE.BufferAttribute
    const alpha = geo.attributes.aAlpha as THREE.BufferAttribute
    const color = geo.attributes.aColor as THREE.BufferAttribute
    // the new stars fade with the others as day comes
    const night = 1 - THREE.MathUtils.smoothstep(live.progress, 0.5, 0.95)
    for (let i = 0; i < N; i++) {
      const m = st[i]
      const a = t - m.born
      if (!m.on || a < 0) {
        alpha.setX(i, 0)
        continue
      }
      const u = Math.min(1, a / m.dur)
      // two legs: drift out of the door low over the water (40%), then rise slowly into the sky
      const u1 = Math.min(1, u / 0.4), u2 = Math.max(0, (u - 0.4) / 0.6)
      if (u < 0.4) P.copy(m.a).lerp(m.b, 1 - Math.pow(1 - u1, 2))
      else P.copy(m.b).lerp(m.c, u2 * u2 * (3 - 2 * u2))
      const e = u2 * u2 * (3 - 2 * u2)
      P.x += Math.sin(a * 1.4 + m.phase) * 0.35 * (1 - u)
      P.y += Math.sin(a * 2.1 + m.phase * 2) * 0.08 * (1 - u)
      pos.setXYZ(i, P.x, P.y, P.z)
      // shrinks to star size far away (a ~4px point), warm → starlight
      size.setX(i, THREE.MathUtils.lerp(m.size, 0.55, e))
      const tw = u < 1 ? 0.75 + 0.25 * Math.sin(a * 7 + m.phase) : 0.55 + 0.45 * Math.sin(a * 1.7 + m.phase * 3)
      alpha.setX(i, Math.min(1, a / 0.35) * tw * (u < 1 ? 1 : night) * (u > 0.5 ? 0.85 : 1))
      col.copy(warm).lerp(star, THREE.MathUtils.smoothstep(u, 0.45, 0.95)).multiplyScalar(u < 0.5 ? 3.6 : 2.6)
      color.setXYZ(i, col.r, col.g, col.b)
    }
    pos.needsUpdate = size.needsUpdate = alpha.needsUpdate = color.needsUpdate = true
    const cam = state.camera as THREE.PerspectiveCamera
    mat.uniforms.uPx.value = (state.size.height * state.viewport.dpr) / (2 * Math.tan((cam.fov * Math.PI) / 360))
  })

  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={4} />
}
