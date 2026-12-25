/**
 * Post-deploy browser smoke (playwright.deployed.config.ts): a visitor opens
 * the home page and follows a starter link, and a result renders. Works on
 * any release: it checks that estimates are shown, not their values (the
 * statistics are checked by scripts/ops/deploy_smoke.py and
 * scripts/replay_deployed.py). On the deployed site the starter comes from
 * the static snapshot, so the journey sends at most a handful of /api
 * requests; there must be no CSP or Permissions-Policy violation.
 */
import { expect, test } from '@playwright/test'

import { collectPolicyErrors } from '../helpers'

/** /api requests a visitor's first page view may send (the smoke's budget). */
const MAX_API_REQUESTS = 6

test('a home-page starter analysis renders on the deployed site', async ({ page }) => {
  const policyErrors = await collectPolicyErrors(page)
  const apiRequests: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname === '/api' || pathname.startsWith('/api/')) apiRequests.push(pathname)
  })

  await page.goto('/')
  await expect(page).toHaveTitle('American Time Use Explorer')
  // Its accessible name also carries the card's detail and its answer.
  await page.getByRole('link', { name: 'Who watches more TV' }).click()

  await expect(page).toHaveURL(/\/analysis\/compare\?spec=/)
  // A cold origin can take about a minute to wake; the snapshot answers at once.
  const labels = page.locator('.compare-chart__label')
  await expect(labels).toHaveText(['Men', 'Women'], { timeout: 180_000 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Watching TV: Men vs Women')

  expect(policyErrors).toEqual([])
  expect(apiRequests.length).toBeLessThanOrEqual(MAX_API_REQUESTS)
})
