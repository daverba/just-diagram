import { innerWidth, port, shapePath, union } from './geometry'
import { arrowPath, labelPoint, roundedPath, route, type End } from './route'
import { BASELINE, LINE_HEIGHT, labelLayout, shapeLayout, type Layout } from './text'
import type { Anchor, Connector, Doc, Pt, Rect, Shape, Side, TextProps } from './types'

/* The one description of how a diagram looks. The screen, SVG and PNG all draw these. */

export const INK = '#1a1a1a'
export const STROKE = 2

export type Prim =
  | { t: 'path'; d: string; fill: 'white' | 'bg' | 'none'; stroke: boolean }
  | { t: 'text'; lines: { s: string; x: number; y: number }[]; size: number; bold: boolean; anchor: 'start' | 'middle' | 'end' }

function textPrim(t: TextProps, lay: Layout, box: Rect): Prim {
  const x = t.align === 'left' ? box.x : t.align === 'right' ? box.x + box.w : box.x + box.w / 2
  const top = box.y + (box.h - lay.h) / 2
  return {
    t: 'text', size: t.fontSize, bold: t.bold,
    anchor: t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle',
    lines: lay.lines.map((s, i) => ({ s, x, y: top + (i * LINE_HEIGHT + BASELINE) * t.fontSize })),
  }
}

export function shapePrims(s: Shape, withText = true): Prim[] {
  const prims: Prim[] = [{ t: 'path', d: shapePath(s.kind, s), fill: 'white', stroke: true }]
  if (withText && s.text) {
    const w = innerWidth(s.kind, s.w)
    prims.push(textPrim(s, shapeLayout(s), { x: s.x + (s.w - w) / 2, y: s.y, w, h: s.h }))
  }
  return prims
}

export const endOf = (s: Shape, side: Side): End & { side: Side } => ({ p: port(s.kind, s, side), rect: s, side })

const routes = new Map<string, { a: Shape; b: Shape; from: Side; to: Side; pts: Pt[] }>()

export function connectorPoints(c: Connector, find: (a: Anchor) => Shape | undefined): Pt[] | null {
  const a = find(c.from), b = find(c.to)
  if (!a || !b) return null
  const hit = routes.get(c.id)
  if (hit && hit.a === a && hit.b === b && hit.from === c.from.side && hit.to === c.to.side) return hit.pts
  const pts = route(endOf(a, c.from.side), endOf(b, c.to.side))
  routes.set(c.id, { a, b, from: c.from.side, to: c.to.side, pts })
  return pts
}

export function linePrims(pts: Pt[], heads: Connector['heads']): Prim[] {
  const paths = [roundedPath(pts)]
  if (heads !== 'none') paths.push(arrowPath(pts[pts.length - 2], pts[pts.length - 1]))
  if (heads === 'both') paths.push(arrowPath(pts[1], pts[0]))
  return paths.map(d => ({ t: 'path', d, fill: 'none', stroke: true }))
}

export function labelRect(c: Connector, pts: Pt[]): Rect | null {
  if (!c.text) return null
  const lay = labelLayout(c), m = labelPoint(pts)
  return { x: m.x - lay.w / 2 - 6, y: m.y - lay.h / 2 - 2, w: lay.w + 12, h: lay.h + 4 }
}

export function labelPrims(c: Connector, pts: Pt[]): Prim[] {
  const r = labelRect(c, pts)
  if (!r) return []
  return [
    { t: 'path', d: shapePath('rect', r), fill: 'bg', stroke: false },
    textPrim(c, labelLayout(c), { x: r.x + 6, y: r.y, w: r.w - 12, h: r.h }),
  ]
}

export function finder(doc: Doc) {
  const byId = new Map(doc.shapes.map(s => [s.id, s]))
  return (a: Anchor) => byId.get(a.shape)
}

export function scene(doc: Doc): { prims: Prim[]; bounds: Rect | null } {
  const find = finder(doc)
  const lines: Prim[] = [], labels: Prim[] = [], rects: Rect[] = [...doc.shapes]
  for (const c of doc.connectors) {
    const pts = connectorPoints(c, find)
    if (!pts) continue
    lines.push(...linePrims(pts, c.heads))
    labels.push(...labelPrims(c, pts))
    rects.push(...pts.map(p => ({ ...p, w: 0, h: 0 })))
    const r = labelRect(c, pts)
    if (r) rects.push(r)
  }
  return { prims: [...doc.shapes.flatMap(s => shapePrims(s)), ...lines, ...labels], bounds: union(rects) }
}
