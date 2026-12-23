import { expect, it } from 'vitest'
import { snap } from './snap'

const other = { x: 300, y: 100, w: 160, h: 80 }

it('lines up centres of differently sized shapes', () => {
  const r = snap({ x: 0, y: 83, w: 120, h: 120 }, [other], 6)
  expect([r.dx, r.dy]).toEqual([0, -3])
  expect(r.guides).toEqual([{ x1: 0, x2: 460, y1: 140, y2: 140 }])
})
it('lines up edges', () => expect(snap({ x: 304, y: 400, w: 50, h: 50 }, [other], 6).dx).toBe(-4))
it('snaps both directions at once', () => {
  const r = snap({ x: 298, y: 103, w: 160, h: 80 }, [other], 6)
  expect([r.dx, r.dy]).toEqual([2, -3])
})
it('leaves distant shapes alone', () =>
  expect(snap({ x: 0, y: 400, w: 50, h: 50 }, [other], 6)).toEqual({ dx: 0, dy: 0, guides: [] }))
