import { NORMAL, OPPOSITE } from './geometry'
import type { Pt, Rect, Side } from './types'

/** One end of a connector. Without `rect` and `side` it is loose, e.g. following the mouse. */
export interface End { p: Pt; rect?: Rect; side?: Side }

export const MARGIN = 24
export const BEND_COST = 50
const STRAIGHT_TOLERANCE = 4
const RADIUS = 10

// Directions: 0 right, 1 down, 2 left, 3 up. Opposite is d ^ 2.
export const DIRS: Pt[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }]
export const DIR_OF: Record<Side, number> = { right: 0, bottom: 1, left: 2, top: 3 }

const rectOf = (e: End): Rect => e.rect ?? { x: e.p.x, y: e.p.y, w: 0, h: 0 }

function gapTowards(a: Rect, b: Rect, side: Side): number {
  switch (side) {
    case 'right': return b.x - (a.x + a.w)
    case 'left': return a.x - (b.x + b.w)
    case 'bottom': return b.y - (a.y + a.h)
    case 'top': return a.y - (b.y + b.h)
  }
}

/** The point a short, straight step outside the shape, where routing starts. */
function stub(e: End, other: End): Pt {
  if (!e.side) return e.p
  const r = rectOf(e)
  const gap = gapTowards(r, rectOf(other), e.side)
  const len = gap > 0 ? Math.min(MARGIN, gap / 2) : MARGIN
  switch (e.side) {
    case 'right': return { x: r.x + r.w + len, y: e.p.y }
    case 'left': return { x: r.x - len, y: e.p.y }
    case 'bottom': return { x: e.p.x, y: r.y + r.h + len }
    case 'top': return { x: e.p.x, y: r.y - len }
  }
}

function crosses(a: Pt, b: Pt, r: Rect, pad: number): boolean {
  return Math.max(a.x, b.x) > r.x - pad && Math.min(a.x, b.x) < r.x + r.w + pad &&
    Math.max(a.y, b.y) > r.y - pad && Math.min(a.y, b.y) < r.y + r.h + pad
}

const uniq = (v: number[]) => [...new Set(v)].sort((a, b) => a - b)

function search(from: Pt, startDir: number, to: Pt, endDir: number | null, a: Rect, b: Rect, blocks: Rect[]): Pt[] | null {
  const midX = a.x + a.w < b.x ? (a.x + a.w + b.x) / 2 : b.x + b.w < a.x ? (b.x + b.w + a.x) / 2 : null
  const midY = a.y + a.h < b.y ? (a.y + a.h + b.y) / 2 : b.y + b.h < a.y ? (b.y + b.h + a.y) / 2 : null
  const xs = uniq([from.x, to.x, ...[a, b].flatMap(r => [r.x - MARGIN, r.x + r.w + MARGIN]), ...(midX === null ? [] : [midX])])
  const ys = uniq([from.y, to.y, ...[a, b].flatMap(r => [r.y - MARGIN, r.y + r.h + MARGIN]), ...(midY === null ? [] : [midY])])

  const size = xs.length * ys.length * 4
  const cost = new Float64Array(size).fill(Infinity)
  const prev = new Int32Array(size).fill(-1)
  const done = new Uint8Array(size)
  const key = (i: number, j: number, d: number) => (i * ys.length + j) * 4 + d
  const at = (k: number): Pt => ({ x: xs[Math.floor((k >> 2) / ys.length)], y: ys[(k >> 2) % ys.length] })
  const goalCell = key(xs.indexOf(to.x), ys.indexOf(to.y), 0) >> 2

  cost[key(xs.indexOf(from.x), ys.indexOf(from.y), startDir)] = 0
  let best = -1, bestCost = Infinity

  for (;;) {
    let k = -1
    for (let c = 0; c < size; c++) if (!done[c] && cost[c] < (k < 0 ? Infinity : cost[k])) k = c
    if (k < 0 || cost[k] >= bestCost) break
    done[k] = 1
    const d = k & 3
    if (k >> 2 === goalCell && (endDir === null || d !== (endDir ^ 2))) {
      const total = cost[k] + (endDir === null || d === endDir ? 0 : BEND_COST)
      if (total < bestCost) { bestCost = total; best = k }
    }
    const i = Math.floor((k >> 2) / ys.length), j = (k >> 2) % ys.length
    const p = at(k)
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (d ^ 2)) continue
      const ni = i + DIRS[nd].x, nj = j + DIRS[nd].y
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue
      const q = { x: xs[ni], y: ys[nj] }
      if (blocks.some(r => crosses(p, q, r, -0.5))) continue
      let len = Math.abs(q.x - p.x) + Math.abs(q.y - p.y)
      if (blocks.some(r => crosses(p, q, r, MARGIN - 1))) len *= 1.5
      // Tie-break: turn halfway between the shapes.
      if (nd % 2 ? p.x === midX : p.y === midY) len *= 0.98
      const nk = key(ni, nj, nd)
      const c = cost[k] + len + (nd === d ? 0 : BEND_COST)
      if (c < cost[nk]) { cost[nk] = c; prev[nk] = k }
    }
  }
  if (best < 0) return null
  const pts: Pt[] = []
  for (let k = best; k >= 0; k = prev[k]) pts.unshift(at(k))
  return pts
}

export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const a = out[out.length - 2], b = out[out.length - 1]
    if (b && Math.abs(b.x - p.x) < 0.01 && Math.abs(b.y - p.y) < 0.01) continue
    if (a && b && ((Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - p.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - p.y) < 0.01))) out.pop()
    out.push(p)
  }
  return out
}

/** Right-angle route between two ends that goes around both shapes. */
export function route(from: End & { side: Side }, to: End): Pt[] {
  const a = rectOf(from), b = rectOf(to)
  const facing = !to.side || to.side === OPPOSITE[from.side]
  if (facing && gapTowards(a, b, from.side) > 0) {
    const off = NORMAL[from.side].x ? Math.abs(from.p.y - to.p.y) : Math.abs(from.p.x - to.p.x)
    // Nearly aligned: a straight line looks better than a tiny kink.
    if (off <= STRAIGHT_TOLERANCE) return [from.p, to.p]
  }
  const s = stub(from, to), t = stub(to, from)
  const endDir = to.side ? DIR_OF[to.side] ^ 2 : null
  const blocks = [from.rect, to.rect].filter(r => !!r)
  const mid = search(s, DIR_OF[from.side], t, endDir, a, b, blocks)
    ?? search(s, DIR_OF[from.side], t, endDir, a, b, [])
    ?? [s, t]
  return simplify([from.p, ...mid, to.p])
}

/** Side of a new shape that a loose route arrives at. */
export function arrivalSide(pts: Pt[]): Side {
  const a = pts[pts.length - 2] ?? pts[0], b = pts[pts.length - 1]
  const dx = b.x - a.x, dy = b.y - a.y
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom')
}

const n = (v: number) => Math.round(v * 100) / 100

export function roundedPath(pts: Pt[]): string {
  let d = `M${n(pts[0].x)} ${n(pts[0].y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1]
    const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y)
    const r = Math.min(RADIUS, la / 2, lb / 2)
    d += `L${n(p.x + (a.x - p.x) / la * r)} ${n(p.y + (a.y - p.y) / la * r)}`
    d += `Q${n(p.x)} ${n(p.y)} ${n(p.x + (b.x - p.x) / lb * r)} ${n(p.y + (b.y - p.y) / lb * r)}`
  }
  const e = pts[pts.length - 1]
  return d + `L${n(e.x)} ${n(e.y)}`
}

/** Open arrowhead at `tip`, pointing away from `tail`. */
export function arrowPath(tail: Pt, tip: Pt): string {
  const len = Math.hypot(tip.x - tail.x, tip.y - tail.y) || 1
  const ux = (tip.x - tail.x) / len, uy = (tip.y - tail.y) / len
  const L = 9, W = 6
  const bx = tip.x - ux * L, by = tip.y - uy * L
  return `M${n(bx - uy * W)} ${n(by + ux * W)}L${n(tip.x)} ${n(tip.y)}L${n(bx + uy * W)} ${n(by - ux * W)}`
}

/** Where a label goes: the middle of the longest straight stretch, so it never hides a corner. */
export function labelPoint(pts: Pt[]): Pt {
  const middle = (pts.length - 2) / 2
  let best = 0, bestLen = -1
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
    const central = Math.abs(i - middle) < Math.abs(best - middle)
    if (len > bestLen + 0.5 || (len > bestLen - 0.5 && central)) { best = i; bestLen = len }
  }
  return { x: (pts[best].x + pts[best + 1].x) / 2, y: (pts[best].y + pts[best + 1].y) / 2 }
}
