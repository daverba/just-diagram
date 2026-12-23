import type { Rect } from './types'

export interface Guide { x1: number; y1: number; x2: number; y2: number }

// Centre first: on a tie, lining up centres keeps connectors straight.
const stopsX = (r: Rect) => [r.x + r.w / 2, r.x, r.x + r.w]
const stopsY = (r: Rect) => [r.y + r.h / 2, r.y, r.y + r.h]

function nearest(own: number[], others: number[], reach: number): number {
  let best = 0, bestDist = Infinity
  for (const a of own) for (const b of others) {
    const d = Math.abs(b - a)
    if (d <= reach && d < bestDist - 1e-6) { best = b - a; bestDist = d }
  }
  return best
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01

/** Shift that lines `box` up with nearby edges and centres, and the lines to show for it. */
export function snap(box: Rect, others: Rect[], reach: number): { dx: number; dy: number; guides: Guide[] } {
  const dx = nearest(stopsX(box), others.flatMap(stopsX), reach)
  const dy = nearest(stopsY(box), others.flatMap(stopsY), reach)
  const b = { ...box, x: box.x + dx, y: box.y + dy }
  const guides: Guide[] = []
  for (const x of new Set(stopsX(b))) {
    const hits = others.filter(o => stopsX(o).some(v => same(v, x)))
    if (hits.length) guides.push({
      x1: x, x2: x,
      y1: Math.min(b.y, ...hits.map(o => o.y)), y2: Math.max(b.y + b.h, ...hits.map(o => o.y + o.h)),
    })
  }
  for (const y of new Set(stopsY(b))) {
    const hits = others.filter(o => stopsY(o).some(v => same(v, y)))
    if (hits.length) guides.push({
      y1: y, y2: y,
      x1: Math.min(b.x, ...hits.map(o => o.x)), x2: Math.max(b.x + b.w, ...hits.map(o => o.x + o.w)),
    })
  }
  return { dx, dy, guides }
}
