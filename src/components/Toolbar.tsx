import { FONT_SIZES, type Align, type Heads } from '../model/types'
import { canvasRect, patchText, selectionBounds, setHeads, startEditing, useStore } from '../store'
import { Icon, ICONS } from './icons'

const ALIGNS: Align[] = ['left', 'center', 'right']
const HEADS: { value: Heads; icon: string; label: string }[] = [
  { value: 'none', icon: ICONS.headsNone, label: 'No arrowheads' },
  { value: 'end', icon: ICONS.headsEnd, label: 'Arrowhead at the end' },
  { value: 'both', icon: ICONS.headsBoth, label: 'Arrowheads at both ends' },
]
const HEIGHT = 44

export function Toolbar() {
  const { doc, selection, view, dragging, mode, editing, tween } = useStore()
  if (dragging || tween || mode.type !== 'idle' || !selection.length) return null
  const bounds = selectionBounds(doc, selection)
  if (!bounds) return null
  const connectors = doc.connectors.filter(c => selection.includes(c.id))
  const shapes = doc.shapes.filter(s => selection.includes(s.id))
  const items = [...shapes, ...connectors]
  const first = items.find(i => i.text) ?? items[0]
  const onlyLines = !shapes.length
  // Text styling only makes sense once there is text, or while it is being typed.
  const styling = !!first.text || !!editing
  const canAdd = !styling && items.length === 1
  if (!styling && !canAdd && !onlyLines) return null
  const all = <T,>(get: (i: (typeof items)[number]) => T, v: T) => items.every(i => get(i) === v)

  const r = canvasRect(), half = (styling ? 130 : canAdd ? 45 : 0) + (onlyLines ? 57 : 0)
  // As close as possible while leaving room for a shape's connection circle.
  const gap = onlyLines ? 14 : 28
  const above = bounds.y * view.z + view.y - gap - HEIGHT
  const below = (bounds.y + bounds.h) * view.z + view.y + gap
  const top = above >= 8 ? above : Math.max(8, Math.min(below, r.height - HEIGHT - 8))
  const left = Math.max(half + 8, Math.min(r.width - half - 8, (bounds.x + bounds.w / 2) * view.z + view.x))

  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? FONT_SIZES.find(s => s > first.fontSize) : FONT_SIZES.findLast(s => s < first.fontSize)
    if (next) patchText(selection, { fontSize: next })
  }

  return (
    // Keeps focus in the text being edited while its style is changed.
    <div className="panel toolbar" style={{ left, top }} role="toolbar" aria-label="Style" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
      {canAdd && <button className="add-text" onClick={() => startEditing(first.id)}>+ Text</button>}
      {styling && <>
        <button aria-label="Smaller text" title="Smaller text" disabled={first.fontSize <= FONT_SIZES[0]} onClick={() => step(-1)}><Icon d={ICONS.minus} /></button>
        <span className="size" aria-label="Font size">{first.fontSize}</span>
        <button aria-label="Larger text" title="Larger text" disabled={first.fontSize >= FONT_SIZES.at(-1)!} onClick={() => step(1)}><Icon d={ICONS.plus} /></button>
        <i />
        <button className="bold" aria-label="Bold" title="Bold" aria-pressed={all(i => i.bold, true)} onClick={() => patchText(selection, { bold: !all(i => i.bold, true) })}>B</button>
        <i />
        {ALIGNS.map(a => (
          <button key={a} aria-label={`Align ${a}`} title={`Align ${a}`} aria-pressed={all(i => i.align, a)} onClick={() => patchText(selection, { align: a })}><Icon d={ICONS[a]} /></button>
        ))}
      </>}
      {onlyLines && (styling || canAdd) && <i />}
      {onlyLines && HEADS.map(h => (
        <button key={h.value} aria-label={h.label} title={h.label} aria-pressed={connectors.every(c => c.heads === h.value)} onClick={() => setHeads(selection, h.value)}><Icon d={h.icon} /></button>
      ))}
    </div>
  )
}
