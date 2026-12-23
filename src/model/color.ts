/** Default for outlines, connectors and text. */
export const INK = '#1e1e1e'
export const WHITE = '#ffffff'

export const PALETTE: [name: string, hex: string][] = [
  ['Black', INK], ['Dark grey', '#757575'], ['Red', '#e05634'], ['Orange', '#f1a255'], ['Yellow', '#f7cb5d'], ['Green', '#83d27f'],
  ['Teal', '#7dd5cc'], ['Blue', '#5eabf8'], ['Purple', '#7f52f6'], ['Pink', '#e557bd'], ['White', WHITE],
  ['Grey', '#b3b3b3'], ['Light grey', '#d9d9d9'], ['Light red', '#f6c9c4'], ['Light orange', '#fae1c6'], ['Light yellow', '#fcedc2'],
  ['Light green', '#d5f3d5'], ['Light teal', '#d1f8f6'], ['Light blue', '#c9e4fc'], ['Light purple', '#d9cdfb'], ['Light pink', '#f6c4ea'],
]

export const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)

/** Outline that goes with a fill: the same hue, darker. */
export function outlineFor(fill: string): string {
  const [r, g, b] = rgb(fill), max = Math.max(r, g, b), min = Math.min(r, g, b)
  const light = (max + min) / 2, spread = max - min
  if (light > 0.97 || light < 0.2) return INK
  const sat = spread ? spread / (1 - Math.abs(2 * light - 1)) : 0
  // Pale colours are fully saturated on paper; tone them down so outlines don't glare.
  const l = light * 0.62, c = (1 - Math.abs(2 * l - 1)) * Math.min(sat, 0.65)
  const hue = !spread ? 0 : max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  const x = c * (1 - Math.abs(hue % 2 - 1)), m = l - c / 2
  const out = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue) % 6]
  return '#' + out.map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Black or white text, whichever is easier to read on this colour. */
export const textOn = (fill: string) => (1.05 / (luminance(fill) + 0.05)) > ((luminance(fill) + 0.05) / (luminance(INK) + 0.05)) ? WHITE : INK
