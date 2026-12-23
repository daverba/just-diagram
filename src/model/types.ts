export type ShapeKind = 'rect' | 'ellipse' | 'diamond' | 'parallelogram'
export type Side = 'top' | 'right' | 'bottom' | 'left'
export type Align = 'left' | 'center' | 'right'
export type Heads = 'none' | 'end' | 'both'

export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export interface TextProps {
  text: string
  fontSize: number
  bold: boolean
  align: Align
}

export interface Shape extends Rect, TextProps {
  id: string
  kind: ShapeKind
  /** Height the user chose. `h` can be larger when the text needs more room. */
  baseH: number
}

export interface Anchor { shape: string; side: Side }

export interface Connector extends TextProps {
  id: string
  from: Anchor
  to: Anchor
  heads: Heads
}

export interface Doc { shapes: Shape[]; connectors: Connector[] }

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
