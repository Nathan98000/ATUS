/**
 * The picture a shared link shows (review round 7: a link posted on X had
 * none): one stored 1200×630 file, the same for every link, named by the
 * preview tags of index.html. `scripts/share-image.mjs` draws it.
 *
 * Sites that show previews want its full address, which only a deployment
 * knows: `SITE_ORIGIN` (deploy.yml, from the repository variable
 * PUBLIC_BASE_URL). A build without it keeps the path, which some of them
 * resolve themselves.
 */

export const SHARE_IMAGE = '/share-image.png'

/** index.html with the share image under the site's own origin, when one is configured. */
export function withShareImageOrigin(html: string, siteOrigin: string | undefined): string {
  const configured = siteOrigin?.trim() ?? ''
  if (configured === '') return html
  const url = URL.canParse(configured) ? new URL(configured) : null
  if (url === null || url.protocol !== 'https:' || url.pathname !== '/' || url.search !== '') {
    throw new Error(
      `SITE_ORIGIN must be the site's https:// origin, not ${JSON.stringify(configured)}`,
    )
  }
  return html.replaceAll(`content="${SHARE_IMAGE}"`, `content="${url.origin}${SHARE_IMAGE}"`)
}
