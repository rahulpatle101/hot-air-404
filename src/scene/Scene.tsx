import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { trackSceneReady } from '../analytics/session'
import { PerformanceMonitor } from '@react-three/drei'
import { CuboidCollider, Physics, RigidBody } from '@react-three/rapier'
import { Bloom, ChromaticAberration, EffectComposer, Noise, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { sample } from '../palette'
import { updateAmbient } from '../sfx'
import { Atmosphere, LightPool, Orbs, Sky, useSkyMaterial, Water, WarmWave } from './World'
import { Door } from './Door'
import { Balloon } from './Balloon'
import { Ripples } from './BalloonString'
import { CursorLight } from './CursorLight'
import { Confetti } from './Confetti'
import { CameraRig } from './CameraRig'
import { DoorLabel, HintArc } from './Guides'
import { ScoreBurst } from './Burst'
import { AimGuide } from './AimGuide'
import { Celestials, DoorBeam, EnvContent, KeyLights } from './Lighting'
import { LiveEnvironment } from './LiveEnvironment'
import { Horizon, Mist, Stars } from './Environment'
import { Milestones } from './Milestones'
import { screenTargets } from '../introFx'
import { BALLOONS, CAMERA, DOOR } from './config'

/** Publishes where the balloons, door and horizon land on screen, so the 2D intro can hand off to them. */
function ScreenProbe() {
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const toPx = (out: { x: number; y: number }) => {
      v.project(camera)
      out.x = (v.x * 0.5 + 0.5) * size.width
      out.y = (-v.y * 0.5 + 0.5) * size.height
    }
    BALLOONS.forEach((b, i) => {
      v.set(b.home[0], b.home[1], b.home[2])
      toPx(screenTargets.balloons[i])
    })
    v.copy(DOOR.center)
    toPx(screenTargets.door)
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 }
    v.set(DOOR.pos.x - DOOR.width / 2, DOOR.pos.y + DOOR.height, DOOR.pos.z)
    toPx(a)
    v.set(DOOR.pos.x + DOOR.width / 2, DOOR.pos.y, DOOR.pos.z)
    toPx(b)
    Object.assign(screenTargets.doorRect, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y })
    const h = { x: 0, y: 0 }
    v.set(camera.position.x, 0, camera.position.z - 90)
    toPx(h)
    screenTargets.horizonY = h.y
    screenTargets.ready = true
  })
  return null
}

/** Smooths world progress toward cleared/3 so every palette change glides. */
function ProgressDriver() {
  useFrame((_, dt) => {
    live.progress = THREE.MathUtils.damp(live.progress, store.get().cleared / 3, 1.1, dt)
    updateAmbient()
  })
  return null
}

const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

function Effects() {
  const ca = useRef<any>(null)
  const bloom = useRef<any>(null)
  useFrame(() => {
    const miss = Math.exp(-(now() - live.lastMissAt) * 5)
    const amt = store.get().reduced ? 0 : miss * 0.003 // a miss is a sulk, not an error: keep the glitch faint
    ca.current?.offset?.set(amt, amt * 0.4)
    if (bloom.current) bloom.current.intensity = 1.15 - live.progress * 0.75 // bright day needs less bloom
  })
  return (
    // MSAA on float buffers flickers black on some mobile GPUs; phones' pixel density covers the edges anyway
    <EffectComposer multisampling={COARSE ? 0 : 4}>
      <Bloom ref={bloom} mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={1.15} radius={0.72} />
      <ChromaticAberration ref={ca} offset={new THREE.Vector2(0, 0)} radialModulation={false} modulationOffset={0} />
      <Noise opacity={0.045} />
      <Vignette darkness={0.55} offset={0.28} />
    </EffectComposer>
  )
}

function Colliders() {
  const { width: W, height: H, pos } = DOOR
  return (
    <>
      <RigidBody type="fixed" name="floor" colliders={false}>
        <CuboidCollider args={[40, 0.1, 40]} position={[0, 0.25, 0]} restitution={0.4} />
      </RigidBody>
      <RigidBody type="fixed" colliders={false} position={pos}>
        {/* the paper-lantern frame: 0.3-deep posts and lintel around the opening */}
        <CuboidCollider args={[0.15, (H + 0.3) / 2, 0.15]} position={[-W / 2 - 0.15, (H + 0.3) / 2, 0]} restitution={0.5} />
        <CuboidCollider args={[0.15, (H + 0.3) / 2, 0.15]} position={[W / 2 + 0.15, (H + 0.3) / 2, 0]} restitution={0.5} />
        <CuboidCollider args={[W / 2 + 0.3, 0.15, 0.15]} position={[0, H + 0.15, 0]} restitution={0.5} />
      </RigidBody>
    </>
  )
}

export function Scene() {
  const sky = useSkyMaterial()
  const mobile = useMemo(() => window.matchMedia('(pointer: coarse)').matches, [])
  // adaptive resolution: start crisp, step down only after sustained slow frames, recover with hysteresis
  const maxDpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2)
  const [dpr, setDpr] = useState(maxDpr)
  // drei counts every "still fast" check as a flip, which forced a 1× fallback after ~10s even at a steady 120fps.
  // Count only real resolution changes; after a few genuine flip-flops, settle on the lower step.
  const flips = useRef({ dpr: maxDpr, n: 0 })
  // Every change re-allocates the reflector and composer buffers (a black frame), so phones — which hover near the
  // threshold — only ever step down, at most twice; desktop keeps the two-way hysteresis.
  const step = (delta: number) => {
    const f = flips.current
    if (mobile && delta > 0) return
    const next = Math.min(maxDpr, Math.max(1, +(f.dpr + delta).toFixed(2)))
    if (next === f.dpr || f.n >= (mobile ? 2 : 6)) return
    f.dpr = next
    f.n++
    setDpr(next)
  }
  return (
    <Canvas
      dpr={dpr}
      // mobile toolbars show/hide and nudge the viewport: settle before resizing (each resize rebuilds buffers)
      resize={{ debounce: { scroll: 50, resize: mobile ? 250 : 0 } }}
      camera={{ position: CAMERA.pos.toArray(), fov: CAMERA.fov, near: 0.1, far: 200 }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      aria-hidden="true"
      onCreated={(state) => {
        if (import.meta.env.DEV) Object.assign(window, { __r3f: state })
      }}
    >
      <PerformanceMonitor
        bounds={(refresh) => (refresh > 90 ? [50, 80] : [40, 55])}
        flipflops={Infinity}
        onDecline={() => step(-0.25)}
        onIncline={() => step(0.25)}
      />
      <Suspense fallback={null}>
        <Ready />
        <Sky material={sky} />
        <LiveEnvironment resolution={128}>
          <EnvContent sky={sky} />
        </LiveEnvironment>
        <Atmosphere />
        <Stars />
        <Horizon />
        <Water />
        <Mist />
        <WarmWave />
        <Ripples />
        <CursorLight />
        <Confetti />
        <Milestones />
        <LightPool />
        <Orbs />
        <Door />
        <DoorBeam />
        <Celestials />
        <KeyLights />
        <DoorLabel />
        <HintArc />
        <ScoreBurst />
        <AimGuide />
        <Physics gravity={[0, 0, 0]}>
          <Colliders />
          {BALLOONS.map((b, i) => (
            <Balloon key={i} index={i} char={b.char} home={b.home} />
          ))}
        </Physics>
        <CameraRig />
        <ScreenProbe />
        <ProgressDriver />
        <Effects />
      </Suspense>
    </Canvas>
  )
}

/** Mounts only once everything inside the Suspense boundary (models, env) has loaded: the scene is playable. */
function Ready() {
  useEffect(() => trackSceneReady(), [])
  return null
}
