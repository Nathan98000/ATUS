#!/usr/bin/env node
/**
 * Draws public/share-image.png, the picture a shared link shows
 * (src/deploy/shareImage.ts): the site's own sleep trend, as the result page
 * shows it, at 1200×630 without the page around it. Its numbers are the
 * API's, so draw it again when a survey year is added.
 *
 * Usage: node scripts/share-image.mjs [siteOrigin]   (default: http://localhost:5173)
 * Needs the site running there (`npm run dev`) over an API with the full data.
 */
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const origin = process.argv[2] ?? 'http://localhost:5173'
const OUTPUT = fileURLToPath(new URL('../public/share-image.png', import.meta.url))
const SIZE = { width: 1200, height: 630 }

/** The card alone, filling the picture; the small print is only its source. */
const STYLE = `
  .site-header, .site-footer, .controls, .chart-bar, .analysis-actions, .workspace__note, .chart-footnote > :not(.chart-source) { display: none !important; }
  main, .workspace { display: block !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .result-card { box-sizing: border-box; width: 1200px; height: 630px; padding: 38px 56px 0 !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
  .analysis-header { margin-bottom: 8px !important; }
  .analysis-header h1 { font-size: 27px !important; }
  .analysis-header__details { font-size: 20px !important; }
  .result-lead { font-size: 40px !important; line-height: 1.14 !important; max-width: none !important; margin-bottom: 12px !important; }
  .chart-tick { font-size: 15px !important; }
  .chart-end-label { font-size: 18px !important; }
  .chart-footnote { margin-top: 10px !important; padding-top: 0 !important; border: 0 !important; font-size: 18px !important; }
  .chart-source a { color: inherit !important; text-decoration: none !important; }
`

const browser = await chromium.launch()
try {
  // The site's Content-Security-Policy would refuse the added styles.
  const page = await browser.newPage({ viewport: SIZE, bypassCSP: true })
  const { data } = await (await page.request.get(`${origin}/api/v1/meta`)).json()
  const spec = {
    activity: { preset: 'sleep' },
    measure: 'average_minutes_per_day',
    years: data.years,
  }
  const encoded = Buffer.from(JSON.stringify(spec)).toString('base64url')
  await page.goto(`${origin}/analysis/trend?spec=${encoded}`)
  await page
    .getByText('Chart ready.', { exact: true })
    .waitFor({ state: 'attached', timeout: 90_000 })
  await page.addStyleTag({ content: STYLE })
  await page.evaluate(() => document.fonts.ready)
  // The chart follows its container's width.
  await page.waitForTimeout(500)
  await page.screenshot({ path: OUTPUT, clip: { x: 0, y: 0, ...SIZE } })
  process.stdout.write(`${await page.locator('.result-lead').textContent()}\n`)
} finally {
  await browser.close()
}
