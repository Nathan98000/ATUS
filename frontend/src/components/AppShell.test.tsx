/**
 * Links to a part of a page land on that part (review round 6), as
 * "/about#year-2020" does on the About page's "Why 2020 is different".
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { AboutPage } from '../pages/AboutPage'
import { testQueryClient } from '../test/render'
import { AppShell } from './AppShell'

function renderAt(route: string) {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <AppShell>
          <Routes>
            <Route path="/about" element={<AboutPage />} />
            <Route
              path="/"
              element={
                <>
                  <h1 tabIndex={-1}>Home</h1>
                  <Link to="/about#year-2020">Why is 2020 a partial year?</Link>
                </>
              }
            />
          </Routes>
        </AppShell>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('links to a part of a page (review round 6)', () => {
  it('a first visit to /about#year-2020 lands on that section', () => {
    renderAt('/about#year-2020')
    expect(screen.getByRole('heading', { name: 'Why 2020 is different' })).toHaveFocus()
  })

  it('a link from another page lands on the section, not the page heading', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('link', { name: 'Why is 2020 a partial year?' }))
    expect(screen.getByRole('heading', { name: 'Why 2020 is different' })).toHaveFocus()
  })

  it('no page has a footer: the About page says what it said', () => {
    const home = renderAt('/')
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument()
    home.unmount()
    renderAt('/about')
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('not an official BLS product')
    expect(screen.getByRole('heading', { name: 'Data and versions' })).toBeInTheDocument()
  })
})
