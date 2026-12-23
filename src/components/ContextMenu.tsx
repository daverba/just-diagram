import { useEffect, useRef, type KeyboardEvent } from 'react'
import { canCopy, canPaste, canvasRect, copy, cut, duplicate, idle, paste, removeSelection, restack, selectAll, startEditing, useStore } from '../store'

const MOD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+'
const W = 216

type Item = { label: string; keys?: string; run: () => void; off?: boolean } | null

export function ContextMenu() {
  const mode = useStore(s => s.mode)
  const view = useStore(s => s.view)
  const selection = useStore(s => s.selection)
  const root = useRef<HTMLDivElement>(null)
  const open = mode.type === 'menu'

  useEffect(() => {
    if (!open) return
    root.current?.focus()
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) idle() }
    addEventListener('pointerdown', away, true)
    addEventListener('blur', idle)
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('blur', idle) }
  }, [open])

  if (mode.type !== 'menu') return null
  const { at, on } = mode
  const text: Item[] = selection.length === 1 ? [{ label: 'Edit text', keys: 'Enter', run: () => startEditing(selection[0]) }, null] : []
  const remove: Item = { label: 'Delete', keys: '⌫', run: removeSelection }
  const items: Item[] = on === 'canvas'
    ? [{ label: 'Paste here', keys: `${MOD}V`, run: () => paste(at), off: !canPaste() }, { label: 'Select all', keys: `${MOD}A`, run: selectAll }]
    : on === 'connector' && !canCopy() ? [...text, remove]
    : [
        { label: 'Copy', keys: `${MOD}C`, run: copy },
        { label: 'Cut', keys: `${MOD}X`, run: cut },
        { label: 'Paste here', keys: `${MOD}V`, run: () => paste(at), off: !canPaste() },
        { label: 'Duplicate', keys: `${MOD}D`, run: duplicate },
        null,
        ...text,
        ...(on === 'shape' ? [{ label: 'Bring to front', run: () => restack('front') }, { label: 'Send to back', run: () => restack('back') }, null] : []),
        remove,
      ]

  const height = items.reduce((h, i) => h + (i ? 34 : 13), 12)
  const r = canvasRect()
  const left = Math.max(8, Math.min(r.width - W - 8, at.x * view.z + view.x))
  const top = Math.max(8, Math.min(r.height - height - 8, at.y * view.z + view.y))

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    const buttons = [...root.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[now < 0 ? (step > 0 ? 0 : buttons.length - 1) : (now + step + buttons.length) % buttons.length].focus()
  }

  return (
    <div ref={root} className="panel context" role="menu" tabIndex={-1} style={{ left, top }} onKeyDown={onKeyDown} onContextMenu={e => e.preventDefault()}>
      {items.map((item, i) => item
        ? <button key={i} role="menuitem" disabled={item.off} onClick={() => { idle(); item.run() }}>{item.label}{item.keys && <kbd>{item.keys}</kbd>}</button>
        : <hr key={i} />)}
    </div>
  )
}
