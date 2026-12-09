import { useCallback, useEffect, useState } from 'react'
import { Intro } from './Intro'
import { Lab } from './Lab'
import { Relief } from './Relief'
import { CursorFx } from './Cursor'
import { Scene } from './scene/Scene'
import { actions, live, now, store, useStore } from './store'
import { play, unlockAudio } from './sfx'
import { handoffOn } from './introFx'
import { trackAssist, trackExit, trackPlayStart } from './analytics/session'


export default function App() {
  const phase = useStore((s) => s.phase)
  const cleared = useStore((s) => s.cleared)
  const misses = useStore((s) => s.misses)
  const sound = useStore((s) => s.sound)
  const reduced = useStore((s) => s.reduced)
  const [glitchGone, setGlitchGone] = useState(false)
  const [hudWait, setHudWait] = useState(false)
  const handoff = !reduced

  // Beat 1: signal lost → the error collapses → digits re-inflate as foil
  const startPlay = useCallback((timedOut = false) => {
    if (store.get().phase !== 'glitch') return
    trackPlayStart(timedOut)
    live.introAt = now()
    store.set({ phase: 'play' })
    play('inflate')
    if (!handoffOn()) {
      setTimeout(() => setGlitchGone(true), 900)
    } else {
      // the intro keeps drawing its hand-off over the live scene and removes itself (safety net here)
      setTimeout(() => setGlitchGone(true), 2600)
      setHudWait(true)
      setTimeout(() => setHudWait(false), 1300)
    }
  }, [])
  const introDone = useCallback(() => setGlitchGone(true), [])
  const introFinish = useCallback(() => startPlay(), [startPlay]) // stable: a new function here would restart the intro
  useEffect(() => {
    if (import.meta.env.DEV && location.search.includes('introT')) return
    const safety = setTimeout(() => startPlay(true), 6000) // never trap anyone behind the intro
    return () => clearTimeout(safety)
  }, [startPlay])

  useEffect(() => {
    const unlock = () => unlockAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  const goHome = () => {
    if (store.get().phase === 'leaving') return
    trackExit('door')
    live.leaveAt = now()
    store.set({ phase: 'leaving' })
    setTimeout(() => window.location.assign('/'), reduced ? 300 : 2450)
  }

  const hint =
    cleared === 0 && misses === 0
      ? 'Drag a number. Flick it toward the light.'
      : misses >= 2
        ? 'The door is helping now. Try again.'
        : cleared === 1
          ? 'One down. The world is warming up.'
          : cleared === 2
            ? 'Last one.'
            : 'Flick upward to throw it deeper.'

  return (
    <div className={`app phase-${phase}${hudWait ? ' hud-wait' : ''}`} data-cleared={cleared}>
      <Scene />
      <CursorFx />
      <Lab />

      {!glitchGone && (
        <div className={`intro ${handoff ? 'hold' : phase !== 'glitch' ? 'out' : ''}`}>
          <Intro onFinish={introFinish} onDone={introDone} reduced={reduced} />
        </div>
      )}

      <header className="hud top">
        <a className="home-link" href="/" aria-label="Home" onClick={() => trackExit('hud_home')}>
          Home <span aria-hidden="true">→</span>
        </a>
      </header>

      <h1 className="sr-only">404 — This page doesn't exist. Throw the three balloons through the door, or go home.</h1>

      <footer className={`hud bottom ${phase === 'done' || phase === 'leaving' ? 'hide' : ''}`}>
        <p className="mono hint">{hint}</p>
        <div className="right">
          <div className="assist">
            {[0, 1, 2].map((i) => (
              <button key={i} className="kbd-throw" onClick={() => { if (actions.guided.get(i)?.()) trackAssist('keyboard') }}>
                Send digit {i + 1} through the door
              </button>
            ))}
            {reduced && (
              <button className="mono clear-all" onClick={() => { trackAssist('clear_all'); actions.guideAll() }}>
                Clear all
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* blueprint sheet: a ticked drafting frame and an engineering title block (series, state, progress, sound) */}
      <>
        <div className="sheet-frame" aria-hidden="true" />
        <div className={`title-block mono ${phase === 'done' || phase === 'leaving' ? 'hide' : ''}`}>
          <div className="tb-cell tb-wide"><small>Project</small>Hot Air</div>
          <div className="tb-cell"><small>Sheet</small>404</div>
          <div className="tb-cell"><small>Rev</small>{['Night', 'Lilac', 'Dusk', 'Day'][cleared]}</div>
          <div className="tb-cell tb-prog"><small>Cleared</small>
            <span className="tb-dots">{[0, 1, 2].map((i) => <i key={i} className={i < cleared ? 'on' : ''} />)}</span> {cleared}/3
          </div>
          <button className="tb-cell tb-sound" aria-pressed={sound} aria-label={`Sound ${sound ? 'on' : 'off'}`} onClick={() => store.set({ sound: !sound })}>
            <small>Sound</small>{sound ? 'On' : 'Off'}
          </button>
          <div className="tb-cell"><small>Series</small>Day 007/100</div>
        </div>
      </>

      <p className="sr-only" aria-live="polite">
        {cleared > 0 ? `${cleared} of 3 cleared.` : ''}
      </p>

      <Relief phase={phase} goHome={goHome} reduced={reduced} />

      <div className={`whiteout ${phase === 'leaving' ? 'on' : ''}`} />
    </div>
  )
}

