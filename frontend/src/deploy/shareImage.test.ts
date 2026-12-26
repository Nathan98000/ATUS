import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { SHARE_IMAGE, withShareImageOrigin } from './shareImage'

const indexHtml = readFileSync('index.html', 'utf8')

function meta(html: string): Record<string, string> {
  const page = new DOMParser().parseFromString(html, 'text/html')
  return Object.fromEntries(
    Array.from(page.querySelectorAll('meta[property], meta[name]'), (tag) => [
      tag.getAttribute('property') ?? tag.getAttribute('name') ?? '',
      tag.getAttribute('content') ?? '',
    ]),
  )
}

describe("a shared link's preview (review round 7)", () => {
  it('has a title, a description and a large picture described in words', () => {
    const tags = meta(indexHtml)
    expect(tags['og:title']).toBe('How Americans spend their time')
    expect(tags['og:description']).toBe(tags.description)
    expect(tags['twitter:card']).toBe('summary_large_image')
    expect(tags['og:image']).toBe(SHARE_IMAGE)
    expect(tags['og:image:alt']).toMatch(/sleep/i)
  })

  it('names a stored picture of the size it states', () => {
    const png = readFileSync(`public${SHARE_IMAGE}`)
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    const tags = meta(indexHtml)
    expect(String(png.readUInt32BE(16))).toBe(tags['og:image:width'])
    expect(String(png.readUInt32BE(20))).toBe(tags['og:image:height'])
    expect([tags['og:image:width'], tags['og:image:height']]).toEqual(['1200', '630'])
    // Small enough for every site that shows previews.
    expect(png.length).toBeLessThan(300_000)
  })

  it("gives the picture its full address when the build knows the site's origin", () => {
    const site = 'https://american-time-use.example.workers.dev'
    expect(meta(withShareImageOrigin(indexHtml, `${site}/`))['og:image']).toBe(
      site + SHARE_IMAGE,
    )
    expect(withShareImageOrigin(indexHtml, undefined)).toBe(indexHtml)
    expect(withShareImageOrigin(indexHtml, '')).toBe(indexHtml)
  })

  it.each(['atus.example.dev', 'http://atus.example.dev', 'https://atus.example.dev/path'])(
    'refuses %s as an origin',
    (origin) => {
      expect(() => withShareImageOrigin(indexHtml, origin)).toThrow(/SITE_ORIGIN/)
    },
  )
})
