/**
 * The primary end-to-end scenario: home → make a chart → search activity →
 * population → year → statistic → update → understand result (spec §138).
 */
import { expect, test } from './fixtures'

import {
  CORE,
  analysisUrl,
  analyze,
  chooseOneNumber,
  pickSleepBySearch,
  setAge,
} from './helpers'

test('a first-time user completes an estimate from the home page', CORE, async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('American Time Use Explorer')
  await expect(
    page.getByRole('heading', { name: /Explore how Americans spend their time/ }),
  ).toBeVisible()

  await page.getByRole('main').getByRole('link', { name: 'Make a chart' }).click()
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  // The page opens on a trend; this visitor wants one number.
  await chooseOneNumber(page)

  // The activity lexicon is discovered from the API and searchable.
  await pickSleepBySearch(page)

  // Population: ages 25–54 (fixture: two respondents qualify).
  await setAge(page, 25, 54)

  // Years come from /meta (fixture data release has 2019, 2020, 2023).
  await page.getByLabel('Year', { exact: true }).selectOption('2023')

  // Statistic: default "Average time per day" is already selected.
  await expect(page.getByLabel('Show', { exact: true })).toHaveValue('average_minutes_per_day')

  await analyze(page)

  // Result: 150.0 minutes = 2h 30m, SE 8.33, n=2 (hand-computable).
  await expect(page.locator('.stat-value')).toHaveText('2h 30m')
  await expect(page.getByText('per day, averaged over everyone')).toBeVisible()
  // Without its interval, 133.7 to 166.3 minutes (the owner's choice).
  await expect(page.locator('.result-card')).not.toContainText(/confidence|95%|2h 14m/)
  // The figure puts it in proportion: a stretch of one 24-hour day.
  await expect(page.getByRole('img', { name: '2h 30m out of 24 hours' })).toBeVisible()
  // The small print names the sample on its own line, and the source.
  await expect(page.getByText("Based on 2 people's responses.")).toBeVisible()
  await expect(page.getByText('How was this calculated?')).toHaveCount(0)

  // The URL is shareable and the title describes the analysis.
  expect(page.url()).toContain('/analysis/estimate?spec=')
  await expect(page).toHaveTitle(/Sleeping — Ages 25–54 — 2023/)
})

test('the loading state announces the calculation', async ({ page }) => {
  // Delay the response enough to observe the loading state: the API's, and in
  // stack mode the static snapshot's, which holds this default analysis (read
  // in milliseconds, the state could vanish before the first check).
  for (const url of ['**/api/v1/analysis/estimate', '**/snap/*/post/*.json']) {
    await page.route(url, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600))
      await route.continue()
    })
  }
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  await chooseOneNumber(page)
  await analyze(page)
  await expect(page.getByText('Working out the number…').first()).toBeVisible()
  await expect(page.locator('.stat-value')).toBeVisible({ timeout: 15_000 })
})

test('a chart says exactly what its activity is made of', CORE, async ({ page }) => {
  await page.goto(analysisUrl('estimate', { activity: { preset: 'sleep' }, years: [2023] }))
  const included = page.getByRole('button', { name: 'What’s included' })
  const copy = page.getByRole('button', { name: 'Copy link' })
  await expect(included).toBeVisible({ timeout: 15_000 })
  expect((await included.boundingBox())?.y).toBe((await copy.boundingBox())?.y)

  // Opened from the keyboard: its name has the focus, and Escape gives it back.
  const panel = page.getByRole('dialog', { name: 'What’s in sleeping' })
  await included.press('Enter')
  await expect(panel.getByRole('heading', { name: 'What’s in sleeping' })).toBeFocused()
  await expect(panel.getByRole('listitem').filter({ hasText: 'Sleeplessness' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(included).toBeFocused()

  // A click on the page beside it closes it, and does nothing else there.
  await included.click()
  await expect(panel).toBeInViewport({ ratio: 0.99 })
  await page.mouse.click(40, 300)
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.stat-value')).toBeVisible()
})

test(
  'a follow-up question is asked beside the chart (review round 7)',
  CORE,
  async ({ page }) => {
    // As the site writes its links, every setting stated: no note above the chart.
    await page.goto(
      analysisUrl('estimate', {
        measure: 'average_minutes_per_day',
        activity: { preset: 'sleep' },
        years: [2023],
        population: {},
        weights: 'multiyear',
        variance: 'replicate',
        confidence_level: 0.95,
      }),
    )
    const figure = page.locator('.stat-value')
    await expect(figure).toHaveText('1h 15m', { timeout: 15_000 })
    const update = page.getByRole('button', { name: 'Update chart' })
    const year = page.getByLabel('Year', { exact: true })
    // Chart and controls on one screen, side by side.
    for (const part of [figure, year]) await expect(part).toBeInViewport()
    const [controls, card] = [
      await page.locator('.controls').boundingBox(),
      await page.locator('.result-card').boundingBox(),
    ]
    expect((controls?.x ?? 0) + (controls?.width ?? 0)).toBeLessThan(card?.x ?? 0)
    expect(controls?.y).toBe(card?.y)

    // Nothing changes until it is asked for; then the chart does, in place.
    await year.selectOption('2019')
    await expect(page.getByText("The chart doesn't show this yet.")).toBeVisible()
    await expect(figure).toHaveText('1h 15m')
    await update.click()
    await expect(figure).toHaveText('4h', { timeout: 15_000 })
    await expect(year).toHaveValue('2019')
    await expect(page.getByText("The chart doesn't show this yet.")).toHaveCount(0)

    // The activity list opens over the chart, wider than the controls, and
    // closes when the visitor turns to something else.
    await page.getByRole('button', { name: 'Activity Sleeping' }).click()
    const list = page.getByRole('group', { name: 'Choose an activity' })
    await expect(list).toBeInViewport({ ratio: 0.99 })
    expect((await list.boundingBox())?.width ?? 0).toBeGreaterThan(600)
    // So does a category, opened in its place.
    await list
      .getByRole('list', { name: 'All categories' })
      .getByRole('button', { name: 'Personal care, including sleep' })
      .click()
    await expect(list.getByRole('button', { name: /^Everything in/ })).toBeVisible()
    await expect(list).toBeInViewport({ ratio: 0.99 })
    await page.locator('.analysis-header').click({ position: { x: 5, y: 5 } })
    await expect(list).toHaveCount(0)

    // Back is the earlier chart, with its controls.
    await page.goBack()
    await expect(figure).toHaveText('1h 15m', { timeout: 15_000 })
    await expect(year).toHaveValue('2023')
  },
)

test('an estimate can be viewed as a trend across all available years', async ({ page }) => {
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  await chooseOneNumber(page)
  await analyze(page)
  await expect(page.locator('.stat-value')).toBeVisible({ timeout: 15_000 })

  await page.getByRole('link', { name: /View .* trend/ }).click()
  // Fixture years 2019–2023: 2019 and 2023 estimated, 2020 its partial-year point.
  await expect(page.getByTestId('point-2020')).toHaveClass(/is-partial/, { timeout: 15_000 })
  await expect(page.getByTestId('point-2019')).toBeVisible()
  await expect(page.getByTestId('point-2023')).toBeVisible()
})

test('a link to a part of the About page opens it there (review round 6)', async ({ page }) => {
  await page.goto('/about#how-sure')
  const heading = page.getByRole('heading', { name: 'How sure are the numbers?' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()
})
