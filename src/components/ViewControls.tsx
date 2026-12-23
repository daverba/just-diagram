import { redo, undo, useStore, zoomTo, zoomToFit } from '../store'
import { Icon, ICONS } from './icons'

export function ViewControls() {
  const z = useStore(s => s.view.z)
  const canUndo = useStore(s => s.past.length > 0)
  const canRedo = useStore(s => s.future.length > 0)
  return (
    <div className="panel controls" onMouseDown={e => e.preventDefault()}>
      <button aria-label="Undo" title="Undo (⌘Z)" disabled={!canUndo} onClick={undo}><Icon d={ICONS.undo} /></button>
      <button aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!canRedo} onClick={redo}><Icon d={ICONS.redo} /></button>
      <i />
      <button aria-label="Zoom out" title="Zoom out (⌘−)" onClick={() => zoomTo(z / 1.25)}><Icon d={ICONS.minus} /></button>
      <button className="zoom" title="Reset to 100% (⌘0)" onClick={() => zoomTo(1)}>{Math.round(z * 100)}%</button>
      <button aria-label="Zoom in" title="Zoom in (⌘+)" onClick={() => zoomTo(z * 1.25)}><Icon d={ICONS.plus} /></button>
      <button aria-label="Zoom to fit" title="Zoom to fit (⇧1)" onClick={zoomToFit}><Icon d={ICONS.fit} /></button>
    </div>
  )
}
