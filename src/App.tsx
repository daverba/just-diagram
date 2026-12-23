import { Canvas } from './components/Canvas'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { useShortcuts } from './useShortcuts'

export function App() {
  useShortcuts()
  return (
    <div className="app">
      <TopBar />
      <Sidebar />
      <Canvas />
    </div>
  )
}
