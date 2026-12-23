import { create } from 'zustand'
import { isHex } from './model/color'
import { contains, dist, intersects, port, union } from './model/geometry'
import { connectorPoints, finder, labelRect, pointsBetween, scene } from './model/scene'
import { arrivalSide, labelPoint } from './model/route'
import { snap, type Guide } from './model/snap'
import { fit, resetLayouts } from './model/text'
import { untangle } from './model/untangle'
import {
  DEFAULT_SIZE, isAnchor, LINE_STYLE, SHAPE_STYLE, shapeOf, SIDES, type Anchor, type Connector, type ConnectorEnd, type Doc, type Heads, type Pt, type Rect, type Shape, type ShapeKind, type Side, type TextProps,
} from './model/types'

export interface View { x: number; y: number; z: number }

export type Mode =
  | { type: 'idle' }
  | { type: 'placing'; kind: ShapeKind }
  | { type: 'connecting'; at: Pt; target: Anchor | null } & Pull
  | { type: 'picking'; at: Pt } & Pull
  | { type: 'menu'; at: Pt; on: 'shape' | 'connector' | 'canvas' }

/** A connector being pulled: a new one, or an end of the existing connector in `edit`. */
export interface Pull { fixed: ConnectorEnd; edit?: { id: string; end: 'from' | 'to' } }

export interface Toast {
  id: number
  kind: 'success' | 'info' | 'warning' | 'error'
  title: string
  text: string
  /** Stays until closed. */
  sticky?: boolean
}

interface State {
  doc: Doc
  past: Doc[]
  future: Doc[]
  /** Document as it was when a drag or text edit began; it becomes one undo step. */
  gesture: Doc | null
  dragging: boolean
  selection: string[]
  editing: string | null
  mode: Mode
  view: View
  /** Alignment lines shown while dragging. */
  guides: Guide[]
  /** Shapes sliding from where they were (`from`) to where they are now, `k` from 0 to 1. */
  tween: { from: Map<string, Pt>; k: number } | null
  untangling: boolean
  toast: Toast | null
  saveFailed: boolean
}

const EMPTY: Doc = { shapes: [], connectors: [] }
const IDLE: Mode = { type: 'idle' }
const HISTORY = 200

export const useStore = create<State>(() => ({
  doc: EMPTY, past: [], future: [], gesture: null, dragging: false,
  selection: [], editing: null, mode: IDLE, view: { x: 0, y: 0, z: 1 }, guides: [], tween: null, untangling: false, toast: null, saveFailed: false,
}))
const get = useStore.getState
const set = useStore.setState

const uid = () => Math.random().toString(36).slice(2, 10)
const TEXT_DEFAULTS: TextProps = { text: '', fontSize: 16, bold: false, align: 'center' }

/* ---------- history ---------- */

/** Applies a change. Inside a gesture it joins that gesture's undo step. */
export function change(fn: (d: Doc) => Doc) {
  const { doc, past, gesture } = get()
  const next = fn(doc)
  if (next === doc) return
  if (gesture) set({ doc: next })
  else set({ doc: next, past: [...past, doc].slice(-HISTORY), future: [] })
}

export function beginGesture(dragging = false) {
  endGesture()
  set({ gesture: get().doc, dragging })
}

export function endGesture() {
  const { gesture, doc, past } = get()
  if (!gesture) return
  set(gesture === doc
    ? { gesture: null, dragging: false, guides: [] }
    : { gesture: null, dragging: false, guides: [], past: [...past, gesture].slice(-HISTORY), future: [] })
}

function travel(from: 'past' | 'future') {
  stopEditing()
  const s = get()
  if (s.gesture) return
  const doc = s[from].at(-1)
  if (!doc) return
  const ids = new Set([...doc.shapes, ...doc.connectors].map(i => i.id))
  const to = from === 'past' ? 'future' : 'past'
  set({
    doc, [from]: s[from].slice(0, -1), [to]: [...s[to], s.doc],
    selection: s.selection.filter(id => ids.has(id)), mode: IDLE,
  })
}
export const undo = () => travel('past')
export const redo = () => travel('future')

/* ---------- mode and selection ---------- */

export const setMode = (mode: Mode) => set({ mode, guides: [] })
export const idle = () => { if (get().mode.type !== 'idle') setMode(IDLE) }
export const select = (selection: string[]) => set({ selection })
export const toggle = (id: string) =>
  set(s => ({ selection: s.selection.includes(id) ? s.selection.filter(i => i !== id) : [...s.selection, id] }))
export const selectAll = () =>
  set(s => ({ selection: [...s.doc.shapes, ...s.doc.connectors].map(i => i.id) }))

/* ---------- shapes ---------- */

function makeShape(kind: ShapeKind, topLeft: Pt): Shape {
  const { w, h } = DEFAULT_SIZE[kind]
  return { id: uid(), kind, ...topLeft, w, h, baseW: w, baseH: h, ...TEXT_DEFAULTS, ...SHAPE_STYLE }
}

export function addShape(kind: ShapeKind, center: Pt) {
  const { w, h } = DEFAULT_SIZE[kind]
  const s = makeShape(kind, { x: center.x - w / 2, y: center.y - h / 2 })
  change(d => ({ ...d, shapes: [...d.shapes, s] }))
  set({ selection: [s.id], mode: IDLE, guides: [] })
  // Leave the sidebar button, so typing goes to the new shape.
  if (typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.()
}

const SNAP = 6

/** Lines a dragged box up with the other shapes on screen. Returns the extra shift. */
export function snapBox(box: Rect, moving: Set<string>, enabled: boolean): Pt {
  const { doc, view, guides } = get()
  const r = canvasRect()
  const screen = { x: -view.x / view.z, y: -view.y / view.z, w: r.width / view.z, h: r.height / view.z }
  const others = enabled ? doc.shapes.filter(s => !moving.has(s.id) && intersects(s, screen)) : []
  const hit = snap(box, others, SNAP / view.z)
  if (hit.guides.length || guides.length) set({ guides: hit.guides })
  return { x: hit.dx, y: hit.dy }
}

/** Where a new shape dragged from the sidebar would land, in world and window coordinates. */
export function snapNew(kind: ShapeKind, clientX: number, clientY: number, enabled: boolean) {
  const { w, h } = DEFAULT_SIZE[kind], p = toWorld(clientX, clientY), r = canvasRect(), { z } = get().view
  const over = clientX > r.left && clientX < r.right && clientY > r.top && clientY < r.bottom
  const d = snapBox({ x: p.x - w / 2, y: p.y - h / 2, w, h }, new Set(), enabled && over)
  return { over, center: { x: p.x + d.x, y: p.y + d.y }, client: { x: clientX + d.x * z, y: clientY + d.y * z } }
}

/** Adds a shape in the middle of the screen, or in the closest free spot around it. */
export function addShapeInView(kind: ShapeKind) {
  const { w, h } = DEFAULT_SIZE[kind], r = canvasRect(), { z } = get().view, { shapes } = get().doc
  const mid = toWorld(r.left + r.width / 2, r.top + r.height / 2)
  const spots: Pt[] = []
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) spots.push({ x: mid.x + i * (w + 60), y: mid.y + j * (h + 60) })
  spots.sort((a, b) => dist(a, mid) - dist(b, mid))
  const free = spots.find(p =>
    Math.abs(p.x - mid.x) + w / 2 < r.width / z / 2 && Math.abs(p.y - mid.y) + h / 2 < r.height / z / 2 &&
    !shapes.some(s => intersects(s, { x: p.x - w / 2 - 20, y: p.y - h / 2 - 20, w: w + 40, h: h + 40 })))
  if (free) return addShape(kind, free)
  // No room: step diagonally, so it never lands exactly on top of another shape.
  const p = { ...mid }
  while (shapes.some(s => Math.abs(s.x + s.w / 2 - p.x) < 1 && Math.abs(s.y + s.h / 2 - p.y) < 1)) { p.x += 24; p.y += 24 }
  addShape(kind, p)
}

export function patchShapes(next: Map<string, Partial<Shape>>) {
  change(d => ({ ...d, shapes: d.shapes.map(s => next.has(s.id) ? { ...s, ...next.get(s.id) } : s) }))
}

/** Moves the loose ends of a connector; attached ends follow their shapes. */
const shiftLoose = (c: Connector, dx: number, dy: number): Connector => {
  const shift = (e: ConnectorEnd) => isAnchor(e) ? e : { x: e.x + dx, y: e.y + dy }
  return isAnchor(c.from) && isAnchor(c.to) ? c : { ...c, from: shift(c.from), to: shift(c.to) }
}

/** Places dragged items at an offset from where they started. */
export function dragItems(shapes: Shape[], lines: Connector[], dx: number, dy: number) {
  const s = new Map(shapes.map(s => [s.id, s])), l = new Map(lines.map(c => [c.id, c]))
  change(d => ({
    shapes: d.shapes.map(i => { const o = s.get(i.id); return o ? { ...i, x: o.x + dx, y: o.y + dy } : i }),
    connectors: d.connectors.map(i => { const o = l.get(i.id); return o ? shiftLoose(o, dx, dy) : i }),
  }))
}

/** Changes what is drawn on top. Relative order within the selection stays. */
export function restack(to: 'front' | 'back') {
  const ids = new Set(get().selection)
  change(d => {
    const chosen = d.shapes.filter(s => ids.has(s.id)), rest = d.shapes.filter(s => !ids.has(s.id))
    const shapes = to === 'front' ? [...rest, ...chosen] : [...chosen, ...rest]
    return shapes.every((s, i) => s === d.shapes[i]) ? d : { ...d, shapes }
  })
}

export function nudge(dx: number, dy: number) {
  const ids = new Set(get().selection)
  const { doc } = get()
  const lines = doc.connectors.filter(c => ids.has(c.id) && !(isAnchor(c.from) && isAnchor(c.to)))
  const shapes = doc.shapes.filter(s => ids.has(s.id))
  if (shapes.length || lines.length) dragItems(shapes, lines, dx, dy)
}

export function removeSelection() {
  const ids = new Set(get().selection)
  if (!ids.size) return
  change(d => ({
    shapes: d.shapes.filter(s => !ids.has(s.id)),
    connectors: d.connectors.filter(c => !ids.has(c.id) && !ids.has(shapeOf(c.from) ?? '') && !ids.has(shapeOf(c.to) ?? '')),
  }))
  set({ selection: [] })
}

/* ---------- connectors ---------- */

const makeConnector = (from: ConnectorEnd, to: ConnectorEnd): Connector =>
  ({ id: uid(), from, to, heads: 'end', ...TEXT_DEFAULTS, ...LINE_STYLE, fontSize: 14 })

/** Finishes a pull at `end`, optionally adding the shape it leads to in the same undo step. */
function finishPull({ fixed, edit }: Pull, end: ConnectorEnd, shape?: Shape) {
  const { doc } = get()
  const old = edit && doc.connectors.find(c => c.id === edit.id)
  if (edit && !old) return idle()
  if (old && edit && JSON.stringify(old[edit.end]) === JSON.stringify(end)) return set({ mode: IDLE, selection: [old.id] })
  const c = old && edit ? { ...old, [edit.end]: end } : makeConnector(fixed, end)
  change(d => ({
    shapes: shape ? [...d.shapes, shape] : d.shapes,
    connectors: old ? d.connectors.map(i => i === old ? c : i) : [...d.connectors, c],
  }))
  set({ mode: IDLE, selection: [shape?.id ?? c.id] })
}

export const connect = (from: ConnectorEnd, to: ConnectorEnd) => finishPull({ fixed: from }, to)

/** Moves a new shape off the shape it is connected to, in the direction the connector was pulled. */
function clearOf(s: Shape, source: Shape | undefined, at: Pt): Shape {
  const gap = 40
  if (!source || !intersects({ x: s.x - gap / 2, y: s.y - gap / 2, w: s.w + gap, h: s.h + gap }, source)) return s
  const out: Record<Side, number> = {
    left: source.x - at.x, right: at.x - source.x - source.w, top: source.y - at.y, bottom: at.y - source.y - source.h,
  }
  switch (SIDES.reduce((a, b) => out[b] > out[a] ? b : a)) {
    case 'left': return { ...s, x: source.x - s.w - gap }
    case 'right': return { ...s, x: source.x + source.w + gap }
    case 'top': return { ...s, y: source.y - s.h - gap }
    case 'bottom': return { ...s, y: source.y + source.h + gap }
  }
}

/** Creates a shape where a connector was dropped, already connected. */
export function connectToNew(kind: ShapeKind) {
  const { mode, doc } = get()
  if (mode.type !== 'picking') return
  const pts = pointsBetween(mode.fixed, mode.at, finder(doc))
  if (!pts) return idle()
  // Connectors enter a new shape from the left. When it is the start that was dragged away, the
  // new shape is the one the connector leaves, so the closest side is used.
  const side = mode.edit?.end === 'from' ? arrivalSide(pts) : 'left'
  const p = port(kind, { x: 0, y: 0, ...DEFAULT_SIZE[kind] }, side)
  const s = makeShape(kind, { x: mode.at.x - p.x, y: mode.at.y - p.y })
  const source = doc.shapes.find(i => i.id === shapeOf(mode.fixed))
  finishPull(mode, { shape: s.id, side }, clearOf(s, source, mode.at))
}

/** Keeps the connector with a loose end where it was dropped. */
export function leaveLoose() {
  const { mode } = get()
  if (mode.type === 'picking') finishPull(mode, mode.at)
}

const REACH = 34
export const PORT_OFFSET = 16

export function portCircle(s: Shape, side: Side, z: number): Pt {
  const p = port(s.kind, s, side), o = PORT_OFFSET / z
  // Offset from the bounding box, so the circle clears slanted sides too.
  switch (side) {
    case 'top': return { x: p.x, y: s.y - o }
    case 'bottom': return { x: p.x, y: s.y + s.h + o }
    case 'left': return { x: s.x - o, y: p.y }
    case 'right': return { x: s.x + s.w + o, y: p.y }
  }
}

/** Which connection circle to show for a pointer near a shape's edge. */
export function hoverPort(p: Pt, current: Anchor | null): Anchor | null {
  const { doc, view: { z } } = get()
  if (current) {
    const s = doc.shapes.find(s => s.id === current.shape)
    if (s && dist(portCircle(s, current.side, z), p) < 13 / z) return current
  }
  const shapes = [...doc.shapes].reverse()
  const body = shapes.find(s => contains(s, p))
  const s = body ?? shapes.find(s => contains(s, p, REACH / z))
  if (!s) return null
  // Signed distance outside each edge; the largest is the edge being hovered.
  const out: Record<Side, number> = { top: s.y - p.y, bottom: p.y - s.y - s.h, left: s.x - p.x, right: p.x - s.x - s.w }
  const side = SIDES.reduce((a, b) => out[b] > out[a] ? b : a)
  const inner = Math.min(14 / z, s.w / 4, s.h / 4)
  return out[side] > -inner ? { shape: s.id, side } : null
}

/** What a connector being drawn would attach to at this point. */
export function connectTarget(p: Pt, from: ConnectorEnd): Anchor | null {
  const { doc, view: { z } } = get()
  const shapes = [...doc.shapes].reverse()
  const nearest = (s: Shape, sides: Side[]) =>
    sides.map(side => ({ side, d: dist(portCircle(s, side, z), p) })).reduce((a, b) => b.d < a.d ? b : a)
  const own = shapes.find(s => s.id === shapeOf(from))
  if (own && isAnchor(from)) {
    const best = nearest(own, SIDES.filter(s => s !== from.side))
    if (best.d < 14 / z) return { shape: own.id, side: best.side }
  }
  const others = shapes.filter(s => s !== own)
  const s = others.find(s => contains(s, p)) ?? others.find(s => contains(s, p, REACH / z))
  return s ? { shape: s.id, side: nearest(s, SIDES).side } : null
}

/** A click or release while pulling a connector. */
export function dropConnector(p: Pt) {
  const { mode, doc, view } = get()
  if (mode.type !== 'connecting') return
  const { fixed, edit } = mode
  const target = connectTarget(p, fixed)
  if (target) return finishPull(mode, target)
  const own = doc.shapes.find(s => s.id === shapeOf(fixed))
  if (own && contains(own, p, REACH / view.z)) return idle()
  const old = edit && doc.connectors.find(c => c.id === edit.id)
  // An end that is already loose just moves, without asking again.
  if (old && edit && !isAnchor(old[edit.end])) return finishPull(mode, p)
  set({ mode: { type: 'picking', fixed, edit, at: p } })
}

/* ---------- untangle ---------- */

let toasts = 0
export const notify = (toast: Omit<Toast, 'id'>) => set({ toast: { ...toast, id: ++toasts } })
export const dismissToast = () => set({ toast: null })

const count = (n: number) => `${n} connector${n === 1 ? '' : 's'}`

export function untangleMessage(before: number, after: number): Omit<Toast, 'id'> {
  if (!before) return { kind: 'info', title: 'Nothing to untangle', text: 'All connectors are already clear.' }
  if (after === before) return { kind: 'error', title: "Couldn't untangle", text: `${count(before)} still tangled. Nothing was moved.` }
  if (after) return { kind: 'warning', title: 'Partly untangled', text: `${count(before - after)} untangled, ${after} still tangled.` }
  return { kind: 'success', title: 'Untangled', text: `${count(before)} untangled.` }
}

/** Slides shapes to their new places. Purely visual: the document already has the final positions. */
function slide(from: Map<string, Pt>) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const { doc } = get(), start = performance.now(), duration = 450
  const step = (now: number) => {
    const t = Math.max(0, (now - start) / duration)
    // Any edit in the meantime ends the animation.
    if (t >= 1 || get().doc !== doc) return set({ tween: null })
    set({ tween: { from, k: 1 - (1 - t) ** 3 } })
    requestAnimationFrame(step)
  }
  set({ tween: { from, k: 0 } })
  requestAnimationFrame(step)
}

/** Untangles the whole diagram, or only the selected shapes when there are several. */
export async function untangleDiagram() {
  if (get().untangling) return
  stopEditing()
  idle()
  set({ untangling: true })
  // Lets the button show that it was pressed before a large diagram keeps the page busy.
  await new Promise(done => setTimeout(done, 20))
  try {
    const { doc, selection } = get()
    const chosen = new Set(doc.shapes.filter(s => selection.includes(s.id)).map(s => s.id))
    const { moves, before, after } = untangle(doc, chosen.size > 1 ? chosen : undefined)
    if (moves.size) {
      const from = new Map(doc.shapes.filter(s => moves.has(s.id)).map(s => [s.id, { x: s.x, y: s.y }]))
      patchShapes(moves)
      const { view } = get(), r = canvasRect()
      const hidden = get().doc.shapes.some(s => moves.has(s.id) && (
        s.x * view.z + view.x < 0 || (s.x + s.w) * view.z + view.x > r.width ||
        s.y * view.z + view.y < 0 || (s.y + s.h) * view.z + view.y > r.height))
      if (hidden) zoomToFit()
      slide(from)
    }
    notify(untangleMessage(before, after))
  } finally {
    set({ untangling: false })
  }
}

/* ---------- text ---------- */

export function startEditing(id: string) {
  if (get().editing === id) return
  stopEditing()
  beginGesture()
  set({ editing: id, selection: [id], mode: IDLE })
}

export function stopEditing() {
  const { editing } = get()
  if (!editing) return
  const item = [...get().doc.shapes, ...get().doc.connectors].find(i => i.id === editing)
  if (item && item.text !== item.text.trimEnd()) patchText([editing], { text: item.text.trimEnd() })
  endGesture()
  set({ editing: null })
}

/** Grows around the centre, so connectors that were straight stay straight. */
function refit(s: Shape, patch: Partial<TextProps> = {}): Shape {
  const n = fit({ ...s, ...patch })
  return { ...n, x: s.x + (s.w - n.w) / 2, y: s.y + (s.h - n.h) / 2 }
}

export function patchText(ids: string[], patch: Partial<TextProps>) {
  change(d => ({
    shapes: d.shapes.map(s => ids.includes(s.id) ? refit(s, patch) : s),
    connectors: d.connectors.map(c => ids.includes(c.id) ? { ...c, ...patch } : c),
  }))
}

/** Changes the look of the selected shapes, connectors, or both. */
export function restyle(shape: ((s: Shape) => Partial<Shape>) | null, line: ((c: Connector) => Partial<Connector>) | null) {
  const ids = new Set(get().selection)
  change(d => ({
    shapes: shape ? d.shapes.map(s => ids.has(s.id) ? { ...s, ...shape(s) } : s) : d.shapes,
    connectors: line ? d.connectors.map(c => ids.has(c.id) ? { ...c, ...line(c) } : c) : d.connectors,
  }))
}

export function setHeads(ids: string[], heads: Heads) {
  change(d => ({ ...d, connectors: d.connectors.map(c => ids.includes(c.id) ? { ...c, heads } : c) }))
}

/** Fonts arrived after text was measured: measure everything again. */
export function remeasure() {
  resetLayouts()
  set(s => ({ doc: { shapes: s.doc.shapes.map(s => refit(s)), connectors: s.doc.connectors.map(c => ({ ...c })) } }))
}

/* ---------- copy, paste, duplicate ---------- */

let clipboard: Doc = EMPTY
let pastes = 0

/** The part of a diagram that is copied when these items are. */
function partOf(doc: Doc, items: string[]): Doc {
  const ids = new Set(items)
  return {
    shapes: doc.shapes.filter(s => ids.has(s.id)),
    // Connectors come along when nothing they are attached to is left behind.
    connectors: doc.connectors.filter(c => {
      const ends = [shapeOf(c.from), shapeOf(c.to)].filter(id => id !== null)
      return ends.every(id => ids.has(id)) && (ends.length > 0 || ids.has(c.id))
    }),
  }
}
const picked = () => partOf(get().doc, get().selection)

const isEmpty = (d: Doc) => !d.shapes.length && !d.connectors.length

/** Copies a part under new ids. Ends attached to shapes outside the part stay attached to them. */
function clone(part: Doc, dx: number, dy: number, rename: (id: string) => string): Doc {
  const own = new Set(part.shapes.map(s => s.id))
  const relink = (e: ConnectorEnd) => isAnchor(e) && own.has(e.shape) ? { ...e, shape: rename(e.shape) } : e
  return {
    shapes: part.shapes.map(s => ({ ...s, id: rename(s.id), x: s.x + dx, y: s.y + dy })),
    connectors: part.connectors.map(c => {
      const moved = shiftLoose(c, dx, dy)
      return { ...moved, id: rename(c.id), from: relink(moved.from), to: relink(moved.to) }
    }),
  }
}

const renamer = () => {
  const names = new Map<string, string>()
  return (id: string) => names.get(id) ?? names.set(id, uid()).get(id)!
}

const join = (d: Doc, extra: Doc): Doc => ({ shapes: [...d.shapes, ...extra.shapes], connectors: [...d.connectors, ...extra.connectors] })
const idsOf = (d: Doc) => [...d.shapes, ...d.connectors].map(i => i.id)

function insert(part: Doc, dx: number, dy: number) {
  if (isEmpty(part)) return
  const copy = clone(part, dx, dy, renamer())
  change(d => join(d, copy))
  set({ selection: idsOf(copy) })
}

/** Dragging copies out of `items`. Call `place` on every move; the originals stay where they were. */
export function startCopying(base: Doc, items: string[]) {
  const part = partOf(base, items), shapes = new Set(part.shapes.map(s => s.id)), rename = renamer()
  // Connectors between a copied shape and one that isn't.
  const links = base.connectors.filter(c =>
    [c.from, c.to].some(e => isAnchor(e) && shapes.has(e.shape)) && [c.from, c.to].some(e => isAnchor(e) && !shapes.has(e.shape)))
  if (isEmpty(part)) return null
  return {
    /** The copies themselves, which shouldn't snap to each other. */
    ids: new Set(part.shapes.map(s => rename(s.id))),
    place(dx: number, dy: number, linked: boolean) {
      const copy = clone(part, dx, dy, rename)
      const attached = linked ? clone({ shapes: part.shapes, connectors: links }, 0, 0, rename).connectors : []
      change(() => join(base, { ...copy, connectors: [...copy.connectors, ...attached] }))
      set({ selection: idsOf(copy) })
    },
  }
}

export const canCopy = () => !isEmpty(picked())
export const canPaste = () => !isEmpty(clipboard)
export function copy() {
  const part = picked()
  if (!isEmpty(part)) { clipboard = part; pastes = 0 }
}
export function cut() { if (canCopy()) { copy(); removeSelection() } }
/** Pastes next to the original, or centred on a point. */
export function paste(at?: Pt) {
  const b = at && scene(clipboard).bounds
  if (at && b) insert(clipboard, at.x - b.x - b.w / 2, at.y - b.y - b.h / 2)
  else { pastes++; insert(clipboard, 24 * pastes, 24 * pastes) }
}
export function duplicate() { insert(picked(), 24, 24) }

/* ---------- view ---------- */

let canvas: Element | null = null
export const setCanvas = (el: Element | null) => { canvas = el }
export const canvasRect = () => canvas?.getBoundingClientRect() ?? new DOMRect(0, 0, 800, 600)

export function toWorld(clientX: number, clientY: number): Pt {
  const r = canvasRect(), { x, y, z } = get().view
  return { x: (clientX - r.left - x) / z, y: (clientY - r.top - y) / z }
}

export const pan = (dx: number, dy: number) => set(s => ({ view: { ...s.view, x: s.view.x + dx, y: s.view.y + dy } }))

/** Zooms around a screen point, or the middle of the canvas. */
export function zoomTo(z: number, clientX?: number, clientY?: number) {
  const r = canvasRect()
  const cx = clientX === undefined ? r.width / 2 : clientX - r.left
  const cy = clientY === undefined ? r.height / 2 : clientY - r.top
  set(({ view: v }) => {
    const next = Math.min(4, Math.max(0.1, z)), k = next / v.z
    return { view: { x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k, z: next } }
  })
}

export function zoomToFit() {
  const { bounds } = scene(get().doc)
  if (!bounds) return set({ view: { x: 0, y: 0, z: 1 } })
  const r = canvasRect(), pad = 80
  const z = Math.max(0.1, Math.min(1, (r.width - pad * 2) / Math.max(bounds.w, 1), (r.height - pad * 2) / Math.max(bounds.h, 1)))
  set({ view: { z, x: r.width / 2 - (bounds.x + bounds.w / 2) * z, y: r.height / 2 - (bounds.y + bounds.h / 2) * z } })
}

/** Where the selection is, in world units; connectors count as their label. */
export function selectionBounds(doc: Doc, selection: string[]): Rect | null {
  const ids = new Set(selection), find = finder(doc)
  const rects: Rect[] = doc.shapes.filter(s => ids.has(s.id))
  if (!rects.length) for (const c of doc.connectors) {
    const pts = ids.has(c.id) && connectorPoints(c, find)
    if (pts) rects.push(labelRect(c, pts) ?? { ...labelPoint(pts), w: 0, h: 0 })
  }
  return union(rects)
}

/* ---------- autosave ---------- */

const KEY = 'just-diagram:doc', VIEW_KEY = 'just-diagram:view'

/** Parses a saved diagram, dropping anything malformed. */
export function parseDoc(json: string | null): Doc | null {
  if (!json) return null
  try {
    const raw = JSON.parse(json)
    const num = (...v: unknown[]) => v.every(Number.isFinite)
    const text = (t: TextProps) => typeof t.text === 'string' && num(t.fontSize) && ['left', 'center', 'right'].includes(t.align)
    // Diagrams saved before colours existed get the defaults.
    const styled = <T extends object>(items: unknown[], defaults: T) => items.filter((i): i is object => !!i && typeof i === 'object').map(i => ({ ...defaults, ...i }))
    const stroke = (i: Shape | Connector) => isHex(i.stroke) && ['solid', 'dashed', 'none'].includes(i.strokeStyle)
    const shapes = (styled(raw.shapes, SHAPE_STYLE) as Shape[]).map(s => ({ ...s, baseW: s.baseW ?? s.w })).filter(s =>
      stroke(s) && isHex(s.fill) && ['solid', 'transparent', 'none'].includes(s.fillMode) && typeof s.id === 'string' && s.kind in DEFAULT_SIZE && num(s.x, s.y, s.w, s.h, s.baseW, s.baseH) && text(s))
    const ids = new Set(shapes.map(s => s.id))
    const end = (e: ConnectorEnd) => e && (isAnchor(e) ? ids.has(e.shape) && SIDES.includes(e.side) : num(e.x, e.y))
    const connectors = (styled(raw.connectors, LINE_STYLE) as Connector[]).filter(c =>
      stroke(c) && typeof c.id === 'string' && end(c.from) && end(c.to) && ['none', 'end', 'both'].includes(c.heads) && text(c))
    return { shapes, connectors }
  } catch {
    return null
  }
}

export function startAutosave() {
  try {
    const doc = parseDoc(localStorage.getItem(KEY))
    if (doc) set({ doc: { ...doc, shapes: doc.shapes.map(s => refit(s)) } })
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null')
    if (v && [v.x, v.y, v.z].every(Number.isFinite) && v.z > 0) set({ view: v })
  } catch { /* storage unavailable; the save below reports it */ }

  let saved = get().doc, timer = 0
  const save = () => {
    clearTimeout(timer)
    const { doc, view, saveFailed } = get()
    try {
      if (doc !== saved) localStorage.setItem(KEY, JSON.stringify(doc))
      localStorage.setItem(VIEW_KEY, JSON.stringify(view))
      saved = doc
      if (saveFailed) set({ saveFailed: false })
    } catch {
      if (saveFailed) return
      set({ saveFailed: true })
      notify({ kind: 'error', title: "Your work isn't being saved", text: 'This browser blocks saving. Download the diagram before closing.', sticky: true })
    }
  }
  useStore.subscribe((s, p) => {
    if (s.doc === p.doc && s.view === p.view) return
    clearTimeout(timer)
    timer = window.setTimeout(save, 300)
  })
  addEventListener('pagehide', save)
  // The same diagram open in another tab: follow its edits instead of overwriting them.
  addEventListener('storage', e => {
    const doc = e.key === KEY ? parseDoc(e.newValue) : null
    if (!doc || get().gesture) return
    saved = doc
    set({ doc, selection: [], mode: IDLE })
  })
}
