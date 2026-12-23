import { innerWidth, port, shapePath, union } from './geometry'
import { arrowPath, labelPoint, roundedPath, route, type End } from './route'
import { BASELINE, LINE_HEIGHT, labelLayout, shapeLayout, type Layout } from './text'
import { INK, textOn } from './color'
import { isAnchor, LINE_STYLE, type Anchor, type Connector, type ConnectorEnd, type Doc, type Pt, type Rect, type Shape, type Side, type StrokeProps, type TextProps } from './types'

/* The one description of how a diagram looks. The screen, SVG and PNG all draw these. */

export const STROKE = 2
const SEE_THROUGH = 0.35
/** Dash and gap of dashed lines. */
export const DASH = [6, 7]

export type Prim =
  /** `fill` is a colour, 'none', or 'bg' for whatever is behind the diagram. Ghosts are only shown while editing. */
  | { t: 'path'; d: string; fill: string; opacity?: number; stroke: string | null; dashed?: boolean; ghost?: boolean }
  | { t: 'text'; lines: { s: string; x: number; y: number }[]; size: number; bold: boolean; anchor: 'start' | 'middle' | 'end'; color: string }

function textPrim(t: TextProps, lay: Layout, box: Rect, color: string): Prim {
  const x = t.align === 'left' ? box.x : t.align === 'right' ? box.x + box.w : box.x + box.w / 2
  const top = box.y + (box.h - lay.h) / 2
  return {
    t: 'text', size: t.fontSize, bold: t.bold, color,
    anchor: t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle',
    lines: lay.lines.map((s, i) => ({ s, x, y: top + (i * LINE_HEIGHT + BASELINE) * t.fontSize })),
  }
}

export const textColor = (s: Shape) => s.fillMode === 'solid' ? textOn(s.fill) : INK

export function shapePrims(s: Shape, withText = true): Prim[] {
  const d = shapePath(s.kind, s), bare = s.fillMode === 'none' && s.strokeStyle === 'none'
  // A shape with nothing to show still has to be findable on the canvas.
  const prims: Prim[] = bare ? (s.text ? [] : [{ t: 'path', d, fill: 'none', stroke: INK, dashed: true, ghost: true }]) : [{
    t: 'path', d,
    fill: s.fillMode === 'none' ? 'none' : s.fill,
    opacity: s.fillMode === 'transparent' ? SEE_THROUGH : undefined,
    stroke: s.strokeStyle === 'none' ? null : s.stroke,
    dashed: s.strokeStyle === 'dashed',
  }]
  if (withText && s.text) {
    const w = innerWidth(s.kind, s.w)
    prims.push(textPrim(s, shapeLayout(s), { x: s.x + (s.w - w) / 2, y: s.y, w, h: s.h }, textColor(s)))
  }
  return prims
}

export const endOf = (s: Shape, side: Side): End & { side: Side } => ({ p: port(s.kind, s, side), rect: s, side })

type Find = (a: Anchor) => Shape | undefined

/** Route between any two ends, attached or loose. */
export function pointsBetween(from: ConnectorEnd, to: ConnectorEnd, find: Find): Pt[] | null {
  const a = isAnchor(from) ? find(from) : null, b = isAnchor(to) ? find(to) : null
  if (a === undefined || b === undefined) return null
  if (a && isAnchor(from)) return route(endOf(a, from.side), b && isAnchor(to) ? endOf(b, to.side) : { p: to as Pt })
  if (b && isAnchor(to)) return route(endOf(b, to.side), { p: from as Pt }).reverse()
  const p = from as Pt, q = to as Pt, dx = q.x - p.x, dy = q.y - p.y
  const side: Side = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top'
  return route({ p, side }, { p: q })
}

/**
 * A path found by Untangle, adjusted to where the connector's ends are now: the first and last
 * stretch follow their shapes. Null when that would fold the line back or run it through its own shapes.
 */
export function follow(path: Pt[], from: Pt, to: Pt, a?: Rect, b?: Rect): Pt[] | null {
  const last = path.length - 1, was = path[0], end = path[last]
  const dx = from.x - was.x, dy = from.y - was.y
  if (Math.abs(to.x - end.x - dx) < 0.01 && Math.abs(to.y - end.y - dy) < 0.01) {
    return Math.abs(dx) + Math.abs(dy) < 0.01 ? path : path.map(p => ({ x: p.x + dx, y: p.y + dy }))
  }
  if (last < 2) return null
  const pts = path.map(p => ({ ...p }))
  pts[0] = from; pts[last] = to
  const flat = (p: Pt, q: Pt) => Math.abs(p.x - q.x) >= Math.abs(p.y - q.y)
  if (flat(was, path[1])) pts[1].y = from.y; else pts[1].x = from.x
  if (flat(path[last - 1], end)) pts[last - 1].y = to.y; else pts[last - 1].x = to.x
  const step = (p: Pt, q: Pt) => q.x - p.x + q.y - p.y
  const keeps = (i: number) => { const old = step(path[i], path[i + 1]); return step(pts[i], pts[i + 1]) * Math.sign(old) >= Math.min(Math.abs(old), 12) - 0.01 }
  if (!keeps(0) || !keeps(last - 1)) return null
  const through = (r: Rect | undefined, i: number, j: number) => r && pts.slice(i, j).some((p, k) => {
    const q = pts[i + k + 1]
    return Math.max(p.x, q.x) > r.x + 1 && Math.min(p.x, q.x) < r.x + r.w - 1 && Math.max(p.y, q.y) > r.y + 1 && Math.min(p.y, q.y) < r.y + r.h - 1
  })
  return through(a, 1, last) || through(b, 0, last - 1) ? null : pts
}

const routes = new Map<string, { a?: Shape; b?: Shape; from: ConnectorEnd; to: ConnectorEnd; path?: Pt[]; pts: Pt[] }>()

const tip = (e: ConnectorEnd, s?: Shape): Pt => isAnchor(e) ? port(s!.kind, s!, e.side) : e

export function connectorPoints(c: Connector, find: Find): Pt[] | null {
  const a = isAnchor(c.from) ? find(c.from) : undefined, b = isAnchor(c.to) ? find(c.to) : undefined
  const known = routes.get(c.id)
  if (known && known.a === a && known.b === b && known.from === c.from && known.to === c.to && known.path === c.path) return known.pts
  if ((isAnchor(c.from) && !a) || (isAnchor(c.to) && !b)) return null
  const pts = (c.path && follow(c.path, tip(c.from, a), tip(c.to, b), a, b)) ?? pointsBetween(c.from, c.to, find)
  if (pts) routes.set(c.id, { a, b, from: c.from, to: c.to, path: c.path, pts })
  return pts
}

export function linePrims(pts: Pt[], heads: Connector['heads'], { stroke, strokeStyle }: StrokeProps = LINE_STYLE): Prim[] {
  const ghost = strokeStyle === 'none'
  const prims: Prim[] = [{ t: 'path', d: roundedPath(pts), fill: 'none', stroke, dashed: strokeStyle === 'dashed', ghost }]
  const head = (tail: Pt, tip: Pt) => prims.push({ t: 'path', d: arrowPath(tail, tip), fill: 'none', stroke, ghost })
  if (heads !== 'none') head(pts[pts.length - 2], pts[pts.length - 1])
  if (heads === 'both') head(pts[1], pts[0])
  return prims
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
    { t: 'path', d: shapePath('rect', r), fill: 'bg', stroke: null },
    textPrim(c, labelLayout(c), { x: r.x + 6, y: r.y, w: r.w - 12, h: r.h }, INK),
  ]
}

export function finder(doc: Doc) {
  const byId = new Map(doc.shapes.map(s => [s.id, s]))
  return (a: Anchor) => byId.get(a.shape)
}

/** Everything that ends up in an exported file. */
export function scene(doc: Doc): { prims: Prim[]; bounds: Rect | null } {
  const find = finder(doc)
  const lines: Prim[] = [], labels: Prim[] = [], rects: Rect[] = [...doc.shapes]
  for (const c of doc.connectors) {
    const pts = connectorPoints(c, find)
    if (!pts) continue
    lines.push(...linePrims(pts, c.heads, c))
    labels.push(...labelPrims(c, pts))
    rects.push(...pts.map(p => ({ ...p, w: 0, h: 0 })))
    const r = labelRect(c, pts)
    if (r) rects.push(r)
  }
  const prims = [...doc.shapes.flatMap(s => shapePrims(s)), ...lines, ...labels]
  return { prims: prims.filter(p => p.t === 'text' || !p.ghost), bounds: union(rects) }
}
