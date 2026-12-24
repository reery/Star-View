import { dataShardIndex, dataShardPath, OBJECT_PAGE_SHARDS_PATH } from '../src/data-shards.ts'
import { EXPLORE_PAGES_PATH, exploreRouteFromPath, renderExplorePage, type ExplorePages } from '../src/explore-page.ts'
import { objectIdFromPath, objectPath, renderObjectPage, type ObjectPage, type ObjectPageAlias } from '../src/object-page.ts'
import { HTTPS_ONLY_HEADERS, SECURITY_HEADERS } from './security-headers.ts'

interface Env {
  ASSETS: { fetch(input: Request | string): Promise<Response> }
}

// The Worker receives /objects/*, /lists/*, /constellations/* plus every request that matches no static asset.
// A deployment's assets never change, so each isolate keeps the indexes and app shell it first reads.
const cache = new Map<string, Promise<unknown>>()

async function asset(env: Env, origin: string, path: string): Promise<Response> {
  const response = await env.ASSETS.fetch(new URL(path, origin).href)
  if (!response.ok) throw new Error(`Asset ${path} returned ${response.status}.`)
  return response
}

function cached<T>(env: Env, origin: string, path: string, read: (response: Response) => Promise<unknown> = (response) => response.json()): Promise<T> {
  let pending = cache.get(path)
  if (!pending) {
    pending = asset(env, origin, path).then(read).catch((error: unknown) => { cache.delete(path); throw error })
    cache.set(path, pending)
  }
  return pending as Promise<T>
}

async function objectPage(env: Env, origin: string, id: string): Promise<ObjectPage | ObjectPageAlias | undefined> {
  const shardIndex = dataShardIndex('object-page', id)
  const hashes = await cached<string[]>(env, origin, OBJECT_PAGE_SHARDS_PATH)
  const shard = await (await asset(env, origin, dataShardPath('object-page', shardIndex, hashes[shardIndex]!))).json() as Record<string, ObjectPage | ObjectPageAlias>
  return Object.hasOwn(shard, id) ? shard[id] : undefined
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
    const url = new URL(request.url)
    const explore = exploreRouteFromPath(url.pathname)
    // Probes and missing chunks get a bare 404 instead of the app shell.
    if (!url.pathname.startsWith('/objects/') && !explore) return new Response('Not found', { status: 404, headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
    let render: ((html: string) => string) | undefined
    let indexable = false
    if (explore) {
      const pages = (await cached<ExplorePages>(env, url.origin, EXPLORE_PAGES_PATH))[explore.kind]
      const page = Object.hasOwn(pages, explore.id) ? pages[explore.id]! : undefined
      if (page) render = (html) => renderExplorePage(html, explore, page)
      indexable = !!page
    } else {
      const id = objectIdFromPath(url.pathname)
      const page = id === null ? undefined : await objectPage(env, url.origin, id)
      if (page && 'canonical' in page) return Response.redirect(new URL(objectPath(page.canonical), url.origin).href, 301)
      if (page) render = (html) => renderObjectPage(html, id!, page)
      indexable = !!page?.indexable
    }
    // `/` serves index.html; `/index.html` would redirect.
    const html = await cached<string>(env, url.origin, '/', (response) => response.text())
    const headers = new Headers({ ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
    if (url.protocol === 'https:') for (const [name, value] of Object.entries(HTTPS_ONLY_HEADERS)) headers.set(name, value)
    // Unknown pages still open the app; preview hosts and unlisted pages stay out of search results.
    if (!indexable || url.hostname.endsWith('.workers.dev')) headers.set('X-Robots-Tag', 'noindex')
    return new Response(request.method === 'HEAD' ? null : render ? render(html) : html, { status: render ? 200 : 404, headers })
  },
}
