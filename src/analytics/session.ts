import { store } from '../store'
import type { ExitVia } from './events'
import { context, loadVendor, refHost, tMs, track } from './track'

/**
 * Session lifecycle: the pageview, store-driven milestones, exits vs abandons, a short FPS sample.
 * Scene code only calls the small helpers at the bottom, so the visuals stay free of analytics logic.
 */

const s = {
  playAt: 0,
  throws: 0,
  misses: 0,
  drops: 0,
  grabbed: false,
  introSkipped: false,
  exited: false,
  abandoned: false, // a hidden tab can come back, so an exit may still follow an abandon
}

let booted = false
export function bootAnalytics(webgl: boolean) {
  if (booted) return
  booted = true
  track('page_404_viewed', {
    webgl,
    viewport: `${innerWidth}x${innerHeight}`,
    dpr: Math.round(devicePixelRatio * 100) / 100,
    referrer_host: refHost,
  })
  // PostHog loads once the page has painted, off the 3D critical path
  const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1200))
  idle(() => void loadVendor(), { timeout: 3000 })

  // abandon = the tab goes away before any exit (once; mobile often only fires visibilitychange)
  const abandon = () => {
    if (s.exited || s.abandoned) return
    s.abandoned = true
    const st = store.get()
    track('page_abandoned', { phase: st.phase, cleared: st.cleared, throws: s.throws, elapsed_ms: tMs() })
  }
  addEventListener('pagehide', abandon)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && abandon())

  if (!webgl) return
  // milestones straight from the store: no hooks needed in the scene for these
  let prev = store.get()
  store.subscribe(() => {
    const st = store.get()
    if (st.cleared > prev.cleared) track('digit_cleared', { n: st.cleared, elapsed_ms: tMs() - s.playAt, throws: s.throws })
    if (st.misses === 2 && prev.misses < 2) track('assist_used', { kind: 'magnet' })
    if (st.sound !== prev.sound) track('sound_toggled', { on: st.sound })
    if (st.phase === 'done' && prev.phase !== 'done')
      track('relief_shown', { total_ms: tMs() - s.playAt, throws: s.throws, misses: s.misses, drops: s.drops })
    prev = st
  })
}

/* ---------------- helpers called from the app / scene ---------------- */

export function markIntroSkipped() {
  s.introSkipped = true
}

export function trackPlayStart(timedOut: boolean) {
  s.playAt = tMs()
  track('intro_finished', { ms: s.playAt, skipped: s.introSkipped, timed_out: timedOut })
  sampleFps()
}

let ready = false
export function trackSceneReady() {
  if (ready) return
  ready = true
  track('scene_ready', { ms: tMs() })
}

export function trackGrab(digit: number) {
  track('balloon_grabbed', { digit, is_first: !s.grabbed, ms_since_play: tMs() - s.playAt })
  s.grabbed = true
}

export function trackThrow(digit: number, method: 'flick' | 'keyboard', speed: number, aim: 'in' | 'wide') {
  s.throws++
  track('balloon_thrown', { digit, method, speed: Math.round(speed * 10) / 10, aim, attempt_n: s.throws })
}

export function trackDrop(digit: number) {
  s.drops++
  track('balloon_dropped', { digit })
}

export function trackResolved(digit: number, result: 'score' | 'miss', assist: 'none' | 'magnet' | 'guided') {
  if (result === 'miss') s.misses++
  track('throw_resolved', { digit, result, assist, misses_in_row: store.get().misses + (result === 'miss' ? 1 : 0) })
}

export function trackAssist(kind: 'keyboard' | 'clear_all') {
  track('assist_used', { kind })
}

export function trackExit(via: ExitVia) {
  if (s.exited) return
  s.exited = true
  const st = store.get()
  track('page_exited', { via, phase: via === 'fallback_home' ? 'fallback' : st.phase, cleared: st.cleared, elapsed_ms: tMs() })
}

/** Frame times for the first 8s of play → p10 / p50 fps (the guardrail, not a profiler). */
function sampleFps() {
  const dts: number[] = []
  const until = performance.now() + 8000
  let last = performance.now()
  const tick = (t: number) => {
    dts.push(t - last)
    last = t
    if (t < until && document.visibilityState === 'visible') return void requestAnimationFrame(tick)
    if (dts.length < 30) return
    const fps = dts.slice(5).map((d) => 1000 / Math.max(d, 1)).sort((a, b) => a - b)
    const q = (p: number) => Math.round(fps[Math.floor(p * (fps.length - 1))])
    track('perf_sampled', { fps_p10: q(0.1), fps_p50: q(0.5), frames: fps.length })
  }
  requestAnimationFrame(tick)
}

export { context }
