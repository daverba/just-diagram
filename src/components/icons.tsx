import { shapePath } from '../model/geometry'
import type { ShapeKind } from '../model/types'

const BOX: Record<ShapeKind, [number, number]> = { rect: [26, 18], ellipse: [22, 22], diamond: [28, 20], parallelogram: [28, 18] }

export function ShapeIcon({ kind }: { kind: ShapeKind }) {
  const [w, h] = BOX[kind]
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <path d={shapePath(kind, { x: 16 - w / 2, y: 16 - h / 2, w, h })} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  )
}

export function Icon({ d, dashed }: { d: string; dashed?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray={dashed ? '2.4 3.4' : undefined} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const ICONS = {
  fill: 'M4 3.5h12v13H4zM7 6.5h6v7H7zM8.5 7v6M10 7v6M11.5 7v6',
  square: 'M4 3.5h12v13H4z',
  line: 'M4 16 16 4',
  none: 'M10 3a7 7 0 1 1 0 14a7 7 0 0 1 0-14ZM5.2 14.8l9.6-9.6',
  left: 'M3 5h14M3 10h8M3 15h11',
  center: 'M3 5h14M6 10h8M4.5 15h11',
  right: 'M3 5h14M9 10h8M6 15h11',
  headsNone: 'M3 10h14',
  headsEnd: 'M3 10h14M12.5 5.5 17 10l-4.5 4.5',
  headsBoth: 'M3 10h14M12.5 5.5 17 10l-4.5 4.5M7.5 5.5 3 10l4.5 4.5',
  minus: 'M5 10h10',
  plus: 'M5 10h10M10 5v10',
  undo: 'M7 4 3.5 7.5 7 11M3.5 7.5H12a4.5 4.5 0 0 1 0 9H8',
  redo: 'M13 4l3.5 3.5L13 11M16.5 7.5H8a4.5 4.5 0 0 0 0 9h4',
  fit: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4',
}
