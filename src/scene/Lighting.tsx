import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now } from '../store'
import { sample } from '../palette'
import { DOOR } from './config'
import { SUN_X, SUN_Z, sunHeight } from './Milestones'

/*
 * Lighting design — two motivated sources that trade places as the world heals:
 *   NIGHT  cool MOON (upper-left) = key · warm DOOR = backlight/rim + volumetric spill
 *   DAWN   moon fades, warm SUN rises behind the door · beam widens
 *   DAY    soft high daylight, exposure pulled down so nothing blows out
 * Chrome only shows what it reflects, so the env map gets shaped light panels
 * (horizon band, moon softbox, floor bounce) placed where the foil faces can see them.
 */

const MOON_POS = new THREE.Vector3(-16.9, 16.2, -64.6) // deep in the sky, same screen spot as before
const c1 = new THREE.Color()
const warmBounce = new THREE.Color('#FFC9A8')
const sunDir = new THREE.Vector3()

/**
 * The moon, painted once to a canvas: a crisp waxing crescent lit from the right (toward the door),
 * low-contrast maria and craters, faint earthshine on the dark side, and a soft limb.
 */
function moonDiscTexture() {
  const S = 1024
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  // disc occupies the middle 40% — the rest is room for a glow that hugs only the lit limb
  const cx = S / 2, cy = S / 2, R = S * 0.2

  // surface: lit disc with mottled maria + a few craters
  const surf = document.createElement('canvas')
  surf.width = surf.height = S
  const s = surf.getContext('2d')!
  const base = s.createRadialGradient(cx + R * 0.3, cy - R * 0.2, R * 0.1, cx, cy, R)
  base.addColorStop(0, '#FAFBFF')
  base.addColorStop(0.7, '#E2E8F8')
  base.addColorStop(1, '#B4BEDC') // limb darkening
  s.fillStyle = base
  s.beginPath(); s.arc(cx, cy, R, 0, Math.PI * 2); s.fill()
  s.save()
  s.beginPath(); s.arc(cx, cy, R, 0, Math.PI * 2); s.clip()
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  // maria: large soft grey-blue patches
  for (let i = 0; i < 10; i++) {
    const x = cx + (rnd() - 0.3) * R * 1.4, y = cy + (rnd() - 0.5) * R * 1.4, r = R * (0.14 + rnd() * 0.22)
    const m = s.createRadialGradient(x, y, 0, x, y, r)
    m.addColorStop(0, 'rgba(118,132,170,0.30)')
    m.addColorStop(1, 'rgba(118,132,170,0)')
    s.fillStyle = m
    s.fillRect(x - r, y - r, r * 2, r * 2)
  }
  // craters: tiny rims (dark bowl + light far edge, lit from the right)
  for (let i = 0; i < 30; i++) {
    const x = cx + (rnd() - 0.5) * R * 1.8, y = cy + (rnd() - 0.5) * R * 1.8, r = R * (0.012 + rnd() * 0.04)
    s.fillStyle = 'rgba(105,116,150,0.22)'
    s.beginPath(); s.arc(x, y, r, 0, Math.PI * 2); s.fill()
    s.strokeStyle = 'rgba(255,255,255,0.28)'
    s.lineWidth = Math.max(1, r * 0.2)
    s.beginPath(); s.arc(x + r * 0.1, y, r, -Math.PI * 0.5, Math.PI * 0.5); s.stroke()
  }
  s.restore()

  // lit crescent: surface minus an offset disc, soft terminator
  const lit = document.createElement('canvas')
  lit.width = lit.height = S
  const l = lit.getContext('2d')!
  l.drawImage(surf, 0, 0)
  l.globalCompositeOperation = 'destination-out'
  l.filter = `blur(${S * 0.006}px)`
  l.beginPath(); l.arc(cx - R * 0.5, cy - R * 0.06, R * 1.0, 0, Math.PI * 2); l.fill()
  l.filter = 'none'

  // 1) glow shaped like the crescent itself (wide + tight), so only the lit limb radiates
  g.filter = `blur(${S * 0.07}px)`; g.globalAlpha = 0.55; g.drawImage(lit, 0, 0)
  g.filter = `blur(${S * 0.022}px)`; g.globalAlpha = 0.6; g.drawImage(lit, 0, 0)
  g.filter = 'none'; g.globalAlpha = 1
  // 2) the unlit body: opaque night-sky disc (hides stars/glow behind it) + faint earthshine
  g.fillStyle = '#0A1030'
  g.beginPath(); g.arc(cx, cy, R * 0.995, 0, Math.PI * 2); g.fill()
  g.globalAlpha = 0.08; g.drawImage(surf, 0, 0); g.globalAlpha = 1
  // 3) the crescent
  g.drawImage(lit, 0, 0)

  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  t.premultiplyAlpha = true // soft glow edges filter cleanly (no dark fringe)
  return t
}

/**
 * Wide, faint corona in the mist — no hard rings, nothing that reads as UI.
 * Stored as half-float: an 8-bit alpha can't fade this faint a glow to zero without a visible
 * 1/255 step, which shows as a disc edge on the near-black night sky.
 */
function moonHaloTexture() {
  const S = 256
  const data = new Uint16Array(S * S * 4)
  const h = THREE.DataUtils.toHalfFloat
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1
      const r = Math.min(1, Math.hypot(dx, dy))
      const edge = 1 - r * r
      const a = 0.16 * Math.exp(-r * 6) * edge * edge // eases smoothly to exactly 0
      const i = (y * S + x) * 4
      // linear-space colour: pale blue core → deeper blue skirt
      data[i] = h(0.52 - r * 0.32); data[i + 1] = h(0.6 - r * 0.32); data[i + 2] = h(1); data[i + 3] = h(a)
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

/** Visible light sources in the sky: a cool moon (night) and a warm sun-glow behind the door (dawn→day). */
export function Celestials() {
  const moonTex = useMemo(() => moonDiscTexture(), [])
  const haloTex = useMemo(() => moonHaloTexture(), [])
  const halo = useRef<THREE.SpriteMaterial>(null!)
  const moonSprite = useRef<THREE.Sprite>(null!)
  const moon = useRef<THREE.SpriteMaterial>(null!)
  useFrame(() => {
    const p = live.progress
    const fade = Math.max(0, 1 - p * 1.6)
    // just above 1 → a gentle bloom on the lit edge; × fade because the texture is premultiplied
    moon.current.color.setRGB(1.02, 1.04, 1.1).multiplyScalar(fade)
    moon.current.opacity = fade
    halo.current.opacity = fade
    moonSprite.current.material.rotation = -0.35 // tilt the crescent toward the door
  })
  return (
    <>
      <sprite position={MOON_POS} scale={24}>
        <spriteMaterial ref={halo} map={haloTex} transparent depthWrite={false} fog={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite ref={moonSprite} position={MOON_POS} scale={7.5}>
        <spriteMaterial
          ref={moon} map={moonTex} transparent depthWrite={false} fog={false} toneMapped={false}
          blending={THREE.CustomBlending} blendSrc={THREE.OneFactor} blendDst={THREE.OneMinusSrcAlphaFactor}
        />
      </sprite>
    </>
  )
}

/** Directional key lights matching the visible sources, plus exposure that follows time of day. */
export function KeyLights() {
  const moonL = useRef<THREE.DirectionalLight>(null!)
  const sunL = useRef<THREE.SpotLight>(null!)
  const sunTarget = useMemo(() => { const o = new THREE.Object3D(); o.position.set(-1.1, 1.6, 0); return o }, [])
  useFrame(({ gl }) => {
    const p = live.progress
    moonL.current.intensity = (1 - p) * 2.4
    sample('glow', p, sunL.current.color)
    sunL.current.intensity = p * 260 // spot, ~31 units away with decay 1.4 → ≈2 at the balloons
    // key light comes from the risen sun, on the line from the balloons to the disc, so the rims warm
    // from that side and its glint on the mirror sits under the sun
    sunDir.set(SUN_X, Math.max(sunHeight(p), 0.6), SUN_Z).sub(sunTarget.position).normalize()
    sunL.current.position.copy(sunTarget.position).addScaledVector(sunDir, 32)
    gl.toneMappingExposure = 1.08 - p * 0.4
  })
  return (
    <>
      {/* moon: above-left, slightly in front so its highlight lands on the upper-left edges of the foil */}
      <directionalLight ref={moonL} position={[-12, 14, -4]} color="#9FB4FF" />
      {/* sun: low, behind the door → warm rims. A narrow spot on the balloons, so it never paints a
          blown-out glitter path across the water */}
      <primitive object={sunTarget} />
      <spotLight ref={sunL} target={sunTarget} angle={0.14} penumbra={0.6} decay={1.4} distance={0} />
    </>
  )
}

/**
 * Light from the door: a soft fan spilling across the water toward the viewer (always seen at
 * a grazing angle, so it never shows hard planes) + a tall layered mist glow around the opening.
 */
export function DoorBeam() {
  const spill = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uColor: { value: new THREE.Color() }, uStrength: { value: 0 }, uTime: { value: 0 }, uOpen: { value: 0.3 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uStrength; uniform float uTime; uniform float uOpen;
        varying vec2 vUv;
        void main(){
          float v = vUv.y;                                   // 0 at the door threshold → 1 toward the viewer
          float half_ = mix(0.06 + 0.1 * uOpen, 0.5, v);     // fans out as it travels
          float x = abs(vUv.x - 0.5);
          float edge = 1.0 - smoothstep(half_ * 0.35, half_, x);
          float fall = pow(max(1.0 - v, 0.0001), 3.2) * smoothstep(0.0, 0.04, v);
          float rays = 0.88 + 0.12 * sin((vUv.x - 0.5) / max(half_, 0.001) * 7.0 + uTime * 0.2);
          gl_FragColor = vec4(uColor * edge * fall * rays * uStrength, 1.0);
        }`,
    })
    const L = 12
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9, L), mat)
    mesh.rotation.x = -Math.PI / 2
    // aim from the threshold toward the balloons / viewer
    const from = new THREE.Vector3(DOOR.pos.x, 0.03, DOOR.pos.z + 0.15)
    const to = new THREE.Vector3(0.6, 0.03, 3)
    const dir = to.clone().sub(from).setY(0).normalize()
    mesh.rotation.z = Math.atan2(dir.x, dir.z) + Math.PI // plane +Y (v=1) → toward viewer
    mesh.position.copy(from).addScaledVector(dir, L / 2)
    // flip uv so v=0 sits at the door
    const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    return { mesh, mat }
  }, [])

  const mist = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
      uniforms: { uColor: { value: new THREE.Color() }, uStrength: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uStrength; varying vec2 vUv;
        void main(){
          vec2 p = vUv - vec2(0.5, 0.42);
          // tall core (light through the opening) + wide soft scatter in the mist
          float core = exp(-(p.x / 0.07) * (p.x / 0.07) - (p.y / 0.26) * (p.y / 0.26));
          float wide = exp(-(p.x / 0.26) * (p.x / 0.26) - (p.y / 0.3) * (p.y / 0.3));
          float gy = (vUv.y - 0.06) / 0.05; float ground = exp(-(p.x / 0.42) * (p.x / 0.42) - gy * gy); // hugging the water line
          float win = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x) * smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
          gl_FragColor = vec4(uColor * (core * 0.5 + wide * 0.35 + ground * 0.3) * uStrength * win, 1.0);
        }`,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(DOOR.width * 6, DOOR.height * 2.6), mat)
    mesh.position.set(DOOR.pos.x, DOOR.pos.y + DOOR.height * 1.1, DOOR.pos.z - 0.5)
    return { mesh, mat }
  }, [])

  useFrame(() => {
    const p = live.progress
    const pulse = Math.exp(-(now() - live.lastScoreAt) * 2.2)
    const open = 0.15 + p * 0.85
    sample('glow', p, spill.mat.uniforms.uColor.value)
    const day = THREE.MathUtils.smoothstep(p, 0.66, 1) // daylight needs less artificial glow
    spill.mat.uniforms.uStrength.value = (0.38 + p * 0.3) * (1 - day * 0.65) + pulse * 0.6
    spill.mat.uniforms.uOpen.value = open
    spill.mat.uniforms.uTime.value = now()
    mist.mat.uniforms.uColor.value.copy(spill.mat.uniforms.uColor.value)
    mist.mat.uniforms.uStrength.value = (0.45 + p * 0.25) * (1 - day * 0.7) + pulse * 0.6
  })
  return (
    <>
      <primitive object={spill.mesh} />
      <primitive object={mist.mesh} />
    </>
  )
}

/** What the chrome balloons reflect. Placed so the camera-facing foil sees shaped light, not empty sky. */
export function EnvContent({ sky }: { sky: THREE.ShaderMaterial }) {
  const door = useRef<THREE.MeshBasicMaterial>(null!)
  const band = useRef<THREE.MeshBasicMaterial>(null!)
  const moonBox = useRef<THREE.MeshBasicMaterial>(null!)
  const bounce = useRef<THREE.MeshBasicMaterial>(null!)
  const top = useRef<THREE.MeshBasicMaterial>(null!)
  const face = (m: THREE.Mesh | null) => m?.lookAt(0, 1.5, 0)
  useFrame(() => {
    const p = live.progress
    sample('glow', p, door.current.color).multiplyScalar(5 + p * 3)
    // horizon band behind the viewer: the long product-shot sweep across each digit
    sample('skyBottom', p, band.current.color).multiplyScalar(2.6 - p * 0.8)
    // cool moon softbox: upper-left highlight on the faces at night
    moonBox.current.color.setRGB(0.75, 0.85, 1.3).multiplyScalar((1 - p) * 2.8 + 0.2)
    // warm bounce from the water below
    sample('water', p, c1)
    // warm the water bounce by day so the blush foil never mirrors turquoise and goes green
    c1.lerp(warmBounce, p * 0.65)
    bounce.current.color.copy(c1).multiplyScalar(0.6 + p * 0.8)
    top.current.color.setScalar(0.35 + p * 1.2)
  })
  return (
    <>
      <mesh material={sky}>
        <sphereGeometry args={[80, 32, 16]} />
      </mesh>
      {/* the door, behind the balloons → rims */}
      <mesh position={[DOOR.pos.x * 1.2, 2.4, -12]} scale={[2.6, 5.5, 1]} ref={face}>
        <planeGeometry />
        <meshBasicMaterial ref={door} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.0, 22]} scale={[70, 2.4, 1]} ref={face}>
        <planeGeometry />
        <meshBasicMaterial ref={band} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh position={[-11, 13, 16]} scale={[6, 6, 1]} ref={face}>
        <circleGeometry args={[0.5, 48]} />
        <meshBasicMaterial ref={moonBox} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh position={[0, -4, 6]} scale={[40, 14, 1]} ref={face}>
        <planeGeometry />
        <meshBasicMaterial ref={bounce} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh position={[0, 14, 2]} scale={[10, 10, 1]} ref={face}>
        <planeGeometry />
        <meshBasicMaterial ref={top} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </>
  )
}
