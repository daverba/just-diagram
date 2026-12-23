import { KINDS, KIND_LABEL } from '../model/types'
import { canvasRect, connectToNew, leaveLoose, useStore } from '../store'
import { ShapeIcon } from './icons'

const W = 330, H = 56

/** Shown where a connector was dropped on empty canvas. */
export function ShapePicker() {
  const mode = useStore(s => s.mode)
  const view = useStore(s => s.view)
  if (mode.type !== 'picking') return null
  const r = canvasRect()
  const left = Math.max(8, Math.min(r.width - W - 8, mode.at.x * view.z + view.x + 12))
  const top = Math.max(8, Math.min(r.height - H - 8, mode.at.y * view.z + view.y + 12))
  return (
    <div className="panel picker" style={{ left, top }} role="menu" aria-label="Choose a shape to connect">
      {KINDS.map(kind => (
        <button key={kind} role="menuitem" title={KIND_LABEL[kind]} aria-label={KIND_LABEL[kind]} onClick={() => connectToNew(kind)}>
          <ShapeIcon kind={kind} />
        </button>
      ))}
      <i />
      <button role="menuitem" className="text" onClick={leaveLoose}>Don't connect</button>
    </div>
  )
}
