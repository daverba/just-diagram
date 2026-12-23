import { heightFor, innerWidth, widthFor } from './geometry'
import type { Shape, TextProps } from './types'

export const FONT = 'Open Sans'
export const LINE_HEIGHT = 1.4
/** Baseline offset from the top of a line, in em, from Open Sans' ascent and descent. */
export const BASELINE = 1.088
export const LABEL_MAX_W = 180
export const MIN_W = 48
export const MIN_H = 32
/** Shapes widen by themselves to keep a long word whole, up to this width. */
export const MAX_AUTO_W = 320

/** Returns the width of `s` at 1px font size. */
export type Measurer = (s: string, bold: boolean) => number

let ctx: CanvasRenderingContext2D | null = null
const canvasMeasurer: Measurer = (s, bold) => {
  ctx ??= document.createElement('canvas').getContext('2d')!
  // Measured large and scaled down, so widths are linear at every zoom level.
  ctx.font = `${bold ? 700 : 400} 100px "${FONT}", sans-serif`
  return ctx.measureText(s).width / 100
}
let measurer: Measurer = canvasMeasurer
let cache = new WeakMap<TextProps, Layout>()

export function setMeasurer(m: Measurer) { measurer = m; resetLayouts() }
/** Call after fonts finish loading: earlier measurements used a fallback font. */
export function resetLayouts() { cache = new WeakMap() }

const segmenter = new Intl.Segmenter()
const graphemes = (s: string) => Array.from(segmenter.segment(s), g => g.segment)

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}'
const TOKENS = new RegExp(`\\s+|[${CJK}]|-*[^\\s\\-${CJK}]+-*|-+`, 'gu')

/** Greedy word wrap. Words wider than a line are split between characters. */
export function wrap(text: string, maxW: number, width: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const tok of para.match(TOKENS) ?? []) {
      if (/^\s/.test(tok) || width(line + tok) <= maxW) { line += tok; continue }
      if (line.trim()) out.push(line.trimEnd())
      line = ''
      if (width(tok) <= maxW) { line = tok; continue }
      for (const g of graphemes(tok)) {
        if (line && width(line + g) > maxW) { out.push(line); line = '' }
        line += g
      }
    }
    out.push(line.trimEnd())
  }
  return out
}

export interface Layout { lines: string[]; w: number; h: number }

function layout(t: TextProps, maxW: number): Layout {
  const hit = cache.get(t)
  if (hit) return hit
  const width = (s: string) => measurer(s, t.bold) * t.fontSize
  const lines = t.text ? wrap(t.text, maxW, width) : []
  const result = {
    lines,
    w: Math.max(0, ...lines.map(width)),
    h: lines.length * t.fontSize * LINE_HEIGHT,
  }
  cache.set(t, result)
  return result
}

export const shapeLayout = (s: Shape) => layout(s, innerWidth(s.kind, s.w) - 1)
export const labelLayout = (t: TextProps) => layout(t, LABEL_MAX_W - 1)

/** Grows a shape so that its text fits inside the outline: wider for a long word, then taller. */
export function fit(shape: Shape): Shape {
  let widest = 0
  for (const g of new Set(graphemes(shape.text))) {
    if (g.trim()) widest = Math.max(widest, measurer(g, shape.bold) * shape.fontSize)
  }
  let word = 0
  for (const tok of shape.text.match(TOKENS) ?? []) {
    if (tok.trim()) word = Math.max(word, measurer(tok, shape.bold) * shape.fontSize)
  }
  const w = Math.max(
    shape.baseW, MIN_W,
    widest ? widthFor(shape.kind, widest + 2) : 0,
    word ? Math.min(MAX_AUTO_W, widthFor(shape.kind, word + 2)) : 0,
  )
  const sized = { ...shape, w }
  const textH = shapeLayout(sized).h
  const h = Math.max(shape.baseH, MIN_H, textH ? heightFor(shape.kind, textH) : 0)
  return { ...sized, h }
}
