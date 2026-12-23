import { useEffect, useRef, useState } from 'react'
import { downloadPng, downloadSvg } from '../export'
import type { Doc } from '../model/types'
import { notify, stopEditing, untangleDiagram, useStore } from '../store'

export function TopBar() {
  const [open, setOpen] = useState(false)
  const empty = useStore(s => s.doc.shapes.length + s.doc.connectors.length === 0)
  const untangling = useStore(s => s.untangling)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', away, true)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', esc) }
  }, [open])

  const run = async (download: (d: Doc) => Promise<void>) => {
    setOpen(false)
    stopEditing()
    try { await download(useStore.getState().doc) }
    catch (e) { notify({ kind: 'error', title: 'Download failed', text: e instanceof Error ? e.message : 'Please try again.' }) }
  }

  return (
    <header className="topbar">
      <h1 className="logo">Just diagram</h1>
      <div className="topbar-right" ref={root}>
        <button className="untangle" aria-busy={untangling} title="Lead connectors around shapes and each other" onMouseDown={e => e.preventDefault()} onClick={untangleDiagram}>Untangle</button>
        <button className="download" disabled={empty} title={empty ? 'Add a shape first' : undefined}
          aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          Download diagram
        </button>
        {open && (
          <div className="menu" role="menu">
            <button role="menuitem" autoFocus onClick={() => run(downloadPng)}>PNG <span>Image, 2x size</span></button>
            <button role="menuitem" onClick={() => run(downloadSvg)}>SVG <span>Scalable vector</span></button>
          </div>
        )}
      </div>
    </header>
  )
}
