import { useRef, useState, type PointerEvent } from 'react'
import { shapePath } from '../model/geometry'
import { INK } from '../model/color'
import { STROKE } from '../model/scene'
import { DEFAULT_SIZE, KINDS, KIND_LABEL, type ShapeKind } from '../model/types'
import { addShape, addShapeInView, idle, setMode, snapNew, stopEditing, useStore } from '../store'
import { Icon, ICONS, ShapeIcon } from './icons'

/** Faint preview of a shape, centred on the pointer. */
export function Ghost({ kind, x, y }: { kind: ShapeKind; x: number; y: number }) {
  const z = useStore(s => s.view.z)
  const { w, h } = DEFAULT_SIZE[kind]
  return (
    <svg className="ghost" style={{ left: x, top: y }} width={(w + 4) * z} height={(h + 4) * z} viewBox={`-2 -2 ${w + 4} ${h + 4}`}>
      <path d={shapePath(kind, { x: 0, y: 0, w, h })} fill="#fff" stroke={INK} strokeWidth={STROKE} strokeLinejoin="round" />
    </svg>
  )
}

export function Sidebar() {
  const armed = useStore(s => s.mode.type === 'placing' ? s.mode.kind : null)
  const [drag, setDrag] = useState<{ kind: ShapeKind; x: number; y: number } | null>(null)
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button) return
    stopEditing()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, y: e.clientY, moved: false }
  }
  const move = (e: PointerEvent, kind: ShapeKind) => {
    const s = start.current
    if (!s) return
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 4) s.moved = true
    if (s.moved) setDrag({ kind, ...snapNew(kind, e.clientX, e.clientY, !e.metaKey && !e.ctrlKey).client })
  }
  const up = (e: PointerEvent, kind: ShapeKind) => {
    const s = start.current
    start.current = null
    setDrag(null)
    if (!s) return
    if (!s.moved) return armed === kind ? idle() : setMode({ type: 'placing', kind })
    const drop = snapNew(kind, e.clientX, e.clientY, !e.metaKey && !e.ctrlKey)
    if (drop.over) addShape(kind, drop.center)
  }

  return (
    <nav className="sidebar" aria-label="Shapes">
      {KINDS.map(kind => (
        <button key={kind} className="shape-button" aria-pressed={armed === kind} title={KIND_LABEL[kind]} aria-label={KIND_LABEL[kind]}
          onPointerDown={down} onPointerMove={e => move(e, kind)} onPointerUp={e => up(e, kind)}
          onPointerCancel={() => { start.current = null; setDrag(null); setMode({ type: 'idle' }) }}
          onDoubleClick={() => addShapeInView(kind)}
          // A click without a pointer comes from the keyboard.
          onClick={e => { if (!e.detail) addShapeInView(kind) }}>
          <ShapeIcon kind={kind} />
        </button>
      ))}
      {/* Placeholder until there are more shapes to add. */}
      <button className="shape-button more" aria-disabled="true" aria-label="More shapes, coming soon" title="More shapes coming soon">
        <Icon d={ICONS.plus} />
      </button>
      {drag && <Ghost {...drag} />}
    </nav>
  )
}
