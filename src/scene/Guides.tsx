import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { sample } from '../palette'
import { BALLOONS, DOOR } from './config'

/**
 * Blueprint-style dashed trajectory from the nearest balloon to the door.
 * Teaches the throw without words; disappears after the first real throw.
 */
export function HintArc() {
  const line = useRef<any>(null)
  const points = useMemo(() => {
    const [x, y, z] = BALLOONS[2].home
    const a = new THREE.Vector3(x + 0.3, y + 0.5, z)
    const c = new THREE.Vector3((x + DOOR.pos.x) / 2, 4.6, (z + DOOR.pos.z) / 2)
    const b = DOOR.center.clone().setZ(DOOR.pos.z + 0.4)
    return new THREE.QuadraticBezierCurve3(a, c, b).getPoints(48)
  }, [])
  const opacity = useRef(0)
  useFrame((_, dt) => {
    const m = line.current?.material
    if (!m) return
    const t = now()
    const show = store.get().phase === 'play' && t > live.introAt + 2.6 && live.firstThrowAt === Infinity
    opacity.current = THREE.MathUtils.damp(opacity.current, show ? 0.55 : 0, show ? 1.5 : 6, dt)
    m.opacity = opacity.current
    m.dashOffset -= dt * 0.5
    line.current.visible = opacity.current > 0.01
  })
  return (
    <Line
      ref={line}
      points={points}
      color="#cdd6ff"
      lineWidth={1.2}
      dashed
      dashSize={0.16}
      gapSize={0.14}
      transparent
      opacity={0}
      depthWrite={false}
    />
  )
}

/** Small annotation pinned to the door frame, like a drawing callout. */
/** "EXIT · HOME" with a leader that lands on the door's top-left corner. */
export function DoorLabel() {
  const el = useRef<HTMLDivElement>(null)
  useFrame(() => {
    if (!el.current) return
    el.current.style.opacity = store.get().phase === 'play' && now() > live.introAt + 1.6 ? '1' : '0'
  })
  return (
    <Html position={[DOOR.pos.x - DOOR.width / 2 - 0.18, DOOR.pos.y + DOOR.height + 0.14, DOOR.pos.z + 0.1]} zIndexRange={[5, 0]}>
      <div ref={el} className="callout2">
        <span className="c2-text">
          EXIT · HOME
        </span>
        <i className="c2-line" />
        <i className="c2-dot" />
      </div>
    </Html>
  )
}


