/**
 * 2020 in a trend. The multi-year weights have no 2020 (collection paused
 * March 18 – May 9, 2020), so the page draws 2020 from its partial-year
 * estimate under the pandemic weights: a hollow point reached by a dotted
 * connector, with a note, never an interpolated or zero value. A year with no estimate at all would still be
 * a labeled gap (src/pages/ChartPage.test.tsx covers that fallback).
 */
import { expect, test, withoutSnapshot } from './fixtures'

import { CORE, analysisUrl } from './helpers'

/** The controls' note beside the year 2020, in the owner's words. */
const PAUSED_NOTE = 'Data collection was paused during the Spring of 2020'

test(
  '2020 renders as a hollow partial-year point, explained in the small print',
  CORE,
  async ({ page }) => {
    // The requests themselves are checked: in stack mode the snapshot would
    // answer the prewarmed 2020 estimate without one.
    await withoutSnapshot(page)
    const partial = page.waitForRequest(
      (request) =>
        request.url().endsWith('/api/v1/analysis/estimate') &&
        request.postDataJSON()?.weights === 'pandemic',
    )
    // The page opens on this very chart, every year (review round 7).
    await page.goto('/explore')
    await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()

    await page.getByRole('radio', { name: 'Over time' }).click()
    await page.getByLabel('From', { exact: true }).selectOption('2019')
    await page.getByLabel('To', { exact: true }).selectOption('2023')
    // The chart says what 2020 is; the controls do not (review round 4).
    await expect(page.getByText(PAUSED_NOTE)).toHaveCount(0)

    await page.getByRole('button', { name: 'Update chart' }).click()
    // 2020 alone, under the pandemic weights.
    expect((await partial).postDataJSON()).toMatchObject({ years: [2020], weights: 'pandemic' })

    // The hollow point, on the line, and its explanation in plain language.
    await expect(page.getByTestId('point-2020')).toHaveClass(/is-partial/, { timeout: 15_000 })
    await expect(page.getByTestId('unavailable-2020')).toHaveCount(0)
    await expect(page.getByTestId('partial-note')).toHaveText(
      '2020 (hollow point) data was not collected for the full year',
    )
    // 2019 reaches 2020 by a dotted connector, not the line itself; 2023 is
    // alone after the years this fixture release does not have.
    await expect(page.getByTestId('point-2019')).toBeVisible()
    await expect(page.getByTestId('point-2023')).toBeVisible()
    expect(await page.getByTestId('trend-line-connector').count()).toBe(1)
    expect(await page.getByTestId('trend-line-segment').count()).toBe(0)

    // The table for screen readers names 2020 a partial year, with its value:
    // 2019 (240 min), 2020 (240 min, pandemic weights) and 2023 (75 min).
    const row = page.getByRole('rowheader', { name: '2020 (partial year)' }).locator('..')
    await expect(row).toContainText('4h')
    await expect(page.getByRole('table')).toContainText('1h 15m')
  },
)

test(
  'the chart is keyboard-inspectable, including the partial year',
  CORE,
  async ({ page }) => {
    await page.goto('/explore')
    await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
    await page.getByRole('radio', { name: 'Over time' }).click()
    await page.getByLabel('From', { exact: true }).selectOption('2019')
    await page.getByLabel('To', { exact: true }).selectOption('2023')
    await page.getByRole('button', { name: 'Update chart' }).click()

    const chart = page.getByRole('application', { name: /Average time per day by year/ })
    await expect(chart).toBeVisible({ timeout: 15_000 })
    // The pointer is still where "Update chart" was; if the chart renders under it,
    // a hover sets the readout's year (WebKit fires mousemove on layout), and
    // the first ArrowRight would then step from that year, not into 2019.
    // A keyboard user's pointer is elsewhere.
    await page.mouse.move(0, 0)
    await chart.press('Escape')
    await chart.focus()
    await page.keyboard.press('ArrowRight')
    // The readout: the value, then the year (240 minutes).
    await expect(chart).toContainText('4h2019')
    await page.keyboard.press('ArrowRight')
    await expect(chart).toContainText('2020 (partial year)')
  },
)

test('a trend split by sex draws one line per group, with a legend', CORE, async ({ page }) => {
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  await page.getByRole('radio', { name: 'Over time' }).click()
  await page.getByLabel('From', { exact: true }).selectOption('2019')
  await page.getByLabel('To', { exact: true }).selectOption('2023')
  await page.getByLabel('Separate lines for').selectOption('sex')
  await expect(page.getByRole('checkbox', { name: 'Men', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Women' })).toBeChecked()

  // One point-estimate trend per group, each with its group's filter.
  const sent: unknown[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/v1/analysis/trend')) sent.push(request.postDataJSON())
  })
  await page.getByRole('button', { name: 'Update chart' }).click()

  await expect(page.locator('.chart-legend')).toContainText('Sex', { timeout: 15_000 })
  await expect(page.locator('.chart-legend')).toContainText('Men')
  await expect(page.locator('.chart-legend')).toContainText('Women')
  await expect(page.getByTestId('series-0')).toBeAttached()
  await expect(page.getByTestId('series-1')).toBeAttached()
  // Each group's 2020 is its partial-year estimate where it has one (this
  // fixture has a 2020 diary for a woman only: the men's line breaks there).
  await expect(page.getByTestId('partial-note')).toBeVisible()
  expect(page.url()).toContain('&split=sex&groups=male,female')
  for (const body of sent as { population: object; variance: string }[]) {
    expect(body.variance).toBe('none')
  }
  // In stack mode the static snapshot may answer instead of the API.
  if (sent.length > 0) {
    expect(sent.map((body) => (body as { population: object }).population)).toEqual([
      { sex: 'male' },
      { sex: 'female' },
    ])
  }
})

test('2020 alone runs under its own partial-year weights (review round 5)', async ({
  page,
}) => {
  // No weights to choose: the controls send the pandemic weights for 2020.
  // The request is checked, so the snapshot (stack mode) is left out, and so
  // is the page's first chart, whose 2020 point is the same request.
  await withoutSnapshot(page)
  await page.goto(analysisUrl('estimate', { activity: { preset: 'sleep' }, years: [2023] }))
  await expect(page.locator('.stat-value')).toBeVisible({ timeout: 15_000 })
  await page.getByLabel('Year', { exact: true }).selectOption('2020')
  await expect(page.getByText(PAUSED_NOTE)).toBeVisible()
  await expect(page.getByText('More options')).toHaveCount(0)
  const sent = page.waitForRequest((request) =>
    request.url().endsWith('/api/v1/analysis/estimate'),
  )
  await page.getByRole('button', { name: 'Update chart' }).click()
  expect((await sent).postDataJSON()).toMatchObject({
    years: [2020],
    weights: 'pandemic',
    variance: 'replicate',
    confidence_level: 0.95,
  })
  // 240 minutes (the fixture's one 2020 diary), with the partial-year caveat.
  await expect(page.locator('.stat-value')).toHaveText('4h', { timeout: 15_000 })
  await expect(page.getByRole('note')).toContainText('not full-year figures')
})
