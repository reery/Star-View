import { exec } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { writeBrotliSidecars } from './scripts/brotli.ts'
import { dataShard, dataShards } from './scripts/data-shards.ts'
import { DATA_SHARD_COUNTS, DATA_SHARD_PATH, dataShardPath, OBJECT_PAGE_SHARDS_PATH, type DataShardSet } from './src/data-shards.ts'
import { EXPLORE_PAGES_PATH, homeSummary, type ExplorePages } from './src/explore-page.ts'
import { PAGE_SUMMARY_TAG, SITE_ORIGIN } from './src/object-page.ts'
import { CONTENT_SECURITY_POLICY, HTTPS_ONLY_HEADERS, SECURITY_HEADERS } from './worker/security-headers.ts'

const COMPRESSIBLE = new Set(['.css', '.html', '.js', '.json', '.svg', '.txt', '.xml'])
const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'

// RFC 9116; renew Expires before it lapses.
const SECURITY_TXT = [
  'Contact: mailto:security@starview-app.com',
  'Expires: 2027-10-25T23:00:00.000Z',
  'Preferred-Languages: en, de',
  'Canonical: https://starview-app.com/.well-known/security.txt',
].join('\n') + '\n'

function headerRule(pattern: string, headers: Record<string, string>): string {
  return [pattern, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join('\n')
}

// Dev keeps Vite's inline HMR tooling; production pages get a same-origin-only policy.
function contentSecurityPolicy(): Plugin {
  return {
    name: 'star-view-content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
      injectTo: 'head-prepend',
    }],
  }
}

// The Info card links to the repository license and shows the package version and UTC build date.
function projectInfo(): Plugin {
  const license = readFileSync(new URL('./LICENSE', import.meta.url), 'utf8')
  const now = new Date()
  const iso = now.toISOString().slice(0, 10)
  const label = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(now)
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
  const appVersion = `v${version}`
  return {
    name: 'star-view-project-info',
    configureServer(server) {
      server.middlewares.use('/LICENSE.txt', (_, response) => {
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.end(license)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: license })
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replaceAll('%BUILD_DATE_ISO%', iso).replaceAll('%BUILD_DATE%', label).replaceAll('%APP_VERSION%', appVersion),
    },
  }
}

// Fills the Info card's legal notice from IMPRINT_* build variables (Cloudflare Workers Builds or an
// untracked .env file), so the operator's contact details never enter the repository.
function imprint(env: Record<string, string>): Plugin {
  const escape = (value: string) => value.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`)
  const field = (name: string) => escape(env[`IMPRINT_${name}`]?.trim() ?? '')
  const address = [field('STREET'), field('CITY')].filter(Boolean).join('<br>')
  return {
    name: 'star-view-imprint',
    // Names only: the values must not appear in build logs.
    buildStart() {
      const missing = ['NAME', 'STREET', 'CITY', 'EMAIL'].filter((name) => !field(name)).map((name) => `IMPRINT_${name}`)
      if (missing.length) this.warn(`Imprint build variables not set: ${missing.join(', ')}`)
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html
        .replaceAll('%IMPRINT_NAME%', field('NAME') || 'No name provided')
        .replaceAll('%IMPRINT_ADDRESS%', address || 'No address provided')
        .replaceAll('%IMPRINT_EMAIL%', field('EMAIL') || 'No email provided'),
    },
  }
}

// A first visit's default catalog and the always-loaded galaxies.
const STARTUP_DATA = ['src/data/generated/catalogs/nearest-neighbors.json', 'src/data/generated/overlays/galaxies.json']

// bootstrap.ts imports main.ts dynamically for load recovery, so Vite only requests
// the app's chunks after the entry runs. Preload them from the document instead.
function preloadMainChunks(): Plugin {
  let base = '/'
  return {
    name: 'star-view-preload-main',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'post',
      handler(_, context) {
        const { bundle, chunk: entry } = context
        if (!bundle || !entry) return
        const main = Object.values(bundle).find((output) => output.type === 'chunk' && output.facadeModuleId?.endsWith('/src/main.ts'))
        if (!main || main.type !== 'chunk') return
        const files = new Set<string>()
        const visit = (fileName: string) => {
          const output = bundle[fileName]
          if (files.has(fileName) || fileName === entry.fileName || entry.imports.includes(fileName) || output?.type !== 'chunk') return
          files.add(fileName)
          output.imports.forEach(visit)
        }
        visit(main.fileName)
        // bootstrap.ts starts these downloads early (fetchEarly) instead of waiting for main.ts to run.
        const data = Object.values(bundle).filter((output) => output.type === 'asset' && output.originalFileNames.some((name) => STARTUP_DATA.includes(name)))
        return [
          ...[...files].map((fileName) => ({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: `${base}${fileName}` },
            injectTo: 'head' as const,
          })),
          { tag: 'meta', attrs: { name: 'startup-data', content: data.map(({ fileName }) => `${base}${fileName}`).join(' ') }, injectTo: 'head' as const },
        ]
      },
    },
  }
}

// Per-object payloads ship as content-hashed shards (src/data-shards.ts), so the file count stays
// fixed as catalogs grow; the generated files stay individual for audits and tests.
function dataShardFiles(): Plugin {
  const generated = fileURLToPath(new URL('./src/data/generated', import.meta.url))
  const sitemap = fileURLToPath(new URL('./public/sitemap.xml', import.meta.url))
  let shards: ReturnType<typeof dataShards> | undefined
  return {
    name: 'star-view-data-shards',
    config(_, { command }) {
      // The dev server builds each shard on request, so its URLs need no content hash.
      shards = command === 'build' ? dataShards(generated, sitemap) : undefined
      const hashes = Object.fromEntries(Object.entries(DATA_SHARD_COUNTS).map(([set, count]) =>
        [set, shards?.[set as DataShardSet].map(({ hash }) => hash) ?? Array<string>(count).fill('dev')]))
      return { define: { __DATA_SHARD_HASHES__: JSON.stringify(hashes) } }
    },
    generateBundle() {
      for (const [set, files] of Object.entries(shards!)) {
        files.forEach(({ hash, content }, index) => this.emitFile({ type: 'asset', fileName: dataShardPath(set as DataShardSet, index, hash), source: content }))
      }
      this.emitFile({ type: 'asset', fileName: OBJECT_PAGE_SHARDS_PATH, source: JSON.stringify(shards!['object-page'].map(({ hash }) => hash)) + '\n' })
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = DATA_SHARD_PATH.exec(request.url?.split('?')[0] ?? '')
        if (!match) return next()
        const content = dataShard(generated, sitemap, match[1]!, Number(match[2]))
        if (content === undefined) {
          response.statusCode = 404
          response.end('Not found')
          return
        }
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-cache')
        response.end(content)
      })
    },
  }
}

// `npm run dev` checks the catalogs only once at startup. Repeat the deployment's data checks in the
// background while the server runs, so stale or invalid data shows up before a Cloudflare build fails.
function catalogWarnings(): Plugin {
  return {
    name: 'star-view-catalog-warnings',
    apply: (_, { command, isPreview }) => command === 'serve' && !isPreview && !process.env.VITEST,
    configureServer(server) {
      let timer: NodeJS.Timeout | undefined
      let running = false
      let warning = ''
      const payload = () => ({ type: 'error' as const, err: { message: warning, stack: '', plugin: 'star-view-catalog-warnings' } })
      const check = () => {
        // A change during a run may have been missed by it, so check again afterwards.
        if (running) return schedule()
        running = true
        exec('npm run --silent catalog:validate', { cwd: server.config.root, maxBuffer: Infinity }, (error, _, stderr) => {
          running = false
          const previous = warning
          warning = error ? `Catalog checks failed, so a deployment may fail. Run: npm run catalog:regenerate\n\n${stderr.trim() || error.message}` : ''
          if (warning === previous) return
          if (warning) {
            server.config.logger.error(warning, { timestamp: true })
            server.ws.send(payload())
          } else {
            server.config.logger.info('Catalog checks pass again.', { timestamp: true })
            // An empty update dismisses the browser overlay.
            server.ws.send({ type: 'update', updates: [] })
          }
        })
      }
      // Wait for a pause in writes: regeneration touches many files over several seconds.
      const schedule = () => {
        clearTimeout(timer)
        timer = setTimeout(check, 5000)
      }
      server.watcher.on('all', (_, file) => {
        const path = relative(server.config.root, file).replaceAll(sep, '/')
        if (/^(catalog-work|scripts|src\/data)\/|^public\/sitemap\.xml$/.test(path) && !path.includes('__pycache__')) schedule()
      })
      server.ws.on('connection', (socket) => {
        if (warning) socket.send(JSON.stringify(payload()))
      })
      server.httpServer?.once('listening', schedule)
      server.httpServer?.once('close', () => clearTimeout(timer))
    },
  }
}

// The start page links every Explore page in its crawlable summary; the Worker renders those pages from the emitted copy.
function explorePages(): Plugin {
  const generated = new URL('./src/data/generated/explore-pages.json', import.meta.url)
  return {
    name: 'star-view-explore-pages',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace(`${PAGE_SUMMARY_TAG}</article>`, () => `${PAGE_SUMMARY_TAG}${homeSummary(JSON.parse(readFileSync(generated, 'utf8')) as ExplorePages)}</article>`),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: EXPLORE_PAGES_PATH, source: readFileSync(generated, 'utf8') })
    },
  }
}

// Cloudflare static assets read these files from the output directory; neither is served.
function cloudflareAssetConfig(): Plugin {
  return {
    name: 'star-view-cloudflare-assets',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: [
          '# Generated by vite.config.ts.',
          headerRule('/*', { ...SECURITY_HEADERS, ...HTTPS_ONLY_HEADERS }),
          // The entry document must revalidate before it references a deployment's chunks.
          headerRule('/', { 'Cache-Control': 'no-cache' }),
          headerRule('/index.html', { 'Cache-Control': 'no-cache' }),
          headerRule('/assets/*', { 'Cache-Control': IMMUTABLE_CACHE_CONTROL }),
          headerRule('https://:worker.:account.workers.dev/*', { 'X-Robots-Tag': 'noindex' }),
        ].join('\n\n') + '\n',
      })
      // Cloudflare compresses at the edge; the Brotli sidecars are for `vite preview` only.
      this.emitFile({ type: 'asset', fileName: '.assetsignore', source: '*.br\n' })
      this.emitFile({ type: 'asset', fileName: '.well-known/security.txt', source: SECURITY_TXT })
      // public/sitemap.xml is written by scripts/author-sitemap.py.
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n` })
    },
  }
}

function acceptsBrotli(header: string | undefined): boolean {
  if (!header) return false
  const encodings = header.split(',').map((part) => {
    const [name, ...parameters] = part.trim().split(';')
    const quality = parameters.find((parameter) => parameter.trim().startsWith('q='))?.split('=')[1]
    return { name: name?.trim().toLowerCase(), quality: quality === undefined ? 1 : Number(quality) }
  })
  const explicit = encodings.find((encoding) => encoding.name === 'br')
  if (explicit) return Number.isFinite(explicit.quality) && explicit.quality > 0
  const wildcard = encodings.find((encoding) => encoding.name === '*')
  return Boolean(wildcard && Number.isFinite(wildcard.quality) && wildcard.quality > 0)
}

function brotliAssets(): Plugin {
  let buildRoot = ''
  let cacheRoot = ''
  return {
    name: 'star-view-brotli-assets',
    enforce: 'post',
    configResolved(config) {
      buildRoot = resolve(config.root, config.build.outDir)
      cacheRoot = resolve(config.cacheDir, 'star-view-brotli')
    },
    async writeBundle(_, bundle) {
      // Workers Builds never uploads the sidecars (.assetsignore), so compressing them there is wasted time.
      if (process.env.WORKERS_CI) return
      const files = Object.values(bundle)
        .filter((output) => COMPRESSIBLE.has(extname(output.fileName)))
        .map((output) => resolve(buildRoot, output.fileName))
      const { reused, compressed } = await writeBrotliSidecars(files, cacheRoot)
      this.info(`Brotli: ${reused} cached, ${compressed} compressed`)
    },
    configurePreviewServer(server) {
      const outputRoot = realpathSync(resolve(server.config.root, server.config.build.outDir))
      server.middlewares.use((request, response, next) => {
        if (!request.url) return next()
        for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value)
        let pathname: string
        try {
          pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
        } catch {
          response.statusCode = 400
          response.end('Bad request')
          return
        }
        if (pathname === '/' || pathname.endsWith('/index.html')) {
          response.setHeader('Cache-Control', 'no-cache')
        } else if (/\/assets\/.+-[A-Za-z0-9_-]{8,}\./.test(pathname)) {
          response.setHeader('Cache-Control', IMMUTABLE_CACHE_CONTROL)
        }
        const requested = resolve(outputRoot, `.${pathname}`)
        if (requested !== outputRoot && !requested.startsWith(`${outputRoot}${sep}`)) {
          response.statusCode = 403
          response.end('Forbidden')
          return
        }
        // Match Workers' not_found_handling: none for missing deployment assets.
        if (pathname.startsWith('/assets/') && !existsSync(requested)) {
          response.statusCode = 404
          response.setHeader('Cache-Control', 'no-store')
          response.setHeader('Content-Type', 'text/plain; charset=utf-8')
          response.end('Not found')
          return
        }
        const sidecar = `${requested}.br`
        if (!existsSync(sidecar)) return next()
        const resolvedSidecar = realpathSync(sidecar)
        if (!resolvedSidecar.startsWith(`${outputRoot}${sep}`)) {
          response.statusCode = 403
          response.end('Forbidden')
          return
        }
        response.setHeader('Vary', 'Accept-Encoding')
        if (!acceptsBrotli(request.headers['accept-encoding'])) return next()
        response.setHeader('Content-Type', CONTENT_TYPES[extname(requested)] ?? 'application/octet-stream')
        response.setHeader('Content-Encoding', 'br')
        response.end(readFileSync(resolvedSidecar))
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [contentSecurityPolicy(), projectInfo(), imprint(loadEnv(mode, process.cwd(), 'IMPRINT_')), preloadMainChunks(), dataShardFiles(), catalogWarnings(), explorePages(), cloudflareAssetConfig(), brotliAssets()],
  // Keep a manual-refresh option for long inspection sessions in Safari.
  server: {
    ...(mode === 'manual' ? { hmr: false } : {}),
    watch: {
      ignored: [/[/\\]src[/\\]data[/\\]generated[/\\].* \d+\.json$/],
    },
  },
}))
