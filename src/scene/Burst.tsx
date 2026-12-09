import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { sample } from '../palette'
import { DOOR } from './config'

/**
 * The "you got one home" moment, built from the world's own vocabulary:
 *  · BELL RINGS  two soft rings breathing out of the door, staggered like the bowl's beating partials
 *  · GLINTS      the intro's four-point star, popping around the frame
 *  · LIGHT       the door breathes out motes that become stars (Confetti.tsx)
 * Each score escalates (1 → 2 → 3).
 */

const GLINTS = 14

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

export function ScoreBurst() {
  const seenAt = useRef(-100)
  const tier = useRef(1)

  /* ---------------- bell rings ---------------- */
  const ringMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uAge: { value: 99 }, uColor: { value: new THREE.Color() }, uScale: { value: 1 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uAge; uniform vec3 uColor; uniform float uScale;
          varying vec2 vUv;
          float ring(float r, float age, float w){
            if (age < 0.0) return 0.0;
            float R = (1.0 - exp(-age * 2.6)) * 0.92;            // eases out like a struck bowl
            float fade = exp(-age * 1.5) * smoothstep(0.0, 0.06, age);
            float d = (r - R) / (w * (1.0 + age * 1.4));        // thickens as it spreads
            return exp(-d * d) * fade;
          }
          void main(){
            // slightly squashed: reads as a ring lying in the misty air, not a UI circle
            vec2 p = vUv * vec2(1.0, 1.18);
            float r = length(p);
            float a = ring(r, uAge, 0.035) + 0.6 * ring(r, uAge - 0.16, 0.05);
            a *= smoothstep(1.0, 0.85, r) * uScale;
            gl_FragColor = vec4(uColor * a, a);
          }`,
      }),
    [],
  )

  /* ---------------- glints (four-point stars, custom sprite shader) ---------------- */
  const sparks = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GLINTS * 3), 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(GLINTS), 1))
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(GLINTS), 1))
    g.setAttribute('aRot', new THREE.BufferAttribute(new Float32Array(GLINTS), 1))
    const st = Array.from({ length: GLINTS }, () => ({ base: new THREE.Vector3(), delay: 99, life: 0, size: 0, rot: 0 }))
    return { g, st }
  }, [])
  const sparkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uPx: { value: 800 }, uColor: { value: new THREE.Color() } },
        vertexShader: /* glsl */ `
          attribute float aSize; attribute float aAlpha; attribute float aRot;
          uniform float uPx;
          varying float vAlpha; varying float vRot;
          void main(){
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = aSize * uPx / -mv.z;
            vAlpha = aAlpha; vRot = aRot;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vAlpha; varying float vRot;
          void main(){
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float c = cos(vRot), s = sin(vRot);
            p = mat2(c, -s, s, c) * p;
            float d2 = dot(p, p);
            // four-point star: hot core + two thin tapered rays + a faint diagonal pair
            float core = exp(-d2 * 40.0);
            float rays = exp(-abs(p.y) * 46.0) * pow(max(0.0, 1.0 - abs(p.x)), 2.0)
                       + exp(-abs(p.x) * 46.0) * pow(max(0.0, 1.0 - abs(p.y)), 2.0);
            vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p;
            float diag = exp(-abs(q.y) * 70.0) * pow(max(0.0, 1.0 - abs(q.x) * 1.8), 3.0)
                       + exp(-abs(q.x) * 70.0) * pow(max(0.0, 1.0 - abs(q.y) * 1.8), 3.0);
            float a = (core * 1.6 + rays + diag * 0.35) * vAlpha;
            gl_FragColor = vec4(uColor * a, a);
          }`,
      }),
    [],
  )

  const tmp = useMemo(() => ({ glow: new THREE.Color(), hot: new THREE.Color('#FFF6E6') }), [])

  function trigger() {
    const cleared = Math.max(1, store.get().cleared)
    tier.current = cleared
    const c = DOOR.center
    const glints = Math.round(GLINTS * [0, 0.5, 0.75, 1][Math.min(3, cleared)])
    sparks.st.forEach((s, i) => {
      const on = i < glints
      // on the doorframe outline + a few in the air around it
      const hw = DOOR.width / 2, hh = DOOR.height
      if (Math.random() < 0.7) {
        const t = Math.random()
        const e = (Math.random() * 3) | 0 // left post, right post, lintel
        if (e === 0) s.base.set(DOOR.pos.x - hw, DOOR.pos.y + t * hh, DOOR.pos.z + 0.1)
        else if (e === 1) s.base.set(DOOR.pos.x + hw, DOOR.pos.y + t * hh, DOOR.pos.z + 0.1)
        else s.base.set(DOOR.pos.x + (t - 0.5) * DOOR.width, DOOR.pos.y + hh, DOOR.pos.z + 0.1)
      } else s.base.set(c.x + rnd(-2.4, 2.4), c.y + rnd(-1, 2.6), DOOR.pos.z + rnd(0.5, 2))
      s.delay = on ? rnd(0.02, 0.75) : 99
      s.life = rnd(0.45, 0.8)
      s.size = rnd(0.9, 1.7)
      s.rot = rnd(-0.25, 0.25)
      if (i === 0) {
        // one hero glint right at the threshold, first and biggest
        s.base.set(c.x, c.y + 0.4, DOOR.pos.z + 0.4)
        s.delay = 0
        s.life = 0.9
        s.size *= 1.6
      }
    })
  }

  const ring = useRef<THREE.Mesh>(null!)

  useFrame((state) => {
    if (live.lastScoreAt !== seenAt.current) {
      seenAt.current = live.lastScoreAt
      if (live.lastScoreAt > 0) trigger()
    }
    const age = now() - live.lastScoreAt
    const p = live.progress
    sample('glow', p, tmp.glow)

    /* rings */
    ringMat.uniforms.uAge.value = age
    ringMat.uniforms.uColor.value.copy(tmp.glow).lerp(tmp.hot, 0.35).multiplyScalar(1.6 * (1 - p * 0.45))
    ringMat.uniforms.uScale.value = [0, 0.75, 0.9, 1.15][Math.min(3, tier.current)]
    ring.current.scale.setScalar([0, 4.2, 5, 6.4][Math.min(3, tier.current)])
    ring.current.visible = age < 3

    /* glints: pop with a fast attack and overshoot, then twinkle out with a little spin */
    const g = sparks.g
    const pos = g.attributes.position as THREE.BufferAttribute
    const size = g.attributes.aSize as THREE.BufferAttribute
    const alpha = g.attributes.aAlpha as THREE.BufferAttribute
    const rot = g.attributes.aRot as THREE.BufferAttribute
    for (let i = 0; i < GLINTS; i++) {
      const s = sparks.st[i]
      const a = age - s.delay
      if (a < 0 || a > s.life) {
        alpha.setX(i, 0)
        continue
      }
      const u = a / s.life
      const pop = Math.sin(Math.min(1, u * 3.2) * Math.PI * 0.5) * (1 - THREE.MathUtils.smoothstep(u, 0.35, 1))
      pos.setXYZ(i, s.base.x, s.base.y, s.base.z)
      size.setX(i, s.size * (0.3 + pop))
      alpha.setX(i, pop * (0.85 + 0.15 * Math.sin(a * 60)))
      rot.setX(i, s.rot + u * 0.6)
    }
    pos.needsUpdate = size.needsUpdate = alpha.needsUpdate = rot.needsUpdate = true
    sparkMat.uniforms.uColor.value.copy(tmp.hot).lerp(tmp.glow, 0.3).multiplyScalar(2.2)
    const cam = state.camera as THREE.PerspectiveCamera
    sparkMat.uniforms.uPx.value = (state.size.height * state.viewport.dpr) / (2 * Math.tan((cam.fov * Math.PI) / 360))
  })

  return (
    <>
      <mesh ref={ring} position={[DOOR.center.x, DOOR.center.y, DOOR.pos.z + 0.35]} material={ringMat} renderOrder={2}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <points geometry={sparks.g} material={sparkMat} frustumCulled={false} renderOrder={4} />
    </>
  )
}
