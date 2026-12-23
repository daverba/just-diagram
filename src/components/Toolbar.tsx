import { useLayoutEffect, useRef, useState } from 'react'
import { outlineFor } from '../model/color'
import { FONT_SIZES, type Align, type Connector, type FillMode, type Heads, type Rect, type Shape, type StrokeStyle } from '../model/types'
import { canvasRect, patchText, restyle, selectionBounds, setHeads, startEditing, useStore } from '../store'
import { ColorPanel, type Tab } from './ColorPanel'
import { Icon, ICONS } from './icons'

const ALIGNS: Align[] = ['left', 'center', 'right']
const HEADS: { value: Heads; icon: string; label: string }[] = [
  { value: 'none', icon: ICONS.headsNone, label: 'No arrowheads' },
  { value: 'end', icon: ICONS.headsEnd, label: 'Arrowhead at the end' },
  { value: 'both', icon: ICONS.headsBoth, label: 'Arrowheads at both ends' },
]
const FILL_TABS: Tab<FillMode>[] = [
  { value: 'solid', label: 'Fill', icon: ICONS.fill },
  { value: 'transparent', label: 'Transparent', icon: ICONS.square, dashed: true },
  { value: 'none', label: 'No fill', icon: ICONS.square },
]
const STROKE_TABS: Tab<StrokeStyle>[] = [
  { value: 'solid', label: 'Solid', icon: ICONS.line },
  { value: 'dashed', label: 'Dashed', icon: ICONS.line, dashed: true },
  { value: 'none', label: 'None', icon: ICONS.none },
]
const HEIGHT = 44
const PANEL = { w: 366, h: 126 }

export function Toolbar() {
  const { doc, selection, dragging, mode, tween } = useStore()
  if (dragging || tween || mode.type !== 'idle' || !selection.length) return null
  const bounds = selectionBounds(doc, selection)
  if (!bounds) return null
  return <Bar key={selection.join()} bounds={bounds} shapes={doc.shapes.filter(s => selection.includes(s.id))} connectors={doc.connectors.filter(c => selection.includes(c.id))} />
}

function Bar({ bounds, shapes, connectors }: { bounds: Rect; shapes: Shape[]; connectors: Connector[] }) {
  const { selection, view, editing } = useStore()
  const [open, setOpen] = useState<'fill' | 'stroke' | null>(null)
  const [width, setWidth] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { setWidth(root.current!.offsetWidth) })

  const items = [...shapes, ...connectors]
  const first = items.find(i => i.text) ?? items[0]
  const onlyLines = !shapes.length
  // Text styling only makes sense once there is text, or while it is being typed.
  const styling = !!first.text || !!editing
  const canAdd = !styling && items.length === 1
  const all = <T,>(get: (i: (typeof items)[number]) => T, v: T) => items.every(i => get(i) === v)

  const r = canvasRect()
  // As close as possible while leaving room for a shape's connection circle.
  const gap = onlyLines ? 14 : 28
  const above = bounds.y * view.z + view.y - gap - HEIGHT
  const below = (bounds.y + bounds.h) * view.z + view.y + gap
  const top = above >= 8 ? above : Math.max(8, Math.min(below, r.height - HEIGHT - 8))
  const left = Math.max(8, Math.min(r.width - width - 8, (bounds.x + bounds.w / 2) * view.z + view.x - width / 2))
  // The colour panel opens away from the shape, unless there is no room.
  const roomAbove = top - PANEL.h - 8 >= 8, roomBelow = top + HEIGHT + 8 + PANEL.h <= r.height - 8
  const panelStyle = {
    left: Math.max(8, Math.min(r.width - PANEL.w - 8, left + width / 2 - PANEL.w / 2)) - left,
    top: (above >= 8 ? roomAbove : !roomBelow) ? -PANEL.h - 8 : HEIGHT + 8,
  }

  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? FONT_SIZES.find(s => s > first.fontSize) : FONT_SIZES.findLast(s => s < first.fontSize)
    if (next) patchText(selection, { fontSize: next })
  }

  const shape = shapes[0], outlined = shape ?? connectors[0]
  const strokeName = onlyLines ? 'Line color' : 'Border color'
  // With shapes and connectors selected together, colours apply to the shapes.
  const restroke = (patch: (i: Shape | Connector) => { stroke?: string; strokeStyle?: StrokeStyle }) => restyle(onlyLines ? null : patch, onlyLines ? patch : null)

  return (
    // Keeps focus in the text being edited while its style is changed.
    <div ref={root} className="panel toolbar" style={{ left, top, visibility: width ? undefined : 'hidden' }} role="toolbar" aria-label="Style"
      onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
      {canAdd && <><button className="add-text" onClick={() => startEditing(first.id)}>+ Text</button><i /></>}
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
        <i />
      </>}

      {shape && (
        <button aria-label="Fill color" title="Fill color" aria-expanded={open === 'fill'} onClick={() => setOpen(open === 'fill' ? null : 'fill')}>
          <span className="chip" data-none={shape.fillMode === 'none'} style={{ background: shape.fillMode === 'none' ? undefined : shape.fill, opacity: shape.fillMode === 'transparent' ? 0.5 : undefined }} />
        </button>
      )}
      <button aria-label={strokeName} title={strokeName} aria-expanded={open === 'stroke'} onClick={() => setOpen(open === 'stroke' ? null : 'stroke')}>
        <span className="chip ring" data-none={outlined.strokeStyle === 'none'} style={outlined.strokeStyle === 'none' ? undefined : { borderColor: outlined.stroke, borderStyle: outlined.strokeStyle }} />
      </button>

      {onlyLines && <i />}
      {onlyLines && HEADS.map(h => (
        <button key={h.value} aria-label={h.label} title={h.label} aria-pressed={connectors.every(c => c.heads === h.value)} onClick={() => setHeads(selection, h.value)}><Icon d={h.icon} /></button>
      ))}

      {open === 'fill' && shape && (
        <ColorPanel label="Fill color" tabs={FILL_TABS} mode={shape.fillMode} color={shape.fill} style={panelStyle}
          onMode={fillMode => restyle(() => ({ fillMode }), null)}
          onColor={fill => restyle(s => ({ fill, fillMode: s.fillMode === 'none' ? 'solid' : s.fillMode, stroke: outlineFor(fill) }), null)} />
      )}
      {open === 'stroke' && (
        <ColorPanel label={strokeName} tabs={STROKE_TABS} mode={outlined.strokeStyle} color={outlined.stroke} style={panelStyle}
          onMode={strokeStyle => restroke(() => ({ strokeStyle }))}
          onColor={stroke => restroke(i => ({ stroke, strokeStyle: i.strokeStyle === 'none' ? 'solid' : i.strokeStyle }))} />
      )}
    </div>
  )
}
