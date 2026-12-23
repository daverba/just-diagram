import { useEffect, useState } from 'react'
import { dismissToast, useStore, type Toast } from '../store'

const TRIANGLE = 'M8.6 3.3a1.6 1.6 0 0 1 2.8 0l6.4 11.6a1.6 1.6 0 0 1-1.4 2.4H3.6a1.6 1.6 0 0 1-1.4-2.4Z'
const CIRCLE = 'M10 1.8a8.2 8.2 0 1 1 0 16.4a8.2 8.2 0 0 1 0-16.4Z'
/** A filled shape with a white mark on it. */
const ICON: Record<Toast['kind'], [string, string]> = {
  success: [CIRCLE, 'M6.4 10.3l2.5 2.5 4.8-5.2'],
  info: [CIRCLE, 'M10 6.3v.01M10 9.4v4.2'],
  warning: [TRIANGLE, 'M10 7.6v3.6M10 14v.01'],
  error: [TRIANGLE, 'M10 7.6v3.6M10 14v.01'],
}

function Card({ toast }: { toast: Toast }) {
  const [hovered, setHovered] = useState(false)
  // Closes by itself, but not while it is being read.
  useEffect(() => {
    if (toast.sticky || hovered) return
    const timer = setTimeout(dismissToast, 5000)
    return () => clearTimeout(timer)
  }, [toast, hovered])

  const [shape, mark] = ICON[toast.kind]
  return (
    <div className={`toast ${toast.kind}`} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <path d={shape} fill="var(--tone)" />
        <path d={mark} fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div>
        <strong>{toast.title}</strong>
        <p>{toast.text}</p>
      </div>
      <button aria-label="Close notification" onClick={dismissToast}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 1.5l11 11M12.5 1.5l-11 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
    </div>
  )
}

export function Toasts() {
  const toast = useStore(s => s.toast)
  return <div className="toasts" role="status">{toast && <Card key={toast.id} toast={toast} />}</div>
}
