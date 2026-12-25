/**
 * Automated accessibility checks (axe) on the main screens, plus a
 * keyboard-only pass through the primary workflow. Automated tooling is a
 * floor, not a ceiling — component tests cover widget-specific semantics.
 */
import { expect, test, withWholeDay } from './fixtures'

import { analyze, chooseOneNumber, expectNoSeriousViolations, setAge } from './helpers'

test('home page has no serious axe violations', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Explore how Americans/ })).toBeVisible()
  await expectNoSeriousViolations(page)
})

test('the home page’s whole day has no serious axe violations, and its bars open trends', async ({
  page,
}) => {
  await withWholeDay(page)
  await page.goto('/')
  const chart = page.getByRole('region', { name: 'Where an average day goes' })
  await expect(chart.getByRole('listitem')).toHaveCount(13, { timeout: 15_000 })
  await expect(chart).toContainText('The bars add up to 24 hours.')
  await expectNoSeriousViolations(page)

  // A whole row is the link, reached and followed from the keyboard.
  await chart.getByRole('link', { name: /^Sleeping 9h/ }).press('Enter')
  await expect(page).toHaveURL(/\/analysis\/trend\?spec=/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Sleeping/)
})

test('explorer has no serious axe violations', async ({ page }) => {
  await page.goto('/explore')
  // The controls and the first chart: their headings are there while they load.
  await expect(page.getByRole('button', { name: 'Update chart' })).toBeVisible()
  await expect(page.getByTestId('point-2020')).toBeVisible({ timeout: 15_000 })
  await expectNoSeriousViolations(page)

  // What the chart's activity is made of, over the page.
  await page.getByRole('button', { name: 'What’s included' }).click()
  await expect(page.getByRole('dialog', { name: 'What’s in sleeping' })).toBeVisible()
  await expectNoSeriousViolations(page)
  await page.keyboard.press('Escape')

  // A search that finds nothing: a listbox with a button after it (review round 7).
  await page.getByRole('button', { name: /^Activity / }).click()
  await page.getByLabel('Search activities').fill('texas')
  await expect(page.getByText('No activity matches “texas”.')).toBeVisible()
  await expectNoSeriousViolations(page)
  await page.getByRole('button', { name: 'Browse all categories' }).click()
  await expect(page.getByRole('heading', { name: 'All categories' })).toBeFocused()
  await expectNoSeriousViolations(page)

  // A category, opened in the list's place, with a group of it open.
  await page
    .getByRole('list', { name: 'All categories' })
    .getByRole('button', { name: 'Personal care, including sleep' })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Personal care, including sleep' }),
  ).toBeFocused()
  await page.getByRole('button', { name: /activities in Sleeping$/ }).click()
  await expectNoSeriousViolations(page)

  // Every kind of field the controls have: two groups with filters of their own.
  await page.keyboard.press('Escape')
  await page.getByRole('radio', { name: 'Two groups' }).click()
  await page.getByLabel('Compare by').selectOption('custom')
  await expect(page.getByRole('group', { name: 'Group B' })).toBeVisible()
  await expectNoSeriousViolations(page)
})

test('the About page, with its privacy and logging statement, has no serious axe violations', async ({
  page,
}) => {
  await page.goto('/about')
  await expect(page.getByRole('heading', { name: 'Your privacy' })).toBeVisible()
  // The full account of what is logged, one click under its summary (review round 6).
  await page.getByText('Everything that is logged, and for how long').click()
  await expect(
    page.getByText('Request bodies are never logged.', { exact: false }),
  ).toBeVisible()
  await expectNoSeriousViolations(page)
})

test('estimate, trend and compare results have no serious axe violations', async ({ page }) => {
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()
  await chooseOneNumber(page)
  await setAge(page, 25, 54)
  await page.getByLabel('Year', { exact: true }).selectOption('2023')
  await analyze(page)
  await expect(page.locator('.stat-value')).toHaveText('2h 30m', { timeout: 15_000 })
  await expectNoSeriousViolations(page)

  await page.goto('/explore')
  await page.getByRole('radio', { name: 'Over time' }).click()
  await page.getByLabel('From', { exact: true }).selectOption('2019')
  await analyze(page)
  await expect(page.getByTestId('point-2020')).toBeVisible({ timeout: 15_000 })
  await expectNoSeriousViolations(page)

  await page.goto('/explore')
  await page.getByRole('radio', { name: 'Two groups' }).click()
  // Men vs women, the default comparison.
  await page.getByLabel('Year', { exact: true }).selectOption('2023')
  await analyze(page)
  await expect(page.getByTestId('difference')).toBeVisible({ timeout: 15_000 })
  await expectNoSeriousViolations(page)
})

test('the primary workflow is keyboard-operable', async ({ page }) => {
  // In-app navigation moves focus to the new page's heading, so the change of
  // page is announced and Tab continues from it (review round 2: focus
  // stayed on <body>).
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Make a chart' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Make a chart' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Update chart' })).toBeVisible()

  // Open the activity picker and select via keyboard only.
  await page.getByRole('button', { name: /^Activity / }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Search activities')).toBeFocused()
  await page.keyboard.type('sleep')
  await page.keyboard.press('Enter') // first option: the "Sleeping" preset
  // Focus returned to the toggle for a coherent tab order.
  await expect(page.getByRole('button', { name: 'Activity Sleeping' })).toBeFocused()

  // One number, from the kinds of chart with the arrow keys (the page
  // opens on "Over time", the first of them).
  await page.getByRole('radio', { name: 'Over time' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'One number' })).toBeChecked()

  // Draw it with the keyboard: focus stays on the button, beside the chart,
  // through the new address and its rewrite to the canonical spec, and a live
  // region says which chart is ready (review round 7).
  const update = page.getByRole('button', { name: 'Update chart' })
  await update.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/analysis\/estimate\?spec=/)
  await expect(page.locator('.stat-value')).toHaveText('1h 15m', { timeout: 15_000 })
  await expect(page.getByText(/^Chart ready: Sleeping\./)).toBeAttached()
  await expect(update).toBeFocused()

  // On a fresh page load, the skip link is the first tab stop.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Explore how Americans/ })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
})
