import { DIR_OF, DIRS, BEND_COST, MARGIN, simplify, type End } from './route'
import type { Pt, Rect, Side } from './types'

/* Finds a right-angle path for one connector around all shapes, given where the other lines run. */

/** Another line. `shared` when both may run together, from a common start or into a common end. */
export interface Obstacle { pts: Pt[]; label: Rect | null; shared: boolean }

/** Unrelated lines closer than this are kept apart when there is room, and never closer than half of it. */
const LANE = 16
/** A path this close to a shape reads as touching it. */
const TOUCHING = 8
const TOUCH_COST = 4000

const grow = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d })

/** The point straight outside a shape where the search starts; closer when something is in front. */
function exit(e: End, rects: Rect[]): Pt {
  if (!e.side || !e.rect) return e.p
  const r = e.rect, across = e.side === 'left' || e.side === 'right', out = e.side === 'right' || e.side === 'bottom'
  const edge = across ? (out ? r.x + r.w : r.x) : (out ? r.y + r.h : r.y)
  let room = MARGIN * 2
  for (const o of rects) {
    if (o === r || (across ? e.p.y < o.y || e.p.y > o.y + o.h : e.p.x < o.x || e.p.x > o.x + o.w)) continue
    const gap = across ? (out ? o.x - edge : edge - o.x - o.w) : out ? o.y - edge : edge - o.y - o.h
    if (gap > 0) room = Math.min(room, gap)
  }
  const at = edge + (out ? room : -room) / 2
  return across ? { x: at, y: e.p.y } : { x: e.p.x, y: at }
}

/** Sorted coordinates; ones listed first win over others that nearly coincide with them. */
function axis(values: number[]): number[] {
  const kept: number[] = []
  const taken = new Set<number>()
  values.forEach((v, i) => {
    const cell = Math.round(v / 4)
    // The first two are the path's own ends and must be exact.
    if (i > 1 && (taken.has(cell - 1) || taken.has(cell) || taken.has(cell + 1)) && kept.some(k => Math.abs(k - v) < 4 && k !== v)) return
    if (kept.includes(v)) return
    kept.push(v)
    taken.add(cell)
  })
  return kept.sort((a, b) => a - b)
}

/** Work done by searches, so callers can stop in time without depending on the computer's speed. */
export const effort = { spent: 0 }

/**
 * The cheapest path. `price` is what crossing another line costs, in pixels of detour.
 * Null when an end is buried in another shape.
 */
export function detour(from: End, to: End, shapes: Rect[], others: Obstacle[], price: number): Pt[] | null {
  const s = exit(from, shapes), t = exit(to, shapes)
  const xs0 = [s.x, t.x], ys0 = [s.y, t.y], lanesX: number[] = [], lanesY: number[] = []
  const segments: { flat: boolean; at: number; lo: number; hi: number; shared: boolean }[] = []
  for (const o of others) for (let i = 0; i + 1 < o.pts.length; i++) {
    const p = o.pts[i], q = o.pts[i + 1], flat = Math.abs(p.x - q.x) >= Math.abs(p.y - q.y)
    const at = flat ? (i ? q.y : p.y) : i ? q.x : p.x
    segments.push({ flat, at, lo: flat ? Math.min(p.x, q.x) : Math.min(p.y, q.y), hi: flat ? Math.max(p.x, q.x) : Math.max(p.y, q.y), shared: o.shared })
    const [main, lanes] = flat ? [ys0, lanesY] : [xs0, lanesX]
    if (o.shared) main.push(at)
    lanes.push(at - LANE, at + LANE)
  }
  for (const r of shapes) {
    xs0.push(r.x - MARGIN, r.x + r.w + MARGIN)
    ys0.push(r.y - MARGIN, r.y + r.h + MARGIN)
  }
  if (from.rect && to.rect) {
    const [a, b] = [from.rect, to.rect]
    if (a.x + a.w < b.x || b.x + b.w < a.x) xs0.push(a.x < b.x ? (a.x + a.w + b.x) / 2 : (b.x + b.w + a.x) / 2)
    if (a.y + a.h < b.y || b.y + b.h < a.y) ys0.push(a.y < b.y ? (a.y + a.h + b.y) / 2 : (b.y + b.h + a.y) / 2)
  }
  const xs = axis([...xs0, ...lanesX]), ys = axis([...ys0, ...lanesY]), W = xs.length, H = ys.length

  // Price of each step to the right (`flat`) and down, and of passing straight over a point.
  const right = new Float64Array(W * H), down = new Float64Array(W * H)
  const overX = new Float64Array(W * H), overY = new Float64Array(W * H)
  for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) {
    right[i * H + j] = i + 1 < W ? xs[i + 1] - xs[i] : Infinity
    down[i * H + j] = j + 1 < H ? ys[j + 1] - ys[j] : Infinity
  }
  /** Changes the price of all steps that run through a box. */
  const mark = (r: Rect, change: (cost: number, length: number) => number, which: 'both' | 'right' | 'down' = 'both') => {
    if (which !== 'down') for (let i = 0; i + 1 < W; i++) {
      if (xs[i + 1] <= r.x || xs[i] >= r.x + r.w) continue
      for (let j = 0; j < H; j++) if (ys[j] > r.y && ys[j] < r.y + r.h) right[i * H + j] = change(right[i * H + j], xs[i + 1] - xs[i])
    }
    if (which !== 'right') for (let i = 0; i < W; i++) {
      if (xs[i] <= r.x || xs[i] >= r.x + r.w) continue
      for (let j = 0; j + 1 < H; j++) if (ys[j + 1] > r.y && ys[j] < r.y + r.h) down[i * H + j] = change(down[i * H + j], ys[j + 1] - ys[j])
    }
  }
  for (const r of shapes) {
    mark(grow(r, MARGIN - 1), (c, l) => c + l * 0.5)
    if (r !== from.rect && r !== to.rect) mark(grow(r, TOUCHING), c => c + TOUCH_COST)
    mark(grow(r, -0.5), () => Infinity)
  }
  for (const o of others) if (o.label) mark(grow(o.label, 2), c => c + price)
  for (const g of segments) {
    // Running alongside.
    const lane = (d: number): Rect => g.flat ? { x: g.lo, y: g.at - d, w: g.hi - g.lo, h: 2 * d } : { x: g.at - d, y: g.lo, w: 2 * d, h: g.hi - g.lo }
    const along = g.flat ? right : down, spots = g.flat ? ys : xs
    const before = g.shared ? along.slice() : null
    mark(lane(LANE - 1), (c, l) => c + l * 2, g.flat ? 'right' : 'down')
    mark(lane(LANE / 2 + 0.5), c => c + price * 1.5, g.flat ? 'right' : 'down')
    if (before) {
      // Exactly on a line it may share.
      const k = spots.indexOf(g.at)
      if (k >= 0) for (let i = 0; i < (g.flat ? W : H); i++) { const at = g.flat ? i * H + k : k * H + i; along[at] = before[at] }
    }
    // Crossing it.
    if (g.shared) {
      const k = spots.indexOf(g.at), over = g.flat ? overY : overX, places = g.flat ? xs : ys
      if (k >= 0) places.forEach((v, i) => { if (v > g.lo + 0.5 && v < g.hi - 0.5) over[g.flat ? i * H + k : k * H + i] += price })
    } else if (g.flat) {
      for (let j = 0; j + 1 < H; j++) if (ys[j] < g.at && ys[j + 1] >= g.at) {
        for (let i = 0; i < W; i++) if (xs[i] > g.lo - LANE / 2 && xs[i] < g.hi + LANE / 2) down[i * H + j] += price
      }
    } else {
      for (let i = 0; i + 1 < W; i++) if (xs[i] < g.at && xs[i + 1] >= g.at) {
        for (let j = 0; j < H; j++) if (ys[j] > g.lo - LANE / 2 && ys[j] < g.hi + LANE / 2) right[i * H + j] += price
      }
    }
  }

  // A* over points and directions, with a binary heap.
  const ahead = (at: number) => Math.abs(xs[Math.floor(at / H)] - t.x) + Math.abs(ys[at % H] - t.y)
  const size = W * H * 4, cost = new Float64Array(size).fill(Infinity), prev = new Int32Array(size).fill(-1)
  const heap: number[] = [], rank: number[] = []
  const push = (k: number, c: number) => {
    let i = heap.length
    heap.push(k); rank.push(c)
    for (; i;) {
      const up = (i - 1) >> 1
      if (rank[up] <= c) break
      heap[i] = heap[up]; rank[i] = rank[up]; i = up
    }
    heap[i] = k; rank[i] = c
  }
  const pop = () => {
    const top = heap[0], k = heap.pop()!, c = rank.pop()!, n = heap.length
    if (n) {
      let i = 0
      for (;;) {
        let next = 2 * i + 1
        if (next >= n) break
        if (next + 1 < n && rank[next + 1] < rank[next]) next++
        if (rank[next] >= c) break
        heap[i] = heap[next]; rank[i] = rank[next]; i = next
      }
      heap[i] = k; rank[i] = c
    }
    return top
  }
  const cell = (p: Pt) => xs.indexOf(p.x) * H + ys.indexOf(p.y), goal = cell(t)
  const startDir = from.side ? DIR_OF[from.side] : null, endDir = to.side ? DIR_OF[to.side as Side] ^ 2 : null
  for (let d = 0; d < 4; d++) if (startDir === null || d === startDir) { const k = cell(s) * 4 + d; cost[k] = 0; push(k, ahead(cell(s))) }
  const done = new Uint8Array(size)
  let best = -1, bestCost = Infinity
  while (heap.length) {
    const k = pop()
    if (done[k]) continue
    if (cost[k] + ahead(k >> 2) >= bestCost) break
    done[k] = 1
    effort.spent++
    const d = k & 3, at = k >> 2, i = Math.floor(at / H), j = at % H
    if (at === goal && (endDir === null || d !== (endDir ^ 2))) {
      const total = cost[k] + (endDir === null || d === endDir ? 0 : BEND_COST)
      if (total < bestCost) { bestCost = total; best = k }
    }
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (d ^ 2)) continue
      const ni = i + DIRS[nd].x, nj = j + DIRS[nd].y
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue
      const step = nd === 0 ? right[at] : nd === 1 ? down[at] : nd === 2 ? right[ni * H + nj] : down[ni * H + nj]
      const c = cost[k] + step + (nd === d ? (nd % 2 ? overY[at] : overX[at]) : BEND_COST), nk = (ni * H + nj) * 4 + nd
      if (c < cost[nk]) { cost[nk] = c; prev[nk] = k; push(nk, c + ahead(nk >> 2)) }
    }
  }
  if (best < 0) return null
  const pts: Pt[] = []
  for (let k = best; k >= 0; k = prev[k]) pts.unshift({ x: xs[Math.floor((k >> 2) / H)], y: ys[(k >> 2) % H] })
  return simplify([from.p, ...pts, to.p])
}
