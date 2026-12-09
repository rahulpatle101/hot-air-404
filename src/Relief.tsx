import { useEffect, useRef } from 'react'
import { live, type Phase } from './store'
import { screenTargets } from './introFx'

type Props = { phase: Phase; goHome: () => void; reduced: boolean }

/**
 * Beat 3 — relief · homecoming (Wave 3, 2026-12-09).
 * The three balloons come back out of the door and drift home up the island's beam (see Balloon.tsx),
 * while the headline rises in. The door itself is the button.
 */
export function Relief({ phase, goHome, reduced }: Props) {
  const show = phase === 'done' || phase === 'leaving'
  return <Homecoming show={show} active={phase === 'done'} goHome={goHome} reduced={reduced} />
}

type V = { show: boolean; active: boolean; goHome: () => void }

/** Letters rise in one by one, like the world exhaling. `mark` tags single letters for type styling. */
function Rise({ text, at = 0, mark }: { text: string; at?: number; mark?: (i: number) => string | undefined }) {
  return (
    <span className="rise" aria-label={text}>
      {text.split('').map((c, i) => (
        <span key={i} aria-hidden="true" className={mark?.(i)} style={{ animationDelay: `${at + i * 0.045}s` }}>
          {c === ' ' ? ' ' : c}
        </span>
      ))}
    </span>
  )
}

/* ---------------- the door is the button ---------------- */
function Homecoming({ show, active, goHome, reduced }: V & { reduced: boolean }) {
  const btn = useRef<HTMLButtonElement>(null!)
  useEffect(() => {
    if (!show) return
    let raf = 0
    const tick = () => {
      const r = screenTargets.doorRect
      const el = btn.current
      if (el && r.w > 0) {
        const pad = Math.max(10, r.w * 0.12)
        el.style.transform = `translate(${r.x - pad}px, ${r.y - pad}px)`
        el.style.width = `${r.w + pad * 2}px`
        el.style.height = `${r.h + pad * 2}px`
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    // keyboard users land on the way out (the last thing they pressed was a throw button)
    const a = document.activeElement as HTMLElement | null
    if (active && a?.classList.contains('kbd-throw')) btn.current?.focus({ preventScroll: true })
    return () => {
      cancelAnimationFrame(raf)
      live.doorHover = 0
    }
  }, [show, active])
  const HEAD = 'There you are.'
  const at = reduced ? 0 : 1.6
  // "are" in italic: the word that lands
  const mark = (i: number) => (i >= 10 && i <= 12 ? 'it' : undefined)
  const on = () => (live.doorHover = 1)
  const off = () => (live.doorHover = 0)
  return (
    <>
      <section className={`relief ${show ? 'show' : ''}`} aria-hidden={!active}>
        <p className="mono eyebrow">Sheet 404 — resolved</p>
        <h2>{show ? <Rise text={HEAD} at={at} mark={mark} /> : HEAD}</h2>
        <p className="sub">That page never existed, but home does.</p>
        <p className="mono door-hint">The door is open — step through.</p>
      </section>
      <button
        ref={btn}
        className={`door-hit ${show ? 'show' : ''}`}
        onClick={goHome}
        onPointerEnter={on}
        onPointerLeave={off}
        onFocus={on}
        onBlur={off}
        tabIndex={active ? 0 : -1}
        aria-label="Take me home"
      >
        <i className="br tl" />
        <i className="br tr" />
        <i className="br bl" />
        <i className="br br_" />
        <span className="mono door-label">
          HOME
        </span>
      </button>
    </>
  )
}
