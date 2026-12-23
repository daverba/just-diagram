import { DEFAULT_SIZE, LINE_STYLE, SHAPE_STYLE, type Connector, type Doc, type Shape, type ShapeKind, type Side } from './types'

/* Diagrams that Untangle has to handle well, used by its tests. */

const T = { text: '', fontSize: 16, bold: false, align: 'center' as const }

/** A shape by its centre. */
const S = (id: string, cx: number, cy: number, kind: ShapeKind = 'rect', w = DEFAULT_SIZE[kind].w, h = DEFAULT_SIZE[kind].h): Shape =>
  ({ id, kind, x: cx - w / 2, y: cy - h / 2, w, h, baseW: w, baseH: h, ...T, ...SHAPE_STYLE, text: id })
const C = (from: string, fs: Side, to: string, ts: Side, stroke = LINE_STYLE.stroke): Connector =>
  ({ id: `${from} ${fs} > ${to} ${ts}`, from: { shape: from, side: fs }, to: { shape: to, side: ts }, heads: 'end', ...T, ...LINE_STYLE, stroke })

const YES = '#83d27f', NO = '#e05634'

/** Three steps in a row, the middle one optional. */
export const skipStep = (): Doc => ({
  shapes: [S('ask', 122, 121, 'diamond'), S('step', 408, 121), S('next', 692, 121)],
  connectors: [C('ask', 'right', 'step', 'left'), C('step', 'right', 'next', 'left'), C('ask', 'bottom', 'next', 'left')],
})

/** A request flow with two loops back and two crossings. */
export const requestFlow = (): Doc => ({
  shapes: [
    S('start', 121, 203, 'ellipse', 142, 121), S('q1', 385, 204, 'diamond'), S('work1', 727, 463),
    S('q2', 1036, 334, 'diamond', 180, 175), S('q3', 1352, 205, 'diamond'), S('end', 1292, 384, 'ellipse'),
    S('work2', 1652, 205), S('q4', 1923, 206, 'diamond', 180, 175), S('input', 1500, 463, 'parallelogram', 196, 80),
    S('q5', 1786, 463, 'diamond'), S('q6', 2179, 416, 'diamond'), S('more1', 2460, 416), S('more2', 2460, 560),
  ],
  connectors: [
    C('start', 'right', 'q1', 'left'), C('q1', 'right', 'work1', 'left', YES), C('q1', 'bottom', 'q3', 'left', NO),
    C('work1', 'right', 'q2', 'left'), C('q2', 'right', 'q3', 'left', YES), C('q2', 'bottom', 'input', 'left', NO),
    C('q3', 'right', 'work2', 'left', YES), C('q3', 'bottom', 'end', 'left', NO), C('work2', 'right', 'q4', 'left'),
    C('q4', 'right', 'q6', 'left', YES), C('q4', 'bottom', 'input', 'left', NO), C('input', 'right', 'q5', 'left'),
    C('q5', 'right', 'work2', 'left', YES), C('q5', 'bottom', 'work1', 'left', NO),
    C('q6', 'right', 'more1', 'left', YES), C('q6', 'bottom', 'more2', 'left', NO),
  ],
})
