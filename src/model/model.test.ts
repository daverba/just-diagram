import { beforeAll, describe, expect, it } from 'vitest'
import { heightFor, innerWidth, port, shapePath, widthFor } from './geometry'
import { arrivalSide, labelPoint, route, type End } from './route'
import { fit, setMeasurer, shapeLayout, wrap } from './text'
import { DEFAULT_SIZE, KINDS, SHAPE_STYLE, SIDES, type Pt, type Rect, type Shape, type ShapeKind, type Side } from './types'

// Every character is half an em wide.
beforeAll(() => setMeasurer(s => s.length * 0.5))
const width = (s: string) => s.length

const shape = (kind: ShapeKind, over: Partial<Shape> = {}): Shape => {
  const { w, h } = DEFAULT_SIZE[kind]
  return { id: 'a', kind, x: 0, y: 0, w, h, baseW: w, baseH: h, text: '', fontSize: 16, bold: false, align: 'center', ...SHAPE_STYLE, ...over }
}

describe('wrap', () => {
  it('breaks at spaces', () => expect(wrap('one two three', 7, width)).toEqual(['one two', 'three']))
  it('keeps manual line breaks, including blank lines', () => expect(wrap('a\n\nb\n', 9, width)).toEqual(['a', '', 'b', '']))
  it('splits words longer than a line', () => expect(wrap('go abcdefgh', 3, width)).toEqual(['go', 'abc', 'def', 'gh']))
  it('breaks after hyphens', () => expect(wrap('well-known', 6, width)).toEqual(['well-', 'known']))
  it('never exceeds the width', () => {
    for (const max of [1, 2, 5, 11]) {
      for (const l of wrap('Чи увійшов користувач? supercalifragilistic - -- 日本語テキスト', max, width)) expect(l.length).toBeLessThanOrEqual(max)
    }
  })
})

describe('fit', () => {
  const long = 'The quick brown fox jumps over the lazy dog and keeps running '.repeat(4)

  it.each(KINDS)('grows a %s until its text is inside the outline', kind => {
    const s = fit(shape(kind, { text: long }))
    const lay = shapeLayout(s)
    expect(s.h).toBeGreaterThan(DEFAULT_SIZE[kind].h)
    expect(lay.w).toBeLessThanOrEqual(innerWidth(kind, s.w))
    expect(heightFor(kind, lay.h)).toBeLessThanOrEqual(s.h + 1e-6)
    // The corners of the text box satisfy the outline's equation.
    const u = innerWidth(kind, s.w) / s.w, v = lay.h / s.h
    if (kind === 'ellipse') expect(u * u + v * v).toBeLessThanOrEqual(1)
    if (kind === 'diamond') expect(u + v).toBeLessThanOrEqual(1)
  })
  it('returns to the chosen height when text is removed', () => {
    expect(fit({ ...fit(shape('rect', { text: long })), text: '' }).h).toBe(80)
  })
  it.each(KINDS)('widens a %s that is narrower than one character', kind => {
    const s = fit(shape(kind, { text: 'W', fontSize: 64, w: 48, baseW: 48 }))
    expect(innerWidth(kind, s.w)).toBeGreaterThanOrEqual(32)
  })
  it.each(KINDS)('widens a %s just enough to keep a long word whole', kind => {
    const s = fit(shape(kind, { text: 'an Authentication-step', fontSize: 20 }))
    expect(shapeLayout(s).lines).toContain('Authentication-')
    expect(s.w).toBeGreaterThan(DEFAULT_SIZE[kind].w)
    expect(fit({ ...s, text: 'ok' }).w).toBe(DEFAULT_SIZE[kind].w)
  })
  it('stops widening at the limit and splits the word instead', () => {
    const s = fit(shape('rect', { text: 'https://example.com/' + 'x'.repeat(200) }))
    expect(s.w).toBe(320)
    expect(shapeLayout(s).lines.length).toBeGreaterThan(1)
    expect(fit(shape('rect', { text: 'x'.repeat(200), w: 500, baseW: 500 })).w).toBe(500)
  })
  it.each(KINDS)('widthFor inverts innerWidth for %s', kind => {
    for (const w of [10, 40, 83, 84, 85, 200]) expect(innerWidth(kind, widthFor(kind, w))).toBeCloseTo(w)
  })
})

it('puts the connection points of a diamond on its rounded tips', () => {
  const r = { x: 0, y: 0, w: 180, h: 120 }
  // The right tip is the curve "L start Q corner end"; its middle is where the outline is.
  const [sx, , qx, , ex] = shapePath('diamond', r).split('L')[1].match(/[\d.]+/g)!.map(Number)
  expect(port('diamond', r, 'right').x).toBeCloseTo((sx + 2 * qx + ex) / 4, 1)
  expect(port('diamond', r, 'right').y).toBe(60)
})

describe('route', () => {
  const end = (r: Rect, side: Side): End & { side: Side } => ({ p: port('rect', r, side), rect: r, side })
  const enters = (pts: Pt[], r: Rect) => pts.slice(1).some((b, i) => {
    const a = pts[i]
    return Math.max(a.x, b.x) > r.x + 1 && Math.min(a.x, b.x) < r.x + r.w - 1 && Math.max(a.y, b.y) > r.y + 1 && Math.min(a.y, b.y) < r.y + r.h - 1
  })
  const A: Rect = { x: 0, y: 0, w: 160, h: 80 }

  it('is straight between aligned shapes', () => {
    expect(route(end(A, 'right'), end({ ...A, x: 300 }, 'left'))).toEqual([{ x: 160, y: 40 }, { x: 300, y: 40 }])
  })
  it('turns halfway between offset shapes', () => {
    expect(route(end(A, 'right'), end({ ...A, x: 300, y: 200 }, 'left')).map(p => p.x)).toEqual([160, 230, 230, 300])
  })
  it('uses right angles, leaves outwards and avoids both shapes, for every side and position', () => {
    for (const [x, y] of [[300, 0], [300, 200], [0, 200], [-300, 30], [-250, -180], [40, -140], [180, 10], [60, 100]]) {
      const B = { x, y, w: 120, h: 80 }
      for (const s of SIDES) for (const t of SIDES) {
        const pts = route(end(A, s), end(B, t))
        const label = `${s}->${t} at ${x},${y}`
        expect(enters(pts, A) || enters(pts, B), label).toBe(false)
        for (let i = 1; i < pts.length; i++) expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y || pts.length === 2, label).toBe(true)
        expect(pts[0], label).toEqual(end(A, s).p)
        expect(pts.at(-1), label).toEqual(end(B, t).p)
      }
    }
  })
  it('still connects overlapping shapes', () => {
    for (const s of SIDES) for (const t of SIDES) expect(route(end(A, s), end({ ...A, x: 50, y: 30 }, t)).length).toBeGreaterThan(1)
  })
  it('loops around a single shape', () => {
    expect(enters(route(end(A, 'right'), end(A, 'top')), A)).toBe(false)
  })
  it('knows which side a loose end arrives at', () => {
    expect(arrivalSide(route(end(A, 'right'), { p: { x: 400, y: 40 } }))).toBe('left')
    expect(arrivalSide(route(end(A, 'bottom'), { p: { x: 80, y: 300 } }))).toBe('top')
  })
  it('puts labels on the longest stretch, or the central one of equals', () => {
    expect(labelPoint([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 30 }])).toEqual({ x: 10, y: 15 })
    expect(labelPoint([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 }])).toEqual({ x: 10, y: 5 })
  })
})
