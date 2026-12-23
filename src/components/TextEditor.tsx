import { useLayoutEffect, useRef } from 'react'
import { innerWidth } from '../model/geometry'
import { labelPoint } from '../model/route'
import { connectorPoints, finder, textColor } from '../model/scene'
import { LABEL_MAX_W, labelLayout, LINE_HEIGHT } from '../model/text'
import { patchText, stopEditing, useStore } from '../store'

export function TextEditor() {
  const { doc, editing, view } = useStore()
  const ref = useRef<HTMLTextAreaElement>(null)
  const shape = doc.shapes.find(s => s.id === editing)
  const connector = doc.connectors.find(c => c.id === editing)
  const item = shape ?? connector

  // Matches the textarea's height to its text, so it stays vertically centred.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0'
    el.style.height = `${el.scrollHeight}px`
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])

  if (!item) return null
  let cx: number, cy: number, w: number
  if (shape) {
    cx = shape.x + shape.w / 2; cy = shape.y + shape.h / 2; w = innerWidth(shape.kind, shape.w)
  } else {
    const pts = connectorPoints(connector!, finder(doc))
    if (!pts) return null
    ;({ x: cx, y: cy } = labelPoint(pts)); w = Math.min(LABEL_MAX_W, labelLayout(connector!).w + 4)
  }

  return (
    <div className="editor" style={{ transform: `translate(${cx * view.z + view.x}px, ${cy * view.z + view.y}px) scale(${view.z})` }}>
      <textarea ref={ref} value={item.text} rows={1} spellCheck={false}
        className={connector ? 'label' : undefined}
        aria-label={connector ? 'Connector text' : 'Shape text'}
        style={{ width: w, fontSize: item.fontSize, fontWeight: item.bold ? 700 : 400, textAlign: item.align, color: shape && textColor(shape), lineHeight: LINE_HEIGHT }}
        onChange={e => patchText([item.id], { text: e.target.value })}
        onBlur={stopEditing}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); stopEditing() }
        }} />
    </div>
  )
}
