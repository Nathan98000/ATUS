/**
 * The `test` and `expect` every spec uses, with the two settings that let one
 * suite run in both E2E modes (playwright.config.ts):
 *
 * - **vite-preview mode** (default): the production build behind `vite
 *   preview`, whose /api proxy leads to scripts/e2e_backend.py;
 * - **stack mode** (`E2E_BASE_URL`): the production-mode stack through the
 *   edge (scripts/smoke_stack.sh --edge --e2e), where the Worker, the static
 *   snapshot and the production API's limits are all in the path.
 *
 * In stack mode each test is its own visitor. `wrangler dev` takes
 * `CF-Connecting-IP` from the request when one is sent (Miniflare sets it from
 * the socket only otherwise; Cloudflare's edge overwrites it in production),
 * so every test sends an address of its own from 198.19.0.0/16 (benchmarking
 * addresses, never routable; the edge probe uses 198.18.0.0/16). The
 * production limits stay untouched: the API's 6 new analyses a minute per
 * client and the governor's daily allowance per /24 apply per test, instead
 * of the whole suite counting as one visitor.
 *
 * In both modes every test also collects the Content-Security-Policy and
 * Permissions-Policy violations of every page in its browser context and
 * fails when there is one (`policyErrors`; brief §17 "no console violations
 * in E2E"). Only one journey collected them before review round 2, so a
 * violation on any other page — the compare view, the share and download
 * actions, every error, quota, waking and version page, the boot fallback,
 * the phone layout — would have passed. A test that opens another browser
 * context collects that context's errors itself (`collectPolicyErrors`).
 */
import { createHash } from 'node:crypto'

import { test as base, expect, type Page } from '@playwright/test'

import { dayChartSpecs } from '../src/domain/prewarm'
import { stableStringify } from '../src/utils/stableStringify'
import { collectPolicyErrors } from './helpers'

export { expect } from '@playwright/test'

/** True when the suite runs through the production-mode stack's edge. */
export const STACK_MODE = Boolean(process.env.E2E_BASE_URL)

/** A stable address in 198.19.0.0/16 for one test run (its own /24 in most cases). */
export function visitorAddress(key: string): string {
  let hash = 0x811c9dc5
  for (const char of key) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0
  }
  return `198.19.${hash % 256}.${1 + ((hash >>> 8) % 254)}`
}

export const test = base.extend<{ visitor: string; policyErrors: string[] }>({
  visitor: [
    async ({ context }, use, testInfo) => {
      const address = visitorAddress(
        `${testInfo.project.name}|${testInfo.testId}|${testInfo.retry}|${testInfo.repeatEachIndex}`,
      )
      if (STACK_MODE) await context.setExtraHTTPHeaders({ 'CF-Connecting-IP': address })
      await use(address)
    },
    { auto: true },
  ],
  policyErrors: [
    async ({ context }, use) => {
      const errors = await collectPolicyErrors(context)
      await use(errors)
      expect(errors, 'Content-Security-Policy or Permissions-Policy violations').toEqual([])
    },
    { auto: true },
  ],
})

/**
 * Makes the page ignore the static snapshot, so metadata comes from
 * `/api/v1/...` where a test intercepts it. In vite-preview mode there is no
 * snapshot anyway; in stack mode the SPA would otherwise read `/meta` from
 * `/snap/` and never call the route the test injects a failure into.
 */
export async function withoutSnapshot(page: Page): Promise<void> {
  await page.route('**/snap/current.json', (route) =>
    route.fulfill({ status: 404, contentType: 'text/plain', body: 'no snapshot' }),
  )
}

/**
 * Gives the page a static snapshot that holds the home page's whole day and
 * nothing else (vite-preview mode has none, and the stack's is made from
 * fixture diaries): thirteen estimates that add up to 24 hours, under the
 * very keys the page asks for. Metadata still comes from the API.
 */
export async function withWholeDay(page: Page): Promise<void> {
  const meta = await page.request.get('/api/v1/meta')
  const dataVersion = meta.headers()['x-data-version'] ?? ''
  const { data } = (await meta.json()) as { data: { years: number[] } }
  const snapshotId = 'e2e0wholeday-0123456789abcdef'
  const path = '/api/v1/analysis/estimate'
  // Sleeping first and long, as in life; the rest shares what is left.
  const files = dayChartSpecs(data.years).map(({ estimate }, index, all) => ({
    key: createHash('sha256')
      .update(`${path}?\n${stableStringify(estimate)}`)
      .digest('hex'),
    value: index === 0 ? 540 : 900 / (all.length - 1),
  }))
  await page.route('**/snap/current.json', (route) =>
    route.fulfill({
      json: { snapshot_id: snapshotId, data_version: dataVersion, api_version: 'v1' },
    }),
  )
  await page.route(`**/snap/${snapshotId}/manifest.json`, (route) =>
    route.fulfill({
      json: {
        snapshot_id: snapshotId,
        data_version: dataVersion,
        get: {},
        post: Object.fromEntries(
          files.map(({ key }) => [key, { path, file: `post/${key}.json` }]),
        ),
      },
    }),
  )
  await page.route(`**/snap/${snapshotId}/post/*.json`, (route) => {
    const file = files.find(({ key }) => route.request().url().includes(key))
    return route.fulfill({
      json: { estimate: { value: file?.value, unit: 'minutes_per_day' } },
    })
  })
}
