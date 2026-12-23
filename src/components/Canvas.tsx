import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { contains, dist, intersects, NORMAL, shapePath, union } from '../model/geometry'
import { connectorPoints, DASH, finder, labelPrims, linePrims, pointsBetween, shapePrims, STROKE, type Prim } from '../model/scene'
import { roundedPath } from '../model/route'
import { fit, MIN_H, MIN_W } from '../model/text'
import { isAnchor, shapeOf, SIDES, type Anchor, type Connector, type Pt, type Rect, type Shape } from '../model/types'
import {
  addShape, beginGesture, connectTarget, dragItems, dropConnector, endGesture, startCopying, hoverPort, idle, pan, patchShapes, portCircle, select, setCanvas, setMode, snapBox, snapNew,
  startEditing, stopEditing, toggle, toWorld, useStore, zoomTo,
} from '../store'
import { ContextMenu } from './ContextMenu'
import { ShapePicker } from './ShapePicker'
import { Ghost } from './Sidebar'
import { TextEditor } from './TextEditor'
import { Toasts } from './Toasts'
import { Toolbar } from './Toolbar'
import { ViewControls } from './ViewControls'

const BG = '#f1f1f1'
const ACCENT = '#2f6bff'
const GUIDE = '#ff2e7e'
const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const
const CURSOR = (hx: number, hy: number) => !hx ? 'ns-resize' : !hy ? 'ew-resize' : hx === hy ? 'nwse-resize' : 'nesw-resize'

/** `stroke` overrides the lines' own colour. */
function Prims({ prims, stroke }: { prims: Prim[]; stroke?: string }) {
  return prims.map((p, i) => p.t === 'path'
    ? <path key={i} d={p.d} fill={p.fill === 'bg' ? BG : p.fill} fillOpacity={p.opacity} opacity={p.ghost ? 0.2 : undefined}
        stroke={(p.stroke && stroke) ?? p.stroke ?? 'none'} strokeDasharray={p.dashed ? DASH.join(' ') : undefined} strokeWidth={STROKE} strokeLinejoin="round" strokeLinecap="round" />
    : (
      <text key={i} fontSize={p.size} fontWeight={p.bold ? 700 : 400} textAnchor={p.anchor} fill={p.color}>
        {p.lines.map((l, j) => <tspan key={j} x={l.x} y={l.y}>{l.s}</tspan>)}
      </text>
    ))
}

const ShapeView = memo(({ shape, editing }: { shape: Shape; editing: boolean }) => (
  <g data-id={shape.id} className="item">
    {shape.fillMode === 'none' && <path d={shapePath(shape.kind, shape)} fill="transparent" />}
    <Prims prims={shapePrims(shape, !editing)} />
  </g>
))

const LineView = memo(({ c, pts, selected, z }: { c: Connector; pts: Pt[]; selected: boolean; z: number }) => (
  <g data-id={c.id} className="item">
    <path d={roundedPath(pts)} fill="none" stroke="transparent" strokeWidth={Math.max(STROKE, 14 / z)} />
    {/* A halo, so the connector's own colour stays visible while it is being changed. */}
    {selected && <path d={roundedPath(pts)} fill="none" stroke={ACCENT} strokeOpacity={0.3} strokeWidth={STROKE + 6 / z} strokeLinejoin="round" />}
    <Prims prims={linePrims(pts, c.heads, c)} />
  </g>
))

const LabelView = memo(({ c, pts }: { c: Connector; pts: Pt[] }) => (
  <g data-id={c.id} className="item"><Prims prims={labelPrims(c, pts)} /></g>
))

/** New geometry for a shape whose handle was dragged by `dx`, `dy`. */
export function resize(s: Shape, hx: number, hy: number, dx: number, dy: number, keepRatio: boolean): Partial<Shape> {
  let w = Math.max(MIN_W, s.w + hx * dx), h = Math.max(MIN_H, s.h + hy * dy)
  if (keepRatio) {
    const k = Math.max(hx ? w / s.w : 0, hy ? h / s.h : 0, MIN_W / s.w, MIN_H / s.h)
    w = s.w * k
    h = s.h * k
  }
  const next = fit({ ...s, baseW: hx || keepRatio ? w : s.baseW, baseH: hy || keepRatio ? h : s.baseH })
  return {
    w: next.w, h: next.h, baseW: next.baseW, baseH: next.baseH,
    x: hx < 0 ? s.x + s.w - next.w : hx ? s.x : s.x + (s.w - next.w) / 2,
    y: hy < 0 ? s.y + s.h - next.h : hy ? s.y : s.y + (s.h - next.h) / 2,
  }
}

const MAC = /Mac|iP/.test(navigator.platform)

type Drag = (e: PointerEvent, moved: boolean) => void

export function Canvas() {
  const { doc, view, selection, editing, mode, dragging, guides, tween } = useStore()
  const svg = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<Anchor | null>(null)
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [pointer, setPointer] = useState<Pt | null>(null)
  const [space, setSpace] = useState(false)
  const [panning, setPanning] = useState(false)
  const [copying, setCopying] = useState(false)
  const { z } = view

  useEffect(() => {
    const el = svg.current!
    setCanvas(el)
    // Not React's onWheel: it is passive and couldn't stop the browser from zooming the page.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : 1
      if (e.ctrlKey || e.metaKey) {
        const d = Math.max(-50, Math.min(50, e.deltaY * unit))
        zoomTo(useStore.getState().view.z * Math.exp(-d * 0.01), e.clientX, e.clientY)
      } else pan(-e.deltaX * unit, -e.deltaY * unit)
    }
    // Safari reports pinches through its own gesture events.
    let base = 1
    const pinch = (e: Event) => {
      e.preventDefault()
      const g = e as Event & { scale: number; clientX: number; clientY: number }
      if (e.type === 'gesturestart') base = useStore.getState().view.z
      else zoomTo(base * g.scale, g.clientX, g.clientY)
    }
    const area = el.parentElement!
    area.addEventListener('wheel', wheel, { passive: false })
    area.addEventListener('gesturestart', pinch)
    area.addEventListener('gesturechange', pinch)
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (e.type === 'keyup') return setSpace(false)
      const t = e.target as HTMLElement
      if (t.closest('textarea, button')) return
      e.preventDefault()
      setSpace(true)
    }
    const blur = () => setSpace(false)
    addEventListener('keydown', key)
    addEventListener('keyup', key)
    addEventListener('blur', blur)
    return () => {
      setCanvas(null)
      area.removeEventListener('wheel', wheel)
      area.removeEventListener('gesturestart', pinch)
      area.removeEventListener('gesturechange', pinch)
      removeEventListener('keydown', key)
      removeEventListener('keyup', key)
      removeEventListener('blur', blur)
    }
  }, [])

  /** Follows the pointer until release, even outside the canvas. */
  const track = (start: ReactPointerEvent, onMove: Drag, onEnd?: Drag) => {
    let moved = false
    const move = (e: PointerEvent) => {
      moved ||= Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 3
      if (moved) onMove(e, moved)
    }
    const end = (e: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      onEnd?.(e, moved)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    stopEditing()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    if (e.button === 1 || (e.button === 0 && space)) {
      e.preventDefault()
      let last = { x: e.clientX, y: e.clientY }
      setPanning(true)
      return track(e, m => { pan(m.clientX - last.x, m.clientY - last.y); last = { x: m.clientX, y: m.clientY } }, () => setPanning(false))
    }
    // Ctrl + click is a right click on a Mac.
    if (e.button !== 0 || (MAC && e.ctrlKey)) return
    const p = toWorld(e.clientX, e.clientY)
    if (mode.type === 'placing') return addShape(mode.kind, snapNew(mode.kind, e.clientX, e.clientY, !e.metaKey && !e.ctrlKey).center)
    if (mode.type === 'picking') return idle()
    if (mode.type === 'connecting') return dropConnector(p)

    const hit = (e.target as Element).closest<SVGElement>('[data-end],[data-port],[data-handle],[data-id]')
    if (hit?.dataset.end) return pull(e, selection[0], hit.dataset.end as 'from' | 'to')
    if (hit?.dataset.port && hover) {
      const fixed = hover
      setHover(null)
      setMode({ type: 'connecting', fixed, at: p, target: null })
      // Dragging from circle to circle works too, besides clicking each one.
      return track(e, () => {}, (u, moved) => { if (moved) dropConnector(toWorld(u.clientX, u.clientY)) })
    }
    if (hit?.dataset.handle) {
      const s = doc.shapes.find(s => s.id === selection[0])
      if (!s) return
      const [hx, hy] = HANDLES[+hit.dataset.handle]
      beginGesture(true)
      return track(e, m => {
        const q = toWorld(m.clientX, m.clientY)
        patchShapes(new Map([[s.id, resize(s, hx, hy, q.x - p.x, q.y - p.y, m.shiftKey)]]))
      }, endGesture)
    }
    if (hit?.dataset.id) return press(e, hit.dataset.id, p)

    const before = e.shiftKey ? selection : []
    select(before)
    track(e, m => {
      const q = toWorld(m.clientX, m.clientY)
      const box = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }
      setMarquee(box)
      const shapes = doc.shapes.filter(s => intersects(s, box)).map(s => s.id)
      // A connector joins the selection when both of its ends do.
      const lines = doc.connectors.filter(c => [c.from, c.to].every(e => isAnchor(e) ? shapes.includes(e.shape) : contains(box, e))).map(c => c.id)
      select([...new Set([...before, ...shapes, ...lines])])
    }, () => setMarquee(null))
  }

  /** Drags one end of a connector somewhere else. */
  const pull = (e: ReactPointerEvent, id: string, end: 'from' | 'to') => {
    const c = doc.connectors.find(c => c.id === id)
    if (!c) return
    let pulling = false
    track(e, m => {
      const at = toWorld(m.clientX, m.clientY), fixed = end === 'from' ? c.to : c.from
      if (pulling && useStore.getState().mode.type !== 'connecting') return
      pulling = true
      setHover(null)
      setMode({ type: 'connecting', fixed, edit: { id, end }, at, target: connectTarget(at, fixed) })
    }, u => { if (pulling) dropConnector(toWorld(u.clientX, u.clientY)) })
  }

  const press = (e: ReactPointerEvent, id: string, p: Pt) => {
    if (e.shiftKey && !e.altKey) return toggle(id)
    const already = selection.includes(id)
    const ids = already ? selection : [id]
    if (!already) select(ids)
    const line = lines.find(l => l.c.id === id)
    if (line && ids.length === 1 && !e.altKey) {
      // Grabbing a connector by its tip moves that end, even before it is selected.
      if (dist(p, line.pts[line.pts.length - 1]) < 10 / z) return pull(e, id, 'to')
      if (dist(p, line.pts[0]) < 10 / z) return pull(e, id, 'from')
    }
    const loose = doc.connectors.filter(c => ids.includes(c.id) && !(isAnchor(c.from) && isAnchor(c.to)))
    const moving = doc.shapes.filter(s => ids.includes(s.id))
    const box = union(moving), movingIds = new Set(ids)
    beginGesture()
    // Option / Alt drags out a copy; with Shift it keeps the original's connections. Once pressed
    // they stay in effect, so letting go of the key just before the mouse doesn't matter.
    let copies: ReturnType<typeof startCopying> = null, linked = false
    track(e, m => {
      if (!box && !loose.length) return
      if (m.altKey) {
        copies ??= startCopying(doc, ids)
        if (copies) { linked ||= m.shiftKey; setCopying(true) }
      }
      const q = toWorld(m.clientX, m.clientY)
      if (!useStore.getState().dragging) { setHover(null); useStore.setState({ dragging: true }) }
      const dx = q.x - p.x, dy = q.y - p.y
      const d = box ? snapBox({ ...box, x: box.x + dx, y: box.y + dy }, copies?.ids ?? movingIds, !m.metaKey && !m.ctrlKey) : { x: 0, y: 0 }
      if (copies) copies.place(dx + d.x, dy + d.y, linked)
      else dragItems(moving, loose, dx + d.x, dy + d.y)
    }, (_, moved) => {
      endGesture()
      setCopying(false)
      if (!moved && already && selection.length > 1) select([id])
    })
  }

  const onPointerMove = (e: ReactPointerEvent) => {
    const p = toWorld(e.clientX, e.clientY)
    if (mode.type === 'placing') setPointer(snapNew(mode.kind, e.clientX, e.clientY, !e.metaKey && !e.ctrlKey).client)
    if (mode.type === 'connecting') setMode({ ...mode, at: p, target: connectTarget(p, mode.fixed) })
    else if (mode.type === 'idle' && !e.buttons && !space) {
      const next = hoverPort(p, hover)
      if (next?.shape !== hover?.shape || next?.side !== hover?.side) setHover(next)
    }
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const id = (e.target as Element).closest<SVGElement>('[data-id]')?.dataset.id
    if (id && mode.type === 'idle' && !space) startEditing(id)
  }

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    stopEditing()
    if (mode.type !== 'idle' && mode.type !== 'menu') return idle()
    const id = (e.target as Element).closest<SVGElement>('[data-id]')?.dataset.id
    // Handles and circles belong to the selected item.
    const own = !id && !!(e.target as Element).closest('[data-handle],[data-end]')
    if (id && !selection.includes(id)) select([id])
    else if (!id && !own) select([])
    setHover(null)
    const chosen = id && !selection.includes(id) ? [id] : id || own ? selection : []
    setMode({
      type: 'menu', at: toWorld(e.clientX, e.clientY),
      on: !chosen.length ? 'canvas' : doc.shapes.some(s => chosen.includes(s.id)) ? 'shape' : 'connector',
    })
  }

  // What is drawn: the document, or shapes on their way to their new places.
  const shown = useMemo(() => !tween ? doc : {
    ...doc,
    shapes: doc.shapes.map(s => {
      const o = tween.from.get(s.id)
      return o ? { ...s, x: o.x + (s.x - o.x) * tween.k, y: o.y + (s.y - o.y) * tween.k } : s
    }),
  }, [doc, tween])
  const find = finder(shown)
  const lines = shown.connectors.flatMap(c => {
    const pts = connectorPoints(c, find)
    return pts ? [{ c, pts }] : []
  })
  const single = selection.length === 1 ? shown.shapes.find(s => s.id === selection[0]) : undefined

  let draft: Prim[] = []
  if (mode.type === 'connecting' || mode.type === 'picking') {
    const { fixed, edit } = mode, moving = (mode.type === 'connecting' && mode.target) || mode.at
    const pts = edit?.end === 'from' ? pointsBetween(moving, fixed, find) : pointsBetween(fixed, moving, find)
    const heads = edit ? doc.connectors.find(c => c.id === edit.id)?.heads : undefined
    if (pts) draft = linePrims(pts, heads ?? 'end')
  }
  // While an end is dragged, only the draft is shown.
  const pulled = (mode.type === 'connecting' || mode.type === 'picking') && mode.edit?.id
  const visible = pulled ? lines.filter(l => l.c.id !== pulled) : lines
  const ends = mode.type === 'idle' && !editing && !tween && selection.length === 1 ? lines.find(l => l.c.id === selection[0]) : undefined

  // Idle: only the hovered edge's circle. Connecting: all four of the shape under the pointer.
  const ports: { s: Shape; side: Anchor['side']; on: boolean }[] = []
  if (mode.type === 'idle' && hover && !dragging && !marquee && !editing) {
    const s = find(hover)
    if (s) ports.push({ s, side: hover.side, on: false })
  } else if (mode.type === 'connecting' && mode.target) {
    const s = find(mode.target)
    if (s) for (const side of SIDES) if (s.id !== shapeOf(mode.fixed) || side !== (mode.fixed as Anchor).side) ports.push({ s, side, on: side === mode.target.side })
  }

  const cursor = panning ? 'grabbing' : copying ? 'copy' : space ? 'grab' : mode.type === 'placing' || mode.type === 'connecting' ? 'crosshair' : undefined

  return (
    <main className="canvas">
      <svg ref={svg} role="application" aria-label="Diagram canvas" style={{ cursor }} className={cursor && 'force-cursor'}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu}
        onPointerLeave={() => { setPointer(null); setHover(null) }}>
        <g transform={`translate(${view.x} ${view.y}) scale(${z})`}>
          {shown.shapes.map(s => <ShapeView key={s.id} shape={s} editing={editing === s.id} />)}
          {visible.map(({ c, pts }) => <LineView key={c.id} c={c} pts={pts} z={z} selected={selection.includes(c.id)} />)}
          {visible.map(({ c, pts }) => c.text && editing !== c.id && <LabelView key={c.id} c={c} pts={pts} />)}

          <g className="overlay" fill="none" stroke={ACCENT} strokeWidth={1.5 / z}>
            {shown.shapes.filter(s => selection.includes(s.id)).map(s => <rect key={s.id} x={s.x} y={s.y} width={s.w} height={s.h} />)}
            {guides.map((g, i) => <line key={i} {...g} stroke={GUIDE} strokeWidth={1 / z} />)}
            {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill={ACCENT} fillOpacity={0.08} />}
          </g>
          <g className="overlay"><Prims prims={draft} stroke={ACCENT} /></g>

          {single && !editing && mode.type === 'idle' && HANDLES.map(([hx, hy], i) => {
            const cx = single.x + single.w * (hx + 1) / 2, cy = single.y + single.h * (hy + 1) / 2
            return (
              <g key={i} data-handle={i} style={{ cursor: CURSOR(hx, hy) }}>
                <rect x={cx - 7 / z} y={cy - 7 / z} width={14 / z} height={14 / z} fill="transparent" />
                <rect x={cx - 4 / z} y={cy - 4 / z} width={8 / z} height={8 / z} rx={2 / z} fill="#fff" stroke={ACCENT} strokeWidth={1.5 / z} />
              </g>
            )
          })}

          {ports.map(({ s, side, on }) => {
            const c = portCircle(s, side, z), v = NORMAL[side], a = 3.5 / z
            return (
              <g key={side} data-port={side} className={on ? 'port on' : 'port'}>
                <circle cx={c.x} cy={c.y} r={13 / z} fill="transparent" />
                <circle className="dot" cx={c.x} cy={c.y} r={8 / z} strokeWidth={1.5 / z} />
                <path strokeWidth={1.5 / z} d={`M${c.x - v.x * a} ${c.y - v.y * a}L${c.x + v.x * a} ${c.y + v.y * a}M${c.x - v.y * a} ${c.y - v.x * a}L${c.x + v.x * a} ${c.y + v.y * a}L${c.x + v.y * a} ${c.y + v.x * a}`} />
              </g>
            )
          })}

          {ends && (['from', 'to'] as const).map(end => {
            const p = end === 'from' ? ends.pts[0] : ends.pts[ends.pts.length - 1]
            return (
              <g key={end} data-end={end} className="end">
                <circle cx={p.x} cy={p.y} r={10 / z} fill="transparent" />
                <circle cx={p.x} cy={p.y} r={4.5 / z} fill="#fff" stroke={ACCENT} strokeWidth={1.5 / z} />
              </g>
            )
          })}
        </g>
      </svg>
      {!doc.shapes.length && !doc.connectors.length && mode.type === 'idle' && <p className="hint">Drag a shape here, or click one and then click the canvas</p>}
      <Toasts />
      <TextEditor />
      <Toolbar />
      <ShapePicker />
      <ContextMenu />
      <ViewControls />
      {mode.type === 'placing' && pointer && <Ghost kind={mode.kind} {...pointer} />}
    </main>
  )
}
