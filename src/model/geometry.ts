import type { Pt, Rect, ShapeKind, Side } from './types'

export const NORMAL: Record<Side, Pt> = {
  top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 },
}
export const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

const n = (v: number) => Math.round(v * 100) / 100

/** Horizontal slant of the parallelogram. Depends on width only, so text fitting stays closed-form. */
export const skew = (w: number) => Math.min(w * 0.2, 32)

export function shapePath(kind: ShapeKind, { x, y, w, h }: Rect): string {
  const r = x + w, b = y + h, cx = x + w / 2, cy = y + h / 2
  switch (kind) {
    case 'rect':
      return `M${n(x)} ${n(y)}H${n(r)}V${n(b)}H${n(x)}Z`
    case 'ellipse':
      return `M${n(x)} ${n(cy)}A${n(w / 2)} ${n(h / 2)} 0 1 1 ${n(r)} ${n(cy)}A${n(w / 2)} ${n(h / 2)} 0 1 1 ${n(x)} ${n(cy)}Z`
    case 'diamond':
      return `M${n(cx)} ${n(y)}L${n(r)} ${n(cy)}L${n(cx)} ${n(b)}L${n(x)} ${n(cy)}Z`
    case 'parallelogram': {
      const s = skew(w)
      return `M${n(x + s)} ${n(y)}H${n(r)}L${n(r - s)} ${n(b)}H${n(x)}Z`
    }
  }
}

/** The point on the shape's outline where a connector attaches. */
export function port(kind: ShapeKind, { x, y, w, h }: Rect, side: Side): Pt {
  const inset = kind === 'parallelogram' ? skew(w) / 2 : 0
  switch (side) {
    case 'top': return { x: x + w / 2, y }
    case 'bottom': return { x: x + w / 2, y: y + h }
    case 'left': return { x: x + inset, y: y + h / 2 }
    case 'right': return { x: x + w - inset, y: y + h / 2 }
  }
}

/* Text lives in a centred box that is fully inside each shape's outline. */

export function innerWidth(kind: ShapeKind, w: number): number {
  switch (kind) {
    case 'rect': return w - 24
    case 'ellipse': return w * Math.SQRT1_2 - 8
    case 'diamond': return w * 0.6 - 4
    case 'parallelogram': return w - 2 * skew(w) - 12
  }
}

/** Smallest shape width whose text box is at least `inner` wide. */
export function widthFor(kind: ShapeKind, inner: number): number {
  switch (kind) {
    case 'rect': return inner + 24
    case 'ellipse': return (inner + 8) * Math.SQRT2
    case 'diamond': return (inner + 4) / 0.6
    case 'parallelogram': {
      const w = (inner + 12) / 0.6
      return w <= 160 ? w : inner + 76
    }
  }
}

/** Smallest shape height whose text box is at least `textH` tall. */
export function heightFor(kind: ShapeKind, textH: number): number {
  switch (kind) {
    case 'rect':
    case 'parallelogram': return textH + 16
    case 'ellipse': return (textH + 8) * Math.SQRT2
    case 'diamond': return (textH + 4) / 0.4
  }
}

export const contains = (r: Rect, p: Pt, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad

export const intersects = (a: Rect, b: Rect) =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

export function union(rects: Rect[]): Rect | null {
  if (!rects.length) return null
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y))
  return {
    x, y,
    w: Math.max(...rects.map(r => r.x + r.w)) - x,
    h: Math.max(...rects.map(r => r.y + r.h)) - y,
  }
}
