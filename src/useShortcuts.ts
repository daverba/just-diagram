import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import {
  copy, cut, duplicate, idle, nudge, paste, redo, removeSelection, select, selectAll, startEditing, undo, useStore, zoomTo, zoomToFit,
} from './store'

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('textarea, input')) return
      // Alt is used for copying while dragging; on Windows it would otherwise open the browser menu.
      if (e.key === 'Alt') return e.preventDefault()
      const { selection, view, mode, gesture } = useStore.getState()
      if (gesture) return
      const run = (fn: () => void) => { e.preventDefault(); fn() }

      if (e.metaKey || e.ctrlKey) {
        if (mode.type === 'menu') idle()
        // e.code, so shortcuts also work on non-Latin keyboard layouts.
        switch (e.code) {
          case 'KeyZ': return run(e.shiftKey ? redo : undo)
          case 'KeyY': return run(redo)
          case 'KeyA': return run(selectAll)
          case 'KeyC': return run(copy)
          case 'KeyX': return run(cut)
          case 'KeyV': return run(() => paste())
          case 'KeyD': return run(duplicate)
          case 'Equal': return run(() => zoomTo(view.z * 1.25))
          case 'Minus': return run(() => zoomTo(view.z / 1.25))
          case 'Digit0': return run(() => zoomTo(1))
        }
        return
      }
      if (e.key === 'Escape') return mode.type === 'idle' ? select([]) : idle()
      if (e.key === 'Delete' || e.key === 'Backspace') return run(() => { idle(); removeSelection() })
      if (e.shiftKey && e.code === 'Digit1') return run(zoomToFit)
      if ((e.target as Element).closest?.('button')) return
      if (ARROWS[e.key]) {
        const [dx, dy] = ARROWS[e.key], k = e.shiftKey ? 10 : 1
        return run(() => nudge(dx * k, dy * k))
      }
      if (selection.length === 1 && mode.type === 'idle' && !e.altKey && e.code !== 'Space') {
        if (e.key === 'Enter') return run(() => startEditing(selection[0]))
        // Typing on a selected item starts editing; focus moves in time to receive this key.
        if (e.key.length === 1) flushSync(() => startEditing(selection[0]))
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
}
