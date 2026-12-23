import { beforeEach, describe, expect, it } from 'vitest'
import { INK, isHex, outlineFor, PALETTE, textOn } from './model/color'
import { skipStep } from './model/examples'
import { scene } from './model/scene'
import { intersects } from './model/geometry'
import { setMeasurer } from './model/text'
import { shapeOf } from './model/types'
import * as st from './store'

const get = st.useStore.getState
const shapes = () => get().doc.shapes
const lines = () => get().doc.connectors

beforeEach(() => {
  setMeasurer(s => s.length * 0.5)
  st.useStore.setState({ doc: { shapes: [], connectors: [] }, past: [], future: [], gesture: null, selection: [], editing: null, mode: { type: 'idle' }, view: { x: 0, y: 0, z: 1 } })
  st.addShape('rect', { x: 0, y: 0 })
  st.addShape('diamond', { x: 400, y: 0 })
})

const link = () => st.connect({ shape: shapes()[0].id, side: 'right' }, { shape: shapes()[1].id, side: 'left' })

it('adds shapes in view without covering existing ones', () => {
  st.setCanvas({ getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }) } as Element)
  st.useStore.setState({ doc: { shapes: [], connectors: [] } })
  for (let i = 0; i < 6; i++) st.addShapeInView('rect')
  const all = shapes()
  expect([all[0].x + 80, all[0].y + 40]).toEqual([400, 300])
  for (const a of all) for (const b of all) if (a !== b) expect(intersects(a, b)).toBe(false)
  // A full screen still never puts one exactly on top of another.
  for (let i = 0; i < 40; i++) st.addShapeInView('rect')
  expect(new Set(shapes().map(s => `${s.x},${s.y}`)).size).toBe(46)
})

describe('history', () => {
  it('undoes and redoes', () => {
    st.undo(); expect(shapes()).toHaveLength(1)
    st.redo(); expect(shapes()).toHaveLength(2)
  })
  it('records a whole drag as one step', () => {
    const { id } = shapes()[0]
    st.beginGesture(true)
    for (let x = 0; x < 50; x++) st.patchShapes(new Map([[id, { x }]]))
    st.endGesture()
    expect(get().past).toHaveLength(3)
    st.undo(); expect(shapes()[0].x).toBe(-80)
  })
  it('records typing plus styling in one edit as one step', () => {
    const { id } = shapes()[0]
    st.startEditing(id)
    st.patchText([id], { text: 'Hi ' }); st.patchText([id], { bold: true })
    st.stopEditing()
    expect(shapes()[0]).toMatchObject({ text: 'Hi', bold: true })
    st.undo(); expect(shapes()[0]).toMatchObject({ text: '', bold: false })
  })
  it('adds nothing for a click or an edit without changes', () => {
    st.beginGesture(); st.endGesture()
    st.startEditing(shapes()[0].id); st.stopEditing()
    expect(get().past).toHaveLength(2)
  })
})

describe('connectors', () => {
  it('are removed with their shape', () => {
    link(); st.select([shapes()[0].id]); st.removeSelection()
    expect(lines()).toHaveLength(0)
    st.undo(); expect(lines()).toHaveLength(1)
  })
  it('show the circle for the hovered edge only', () => {
    const [a] = shapes()
    expect(st.hoverPort({ x: 85, y: 0 }, null)).toEqual({ shape: a.id, side: 'right' })
    expect(st.hoverPort({ x: 0, y: -45 }, null)).toEqual({ shape: a.id, side: 'top' })
    expect(st.hoverPort({ x: 0, y: 0 }, null)).toBeNull()
    expect(st.hoverPort({ x: 200, y: 0 }, null)).toBeNull()
  })
  it('connect on a target, open the picker on empty canvas, cancel on their own shape', () => {
    const from = { shape: shapes()[0].id, side: 'right' as const }
    const draw = () => st.setMode({ type: 'connecting', fixed: from, at: { x: 0, y: 0 }, target: null })
    draw(); st.dropConnector({ x: 290, y: 0 })
    expect(lines()[0].to).toEqual({ shape: shapes()[1].id, side: 'left' })
    draw(); st.dropConnector({ x: 0, y: 0 })
    expect(get().mode.type).toBe('idle')
    draw(); st.dropConnector({ x: 200, y: 300 })
    expect(get().mode.type).toBe('picking')
    st.connectToNew('ellipse')
    expect(shapes()).toHaveLength(3)
    expect(lines()).toHaveLength(2)
    st.undo()
    expect([shapes().length, lines().length]).toEqual([2, 1])
  })
})

it('growing with text keeps the centre in place', () => {
  st.patchText([shapes()[0].id], { text: 'many words here '.repeat(20) })
  const s = shapes()[0]
  expect(s.h).toBeGreaterThan(80)
  expect([s.x + s.w / 2, s.y + s.h / 2]).toEqual([0, 0])
})

describe('connector ends', () => {
  const pull = (end: 'from' | 'to', at: { x: number; y: number }) => {
    const c = lines()[0]
    st.setMode({ type: 'connecting', fixed: end === 'to' ? c.from : c.to, edit: { id: c.id, end }, at, target: null })
    st.dropConnector(at)
  }
  it('move to another shape, keeping everything else, as one undo step', () => {
    st.addShape('rect', { x: 0, y: 400 }); link(); st.setHeads([lines()[0].id], 'both')
    const { id, from } = lines()[0]
    pull('to', { x: 0, y: 345 })
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toMatchObject({ id, from, heads: 'both', to: { shape: shapes()[2].id, side: 'top' } })
    st.undo(); expect(shapeOf(lines()[0].to)).toBe(shapes()[1].id)
    pull('from', { x: 0, y: 345 })
    expect(shapeOf(lines()[0].from)).toBe(shapes()[2].id)
  })
  it('stay loose when asked, then move freely and attach again', () => {
    link(); pull('to', { x: 200, y: 300 })
    expect(get().mode.type).toBe('picking')
    st.leaveLoose()
    expect(lines()[0].to).toEqual({ x: 200, y: 300 })
    pull('to', { x: 250, y: 310 })
    expect(get().mode.type).toBe('idle')
    expect(lines()[0].to).toEqual({ x: 250, y: 310 })
    expect(st.parseDoc(JSON.stringify(get().doc))).toEqual(get().doc)
    pull('to', { x: 290, y: 0 })
    expect(shapeOf(lines()[0].to)).toBe(shapes()[1].id)
  })
  it('can both be loose, and move, copy and survive deleting shapes', () => {
    link(); pull('to', { x: 200, y: 300 }); st.leaveLoose(); pull('from', { x: -200, y: 300 }); st.leaveLoose()
    st.select(shapes().map(s => s.id)); st.removeSelection()
    expect(lines()).toHaveLength(1)
    st.select([lines()[0].id]); st.nudge(10, 0); st.duplicate()
    expect(lines().map(c => c.to)).toEqual([{ x: 210, y: 300 }, { x: 234, y: 324 }])
  })
  it('create a connected shape from the picker', () => {
    link(); pull('from', { x: 0, y: 400 }); st.connectToNew('rect')
    expect([shapes().length, lines().length]).toEqual([3, 1])
    expect(shapeOf(lines()[0].from)).toBe(shapes()[2].id)
  })
})

describe('dragging out copies', () => {
  const dragCopy = (ids: string[], linked: boolean) => {
    st.beginGesture(true)
    const copies = st.startCopying(get().doc, ids)!
    copies.place(10, 5, linked); copies.place(0, 200, linked)
    st.endGesture()
  }
  it('leaves the original and its connectors alone', () => {
    link(); const before = get().doc
    dragCopy([shapes()[1].id], false)
    expect(shapes().slice(0, 2)).toEqual(before.shapes)
    expect(shapes()[2]).toMatchObject({ kind: 'diamond', x: shapes()[1].x, y: shapes()[1].y + 200 })
    expect(lines()).toHaveLength(1)
    expect(get().selection).toEqual([shapes()[2].id])
    st.undo(); expect(get().doc).toEqual(before)
  })
  it('keeps the connections when asked, in either direction', () => {
    link(); st.restyle(null, () => ({ stroke: '#e05634' }))
    dragCopy([shapes()[1].id], true)
    expect(lines()[1]).toMatchObject({ from: lines()[0].from, to: { shape: shapes()[2].id, side: 'left' }, stroke: '#e05634' })
    dragCopy([shapes()[0].id], true)
    // The first shape has two connectors by now, and its copy gets both.
    expect(lines().slice(2).map(c => [shapeOf(c.from), shapeOf(c.to)])).toEqual([[shapes()[3].id, shapes()[1].id], [shapes()[3].id, shapes()[2].id]])
  })
  it('copies connectors inside a group once', () => {
    link(); dragCopy(shapes().map(s => s.id), true)
    expect([shapes().length, lines().length]).toEqual([4, 2])
    expect(new Set([...shapes(), ...lines()].map(i => i.id)).size).toBe(6)
  })
})

describe('a new shape from the picker', () => {
  const drop = (side: 'top' | 'right' | 'bottom' | 'left', at: { x: number; y: number }) => {
    st.setMode({ type: 'connecting', fixed: { shape: shapes()[0].id, side }, at, target: null })
    st.dropConnector(at); st.connectToNew('rect')
    return shapes().at(-1)!
  }
  it('is entered from the left, wherever it was dropped', () => {
    for (const [side, at] of [['right', { x: 200, y: 300 }], ['bottom', { x: 0, y: 250 }], ['top', { x: 0, y: -250 }]] as const) {
      const s = drop(side, at)
      expect(lines().at(-1)!.to).toEqual({ shape: s.id, side: 'left' })
      expect([s.x, s.y + s.h / 2]).toEqual([at.x, at.y])
    }
  })
  it('never covers the shape it is connected to', () => {
    for (const [side, at] of [['left', { x: -130, y: 0 }], ['bottom', { x: 0, y: 80 }], ['top', { x: 0, y: -80 }]] as const) {
      const s = drop(side, at)
      expect(lines().at(-1)!.to).toMatchObject({ side: 'left' })
      expect(intersects(s, shapes()[0])).toBe(false)
      st.undo()
    }
  })
})

it('brings shapes to the front and back', () => {
  const [a, b] = shapes().map(s => s.id)
  st.select([a]); st.restack('front'); expect(shapes().map(s => s.id)).toEqual([b, a])
  st.restack('front'); expect(get().past).toHaveLength(3)
  st.restack('back'); expect(shapes().map(s => s.id)).toEqual([a, b])
})

it('pastes centred on a point', () => {
  st.select([shapes()[0].id]); st.copy(); st.paste({ x: 1000, y: 500 })
  expect([shapes()[2].x + 80, shapes()[2].y + 40]).toEqual([1000, 500])
})

describe('colours', () => {
  it('give a filled shape a darker outline of the same hue', () => {
    expect(outlineFor('#ffffff')).toBe(INK)
    expect(outlineFor('#1e1e1e')).toBe(INK)
    for (const [, hex] of PALETTE) {
      const o = outlineFor(hex)
      expect(isHex(o)).toBe(true)
      expect(parseInt(o.slice(1, 3), 16)).toBeLessThanOrEqual(parseInt(hex.slice(1, 3), 16))
    }
  })
  it('switch text to white on dark fills', () => {
    expect(['#1e1e1e', '#757575', '#7f52f6'].map(textOn)).toEqual(['#ffffff', '#ffffff', '#ffffff'])
    expect(['#ffffff', '#f7cb5d', '#83d27f', '#c9e4fc'].map(textOn)).toEqual([INK, INK, INK, INK])
  })
  it('are applied to the selection and undone in one step', () => {
    link(); st.selectAll()
    st.restyle(() => ({ fill: '#e05634' }), () => ({ strokeStyle: 'dashed' }))
    expect(shapes().map(s => s.fill)).toEqual(['#e05634', '#e05634'])
    expect(lines()[0].strokeStyle).toBe('dashed')
    st.undo(); expect(shapes()[0].fill).toBe('#ffffff')
  })
  it('get defaults in diagrams saved earlier, and reject anything that is not a colour', () => {
    const { fill, fillMode, stroke, strokeStyle, ...old } = shapes()[0]
    expect(st.parseDoc(JSON.stringify({ shapes: [old], connectors: [] }))!.shapes[0]).toMatchObject({ fill, fillMode, stroke, strokeStyle })
    expect(st.parseDoc(JSON.stringify({ shapes: [{ ...old, fill: '"/><script>' }], connectors: [] }))!.shapes).toEqual([])
  })
  it('leave invisible lines and outlines out of exports', () => {
    link(); st.select([lines()[0].id]); st.restyle(null, () => ({ strokeStyle: 'none' }))
    expect(scene(get().doc).prims).toHaveLength(2)
  })
})

describe('copy and paste', () => {
  it('copies connectors between copied shapes with new ids', () => {
    link(); st.selectAll(); st.copy(); st.paste()
    expect(shapes()).toHaveLength(4)
    expect(shapeOf(lines()[1].from)).toBe(shapes()[2].id)
    expect(new Set(shapes().map(s => s.id)).size).toBe(4)
  })
})

describe('saved data', () => {
  it('round-trips', () => { link(); expect(st.parseDoc(JSON.stringify(get().doc))).toEqual(get().doc) })
  it('survives garbage', () => {
    expect(st.parseDoc('{oops')).toBeNull()
    expect(st.parseDoc('{"shapes":[null,{"id":"x"}],"connectors":[{"id":"c","from":{"shape":"gone"}}]}')).toEqual({ shapes: [], connectors: [] })
  })
})

it('describes the result of untangling', () => {
  expect([[0, 0, 0], [0, 0, 1], [2, 0, 2], [3, 2, 1], [1, 1, 0]].map(([b, a, n]) => st.untangleMessage(b, a, n)).map(t => [t.kind, t.text])).toEqual([
    ['info', 'All connectors are already clear.'],
    ['success', '1 connector took a simpler path.'],
    ['success', '2 connectors untangled.'],
    ['warning', '1 connector untangled, 2 still tangled.'],
    ['error', '1 connector still tangled. There is no clear way around.'],
  ])
})

describe('untangled paths', () => {
  const line = () => st.useStore.getState().doc.connectors[2]
  const untangled = async () => {
    st.useStore.setState({ doc: skipStep(), past: [], future: [], selection: [] })
    await st.untangleDiagram()
  }
  it('are one undo step, move no shapes, and survive saving', async () => {
    await untangled()
    const { doc, past, toast } = st.useStore.getState()
    expect(line().path!.length).toBeGreaterThan(3)
    expect(doc.shapes).toEqual(skipStep().shapes)
    expect([past.length, toast?.kind]).toEqual([1, 'success'])
    expect(st.parseDoc(JSON.stringify(doc))!.connectors).toEqual(doc.connectors)
    st.undo()
    expect(line().path).toBeUndefined()
  })
  it('are dropped when an end is attached elsewhere, or when saved ones are broken', async () => {
    await untangled()
    const raw = { ...st.useStore.getState().doc, connectors: [{ ...line(), path: [{ x: 1 }, null] }] }
    expect(st.parseDoc(JSON.stringify(raw))!.connectors.map(c => c.path)).toEqual([undefined])
    st.setMode({ type: 'connecting', fixed: line().from, edit: { id: line().id, end: 'to' }, at: { x: 0, y: 0 }, target: null })
    st.dropConnector({ x: 900, y: 500 })
    st.leaveLoose()
    expect(line().path).toBeUndefined()
  })
})
