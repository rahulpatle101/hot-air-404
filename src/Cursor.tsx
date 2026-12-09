import { useEffect, useRef } from 'react'
import { live, store } from './store'

/**
 * Cursor (2026-12-09): your touch is a light, with blueprint brackets on hover.
 * Over the 3D scene the system cursor is replaced by a small warm light drawn in 3D (scene/CursorLight.tsx);
 * the foil catches it as you come close and dimples where you hold. Hovering a balloon, four signal-orange
 * corner brackets spring out from the pointer and lock onto its outline (the same gesture as the aim locking
 * onto the door); on grab they let go and the light takes over. Buttons, links and the HUD keep the normal pointer.
 */
export function CursorFx() {
  useEffect(() => {
    const cur = live.cursor
    const root = document.documentElement
    root.classList.add('cur-custom')
    const inScene = (t: EventTarget | null) => {
      const el = t as Element | null
      return !!el && el.tagName === 'CANVAS' && !el.closest('.intro')
    }
    const move = (e: PointerEvent) => {
      cur.x = e.clientX
      cur.y = e.clientY
      cur.touch = e.pointerType === 'touch'
      // while holding, the pointer is captured by the drag: stay "in the scene" until release
      cur.inCanvas = cur.held >= 0 || (inScene(e.target) && (!cur.touch || e.buttons > 0))
    }
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'touch') cur.inCanvas = false
    }
    const leave = () => void (cur.inCanvas = false)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerdown', move, { passive: true })
    window.addEventListener('pointerup', up, { passive: true })
    document.addEventListener('pointerleave', leave)
    return () => {
      root.classList.remove('cur-custom')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerdown', move)
      window.removeEventListener('pointerup', up)
      document.removeEventListener('pointerleave', leave)
      cur.inCanvas = false
    }
  }, [])
  return <HoverBrackets />
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

function HoverBrackets() {
  const br = useRef<(SVGPathElement | null)[]>([])
  const st = useRef({ bx: 0, by: 0, bw: 18, bh: 18, a: 0 })
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (ms: number) => {
      const dt = Math.min(0.05, (ms - last) / 1000)
      last = ms
      const c = live.cursor
      const s = st.current
      const reduced = store.get().reduced
      const over = c.inCanvas && !c.touch && c.over >= 0 && c.held < 0 && store.get().phase === 'play'
      // at rest the brackets wait, invisible, around the pointer, so a hover springs them out from your hand
      let tx = c.x - 9, ty = c.y - 9, tw = 18, th = 18
      if (over) {
        const r = c.rects[c.over]
        tx = r.x - 8; ty = r.y - 8; tw = r.w + 16; th = r.h + 16
      }
      const k = reduced ? 60 : over ? 16 : 30
      s.bx = damp(s.bx, tx, k, dt); s.by = damp(s.by, ty, k, dt)
      s.bw = damp(s.bw, tw, k, dt); s.bh = damp(s.bh, th, k, dt)
      s.a = damp(s.a, over ? 1 : 0, over ? 14 : 22, dt)
      const L = Math.min(14, Math.max(6, Math.min(s.bw, s.bh) * 0.28))
      const corners = [
        [s.bx, s.by, 1, 1], [s.bx + s.bw, s.by, -1, 1], [s.bx, s.by + s.bh, 1, -1], [s.bx + s.bw, s.by + s.bh, -1, -1],
      ]
      corners.forEach(([x, y, dx, dy], i) => {
        const p = br.current[i]
        if (!p) return
        p.setAttribute('d', `M${x + dx * L} ${y} H${x} V${y + dy * L}`)
        p.style.opacity = String(s.a)
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <svg className="cursor-fx" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <path key={i} ref={(el) => void (br.current[i] = el)} fill="none" strokeWidth="1.5" strokeLinecap="square" />
      ))}
    </svg>
  )
}
