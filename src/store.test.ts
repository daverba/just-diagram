import { beforeEach, describe, expect, it } from 'vitest'
import { intersects } from './model/geometry'
import { setMeasurer } from './model/text'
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
    const draw = () => st.setMode({ type: 'connecting', from, at: { x: 0, y: 0 }, target: null })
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

describe('copy and paste', () => {
  it('copies connectors between copied shapes with new ids', () => {
    link(); st.selectAll(); st.copy(); st.paste()
    expect(shapes()).toHaveLength(4)
    expect(lines()[1].from.shape).toBe(shapes()[2].id)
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
  expect([[0, 0], [2, 0], [3, 2], [1, 1]].map(([b, a]) => st.untangleMessage(b, a)).map(t => [t.kind, t.text])).toEqual([
    ['info', 'All connectors are already clear.'],
    ['success', '2 connectors untangled.'],
    ['warning', '1 connector untangled, 2 still tangled.'],
    ['error', '1 connector still tangled. Nothing was moved.'],
  ])
})
