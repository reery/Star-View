import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import worker from '../worker/index.ts'
import { EXPLORE_PAGES_PATH, exploreRouteFromPath, homeSummary, renderExplorePage, type ExplorePage, type ExplorePages } from './explore-page'
import type { ObjectPage, ObjectPageAlias } from './object-page'
import topLists from './data/top-lists.json'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const explore = readFileSync(new URL('./data/generated/explore-pages.json', import.meta.url), 'utf8')
const pages = JSON.parse(explore) as ExplorePages
const objectPages = JSON.parse(readFileSync(new URL('./data/generated/object-pages.json', import.meta.url), 'utf8')) as Record<string, ObjectPage | ObjectPageAlias>

it('parses only Explore paths with page IDs', () => {
  expect(exploreRouteFromPath('/lists/largest')).toEqual({ kind: 'lists', id: 'largest' })
  expect(exploreRouteFromPath('/constellations/canis-major/')).toEqual({ kind: 'constellations', id: 'canis-major' })
  for (const path of ['/', '/lists/', '/lists/Largest', '/lists/a/b', '/constellation/orion', '/objects/sirius-a']) expect(exploreRouteFromPath(path)).toBeNull()
})

it('has a page for every top list and constellation, linking only to served object pages', () => {
  expect(Object.keys(pages.lists)).toHaveLength(topLists.lists.length)
  expect(Object.keys(pages.constellations)).toHaveLength(88)
  const linked = Object.values({ ...pages.lists, ...pages.constellations }).flatMap((page) => [
    ...page.tables.flatMap((table) => table.rows.flatMap((row) => row.id ?? [])),
    ...[...page.paragraphs, ...page.sections.flatMap((section) => section.paragraphs)].flatMap((text) => [...text.matchAll(/\]\(\/objects\/([^)]+)\)/g)].map((match) => match[1]!)),
  ])
  expect(linked.length).toBeGreaterThan(1000)
  expect(linked.filter((id) => !objectPages[id] || 'canonical' in objectPages[id])).toEqual([])
  for (const page of Object.values({ ...pages.lists, ...pages.constellations })) expect(page.description.length).toBeLessThanOrEqual(160)
})

it('renders an Explore page head, an escaped summary and the ranking as structured data', () => {
  const page: ExplorePage = { ...pages.lists.brightest!, name: 'Bright <stars>', title: 'Bright <stars>', paragraphs: ['See [Sirius](/objects/sirius-a) & co.'] }
  const rendered = renderExplorePage(html, { kind: 'lists', id: 'brightest' }, page)
  expect(rendered).toContain('<title>Bright &#60;stars&#62; – Star View</title>')
  expect(rendered).toContain('<link rel="canonical" href="https://starview-app.com/lists/brightest" />')
  expect(rendered).toContain('<article id="page-summary" class="sr-only"><h1>Bright &#60;stars&#62;</h1><p>See <a href="/objects/sirius-a" tabindex="-1">Sirius</a> &#38; co.</p>')
  expect(rendered).toContain('<td>1</td><td><a href="/objects/sirius-a" tabindex="-1">Sirius</a></td>')
  const data = JSON.parse(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"ItemList".*?)<\/script>/.exec(rendered)![1]!)
  expect(data.name).toBe('Bright <stars>')
  expect(data.itemListElement[0]).toEqual({ '@type': 'ListItem', position: 1, name: 'Sirius', url: 'https://starview-app.com/objects/sirius-a' })
  expect(rendered).not.toContain('"Bright <stars>"')
  const orion = renderExplorePage(html, { kind: 'constellations', id: 'orion' }, pages.constellations.orion!)
  expect(orion).toContain('<title>Orion constellation – Star View</title>')
  expect(orion).toContain('<a href="/constellations/taurus" tabindex="-1">Taurus</a>')
  expect(orion).not.toContain('"@type":"ItemList"')
})

it('links every Explore page from the start page summary', () => {
  const summary = homeSummary(pages)
  expect(summary.match(/<a href="\/(lists|constellations)\//g)).toHaveLength(topLists.lists.length + 88)
  expect(summary).toContain('<a href="/constellations/orion" tabindex="-1">Orion</a>')
})

it('lists every Explore page in the sitemap', () => {
  const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
  const listed = [...sitemap.matchAll(/<loc>https:\/\/starview-app\.com(\/(?:lists|constellations)\/[^<]+)<\/loc>/g)].map((match) => match[1]!)
  expect(listed.sort()).toEqual([...Object.keys(pages.lists).map((id) => `/lists/${id}`), ...Object.keys(pages.constellations).map((id) => `/constellations/${id}`)].sort())
})

it('serves listed and unknown Explore pages from the Worker', async () => {
  const files = new Map([['/', html], [`/${EXPLORE_PAGES_PATH}`, explore]])
  const env = { ASSETS: { fetch: async (input: Request | string) => {
    const body = files.get(new URL(input instanceof Request ? input.url : input).pathname)
    return new Response(body ?? 'Not found', { status: body === undefined ? 404 : 200 })
  } } }
  const get = (url: string) => worker.fetch(new Request(url), env)
  const list = await get('https://starview-app.com/lists/largest')
  expect(list.status).toBe(200)
  expect(list.headers.get('X-Robots-Tag')).toBeNull()
  expect(await list.text()).toContain('<title>Largest stars – Star View</title>')
  const constellation = await get('https://starview-app.com/constellations/ursa-major')
  expect(constellation.status).toBe(200)
  expect(await constellation.text()).toContain('<h1>Ursa Major</h1>')
  const unknown = await get('https://starview-app.com/lists/not-a-list')
  expect(unknown.status).toBe(404)
  expect(unknown.headers.get('X-Robots-Tag')).toBe('noindex')
  expect(await unknown.text()).toBe(html)
  expect(await (await get('https://starview-app.com/lists/a/b')).text()).toBe('Not found')
  expect((await get('https://star-view.example.workers.dev/lists/largest')).headers.get('X-Robots-Tag')).toBe('noindex')
})
