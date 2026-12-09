import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now } from '../store'
import { sample } from '../palette'
import { playPlip } from '../sfx'

/**
 * Balloon strings (2026-12-09): a curling ribbon whose tip rests on the water.
 * One verlet rope per balloon. The top run is straight, satin ribbon that twists slowly as it turns to the
 * light; the bottom is scissor-curled — those segments are springs that stretch when the balloon is yanked
 * and recoil. The tip lies on the mirror water: slow rings at rest, a trail of rings when dragged, and a
 * plip (then a drip) when a throw lifts it off.
 */
const CFG = {
  n: 22, // points
  seg: 0.058, // straight segment length
  curlFrom: 13, // first curled segment
  curlRest: 0.048, // chord of a relaxed curl segment
  curlLen: 0.2, // ribbon length inside one curl segment (one loop)
  drag: 1.7, // air drag (1/s)
  wind: 0.8,
  g: 5,
}
type Cfg = typeof CFG
const WATER_Y = 0.006
const CURL_K = 900
const TAU = Math.PI * 2

const tmp = new THREE.Vector3()
const tmp2 = new THREE.Vector3()
const ss = THREE.MathUtils.smoothstep

export class BalloonString {
  readonly object = new THREE.Group()
  readonly cfg: Cfg = CFG
  readonly p: THREE.Vector3[]
  readonly q: THREE.Vector3[]
  private acc: THREE.Vector3[]
  private w: number[]
  private init = false
  private view: RibbonView
  private wet = { on: false, last: new THREE.Vector3(), nextIdle: 0, dripAt: Infinity, drip: new THREE.Vector3(), prevY: 1 }

  constructor(readonly index: number, tint: string) {
    const c = CFG
    this.p = Array.from({ length: c.n }, () => new THREE.Vector3())
    this.q = Array.from({ length: c.n }, () => new THREE.Vector3())
    this.acc = Array.from({ length: c.n }, () => new THREE.Vector3())
    this.w = this.p.map((_, i) => (i === 0 ? 0 : 1))
    this.view = new RibbonView(this, index, tint)
    this.object.add(this.view.object)
  }

  reset() {
    this.init = false
  }

  restLen(i: number) {
    return i >= this.cfg.curlFrom ? this.cfg.curlRest : this.cfg.seg
  }

  update(ax: number, ay: number, az: number, dt: number, t: number, visible: boolean, opacity: number, pan: number) {
    const { p, q } = this
    if (!this.init) {
      let y = ay
      p.forEach((pt, i) => {
        pt.set(ax, y, az)
        y -= this.restLen(i)
        pt.y = Math.max(pt.y, WATER_Y)
      })
      q.forEach((pt, i) => pt.copy(p[i]))
      this.init = true
      this.wet.on = false
    }
    const sub = 3
    const h = dt / sub
    for (let s = 0; s < sub; s++) {
      // anchor moves smoothly across substeps so a fast throw drags the string instead of teleporting it
      p[0].lerp(tmp.set(ax, ay, az), (s + 1) / sub)
      this.step(h, t)
    }
    p[0].set(ax, ay, az)
    this.ripples(dt, t, pan)
    this.object.visible = visible
    if (visible) this.view.update(t, opacity)
  }

  private step(h: number, t: number) {
    const { p, q, acc, w, cfg } = this
    const n = cfg.n
    // breeze: slow gusts that build as the world warms; lower points feel it more
    const gust = (0.55 + 0.45 * Math.sin(t * 0.31 + this.index * 1.9)) * (0.35 + live.progress * 0.65) * cfg.wind
    const wx = (0.5 + Math.sin(t * 0.47 + this.index) * 0.6) * gust
    const wz = Math.cos(t * 0.29 + this.index * 2.3) * 0.35 * gust
    for (let i = 0; i < n; i++) acc[i].set(0, -cfg.g, 0)
    // curled ribbon segments are springs: they stretch when yanked and recoil
    for (let i = cfg.curlFrom; i < n - 1; i++) {
      tmp.copy(p[i + 1]).sub(p[i])
      const d = tmp.length() || 1e-5
      tmp.multiplyScalar((CURL_K * (d - cfg.curlRest)) / d)
      acc[i].addScaledVector(tmp, w[i])
      acc[i + 1].addScaledVector(tmp, -w[i + 1])
    }
    const damp = Math.exp(-cfg.drag * h)
    for (let i = 1; i < n; i++) {
      const pt = p[i]
      const f = i / (n - 1)
      acc[i].x += wx * f
      acc[i].z += wz * f
      tmp.copy(pt).sub(q[i]).multiplyScalar(damp)
      q[i].copy(pt)
      pt.add(tmp).addScaledVector(acc[i], h * h)
    }
    for (let it = 0; it < 6; it++) {
      for (let i = 0; i < n - 1; i++) {
        const a = p[i], b = p[i + 1]
        tmp.copy(b).sub(a)
        const d = tmp.length() || 1e-5
        const curl = i >= cfg.curlFrom
        const rest = curl ? cfg.curlLen * 0.92 : cfg.seg
        if (curl && d <= rest) continue // a curl can stretch until its ribbon runs straight
        const wa = w[i], wb = w[i + 1]
        const c = (d - rest) / d / (wa + wb)
        a.addScaledVector(tmp, c * wa)
        b.addScaledVector(tmp, -c * wb)
      }
      for (let i = 1; i < n; i++) {
        const pt = p[i]
        if (pt.y < WATER_Y) {
          pt.y = WATER_Y
          // surface drag: what lies on the water slides, it doesn't skate
          q[i].x += (pt.x - q[i].x) * 0.3
          q[i].z += (pt.z - q[i].z) * 0.3
          q[i].y = pt.y
        }
      }
    }
  }

  /** The tip rests on the water — idle rings, a wake when dragged, a plip when it lifts off. */
  private ripples(dt: number, t: number, pan: number) {
    const tip = this.p[this.cfg.n - 1]
    const s = this.wet
    const vy = (tip.y - s.prevY) / Math.max(dt, 1e-4)
    s.prevY = tip.y
    if (!s.on && tip.y <= WATER_Y + 0.004) {
      s.on = true
      s.last.copy(tip)
      s.nextIdle = t + 0.6 + Math.random()
      if (vy < -0.5) {
        ripplePool.emit(tip.x, tip.z, Math.min(1, -vy * 0.4))
        playPlip(Math.min(1, -vy * 0.2), pan)
      }
    } else if (s.on && tip.y > 0.05) {
      s.on = false
      ripplePool.emit(tip.x, tip.z, 1)
      playPlip(0.7, pan)
      s.dripAt = t + 0.28 + Math.random() * 0.2
      s.drip.copy(tip)
    }
    if (s.on) {
      const moved = Math.hypot(tip.x - s.last.x, tip.z - s.last.z)
      if (moved > 0.07) {
        ripplePool.emit(tip.x, tip.z, Math.min(1, 0.3 + moved / dt * 0.05))
        s.last.copy(tip)
        s.nextIdle = t + 1.6 + Math.random() * 1.2
      } else if (t > s.nextIdle) {
        ripplePool.emit(tip.x, tip.z, 0.45)
        s.nextIdle = t + 1.9 + Math.random() * 1.6
      }
    }
    if (t > s.dripAt) {
      s.dripAt = Infinity
      ripplePool.emit(s.drip.x, s.drip.z, 0.35)
      playPlip(0.15, pan)
    }
  }

  dispose() {
    this.view.dispose()
  }
}

/* ------------------------------------------------------------------ ribbon mesh */

class RibbonView {
  readonly object = new THREE.Group()
  private curve: THREE.CatmullRomCurve3
  private geo = new THREE.BufferGeometry()
  private mat: THREE.MeshPhysicalMaterial
  private K: number
  private c: THREE.Vector3[]
  private v: THREE.Vector3[]
  private W: THREE.Vector3[]
  private u: number[]

  constructor(private s: BalloonString, private index: number, tint: string) {
    this.curve = new THREE.CatmullRomCurve3(s.p, false, 'catmullrom', 0.5)
    const { n, curlFrom } = s.cfg
    // a few samples per straight segment, many per curl (one full loop each)
    const u: number[] = []
    for (let i = 0; i < n - 1; i++) {
      const per = i >= curlFrom ? 20 : 4
      for (let k = 0; k < per; k++) u.push((i + k / per) / (n - 1))
    }
    u.push(1)
    this.u = u
    const K = (this.K = u.length)
    this.c = u.map(() => new THREE.Vector3())
    this.v = u.map(() => new THREE.Vector3())
    this.W = u.map(() => new THREE.Vector3())
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(K * 2 * 3), 3))
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(K * 2 * 3), 3))
    const idx: number[] = []
    for (let i = 0; i < K - 1; i++) {
      const a = i * 2
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    this.geo.setIndex(idx)
    const col = new THREE.Color('#F3ECF4').lerp(new THREE.Color(tint), 0.22)
    this.mat = new THREE.MeshPhysicalMaterial({
      color: col,
      roughness: 0.32,
      metalness: 0.3,
      sheen: 1,
      sheenRoughness: 0.25,
      sheenColor: new THREE.Color('#ffffff'),
      side: THREE.DoubleSide,
      transparent: true,
      emissive: new THREE.Color(),
      envMapIntensity: 1.3,
    })
    const mesh = new THREE.Mesh(this.geo, this.mat)
    mesh.frustumCulled = false
    this.object.add(mesh)
  }

  update(t: number, opacity: number) {
    const { K, c, v, W, u, s } = this
    const { n, curlFrom, curlLen } = s.cfg
    const p = s.p
    // curl radius from how stretched each curl segment is: ribbon length² = chord² + loop circumference²
    const rad = (i: number) => {
      if (i < curlFrom || i >= n - 1) return 0
      const d = p[i].distanceTo(p[i + 1])
      return Math.min(0.045, Math.sqrt(Math.max(0, curlLen * curlLen - d * d)) / TAU)
    }
    const nodeR = (i: number) => (i <= curlFrom ? 0 : i >= n - 1 ? rad(n - 2) * 0.85 : (rad(i - 1) + rad(i)) * 0.5)
    for (let i = 0; i < K; i++) this.curve.getPoint(u[i], c[i])
    const T = new THREE.Vector3(), N = new THREE.Vector3(1, 0, 0), B = new THREE.Vector3()
    for (let i = 0; i < K; i++) {
      T.copy(c[Math.min(K - 1, i + 1)]).sub(c[Math.max(0, i - 1)]).normalize()
      N.addScaledVector(T, -N.dot(T))
      if (N.lengthSq() < 1e-6) N.set(0, 0, 1).addScaledVector(T, -T.z)
      N.normalize()
      B.crossVectors(T, N)
      const x = u[i] * (n - 1) // position in segments
      const seg = Math.min(n - 2, Math.floor(x))
      const fr = x - seg
      const r = THREE.MathUtils.lerp(nodeR(seg), nodeR(seg + 1), fr)
      const th = Math.max(0, x - curlFrom) * TAU + this.index * 1.3
      v[i].copy(c[i]).addScaledVector(N, Math.cos(th) * r).addScaledVector(B, Math.sin(th) * r)
      v[i].y = Math.max(v[i].y, WATER_Y) // coils that reach the water rest on it
      // width: twists slowly along the straight run, then lies along the coil's axis like real curled ribbon
      const tw = x * 0.9 + t * 0.35 + this.index * 1.7
      W[i].copy(N).multiplyScalar(Math.cos(tw)).addScaledVector(B, Math.sin(tw))
      const k = ss(x, curlFrom - 0.8, curlFrom + 0.5)
      W[i].lerp(T, k).normalize()
    }
    const pos = this.geo.attributes.position as THREE.BufferAttribute
    const nor = this.geo.attributes.normal as THREE.BufferAttribute
    const hw = 0.0068
    for (let i = 0; i < K; i++) {
      tmp.copy(v[Math.min(K - 1, i + 1)]).sub(v[Math.max(0, i - 1)])
      tmp2.crossVectors(tmp, W[i])
      if (tmp2.lengthSq() < 1e-12) tmp2.set(0, 0, 1)
      tmp2.normalize()
      pos.setXYZ(i * 2, v[i].x + W[i].x * hw, v[i].y + W[i].y * hw, v[i].z + W[i].z * hw)
      pos.setXYZ(i * 2 + 1, v[i].x - W[i].x * hw, v[i].y - W[i].y * hw, v[i].z - W[i].z * hw)
      nor.setXYZ(i * 2, tmp2.x, tmp2.y, tmp2.z)
      nor.setXYZ(i * 2 + 1, tmp2.x, tmp2.y, tmp2.z)
    }
    pos.needsUpdate = true
    nor.needsUpdate = true
    this.mat.opacity = opacity
    sample('orb', live.progress, this.mat.emissive).multiplyScalar(0.12 * (1 - live.progress * 0.7))
  }

  dispose() {
    this.geo.dispose()
    this.mat.dispose()
  }
}

/* ------------------------------------------------------------------ ripple rings on the water */

const MAX_RIPPLES = 48
const RIPPLE_R = 0.9
const ripplePool = {
  mesh: null as THREE.InstancedMesh | null,
  head: 0,
  emit(x: number, z: number, amp: number) {
    const m = this.mesh
    if (!m) return
    const i = this.head++ % MAX_RIPPLES
    m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.012, z))
    const g = m.geometry
    ;(g.attributes.aBirth as THREE.InstancedBufferAttribute).setX(i, now())
    ;(g.attributes.aAmp as THREE.InstancedBufferAttribute).setX(i, amp)
    g.attributes.aBirth.needsUpdate = true
    g.attributes.aAmp.needsUpdate = true
    m.instanceMatrix.needsUpdate = true
  },
}

export function Ripples() {
  const mesh = useMemo(() => {
    const g = new THREE.PlaneGeometry(RIPPLE_R * 2, RIPPLE_R * 2).rotateX(-Math.PI / 2)
    g.setAttribute('aBirth', new THREE.InstancedBufferAttribute(new Float32Array(MAX_RIPPLES).fill(-99), 1))
    g.setAttribute('aAmp', new THREE.InstancedBufferAttribute(new Float32Array(MAX_RIPPLES), 1))
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        attribute float aBirth; attribute float aAmp;
        uniform float uTime;
        varying vec2 vUv; varying float vAge; varying float vAmp;
        void main(){
          vUv = uv; vAge = uTime - aBirth; vAmp = aAmp;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv; varying float vAge; varying float vAmp;
        void main(){
          if (vAge < 0.0 || vAge > 4.0) discard;
          float d = length(vUv - 0.5) * 2.0 * ${RIPPLE_R.toFixed(2)};
          float r = 0.03 + vAge * 0.34 * (1.0 - vAge * 0.09);
          float w = 0.010 + vAge * 0.012;
          float k1 = (d - r) / w, k2 = (d - r * 0.6) / w; float ring = exp(-k1 * k1) + 0.45 * exp(-k2 * k2);
          float fade = exp(-vAge * 1.15) * smoothstep(${RIPPLE_R.toFixed(2)}, ${(RIPPLE_R * 0.55).toFixed(2)}, d);
          gl_FragColor = vec4(uColor * ring * fade * vAmp * 0.55, 1.0);
        }`,
    })
    const m = new THREE.InstancedMesh(g, mat, MAX_RIPPLES)
    m.frustumCulled = false
    for (let i = 0; i < MAX_RIPPLES; i++) m.setMatrixAt(i, new THREE.Matrix4())
    return m
  }, [])
  useEffect(() => {
    ripplePool.mesh = mesh
    return () => {
      ripplePool.mesh = null
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
  }, [mesh])
  useFrame(() => {
    const mat = mesh.material as THREE.ShaderMaterial
    mat.uniforms.uTime.value = now()
    sample('orb', live.progress, mat.uniforms.uColor.value)
  })
  return <primitive object={mesh} />
}
