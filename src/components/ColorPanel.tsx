import { useEffect, useRef, type CSSProperties } from 'react'
import { PALETTE } from '../model/color'
import { beginGesture, endGesture } from '../store'
import { Icon } from './icons'

export interface Tab<M> { value: M; label: string; icon: string; dashed?: boolean }

interface Props<M> {
  label: string
  tabs: Tab<M>[]
  mode: M
  color: string
  style: CSSProperties
  onMode: (mode: M) => void
  onColor: (color: string) => void
}

/** Any colour, through the browser's own colour picker. One undo step per visit. */
function CustomColor({ color, on, onColor }: { color: string; on: boolean; onColor: (c: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const picking = useRef(false)
  useEffect(() => {
    const el = input.current!
    const done = () => { if (picking.current) endGesture(); picking.current = false }
    // React's onChange fires on every step; the native event fires once, when the picker closes.
    const closed = () => { done(); el.blur() }
    el.addEventListener('change', closed)
    el.addEventListener('blur', done)
    return () => { el.removeEventListener('change', closed); el.removeEventListener('blur', done); done() }
  }, [])
  return (
    <label className="swatch custom" data-on={on} title="Custom color">
      <input ref={input} type="color" value={color} aria-label="Custom color" onChange={e => {
        if (!picking.current) { beginGesture(); picking.current = true }
        onColor(e.target.value)
      }} />
    </label>
  )
}

export function ColorPanel<M extends string>({ label, tabs, mode, color, style, onMode, onColor }: Props<M>) {
  const known = PALETTE.some(([, hex]) => hex === color)
  const shown = mode !== 'none'
  return (
    <div className="panel colors" style={style} role="group" aria-label={label}>
      <div className="tabs">
        {tabs.map(t => (
          <button key={t.value} aria-pressed={mode === t.value} onClick={() => onMode(t.value)}><Icon d={t.icon} dashed={t.dashed} />{t.label}</button>
        ))}
      </div>
      <div className="swatches">
        {PALETTE.map(([name, hex]) => (
          <button key={hex} className="swatch" style={{ background: hex }} title={name} aria-label={name} aria-pressed={shown && color === hex} onClick={() => onColor(hex)} />
        ))}
        <CustomColor color={color} on={shown && !known} onColor={onColor} />
      </div>
    </div>
  )
}
