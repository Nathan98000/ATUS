import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { COLD_START_BUDGET_MS } from '../../api/resilience'
import type { CompareRequest, EstimateRequest, TrendRequest } from '../../api/types'
import { analysisPath, decodeSpec, encodeSpec } from '../../domain/urlSpec'
import { ChartPage } from '../../pages/ChartPage'
import {
  estimatePandemicFixture,
  estimateSleepFixture,
  metaFixture,
  trendLeisureFixture,
} from '../../test/fixtures'
import { LocationProbe, narrowScreen, testQueryClient, withFakeClock } from '../../test/render'
import { analysisHeaders, api, server } from '../../test/server'

/** Every chart asked for, as it was sent. */
let sent: { operation: string; body: EstimateRequest }[] = []

// The API repeats the spec it was sent, so a chart's link stays as written
// (the captured fixtures answer for one spec each).
beforeEach(() => {
  sent = []
  const answer = (operation: 'estimate' | 'trend') =>
    http.post(api(`/analysis/${operation}`), async ({ request }) => {
      const body = (await request.json()) as EstimateRequest
      sent.push({ operation, body })
      const fixture =
        operation === 'trend'
          ? trendLeisureFixture
          : body.weights === 'pandemic'
            ? estimatePandemicFixture
            : estimateSleepFixture
      return HttpResponse.json({ ...fixture, spec: body }, { headers: analysisHeaders() })
    })
  server.use(answer('estimate'), answer('trend'))
})

function BackButton() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(-1)}>
      test-go-back
    </button>
  )
}

function renderChart(route = '/explore', navTo?: string) {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route element={<ChartPage />}>
            <Route path="/explore" element={null} />
            <Route path="/analysis/:operation" element={null} />
          </Route>
        </Routes>
        {navTo ? <Link to={navTo}>test-another-chart</Link> : null}
        <BackButton />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Adds a population filter from the "Add a filter" list (within a group, if given). */
async function addFilter(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  scope: HTMLElement = document.body,
) {
  await user.selectOptions(within(scope).getByLabelText('Add a filter'), name)
}

async function waitForControls() {
  await screen.findByRole('button', { name: 'Update chart' })
}

/** The controls open on a trend (review round 4); most tests here want one number. */
async function chooseOneNumber(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: 'One number' }))
}

async function updateChart(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Update chart' }))
}

/** The page's address, which is the chart's own link. */
function address(): string {
  return screen.getByTestId('location').textContent ?? ''
}

function specInAddress(operation: 'estimate' | 'trend' | 'compare') {
  const spec = /[?&]spec=([\w-]+)/.exec(address())?.[1] ?? ''
  return decodeSpec(spec, operation)
}

describe('the controls’ defaults and discovery', () => {
  it('opens on a full-period trend, the latest year from /meta (review round 4)', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    expect(await screen.findByRole('button', { name: 'Activity Sleeping' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Over time' })).toBeChecked()
    expect(screen.getByLabelText('From')).toHaveValue('2003')
    expect(screen.getByLabelText('To')).toHaveValue('2025')
    expect(screen.getByLabelText('Show')).toHaveValue('average_minutes_per_day')
    await chooseOneNumber(user)
    expect(screen.getByLabelText('Year')).toHaveValue('2025')
  })

  it('says when the chart does not show the controls’ choices yet (review round 7)', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    const button = screen.getByRole('button', { name: 'Update chart' })
    const status = button.nextElementSibling as HTMLElement
    expect(status).toHaveTextContent('')

    await chooseOneNumber(user)
    expect(status).toHaveTextContent("The chart doesn't show this yet.")
    // Back as the chart was: nothing left to ask for.
    await user.click(screen.getByRole('radio', { name: 'Over time' }))
    expect(status).toHaveTextContent('')

    await chooseOneNumber(user)
    await updateChart(user)
    expect(status).toHaveTextContent('')
    await updateChart(user)
    expect(status).toHaveTextContent('The chart already shows this.')
  })

  it('does not carry a filter over to a comparison it would contradict', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await chooseOneNumber(user)
    await addFilter(user, 'sex')
    await user.selectOptions(screen.getByLabelText('Sex'), 'female')
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    // A comparison starts as men vs women.
    expect(screen.getByLabelText('First group')).toHaveValue('male')
    expect(screen.queryByLabelText('Sex')).not.toBeInTheDocument()
  })

  it('builds measure choices from the capability metadata, in one select', async () => {
    renderChart()
    await waitForControls()
    const show = screen.getByLabelText('Show')
    expect(
      within(show)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'Average time per day',
      'Share of people who do it',
      'Time among those who do it',
      'Number of people who do it',
    ])
    // The chosen statistic says what it means.
    expect(show).toHaveAccessibleDescription(/including people who did none that day/)
  })

  it('shows a clear failure state when the API stays unreachable past the cold-start budget', async () => {
    // Intentional Phase 5 change: an unreachable API is retried for the
    // cold-start budget (a sleeping free host looks exactly like this) before
    // the failure is shown.
    await withFakeClock(async () => {
      server.use(http.get(api('/meta'), () => HttpResponse.error()))
      renderChart()
      await vi.advanceTimersByTimeAsync(COLD_START_BUDGET_MS)
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('could not be reached')
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
  })
})

describe('running an analysis', () => {
  it('commits the chart to a shareable URL on "Update chart"', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await chooseOneNumber(user)
    await updateChart(user)

    expect(address()).toMatch(/^\/analysis\/estimate\?spec=/)
    const spec = specInAddress('estimate') as EstimateRequest
    expect(spec).toEqual({
      measure: 'average_minutes_per_day',
      activity: { preset: 'sleep' },
      years: [2025],
      population: {},
      weights: 'multiyear',
      variance: 'replicate',
      confidence_level: 0.95,
    })
  })

  it('blocks "Update chart" with an accessible summary when validation fails', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await addFilter(user, 'age')
    await user.selectOptions(screen.getByLabelText('Age'), 'other')
    await user.type(screen.getByLabelText('Minimum age'), '90')
    await user.type(screen.getByLabelText('Maximum age'), '20')
    await updateChart(user)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Minimum age cannot exceed maximum age.',
    )
    expect(address()).toBe('/explore')
  })

  it('configures and submits a comparison by one dimension', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))

    // One choice and two values, not two sets of filters.
    expect(screen.getByLabelText('Compare by')).toHaveValue('sex')
    expect(screen.queryByRole('group', { name: 'Group A' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Compare by'), 'employment_status')
    expect(screen.getByLabelText('First group')).toHaveValue('employed')
    expect(screen.getByLabelText('Second group')).toHaveValue('not_in_labor_force')
    await user.selectOptions(screen.getByLabelText('Second group'), 'unemployed')

    await updateChart(user)
    expect(address()).toMatch(/^\/analysis\/compare\?spec=/)
    const spec = specInAddress('compare') as CompareRequest
    expect(spec.group_a).toEqual({ employment_status: 'employed' })
    expect(spec.group_b).toEqual({ employment_status: 'unemployed' })
    expect(spec.label_a).toBe('Employed')
    expect(spec.label_b).toBe('Unemployed')
  })

  it('compares age groups as bands, the oldest open-ended', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    await user.selectOptions(screen.getByLabelText('Compare by'), 'age')
    await updateChart(user)
    const spec = specInAddress('compare') as CompareRequest
    expect(spec.group_a).toEqual({ age_min: 15, age_max: 24 })
    expect(spec.group_b).toEqual({ age_min: 65 })
    expect([spec.label_a, spec.label_b]).toEqual(['Ages 15–24', 'Ages 65 and over'])
  })

  it('refuses to compare a group with itself', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    await user.selectOptions(screen.getByLabelText('Second group'), 'male')
    await updateChart(user)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Before updating the chart: Choose two different groups to compare.',
    )
    expect(address()).toBe('/explore')
  })

  it('builds custom groups with the full filters, starting from the current pair', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    await user.selectOptions(screen.getByLabelText('Compare by'), 'custom')

    const groupA = screen.getByRole('group', { name: 'Group A' })
    const groupB = screen.getByRole('group', { name: 'Group B' })
    expect(within(groupA).getByLabelText('Sex')).toHaveValue('male')
    expect(within(groupA).getByLabelText('Name')).toHaveValue('Men')
    await addFilter(user, 'employment_status', groupB)
    await user.selectOptions(within(groupB).getByLabelText('Employment'), 'employed')
    await user.clear(within(groupB).getByLabelText('Name'))
    await user.type(within(groupB).getByLabelText('Name'), 'Working women')

    await updateChart(user)
    const spec = specInAddress('compare') as CompareRequest
    expect(spec.group_a).toEqual({ sex: 'male' })
    expect(spec.group_b).toEqual({ sex: 'female', employment_status: 'employed' })
    expect(spec.label_b).toBe('Working women')
  })
})

describe('several years combined, from a shared link (review round 5: no "More options")', () => {
  it('shows a link’s combined years where the years are, and sends them', async () => {
    const user = userEvent.setup()
    const spec: EstimateRequest = { activity: { preset: 'sleep' }, years: [2022, 2023] }
    renderChart(`/explore?op=estimate&spec=${encodeSpec(spec)}`)
    await waitForControls()
    const years = screen.getByRole('group', { name: 'Years to combine' })
    expect(within(years).getByRole('checkbox', { name: '2022' })).toBeChecked()
    expect(within(years).getByRole('checkbox', { name: '2023' })).toBeChecked()
    await user.click(within(years).getByRole('checkbox', { name: '2024' }))
    await updateChart(user)
    const asked = specInAddress('estimate')
    expect(asked.years).toEqual([2022, 2023, 2024])
    expect(asked.weights).toBe('multiyear')
  })

  it('goes back to one year, the latest combined, from the years themselves', async () => {
    const user = userEvent.setup()
    const spec: EstimateRequest = { activity: { preset: 'sleep' }, years: [2022, 2023] }
    renderChart(`/explore?op=estimate&spec=${encodeSpec(spec)}`)
    await waitForControls()
    await user.click(screen.getByRole('button', { name: 'Use one year instead' }))
    expect(screen.getByLabelText('Year')).toHaveValue('2023')
  })

  it('combines 2020 only with 2019, under the 2020 weights', async () => {
    const user = userEvent.setup()
    const spec: EstimateRequest = { activity: { preset: 'sleep' }, years: [2019, 2020] }
    renderChart(`/explore?op=estimate&spec=${encodeSpec(spec)}`)
    await waitForControls()
    const years = screen.getByRole('group', { name: 'Years to combine' })
    await user.click(within(years).getByRole('checkbox', { name: '2021' }))
    await updateChart(user)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /2020 can be combined only with 2019/,
    )
    await user.click(within(years).getByRole('checkbox', { name: '2021' }))
    await updateChart(user)
    const asked = specInAddress('estimate')
    expect(asked.years).toEqual([2019, 2020])
    expect(asked.weights).toBe('pandemic')
  })
})

describe('prefilling from a shared analysis', () => {
  it('opens a link to the earlier builder as its chart, with its controls', async () => {
    const spec: EstimateRequest = {
      measure: 'participation_rate',
      activity: { include: ['120303', '120304'], label: 'Watching TV' },
      years: [2024],
      population: { sex: 'female' },
      weights: 'multiyear',
      variance: 'replicate',
      confidence_level: 0.95,
    }
    renderChart(`/explore?op=estimate&spec=${encodeSpec(spec)}`)
    await waitForControls()
    // One address per chart: the earlier builder's link becomes the chart's own.
    expect(address()).toBe(analysisPath('estimate', spec, null))
    expect(screen.getByRole('button', { name: 'Activity Watching TV' })).toBeInTheDocument()
    expect(screen.getByLabelText('Show')).toHaveValue('participation_rate')
    expect(screen.getByLabelText('Year')).toHaveValue('2024')
    expect(screen.getByLabelText('Sex')).toHaveValue('female')
  })

  it('reads a link’s group names from before review round 6 as "Children at home" (D10)', async () => {
    const spec: CompareRequest = {
      measure: 'average_minutes_per_day',
      activity: { preset: 'household_activities_bls_table' },
      years: [2025],
      group_a: { has_household_children: true },
      group_b: { has_household_children: false },
      label_a: 'With household children',
      label_b: 'Without household children',
    }
    renderChart(`/explore?op=compare&spec=${encodeSpec(spec)}`)
    await waitForControls()
    expect(screen.getByLabelText('Compare by')).toHaveValue('has_household_children')
    expect(screen.getByLabelText(/First group/)).toHaveDisplayValue('With children at home')
    expect(screen.getByLabelText(/Second group/)).toHaveDisplayValue('Without children at home')
  })

  /** base64url of `spec` exactly as written (wrong types included). */
  function rawSpec(spec: object): string {
    return btoa(JSON.stringify(spec))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  }
  const UNUSABLE = /could not be opened, so this is the site's first chart instead/

  // Review round 2: wrongly typed fields crashed the page (an object preset,
  // include list or label reached React as a child) or made Analyze throw
  // (a numeric label_a), and a malformed link silently became the default.
  it.each([
    ['estimate', { activity: { preset: { a: 1 } }, years: [2023] }],
    ['estimate', { activity: { include: [{ a: 1 }] }, years: [2023] }],
    ['estimate', { activity: { include: ['01'], label: { a: 1 } }, years: [2023] }],
    [
      'compare',
      {
        activity: { preset: 'sleep' },
        group_a: { sex: 'male' },
        group_b: { sex: 'female' },
        label_a: 7,
        label_b: 'B',
        years: [2023],
      },
    ],
    [
      'compare',
      {
        activity: { preset: 'sleep' },
        group_a: 'men',
        group_b: { sex: 'female' },
        years: [2023],
      },
    ],
  ] as const)(
    'an unusable %s prefill link says so and shows the first chart',
    async (op, spec) => {
      renderChart(`/explore?op=${op}&spec=${rawSpec(spec)}`)
      await waitForControls()
      expect(screen.getByText(UNUSABLE)).toBeInTheDocument()
      expect(await screen.findByRole('region', { name: 'Trend' })).toBeInTheDocument()
      expect(sent[0]).toMatchObject({
        operation: 'trend',
        body: { activity: { preset: 'sleep' } },
      })
    },
  )

  it('a usable prefill link shows no such note', async () => {
    renderChart(
      `/explore?op=estimate&spec=${rawSpec({ activity: { preset: 'sleep' }, years: [2023] })}`,
    )
    await waitForControls()
    expect(screen.queryByText(UNUSABLE)).not.toBeInTheDocument()
  })
})

describe('the site’s weights and confidence interval (review round 5)', () => {
  it('offers no weights, interval or "More options" to choose', async () => {
    renderChart()
    await waitForControls()
    expect(screen.queryByText('More options')).not.toBeInTheDocument()
    expect(screen.queryByText(/weights/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/likely range|confidence/i)).not.toBeInTheDocument()
  })

  it('sends a link’s analysis with a 95% interval and the weights its year needs', async () => {
    const user = userEvent.setup()
    const spec: EstimateRequest = {
      activity: { preset: 'sleep' },
      years: [2019],
      weights: 'pandemic',
      variance: 'none',
      confidence_level: 0.975,
    }
    renderChart(`/explore?op=estimate&spec=${encodeSpec(spec)}`)
    await waitForControls()
    await updateChart(user)
    const asked = specInAddress('estimate') as EstimateRequest
    expect(asked).toMatchObject({
      years: [2019],
      weights: 'multiyear',
      variance: 'replicate',
      confidence_level: 0.95,
    })
  })

  it('weights 2020 for 2020, and other years with the standard weights', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await chooseOneNumber(user)
    await user.selectOptions(screen.getByLabelText('Year'), '2020')
    expect(
      screen.getByText('Data collection was paused during the Spring of 2020'),
    ).toBeInTheDocument()
    await updateChart(user)
    const asked = specInAddress('estimate') as EstimateRequest
    expect(asked).toMatchObject({ years: [2020], weights: 'pandemic' })
  })
})

describe('shared filters of a comparison (review round 3)', () => {
  // "Filters must never be active yet invisible": the comparison's filters
  // for both groups restrict both, so each one set is always on screen.
  function sharedGroup(): HTMLElement {
    return screen.getByRole('group', { name: 'Both groups' })
  }

  it('a prefilled shared filter is shown', async () => {
    const spec: CompareRequest = {
      activity: { preset: 'sleep' },
      years: [2025],
      population: { age_min: 65 },
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'Men',
      label_b: 'Women',
    }
    renderChart(`/explore?op=compare&spec=${encodeSpec(spec)}`)
    await waitForControls()
    expect(within(sharedGroup()).getByLabelText('Age')).toHaveValue('65+')
    // Men vs women opens as the simple choice it is.
    expect(screen.getByLabelText('Compare by')).toHaveValue('sex')
  })

  it('a link whose groups are not one simple choice opens in the custom editors', async () => {
    const spec: CompareRequest = {
      activity: { preset: 'sleep' },
      years: [2025],
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'Dads',
      label_b: 'Moms',
    }
    renderChart(`/explore?op=compare&spec=${encodeSpec(spec)}`)
    await waitForControls()
    // Its own names stay visible and editable, never sent unseen.
    expect(screen.getByLabelText('Compare by')).toHaveValue('custom')
    const groupA = screen.getByRole('group', { name: 'Group A' })
    expect(within(groupA).getByLabelText('Name')).toHaveValue('Dads')
  })

  it('a shared filter on the compared dimension opens the custom editors', async () => {
    const spec: CompareRequest = {
      activity: { preset: 'sleep' },
      years: [2025],
      population: { sex: 'female' },
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'Men',
      label_b: 'Women',
    }
    renderChart(`/explore?op=compare&spec=${encodeSpec(spec)}`)
    await waitForControls()
    expect(screen.getByLabelText('Compare by')).toHaveValue('custom')
    expect(within(sharedGroup()).getByLabelText('Sex')).toHaveValue('female')
  })

  it('filters carried over from an estimate stay visible after switching to compare', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await chooseOneNumber(user)
    await addFilter(user, 'age')
    await user.selectOptions(screen.getByLabelText('Age'), '65+')
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    expect(within(sharedGroup()).getByLabelText('Age')).toHaveValue('65+')

    await updateChart(user)
    const asked = specInAddress('compare') as CompareRequest
    expect(asked.population).toEqual({ age_min: 65 })
  })

  it('clearing a carried-over filter keeps its row until it is removed', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await chooseOneNumber(user)
    await addFilter(user, 'age')
    await user.selectOptions(screen.getByLabelText('Age'), '65+')
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    // A new filter list: the row is there because the filter is set...
    await user.selectOptions(within(sharedGroup()).getByLabelText('Age'), 'other')
    fireEvent.change(within(sharedGroup()).getByLabelText('Minimum age'), {
      target: { value: '' },
    })
    // ...and stays while it is edited, empty or not.
    expect(within(sharedGroup()).getByLabelText('Minimum age')).toHaveValue(null)
    await user.click(
      within(sharedGroup()).getByRole('button', { name: 'Remove the age filter' }),
    )
    expect(within(sharedGroup()).queryByLabelText('Minimum age')).not.toBeInTheDocument()
  })

  it('says both groups are everyone when no shared filter is set', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Two groups' }))
    expect(sharedGroup()).toHaveTextContent('Everyone age 15 and over.')
  })
})

describe('the chart and its controls on one page (review round 7)', () => {
  const women: EstimateRequest = {
    measure: 'average_minutes_per_day',
    activity: { preset: 'sleep' },
    years: [2025],
    population: { sex: 'female' },
    weights: 'multiyear',
    variance: 'replicate',
    confidence_level: 0.95,
  }

  it('asks for nothing until "Update chart", then only for the new chart', async () => {
    const user = userEvent.setup()
    renderChart(analysisPath('estimate', women, null))
    await screen.findByRole('region', { name: 'Estimate' })
    await waitForControls()
    expect(sent).toHaveLength(1)
    await user.selectOptions(screen.getByLabelText('Year'), '2024')
    await user.selectOptions(screen.getByLabelText('Show'), 'participation_rate')
    expect(sent).toHaveLength(1)
    await updateChart(user)
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]?.body).toMatchObject({ years: [2024], measure: 'participation_rate' })
    // The chart's address is new; the controls are where they were.
    expect(specInAddress('estimate').years).toEqual([2024])
    expect(screen.getByLabelText('Year')).toHaveValue('2024')
  })

  it('leaves the focus on the button and says which chart is ready', async () => {
    const user = userEvent.setup()
    renderChart(analysisPath('estimate', women, null))
    await waitForControls()
    await user.selectOptions(screen.getByLabelText('Year'), '2024')
    await updateChart(user)
    expect(screen.getByRole('button', { name: 'Update chart' })).toHaveFocus()
    expect(
      await screen.findByText(/^Chart ready: Sleeping\. .*Women.* 2024$/),
    ).toBeInTheDocument()
  })

  it('does not run the chart again when nothing has changed', async () => {
    const user = userEvent.setup()
    renderChart(analysisPath('estimate', women, null))
    await screen.findByRole('region', { name: 'Estimate' })
    await waitForControls()
    const before = address()
    await updateChart(user)
    expect(address()).toBe(before)
    expect(sent).toHaveLength(1)
  })

  it('Back sets the controls to the chart it goes back to', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await addFilter(user, 'sex')
    await user.selectOptions(screen.getByLabelText('Sex'), 'female')
    await updateChart(user)
    expect(address()).toMatch(/^\/analysis\/trend\?spec=/)
    expect(screen.getByLabelText('Sex')).toHaveValue('female')

    await user.click(screen.getByRole('button', { name: 'test-go-back' }))
    expect(address()).toBe('/explore')
    await waitForControls()
    expect(screen.queryByLabelText('Sex')).not.toBeInTheDocument()
  })

  it('a link to another chart sets the controls to it, unsent choices included', async () => {
    const user = userEvent.setup()
    renderChart(
      analysisPath('estimate', women, null),
      analysisPath('estimate', { ...women, population: { sex: 'male' }, years: [2023] }, null),
    )
    await waitForControls()
    await user.selectOptions(screen.getByLabelText('Year'), '2024')
    await user.click(screen.getByRole('link', { name: 'test-another-chart' }))
    expect(screen.getByLabelText('Year')).toHaveValue('2023')
    expect(screen.getByLabelText('Sex')).toHaveValue('male')
  })

  it('a trend’s skipped years are said to be filled in, and only if it is updated', async () => {
    const user = userEvent.setup()
    const trend: TrendRequest = { ...women, population: {}, years: [2021, 2023, 2025] }
    renderChart(analysisPath('trend', trend, null))
    await waitForControls()
    expect(await screen.findByText(/This link leaves out some years/)).toBeInTheDocument()
    expect(sent[0]?.body.years).toEqual([2021, 2023, 2025])
    await updateChart(user)
    expect(specInAddress('trend').years).toEqual([2021, 2022, 2023, 2024, 2025])
  })

  it('on a phone the chart comes first, under a line that leads to the controls', async () => {
    narrowScreen()
    const user = userEvent.setup()
    renderChart(analysisPath('estimate', women, null))
    const chart = await screen.findByRole('region', { name: 'Estimate' })
    await waitForControls()
    const change = screen.getByRole('button', { name: 'Change this chart' })
    expect(change.closest('.chart-bar')).toHaveTextContent('Sleeping · Women · 2025')
    const controls = screen.getByRole('region', { name: 'Change this chart' })
    const follows = Node.DOCUMENT_POSITION_FOLLOWING
    expect(change.compareDocumentPosition(chart) & follows).toBeTruthy()
    expect(chart.compareDocumentPosition(controls) & follows).toBeTruthy()
    await user.click(change)
    expect(within(controls).getByRole('heading', { name: 'Change this chart' })).toHaveFocus()
  })
})

describe('capability discovery (review finding: no hard-coded measures)', () => {
  it('renders only the measures the API reports', async () => {
    server.use(
      http.get(api('/meta'), () =>
        HttpResponse.json({
          ...metaFixture,
          capabilities: {
            ...metaFixture.capabilities,
            measures: metaFixture.capabilities.measures.filter(
              (measure) => measure.name === 'average_minutes_per_day',
            ),
          },
        }),
      ),
    )
    renderChart()
    await waitForControls()
    expect(
      within(screen.getByLabelText('Show'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Average time per day'])
  })

  it('ignores a future measure the UI does not know', async () => {
    server.use(
      http.get(api('/meta'), () =>
        HttpResponse.json({
          ...metaFixture,
          capabilities: {
            ...metaFixture.capabilities,
            measures: [
              ...metaFixture.capabilities.measures,
              {
                name: 'median_minutes_per_day',
                unit: 'minutes_per_day',
                description: 'future',
              },
            ],
          },
        }),
      ),
    )
    renderChart()
    await waitForControls()
    expect(screen.queryByRole('option', { name: /median/i })).not.toBeInTheDocument()
    // The known measures are unaffected.
    expect(screen.getByLabelText('Show')).toHaveValue('average_minutes_per_day')
  })
})

describe('a trend split into groups (like the Shiny app)', () => {
  it('draws one line per group: the link names the split beside the spec', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Over time' }))
    await user.selectOptions(screen.getByLabelText('Separate lines for'), 'employment_status')
    const groups = screen.getByRole('group', { name: 'Groups' })
    // Every group starts shown; the split dimension leaves the filters.
    expect(within(groups).getAllByRole('checkbox', { checked: true })).toHaveLength(3)
    expect(screen.queryByLabelText('Employment')).not.toBeInTheDocument()
    await user.click(within(groups).getByRole('checkbox', { name: 'Unemployed' }))

    await updateChart(user)
    expect(address()).toMatch(
      /^\/analysis\/trend\?spec=[\w-]+&split=employment_status&groups=employed,not_in_labor_force$/,
    )
    // The spec itself is the plain trend, filter-free on the split dimension.
    expect(specInAddress('trend').population).toEqual({})
  })

  it('needs at least two groups to draw', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.click(screen.getByRole('radio', { name: 'Over time' }))
    await user.selectOptions(screen.getByLabelText('Separate lines for'), 'sex')
    await user.click(screen.getByRole('checkbox', { name: 'Women' }))
    await updateChart(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose at least two groups to show.')
    expect(address()).toBe('/explore')
  })

  it('reopens a split link with its groups', async () => {
    const spec: EstimateRequest = { activity: { preset: 'sleep' }, years: [2023, 2024, 2025] }
    renderChart(`/explore?op=trend&spec=${encodeSpec(spec)}&split=age&groups=15-24,65%2B`)
    await waitForControls()
    expect(screen.getByLabelText('Separate lines for')).toHaveValue('age')
    expect(screen.getByRole('checkbox', { name: 'Ages 15–24' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Ages 65 and over' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Ages 25–34' })).not.toBeChecked()
  })

  it('a split this release does not offer opens no chart, and says why', async () => {
    const spec: EstimateRequest = { activity: { preset: 'sleep' }, years: [2025] }
    renderChart(`/explore?op=trend&spec=${encodeSpec(spec)}&split=sex&groups=male,other`)
    expect(
      await screen.findByText(
        'It splits the trend into groups that this data release does not offer.',
      ),
    ).toBeInTheDocument()
    expect(sent).toHaveLength(0)
  })
})

describe('a trend’s years (review round 6)', () => {
  it('offers only ranges that run forwards', async () => {
    const user = userEvent.setup()
    renderChart()
    await waitForControls()
    await user.selectOptions(screen.getByLabelText('From'), '2015')
    const to = Array.from((screen.getByLabelText('To') as HTMLSelectElement).options).map(
      (option) => Number(option.value),
    )
    expect(Math.min(...to)).toBe(2015)
    await user.selectOptions(screen.getByLabelText('To'), '2018')
    const from = Array.from((screen.getByLabelText('From') as HTMLSelectElement).options).map(
      (option) => Number(option.value),
    )
    expect(Math.max(...from)).toBe(2018)
  })
})
