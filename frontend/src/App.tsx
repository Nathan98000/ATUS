import { Route, Routes } from 'react-router'

import { AppShell } from './components/AppShell'
import { AboutPage } from './pages/AboutPage'
import { ChartPage } from './pages/ChartPage'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        {/* One page at both addresses: it stays as it is from one to the other. */}
        <Route element={<ChartPage />}>
          <Route path="/explore" element={null} />
          <Route path="/analysis/:operation" element={null} />
        </Route>
        <Route path="/about" element={<AboutPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AppShell>
  )
}
