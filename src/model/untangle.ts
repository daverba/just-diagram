import { detour, effort, type Obstacle } from './detour'
import { intersects, skew } from './geometry'
import { BEND_COST, labelPoint, type End } from './route'
import { connectorPoints, endOf, finder, pointsBetween } from './scene'
import { labelLayout } from './text'
import { isAnchor, shapeOf, type Connector, type ConnectorEnd, type Doc, type Pt, type Rect, type Shape } from './types'

/* Finds tangled connectors and leads them around shapes and each other. Shapes never move and
   connection sides never change. */

/** Parallel lines closer than this read as one line. */
const TOO_CLOSE = 8
/** A line this close to a shape's outline reads as touching it. */
const TOUCHING = 8
/** Space that lines should keep to shapes. */
const LINE_CLEAR = 20
/** An outgoing and an incoming line may share only the short step out of their common point. */
const SHARED_STEP = 40

/** What one tangle is worth, in pixels of detour. */
const TANGLE = 3000
/** Lines take their simplest path unless another one is worth it. */
const DISTURB = 150
const MAX_ROUNDS = 12
/** Search steps after which the best result so far is used. */
const MAX_EFFORT = 8_000_000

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
  connectors: Connector[]
  shapes: Shape[]
  ends: { from: End; to: End }[]
  labels: ({ w: number; h: number } | null)[]
  /** Lines as they were drawn at the start, and as they would be drawn without a found path. */
  original: Pt[][]
  simple: Pt[][]
}

interface State {
  lines: Line[]
  /** Tangles per pair of connectors, and between each connector and all shapes. */
  pairs: Uint8Array
  hits: Float32Array
  score: number
}

function makeGraph(doc: Doc): Graph {
  const find = finder(doc)
  const drawn = doc.connectors.flatMap(c => {
    const pts = c.strokeStyle === 'none' ? null : connectorPoints(c, find)
    return pts ? [{ c, pts }] : []
  })
  const connectors = drawn.map(d => d.c)
  const end = (e: ConnectorEnd): End => isAnchor(e) ? endOf(find(e)!, e.side) : { p: e }
  return {
    connectors, shapes: doc.shapes, original: drawn.map(d => d.pts),
    simple: drawn.map(d => d.c.path ? pointsBetween(d.c.from, d.c.to, find)! : d.pts),
    ends: connectors.map(c => ({ from: end(c.from), to: end(c.to) })),
    labels: connectors.map(c => c.text ? labelLayout(c) : null),
  }
}

const samePath = (a: Pt[], b: Pt[]) => a.length === b.length && a.every((p, i) => near(p, b[i]))

function makeLine(g: Graph, i: number, pts: Pt[]): Line {
  const l = g.labels[i], m = l && labelPoint(pts)
  const label = l && m && { x: m.x - l.w / 2 - 2, y: m.y - l.h / 2, w: l.w + 4, h: l.h }
  let x1 = label ? label.x : Infinity, y1 = label ? label.y : Infinity
  let x2 = label ? label.x + label.w : -Infinity, y2 = label ? label.y + label.h : -Infinity
  let cost = (pts.length - 2) * BEND_COST + (samePath(pts, g.simple[i]) ? 0 : DISTURB)
  pts.forEach((p, k) => {
    x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x); y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y)
    if (k) cost += len(pts[k - 1], p)
  })
  // Padded so that lines running too close together still count as touching.
  const pad = TOO_CLOSE / 2
  return { pts, label, cost, box: { x: x1 - pad, y: y1 - pad, w: x2 - x1 + 2 * pad, h: y2 - y1 + 2 * pad } }
}

const hitsOf = (g: Graph, i: number, line: Line) => g.shapes.reduce((sum, s) => sum + shapeTangles(g.connectors[i], line, s), 0)
const pairOf = (g: Graph, lines: Line[], i: number, j: number) => pairTangles(g.connectors[i], g.connectors[j], lines[i], lines[j])

function makeState(g: Graph): State {
  const m = g.connectors.length, lines = g.original.map((pts, i) => makeLine(g, i, pts))
  const st: State = { lines, pairs: new Uint8Array(m * m), hits: Float32Array.from(lines, (l, i) => hitsOf(g, i, l)), score: 0 }
  for (let i = 0; i < m; i++) {
    st.score += st.hits[i] * TANGLE + lines[i].cost
    for (let j = i + 1; j < m; j++) st.score += (st.pairs[i * m + j] = st.pairs[j * m + i] = pairOf(g, lines, i, j)) * TANGLE
  }
  return st
}

/** The same diagram with some lines drawn differently. */
function redraw(g: Graph, st: State, changed: Map<number, Pt[]>): State {
  const m = g.connectors.length, next: State = { lines: [...st.lines], pairs: st.pairs.slice(), hits: st.hits.slice(), score: st.score }
  for (const [i, pts] of changed) next.lines[i] = makeLine(g, i, pts)
  for (const i of changed.keys()) {
    next.hits[i] = hitsOf(g, i, next.lines[i])
    next.score += (next.hits[i] - st.hits[i]) * TANGLE + next.lines[i].cost - st.lines[i].cost
    for (let j = 0; j < m; j++) {
      if (j === i || (changed.has(j) && j < i)) continue
      const t = pairOf(g, next.lines, i, j)
      next.score += (t - st.pairs[i * m + j]) * TANGLE
      next.pairs[i * m + j] = next.pairs[j * m + i] = t
    }
  }
  return next
}

/** Connectors a line is tangled with. */
const rivals = (g: Graph, st: State, i: number) => g.connectors.flatMap((_, j) => st.pairs[i * g.connectors.length + j] ? [j] : [])
const isTangled = (g: Graph, st: State, i: number) => st.hits[i] >= 1 || rivals(g, st, i).length > 0

/* ---------- looking for better paths ---------- */

/** Ways to draw a connector, given the other lines. Lines in `ignore` are about to be redrawn. */
function options(g: Graph, st: State, i: number, ignore: number[], price = TANGLE): Pt[][] {
  const c = g.connectors[i], { from, to } = g.ends[i]
  const others = st.lines.flatMap((l, j): Obstacle[] => {
    if (j === i || ignore.includes(j)) return []
    const share = mayShare(c, g.connectors[j])
    return [{ pts: l.pts, label: l.label, shared: share.start || share.end }]
  })
  // Joining a related line is neater, but sometimes only a path of its own is clear.
  const found = [detour(from, to, g.shapes, others, price)]
  if (others.some(o => o.shared)) found.push(detour(from, to, g.shapes, others.map(o => ({ ...o, shared: false })), price))
  return [g.simple[i], ...found].filter(p => !!p)
}

/** Draws connectors one after another, each in the best way given the ones before it. */
function redrawInTurn(g: Graph, st: State, order: number[]): State {
  let now = st
  order.forEach((i, k) => {
    const waiting = order.slice(k + 1)
    let best: State | null = null, bestScore = Infinity
    for (const pts of options(g, now, i, waiting)) {
      const next = redraw(g, now, new Map([[i, pts]]))
      // Lines still waiting don't count yet.
      const score = next.score - waiting.reduce((sum, j) => sum + next.pairs[i * g.connectors.length + j] * TANGLE, 0)
      if (score < bestScore) { best = next; bestScore = score }
    }
    if (best) now = best
  })
  return now
}

export interface Untangled {
  /** New paths; null for connectors that go back to the simplest one. */
  paths: Map<string, Pt[] | null>
  /** Tangled connectors before and after. */
  before: number
  after: number
}

/** Untangles a diagram, or only the connectors of the shapes in `chosen` when it is given. */
export function untangle(doc: Doc, chosen?: Set<string>): Untangled {
  const g = makeGraph(doc), all = g.connectors.map((_, i) => i)
  const scope = all.filter(i => !chosen || [g.connectors[i].from, g.connectors[i].to].some(e => chosen.has(shapeOf(e) ?? '')))
  const inScope = new Set(scope)
  const tangled = (st: State) => scope.filter(i => isTangled(g, st, i))

  const start = makeState(g), before = tangled(start).length
  let st = start, limit = 0
  /** Goes on with the best of some ways to redraw, if it beats what is there. */
  const improve = (ways: (() => State)[]) => {
    let best = st
    for (const way of ways) {
      if (effort.spent > limit) break
      const next = way()
      if (next.score < best.score - 1) best = next
    }
    const better = best !== st
    st = best
    return better
  }

  const rivalsInScope = (now: State, i: number) => rivals(g, now, i).filter(j => inScope.has(j))
  /** Ways to free one line: redraw it, the lines in its way, or all of them, in different orders. */
  const waysFor = (now: State, i: number) => {
    const near = rivalsInScope(now, i)
    const orders = [[i], near, [i, ...near], [...near, i], ...near.flatMap(j => [[i, j], [j, i]])]
    const ways = orders.map(order => () => redrawInTurn(g, now, order))
    // Or cut through where it is shortest, and lead the lines in the way around it.
    for (const price of [TANGLE / 10, TANGLE / 3]) ways.push(() => {
      let best = now
      for (const pts of options(g, now, i, [], price)) {
        const cut = redraw(g, now, new Map([[i, pts]])), pushed = rivalsInScope(cut, i)
        if (!pushed.length || pushed.length > 4) continue
        const next = redrawInTurn(g, cut, pushed)
        if (next.score < best.score) best = next
      }
      return best
    })
    return ways
  }

  const search = (from: State, thorough: boolean, share: number) => {
    st = from
    limit = effort.spent + MAX_EFFORT * share
    for (let round = 0, better = true; better && round < MAX_ROUNDS; round++) {
      better = false
      for (const i of tangled(st)) {
        if (!isTangled(g, st, i)) continue
        // A neighbour's own fix may be neater and solve this tangle too.
        const now = st
        if (improve(thorough ? [i, ...rivalsInScope(now, i)].flatMap(c => waysFor(now, c)) : [() => redrawInTurn(g, now, [i])])) better = true
      }
    }
    // Paths from an earlier untangling, or from early in this one, may have become longer than needed.
    for (const i of scope) if (!samePath(st.lines[i].pts, g.simple[i])) improve([() => redrawInTurn(g, st, [i])])
    return st
  }
  // One line at a time gets far in a large diagram; starting over with more care is often neater in a small one.
  const quick = search(start, false, 0.5)
  const results = before ? [quick, search(quick, true, 0.25), search(start, true, 0.25)] : [quick]
  st = results.reduce((a, b) => b.score < a.score ? b : a)
  if (before && tangled(st).length >= before) st = start

  const paths = new Map<string, Pt[] | null>()
  for (const i of scope) {
    const { pts } = st.lines[i]
    if (samePath(pts, g.original[i])) continue
    paths.set(g.connectors[i].id, samePath(g.simple[i], pts) ? null : pts)
  }
  return { paths, before, after: tangled(st).length }
}

/** How many connectors are tangled right now. */
export function countTangled(doc: Doc): number {
  const g = makeGraph(doc), st = makeState(g)
  return g.connectors.filter((_, i) => isTangled(g, st, i)).length
}
