import * as THREE from 'three'

/**
 * Foil balloon material — the construction details that make mylar read as mylar (board pins 5, 6, 8):
 *  · HEAT-SEAL SEAM   a raised bead where the front and back sheets are welded (object z ≈ 0)
 *  · GATHER PLEATS    the foil bunches into fine pleats in the band either side of the seam
 *  · SATIN GRAIN      roughness varies across the sheet — a perfect mirror reads as CG chrome
 *  · SOFT DENTS       broad, low dents where the film isn't fully taut
 *  · WOBBLE           a softbody jiggle in the vertex shader, driven per-frame (variant C)
 * Optional thin-film iridescence + colour tint for the holo variant.
 */

export type FoilOptions = {
  /** half thickness of the inflated glyph in object space (bbox max z) */
  depth: number
  color?: THREE.ColorRepresentation
  roughness?: number
  iridescence?: number
  /** construction detail on/off (the "current" baseline has none) */
  construction?: boolean
  /** share one set of per-frame uniforms across a balloon's variant materials */
  uniforms?: FoilUniforms
}

export type FoilUniforms = {
  uWobble: { value: number }
  uWobblePhase: { value: number }
  uBreath: { value: number }
  /** press dimple: xyz = point in the glyph's local space, w = depth 0..1 (cursor touch light) */
  uPress: { value: THREE.Vector4 }
}

const NOISE = /* glsl */ `
  float fhash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float fnoise(vec3 x){
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(fhash(i), fhash(i + vec3(1,0,0)), f.x), mix(fhash(i + vec3(0,1,0)), fhash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(fhash(i + vec3(0,0,1)), fhash(i + vec3(1,0,1)), f.x), mix(fhash(i + vec3(0,1,1)), fhash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`

export const makeFoilUniforms = (): FoilUniforms => ({ uWobble: { value: 0 }, uWobblePhase: { value: 0 }, uBreath: { value: 0 }, uPress: { value: new THREE.Vector4() } })

export function makeFoilMaterial(o: FoilOptions) {
  const construction = o.construction !== false
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(o.color ?? '#E9EDF3'),
    metalness: 1,
    roughness: o.roughness ?? 0.2,
    clearcoat: construction ? 0.35 : 1,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.6,
    iridescence: o.iridescence ?? 0,
    iridescenceIOR: 1.35,
    iridescenceThicknessRange: [180, 620],
  })
  const uniforms: FoilUniforms = o.uniforms ?? makeFoilUniforms()

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uDepth: { value: o.depth } })
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uDepth; uniform float uWobble; uniform float uWobblePhase; uniform float uBreath; uniform vec4 uPress;
        varying vec3 vObj;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vObj = position;
        ${
          construction
            ? `// raised heat-seal bead along the weld line
               float zn0 = position.z / uDepth;
               transformed += normal * exp(-zn0 * zn0 / 0.006) * uDepth * 0.09;`
            : ''
        }
        // softbody jiggle: a travelling ripple through the body, plus a slow breath
        float w = sin(position.y * 9.0 + position.x * 4.0 - uWobblePhase) * uWobble;
        transformed += normal * (w * uDepth * 0.35 + uBreath * uDepth * 0.06);
        // fingertip dimple where the balloon is held (negative w = the pop back out)
        vec3 pd = position - uPress.xyz;
        transformed -= normal * uPress.w * exp(-dot(pd, pd) / 0.0035) * uDepth * 0.85;`,
      )

    if (!construction) return

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uDepth;
        varying vec3 vObj;
        ${NOISE}
        // screen-space bump: perturb the shading normal by a height field h (view-space units)
        vec3 foilBump(vec3 pos, vec3 n, float h){
          vec3 sx = dFdx(pos), sy = dFdy(pos);
          vec3 r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          return normalize(abs(det) * n - grad);
        }
        float foilBand, foilSeam;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        {
          float zn = vObj.z / uDepth;
          foilBand = exp(-zn * zn / 0.16);
          foilSeam = exp(-zn * zn / 0.006);
          // satin grain: broad smears + fine grain; pleat band and seam are duller
          float smear = fnoise(vObj * vec3(5.0, 5.0, 3.0));
          float grain = fnoise(vObj * 60.0);
          roughnessFactor = clamp(roughnessFactor * (0.55 + 0.75 * smear + 0.25 * grain) + foilBand * 0.1 + foilSeam * 0.14, 0.035, 1.0);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          // pleats run across the seam band (constant along z → stripes front-to-back)
          float pl = fnoise(vec3(vObj.xy * 70.0, 0.0)) * 0.7 + fnoise(vec3(vObj.xy * 150.0, 3.0)) * 0.3;
          float pleat = (1.0 - abs(pl * 2.0 - 1.0));
          pleat = pleat * pleat * foilBand;
          float dents = fnoise(vObj * 5.0);
          float h = foilSeam * 1.2 + pleat * 0.9 + dents * 0.2;
          normal = foilBump(-vViewPosition, normal, h * uDepth * 0.12);
        }`,
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        /* glsl */ `#include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          clearcoatNormal = normal;
        #endif`,
      )
  }
  // distinct program per construction flag (uniform-only differences otherwise share a program)
  mat.customProgramCacheKey = () => `foil-${construction ? 1 : 0}-${o.iridescence ? 1 : 0}`
  return { mat, uniforms }
}
