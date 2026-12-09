import { markIntroSkipped } from './analytics/session'
import { useEffect, useRef } from 'react'
import { handoffOn, screenTargets } from './introFx'

// drafting labels: DM Mono, lowercase notes (see styles.css · Type)
const DRAFT = { font: '300 12.5px "DM Mono", ui-monospace, monospace', track: '0.3px' }

/**
 * Beat 1 — "Signal lost".
 * A HUD-framed, halftone dot-matrix 404 assembles out of scattered dots, glitches,
 * then collapses like a CRT switching off (line → point → flash) and hands over to
 * the 3D scene where the digits re-inflate as foil.
 * Everything is drawn on one 2D canvas. Click / key skips.
 */

const T = {
  grid: 0,
  frame: 150,
  assemble: 200, // dots start flying in
  assembled: 1200,
  caption: 900,
  collapseY: 2050,
  collapseX: 2330,
  flash: 2480,
  done: 2520,
}

const INK = [221, 230, 255] // #DDE6FF
const AMBER = 'rgba(255, 196, 120, 0.9)'

type Dot = {
  tx: number; ty: number; sx: number; sy: number; r: number; delay: number; nx: number; ny: number
  /** hand-off: which digit, and (C) whether it becomes a star, where, how big, when */
  i: number; star: boolean; stx: number; su: number; sr: number; d2: number
}
type Dust = { x: number; y: number; vx: number; vy: number; r: number; ph: number }

const easeOutExpo = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x))
const easeInCubic = (x: number) => x * x * x
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/**
 * onFinish starts the 3D world. With a hand-off variant the canvas keeps drawing over the live scene
 * and calls onDone when its overlay is finished (the current version never calls it).
 */
export function Intro({ onFinish, onDone, reduced }: { onFinish: () => void; onDone?: () => void; reduced: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const finished = useRef(false)
  // Callbacks live in refs so a parent re-render (new function identities) can never restart the animation.
  const cb = useRef({ onFinish, onDone })
  cb.current = { onFinish, onDone }

  useEffect(() => {
    const cvs = canvas.current!
    const ctx = cvs.getContext('2d')!
    let raf = 0
    let dots: Dot[] = []
    let dust: Dust[] = []
    let W = 0
    let H = 0
    let box = { x: 0, y: 0, w: 0, h: 0 }
    let glyphBottom = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const path = decodeURIComponent(window.location.pathname || '/')
    const shownPath = path.length > 28 ? path.slice(0, 26) + '…' : path
    const start = performance.now()
    const finish = () => {
      if (finished.current) return
      finished.current = true
      cb.current.onFinish()
    }
    // ---- hand-off variants (lab `intro`) ----
    const hv = !reduced && handoffOn()
    const S = 2150 // hand-off begins once the HUD has gone
    const HAND = hv ? 2150 : T.done
    const END = hv ? 3950 : T.done
    let ended = false
    const done = () => {
      if (ended) return
      ended = true
      finish()
      if (hv) cb.current.onDone?.()
    }

    // glitch events: short spikes of RGB split + horizontal slice tears
    const spikes = Array.from({ length: 7 }, (_, i) => 420 + i * 230 + Math.random() * 140)

    async function layout() {
      W = window.innerWidth
      H = window.innerHeight
      cvs.width = W * dpr
      cvs.height = H * dpr
      cvs.style.width = W + 'px'
      cvs.style.height = H + 'px'

      try {
        await document.fonts.load('700 200px "Geist Mono"')
      } catch {
        /* fall back to system mono */
      }
      // sample "404" into a halftone grid
      const fontSize = Math.min(W * 0.36, H * 0.42, 420)
      const off = document.createElement('canvas')
      const ow = Math.ceil(fontSize * 2.1)
      const oh = Math.ceil(fontSize * 1.0)
      off.width = ow
      off.height = oh
      const o = off.getContext('2d')!
      o.fillStyle = '#fff'
      o.font = `700 ${fontSize}px "Geist Mono", ui-monospace, monospace`
      o.textAlign = 'center'
      o.textBaseline = 'middle'
      o.fillText('404', ow / 2, oh / 2 + fontSize * 0.04)
      const img = o.getImageData(0, 0, ow, oh).data
      const step = Math.max(5, Math.round(fontSize / 34))
      const ox = W / 2 - ow / 2
      const oy = H / 2 - oh / 2 - H * 0.03
      dots = []
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      for (let y = 0; y < oh; y += step)
        for (let x = 0; x < ow; x += step) {
          // coverage over the cell → halftone radius
          let cov = 0
          for (let yy = 0; yy < step; yy += 2)
            for (let xx = 0; xx < step; xx += 2) {
              const px = Math.min(ow - 1, x + xx), py = Math.min(oh - 1, y + yy)
              cov += img[(py * ow + px) * 4 + 3]
            }
          cov /= 255 * Math.ceil(step / 2) ** 2
          if (cov < 0.08) continue
          const tx = ox + x + step / 2
          const ty = oy + y + step / 2
          minX = Math.min(minX, tx); maxX = Math.max(maxX, tx); minY = Math.min(minY, ty); maxY = Math.max(maxY, ty)
          const a = Math.random() * Math.PI * 2
          const d = Math.max(W, H) * (0.25 + Math.random() * 0.45)
          dots.push({
            tx, ty,
            sx: W / 2 + Math.cos(a) * d,
            sy: H / 2 + Math.sin(a) * d * 0.6,
            r: step * 0.46 * (0.3 + 0.7 * Math.sqrt(cov)),
            delay: Math.random() * 380 + ((tx - ox) / ow) * 260,
            nx: 0,
            ny: 0,
            i: 0,
            star: Math.random() < 0.62,
            stx: Math.random(),
            su: Math.pow(Math.random(), 1.25),
            sr: 0.5 + Math.random() * 0.9,
            d2: Math.random() * 380,
          })
        }
      // halftone shading: dots grow toward the bottom of the glyphs
      for (const d of dots) {
        d.nx = (d.tx - minX) / Math.max(1, maxX - minX)
        d.ny = (d.ty - minY) / Math.max(1, maxY - minY)
        d.r *= 0.5 + 0.5 * d.ny
        d.i = Math.min(2, Math.floor(d.nx * 3))
      }
      dust = Array.from({ length: Math.round((W * H) / 9000) }, () => ({
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.012, vy: -0.004 - Math.random() * 0.01,
        r: Math.random() * 1.1 + 0.3, ph: Math.random() * 6.28,
      }))
      glyphBottom = maxY + step * 0.5
      const pad = step * 4
      box = { x: minX - pad * 1.6, y: minY - pad, w: maxX - minX + pad * 3.2, h: maxY - minY + pad * 2 }
    }

    function typed(text: string, t: number, at: number, cps = 55) {
      const n = Math.floor(((t - at) / 1000) * cps)
      if (n <= 0) return ''
      return n >= text.length ? text : text.slice(0, n) + (Math.floor(t / 90) % 2 ? '▍' : '')
    }

    const CX = () => W / 2
    const CY = () => H / 2 - H * 0.03
    const target = (i: number) => (screenTargets.ready ? screenTargets.balloons[i] : { x: CX() + (i - 1) * box.w * 0.33, y: CY() })
    const horizon = () => (screenTargets.ready ? screenTargets.horizonY : glyphBottom)

    function flashAt(x: number, y: number, f: number, size: number) {
      if (f <= 0) return
      const rad = (6 + f * 90) * size
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
      g.addColorStop(0, `rgba(255,255,255,${0.9 * f})`)
      g.addColorStop(0.3, `rgba(200,215,255,${0.35 * f})`)
      g.addColorStop(1, 'rgba(200,215,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      const sl = (20 + f * 160) * size
      ctx.fillStyle = `rgba(230,238,255,${0.6 * f})`
      ctx.fillRect(x - 0.6, y - sl, 1.2, sl * 2)
      ctx.fillRect(x - sl * 0.6, y - 0.6, sl * 1.2, 1.2)
    }
    function dotsPath(each: (d: Dot) => [number, number, number] | null) {
      ctx.beginPath()
      for (const d of dots) {
        const q = each(d)
        if (!q || q[2] <= 0.05) continue
        ctx.moveTo(q[0] + q[2], q[1])
        ctx.arc(q[0], q[1], q[2], 0, Math.PI * 2)
      }
      ctx.fill()
    }

    /** The glossy-floor reflection. Mirrors where each dot is now (so it assembles with the 404), fading with depth
     *  below the floor in alpha bands — the same in the intro and the hand-off, so nothing snaps between them. */
    function reflection(pts: (readonly [x: number, y: number, sink: number, r: number] | null)[], floorY: number, alpha: number) {
      const depth = box.h * 0.34
      const BANDS = 8
      for (let b = 0; b < BANDS; b++) {
        const a = alpha * 0.85 * (1 - (b + 0.5) / BANDS)
        if (a <= 0.003) continue
        ctx.fillStyle = `rgba(${INK.join(',')},${a})`
        ctx.beginPath()
        for (const q of pts) {
          if (!q || q[3] <= 0.02) continue
          const y = floorY + (floorY - q[1]) * 0.82 + q[2]
          const u = (y - floorY) / depth
          if (u < 0 || u >= 1 || Math.floor(u * BANDS) !== b) continue
          const rr = q[3]
          ctx.moveTo(q[0] + rr, y)
          ctx.arc(q[0], y, rr, 0, Math.PI * 2)
        }
        ctx.fill()
      }
    }

    /** Everything after the collapse begins: dots → stars, clusters → balloons. Draws over the live 3D scene. */
    function handoff(t: number) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, W, H)
      const hy = horizon()
      const floorY = glyphBottom + 10
      const ink = (a: number) => `rgba(${INK.join(',')},${a})`

      // nothing dies: dots drift up into the night's stars; three clusters become the balloons
      const bg = 1 - easeInOut(clamp01((t - S) / 950))
      ctx.fillStyle = `rgba(4,5,11,${bg})`
      ctx.fillRect(0, 0, W, H)
      ctx.globalCompositeOperation = 'lighter'
      reflection(
        dots.map((d) => {
          const k = easeInOut(clamp01((t - S - d.d2 * 0.4) / 700))
          return k >= 1 ? null : [d.tx, d.ty, k * 90, d.r * 0.85 * (1 - k)]
        }),
        floorY,
        0.16,
      )
      // clusters (the RGB-stacked dots summed to white just before this, so they start white)
      ctx.fillStyle = 'rgba(255,255,255,0.95)'
      dotsPath((d) => {
        if (d.star) return null
        const k = easeInOut(clamp01((t - S - d.d2 * 0.5) / 820))
        const P = target(d.i)
        return [lerp(d.tx, P.x, k), lerp(d.ty, P.y, k), d.r * (1 - k)]
      })
      // stars: individual alpha so they can twinkle and hand over to the 3D stars
      for (const d of dots) {
        if (!d.star) continue
        const k = easeInOut(clamp01((t - S - d.d2) / 1050))
        const a = (0.85 + 0.15 * (1 - k)) * (1 - clamp01((t - S - 1150 - d.d2) / 700)) * (k > 0.9 ? 0.6 + 0.4 * Math.sin(t / 140 + d.stx * 50) : 1)
        if (a <= 0.02) continue
        const x = lerp(d.tx, d.stx * W, k), y = lerp(d.ty, d.su * hy * 0.88, k)
        const rr = lerp(d.r, d.sr, k)
        ctx.fillStyle = k < 1 ? `rgba(${lerp(255, INK[0], k)},${lerp(255, INK[1], k)},${lerp(255, INK[2], k)},${a})` : ink(a)
        ctx.beginPath()
        ctx.arc(x, y, rr, 0, Math.PI * 2)
        ctx.fill()
      }
      const f = Math.exp(-Math.pow((t - S - 760) / 160, 2))
      for (let i = 0; i < 3; i++) flashAt(target(i).x, target(i).y, f, 0.4)
      ctx.globalCompositeOperation = 'source-over'
    }

    function frame(now: number) {
      const freeze = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('introT') || NaN) : NaN
      const t = !isNaN(freeze) ? freeze : reduced ? Math.min(now - start, T.assembled + 600) : now - start
      if (hv && t >= S) {
        handoff(t)
        if (t >= HAND) finish()
        if (!isNaN(freeze)) { raf = requestAnimationFrame(frame); return }
        if (t >= END) return done()
        raf = requestAnimationFrame(frame)
        return
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#04050B'
      ctx.fillRect(0, 0, W, H)

      // With the hand-off on, the CRT collapse never runs: the dots go straight on into the world, and every layer
      // the hand-off doesn't draw (grid, dust, glow, colour fringe, scanlines, vignette) eases out just before it.
      const pre = hv ? 1 - easeInOut(clamp01((t - (S - 350)) / 350)) : 1
      const collapsing = !hv && t > T.collapseY
      const uiAlpha = clamp01((t - T.frame) / 300) * (1 - clamp01((t - T.collapseY + 120) / 220))

      // ---- blueprint grid ----
      const gA = clamp01(t / 500) * 0.07 * (hv ? pre : 1 - clamp01((t - T.collapseY) / 250))
      if (gA > 0) {
        ctx.strokeStyle = `rgba(90,120,255,${gA})`
        ctx.lineWidth = 1
        const g = 48
        ctx.beginPath()
        for (let x = (W / 2) % g; x < W; x += g) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H) }
        for (let y = (H / 2) % g; y < H; y += g) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5) }
        ctx.stroke()
      }

      // ---- dust: a faint drifting point cloud ----
      const dustA = clamp01(t / 700) * (hv ? pre : 1 - clamp01((t - T.collapseY) / 300))
      if (dustA > 0) {
        for (const p of dust) {
          const x = (p.x + p.vx * t + W) % W
          const y = (p.y + p.vy * t + H) % H
          const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t / 420 + p.ph))
          ctx.fillStyle = `rgba(150,170,255,${0.22 * tw * dustA})`
          ctx.fillRect(x, y, p.r, p.r)
        }
      }

      // ---- glitch state ----
      const spike = !reduced && spikes.some((s) => t > s && t < s + 70)
      const split = (spike ? 7 : 1.2 + Math.sin(t / 130) * 0.6) * pre
      const tearY = spike ? box.y + Math.random() * box.h : -1
      const tearH = spike ? 6 + Math.random() * 26 : 0
      const tearDX = spike ? (Math.random() - 0.5) * 60 : 0

      // ---- collapse transforms (CRT off) ----
      const cy = H / 2 - H * 0.03 + 0, cx = W / 2
      const ky = hv ? 0 : Math.pow(clamp01((t - T.collapseY) / (T.collapseX - T.collapseY)), 1.6)
      const kx = hv ? 0 : easeInCubic(clamp01((t - T.collapseX) / (T.flash - T.collapseX)))
      const boost = 1 + ky * 1.5 + kx * 2

      const built = clamp01((t - T.assemble - 200) / 900) * (1 - kx)
      const sweepNow = ((t - T.assembled) / 1100) % 1.6 - 0.3
      ctx.globalCompositeOperation = 'lighter'

      // ---- backlight: cool cobalt glow behind the type, so it has depth ----
      if (built > 0) {
        const pulse = t > T.assembled && !collapsing ? Math.exp(-((sweepNow - 0.5) ** 2) / 0.08) * 0.35 : 0
        const R = box.w * 0.75
        const bl = ctx.createRadialGradient(cx, cy, 0, cx, cy, R)
        bl.addColorStop(0, `rgba(40,70,255,${(0.2 + pulse * 0.15) * built * pre})`)
        bl.addColorStop(0.45, `rgba(30,50,200,${0.08 * built * pre})`)
        bl.addColorStop(1, 'rgba(20,30,120,0)')
        ctx.fillStyle = bl
        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(1, 0.62)
        ctx.translate(-cx, -cy)
        ctx.fillRect(cx - R, cy - R, R * 2, R * 2)
        ctx.restore()
      }

      // ---- dot glow: soft phosphor halo ----
      if (built > 0 && !collapsing) {
        ctx.fillStyle = `rgba(150,175,255,${0.045 * built * pre})`
        ctx.beginPath()
        for (const d of dots) {
          const rr = d.r * 2.6
          ctx.moveTo(d.tx + rr, d.ty)
          ctx.arc(d.tx, d.ty, rr, 0, Math.PI * 2)
        }
        ctx.fill()
      }

      // ---- where every dot is right now (assembling, tearing, collapsing) ----
      const pts = dots.map((d) => {
        const k = easeOutExpo(clamp01((t - T.assemble - d.delay) / 650))
        if (k <= 0) return null
        let x = d.sx + (d.tx - d.sx) * k
        let y = d.sy + (d.ty - d.sy) * k
        if (y > tearY && y < tearY + tearH) x += tearDX
        // CRT collapse: squash to a line, then to a point
        y = cy + (y - cy) * (1 - ky)
        x = cx + (x - cx) * (1 - kx)
        const r = d.r * (k < 1 ? 0.6 + 0.4 * k : 1) * (1 - ky * 0.45) * (1 - kx * 0.6)
        return [x, y, r, k] as const
      })

      // ---- glossy floor: the 404 mirrored on a dark reflective surface (echoes the water) ----
      const floorY = glyphBottom + 10
      reflection(pts.map((q) => (q ? [q[0], q[1], 0, q[2] * 0.85 * q[3]] : null)), cy + (floorY - cy) * (1 - ky), 0.16)
      if (built > 0) {
        // a hairline horizon where type meets floor
        const hz = ctx.createLinearGradient(cx - box.w * 0.6, 0, cx + box.w * 0.6, 0)
        hz.addColorStop(0, 'rgba(120,150,255,0)')
        hz.addColorStop(0.5, `rgba(150,175,255,${0.35 * built * (1 - ky) * pre})`)
        hz.addColorStop(1, 'rgba(120,150,255,0)')
        ctx.fillStyle = hz
        ctx.fillRect(cx - box.w * 0.6, floorY, box.w * 1.2, 1)
      }

      // ---- dots, drawn three times (R, G, B offset) additively ----
      const channels: [number, number, string][] = [
        [-split, 0, `rgba(255,60,90,`],
        [0, 0, `rgba(${INK[0]},${INK[1]},${INK[2]},`],
        [split, 0, `rgba(60,140,255,`],
      ]
      for (const [dx, dy, col] of channels) {
        ctx.fillStyle = col + (dx === 0 ? 0.78 : 0.5) + ')'
        ctx.beginPath()
        for (const q of pts) {
          if (!q) continue
          const [x, y, r] = q
          ctx.moveTo(x + dx + r, y + dy)
          ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2)
        }
        ctx.fill()
      }

      // a band of light sweeping across the halftone
      const sweepX = sweepNow
      if (t > T.assembled && !collapsing && pre > 0) {
        ctx.fillStyle = `rgba(255,255,255,${0.55 * pre})`
        ctx.beginPath()
        for (const d of dots) {
          const b = Math.exp(-((d.nx - sweepX + d.ny * 0.25) ** 2) / 0.004)
          if (b < 0.05) continue
          const rr = d.r * (1 + 0.35 * b)
          ctx.moveTo(d.tx + rr, d.ty)
          ctx.arc(d.tx, d.ty, rr, 0, Math.PI * 2)
        }
        ctx.fill()
      }

      // bright scanline glow during collapse
      if (collapsing) {
        const lw = (1 - kx) * Math.min(W * 0.9, box.w * 1.1)
        const glow = ctx.createLinearGradient(cx - lw / 2, 0, cx + lw / 2, 0)
        glow.addColorStop(0, 'rgba(200,215,255,0)')
        glow.addColorStop(0.5, `rgba(235,240,255,${0.5 * ky * boost * 0.4})`)
        glow.addColorStop(1, 'rgba(200,215,255,0)')
        ctx.fillStyle = glow
        ctx.fillRect(cx - lw / 2, cy - 2 - ky * 3, lw, 4 + ky * 6)
      }
      // anamorphic lens streak: a long thin line of light across the screen as the image dies
      if (collapsing) {
        const sA = (ky * 0.35 + kx * 0.5) * (t > T.flash ? Math.max(0, 1 - (t - T.flash) / 120) : 1)
        const st = ctx.createLinearGradient(0, 0, W, 0)
        st.addColorStop(0, 'rgba(90,130,255,0)')
        st.addColorStop(0.5, `rgba(170,200,255,${sA})`)
        st.addColorStop(1, 'rgba(90,130,255,0)')
        ctx.fillStyle = st
        ctx.fillRect(0, cy - 0.75, W, 1.5)
      }
      // final point flash
      if (t > T.collapseX) {
        const f = clamp01((t - T.collapseX) / (T.flash - T.collapseX))
        const rad = 6 + f * 90
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
        g.addColorStop(0, `rgba(255,255,255,${0.9 * f})`)
        g.addColorStop(0.3, `rgba(200,215,255,${0.35 * f})`)
        g.addColorStop(1, 'rgba(200,215,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2)
        // four-point star
        const sl = 20 + f * 160
        const vg = ctx.createLinearGradient(0, cy - sl, 0, cy + sl)
        vg.addColorStop(0, 'rgba(200,215,255,0)')
        vg.addColorStop(0.5, `rgba(230,238,255,${0.7 * f})`)
        vg.addColorStop(1, 'rgba(200,215,255,0)')
        ctx.fillStyle = vg
        ctx.fillRect(cx - 0.6, cy - sl, 1.2, sl * 2)
      }
      ctx.globalCompositeOperation = 'source-over'

      // ---- HUD frame + telemetry ----
      if (uiAlpha > 0) {
        const snap = 1 + (1 - easeOutExpo(clamp01((t - T.frame) / 450))) * 0.12
        const bw = box.w * snap, bh = box.h * snap
        const bx = cx - bw / 2, by = box.y + box.h / 2 - bh / 2
        const L = Math.min(34, bw * 0.08)
        ctx.strokeStyle = `rgba(${INK.join(',')},${0.75 * uiAlpha})`
        ctx.lineWidth = 1.5
        ctx.beginPath()
        // corner brackets
        ctx.moveTo(bx, by + L); ctx.lineTo(bx, by); ctx.lineTo(bx + L, by)
        ctx.moveTo(bx + bw - L, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + L)
        ctx.moveTo(bx, by + bh - L); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + L, by + bh)
        ctx.moveTo(bx + bw - L, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - L)
        // centre ticks
        ctx.moveTo(cx, by - 8); ctx.lineTo(cx, by - 2)
        ctx.moveTo(cx, by + bh + 2); ctx.lineTo(cx, by + bh + 8)
        ctx.stroke()

        // scanning line inside the frame
        const sweep = ((t - T.frame) % 1400) / 1400
        ctx.fillStyle = `rgba(120,150,255,${0.12 * uiAlpha})`
        ctx.fillRect(bx + 2, by + sweep * bh, bw - 4, 1)

        ctx.font = DRAFT.font
        ctx.letterSpacing = DRAFT.track
        ctx.textBaseline = 'alphabetic'
        const mono = (txt: string, x: number, y: number, align: CanvasTextAlign, color = `rgba(${INK.join(',')},${0.72 * uiAlpha})`) => {
          ctx.textAlign = align
          ctx.fillStyle = color
          ctx.fillText(txt, x, y)
        }
        const ls = (s: string) => s.toLowerCase() // lowercase notes
        mono(ls(typed(`GET ${shownPath}`, t, T.frame + 100)), bx, by - 16, 'left')
        mono(ls(typed('STATUS 404 · NOT FOUND', t, T.frame + 250)), bx + bw, by - 16, 'right', AMBER.replace('0.9', String(0.85 * uiAlpha)))
        mono(ls(typed('ROUTE → ∅   SIGNAL LOST', t, T.frame + 420)), bx, by + bh + 26, 'left')
        mono(ls(`T+${(t / 1000).toFixed(2)}S`), bx + bw, by + bh + 26, 'right')

        ctx.letterSpacing = '0px'
        // caption: Fraunces italic, thin and deflated — it inflates on the relief screen
        const capPx = Math.round(Math.min(24, Math.max(18, W * 0.016)))
        const capY = Math.max(by + bh + 78, glyphBottom + 10 + box.h * 0.36 + 30)
        const capInk = `rgba(238,241,250,${0.92 * uiAlpha})`
        ctx.font = `italic 300 ${capPx + 5}px "Fraunces", Georgia, serif`
        // Laid out once at its full width, so the line never shifts as it appears (no centred re-flow, no caret).
        // Each letter fades in and settles a few px, staggered.
        const CAP = 'This page drifted off.'
        const x0 = cx - ctx.measureText(CAP).width / 2
        ctx.textAlign = 'left'
        for (let i = 0; i < CAP.length; i++) {
          const k = clamp01((t - T.caption - i * 28) / 260)
          if (k <= 0) break
          if (CAP[i] === ' ') continue
          const e = 1 - Math.pow(1 - k, 3)
          ctx.globalAlpha = e
          ctx.fillStyle = capInk
          ctx.fillText(CAP[i], x0 + ctx.measureText(CAP.slice(0, i)).width, capY + (1 - e) * 5)
        }
        ctx.globalAlpha = 1
      }

      // scanlines + vignette
      ctx.fillStyle = `rgba(255,255,255,${0.018 * pre})`
      for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1)
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75)
      v.addColorStop(0, 'rgba(0,0,0,0)')
      v.addColorStop(1, `rgba(0,0,0,${0.55 * pre})`)
      ctx.fillStyle = v
      ctx.fillRect(0, 0, W, H)

      if (!isNaN(freeze)) { raf = requestAnimationFrame(frame); return }
      if (!reduced && t >= T.done) return finish()
      if (reduced && now - start > 900) return finish()
      raf = requestAnimationFrame(frame)
    }

    let alive = true
    const fontReady = Promise.all([document.fonts.load('italic 300 24px Fraunces'), document.fonts.load(DRAFT.font)]).catch(() => null)
    Promise.all([layout(), fontReady]).then(() => alive && (raf = requestAnimationFrame(frame)))
    const skip = () => {
      if (!finished.current) markIntroSkipped()
      done()
    }
    window.addEventListener('keydown', skip, { once: true })
    cvs.addEventListener('pointerdown', skip, { once: true })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', skip)
    }
  }, [reduced])

  return <canvas ref={canvas} className="intro-canvas" aria-hidden="true" />
}
