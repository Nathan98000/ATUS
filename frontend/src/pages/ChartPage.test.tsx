/**
 * Integration tests: user-visible behavior of the shareable result page with
 * the API mocked at the HTTP layer (fixtures are real captured responses).
 */
import { QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, delay, http } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import type { AnalysisRequest, CompareRequest, EstimateRequest } from '../api/types'
import { decodeSpec, encodeSpec } from '../domain/urlSpec'
import {
  compareChildrenFixture,
  error2020Fixture,
  estimatePandemicFixture,
  estimateSleepFixture,
  trendLeisureFixture,
} from '../test/fixtures'
import { Link } from 'react-router'

import { COLD_START_BUDGET_MS } from '../api/resilience'
import { LocationProbe, narrowScreen, testQueryClient, withFakeClock } from '../test/render'
import { analysisHeaders, api, errorResponse, server } from '../test/server'
import { withAnalysisSettings } from '../features/builder/state'
import { ChartPage } from './ChartPage'

const sleepSpec: EstimateRequest = {
  measure: 'average_minutes_per_day',
  activity: { preset: 'sleep' },
  years: [2025],
  population: { age_min: 25, age_max: 54 },
  weights: 'multiyear',
  variance: 'replicate',
  confidence_level: 0.95,
}

function renderAnalysisRoute(
  route: string,
  {
    client = testQueryClient(),
    navTo,
  }: { client?: ReturnType<typeof testQueryClient>; navTo?: string } = {},
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route element={<ChartPage />}>
            <Route path="/explore" element={null} />
            <Route path="/analysis/:operation" element={null} />
          </Route>
        </Routes>
        {navTo ? <Link to={navTo}>go-to-next</Link> : null}
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** The small line beside the chart's topic: what is shown, for whom, when. */
function details(): HTMLElement {
  return screen.getByRole('heading', { level: 1 }).nextElementSibling as HTMLElement
}

describe('estimate results', () => {
  it('shows the estimate, a figure, and its small print', async () => {
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)

    expect(await screen.findByText('8h 49m')).toBeInTheDocument()
    expect(screen.getByText('per day, averaged over everyone')).toBeInTheDocument()
    // Without its interval, 523.0 to 534.5 minutes (the owner's choice).
    expect(screen.queryByText(/confidence|8h 43m/)).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: '8h 49m out of 24 hours' })).toBeInTheDocument()
    // The sample and the source, in the small print:
    expect(screen.getByText("Based on 2,597 people's responses.")).toBeInTheDocument()
    // The note that codes are harmonized across years is not shown (review
    // round 5), and neither is a preset's definition:
    expect(screen.queryByText(/coded the same way/)).not.toBeInTheDocument()
    expect(screen.queryByText(/here means/)).not.toBeInTheDocument()
    // Nothing technical: no methodology panel, table or downloads.
    expect(screen.queryByText('How was this calculated?')).not.toBeInTheDocument()
    expect(screen.queryByText(/TUFNWGTP/)).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument()
  })

  it("titles the chart's own card with what it shows, not what it found", async () => {
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)
    const heading = screen.getByRole('heading', { level: 1 })
    // The same card, and the same heading, from loading to answer: a page
    // opened by a click has put the focus on it.
    expect(heading.closest('section')).toHaveAccessibleName('Loading')
    await screen.findByText('8h 49m')
    const card = screen.getByRole('region', { name: 'Estimate' })
    expect(within(card).getByRole('heading', { level: 1 })).toBe(heading)
    expect(heading).toHaveTextContent(/^Sleeping$/)
    expect(heading.nextElementSibling).toHaveTextContent(
      /^Average time per day · Ages 25–54 · 2025$/,
    )
    expect(within(card).queryByText(/\bspent\b/)).not.toBeInTheDocument()
  })

  // Each with the activity its captured response is about.
  it.each([
    ['estimate', 'sleep', {}, 'What’s in sleeping'],
    [
      'trend',
      'leisure_and_sports_bls_table',
      { years: [2023, 2024, 2025] },
      'What’s in leisure and sports',
    ],
    [
      'compare',
      'household_activities_bls_table',
      { population: undefined, group_a: { sex: 'male' }, group_b: { sex: 'female' } },
      'What’s in household activities',
    ],
  ])(
    'offers what the activity includes beside "Copy link": %s',
    async (operation, preset, settings, name) => {
      const spec = { ...sleepSpec, activity: { preset }, ...settings } as EstimateRequest
      renderAnalysisRoute(`/analysis/${operation}?spec=${encodeSpec(spec)}`)
      const included = await screen.findByRole('button', { name: 'What’s included' })
      expect(
        within(included.parentElement as HTMLElement)
          .getAllByRole('button')
          .slice(0, 2),
      ).toEqual([included, screen.getByRole('button', { name: 'Copy link' })])

      // Opened while the chart is on its way, it stays: the page then rewrites
      // the link in its own form.
      await userEvent.click(included)
      await screen.findByText('Chart ready.')
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveAccessibleName(name))
    },
  )

  it('does not offer it for a single activity', async () => {
    // The answer is laundry's too: the page takes its activity from there.
    const activity = { include: ['020102'], exclude: [], label: 'Laundry' }
    server.use(
      http.post(api('/analysis/estimate'), () =>
        HttpResponse.json(
          {
            ...estimateSleepFixture,
            activity: { ...activity, leaf_code_count: 1 },
            spec: { ...estimateSleepFixture.spec, activity },
          },
          { headers: analysisHeaders() },
        ),
      ),
    )
    const client = testQueryClient()
    const laundry = encodeSpec({ ...sleepSpec, activity })
    renderAnalysisRoute(`/analysis/estimate?spec=${laundry}`, { client })
    await screen.findByText('8h 49m')
    // With every list here, not only until they are.
    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'What’s included' })).not.toBeInTheDocument()
  })

  it('puts the buttons before the answer, and after it on a phone (review round 7)', async () => {
    const follows = () => {
      const figure = screen.getByText('8h 49m')
      const copy = screen.getByRole('button', { name: 'Copy link' })
      return Boolean(figure.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING)
    }
    const route = `/analysis/estimate?spec=${encodeSpec(sleepSpec)}`
    const { unmount } = renderAnalysisRoute(route)
    await screen.findByText('8h 49m')
    expect(follows()).toBe(false)
    expect(screen.getByRole('link', { name: 'View 2003–2025 trend' })).toBeInTheDocument()
    unmount()

    narrowScreen()
    renderAnalysisRoute(route)
    await screen.findByText('8h 49m')
    expect(follows()).toBe(true)
    expect(screen.getByRole('link', { name: 'See every year, 2003–2025' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^View/ })).not.toBeInTheDocument()
  })

  it('rewrites the URL to the canonical spec from the response without refetching', async () => {
    let posts = 0
    server.use(
      http.post(api('/analysis/estimate'), () => {
        posts += 1
        return HttpResponse.json(estimateSleepFixture, { headers: analysisHeaders() })
      }),
    )
    // Request written with unsorted years/keys; response carries the canonical spec.
    const uncanonical = { ...sleepSpec, years: [2025] }
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(uncanonical)}`)
    await screen.findByText('8h 49m')
    await waitFor(() => {
      const location = screen.getByTestId('location').textContent ?? ''
      expect(location).toBe(
        `/analysis/estimate?spec=${encodeSpec(estimateSleepFixture.spec as EstimateRequest)}`,
      )
    })
    // The canonical result was seeded into the cache — no second request.
    await waitFor(() => expect(screen.getByText('8h 49m')).toBeInTheDocument())
    expect(posts).toBe(1)
  })

  it('rewrites trend URLs to the canonical spec too, asking once and for no interval', async () => {
    const sent: AnalysisRequest[] = []
    server.use(
      http.post(api('/analysis/trend'), async ({ request }) => {
        const body = (await request.json()) as AnalysisRequest
        sent.push(body)
        // As the API answers: its canonical spec states what was asked.
        const spec = { ...trendLeisureFixture.spec, variance: body.variance }
        return HttpResponse.json(
          { ...trendLeisureFixture, spec },
          { headers: analysisHeaders() },
        )
      }),
    )
    const requestSpec: EstimateRequest = {
      activity: { preset: 'leisure_and_sports_bls_table' },
      years: trendLeisureFixture.points.map((point) => point.year),
    }
    renderAnalysisRoute(`/analysis/trend?spec=${encodeSpec(requestSpec)}`)
    await screen.findByTestId('point-2020')
    await waitFor(() => {
      const location = screen.getByTestId('location').textContent ?? ''
      expect(location).toBe(
        `/analysis/trend?spec=${encodeSpec(trendLeisureFixture.spec as EstimateRequest)}`,
      )
    })
    // The link keeps the site's settings; the chart draws no interval.
    expect(sent).toEqual([{ ...requestSpec, variance: 'none' }])
    expect(screen.queryByTestId('resettled-note')).not.toBeInTheDocument()
  })

  it('does not offer the full-period trend shortcut for pandemic-weighted estimates', async () => {
    server.use(
      http.post(api('/analysis/estimate'), () =>
        HttpResponse.json(estimatePandemicFixture, { headers: analysisHeaders() }),
      ),
    )
    const pandemicSpec = estimatePandemicFixture.spec as EstimateRequest
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(pandemicSpec)}`)
    await screen.findByRole('note') // the pandemic warning banner
    expect(screen.queryByRole('link', { name: /trend/i })).not.toBeInTheDocument()
  })

  it('surfaces a /meta failure instead of spinning forever', async () => {
    // Intentional Phase 5 change: the failure surfaces once the cold-start
    // retry budget is spent, not after ~3 s.
    await withFakeClock(async () => {
      server.use(http.get(api('/meta'), () => HttpResponse.error()))
      renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)
      await vi.advanceTimersByTimeAsync(COLD_START_BUDGET_MS)
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('could not be reached')
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
  })

  it('sets a descriptive document title', async () => {
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)
    await screen.findByText('8h 49m')
    expect(document.title).toBe('Sleeping — Ages 25–54 — 2025 · American Time Use Explorer')
  })
})

describe('trend and compare results', () => {
  it('renders the trend with 2020 as a partial-year point, small print, and a table for screen readers', async () => {
    const estimates: Record<string, unknown>[] = []
    server.use(
      http.post(api('/analysis/estimate'), async ({ request }) => {
        estimates.push((await request.json()) as Record<string, unknown>)
        return HttpResponse.json(estimatePandemicFixture, { headers: analysisHeaders() })
      }),
    )
    const spec: EstimateRequest = {
      activity: { preset: 'leisure_and_sports_bls_table' },
      years: trendLeisureFixture.points.map((point) => point.year),
    }
    renderAnalysisRoute(`/analysis/trend?spec=${encodeSpec(spec)}`)
    // 2020 comes from the pandemic weights: a hollow point, reached by a
    // dotted connector between the line's two full-year runs.
    expect(await screen.findByTestId('point-2020')).toHaveClass('is-partial')
    expect(screen.queryByTestId('unavailable-2020')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('trend-line-segment').length).toBe(2)
    expect(screen.getAllByTestId('trend-line-connector').length).toBe(1)
    // One request, written as the builder writes that estimate — the same
    // before and after the link is rewritten to its canonical form.
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).not.toContain(encodeSpec(spec)),
    )
    expect(estimates).toEqual([
      {
        measure: 'average_minutes_per_day',
        activity: { preset: 'leisure_and_sports_bls_table' },
        years: [2020],
        population: {},
        weights: 'pandemic',
        variance: 'replicate',
        confidence_level: 0.95,
      },
    ])
    // The small print says what 2020 is; the API's jargon stays out.
    expect(screen.getByTestId('partial-note')).toHaveTextContent(
      /^2020 \(hollow point\) data was not collected for the full year$/,
    )
    expect(screen.queryByText(/TUFNWGTP|TU20FWGT/)).not.toBeInTheDocument()
    expect(screen.queryByText(/coded the same way/)).not.toBeInTheDocument()
    // The hidden table names 2020 as a partial year, with its value.
    const row = screen
      .getByRole('rowheader', { name: '2020 (partial year)' })
      .closest('tr') as HTMLElement
    expect(row).toHaveTextContent('9h 1m')
    // A preset's canonical link names no activity codes.
    expect(screen.queryByText(/Activity codes/)).not.toBeInTheDocument()
    // The heading drops the definition parenthetical altogether.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Leisure and sports$/)
    expect(details()).toHaveTextContent(
      /^Average time per day · Americans age 15 and over · 2003–2025$/,
    )
    expect(screen.queryByText(/BLS table/)).not.toBeInTheDocument()
    // No sentence about what changed over the years (the owner's choice).
    expect(screen.queryByText(/compared with|about the same/)).not.toBeInTheDocument()
  })

  it('leaves 2020 a labeled gap when its partial-year estimate cannot be had', async () => {
    server.use(
      http.post(api('/analysis/estimate'), () =>
        errorResponse(422, 'unsupported_analysis', 'No pandemic weights here.'),
      ),
    )
    const spec: EstimateRequest = {
      activity: { preset: 'leisure_and_sports_bls_table' },
      years: trendLeisureFixture.points.map((point) => point.year),
    }
    renderAnalysisRoute(`/analysis/trend?spec=${encodeSpec(spec)}`)
    expect(await screen.findByTestId('unavailable-2020')).toBeInTheDocument()
    expect(screen.getAllByTestId('trend-line-segment').length).toBe(2)
    expect(screen.getByTestId('gap-note')).toHaveTextContent(
      /No data for 2020: Data collection paused in spring 2020 because of COVID-19/,
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders both groups and the API-computed difference', async () => {
    const spec = {
      activity: { preset: 'household_activities_bls_table' },
      years: [2025],
      group_a: { has_household_children: true },
      group_b: { has_household_children: false },
      label_a: 'Household children present',
      label_b: 'No household children',
    }
    renderAnalysisRoute(`/analysis/compare?spec=${encodeSpec(spec)}`)
    const difference = await screen.findByTestId('difference')
    // Difference direction is explicit, in words: B is larger here.
    expect(compareChildrenFixture.difference.value).toBeLessThan(0)
    expect(difference.textContent).toBe('Difference: 11m more a day for No household children')
    expect(screen.getAllByText('1h 52m').length).toBeGreaterThan(0)
    expect(screen.getAllByText('2h 3m').length).toBeGreaterThan(0)
    // How the interval allows for one survey is on the About page, not
    // under every comparison (review round 7).
    expect(screen.queryByText(/same survey|per-replicate/)).not.toBeInTheDocument()
    // Neither group is said to be only the parents of those children.
    expect(screen.getByTestId('coverage-note')).toHaveTextContent(
      "Children at home means anyone under 18 in the household, not only the person's own.",
    )
    // Names the link chose are set against the filters computed (R14).
    expect(
      screen.getByText(
        'Groups compared: Household children present (with children at home) and No household children (without children at home).',
      ),
    ).toBeInTheDocument()
    // No shared filters: the details line says whom both groups are drawn from.
    expect(screen.queryByText(/Both groups:/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      /^Household activities: Household children present vs No household children$/,
    )
    expect(details()).toHaveTextContent(
      /^Average time per day · Americans age 15 and over · 2025$/,
    )
  })

  it("names a comparison's shared population outside the collapsed panels (review round 3)", async () => {
    // A comparison of people aged 65+ was titled and summarised as if it
    // covered everyone: the shared filter appeared only inside the closed
    // methodology and exact-values panels.
    const spec: CompareRequest = {
      activity: { preset: 'household_activities_bls_table' },
      years: [2025],
      population: { age_min: 65 },
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'Men',
      label_b: 'Women',
    }
    renderAnalysisRoute(`/analysis/compare?spec=${encodeSpec(spec)}`)
    await screen.findByTestId('difference')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/: Men vs Women$/)
    expect(document.title).toMatch(
      /Men vs Women — Ages 65 and over — 2025 · American Time Use Explorer$/,
    )
    expect(details()).toHaveTextContent(/Both groups: Ages 65 and over · 2025$/)
    expect(details().closest('details')).toBeNull()
  })
})

describe('the site’s weights and 95% confidence interval (review round 5)', () => {
  it('runs a link written with other settings under the site’s, and says so in the link', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(api('/analysis/compare'), async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(compareChildrenFixture, { headers: analysisHeaders() })
      }),
    )
    const spec: CompareRequest = {
      activity: { preset: 'household_activities_bls_table' },
      years: [2019],
      group_a: { has_household_children: true },
      group_b: { has_household_children: false },
      label_a: 'Household children present',
      label_b: 'No household children',
      weights: 'pandemic',
      variance: 'none',
      confidence_level: 0.9,
    }
    const settled = {
      ...spec,
      weights: 'multiyear',
      variance: 'replicate',
      confidence_level: 0.95,
    }
    renderAnalysisRoute(`/analysis/compare?spec=${encodeSpec(spec)}`)
    await screen.findByTestId('difference')
    expect(bodies).toEqual([settled])
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        `/analysis/compare?spec=${encodeSpec(settled as CompareRequest)}`,
      ),
    )
  })

  it('weights a 2020 estimate for 2020, and keeps a link that leaves settings out as written', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(api('/analysis/estimate'), async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(estimatePandemicFixture, { headers: analysisHeaders() })
      }),
    )
    const spec: EstimateRequest = { activity: { preset: 'sleep' }, years: [2020] }
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(spec)}`)
    await screen.findByRole('note')
    // The standard weights have no 2020; the API's defaults stay unstated.
    expect(bodies[0]).toEqual({ ...spec, weights: 'pandemic' })

    const starter: EstimateRequest = { activity: { preset: 'sleep' }, years: [2025] }
    expect(withAnalysisSettings('estimate', starter)).toEqual(starter)
    expect(withAnalysisSettings('trend', { ...starter, years: [2019, 2020, 2021] })).toEqual({
      ...starter,
      years: [2019, 2020, 2021],
    })
  })
})

describe('error handling', () => {
  it('shows the API explanation for the 2020 restriction', async () => {
    server.use(
      http.post(api('/analysis/estimate'), () =>
        HttpResponse.json(error2020Fixture, { status: 422 }),
      ),
    )
    renderAnalysisRoute(
      `/analysis/estimate?spec=${encodeSpec({ activity: { preset: 'sleep' }, years: [2020] })}`,
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('not statistically supported')
    expect(alert).toHaveTextContent(/data collection was suspended/)
    // The controls are on the page: the button leads to them (review round 7).
    await userEvent.click(within(alert).getByRole('button', { name: 'Change this chart' }))
    expect(screen.getByRole('heading', { name: 'Change this chart' })).toHaveFocus()
  })

  it('distinguishes a down backend from an invalid request', async () => {
    // Intentional Phase 5 change: an unreachable host is retried within the
    // cold-start budget before the failure is shown.
    await withFakeClock(async () => {
      server.use(http.post(api('/analysis/estimate'), () => HttpResponse.error()))
      renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)
      await vi.advanceTimersByTimeAsync(COLD_START_BUDGET_MS)
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('could not be reached')
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
  })

  it('shows a helpful page for malformed share links', async () => {
    renderAnalysisRoute('/analysis/estimate?spec=%%%broken%%%')
    expect(await screen.findByRole('alert')).toHaveTextContent("This link doesn't open a chart")
    // A link cut off mid-way gets the likely cause, and two ways on (review round 6).
    expect(screen.getByRole('alert')).toHaveTextContent(
      'It may have been cut off when it was copied.',
    )
    expect(screen.getByRole('link', { name: 'Make a chart' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Home' })).toBeInTheDocument()
  })

  it('a link with a wrongly typed field is an invalid link, not the app error page (review round 2)', async () => {
    // `preset: 5` reached humanize() (replaceAll on a number) and the error
    // boundary replaced the page.
    for (const activity of [{ preset: 5 }, { preset: { a: 1 } }, { include: [{}] }]) {
      const json = JSON.stringify({
        activity,
        measure: 'average_minutes_per_day',
        years: [2023],
      })
      const encoded = btoa(json).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      const { unmount } = renderAnalysisRoute(`/analysis/estimate?spec=${encoded}`)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        "This link doesn't open a chart",
      )
      unmount()
    }
  })

  it('a comparison link whose has_household_children is a string is an invalid link (review round 4)', async () => {
    // The API computes "false" as without household children; the page
    // titled the result "Both groups: With household children".
    let posts = 0
    server.use(
      http.post(api('/analysis/compare'), () => {
        posts += 1
        return HttpResponse.json(compareChildrenFixture)
      }),
    )
    const json = JSON.stringify({
      activity: { preset: 'sleep' },
      years: [2019, 2023],
      population: { has_household_children: 'false' },
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
    })
    const encoded = btoa(json).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    renderAnalysisRoute(`/analysis/compare?spec=${encoded}`)
    expect(await screen.findByRole('alert')).toHaveTextContent("This link doesn't open a chart")
    expect(screen.queryByText(/children at home/i)).not.toBeInTheDocument()
    expect(posts).toBe(0)
  })

  it('rejects unknown analysis types in the URL', async () => {
    renderAnalysisRoute(`/analysis/median?spec=${encodeSpec(sleepSpec)}`)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'It points to a kind of chart this site does not make.',
    )
  })

  it('the heavy-only daily cap offers a shorter analysis (review round 2)', async () => {
    // The edge governor refuses only heavy analyses once 300 were admitted
    // today; a full-period trend is heavy, a single year is not.
    server.use(
      http.post(api('/analysis/trend'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'daily_capacity_reached',
              message: 'Daily capacity reached.',
              details: { scope: 'daily', budget: 'heavy', resumes_at: '2026-10-22T00:00:00Z' },
            },
          },
          { status: 503, headers: { 'Retry-After': '3600' } },
        ),
      ),
    )
    const trendSpec = { ...sleepSpec, years: [2015, 2016, 2017, 2018, 2019, 2021, 2022, 2023] }
    renderAnalysisRoute(`/analysis/trend?spec=${encodeSpec(trendSpec)}`)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Today’s capacity for long analyses is used up')
    expect(alert).toHaveTextContent('Analyses of up to 7 years')
    expect(within(alert).getByRole('button', { name: 'Change this chart' })).toBeInTheDocument()
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})

describe('race safety', () => {
  it('a slow superseded analysis can never overwrite the newer one', async () => {
    // One page, one QueryClient: the user navigates from spec A (slow
    // response) to spec B (fast response) while A is still in flight.
    const slowSpec = { ...sleepSpec, population: {} }
    let calls = 0
    server.use(
      http.post(api('/analysis/estimate'), async () => {
        calls += 1
        if (calls === 1) {
          await delay(400)
          return HttpResponse.json(
            {
              ...estimateSleepFixture,
              estimate: { ...estimateSleepFixture.estimate, value: 999 },
            },
            { headers: analysisHeaders() },
          )
        }
        return HttpResponse.json(estimateSleepFixture, { headers: analysisHeaders() })
      }),
    )

    const user = userEvent.setup()
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(slowSpec)}`, {
      navTo: `/analysis/estimate?spec=${encodeSpec(sleepSpec)}`,
    })
    await waitFor(() => expect(calls).toBe(1))
    await user.click(screen.getByRole('link', { name: 'go-to-next' }))

    expect(await screen.findByText('8h 49m')).toBeInTheDocument()
    // Let the slow response land; the displayed result must not change to
    // the superseded analysis's value (999 min = 16h 39m).
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByText(/16h 39m/)).not.toBeInTheDocument()
    expect(screen.getByText('8h 49m')).toBeInTheDocument()
  })
})

describe('a trend split into groups', () => {
  const trend: EstimateRequest = {
    activity: { preset: 'leisure_and_sports_bls_table' },
    years: trendLeisureFixture.points.map((point) => point.year),
  }

  it('runs one point-estimate trend per group and draws a line for each', async () => {
    const bodies: Record<string, unknown>[] = []
    server.use(
      http.post(api('/analysis/trend'), async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>)
        return HttpResponse.json(trendLeisureFixture, { headers: analysisHeaders() })
      }),
    )
    renderAnalysisRoute(
      `/analysis/trend?spec=${encodeSpec(trend)}&split=sex&groups=male,female`,
    )
    expect(await screen.findByTestId('series-1')).toBeInTheDocument()
    expect(screen.getByTestId('series-0')).toBeInTheDocument()
    expect(bodies.map((body) => [body.population, body.variance])).toEqual([
      [{ sex: 'male' }, 'none'],
      [{ sex: 'female' }, 'none'],
    ])
    // A legend names the lines; no band is drawn for several.
    expect(screen.getByText('Sex')).toHaveClass('chart-legend__title')
    expect(screen.queryByTestId('ci-band')).not.toBeInTheDocument()
    expect(details()).toHaveTextContent(
      /^Average time per day by sex · Americans age 15 and over · 2003–2025$/,
    )
    // The title names the groups, not everyone.
    expect(document.title).toMatch(/^Leisure and sports — Men, Women — /)
    // The link keeps its split: it is not rewritten to the canonical spec.
    expect(screen.getByTestId('location').textContent).toContain(
      '&split=sex&groups=male,female',
    )
    // The controls hold it too.
    expect(await screen.findByLabelText('Separate lines for')).toHaveValue('sex')
  })

  it('a split this release does not offer is an invalid link', async () => {
    renderAnalysisRoute(`/analysis/trend?spec=${encodeSpec(trend)}&split=sex&groups=male,other`)
    expect(
      await screen.findByRole('heading', { name: "This link doesn't open a chart" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/groups that this data release does not offer/)).toBeInTheDocument()
  })

  it('a malformed split is an invalid link before anything is sent', async () => {
    renderAnalysisRoute(`/analysis/trend?spec=${encodeSpec(trend)}&split=sex&groups=male`)
    expect(
      screen.getByText('The groups in this analysis link are not valid.'),
    ).toBeInTheDocument()
  })
})

describe('the result page, review round 6', () => {
  it('says when a link was made with settings the site no longer uses', async () => {
    renderAnalysisRoute(
      `/analysis/estimate?spec=${encodeSpec({ ...sleepSpec, confidence_level: 0.9 })}`,
    )
    expect(await screen.findByTestId('resettled-note')).toHaveTextContent(
      "This link was made with older settings. It now uses the site's current ones, so its numbers may differ slightly from when it was shared.",
    )
    await screen.findByText('8h 49m')
    // The note outlives the rewrite to the canonical spec.
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        encodeSpec(estimateSleepFixture.spec as EstimateRequest),
      ),
    )
    expect(screen.getByTestId('resettled-note')).toBeInTheDocument()
  })

  it('says nothing of the kind for a link under the site’s settings', async () => {
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)
    await screen.findByText('8h 49m')
    expect(screen.queryByTestId('resettled-note')).not.toBeInTheDocument()
  })

  it('nor for one whose keys are only in another order', async () => {
    const unsorted = Buffer.from(
      JSON.stringify({
        years: [2025],
        activity: { preset: 'sleep' },
        measure: 'average_minutes_per_day',
      }),
    ).toString('base64url')
    renderAnalysisRoute(`/analysis/estimate?spec=${unsorted}`)
    await screen.findByText('8h 49m')
    expect(screen.queryByTestId('resettled-note')).not.toBeInTheDocument()
  })

  it('offers the latest three years combined for a figure from few people (D7)', async () => {
    server.use(
      http.post(api('/analysis/estimate'), () =>
        HttpResponse.json(
          { ...estimateSleepFixture, n_respondents: 43, n_participants: 40 },
          { headers: analysisHeaders() },
        ),
      ),
    )
    renderAnalysisRoute(`/analysis/estimate?spec=${encodeSpec(sleepSpec)}`)
    expect(await screen.findByRole('note')).toHaveTextContent(
      "Only 43 people's responses are behind this figure, too few to rely on.",
    )
    const link = screen.getByRole('link', { name: 'Combine 2023–2025 for more responses' })
    const combined = decodeSpec(
      new URL(link.getAttribute('href') ?? '', 'http://x').searchParams.get('spec') ?? '',
      'estimate',
    )
    expect(combined.years).toEqual([2023, 2024, 2025])
    expect(combined.population).toEqual(sleepSpec.population)
  })
})
