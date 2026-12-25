/** Render helpers: fresh QueryClient per test, in-memory router. */
import type { ReactElement, ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { vi } from 'vitest'

export function testQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
}

export function renderWithProviders(
  ui: ReactElement,
  { route = '/' }: { route?: string } = {},
) {
  const queryClient = testQueryClient()
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...result, queryClient }
}

/** Renders the current pathname+search so tests can assert navigation targets. */
export function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname + location.search}</output>
}

/** Routes wrapper for page-level tests. */
export function routesFor(children: ReactNode) {
  return (
    <Routes>
      <Route path="*" element={<>{children}</>} />
    </Routes>
  )
}

/** A phone's width for the rest of the test, where the page asks for it (`useNarrowScreen`). */
export function narrowScreen(): void {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

/**
 * Runs `body` on a fake clock that still advances with real time, so MSW,
 * React and Testing Library keep working while the test jumps over long
 * waits with `vi.advanceTimersByTimeAsync` (the cold-start retry budget,
 * Retry-After delays, the waking-notice threshold).
 */
export async function withFakeClock(body: () => Promise<void>): Promise<void> {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    await body()
  } finally {
    vi.useRealTimers()
  }
}
