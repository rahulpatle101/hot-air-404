import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { MeshReflectorMaterial } from '@react-three/drei'
import * as THREE from 'three'
import { live, now } from '../store'
import { sample } from '../palette'
import { DOOR } from './config'

const tmp = new THREE.Color()

/** Gradient sky dome shared by the visible scene and the environment map. */
export function useSkyMaterial() {
  return useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop; uniform vec3 uBottom; varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y * 1.6 + 0.08, 0.0, 1.0);
            vec3 c = mix(uBottom, uTop, pow(clamp(h, 0.0, 1.0), 0.7));
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
}

export function Sky({ material }: { material: THREE.ShaderMaterial }) {
  useFrame(() => {
    sample('skyTop', live.progress, material.uniforms.uTop.value)
    sample('skyBottom', live.progress, material.uniforms.uBottom.value)
  })
  return (
    <mesh material={material} renderOrder={-1}>
      <sphereGeometry args={[80, 32, 16]} />
    </mesh>
  )
}

export function Atmosphere() {
  const scene = useThree((s) => s.scene)
  const fog = useMemo(() => new THREE.Fog('#070B24', 8, 34), [])
  const amb = useRef<THREE.AmbientLight>(null!)
  scene.fog = fog
  useFrame(() => {
    const p = live.progress
    sample('skyBottom', p, fog.color) // fog == horizon colour → no hard horizon line
    fog.near = 8 + p * 6
    fog.far = 30 + p * 45 // the mist lifts as you clear the error
    sample('ambient', p, amb.current.color)
    amb.current.intensity = 0.35 + p * 0.6 // keep shape in the day light (relief grade)
  })
  return <ambientLight ref={amb} />
}

/** Procedural ripple normal map so the water reads as water, not a floor. */
function useRippleNormals() {
  return useMemo(() => {
    const N = 256
    const h = new Float32Array(N * N)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const u = (x / N) * Math.PI * 2
        const v = (y / N) * Math.PI * 2
        h[y * N + x] =
          Math.sin(u * 3 + Math.sin(v * 2) * 1.5) * 0.5 +
          Math.sin(v * 5 + Math.cos(u * 4) * 1.2) * 0.35 +
          Math.sin((u + v) * 7) * 0.15
      }
    const data = new Uint8Array(N * N * 4)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)]
        const dy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x]
        const n = new THREE.Vector3(-dx, -dy, 2).normalize()
        const i = (y * N + x) * 4
        data[i] = (n.x * 0.5 + 0.5) * 255
        data[i + 1] = (n.y * 0.5 + 0.5) * 255
        data[i + 2] = (n.z * 0.5 + 0.5) * 255
        data[i + 3] = 255
      }
    const tex = new THREE.DataTexture(data, N, N)
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(26, 26)
    tex.needsUpdate = true
    return tex
  }, [])
}

/** Mirror-still water: crisp, long reflections of the door, moon and balloons. */
export function Water() {
  const mat = useRef<any>(null!)
  const normals = useRippleNormals()
  useFrame((_, dt) => {
    if (!mat.current) return
    sample('water', live.progress, mat.current.color)
    mat.current.mixStrength = 14 - live.progress * 11.5 // night needs strong reflections; bright day would blow out
    normals.offset.x += dt * 0.004
    normals.offset.y += dt * 0.006
  })
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0}>
      <planeGeometry args={[160, 160]} />
      <MeshReflectorMaterial
        ref={mat}
        blur={[40, 260]}
        resolution={matchMedia('(pointer: coarse)').matches ? 512 : 1024}
        mixBlur={1}
        mixStrength={9}
        mixContrast={1.1}
        mirror={1}
        roughness={0.3}
        metalness={0.1}
        envMapIntensity={0}
        normalMap={normals}
        normalScale={new THREE.Vector2(0.12, 0.12)}
        depthScale={0.4}
        minDepthThreshold={0.5}
        maxDepthThreshold={1.4}
        color="#05060E"
      />
    </mesh>
  )
}

function useGlowTexture() {
  return useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.18, 'rgba(255,255,255,0.75)')
    grad.addColorStop(0.45, 'rgba(255,255,255,0.18)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 128, 128)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])
}

/** Warm pool of light on the water in front of the door. */
export function LightPool() {
  const tex = useGlowTexture()
  const mat = useRef<THREE.MeshBasicMaterial>(null!)
  useFrame(() => {
    const pulse = Math.exp(-(now() - live.lastScoreAt) * 2.5)
    sample('glow', live.progress, mat.current.color)
    mat.current.opacity = 0.2 + live.progress * 0.15 + pulse * 0.35
  })
  return (
    <mesh rotation-x={-Math.PI / 2} position={[DOOR.pos.x, 0.02, DOOR.pos.z + 1.2]} scale={[3.6, 4.2, 1]}>
      <planeGeometry />
      <meshBasicMaterial ref={mat} map={tex} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
  )
}

/** Expanding warm ring across the water each time a balloon goes through the door. */
export function WarmWave() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uAge: { value: 99 }, uColor: { value: new THREE.Color() } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        fragmentShader: /* glsl */ `
          uniform float uAge; uniform vec3 uColor; varying vec2 vUv;
          void main(){
            float d = length(vUv - 0.5) * 2.0 * 40.0;   // distance in world units (plane is 80 wide)
            float r = uAge * 13.0;
            float ring = smoothstep(2.2, 0.0, abs(d - r)) ;
            float inner = smoothstep(r, 0.0, d) * 0.25;
            float fade = exp(-uAge * 1.1);
            gl_FragColor = vec4(uColor * (ring + inner) * fade * 0.9, 1.0);
          }`,
      }),
    [],
  )
  useFrame(() => {
    mat.uniforms.uAge.value = now() - live.lastScoreAt
    sample('glow', live.progress, mat.uniforms.uColor.value)
  })
  return (
    <mesh rotation-x={-Math.PI / 2} position={[DOOR.pos.x, 0.03, DOOR.pos.z + 0.3]} material={mat}>
      <planeGeometry args={[80, 80]} />
    </mesh>
  )
}

/** Soft glowing lights drifting in the far mist (dreamscape cluster). */
export function Orbs() {
  const group = useRef<THREE.Group>(null!)
  const tex = useGlowTexture()
  const mat = useMemo(
    () => new THREE.SpriteMaterial({ map: tex, toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    [tex],
  )
  const orbs = useMemo(
    () => [
      [-7, 2.6, -16, 0.35], [-3.5, 4.2, -22, 0.5], [6.5, 3.4, -18, 0.3],
      [9, 1.2, -13, 0.22], [-10, 1.0, -12, 0.25], [1.2, 5.4, -26, 0.6], [4.6, 0.7, -7.5, 0.14],
    ],
    [],
  )
  useFrame(() => {
    const t = now()
    sample('orb', live.progress, tmp)
    mat.color.copy(tmp)
    const p = live.progress
    mat.opacity = 0.35 + p * 0.45 - THREE.MathUtils.smoothstep(p, 0.66, 1) * 0.65
    group.current.children.forEach((c, i) => (c.position.y = orbs[i][1] + Math.sin(t * 0.4 + i * 1.7) * 0.25))
  })
  return (
    <group ref={group}>
      {orbs.map(([x, y, z, r], i) => (
        <sprite key={i} position={[x, y, z]} material={mat} scale={r * 5} />
      ))}
    </group>
  )
}
