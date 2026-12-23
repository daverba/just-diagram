import { dist, intersects, skew } from './geometry'
import { labelPoint } from './route'
import { pointsBetween } from './scene'
import { labelLayout } from './text'
import { isAnchor, shapeOf, type Connector, type ConnectorEnd, type Doc, type Pt, type Rect, type Shape } from './types'

/* Finds tangled connectors and fixes them by moving as few shapes as possible, as little as
   possible. Connection sides never change. */

/** Parallel lines closer than this read as one line. */
const TOO_CLOSE = 8
/** A line this close to a shape's outline reads as touching it. */
const TOUCHING = 8
/** Free space a moved shape keeps to other shapes, and the space it aims for next to lines. */
const CLEAR = 24
const LINE_CLEAR = 40
/** An outgoing and an incoming line may share only the short step out of their common point. */
const SHARED_STEP = 40

/** How many alternatives are kept while searching, and limits that keep it quick. */
const beamFor = (connectors: number) => connectors <= 14 ? 4 : 2
const MAX_ROUNDS = 60
const MAX_CHECKS = 60000
const PATIENCE = 4
/** Shapes tried per round; more once progress stalls. */
const FOCUS = 5

/* ---------- when lines may share a path ---------- */

const same = (a: ConnectorEnd, b: ConnectorEnd) =>
  isAnchor(a) ? isAnchor(b) && a.shape === b.shape && a.side === b.side : !isAnchor(b) && a.x === b.x && a.y === b.y

/**
 * The one rule for shared lines: connectors may run together from a common start or into a
 * common end. A future "always separate" option belongs here.
 */
const mayShare = (a: Connector, b: Connector) => ({ start: same(a.from, b.from), end: same(a.to, b.to) })

/* ---------- finding tangles ---------- */

const reversed = (p: Pt[]) => [...p].reverse()

/** Nearly aligned shapes get a slightly tilted line; treat it as level for comparisons. */
function level(pts: Pt[]): Pt[] {
  if (pts.length !== 2) return pts
  const [p, q] = pts
  return Math.abs(p.x - q.x) >= Math.abs(p.y - q.y) ? [p, { x: q.x, y: p.y }] : [p, { x: p.x, y: q.y }]
}

const len = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
const heading = (a: Pt, b: Pt) => Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? (b.x > a.x ? 0 : 2) : (b.y > a.y ? 1 : 3)

/** Removes the stretch two lines share from their common first point. */
function split(a: Pt[], b: Pt[]): { a: Pt[]; b: Pt[]; shared: number; fork: Pt } {
  let i = 0, shared = 0
  while (i + 1 < a.length && i + 1 < b.length) {
    if (heading(a[i], a[i + 1]) !== heading(b[i], b[i + 1])) break
    const la = len(a[i], a[i + 1]), lb = len(b[i], b[i + 1])
    shared += Math.min(la, lb)
    if (Math.abs(la - lb) < 0.5) { i++; continue }
    const fork = la < lb ? a[i + 1] : b[i + 1]
    return { a: la < lb ? a.slice(i + 1) : [fork, ...a.slice(i + 1)], b: la < lb ? [fork, ...b.slice(i + 1)] : b.slice(i + 1), shared, fork }
  }
  return { a: a.slice(i), b: b.slice(i), shared, fork: a[i] }
}

const near = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5

function crossings(a: Pt[], b: Pt[], forks: Pt[]): number {
  let count = 0
  for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
    const p = a[i], q = a[i + 1], r = b[j], s = b[j + 1]
    const x = Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) - Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x))
    const y = Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) - Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y))
    if (x < -TOO_CLOSE || y < -TOO_CLOSE) continue
    // Two lines parting ways touch where they fork; that isn't a crossing.
    if (forks.some(f => (near(p, f) || near(q, f)) && (near(r, f) || near(s, f)))) continue
    const h1 = heading(p, q) % 2 === 0, h2 = heading(r, s) % 2 === 0
    if (h1 === h2 ? (h1 ? x > 2 : y > 2) : x >= -1 && y >= -1) count++
  }
  return count
}

function hitsRect(pts: Pt[], r: Rect): boolean {
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1]
    if (Math.max(p.x, q.x) > r.x && Math.min(p.x, q.x) < r.x + r.w && Math.max(p.y, q.y) > r.y && Math.min(p.y, q.y) < r.y + r.h) return true
  }
  return false
}

type Outline = Rect & Pick<Shape, 'kind'>
const inset = (s: Outline, d: number): Outline => ({ kind: s.kind, x: s.x + d, y: s.y + d, w: s.w - 2 * d, h: s.h - 2 * d })

/** Horizontal extent of a shape's outline at height `y`. */
function spanX(s: Outline, y: number): [number, number] | null {
  const v = (y - s.y) / s.h
  if (v <= 0 || v >= 1) return null
  const cx = s.x + s.w / 2, t = Math.abs(v * 2 - 1)
  switch (s.kind) {
    case 'rect': return [s.x, s.x + s.w]
    case 'diamond': return [cx - s.w / 2 * (1 - t), cx + s.w / 2 * (1 - t)]
    case 'ellipse': { const k = Math.sqrt(1 - t * t); return [cx - s.w / 2 * k, cx + s.w / 2 * k] }
    case 'parallelogram': { const k = skew(s.w); return [s.x + k * (1 - v), s.x + s.w - k * v] }
  }
}

/** Vertical extent of a shape's outline at `x`. */
function spanY(s: Outline, x: number): [number, number] | null {
  const u = (x - s.x) / s.w
  if (u <= 0 || u >= 1) return null
  const cy = s.y + s.h / 2, t = Math.abs(u * 2 - 1)
  switch (s.kind) {
    case 'rect': return [s.y, s.y + s.h]
    case 'diamond': return [cy - s.h / 2 * (1 - t), cy + s.h / 2 * (1 - t)]
    case 'ellipse': { const k = Math.sqrt(1 - t * t); return [cy - s.h / 2 * k, cy + s.h / 2 * k] }
    case 'parallelogram': {
      const k = skew(s.w), d = x - s.x
      return [s.y + s.h * Math.max(0, 1 - d / k), s.y + s.h * Math.min(1, (s.w - d) / k)]
    }
  }
}

function passesThrough(pts: Pt[], s: Outline): boolean {
  if (!hitsRect(pts, s)) return false
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1], flat = heading(p, q) % 2 === 0
    const span = flat ? spanX(s, (p.y + q.y) / 2) : spanY(s, (p.x + q.x) / 2)
    if (!span) continue
    const lo = flat ? Math.min(p.x, q.x) : Math.min(p.y, q.y), hi = flat ? Math.max(p.x, q.x) : Math.max(p.y, q.y)
    if (hi > span[0] && lo < span[1]) return true
  }
  return false
}

function coversLabel(s: Shape, l: Rect): boolean {
  if (!intersects(s, l)) return false
  return [l.y, l.y + l.h / 2, l.y + l.h].some(y => {
    const span = spanX(s, y)
    return !!span && l.x + l.w > span[0] && l.x < span[1]
  })
}

/** A line with its label, the box around both, and its share of the untidiness score. */
interface Line { pts: Pt[]; label: Rect | null; box: Rect; cost: number }

/** Number of problems between two connectors. */
function pairTangles(ca: Connector, cb: Connector, la: Line, lb: Line): number {
  if (!intersects(la.box, lb.box)) return 0
  let a = la.pts, b = lb.pts, count = 0
  const forks: Pt[] = []
  const share = mayShare(ca, cb)
  const cut = (fromStart: boolean) => {
    const r = fromStart ? split(level(a), level(b)) : split(level(reversed(a)), level(reversed(b)))
    a = fromStart ? r.a : reversed(r.a)
    b = fromStart ? r.b : reversed(r.b)
    forks.push(r.fork)
  }
  if (share.start) cut(true)
  if (share.end) cut(false)
  // One leaves where the other arrives. They can't avoid the first step, but shouldn't go on together.
  for (const flip of [same(ca.from, cb.to), same(ca.to, cb.from)].map((hit, i) => hit ? i : -1)) {
    if (flip < 0) continue
    const r = split(level(flip ? reversed(a) : a), level(flip ? b : reversed(b)))
    if (r.shared > SHARED_STEP) count++
    a = flip ? reversed(r.a) : r.a
    b = flip ? r.b : reversed(r.b)
    forks.push(r.fork)
  }
  count += crossings(a, b, forks)
  if (la.label && hitsRect(b, la.label)) count++
  if (lb.label && hitsRect(a, lb.label)) count++
  if (la.label && lb.label && intersects(la.label, lb.label)) count++
  return count
}

/** Added when a line is closer to a shape than it should be, without touching it. */
const CRAMPED = 0.15

/** Problems between a connector and a shape: whole numbers are tangles, fractions are tight spots. */
function shapeTangles(c: Connector, line: Line, s: Shape): number {
  if (!intersects(line.box, inset(s, -LINE_CLEAR))) return 0
  const label = line.label && coversLabel(s, line.label) ? 1 : 0
  const starts = s.id === shapeOf(c.from), ends = s.id === shapeOf(c.to)
  if (starts || ends) {
    // A connector meets its own shapes only at its two ends.
    const rest = line.pts.slice(starts ? 1 : 0, ends ? -1 : undefined)
    return label + (passesThrough(rest, inset(s, -2)) ? 1 : 0)
  }
  if (passesThrough(line.pts, inset(s, -TOUCHING))) return label + 1
  return label + (passesThrough(line.pts, inset(s, 1 - LINE_CLEAR)) ? CRAMPED : 0)
}

/* ---------- a diagram being worked on ---------- */

interface Graph {
  original: Shape[]
  connectors: Connector[]
  /** Indexes of each connector's shapes; -1 for a loose end. */
  ends: [number, number][]
  /** Connectors attached to each shape. */
  attached: number[][]
  labels: ({ w: number; h: number } | null)[]
  routes: Map<string, Pt[]>
  /** Tight spots per connector and shape that were already in the drawing. Those are left as they are. */
  accepted: Uint8Array
  /** Main direction of the flow, and connectors that must keep following it. */
  axis: 'x' | 'y'
  sign: 1 | -1
  forward: (number | null)[]
}

interface State {
  shapes: Shape[]
  lines: Line[]
  /** Problems per pair of connectors, and per connector and shape. */
  pairs: Uint8Array
  hits: Float32Array
  tangles: number
  score: number
}

const mid = (s: Rect, axis: 'x' | 'y') => axis === 'x' ? s.x + s.w / 2 : s.y + s.h / 2
const gapAlong = (g: Pick<Graph, 'axis' | 'sign'>, a: Rect, b: Rect) => {
  const [first, second] = g.sign > 0 ? [a, b] : [b, a]
  return g.axis === 'x' ? second.x - first.x - first.w : second.y - first.y - first.h
}

function makeGraph(doc: Doc): Graph {
  const index = new Map(doc.shapes.map((s, i) => [s.id, i]))
  const connectors = doc.connectors.filter(c => c.strokeStyle !== 'none' && [c.from, c.to].every(e => !isAnchor(e) || index.has(e.shape)))
  const ends = connectors.map((c): [number, number] => [index.get(shapeOf(c.from) ?? '') ?? -1, index.get(shapeOf(c.to) ?? '') ?? -1])
  const attached = doc.shapes.map((): number[] => [])
  ends.forEach(([a, b], i) => { if (a >= 0) attached[a].push(i); if (b >= 0 && a !== b) attached[b].push(i) })
  let sx = 0, sy = 0, ax = 0, ay = 0
  for (const [a, b] of ends) {
    if (a < 0 || b < 0) continue
    const dx = mid(doc.shapes[b], 'x') - mid(doc.shapes[a], 'x'), dy = mid(doc.shapes[b], 'y') - mid(doc.shapes[a], 'y')
    sx += dx; sy += dy; ax += Math.abs(dx); ay += Math.abs(dy)
  }
  const flow = { axis: ax >= ay ? 'x' as const : 'y' as const, sign: ((ax >= ay ? sx : sy) >= 0 ? 1 : -1) as 1 | -1 }
  return {
    original: doc.shapes, connectors, ends, attached, routes: new Map(), ...flow,
    accepted: new Uint8Array(connectors.length * doc.shapes.length),
    labels: connectors.map(c => c.text ? labelLayout(c) : null),
    forward: ends.map(([a, b]) => {
      if (a < 0 || b < 0) return null
      const gap = gapAlong(flow, doc.shapes[a], doc.shapes[b])
      return gap >= 0 ? Math.min(gap, 40) : null
    }),
  }
}

function drawLine(g: Graph, i: number, shape: (i: number) => Shape): Line {
  const c = g.connectors[i]
  const [ai, bi] = g.ends[i], a = ai < 0 ? null : shape(ai), b = bi < 0 ? null : shape(bi)
  // Routes depend only on where the two ends are relative to each other.
  const origin = a ?? { x: 0, y: 0 }
  const key = `${i}|${b ? `${b.x - origin.x}|${b.y - origin.y}` : `${origin.x}|${origin.y}`}`
  let rel = g.routes.get(key)
  if (!rel) {
    const pts = pointsBetween(c.from, c.to, e => a && e === c.from ? a : b!)!
    rel = pts.map(p => ({ x: p.x - origin.x, y: p.y - origin.y }))
    g.routes.set(key, rel)
  }
  const pts = rel.map(p => ({ x: p.x + origin.x, y: p.y + origin.y }))
  const l = g.labels[i], m = l && labelPoint(pts)
  const label = l && m && { x: m.x - l.w / 2 - 2, y: m.y - l.h / 2, w: l.w + 4, h: l.h }
  let x1 = label ? label.x : Infinity, y1 = label ? label.y : Infinity
  let x2 = label ? label.x + label.w : -Infinity, y2 = label ? label.y + label.h : -Infinity
  let cost = (pts.length - 2) * 20
  pts.forEach((p, k) => {
    x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y)
    if (k) cost += len(pts[k - 1], p) * 0.05
  })
  // Padded so that lines running too close together still count as touching.
  const pad = TOO_CLOSE / 2
  return { pts, label, cost, box: { x: x1 - pad, y: y1 - pad, w: x2 - x1 + 2 * pad, h: y2 - y1 + 2 * pad } }
}

/* Among equally untangled diagrams: fewer moved shapes, shorter moves, fewer turns.
   Shapes with many connectors, such as a start, are the last to move. */
function moveCost(g: Graph, i: number, s: Shape): number {
  const o = g.original[i]
  return s.x === o.x && s.y === o.y ? 0 : 150 + dist(s, o) * (1 + 0.3 * g.attached[i].length)
}

function hit(g: Graph, i: number, line: Line, j: number, s: Shape): number {
  const v = shapeTangles(g.connectors[i], line, s)
  return g.accepted[i * g.original.length + j] ? Math.floor(v) : v
}

const WEIGHT = 2000

function makeState(g: Graph, shapes: Shape[]): State {
  const n = shapes.length, m = g.connectors.length
  const lines = g.ends.map((_, i) => drawLine(g, i, j => shapes[j]))
  const pairs = new Uint8Array(m * m), hits = new Float32Array(m * n)
  let tangles = 0
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      const t = pairTangles(g.connectors[i], g.connectors[j], lines[i], lines[j])
      pairs[i * m + j] = pairs[j * m + i] = t
      tangles += t
    }
    for (let s = 0; s < n; s++) tangles += hits[i * n + s] = hit(g, i, lines[i], s, shapes[s])
  }
  return {
    shapes, lines, pairs, hits, tangles,
    score: tangles * WEIGHT + lines.reduce((sum, l) => sum + l.cost, 0) + shapes.reduce((sum, s, i) => sum + moveCost(g, i, s), 0),
  }
}

/** Score after moving some shapes, recomputing only what they affect. */
function tryMove(g: Graph, st: State, moved: Map<number, Shape>): number {
  const n = st.shapes.length, m = g.connectors.length
  const shape = (i: number) => moved.get(i) ?? st.shapes[i]
  const redrawn = new Map<number, Line>()
  for (const s of moved.keys()) for (const c of g.attached[s]) {
    if (!redrawn.has(c)) redrawn.set(c, drawLine(g, c, shape))
  }
  const line = (i: number) => redrawn.get(i) ?? st.lines[i]
  let tangles = 0, tidy = 0
  for (const [i, s] of moved) tidy += moveCost(g, i, s) - moveCost(g, i, st.shapes[i])
  for (const [i, l] of redrawn) {
    tidy += l.cost - st.lines[i].cost
    for (let j = 0; j < m; j++) {
      if (j === i || (redrawn.has(j) && j < i)) continue
      tangles += pairTangles(g.connectors[i], g.connectors[j], l, line(j)) - st.pairs[i * m + j]
    }
    for (let s = 0; s < n; s++) tangles += hit(g, i, l, s, shape(s)) - st.hits[i * n + s]
  }
  for (const [s, moving] of moved) for (let i = 0; i < m; i++) {
    if (!redrawn.has(i)) tangles += hit(g, i, st.lines[i], s, moving) - st.hits[i * n + s]
  }
  return st.score + tangles * WEIGHT + tidy
}

function tangledConnectors(g: Graph, st: State): Set<number> {
  const n = st.shapes.length, m = g.connectors.length, out = new Set<number>()
  for (let i = 0; i < m; i++) {
    if (st.pairs.subarray(i * m, i * m + m).some(Boolean) || st.hits.subarray(i * n, i * n + n).some(v => v >= 1)) out.add(i)
  }
  return out
}

/* ---------- looking for better positions ---------- */

/** Moved shapes keep clear of the rest, and the flow keeps its direction. */
function allowed(g: Graph, st: State, moved: Map<number, Shape>): boolean {
  for (const [i, s] of moved) {
    const area = inset(s, -CLEAR)
    for (let j = 0; j < st.shapes.length; j++) if (j !== i) {
      const other = moved.get(j)
      if (other ? j > i && moved.size === 2 && intersects(area, other) : intersects(area, st.shapes[j])) return false
    }
    for (const c of g.attached[i]) {
      const min = g.forward[c], [a, b] = g.ends[c]
      if (min !== null && gapAlong(g, moved.get(a) ?? st.shapes[a], moved.get(b) ?? st.shapes[b]) < min) return false
    }
  }
  return true
}

/** Promising places for a shape, nearest first: lined up with others, beside them, or just off a line. */
function places(g: Graph, st: State, i: number, busy: Set<number>): Pt[] {
  const s = st.shapes[i]
  const linked = new Set(g.attached[i].flatMap(c => g.ends[c]))
  const xs = new Map<number, boolean>(), ys = new Map<number, boolean>()
  const add = (m: Map<number, boolean>, v: number, key: boolean) => m.set(v, key || !!m.get(v))
  for (const d of [30, 60, 120, 180]) for (const k of [-d, d]) { add(xs, s.x + k, false); add(ys, s.y + k, false) }
  st.shapes.forEach((o, j) => {
    if (j === i) return
    const key = linked.has(j)
    add(xs, o.x + (o.w - s.w) / 2, key); add(xs, o.x + o.w + 60, key); add(xs, o.x - s.w - 60, key)
    add(ys, o.y + (o.h - s.h) / 2, key); add(ys, o.y + o.h + 40, key); add(ys, o.y - s.h - 40, key)
  })
  for (const c of busy) {
    const { pts } = st.lines[c]
    for (let k = 0; k + 1 < pts.length; k++) {
      if (heading(pts[k], pts[k + 1]) % 2 === 0) { add(ys, pts[k].y + LINE_CLEAR, false); add(ys, pts[k].y - s.h - LINE_CLEAR, false) }
      else { add(xs, pts[k].x + LINE_CLEAR, false); add(xs, pts[k].x - s.w - LINE_CLEAR, false) }
    }
  }
  // Every one-direction move, plus diagonal moves between the closest and the connected positions.
  const pick = (m: Map<number, boolean>, now: number) => {
    const sorted = [...m].sort((a, b) => Math.abs(a[0] - now) - Math.abs(b[0] - now))
    return { all: sorted.map(e => e[0]), few: sorted.filter((e, k) => e[1] || k < 8).slice(0, 14).map(e => e[0]) }
  }
  const px = pick(xs, s.x), py = pick(ys, s.y)
  const out: Pt[] = [
    ...px.all.map(x => ({ x, y: s.y })), ...py.all.map(y => ({ x: s.x, y })),
    ...px.few.flatMap(x => py.few.map(y => ({ x, y }))),
  ]
  return out.filter(p => p.x !== s.x || p.y !== s.y).sort((a, b) => dist(a, s) - dist(b, s))
}

/** A shape and everything that follows only from it. */
function branch(g: Graph, i: number): number[] {
  const group = new Set([i])
  for (let grew = true; grew;) {
    grew = false
    g.ends.forEach(([a, b]) => {
      if (b < 0 || group.has(b) || !group.has(a)) return
      if (g.attached[b].every(c => g.ends[c][1] !== b || group.has(g.ends[c][0]))) { group.add(b); grew = true }
    })
  }
  return [...group]
}

const at = (s: Shape, p: Pt): Shape => ({ ...s, x: p.x, y: p.y })

export interface Untangled {
  /** New positions of the shapes that moved. */
  moves: Map<string, Pt>
  /** Tangled connectors before and after. */
  before: number
  after: number
}

/** Untangles a diagram, moving only the shapes in `movable` when it is given. */
export function untangle(doc: Doc, movable?: Set<string>): Untangled {
  const g = makeGraph(doc)
  const width = beamFor(g.connectors.length)
  const canMove = (i: number) => i >= 0 && (!movable || movable.has(g.original[i].id))
  const inScope = (i: number) => !movable || canMove(g.ends[i][0]) || canMove(g.ends[i][1])
  const tangled = (st: State) => [...tangledConnectors(g, st)].filter(inScope).length

  makeState(g, doc.shapes).hits.forEach((v, k) => { g.accepted[k] = v % 1 > 0 ? 1 : 0 })
  const start = makeState(g, doc.shapes)
  const before = tangled(start)
  if (!before) return { moves: new Map(), before: 0, after: 0 }

  let best = start, bestLeft = before, beam = [start], checks = 0, stale = 0, fewest = start.tangles
  const seen = new Set<string>()

  for (let round = 0; round < MAX_ROUNDS && bestLeft && stale < PATIENCE && checks < MAX_CHECKS; round++) {
    const found: { score: number; shapes: Shape[]; }[] = []
    const quota = (MAX_CHECKS - checks) / beam.length
    for (const st of beam) {
      const busy = tangledConnectors(g, st)
      const involved = new Map<number, number>()
      const n = st.shapes.length, m = g.connectors.length
      for (const c of busy) {
        if (!inScope(c)) continue
        let weight = 0
        for (let j = 0; j < m; j++) weight += st.pairs[c * m + j]
        for (let s = 0; s < n; s++) {
          const v = st.hits[c * n + s]
          weight += v
          if (v) involved.set(s, (involved.get(s) ?? 0) + v)
        }
        // Prefer moving shapes whose connectors are mostly tangled.
        for (const s of g.ends[c]) if (s >= 0) involved.set(s, (involved.get(s) ?? 0) + weight / g.attached[s].length)
      }
      const shapes = [...involved].filter(([i]) => canMove(i)).sort((a, b) => b[1] - a[1])
        .slice(0, FOCUS * (stale + 1)).map(([i]) => i)
      const local: typeof found = []
      let left = quota
      const consider = (moved: Map<number, Shape>) => {
        if (left <= 0 || !allowed(g, st, moved)) return
        left--; checks++
        const score = tryMove(g, st, moved)
        if (local.length < width * 2 || score < local[local.length - 1].score) {
          local.push({ score, shapes: st.shapes.map((s, i) => moved.get(i) ?? s) })
          local.sort((a, b) => a.score - b.score)
          local.length = Math.min(local.length, width * 2)
        }
      }
      for (let a = 0; a < shapes.length; a++) for (let b = a + 1; b < shapes.length; b++) {
        const [i, j] = [shapes[a], shapes[b]], s = st.shapes[i], t = st.shapes[j]
        consider(new Map([
          [i, at(s, { x: t.x + (t.w - s.w) / 2, y: t.y + (t.h - s.h) / 2 })],
          [j, at(t, { x: s.x + (s.w - t.w) / 2, y: s.y + (s.h - t.h) / 2 })],
        ]))
      }
      // Taking turns by distance, so a limited number of checks is spread over all shapes.
      const options = shapes.map(i => ({ i, spots: places(g, st, i, busy), group: branch(g, i).filter(canMove) }))
      for (let k = 0, more = true; more && left > 0; k++) {
        more = false
        for (const { i, spots, group } of options) {
          const p = spots[k]
          if (!p) continue
          more = true
          const s = st.shapes[i]
          consider(new Map([[i, at(s, p)]]))
          if (group.length > 1 && k < 60) {
            consider(new Map(group.map(j => [j, at(st.shapes[j], { x: st.shapes[j].x + p.x - s.x, y: st.shapes[j].y + p.y - s.y })])))
          }
        }
      }
      found.push(...local)
    }
    found.sort((a, b) => a.score - b.score)
    beam = []
    for (const f of found) {
      const key = f.shapes.map(s => `${s.x},${s.y}`).join()
      if (seen.has(key)) continue
      seen.add(key)
      beam.push(makeState(g, f.shapes))
      if (beam.length === width) break
    }
    if (!beam.length) break
    stale++
    for (const st of beam) {
      if (st.tangles < fewest - 1e-4) { fewest = st.tangles; stale = 0 }
      const leftOver = tangled(st)
      if (leftOver < bestLeft || (leftOver === bestLeft && best !== start && st.score < best.score)) { best = st; bestLeft = leftOver }
    }
  }

  // Put back any shape whose move turned out not to matter.
  for (let again = true; again;) {
    again = false
    for (let i = 0; i < best.shapes.length; i++) {
      const o = g.original[i], s = best.shapes[i]
      if (s.x === o.x && s.y === o.y) continue
      const back = new Map([[i, o]])
      if (!allowed(g, best, back)) continue
      const st = makeState(g, best.shapes.map((t, j) => j === i ? o : t))
      if (st.tangles <= best.tangles + 1e-4 && tangled(st) <= bestLeft) { best = st; bestLeft = tangled(st); again = true }
    }
  }

  const moves = new Map<string, Pt>()
  best.shapes.forEach((s, i) => { if (s.x !== g.original[i].x || s.y !== g.original[i].y) moves.set(s.id, { x: s.x, y: s.y }) })
  return { moves, before, after: bestLeft }
}

/** How many connectors are tangled right now. */
export function countTangled(doc: Doc): number {
  const g = makeGraph(doc)
  return tangledConnectors(g, makeState(g, doc.shapes)).size
}
