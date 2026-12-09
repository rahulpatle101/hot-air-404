import { store, live } from './store'

/**
 * Sound · "living world" (Wave 3, 2026-12-09). Everything is synthesized in the browser except two CC0
 * Kenney impacts (public/sfx/CREDITS.md); missing files are skipped silently.
 *
 * One key (D). The ambience IS the progression: night is slow water, a low drone and a far bell buoy;
 * the pad breathes in once the first balloon is home; wind chimes drift from the island by dusk.
 * The door hums right of centre and swells as balloons near it, on each score, and when you hover it
 * as the exit. Relief blooms the home chord; the exit is a long breath in, then silence a beat before
 * the page turns. Browsers block audio until the first gesture, so nothing is scheduled for the intro.
 */
const NAMES = ['inflate', 'crinkle', 'whoosh', 'squeak', 'bell', 'miss', 'ambient'] as const
type Name = (typeof NAMES)[number] | 'bloom' | 'breath' | 'chime' | 'plip'

const PAD = [[146.83, 1.0], [220.0, 0.7], [369.99, 0.45], [554.37, 0.28], [659.26, 0.16]] as const // Dmaj9

let ctx: AudioContext | null = null
let master: GainNode | null = null
let reverbSend: GainNode | null = null
let meter: AnalyserNode | null = null
const buffers = new Map<Name, AudioBuffer>()

type Amb = { pad: GainNode; padFilter: BiquadFilterNode; water: GainNode; drone: GainNode; hum: GainNode; humFilter: BiquadFilterNode }
let amb: Amb | null = null

export async function unlockAudio() {
  if (ctx) return
  ctx = new AudioContext()
  master = ctx.createGain()
  master.gain.value = store.get().sound ? 1 : 0
  master.connect(ctx.destination)
  meter = ctx.createAnalyser()
  meter.fftSize = 2048
  master.connect(meter)
  reverbSend = ctx.createGain()
  reverbSend.connect(makeReverb(ctx)).connect(master)
  await Promise.all(
    NAMES.map(async (n) => {
      try {
        const res = await fetch(`/sfx/${n}.mp3`)
        if (!res.ok || !res.headers.get('content-type')?.includes('audio')) return
        buffers.set(n, await ctx!.decodeAudioData(await res.arrayBuffer()))
      } catch {
        /* optional asset */
      }
    }),
  )
  const sr = ctx.sampleRate
  const fallback = { crinkle: renderCrinkle, whoosh: renderWhoosh, inflate: renderInflate } as const
  for (const n of ['crinkle', 'whoosh', 'inflate'] as const) if (!buffers.has(n)) buffers.set(n, fallback[n](sr))
  if (!buffers.has('bell')) buffers.set('bell', await renderBell(sr))
  const [pad, bloom, chime] = await Promise.all([renderPad(sr, PAD), renderBloom(sr), renderChime(sr)])
  buffers.set('ambient', pad)
  buffers.set('bloom', bloom)
  buffers.set('chime', chime)
  buffers.set('breath', renderBreath(sr))
  buffers.set('plip', renderPlip(sr))
  startAmbient(pad, renderWater(sr))
  if (import.meta.env.DEV) Object.assign(window, { __sfx: { level, play, ctx } })
}

/* ------------------------------------------------------------------ playback */

let lastSqueak = 0
type Opts = { volume?: number; rate?: number; reverb?: number; jitter?: boolean; pan?: number }

export function play(name: Name, { volume = 1, rate = 1, reverb = 0, jitter = true, pan = 0 }: Opts = {}) {
  const buf = buffers.get(name)
  if (!ctx || !master || !buf) return
  // both bodies of a collision report it: one squeak per bump, never a pile-up
  if (name === 'squeak' && ctx.currentTime - lastSqueak < 0.12) return
  if (name === 'squeak') lastSqueak = ctx.currentTime
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = rate * (jitter ? 0.94 + Math.random() * 0.12 : 1)
  const g = ctx.createGain()
  g.gain.value = volume
  let out: AudioNode = src.connect(g)
  if (pan) {
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    out = out.connect(p)
  }
  out.connect(master)
  if (reverb > 0 && reverbSend) {
    const send = ctx.createGain()
    send.gain.value = reverb
    out.connect(send).connect(reverbSend)
  }
  src.start()
}

/** Score bells climb D · F# · A and resolve into the relief bloom. */
export function scoreRate(clearedBefore: number) {
  return [1, 1.2599, 1.4983][Math.min(clearedBefore, 2)]
}

/** Throw whoosh, pitched by how hard you threw. */
export function playThrow(speed: number) {
  play('whoosh', { volume: 0.3, rate: 0.8 + Math.min(speed, 14) * 0.035 })
}

/** A string tip leaving (or touching) the water: a tiny bubble plip, pitched and panned by where it is. */
export function playPlip(strength: number, pan = 0) {
  play('plip', { volume: Math.min(0.22, 0.06 + strength * 0.1), rate: 0.85 + Math.random() * 0.4, reverb: 0.35, pan })
}

/** Miss: a soft thud and a little two-note "aw". */
export function playMiss() {
  play('miss', { volume: 0.3 })
  play('squeak', { volume: 0.32, rate: 0.95, jitter: false })
  setTimeout(() => play('squeak', { volume: 0.28, rate: 0.7, jitter: false }), 160)
}

const waves = new WeakMap<BaseAudioContext, PeriodicWave>()
/** Rounded tone: fundamental + a whisper of the 2nd and 3rd harmonic (one per audio context). */
function softWave(ac: BaseAudioContext) {
  let w = waves.get(ac)
  if (!w) waves.set(ac, (w = ac.createPeriodicWave(new Float32Array([0, 0, 0, 0]), new Float32Array([0, 1, 0.12, 0.05]))))
  return w
}

/* ------------------------------------------------------------------ cues from the story */

let lastPhase = store.get().phase
store.subscribe(() => {
  const { sound, phase } = store.get()
  if (master && ctx) master.gain.setTargetAtTime(sound ? 1 : 0, ctx.currentTime, 0.1)
  if (phase === lastPhase) return
  lastPhase = phase
  if (!ctx || !master) return
  if (phase === 'done') play('bloom', { volume: 0.55, reverb: 0.5, jitter: false })
  if (phase === 'leaving') {
    play('breath', { volume: 0.5, reverb: 0.25, jitter: false })
    // everything falls silent a beat before the page turns
    if (store.get().sound) master.gain.setTargetAtTime(0, ctx.currentTime + 2.05, 0.06)
  }
})

/* ------------------------------------------------------------------ ambience */

function startAmbient(padBuf: AudioBuffer, waterBuf: AudioBuffer) {
  if (!ctx || !master || !reverbSend) return
  const ac = ctx
  const m = master
  const verb = (node: AudioNode, amt: number) => {
    const s = ac.createGain()
    s.gain.value = amt
    node.connect(s).connect(reverbSend!)
  }
  const loop = (buf: AudioBuffer, dest: AudioNode) => {
    const src = ac.createBufferSource()
    src.buffer = buf
    src.loop = true
    const g = ac.createGain()
    g.gain.value = 0
    src.connect(g).connect(dest)
    src.start()
    return g
  }
  // the pad: one filter and a long tail
  const padFilter = ac.createBiquadFilter()
  padFilter.type = 'lowpass'
  padFilter.frequency.value = 700
  padFilter.Q.value = 0.2
  padFilter.connect(m)
  const padWet = ac.createGain()
  padWet.gain.value = 0.55
  padFilter.connect(makeReverb(ac)).connect(padWet).connect(m)
  const pad = loop(padBuf, padFilter)

  // night water
  const water = loop(waterBuf, m)
  verb(water, 0.15)

  // a low drone (D2 + A2, slowly beating)
  const drone = ac.createGain()
  drone.gain.value = 0
  const dlp = ac.createBiquadFilter()
  dlp.type = 'lowpass'
  dlp.frequency.value = 320
  dlp.connect(drone).connect(m)
  verb(drone, 0.3)
  for (const [f, a] of [[73.42, 0.6], [73.62, 0.5], [110, 0.35], [110.25, 0.3]] as const) {
    const o = ac.createOscillator()
    o.setPeriodicWave(softWave(ac))
    o.frequency.value = f
    const g = ac.createGain()
    g.gain.value = a
    o.connect(g).connect(dlp)
    o.start()
  }

  // the door's hum, placed where the door is (right of centre)
  const hum = ac.createGain()
  hum.gain.value = 0
  const humFilter = ac.createBiquadFilter()
  humFilter.type = 'lowpass'
  humFilter.frequency.value = 600
  const humPan = ac.createStereoPanner()
  humPan.pan.value = 0.55
  humFilter.connect(hum).connect(humPan).connect(m)
  verb(humPan, 0.35)
  for (const [f, a] of [[146.83, 0.5], [147.3, 0.4], [220, 0.32], [329.63, 0.12]] as const) {
    const o = ac.createOscillator()
    o.setPeriodicWave(softWave(ac))
    o.frequency.value = f
    const g = ac.createGain()
    g.gain.value = a
    o.connect(g).connect(humFilter)
    o.start()
  }

  amb = { pad, padFilter, water, drone, hum, humFilter }
}

let nextBuoy = 0
let nextChime = 0

/** Called each frame from the scene: mixes the ambience for the current variant and world state. */
export function updateAmbient() {
  const near = live.nearDoor
  live.nearDoor = Math.max(0, near - 0.04) // balloons re-assert it every frame they're close
  if (!amb || !ctx) return
  const p = live.progress
  const t = ctx.currentTime
  const { phase } = store.get()
  const set = (g: AudioParam, val: number, tc = 1.2) => g.setTargetAtTime(val, t, tc)
  const S = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)))

  // the pad only breathes in once the first balloon is home
  set(amb.pad.gain, (0.03 + p * 0.13) * S(0.12, 0.45, p) * 1.5, 2.5)
  set(amb.padFilter.frequency, 600 + p * 700, 2.5)

  set(amb.water.gain, 0.022 - p * 0.012, 2)
  set(amb.drone.gain, 0.03 * (1 - S(0.3, 0.9, p)), 2.5)
  const hover = phase === 'done' ? live.doorHover : 0
  set(amb.hum.gain, 0.012 + near * 0.05 + hover * 0.045 + Math.exp(-(performance.now() / 1000 - live.lastScoreAt) * 1.5) * 0.04, 0.25)
  set(amb.humFilter.frequency, 500 + near * 700 + hover * 900, 0.3)
  if (phase !== 'leaving') {
    // a far bell buoy at night, wind chimes from the island once it's warm
    if (p < 0.45 && t > nextBuoy) {
      if (nextBuoy > 0) play('bell', { rate: 0.5, volume: 0.06, reverb: 0.9, pan: -0.5, jitter: false })
      nextBuoy = t + 9 + Math.random() * 7
    }
    if (phase === 'play' && p > 0.4 && t > nextChime) { // silent once all three are home
      const steps = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2]
      play('chime', { rate: steps[(Math.random() * steps.length) | 0], volume: 0.025 + p * 0.03, reverb: 0.6, pan: 0.45 + Math.random() * 0.3, jitter: false })
      nextChime = t + (Math.random() < 0.35 ? 0.25 : 1.5 + Math.random() * 3.5)
    }
  }
}

/** Dev: current output level (RMS / peak, dBFS). */
function level() {
  if (!meter) return null
  const d = new Float32Array(meter.fftSize)
  meter.getFloatTimeDomainData(d)
  let sum = 0
  let peak = 0
  for (const x of d) {
    sum += x * x
    peak = Math.max(peak, Math.abs(x))
  }
  const db = (x: number) => Math.round(20 * Math.log10(Math.max(x, 1e-6)) * 10) / 10
  return { rms: db(Math.sqrt(sum / d.length)), peak: db(peak) }
}

/* ------------------------------------------------------------------ rendered sounds */

const noise = () => Math.random() * 2 - 1
const buffer = (sr: number, secs: number, ch = 2) => new AudioBuffer({ length: Math.floor(sr * secs), sampleRate: sr, numberOfChannels: ch })

/** State-variable band-pass, sample by sample (cutoff can move per sample). */
function svf() {
  let lo = 0
  let bp = 0
  return (x: number, fc: number, q: number, sr: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(fc, sr / 6)) / sr)
    lo += f * bp
    const hi = x - lo - q * bp
    bp += f * hi
    return bp
  }
}

/** Water plip: a bubble's upward chirp (resonance rising as it closes) with a soft wet tick on top. */
function renderPlip(sr: number) {
  const b = buffer(sr, 0.16)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    let ph = 0
    for (let i = 0; i < d.length; i++) {
      const t = i / sr
      const f = 820 + 1300 * (1 - Math.exp(-t / 0.03))
      ph += (2 * Math.PI * f) / sr
      const env = (1 - Math.exp(-t / 0.002)) * Math.exp(-t / 0.028)
      const tick = t < 0.004 ? noise() * (1 - t / 0.004) * 0.25 : 0
      d[i] = (Math.sin(ph) * env + tick) * 0.6
    }
  }
  return b
}

/** Foil crinkle: clusters of tiny bright grains, front-loaded, softened at the very top. */
function renderCrinkle(sr: number) {
  const b = buffer(sr, 0.42)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    for (let g = 0; g < 70; g++) {
      const at = Math.floor(Math.pow(Math.random(), 1.8) * (d.length - sr * 0.01))
      const len = Math.floor(sr * (0.0015 + Math.random() * 0.005))
      const amp = (0.15 + Math.random() * 0.6) * (1 - at / d.length)
      let prev = 0
      for (let i = 0; i < len; i++) {
        const n = noise()
        d[at + i] += (n - prev) * amp * Math.exp(-i / (len * 0.35))
        prev = n
      }
    }
    let lp = 0
    for (let i = 0; i < d.length; i++) d[i] = lp += (d[i] - lp) * 0.55
  }
  return b
}

/** Whoosh: air through a band-pass that sweeps up and back, drifting left → right. */
function renderWhoosh(sr: number) {
  const dur = 0.75
  const b = buffer(sr, dur)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    const f = svf()
    for (let i = 0; i < d.length; i++) {
      const k = i / d.length
      const env = Math.pow(Math.sin(Math.PI * Math.pow(k, 0.7)), 2)
      const fc = 280 + 1200 * Math.sin(Math.PI * Math.pow(k, 0.8))
      const pan = c === 0 ? 1 - k * 0.6 : 0.4 + k * 0.6
      d[i] = f(noise(), fc, 0.9, sr) * env * pan * 1.6
    }
  }
  return b
}

/** Inflate: an airy rush rising in pitch, a soft low "fwoomp", and a little foil settling. */
function renderInflate(sr: number) {
  const dur = 1.15
  const b = buffer(sr, dur)
  const cr = renderCrinkle(sr)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    const f = svf()
    let ph = 0
    const cd = cr.getChannelData(c)
    for (let i = 0; i < d.length; i++) {
      const t = i / sr
      const k = t / dur
      const air = f(noise(), 400 + 2200 * k * k, 1.1, sr) * Math.sin(Math.PI * Math.min(1, k * 1.15)) * 0.5
      ph += (2 * Math.PI * (55 + 70 * k)) / sr
      const body = Math.sin(ph) * Math.exp(-((k - 0.78) ** 2) / 0.012) * 0.55
      const settle = k > 0.8 ? (cd[Math.floor((k - 0.8) * sr * 1.2)] ?? 0) * 0.35 : 0
      d[i] = (air + body + settle) * 0.2 // measured: sits with the score bell, not over it
    }
  }
  return b
}

/** Exit: a long breath in, rising and opening, cut clean at the end. */
function renderBreath(sr: number) {
  const dur = 2.5
  const b = buffer(sr, dur)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    const f = svf()
    let ph = 0
    for (let i = 0; i < d.length; i++) {
      const t = i / sr
      const k = t / dur
      const cut = Math.min(1, (dur - t) / 0.03)
      const air = f(noise(), 250 + 1700 * k * k, 1.3, sr) * k * k * 0.9
      ph += (2 * Math.PI * 73.42) / sr
      const sub = Math.sin(ph) * k * k * k * 0.25
      d[i] = (air + sub) * cut * 2.4
    }
  }
  return b
}

/** Night water: slow laps over a brown-noise wash, seamless 12s loop (crossfaded tail). */
function renderWater(sr: number) {
  const loop = 12
  const fade = 1
  const len = Math.floor(sr * loop)
  const b = buffer(sr, loop)
  const laps = Array.from({ length: 7 }, () => ({ at: Math.random() * loop, w: 0.5 + Math.random() * 0.9, a: 0.5 + Math.random() * 0.5 }))
  const lapAt = (t: number) =>
    laps.reduce((s, l) => {
      let dt = Math.abs(t - l.at)
      dt = Math.min(dt, loop - dt)
      return s + l.a * Math.exp(-(dt * dt) / (l.w * 0.25))
    }, 0)
  for (let c = 0; c < 2; c++) {
    const full = new Float32Array(Math.floor(sr * (loop + fade)))
    let brown = 0
    let lp = 0
    const f = svf()
    for (let i = 0; i < full.length; i++) {
      const t = (i / sr) % loop
      brown = brown * 0.995 + noise() * 0.06
      lp += (brown - lp) * 0.08
      const lap = lapAt(t + c * 0.15)
      const splash = f(noise(), 1800 + c * 300, 1.5, sr) * lap * lap * 0.05
      full[i] = lp * (0.35 + lap * 0.65) * 1.4 + splash
    }
    const d = b.getChannelData(c)
    for (let i = 0; i < len; i++) d[i] = full[i]
    const fl = Math.floor(sr * fade)
    for (let i = 0; i < fl; i++) {
      const k = i / fl
      d[i] = full[len + i] * (1 - k) + full[i] * k
    }
  }
  return b
}

/** Relief: the home chord (Dmaj9) blooming open over two seconds, then slowly letting go. */
async function renderBloom(sr: number) {
  const dur = 8
  const off = new OfflineAudioContext(2, Math.floor(sr * dur), sr)
  const lp = off.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(350, 0)
  lp.frequency.exponentialRampToValueAtTime(2600, 2.2)
  lp.frequency.exponentialRampToValueAtTime(900, 7)
  const out = off.createGain()
  out.gain.value = 0.16
  lp.connect(out).connect(off.destination)
  const notes = [[73.42, 0.8], [146.83, 1], [220, 0.8], [293.66, 0.7], [369.99, 0.6], [440, 0.5], [554.37, 0.35], [659.26, 0.25]] as const
  notes.forEach(([f, a], i) =>
    [-0.003, 0.003].forEach((dt, j) => {
      const o = off.createOscillator()
      o.setPeriodicWave(softWave(off))
      o.frequency.value = f * (1 + dt)
      const g = off.createGain()
      const at = 0.05 + i * 0.09 // the chord spreads upward like light
      g.gain.setValueAtTime(0, 0)
      g.gain.linearRampToValueAtTime(0, at)
      g.gain.linearRampToValueAtTime(a / 2, at + 1.4)
      g.gain.setTargetAtTime(0, 3.2, 1.3)
      const p = off.createStereoPanner()
      p.pan.value = (j ? 1 : -1) * (0.15 + i * 0.06)
      o.connect(g).connect(p).connect(lp)
      o.start(0)
    }),
  )
  return off.startRendering()
}

/** A small high chime (D6), short and glassy, for the island's wind chimes. */
async function renderChime(sr: number) {
  const dur = 3
  const off = new OfflineAudioContext(2, Math.floor(sr * dur), sr)
  const out = off.createGain()
  out.gain.value = 0.3
  out.connect(off.destination)
  const base = 1174.66
  for (const [r, a, dec] of [[1, 1, 2.2], [2.76, 0.35, 1.1], [5.4, 0.12, 0.5]] as const) {
    const o = off.createOscillator()
    o.frequency.value = base * r
    const g = off.createGain()
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(a, 0.003)
    g.gain.setTargetAtTime(0, 0.005, dec / 4.6)
    o.connect(g).connect(out)
    o.start(0)
  }
  return off.startRendering()
}

/* ------------------------------------------------------------------ pad, bowl, reverb */

/**
 * Soothing pad: Cmaj9 voiced wide and low, three slightly detuned soft voices per note
 * (gentle chorus), rounded waveform, heavy low-pass, very slow independent swells.
 * Every frequency is snapped to the loop length so the 20s loop is seamless.
 */
async function renderPad(sr: number, notes: readonly (readonly [number, number])[]): Promise<AudioBuffer> {
  const dur = 20
  const off = new OfflineAudioContext(2, Math.floor(sr * dur), sr)
  const detune = [-0.0035, 0, 0.0035] // ≈ ±6 cents → gentle chorus
  const snap = (f: number) => Math.round(f * dur) / dur // whole cycles per loop → seamless
  // rounded tone: fundamental + a whisper of the 2nd and 3rd harmonic
  const wave = off.createPeriodicWave(new Float32Array([0, 0, 0, 0]), new Float32Array([0, 1, 0.12, 0.05]))
  const lp = off.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 900
  lp.Q.value = 0.1
  const out = off.createGain()
  out.gain.value = 0.12
  lp.connect(out).connect(off.destination)
  notes.forEach(([f, amp], ni) =>
    detune.forEach((dt, di) => {
      const osc = off.createOscillator()
      osc.setPeriodicWave(wave)
      osc.frequency.value = snap(f * (1 + dt))
      const g = off.createGain()
      // very slow, independent swell per voice (periodic over the loop)
      const curve = new Float32Array(256)
      const cyc = 1 + ((ni + di) % 2)
      for (let k = 0; k < curve.length; k++)
        curve[k] = (amp / 3) * (0.8 + 0.2 * Math.sin((2 * Math.PI * cyc * k) / (curve.length - 1) + ni * 1.7 + di))
      g.gain.setValueCurveAtTime(curve, 0, dur)
      const pan = off.createStereoPanner()
      pan.pan.value = (di - 1) * 0.6
      osc.connect(g).connect(pan).connect(lp)
      osc.start(0)
    }),
  )
  return off.startRendering()
}

/**
 * Meditation bell / singing bowl. Inharmonic partials (bowl ratios), each a pair of
 * near-identical tones a fraction of a Hz apart for the slow "wah" beating, each with
 * its own long exponential decay, plus a soft felt-mallet strike.
 */
async function renderBell(sr: number): Promise<AudioBuffer> {
  const dur = 7
  const off = new OfflineAudioContext(2, Math.floor(sr * dur), sr)
  const base = 293.66 // D4
  const partials = [
    // ratio, amplitude, decay (s), beat (Hz)
    [1.0, 1.0, 6.5, 0.7],
    [2.76, 0.42, 4.0, 1.3],
    [5.4, 0.18, 2.2, 2.1],
    [8.93, 0.08, 1.2, 2.9],
    [13.34, 0.035, 0.7, 3.6],
  ] as const
  const out = off.createGain()
  out.gain.value = 0.32
  out.connect(off.destination)
  partials.forEach(([ratio, amp, decay, beat], i) => {
    ;[-beat / 2, beat / 2].forEach((b, j) => {
      const osc = off.createOscillator()
      osc.frequency.value = base * ratio + b
      const g = off.createGain()
      const a = (amp / 2) * (j === 0 ? 1 : 0.85)
      g.gain.setValueAtTime(0, 0)
      g.gain.linearRampToValueAtTime(a, 0.006 + i * 0.002) // soft mallet, not a click
      g.gain.setTargetAtTime(0, 0.01, decay / 4.6)
      const pan = off.createStereoPanner()
      pan.pan.value = j === 0 ? -0.25 : 0.25
      osc.connect(g).connect(pan).connect(out)
      osc.start(0)
    })
  })
  // felt-mallet strike: a tiny, dull puff of filtered noise
  const nbuf = off.createBuffer(1, Math.floor(sr * 0.05), sr)
  const nd = nbuf.getChannelData(0)
  for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.008))
  const noise = off.createBufferSource()
  noise.buffer = nbuf
  const bp = off.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 1200
  bp.Q.value = 0.8
  const ng = off.createGain()
  ng.gain.value = 0.12
  noise.connect(bp).connect(ng).connect(out)
  noise.start(0)
  return off.startRendering()
}

/** Long, soft reverb tail (generated impulse) so the pad feels like air, not a tone. */
function makeReverb(ac: AudioContext) {
  const sr = ac.sampleRate
  const len = Math.floor(sr * 4.5)
  const ir = ac.createBuffer(2, len, sr)
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2)
  }
  const conv = ac.createConvolver()
  conv.buffer = ir
  return conv
}

