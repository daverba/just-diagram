import { INK, WHITE } from './color'

export type ShapeKind = 'rect' | 'ellipse' | 'diamond' | 'parallelogram'
export type Side = 'top' | 'right' | 'bottom' | 'left'
export type Align = 'left' | 'center' | 'right'
export type Heads = 'none' | 'end' | 'both'

export type FillMode = 'solid' | 'transparent' | 'none'
export type StrokeStyle = 'solid' | 'dashed' | 'none'

export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export interface TextProps {
  text: string
  fontSize: number
  bold: boolean
  align: Align
}

export interface StrokeProps { stroke: string; strokeStyle: StrokeStyle }
export interface FillProps { fill: string; fillMode: FillMode }

export interface Shape extends Rect, TextProps, StrokeProps, FillProps {
  id: string
  kind: ShapeKind
  /** Size the user chose. `w` and `h` can be larger when the text needs more room. */
  baseW: number
  baseH: number
}

export interface Anchor { shape: string; side: Side }

/** A connector's end: attached to a shape, or loose at a point. */
export type ConnectorEnd = Anchor | Pt
export const isAnchor = (e: ConnectorEnd): e is Anchor => 'shape' in e
/** The shape an end is attached to, if any. */
export const shapeOf = (e: ConnectorEnd) => isAnchor(e) ? e.shape : null

export interface Connector extends TextProps, StrokeProps {
  id: string
  from: ConnectorEnd
  to: ConnectorEnd
  heads: Heads
  /** A path found by Untangle, ends included. Without it, or when it no longer fits, the line takes the simplest path. */
  path?: Pt[]
}

export interface Doc { shapes: Shape[]; connectors: Connector[] }

export const LINE_STYLE: StrokeProps = { stroke: INK, strokeStyle: 'solid' }
export const SHAPE_STYLE: StrokeProps & FillProps = { ...LINE_STYLE, fill: WHITE, fillMode: 'solid' }
export const KINDS: ShapeKind[] = ['rect', 'ellipse', 'diamond', 'parallelogram']
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left']
export const FONT_SIZES = [12, 14, 16, 20, 24, 32, 48, 64]
export const KIND_LABEL: Record<ShapeKind, string> = {
  rect: 'Rectangle', ellipse: 'Circle', diamond: 'Diamond', parallelogram: 'Parallelogram',
}
export const DEFAULT_SIZE: Record<ShapeKind, { w: number; h: number }> = {
  rect: { w: 160, h: 80 },
  ellipse: { w: 120, h: 120 },
  diamond: { w: 180, h: 120 },
  parallelogram: { w: 180, h: 80 },
}
