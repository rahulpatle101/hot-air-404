import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'

/**
 * Cursor · your touch is a light (2026-12-09). A small warm light floats at the pointer, just in front of the
 * balloons, so the foil really catches it as you come close (that glint is the hover cue). Holding,
 * it tightens onto the grab point, where the foil dimples (foil uPress); letting go flares it.
 */
export function CursorLight() {
  return <Light />
}

const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -1.0) // z = 1: just in front of the balloons
const ray = new THREE.Raycaster()
const hit = new THREE.Vector3()
const target = new THREE.Vector3()

function Light() {
  const light = useRef<THREE.PointLight>(null!)
  const glow = useRef<THREE.Sprite>(null!)
  const st = useRef({ a: 0, tight: 0, init: false })
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.15, 'rgba(255,236,205,0.85)')
    grad.addColorStop(0.45, 'rgba(255,200,140,0.18)')
    grad.addColorStop(1, 'rgba(255,190,120,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])

  useFrame(({ camera, pointer }, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30)
    const c = live.cursor
    const s = st.current
    const phase = store.get().phase
    const show = c.inCanvas && phase !== 'leaving' && phase !== 'glitch'
    const held = c.held >= 0
    if (held) target.set(c.gwx, c.gwy, c.gwz + 0.32)
    else {
      ray.setFromCamera(pointer, camera)
      if (ray.ray.intersectPlane(plane, hit)) target.copy(hit)
    }
    const L = light.current, G = glow.current
    if (!s.init) { L.position.copy(target); s.init = true }
    L.position.lerp(target, 1 - Math.exp(-(held ? 26 : 18) * dt))
    G.position.copy(L.position)
    s.a = THREE.MathUtils.damp(s.a, show ? 1 : 0, 10, dt)
    s.tight = THREE.MathUtils.damp(s.tight, held ? 1 : 0, 14, dt)
    const near = c.over >= 0 && !held ? 1 : 0
    const flare = Math.exp(-(now() - c.releasedAt) * 5)
    // day is bright: the light has to work a little harder to read
    const base = 0.75 + live.progress * 1.4
    L.intensity = s.a * (base * (1 + near * 0.4 + s.tight * 0.3) + flare * 3)
    L.distance = 2.2 - s.tight * 0.9 + flare * 1.2
    const sc = (0.2 - s.tight * 0.08 + flare * 0.14) * (0.4 + s.a * 0.6)
    G.scale.set(sc, sc, 1)
    ;(G.material as THREE.SpriteMaterial).opacity = s.a * (0.85 + flare * 0.15)
  })

  return (
    <>
      <pointLight ref={light} color="#FFD9A8" intensity={0} distance={2.6} decay={2} />
      <sprite ref={glow} renderOrder={10}>
        <spriteMaterial map={tex} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </sprite>
    </>
  )
}
