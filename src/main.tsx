import '@fontsource/open-sans/400.css'
import '@fontsource/open-sans/700.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { FONT } from './model/text'
import { remeasure, startAutosave, useStore } from './store'

// Text is measured to size shapes, so the font has to be there first (Latin and Cyrillic).
await Promise.allSettled([400, 700].map(w => document.fonts.load(`${w} 16px "${FONT}"`, 'Aя')))
startAutosave()
// Other scripts load when first typed.
document.fonts.addEventListener('loadingdone', () => { if (!useStore.getState().dragging) remeasure() })
createRoot(document.getElementById('root')!).render(<App />)
