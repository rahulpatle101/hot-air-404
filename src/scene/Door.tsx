import { useMemo, useRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { sample } from '../palette'
import { DOOR } from './config'

const { width: W, height: H } = DOOR
const VERT = /* glsl */ `varying vec2 vUv; varying vec3 vPos;
  void main(){ vUv = uv; vPos = position + vec3(0.0, ${(H / 2).toFixed(3)}, 0.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`

const NOISE = /* glsl */ `
  float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return vnoise(p)*0.55 + vnoise(p*2.03+7.1)*0.3 + vnoise(p*4.1+3.7)*0.15; }`

/* A room of glowing mist behind the opening (pins 26, 30) */
const VOLUME = /* glsl */ `
  uniform vec3 uColor; uniform float uIntensity; uniform float uOpen; uniform float uTime; uniform float uPulse; uniform vec3 uCam;
  varying vec3 vPos;
  ${NOISE}
  const float D = 2.6;
  // light source: a soft vertical slot hanging at the back of the room
  float illum(vec3 p, float halfOpen){
    vec3 q = p - vec3(0.0, ${(H * 0.55).toFixed(3)}, -D + 0.3);
    q.x = max(abs(q.x) - halfOpen * 0.7, 0.0);
    q.y *= 0.45;
    return 1.0 / (1.0 + dot(q, q) * 2.2);
  }
  void main(){
    vec3 ro = vPos; vec3 rd = normalize(vPos - uCam);
    vec3 lo = vec3(${(-W / 2).toFixed(3)}, 0.0, -D), hi = vec3(${(W / 2).toFixed(3)}, ${H.toFixed(3)}, 0.0);
    vec3 inv = 1.0 / rd; vec3 t1 = (lo - ro) * inv, t2 = (hi - ro) * inv;
    vec3 tm = max(t1, t2); float tExit = min(min(tm.x, tm.y), tm.z);
    vec3 pe = ro + rd * tExit;
    float halfOpen = max(uOpen, 0.06) * ${(W / 2).toFixed(3)};

    // room surfaces lit by the slot: falls off smoothly, so no hard faces or seams
    vec3 acc = uColor * illum(pe, halfOpen) * 0.32;
    // ambient fill rises as the door opens, so the room never goes muddy against a bright sky
    acc += mix(uColor, vec3(1.0, 0.92, 0.84), 0.4) * (0.04 + uOpen * uOpen * 0.4) * mix(0.7, 1.0, pe.y / ${H.toFixed(3)});

    // march the mist, dithered per pixel so the steps never band
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float dt = tExit / 32.0;
    for (int i = 0; i < 32; i++) {
      vec3 p = ro + rd * dt * (float(i) + jitter);
      float gate = 1.0 - smoothstep(halfOpen * 0.5, halfOpen * 1.3 + 0.45, abs(p.x));
      float fog = fbm(p * vec3(1.1, 0.55, 1.1) + vec3(0.0, -uTime * 0.18, uTime * 0.05));
      float shafts = pow(max(0.0, 0.5 + 0.5 * sin(p.x * 5.0 + sin(p.y * 0.9 + uTime * 0.3) * 1.1 + p.z * 1.5)), 3.0);
      float dens = gate * (0.35 + fog * 0.75 + shafts * 0.35);
      float cx_ = abs(p.x) / (halfOpen * 0.55 + 0.06); float core = exp(-cx_ * cx_ * 1.5);   // hot centre of the slot, gaussian
      acc += uColor * dens * illum(p, halfOpen) * dt * 2.1;
      acc += mix(uColor, vec3(1.0, 0.93, 0.82), 0.55) * core * fog * illum(p, halfOpen) * dt * 1.6;
    }
    // soft contact shadow where the light meets the jambs and lintel
    float ex = ${(W / 2).toFixed(3)} - abs(vPos.x), ey = ${H.toFixed(3)} - vPos.y;
    acc *= mix(0.6, 1.0, smoothstep(0.0, 0.35, min(ex, ey)));
    // gentle tonemap so the core rolls off to white instead of clipping
    acc *= (uIntensity + uPulse * 1.2);
    acc = acc / (1.0 + acc * 0.35) * 1.35;
    gl_FragColor = vec4(acc, 1.0);
  }`

/** Soft light spilling into the air around the door (additive, variant B). */
const SPILL = /* glsl */ `
  uniform vec3 uColor; uniform float uStrength; uniform float uOpen; varying vec2 vUv;
  void main(){
    vec2 p = (vUv - 0.5) * vec2(${(W * 3).toFixed(2)}, ${(H * 1.8).toFixed(2)});
    p.y += ${(H * 0.1).toFixed(2)};
    float wx = ${(W * 0.5).toFixed(2)} * max(uOpen, 0.1) + 0.6;
    float gx = max(abs(p.x) - wx * 0.4, 0.0) / wx, gy = p.y / ${(H * 0.75).toFixed(2)};
    float g = exp(-gx * gx * 2.2 - gy * gy * 1.6);
    float edge = smoothstep(0.5, 0.38, abs(vUv.x - 0.5)) * smoothstep(0.5, 0.38, abs(vUv.y - 0.5));
    gl_FragColor = vec4(uColor * g * edge * uStrength, 1.0);
  }`


/* ---------------- where the door stands in the water (door base wave: A shallows, 2026-12-09) ---------------- */
const PX = (W / 2 + 0.06).toFixed(3) // post centre, x
const BASE_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`
const BASE_HEAD = /* glsl */ `
  uniform vec3 uColor; uniform float uStrength; uniform float uTime; uniform float uOpen; uniform float uAge; varying vec2 vUv;
  uniform vec2 uSize; uniform float uZ;
  // world-space position on the water, relative to the door's foot (x right, z toward the viewer)
  vec2 wpos(){ vec2 p = (vUv - 0.5) * uSize; return vec2(p.x, uZ - p.y); }
  float edgeFade(){ return smoothstep(0.5, 0.36, abs(vUv.x - 0.5)) * smoothstep(0.5, 0.36, abs(vUv.y - 0.5)); }
  float sq(float x){ return x * x; } // pow(x, 2.0) is NaN for x < 0 on some GPUs
  float gateX(float x, float hw, float soft){ return 1.0 - smoothstep(hw - soft, hw + soft, abs(x)); }`

/** Shallows: the posts stand in the water. Rings lap out from each post, a bright line where the room's floor
 *  meets the water, and the light spills out across the little waves in front of the opening. */
const SHALLOWS = /* glsl */ `${BASE_HEAD}
  float post(vec2 w, float px){
    float d = length(w - vec2(px, 0.0));
    float rings = pow(max(0.5 + 0.5 * sin(d * 7.0 - uTime * 1.7), 0.0), 6.0) * exp(-d * 0.55) * smoothstep(0.1, 0.3, d);
    float men = exp(-sq((d - 0.13) / 0.07));
    return rings * 0.9 + men * 1.6;
  }
  void main(){
    vec2 w = wpos();
    float hw = ${(W / 2).toFixed(3)} * max(uOpen, 0.25);
    float lap = post(w, -${PX}) + post(w, ${PX});
    // where the lit floor meets the water: a contact line under the opening
    float line = exp(-sq(w.y / 0.22)) * gateX(w.x, ${(W / 2).toFixed(3)}, 0.15);
    // light spilling forward over small waves, widening as it goes
    float fz = max(w.y, 0.0);
    float waves = 0.55 + 0.45 * sin(w.y * 12.0 - uTime * 1.6 + sin(w.x * 3.1 + uTime * 0.6) * 1.3);
    float spill = exp(-fz * 0.7) * gateX(w.x, hw + fz * 0.35, 0.5 + fz * 0.3) * smoothstep(-0.05, 0.1, w.y) * waves;
    // a lap ring rolls out from the threshold each time a balloon goes through
    float rr = uAge * 2.4; float dd = length(w * vec2(0.8, 1.0));
    float wake = exp(-sq((dd - rr) / 0.12)) * exp(-uAge * 1.3) * step(0.0, w.y + 0.3);
    vec3 c = uColor * (lap * (0.5 + uOpen * 0.6) + line * (1.1 + uOpen * 1.4) + spill * (0.35 + uOpen * 0.55) + wake * 1.2);
    gl_FragColor = vec4(c * edgeFade() * uStrength, 1.0);
  }`

function baseMat(fragmentShader: string, size: [number, number], z: number) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color() }, uStrength: { value: 1 }, uTime: { value: 0 }, uOpen: { value: 0 }, uPulse: { value: 0 }, uAge: { value: 99 },
      uSize: { value: new THREE.Vector2(...size) }, uZ: { value: z },
    },
    vertexShader: BASE_VERT,
    fragmentShader,
  })
}


/* ---------------- the frame: a paper lantern (door material wave, 2026-12-09) ---------------- */
const HASH3 = /* glsl */ `float hh3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`


/** Paper lantern: handmade washi on a kumiko lattice, lit from inside by the room and brighter with every score.
 *  Cloudy, fibrous paper; light pooling in each cell; a shoji half-bar in alternate cells; a few re-papered patches;
 *  sea water wicking up the posts to a wavy tide line; a slow, candle-like breath. */
const LANTERN = /* glsl */ `
  uniform vec3 uColor; uniform float uOpen; uniform float uPulse; uniform float uTime; uniform vec3 uHalf; uniform float uLongY; uniform vec3 uDoor;
  varying vec3 vLP; varying vec3 vWP;
  ${NOISE}
  ${HASH3}
  float sq(float x){ return x * x; }
  void main(){
    vec3 a = abs(vLP) / uHalf;
    vec2 fc; vec2 fh; float side = 0.0;
    if (a.z >= a.x && a.z >= a.y) { fc = vLP.xy; fh = uHalf.xy; side = sign(vLP.z); }
    else if (a.x >= a.y) { fc = vLP.zy; fh = uHalf.zy; side = 2.0 + sign(vLP.x); }
    else { gl_FragColor = vec4(0.05, 0.035, 0.025, 1.0); return; }   // end grain: dark wood
    vec2 e = fh - abs(fc);
    float L = uLongY > 0.5 ? fc.y : fc.x;
    float C = uLongY > 0.5 ? fc.x : fc.y;
    float hc = uLongY > 0.5 ? fh.x : fh.y;

    // kumiko: bars every P, a half-bar across alternate cells, a wooden border
    float P = uLongY > 0.5 ? 0.58 : 0.46;
    float cellId = floor(L / P);
    float fr = fract(L / P);
    float dBar = (0.5 - abs(fr - 0.5)) * P;
    float bars = 1.0 - smoothstep(0.007, 0.013, dBar);
    float alt = step(0.5, fract(cellId * 0.5 + (uLongY > 0.5 ? 0.0 : 0.25)));
    float midBar = alt * (1.0 - smoothstep(0.004, 0.009, abs(fr - 0.5) * P)) * step(0.15, hc);
    float edgeD = min(e.x, e.y);
    float border = 1.0 - smoothstep(0.018, 0.026, edgeD);
    float wood = max(max(bars, midBar), border);

    // washi: cloudy thickness + long kozo fibres (thicker paper scatters more of the light)
    float cloud = fbm(vec3(fc * 3.2, side * 5.0 + 1.3));
    float f1 = pow(max(1.0 - abs(vnoise(vec3(fc.x * 48.0 + fc.y * 9.0, fc.y * 5.0, side * 3.0)) * 2.0 - 1.0), 0.0), 14.0);
    float f2 = pow(max(1.0 - abs(vnoise(vec3(fc.y * 44.0 - fc.x * 11.0, fc.x * 6.0, 9.0 + side)) * 2.0 - 1.0), 0.0), 16.0);
    float density = 0.78 + cloud * 0.42 + max(f1, f2) * 0.26;

    // a few cells re-papered: a paler, thicker patch, inset from the bars
    float patchOn = step(0.82, hh3(vec3(cellId, side * 3.1, uLongY * 7.0 + 2.0)));
    float inPatch = patchOn * smoothstep(0.05, 0.06, dBar) * smoothstep(0.04, 0.05, edgeD);
    float seam = patchOn * exp(-sq((dBar - 0.055) / 0.004)) * step(0.045, edgeD);
    density *= 1.0 + inPatch * 0.18;

    // light pools in each cell, softer against the wood; the faces toward the opening glow most
    float pillow = mix(0.72, 1.0, smoothstep(0.0, 0.16, dBar) * smoothstep(0.0, 0.09, edgeD));
    vec3 q = vWP - uDoor;
    float inner = mix(0.85, 1.15, 1.0 - smoothstep(${(W / 2).toFixed(3)}, ${(W / 2).toFixed(3)} + 0.3, abs(q.x)));
    float breath = 0.95 + 0.04 * sin(uTime * 1.3) + 0.025 * sin(uTime * 3.7 + 1.0);

    float lit = (0.75 + uOpen * 1.3 + uPulse * 1.5) * density * pillow * inner * breath;
    vec3 tint = mix(uColor, vec3(1.0, 0.84, 0.6), 0.45);
    vec3 paper = tint * lit * 0.78;
    paper *= mix(vec3(1.0), vec3(1.04, 1.0, 0.92), inPatch);
    paper += tint * seam * 0.25;

    // sea water wicking up from the waterline, to a wavy tide line
    float tide = 0.34 + 0.05 * sin(L * 9.0 + side * 2.0) + 0.06 * vnoise(vec3(L * 4.0, side, 3.0));
    float wet = 1.0 - smoothstep(tide - 0.03, tide, vWP.y);
    paper *= mix(vec3(1.0), vec3(0.5, 0.39, 0.28), wet * 0.85);
    paper *= 1.0 - exp(-sq((vWP.y - tide) / 0.014)) * 0.5;

    vec3 woodCol = vec3(0.07, 0.05, 0.035) * (0.8 + 0.4 * hh3(floor(vLP * vec3(200.0, 12.0, 200.0))));
    gl_FragColor = vec4(mix(paper, woodCol, wood * 0.92), 1.0);
  }`
function lanternMaterial(half: [number, number, number], longY: boolean) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color() }, uOpen: { value: 0 }, uPulse: { value: 0 }, uTime: { value: 0 }, uIntensity: { value: 1 },
      uHalf: { value: new THREE.Vector3(...half) }, uLongY: { value: longY ? 1 : 0 }, uDoor: { value: DOOR.pos.clone() },
    },
    vertexShader: /* glsl */ `varying vec3 vLP; varying vec3 vWP;
      void main(){ vLP = position; vWP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: LANTERN,
  })
}
const LP = 0.3 // lantern post / lintel thickness

function mat(fragmentShader: string, extra: Record<string, THREE.IUniform> = {}, additive = false) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    transparent: true,
    depthWrite: !additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uColor: { value: new THREE.Color() }, uIntensity: { value: 1 }, uOpen: { value: 0 }, uTime: { value: 0 }, uPulse: { value: 0 }, ...extra },
    vertexShader: VERT,
    fragmentShader,
  })
}

/**
 * The door: a deep room of glowing mist behind the frame (Wave 2 decision, see ART_DIRECTION.md).
 * The slot of light opens one decisive step per score; dust drifts up through it.
 */
export function Door() {
  const m = useMemo(
    () => ({
      volume: mat(VOLUME, { uCam: { value: new THREE.Vector3() } }),
      spill: mat(SPILL, { uStrength: { value: 1 } }, true),
      shallows: baseMat(SHALLOWS, [W + 7, 7], 1.5),
      lanternPost: lanternMaterial([LP / 2, (H + LP) / 2, LP / 2], true),
      lanternBeam: lanternMaterial([W / 2 + LP, LP / 2, LP / 2], false),
    }),
    [],
  )
  const camera = useThree((s) => s.camera)
  const light = useRef<THREE.SpotLight>(null!)
  const target = useMemo(() => { const o = new THREE.Object3D(); o.position.set(-1.15 - DOOR.pos.x, 1.6, 0 - DOOR.pos.z); return o }, [])
  const steps = useRef(0)
  const hov = useRef(0)
  const glow = useMemo(() => new THREE.Color(), [])

  useFrame((_, dt) => {
    const p = live.progress
    const t = now()
    const pulse = Math.exp(-(t - live.lastScoreAt) * 2.5)
    // opens in decisive steps, one per score, with a little overshoot
    steps.current = THREE.MathUtils.damp(steps.current, 0.18 + (store.get().cleared / 3) * 0.82 + pulse * 0.08, 3.2, dt)
    sample('glow', p, glow)
    for (const mm of [m.volume, m.spill, m.shallows, m.lanternPost, m.lanternBeam]) {
      mm.uniforms.uColor.value.copy(glow)
      mm.uniforms.uTime.value = t
      mm.uniforms.uPulse.value = pulse
      mm.uniforms.uOpen.value = steps.current
    }
    hov.current = THREE.MathUtils.damp(hov.current, live.doorHover, 6, dt)
    const leave = THREE.MathUtils.smoothstep(t - live.leaveAt, 0.5, 2.1) // stepping in: the light swells to meet you
    m.volume.uniforms.uIntensity.value = (1.3 - p * 0.6) * (1 + hov.current * 0.35 + leave * 1.6)
    m.volume.uniforms.uCam.value.copy(camera.position).sub(DOOR.pos)
    m.spill.uniforms.uStrength.value = 0.1 + steps.current * 0.06 - p * 0.05 + pulse * 0.35

    const age = t - live.lastScoreAt
    m.shallows.uniforms.uAge.value = age
    m.shallows.uniforms.uStrength.value = 1 + hov.current * 0.5 + pulse * 0.8

    light.current.color.copy(glow)
    light.current.intensity = 60 + p * 60 + pulse * 220
  })

  return (
    <>
    <group position={DOOR.pos}>
      <Frame m={m} />
      {/* the opening: a window into the lit room */}
      <mesh position={[0, H / 2, -0.02]} material={m.volume}>
        <planeGeometry args={[W, H]} />
      </mesh>
      {/* soft light in the air around the opening */}
      <mesh material={m.spill} position={[0, H * 0.5, 0.06]} renderOrder={2}>
        <planeGeometry args={[W * 3, H * 1.8]} />
      </mesh>
      <Motes open={steps} />
      {/* narrow spot aimed at the balloons so the water never gets a glossy hotspot */}
      <primitive object={target} />
      <spotLight ref={light} position={[0, H * 0.6, 0.8]} target={target} angle={0.17} penumbra={0.7} distance={30} decay={1.6} />
    </group>
    {/* where the door stands in the water: lapping rings, a contact line, light spilling over small waves */}
    <mesh material={m.shallows} position={[DOOR.pos.x, 0.03, DOOR.pos.z + 1.5]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
      <planeGeometry args={[W + 7, 7]} />
    </mesh>
    </>
  )
}


type Mats = { lanternPost: THREE.Material; lanternBeam: THREE.Material }

/** The door's frame: paper-lantern posts and lintel. The opening (W × H from the base) never changes. */
function Frame({ m }: { m: Mats }) {
  return (
    <>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (W / 2 + LP / 2), H / 2 + LP / 2, 0]} material={m.lanternPost}>
          <boxGeometry args={[LP, H + LP, LP]} />
        </mesh>
      ))}
      <mesh position={[0, H + LP / 2, 0]} material={m.lanternBeam}>
        <boxGeometry args={[W + LP * 2, LP, LP]} />
      </mesh>
    </>
  )
}

/** Dust drifting up through the open slot of light (variant B). */
function Motes({ open }: { open: MutableRefObject<number> }) {
  const N = 90
  const { geo, mat: pm } = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const seed = new Float32Array(N * 3)
    for (let i = 0; i < N; i++) seed.set([Math.random(), Math.random(), Math.random()], i * 3)
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 3))
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uColor: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        attribute vec3 seed; uniform float uTime; uniform float uOpen; varying float vA;
        void main(){
          float y = fract(seed.y + uTime * (0.03 + seed.z * 0.05)) * ${H.toFixed(2)};
          float x = (seed.x - 0.5) * ${W.toFixed(2)} * uOpen + sin(uTime * 0.6 + seed.z * 20.0) * 0.08;
          vec3 p = vec3(x, y, -0.1 - seed.z * 1.8);
          vA = sin(3.14159 * y / ${H.toFixed(2)}) * (0.5 + 0.5 * sin(uTime * 2.0 + seed.x * 40.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (14.0 + seed.z * 10.0) / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.6) * a * vA * 1.8, 1.0); }`,
    })
    return { geo, mat }
  }, [])
  useFrame(() => {
    pm.uniforms.uTime.value = now()
    pm.uniforms.uOpen.value = open.current
    sample('glow', live.progress, pm.uniforms.uColor.value)
  })
  return <points geometry={geo} material={pm} frustumCulled={false} renderOrder={3} />
}
