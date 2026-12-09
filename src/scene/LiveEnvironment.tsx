import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { live } from '../store'

/**
 * Environment map captured from a virtual scene — but only when the world actually changes.
 *
 * drei's <Environment frames={Infinity}> re-renders 6 cube faces + mip chain every frame
 * (~48 of our ~74 render calls). Our env content depends only on `live.progress`, which is static
 * except for a few seconds after each score, so we capture on change (throttled) and idle otherwise.
 */
export function LiveEnvironment({ children, resolution = 128 }: { children: ReactNode; resolution?: number }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const [virtual] = useState(() => new THREE.Scene())
  const fbo = useMemo(() => {
    const t = new THREE.WebGLCubeRenderTarget(resolution)
    t.texture.type = THREE.HalfFloatType
    return t
  }, [resolution])
  const cam = useMemo(() => new THREE.CubeCamera(0.1, 1000, fbo), [fbo])
  const last = useRef({ p: -1, frame: 0, warm: 3 })

  useLayoutEffect(() => {
    const prev = scene.environment
    scene.environment = fbo.texture
    return () => {
      scene.environment = prev
      fbo.dispose()
    }
  }, [scene, fbo])

  // runs after the portal's own useFrame (children subscribe first), so colours are already updated
  useFrame(() => {
    const s = last.current
    s.frame++
    const p = live.progress
    const changed = Math.abs(p - s.p) > 0.002
    // first few frames: settle the initial capture; while changing: every other frame is plenty
    if (s.warm > 0 || (changed && s.frame % 2 === 0)) {
      const autoClear = gl.autoClear
      gl.autoClear = true
      cam.update(gl, virtual)
      gl.autoClear = autoClear
      s.p = p
      if (s.warm > 0) s.warm--
    }
  })

  return createPortal(children, virtual)
}
