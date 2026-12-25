/**
 * Mobile viewport (Pixel 7): the core workflow must remain usable —
 * controls below the chart, no horizontal page scrolling, readable results.
 */
import type { Page } from '@playwright/test'

import { expect, test, withWholeDay } from './fixtures'
import { analysisUrl, analyze } from './helpers'

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
}

test('the core workflow works on a phone without horizontal scrolling', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Explore how Americans/ })).toBeVisible()

  const noHorizontalScroll = () => expectNoHorizontalScroll(page)
  await noHorizontalScroll()

  await page.getByRole('main').getByRole('link', { name: 'Make a chart' }).click()
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update chart' })).toBeVisible()
  await noHorizontalScroll()

  await page.getByRole('radio', { name: 'One number' }).click()
  await page.getByLabel('Year', { exact: true }).selectOption('2023')
  await page.getByRole('button', { name: 'Update chart' }).click()
  await expect(page.locator('.stat-value')).toHaveText('1h 15m', { timeout: 15_000 })
  await noHorizontalScroll()

  // The trend chart scales to the viewport.
  await page.goto('/explore')
  await page.getByRole('radio', { name: 'Over time' }).click()
  await page.getByLabel('From', { exact: true }).selectOption('2019')
  await page.getByRole('button', { name: 'Update chart' }).click()
  await expect(page.getByTestId('point-2020')).toBeVisible({ timeout: 15_000 })
  await noHorizontalScroll()

  // Primary actions stay visible on small screens.
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
})

test('comparison groups stack vertically and stay readable', async ({ page }) => {
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  await page.getByRole('radio', { name: 'Two groups' }).click()

  const first = page.getByLabel('First group')
  const second = page.getByLabel('Second group')
  await expect(first).toBeVisible()
  const boxA = await first.boundingBox()
  const boxB = await second.boundingBox()
  // Stacked, not side by side — and wide enough to show their values: they
  // once shrank to 82px and read "Ages" (review round 4).
  expect(boxB?.y ?? 0).toBeGreaterThan((boxA?.y ?? 0) + (boxA?.height ?? 0) - 1)
  expect(boxA?.width ?? 0).toBeGreaterThan(200)
  await page.getByLabel('Compare by').selectOption('age')
  expect((await first.boundingBox())?.width ?? 0).toBeGreaterThan(200)
  await page.getByLabel('Compare by').selectOption('sex')
  await expectNoHorizontalScroll(page)

  await page.getByLabel('Year', { exact: true }).selectOption('2023')
  await page.getByRole('button', { name: 'Update chart' }).click()
  await expect(page.getByTestId('difference')).toBeVisible({ timeout: 15_000 })
})

test('long labels without spaces wrap instead of widening the page (review round 1)', async ({
  page,
}) => {
  // Within the API's limits: activity.label up to 120 characters, label_a
  // and label_b up to 80, any characters — a share link can carry them.
  const label120 = 'W'.repeat(120)
  const activity = { include: ['010101'], label: label120 }

  await page.goto(analysisUrl('estimate', { activity, years: [2023] }))
  await expect(page.locator('.stat-value')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { level: 1 })).toContainText(label120)
  await expectNoHorizontalScroll(page)

  await page.goto(analysisUrl('trend', { activity, years: [2019, 2020, 2023] }))
  await expect(page.getByTestId('point-2020')).toBeVisible({ timeout: 15_000 })
  await expectNoHorizontalScroll(page)

  await page.goto(
    analysisUrl('compare', {
      activity: { preset: 'sleep' },
      years: [2023],
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'M'.repeat(80),
      label_b: 'F'.repeat(80),
    }),
  )
  await expect(page.getByTestId('difference')).toBeVisible({ timeout: 15_000 })
  await expectNoHorizontalScroll(page)
})

test('the chart comes first on a phone, and "Change" leads to its controls (review round 7)', async ({
  page,
}) => {
  await page.goto(analysisUrl('estimate', { activity: { preset: 'sleep' }, years: [2023] }))
  await expect(page.locator('.stat-value')).toBeInViewport({ timeout: 15_000 })
  const bar = page.locator('.chart-bar')
  await expect(bar).toHaveText(/^Sleeping\s· Everyone\s· 2023/)

  // The controls are below the chart; the button brings them up.
  const controls = page.getByRole('region', { name: 'Change this chart' })
  const year = controls.getByLabel('Year', { exact: true })
  await expect(year).toBeVisible()
  await bar.getByRole('button', { name: 'Change this chart' }).click()
  await expect(controls.getByRole('heading', { name: 'Change this chart' })).toBeInViewport()

  // Updating goes back up to the chart, which has the focus.
  await year.selectOption('2019')
  await analyze(page)
  await expect(page.locator('.stat-value')).toHaveText('4h', { timeout: 15_000 })
  await expect(page.locator('.stat-value')).toBeInViewport()
  await expect(bar).toContainText('2019')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
})

test('buttons and menus are tall enough for a finger on a phone (review round 7)', async ({
  page,
}) => {
  /** Controls under 44px in one direction (WCAG 2.5.5); links in text may be. */
  const tooSmall = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          'main button, main select, main input:not([type="radio"], [type="checkbox"]), .site-header nav a, .segment, .split-picker__option',
        ),
      )
        .filter((element) => {
          const box = element.getBoundingClientRect()
          const inText = element.matches('.link-button')
          return box.width > 0 && !inText && (box.height < 43.5 || box.width < 43.5)
        })
        .map((element) => `${element.className} ${element.textContent?.trim().slice(0, 30)}`),
    )
  await page.goto('/explore')
  await expect(page.getByRole('button', { name: 'Update chart' })).toBeVisible()
  await expect(page.getByTestId('point-2020')).toBeVisible({ timeout: 15_000 })

  // What the activity is made of, over the whole screen.
  await page.getByRole('button', { name: 'What’s included' }).click()
  const panel = page.getByRole('dialog', { name: 'What’s in sleeping' })
  await expect(panel).toBeVisible()
  expect((await panel.boundingBox())?.width).toBe(page.viewportSize()?.width)
  expect(await tooSmall()).toEqual([])
  await expectNoHorizontalScroll(page)
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toHaveCount(0)

  await page.getByLabel('Separate lines for').selectOption('sex')
  await page.getByLabel('Add a filter').selectOption('age')
  await page.getByLabel('Age', { exact: true }).selectOption('other')
  await page.getByRole('button', { name: /^Activity / }).click()
  const categories = page.getByRole('list', { name: 'All categories' })
  await expect(categories).toBeVisible()
  expect(await tooSmall()).toEqual([])
  await expectNoHorizontalScroll(page)

  // A category opens in the list's place, from its top.
  await categories.getByRole('button', { name: 'Personal care, including sleep' }).click()
  await expect(page.getByLabel('Search activities')).toBeInViewport()
  await expect(
    page.getByRole('heading', { name: 'Personal care, including sleep' }),
  ).toBeInViewport()
  await page.getByRole('button', { name: /activities in Sleeping$/ }).click()
  expect(await tooSmall()).toEqual([])
  await expectNoHorizontalScroll(page)

  await page.getByRole('radio', { name: 'Two groups' }).click()
  await page.getByLabel('Compare by').selectOption('custom')
  expect(await tooSmall()).toEqual([])
  await expectNoHorizontalScroll(page)
})

test('the home page’s button and first bars are on a phone’s first screen (review round 7)', async ({
  page,
}) => {
  await withWholeDay(page)
  await page.goto('/')
  const chart = page.getByRole('region', { name: 'Where an average day goes' })
  await expect(chart).toBeVisible({ timeout: 15_000 })
  await expectNoHorizontalScroll(page)
  const button = page.getByRole('main').getByRole('link', { name: 'Make a chart' })
  await expect(button).toBeInViewport({ ratio: 1 })
  const sleeping = chart.getByRole('link', { name: /^Sleeping/ })
  await expect(sleeping).toBeInViewport({ ratio: 1 })
  // Rows tall enough to tap (WCAG 2.5.5's 44px).
  expect((await sleeping.boundingBox())?.height).toBeGreaterThanOrEqual(44)
})
