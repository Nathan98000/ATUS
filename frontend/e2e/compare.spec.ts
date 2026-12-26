/**
 * The comparison scenario (spec §139): two groups, API-computed difference,
 * the chart's small print, and a reproducible share link.
 */
import { expect, test } from './fixtures'

import { CORE } from './helpers'

test('configure, run, understand and reshare a comparison', CORE, async ({ page }) => {
  await page.goto('/explore')
  await expect(page.getByRole('heading', { name: 'Make a chart' })).toBeVisible()

  await page.getByRole('radio', { name: 'Two groups' }).click()

  // One choice and two values: men vs women is where a comparison starts.
  await expect(page.getByLabel('Compare by')).toHaveValue('sex')
  await expect(page.getByLabel('First group')).toHaveValue('male')
  await expect(page.getByLabel('Second group')).toHaveValue('female')
  await page.getByLabel('Year', { exact: true }).selectOption('2023')

  await page.getByRole('button', { name: 'Update chart' }).click()

  // Fixture: men 100.0 min (1h 40m), women 66.67 min (1h 7m), beside their bars.
  const values = page.locator('.compare-chart__value')
  await expect(values.first()).toHaveText('1h 40m', { timeout: 15_000 })
  await expect(values.nth(1)).toHaveText('1h 7m')

  // The title says what is compared, not what was found (the owner's choice).
  await expect(page.getByRole('heading', { name: 'Sleeping: Men vs Women' })).toBeVisible()
  // The difference is the API's own, in one data line; the bars show the
  // confidence intervals, the line does not (the owner's choice).
  const difference = page.getByTestId('difference')
  await expect(difference).toHaveText('Difference: 33m more a day for men')

  // Both groups appear in the chart with their labels (never color-only).
  await expect(page.getByRole('img', { name: /Comparison of minutes per day/ })).toBeVisible()

  // How the difference's interval is computed is on the About page (review round 7).
  await expect(page.getByText(/per-replicate|the same survey/)).toHaveCount(0)

  // Reloading the URL reproduces the comparison (stateless share link).
  await page.reload()
  await expect(values.first()).toHaveText('1h 40m', { timeout: 15_000 })
  await expect(page.getByTestId('difference')).toContainText('33m more a day for men')
})
