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
  // The builder itself: its heading is there in the loading state too.
  await expect(page.getByRole('button', { name: 'Show chart' })).toBeVisible()
  await expectNoSeriousViolations(page)

  // A search that finds nothing: a listbox with a button after it (review round 7).
  await page.getByRole('button', { name: 'Change activity' }).click()
  await page.getByLabel('Search activities').fill('texas')
  await expect(page.getByText('No activity matches “texas”.')).toBeVisible()
  await expectNoSeriousViolations(page)
  await page.getByRole('button', { name: 'Browse all activities' }).click()
  await expect(page.getByRole('heading', { name: 'Browse all activities' })).toBeFocused()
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
  await page.getByRole('radio', { name: 'Change over time' }).click()
  await page.getByLabel('From', { exact: true }).selectOption('2019')
  await analyze(page)
  await expect(page.getByTestId('point-2020')).toBeVisible({ timeout: 15_000 })
  await expectNoSeriousViolations(page)

  await page.goto('/explore')
  await page.getByRole('radio', { name: 'Compare two groups' }).click()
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
  await expect(page.getByRole('button', { name: 'Show chart' })).toBeVisible()

  // Open the activity picker and select via keyboard only.
  await page.getByRole('button', { name: 'Change activity' }).focus()
  await page.keyboard.press('Enter')
  const search = page.getByLabel('Search activities')
  await search.focus()
  await page.keyboard.type('sleep')
  await page.keyboard.press('Enter') // first option: the "Sleeping" preset
  await expect(page.getByText('Includes sleeping; sleeplessness')).toBeVisible()
  // Focus returned to the toggle for a coherent tab order.
  await expect(page.getByRole('button', { name: 'Change activity' })).toBeFocused()

  // One number, from the analysis types with the arrow keys (the builder
  // opens on "Change over time", the first of them).
  await page.getByRole('radio', { name: 'Change over time' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'One number' })).toBeChecked()

  // Run the analysis with the keyboard: focus lands on the result's heading
  // and stays there when the URL is rewritten to the canonical spec.
  await page.getByRole('button', { name: 'Show chart' }).focus()
  await page.keyboard.press('Enter')
  const resultHeading = page.getByRole('heading', { level: 1 })
  await expect(resultHeading).toBeFocused()
  await expect(resultHeading).toContainText('Sleeping')
  await expect(page.locator('.stat-value')).toHaveText('1h 15m', { timeout: 15_000 })
  await expect(resultHeading).toBeFocused()

  // On a fresh page load, the skip link is the first tab stop.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Explore how Americans/ })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
})
