import { beforeAll, describe, expect, it } from 'vitest'
import { intersects } from './geometry'
import { setMeasurer } from './text'
import { DEFAULT_SIZE, KINDS, SHAPE_STYLE, SIDES, type Connector, type Doc, type Shape, type ShapeKind, type Side } from './types'
import { countTangled, untangle } from './untangle'

beforeAll(() => setMeasurer(s => s.length * 0.5))

const T = { text: '', fontSize: 14, bold: false, align: 'center' as const, ...SHAPE_STYLE }
const S = (id: string, x: number, y: number, kind: ShapeKind = 'rect', w = DEFAULT_SIZE[kind].w, h = DEFAULT_SIZE[kind].h): Shape =>
  ({ id, kind, x, y, w, h, baseW: w, baseH: h, ...T })
const C = (from: string, fs: Side, to: string, ts: Side, text = ''): Connector =>
  ({ id: `${from}${fs}${to}${ts}`, from: { shape: from, side: fs }, to: { shape: to, side: ts }, heads: 'end', ...T, text })
const apply = (d: Doc, moves: Map<string, { x: number; y: number }>): Doc =>
  ({ ...d, shapes: d.shapes.map(s => ({ ...s, ...moves.get(s.id) })) })

describe('what counts as tangled', () => {
  it('allows a shared start and a shared end', () => {
    expect(countTangled({ shapes: [S('a', 0, 200), S('b', 300, 0), S('c', 300, 200), S('d', 300, 400)], connectors: [C('a', 'right', 'b', 'left'), C('a', 'right', 'c', 'left'), C('a', 'right', 'd', 'left')] })).toBe(0)
    expect(countTangled({ shapes: [S('a', 300, 200), S('b', 0, 0), S('c', 0, 200), S('d', 0, 400)], connectors: [C('b', 'right', 'a', 'left'), C('c', 'right', 'a', 'left'), C('d', 'right', 'a', 'left')] })).toBe(0)
  })
  it('sees a line running along the edge of a shape, or almost touching it', () => {
    const gap = (y: number) => countTangled({ shapes: [S('a', 0, 0), S('m', 300, y), S('b', 600, 0)], connectors: [C('a', 'right', 'b', 'left')] })
    expect([40, 45, -40, -45].map(gap)).toEqual([1, 1, 1, 1])
    expect([60, -60].map(gap)).toEqual([0, 0])
  })
  it('allows a shared start when shapes are a few pixels off level', () => {
    expect(countTangled({ shapes: [S('a', 0, 200), S('b', 300, 0), S('c', 600, 203)], connectors: [C('a', 'right', 'b', 'left'), C('a', 'right', 'c', 'left')] })).toBe(0)
  })
  it('sees crossings, shapes in the way, unrelated overlaps and covered text', () => {
    const four = [S('a', 0, 0), S('b', 0, 200), S('c', 300, 0), S('d', 300, 200)]
    expect(countTangled({ shapes: four, connectors: [C('a', 'right', 'd', 'left'), C('b', 'right', 'c', 'left')] })).toBe(2)
    expect(countTangled({ shapes: [S('a', 0, 0), S('m', 300, 0), S('b', 600, 0)], connectors: [C('a', 'right', 'b', 'left')] })).toBe(1)
    expect(countTangled({ shapes: [S('a', 0, 0), S('b', 700, 0), S('c', 250, -200), S('d', 400, 200)], connectors: [C('a', 'right', 'b', 'left'), C('c', 'bottom', 'd', 'top')] })).toBe(2)
    expect(countTangled({ shapes: [S('a', 0, 0), S('b', 200, 0)], connectors: [C('a', 'right', 'b', 'left', 'much longer than the gap')] })).toBe(1)
  })
})

describe('untangle', () => {
  it("solves the example: Block 3 lines up with Start, nothing else moves", () => {
    const doc: Doc = {
      shapes: [S('start', 82, 261, 'ellipse', 103, 103), S('1', 352, 38), S('2', 576, 102), S('3', 433, 196)],
      connectors: ['1', '2', '3'].map(b => C('start', 'right', b, 'left')),
    }
    const r = untangle(doc)
    expect([r.before, r.after]).toEqual([2, 0])
    expect([...r.moves.keys()]).toEqual(['3'])
    expect(r.moves.get('3')).toEqual({ x: 433, y: 272.5 })
  })
  // Block 1 blocks the way, as drawn, and after an earlier version left it touching the line.
  it.each([[11.5, 143], [11.5, 11.5], [51.5, 11.5], [51.5, 143]])('moves only Block 1, well below the line (from y %d, Block 3 at %d)', (y1, y3) => {
    const doc: Doc = {
      shapes: [S('start', 0, 0, 'ellipse', 103, 103), S('1', 368, y1), S('2', 936, -64), S('3', 1249, y3)],
      connectors: ['1', '2', '3'].map(b => C('start', 'right', b, 'left')),
    }
    const r = untangle(doc)
    expect(r.before).toBeGreaterThan(0)
    expect(r.after).toBe(0)
    expect([...r.moves.keys()]).toEqual(['1'])
    expect(r.moves.get('1')!.x).toBe(368)
    expect(r.moves.get('1')!.y - 51.5).toBeGreaterThanOrEqual(39)
  })
  it('moves shapes off a connector with a loose end', () => {
    const line = { ...C('a', 'right', 'a', 'left'), to: { x: 700, y: 40 } }
    const r = untangle({ shapes: [S('a', 0, 0), S('m', 300, 0), S('b', 300, 300)], connectors: [line, C('m', 'bottom', 'b', 'top')] })
    expect([r.before, r.after]).toEqual([1, 0])
    const free = { ...line, from: { x: 0, y: 40 } }
    expect(untangle({ shapes: [S('m', 300, 0)], connectors: [free] })).toMatchObject({ before: 1, after: 0 })
  })
  it('leaves a clean diagram alone', () => {
    expect(untangle({ shapes: [S('a', 0, 0), S('b', 300, 0)], connectors: [C('a', 'right', 'b', 'left')] })).toEqual({ moves: new Map(), before: 0, after: 0 })
    expect(untangle({ shapes: [], connectors: [] }).before).toBe(0)
  })
  it('swaps two crossed targets', () => {
    const doc: Doc = { shapes: [S('a', 0, 0), S('b', 0, 200), S('c', 300, 0), S('d', 300, 200)], connectors: [C('a', 'right', 'd', 'left'), C('b', 'right', 'c', 'left')] }
    const r = untangle(doc)
    expect(r.after).toBe(0)
    expect(countTangled(apply(doc, r.moves))).toBe(0)
  })
  it('moves a shape out of the way of a line', () => {
    const r = untangle({ shapes: [S('a', 0, 0), S('m', 300, 0), S('b', 600, 0)], connectors: [C('a', 'right', 'b', 'left')] })
    expect(r.after).toBe(0)
    expect(r.moves.size).toBe(1)
  })
  it('moves only selected shapes', () => {
    const doc: Doc = { shapes: [S('a', 0, 0), S('b', 0, 200), S('c', 300, 0), S('d', 300, 200)], connectors: [C('a', 'right', 'd', 'left'), C('b', 'right', 'c', 'left')] }
    const r = untangle(doc, new Set(['a', 'b']))
    expect(r.after).toBe(0)
    expect([...r.moves.keys()].every(id => id === 'a' || id === 'b')).toBe(true)
  })
})

/** Random diagrams on a loose grid, with a tree of connectors plus a few extra ones. */
export function random(seed: number, n: number, extra: number): Doc {
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const cells = Array.from({ length: n * 2 }, (_, i) => i).sort(() => rnd() - 0.5)
  const cols = Math.ceil(Math.sqrt(n * 2))
  const shapes = Array.from({ length: n }, (_, i) => {
    const kind = KINDS[Math.floor(rnd() * 4)]
    return S(`s${i}`, (cells[i] % cols) * 260 + Math.round(rnd() * 40), Math.floor(cells[i] / cols) * 190 + Math.round(rnd() * 40), kind)
  })
  const connectors: Connector[] = []
  for (let i = 1; i < n + extra; i++) {
    const b = i < n ? i : Math.floor(rnd() * n), a = i < n ? Math.floor(rnd() * i) : Math.floor(rnd() * n)
    if (a === b) continue
    const [A, B] = [shapes[a], shapes[b]], dx = B.x - A.x, dy = B.y - A.y
    const across = Math.abs(dx) > Math.abs(dy)
    const fs: Side = rnd() < 0.15 ? SIDES[Math.floor(rnd() * 4)] : across ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top'
    const ts: Side = across ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom'
    connectors.push({ ...C(`s${a}`, fs, `s${b}`, ts, rnd() < 0.3 ? 'Yes' : ''), id: `c${i}` })
  }
  return { shapes, connectors }
}

/** A tidy left-to-right flow in which a few shapes were dragged somewhere else. */
export function disturbed(seed: number, levels: number, strays: number): Doc {
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const shapes: Shape[] = [], connectors: Connector[] = []
  let row = 0
  const grow = (level: number): number => {
    const id = `s${shapes.length}`, kids = level === levels ? 0 : 1 + Math.floor(rnd() * 2.6)
    const s = S(id, level * 280, 0, kids > 1 ? 'diamond' : 'rect')
    shapes.push(s)
    const ys = Array.from({ length: kids }, () => {
      const child = shapes.length, y = grow(level + 1)
      connectors.push(C(id, 'right', `s${child}`, 'left', kids > 1 && rnd() < 0.5 ? 'Yes' : ''))
      return y
    })
    const y = ys.length ? (ys[0] + ys.at(-1)!) / 2 : row++ * 160
    s.y = y - s.h / 2
    return y
  }
  grow(0)
  for (let k = 0; k < strays; k++) {
    const s = shapes[1 + Math.floor(rnd() * (shapes.length - 1))]
    s.x += (rnd() - 0.5) * 300; s.y += (rnd() - 0.5) * 700
  }
  return { shapes, connectors }
}

describe('realistic diagrams', () => {
  it('fixes nearly all tangles in flows with a few misplaced shapes', () => {
    let before = 0, after = 0
    for (let seed = 1; seed <= 15; seed++) {
      const r = untangle(disturbed(seed * 104729, 3, 2))
      before += r.before; after += r.after
    }
    expect(before).toBeGreaterThan(20)
    expect(after).toBeLessThanOrEqual(before * 0.05)
  }, 60000)
})

describe('random diagrams', () => {
  it.each([[6, 1], [10, 2], [16, 3]])('never get worse with %i shapes', (n, extra) => {
        for (let seed = 1; seed <= 4; seed++) {
      const doc = random(seed * 7919, n, extra)
      const r = untangle(doc)
      const next = apply(doc, r.moves)
      expect(countTangled(doc)).toBe(r.before)
      expect(countTangled(next)).toBe(r.after)
      expect(r.after).toBeLessThanOrEqual(r.before)
      if (r.after === r.before) expect(r.moves.size).toBe(0)
      for (const a of next.shapes) for (const b of next.shapes) if (a.id < b.id) expect(intersects(a, b)).toBe(false)
    }
  }, 60000)
})
