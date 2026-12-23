import { FONT } from './model/text'
import { DASH, STROKE, scene, type Prim } from './model/scene'
import type { Doc, Rect } from './model/types'

const PAD = 32
const NAME = 'just-diagram'

function save(blob: Blob, ext: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${NAME}.${ext}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

function frame(b: Rect): Rect {
  const x = Math.floor(b.x - PAD), y = Math.floor(b.y - PAD)
  return { x, y, w: Math.ceil(b.x + b.w + PAD) - x, h: Math.ceil(b.y + b.h + PAD) - y }
}

/* ---------- SVG ---------- */

const escape = (s: string) => s
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function inRange(range: string, codes: number[]): boolean {
  return range.split(',').some(part => {
    const [lo, hi = lo] = part.trim().replace(/^U\+/i, '').split('-').map(h => parseInt(h, 16))
    return codes.some(c => c >= lo && c <= hi)
  })
}

const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(r.result as string)
  r.onerror = () => rej(r.error)
  r.readAsDataURL(b)
})

/** Font rules for only the weights and scripts the diagram uses, embedded in the file. */
async function fontCss(prims: Prim[]): Promise<string> {
  const used: Record<string, Set<number>> = { 400: new Set(), 700: new Set() }
  for (const p of prims) if (p.t === 'text') {
    for (const l of p.lines) for (const ch of l.s) used[p.bold ? 700 : 400].add(ch.codePointAt(0)!)
  }
  const jobs: Promise<string>[] = []
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSFontFaceRule)) continue
    const get = (p: string) => rule.style.getPropertyValue(p)
    const range = get('unicode-range'), weight = get('font-weight')
    const url = get('src').match(/url\("?([^")]+)"?\)/)?.[1]
    if (!get('font-family').includes(FONT) || !url || !used[weight] || !inRange(range, [...used[weight]])) continue
    jobs.push(fetch(new URL(url, sheet.href ?? document.baseURI)).then(async r => {
      if (!r.ok) throw new Error(`Font failed to load: ${r.status}`)
      return `@font-face{font-family:"${FONT}";font-weight:${weight};src:url(${await toDataUrl(await r.blob())}) format("woff2");unicode-range:${range}}`
    }))
  }
  return (await Promise.all(jobs)).join('')
}

export async function toSvg(doc: Doc): Promise<string | null> {
  const { prims, bounds } = scene(doc)
  if (!bounds) return null
  const f = frame(bounds)
  const body = prims.map(p => p.t === 'path'
    ? `<path d="${p.d}" fill="${p.fill === 'bg' ? '#fff' : p.fill}"${p.opacity ? ` fill-opacity="${p.opacity}"` : ''}${p.stroke ? ` stroke="${p.stroke}" stroke-width="${STROKE}" stroke-linejoin="round" stroke-linecap="round"${p.dashed ? ` stroke-dasharray="${DASH.join(' ')}"` : ''}` : ''}/>`
    : `<text font-size="${p.size}" font-weight="${p.bold ? 700 : 400}" text-anchor="${p.anchor}" fill="${p.color}">${p.lines
      .map(l => `<tspan x="${l.x.toFixed(2)}" y="${l.y.toFixed(2)}">${escape(l.s)}</tspan>`).join('')}</text>`).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f.w}" height="${f.h}" viewBox="${f.x} ${f.y} ${f.w} ${f.h}" font-family="'${FONT}', sans-serif">
<style>${await fontCss(prims)}text{white-space:pre}</style>
<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" fill="#fff"/>
${body}
</svg>`
}

export async function downloadSvg(doc: Doc) {
  const svg = await toSvg(doc)
  if (svg) save(new Blob([svg], { type: 'image/svg+xml' }), 'svg')
}

/* ---------- PNG ---------- */

/** Painted directly on a canvas, because browsers are unreliable at fonts inside SVG images. */
export function toCanvas(doc: Doc): HTMLCanvasElement | null {
  const { prims, bounds } = scene(doc)
  if (!bounds) return null
  const f = frame(bounds)
  // 2x, unless that would exceed the size browsers can handle.
  const k = Math.min(2, 16000 / Math.max(f.w, f.h), Math.sqrt(2e8 / (f.w * f.h)))
  const el = document.createElement('canvas')
  el.width = Math.round(f.w * k)
  el.height = Math.round(f.h * k)
  const c = el.getContext('2d')
  if (!c) return null
  c.fillStyle = '#fff'
  c.fillRect(0, 0, el.width, el.height)
  c.setTransform(k, 0, 0, k, -f.x * k, -f.y * k)
  c.lineWidth = STROKE
  c.lineJoin = c.lineCap = 'round'
  for (const p of prims) {
    if (p.t === 'path') {
      const path = new Path2D(p.d)
      if (p.fill !== 'none') {
        c.globalAlpha = p.opacity ?? 1
        c.fillStyle = p.fill === 'bg' ? '#fff' : p.fill
        c.fill(path)
        c.globalAlpha = 1
      }
      if (p.stroke) {
        c.strokeStyle = p.stroke
        c.setLineDash(p.dashed ? DASH : [])
        c.stroke(path)
      }
    } else {
      c.fillStyle = p.color
      c.font = `${p.bold ? 700 : 400} ${p.size}px "${FONT}", sans-serif`
      c.textAlign = p.anchor === 'middle' ? 'center' : p.anchor === 'start' ? 'left' : 'right'
      for (const l of p.lines) c.fillText(l.s, l.x, l.y)
    }
  }
  return el
}

export async function downloadPng(doc: Doc) {
  const el = toCanvas(doc)
  if (!el) return
  const blob = await new Promise<Blob | null>(res => el.toBlob(res, 'image/png'))
  if (!blob) throw new Error('The diagram is too large to export as PNG')
  save(blob, 'png')
}
