import { useEffect } from 'react'
import { LAB_ELEMENTS, LAB_ON, lab, useLab, type LabKey } from './labStore'

/** Floating variant switcher (lab mode only). Keys 0–3 / A–C flip the active element's variant. */
export function Lab() {
  if (!LAB_ON || Object.keys(LAB_ELEMENTS).length === 0) return null
  return (
    <div className="lab" role="group" aria-label="Design variants">
      {(Object.keys(LAB_ELEMENTS) as LabKey[]).map((k) => (
        <Row key={k} k={k} />
      ))}
    </div>
  )
}

function Row({ k }: { k: LabKey }) {
  const cur = useLab(k)
  const opts = LAB_ELEMENTS[k].options as Record<string, string>
  const keys = Object.keys(opts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.tagName === 'INPUT') return
      const i = '0123'.indexOf(e.key)
      const byLetter = keys.indexOf(e.key.toUpperCase())
      const pick = byLetter >= 0 ? keys[byLetter] : i >= 0 ? keys[i] : null
      if (pick) lab.set(k, pick)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [k, keys])
  return (
    <div className="lab-row">
      <span className="lab-name">{LAB_ELEMENTS[k].label}</span>
      {keys.map((o) => (
        <button key={o} className={o === cur ? 'on' : ''} onClick={() => lab.set(k, o)} title={opts[o]}>
          <b>{o}</b> {opts[o]}
        </button>
      ))}
    </div>
  )
}
