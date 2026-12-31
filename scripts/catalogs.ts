import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { buildCatalog, catalogCoverage, composeCatalog, DEFAULT_CATALOG_MANIFEST, loadCatalog, parseCatalogManifest } from '../src/catalogs.ts'
import { parseCompactOverlayManifest, parseCompactOverlayPayload } from '../src/compact-overlay-model.ts'
import { parseNebulaOverlayManifest, parseNebulaOverlayPayload } from '../src/nebula-overlay-model.ts'
import { parseMolecularCloudOverlayManifest, parseMolecularCloudOverlayPayload } from '../src/molecular-cloud-overlay-model.ts'
import { hydrateBubbleSurfaceGridFiles, parseBubbleOverlayManifest, parseBubbleOverlayPayload } from '../src/bubble-overlay-model.ts'
import { parseGalaxyOverlayManifest, parseGalaxyOverlayPayload } from '../src/galaxy-overlay-model.ts'
import { parseStarClusterOverlayManifest, parseStarClusterOverlayPayload } from '../src/star-cluster-overlay-model.ts'
import { containedInput, safeOutputDirectory, writeManagedFiles } from './filesystem.ts'
import { objectDesignations, parseObjectIdentities, supplementObjectIdentities, uniqueDesignations } from '../src/designations.ts'
import { buildCatalogClassReferences } from '../src/catalog-class-references.ts'
import { buildWhiteDwarfClassReferences } from '../src/white-dwarf-models.ts'
import { requiredWhiteDwarfReferences } from '../src/white-dwarf-class.ts'
import { parseObjectStats, supplementObjectStats } from '../src/object-stats.ts'
import { auditCatalogConsistency } from '../src/catalog-consistency.ts'
import { completeCatalogCompanions } from '../src/stellar-companions.ts'
import { missingCatalogMeasurements, withoutRetiredValues, type ReviewedRetirement } from '../src/catalog-source.ts'
import { reviewedStarSystems } from '../src/star-systems.ts'
import { supplementLongBaselineMotion, supplementMasses, supplementStellarObservations, supplementSurfaceGravity } from '../src/stellar-observations.ts'
import companionData from '../src/data/stellar-companions.json' with { type: 'json' }
import planetarySystems from '../src/data/planetary-systems.json' with { type: 'json' }
import nearbyPlanets from '../src/data/nearby-planets.json' with { type: 'json' }
import planetDetails from '../src/data/planet-details.json' with { type: 'json' }
import smallBodies from '../src/data/solar-small-bodies.json' with { type: 'json' }
import starInfo from '../src/data/star-info.json' with { type: 'json' }
import nearest100Info from '../src/data/nearest-100-info.json' with { type: 'json' }
import constellationStarInfo from '../src/data/constellation-star-info.json' with { type: 'json' }
import compactObjectInfo from '../src/data/compact-object-info.json' with { type: 'json' }
import nebulaInfo from '../src/data/nebula-info.json' with { type: 'json' }
import galaxyInfo from '../src/data/galaxy-info.json' with { type: 'json' }
import starClusterInfo from '../src/data/star-cluster-info.json' with { type: 'json' }
import darkCloudInfo from '../src/data/dark-cloud-info.json' with { type: 'json' }
import legacyStarIds from '../src/data/legacy-star-ids.json' with { type: 'json' }
import { indexStarSystems, starComponentIdentity } from '../src/star-systems.ts'
import type { ConstellationChart } from '../src/constellations.ts'
import type { ConstellationFigures } from '../src/constellation-figures-layer.ts'
import { describeObject, objectTypeLabel, type Star } from '../src/catalog-model.ts'
import { quantity } from '../src/format.ts'
import { objectPath, type ObjectPage, type ObjectPageAlias } from '../src/object-page.ts'
import { constellationPageTitle, constellationSlug, explorePath, type ExplorePage, type ExplorePages, type ExploreTable } from '../src/explore-page.ts'
import { infoLink, parseInfoLinks } from '../src/info-links.ts'
import { infoLinker, type LinkableObject } from './info-links.ts'
import { REPOSITORY_REFERENCE, withReadableSources } from './source-text.ts'
import topLists from '../src/data/top-lists.json' with { type: 'json' }
import { mergeCatalogStarLayers } from '../src/catalog-merge.ts'
import { catalogDetails, splitCatalogDetails } from '../src/catalog-detail-model.ts'
import stellarOrbits from '../src/data/stellar-orbits.json' with { type: 'json' }
import compactOrbits from '../src/data/compact-system-orbits.json' with { type: 'json' }

const root = fileURLToPath(new URL('../', import.meta.url))
const objectStats = parseObjectStats(JSON.parse(readFileSync(join(root, 'src/data/object-stats.json'), 'utf8')))
const components = new Map(reviewedStarSystems.flatMap((system) => system.components.flatMap((component) =>
  [component.starId, ...component.alternateStarIds ?? []].map((id) => [id, { canonicalStarId: component.starId }] as const))))
// A split blended source keeps its SIMBAD identity; an alias naming a sibling component (HD 130948C) ships only with that sibling.
const aliasOwners = new Map<string, Set<string>>()
for (const star of companionData.stars as Star[]) {
  for (const name of star.designations ?? []) aliasOwners.set(name, (aliasOwners.get(name) ?? new Set()).add(star.id))
}
const identities = Object.fromEntries(Object.entries(parseObjectIdentities(JSON.parse(readFileSync(join(root, 'src/data/object-designations.json'), 'utf8'))))
  .map(([id, identity]) => {
    const canonical = components.get(id)?.canonicalStarId
    return [id, canonical ? { ...identity, designations: identity.designations.filter((name) => aliasOwners.get(name)?.has(canonical) ?? true) } : identity]
  }))
const supplement = (stars: Parameters<typeof supplementObjectIdentities>[0]) => supplementLongBaselineMotion(supplementStellarObservations(supplementObjectStats(supplementObjectIdentities(stars, identities), objectStats)))
const [command, ...args] = process.argv.slice(2)
const compactOverlayDirectory = join(root, 'src/data/overlays/compact-remnants')
const nebulaOverlayDirectory = join(root, 'src/data/overlays/nebulae')
const molecularCloudOverlayDirectory = join(root, 'src/data/overlays/molecular-clouds')
const bubbleOverlayDirectory = join(root, 'src/data/overlays/bubbles')
const galaxyOverlayDirectory = join(root, 'src/data/overlays/galaxies')
const starClusterOverlayDirectory = join(root, 'src/data/overlays/star-clusters')

function loadCompactOverlay() {
  const manifest = parseCompactOverlayManifest(readFileSync(join(compactOverlayDirectory, 'manifest.json'), 'utf8'))
  const payload: unknown = JSON.parse(readFileSync(join(compactOverlayDirectory, 'objects.json'), 'utf8'))
  const objects = supplement(parseCompactOverlayPayload(payload, manifest))
  return { manifest, objects }
}

function loadNebulaOverlay() {
  const manifest = parseNebulaOverlayManifest(readFileSync(join(nebulaOverlayDirectory, 'manifest.json'), 'utf8'))
  const payload: unknown = JSON.parse(readFileSync(join(nebulaOverlayDirectory, 'objects.json'), 'utf8'))
  const objects = supplement(parseNebulaOverlayPayload(payload, manifest))
  return { manifest, objects }
}

function loadMolecularCloudOverlay() {
  const manifest = parseMolecularCloudOverlayManifest(readFileSync(join(molecularCloudOverlayDirectory, 'manifest.json'), 'utf8'))
  const payload: unknown = JSON.parse(readFileSync(join(molecularCloudOverlayDirectory, 'objects.json'), 'utf8'))
  const objects = supplement(parseMolecularCloudOverlayPayload(payload, manifest))
  return { manifest, objects }
}

function loadBubbleOverlay() {
  const manifest = parseBubbleOverlayManifest(readFileSync(join(bubbleOverlayDirectory, 'manifest.json'), 'utf8'))
  const payload = hydrateBubbleSurfaceGridFiles(
    JSON.parse(readFileSync(join(bubbleOverlayDirectory, 'objects.json'), 'utf8')),
    (filename) => JSON.parse(readFileSync(join(bubbleOverlayDirectory, filename), 'utf8')),
  )
  const objects = supplement(parseBubbleOverlayPayload(payload, manifest))
  return { manifest, objects }
}

function loadGalaxyOverlay() {
  const manifest = parseGalaxyOverlayManifest(readFileSync(join(galaxyOverlayDirectory, 'manifest.json'), 'utf8'))
  const payload: unknown = JSON.parse(readFileSync(join(galaxyOverlayDirectory, 'objects.json'), 'utf8'))
  return { manifest, objects: parseGalaxyOverlayPayload(payload, manifest) }
}

function loadStarClusterOverlay() {
  const manifest = parseStarClusterOverlayManifest(readFileSync(join(starClusterOverlayDirectory, 'manifest.json'), 'utf8'))
  const payload: unknown = JSON.parse(readFileSync(join(starClusterOverlayDirectory, 'objects.json'), 'utf8'))
  return { manifest, objects: parseStarClusterOverlayPayload(payload, manifest) }
}

function packageDefinitions(extra?: string) {
  const paths = [
    join(root, 'src/data'),
    ...readdirSync(join(root, 'src/data/catalogs'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(root, 'src/data/catalogs', entry.name)),
  ]
  if (extra && !paths.includes(extra)) paths.push(extra)
  const ids = new Set<string>()
  return paths.map((path) => {
    const manifest = path === join(root, 'src/data') ? DEFAULT_CATALOG_MANIFEST : parseCatalogManifest(readFileSync(join(path, 'catalog.json'), 'utf8'))
    if (ids.has(manifest.id) || (path !== join(root, 'src/data') && manifest.id === DEFAULT_CATALOG_MANIFEST.id)) throw new Error(`Duplicate or reserved catalog id: ${manifest.id}`)
    ids.add(manifest.id)
    return { path, manifest, csv: readFileSync(join(path, 'stars.csv'), 'utf8') }
  })
}

/** Load source rows, composing each extending catalog onto its base. */
function loadPackageStars(definitions: ReturnType<typeof packageDefinitions>) {
  const loaded = new Map<string, Star[]>()
  const load = (definition: (typeof definitions)[number], pending = new Set<string>()): Star[] => {
    const cached = loaded.get(definition.manifest.id)
    if (cached) return cached
    const baseId = definition.manifest.extends
    const base = baseId ? definitions.find((candidate) => candidate.manifest.id === baseId) : undefined
    if (baseId && (!base || pending.has(baseId))) throw new Error(`${definition.manifest.id}: missing or cyclic extended catalog ${baseId}`)
    const stars = loadCatalog(definition, base && load(base, new Set([...pending, definition.manifest.id])))
    loaded.set(definition.manifest.id, stars)
    return stars
  }
  return definitions.map((definition) => ({ ...definition, stars: load(definition) }))
}

function validate(directory?: string): void {
  const target = directory && resolve(directory)
  const catalogs: { id: string; stars: ReturnType<typeof loadCatalog> }[] = []
  for (const { path, manifest, stars } of loadPackageStars(packageDefinitions(target))) {
    if (target && path !== target) continue
    catalogs.push({ id: manifest.id, stars: supplement(stars) })
    const coverage = catalogCoverage(stars)
    if (['nearest-neighbors', 'bright-stars', 'nearest-100', 'nearest-1000', 'nearest-5000', 'western-constellation-stars', 'naked-eye-stars', 'famous-cluster-stars'].includes(manifest.id) && coverage.constellations !== coverage.objects) throw new Error(`${path}: incomplete bundled constellation coverage`)
    console.log(`${manifest.id}: ${stars.length} rows; non-Sun coverage ${JSON.stringify(coverage)}`)
  }
  if (!directory) {
    requireConsistentCatalogs(catalogs)
    const { manifest, objects } = loadCompactOverlay()
    console.log(`${manifest.id}: ${objects.length} overlay rows; type counts ${JSON.stringify(manifest.counts)}`)
    const nebulae = loadNebulaOverlay()
    console.log(`${nebulae.manifest.id}: ${nebulae.objects.length} overlay rows; type counts ${JSON.stringify(nebulae.manifest.counts)}`)
    const molecularClouds = loadMolecularCloudOverlay()
    console.log(`${molecularClouds.manifest.id}: ${molecularClouds.objects.length} overlay rows; ${molecularClouds.manifest.displaySampleCount} display samples`)
    const bubbles = loadBubbleOverlay()
    console.log(`${bubbles.manifest.id}: ${bubbles.objects.length} overlay rows; type counts ${JSON.stringify(bubbles.manifest.counts)}`)
    const galaxies = loadGalaxyOverlay()
    console.log(`${galaxies.manifest.id}: ${galaxies.objects.length} overlay rows; type counts ${JSON.stringify(galaxies.manifest.counts)}`)
    const starClusters = loadStarClusterOverlay()
    console.log(`${starClusters.manifest.id}: ${starClusters.objects.length} overlay rows; type counts ${JSON.stringify(starClusters.manifest.counts)}`)
  }
}

function requireConsistentCatalogs(catalogs: Parameters<typeof auditCatalogConsistency>[0]) {
  for (const catalog of catalogs) {
    const adopted = new Map(completeCatalogCompanions(catalog.stars).map((star) => [star.id, star]))
    for (const source of catalog.stars) {
      const component = adopted.get(source.id)
      if (!component) throw new Error(`Lost catalog record: ${catalog.id}/${source.id}`)
      const missing = missingCatalogMeasurements(source, component)
      if (missing.length) throw new Error(`Lost catalog measurements: ${catalog.id}/${source.id}: ${missing.join(', ')}`)
    }
  }
  const audit = auditCatalogConsistency(catalogs.map((catalog) => ({
    ...catalog, stars: completeCatalogCompanions(catalog.stars),
  })), identities, (id) => components.get(id))
  if (audit.conflicts.length) throw new Error(`Inconsistent adopted catalog details:\n${JSON.stringify(audit.conflicts, null, 2)}`)
  console.log(`Shared details: ${audit.sharedObjects} objects checked across ${catalogs.length} catalogs; no inconsistencies.`)
}

/** These directories contain only derived payloads; discard obsolete versions. */
function writeGeneratedData(directory: string, files: Record<string, string>): void {
  const output = safeOutputDirectory(join(root, 'src/data/generated', directory))
  writeManagedFiles(output, files, true)
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.json') && !Object.hasOwn(files, entry.name)) rmSync(join(output, entry.name))
  }
}

interface ArticleSummary { name: string; introduction: string; sections: { title: string; text: string }[] }

// Planet names by the ID of their host star.
const planetNames = new Map([...planetarySystems.systems, ...nearbyPlanets.systems].map((system) => [system.hostStarId, system.planets.map(({ name }) => name)]))
const LIGHT_YEARS_PER_PARSEC = 3.261563777
// main.ts merges these into the selected nearby catalog; nearby catalogs share IDs instead.
const ADDITIVE_CATALOGS = ['western-constellation-stars', 'naked-eye-stars', 'notable-distant-stars']
const brief = (text: string) => text.length <= 160 ? text : `${text.slice(0, 159).replace(/\s+\S*$/, '')}…`
// Names and the main catalogs come first; the card lists the survey numbers after them.
const PAGE_DESIGNATIONS = 6
// Whole leading sentences read better in search results than a cut one.
function leadSentences(text: string): string {
  let lead = ''
  for (const sentence of text.match(/[^.!?]+[.!?]+(?:\s+|$)/g) ?? [text]) {
    if (lead && (lead + sentence).trim().length > 160) break
    lead += sentence
  }
  return lead.trim()
}

/** Facts of nebulae, galaxies, star clusters and bubbles, worded and rounded as on their cards. */
function extendedFacts({ nebula, galaxy, cluster, bubble }: Omit<Star, 'notes'>): [string, string][] {
  const lightYears = (pc: number) => `${Number((pc * LIGHT_YEARS_PER_PARSEC).toPrecision(3)).toLocaleString('en-US')} ly`
  const arcsec = nebula && Math.max(...nebula.angular_size_arcmin) < 1
  return [
    ...nebula ? [['Apparent size', nebula.angular_size_arcmin.map((size) => arcsec ? `${Number((60 * size).toFixed(2))}″` : `${Number(size.toFixed(3))}′`).join(' × ')] as [string, string]] : [],
    ...galaxy ? [['Classification', galaxy.classification], [galaxy.half_light_diameter ? 'Half-light diameter' : 'Diameter', lightYears(galaxy.diameter_pc)]] as [string, string][] : [],
    ...cluster ? [['Age', cluster.age_myr >= 1000 ? `${cluster.age_myr / 1000} billion years` : `${cluster.age_myr.toLocaleString('en-US')} million years`] as [string, string]] : [],
    ...bubble ? [['Average radius', lightYears(bubble.average_radius_pc)] as [string, string]] : [],
  ]
}

/** Page summaries for /objects/<id>; each object is listed under the smallest catalog that holds it. `extended` sources hold no stars to merge. */
function objectPages(sources: { catalog: string; stars: readonly Omit<Star, 'notes'>[]; extended?: true }[], constellations: ReadonlySet<string>): Record<string, ObjectPage | ObjectPageAlias> {
  // Catalogs repeat a star under different IDs, so systems are indexed within the owning catalog.
  const owners = new Map<string, { catalog: string; star: Omit<Star, 'notes'>; extended?: true; systems: ReturnType<typeof indexStarSystems> }>()
  const sorted = [...sources].sort((first, second) => first.stars.length - second.stars.length)
  for (const { catalog, stars, extended } of sorted) {
    // Map records defer their notes, which system indexing does not read.
    const systems = indexStarSystems(stars as readonly Star[])
    for (const star of stars) if (!owners.has(star.id)) owners.set(star.id, { catalog, star, extended, systems })
  }
  // Like main.ts, merge the additive layers into the nearby catalogs; an absorbed record redirects to its survivor.
  // Parsed map records carry empty notes, as in parseCatalogPayload.
  const parsed = (stars: readonly Omit<Star, 'notes'>[]) => stars.map((star) => ({ ...star, notes: '' }))
  const aliases = new Map<string, string>()
  const layered = sorted.filter(({ catalog }) => ADDITIVE_CATALOGS.includes(catalog))
  layered.reduce((merged, { stars }) => mergeCatalogStarLayers(merged, parsed(stars), starComponentIdentity, aliases),
    [...new Map(sorted.filter((source) => !source.extended && !layered.includes(source)).flatMap(({ stars }) => parsed(stars).map((star) => [star.id, star]))).values()])
  const canonical = (id: string) => aliases.get(id) ?? id
  return Object.fromEntries([...owners].sort(([first], [second]) => first < second ? -1 : 1).map(([id, { catalog, star, extended, systems }]) => {
    if (aliases.has(id)) return [id, { canonical: canonical(id) }]
    const distanceLy = Math.hypot(star.x_pc, star.y_pc, star.z_pc) * LIGHT_YEARS_PER_PARSEC
    // Their distances carry about three significant figures; a bubble's center is no useful distance, as the Sun lies inside or beside it.
    const distance = distanceLy === 0 || star.bubble ? null : extended ? Number(distanceLy.toPrecision(3)).toLocaleString('en-US') : distanceLy.toFixed(2)
    const kind = describeObject(star)
    const planets = star.known_planets ?? 0
    const facts: [string, string][] = [
      ['Object type', objectTypeLabel(star.type)],
      ...distance ? [['Distance from Sun', `${distance} ly`] as [string, string]] : [],
      ...extendedFacts(star),
      ...star.spectral_type ? [['Spectral type', star.spectral_type] as [string, string]] : [],
      ...star.subtypes?.length ? [['Sub-type', star.subtypes.join(', ')] as [string, string]] : [],
      // Measured values of the object itself, rounded as on the card; model and whole-system values need the card's explanations.
      ...([
        ['Temperature', star.temperature_k, 'K', 0],
        ['Bolometric luminosity', star.luminosity_solar, 'L☉', 1],
        ['Mass', star.mass_solar, 'M☉', star.compact ? 3 : 1],
        ['Radius', star.radius_solar, 'R☉', 1],
        [`Metallicity ${star.metallicity_kind ?? ''}`.trim(), star.metallicity_dex, 'dex', 3],
        star.age_gyr !== null && star.age_gyr < 0.01 ? ['Age', star.age_gyr * 1000, 'Myr', 2] : ['Age', star.age_gyr, 'Gyr', 3],
        ['Absolute mag. (V)', star.absolute_mag, '', 2],
      ] as [string, number | null, string, number][]).flatMap(([term, value, unit, digits]) => value === null ? [] : [[term, quantity(value, unit, digits).replace(/^-/, '−')] as [string, string]]),
      ...star.apparent_mag != null ? [['Apparent mag. (V)', star.apparent_mag.toFixed(2).replace('-', '−')] as [string, string]] : [],
      ...planets > 0 ? [['Known planets', [String(planets), planetNames.get(id)?.join(', ')].filter(Boolean).join(': ')] as [string, string]] : [],
    ]
    const description = `${star.name} is ${/^[AEIOU]/.test(kind) ? 'an' : 'a'} ${kind === 'Sun-like star' ? kind : kind.toLowerCase()}${distance ? ` ${distance} light-years from the Sun` : ''}${star.constellation && constellations.has(star.constellation) ? ` in ${star.constellation}` : ''}${star.spectral_type ? ` with spectral type ${star.spectral_type}` : ''}.`
    const remnant = star.nebula?.remnant
    const linked = [...star.nebula?.illuminating_star_links ?? [], remnant?.neutron_star, remnant?.black_hole, remnant?.surviving_star]
      .flatMap((object) => object && owners.has(object.id) ? [owners.get(object.id)!.star] : [])
    // Components absorbed by another record link to the surviving page.
    const related = [...new Map([...systems.get(id)?.components.map((component) => component.star) ?? [], ...linked].filter((object) => object.id !== id)
      .map((object) => [canonical(object.id), object.name] as const))].map(([componentId, name]) => ({ id: componentId, name }))
    const page: ObjectPage = { name: star.name, catalog, description: brief(description), facts, ...(planets > 0 ? { planets } : {}), related, ...(star.constellation && constellations.has(star.constellation) ? { constellation: star.constellation } : {}) }
    return [id, page]
  }))
}

interface TopListEntry { name: string; value?: number; fields?: string[]; distance_pc: number; note?: string; constellation: string; object: { id: string } | null }
interface TopListTable { title?: string; metric?: string; unit?: string; digits?: number; columns?: string[]; entries: TopListEntry[] }
interface TopList extends Omit<TopListTable, 'entries'> { id: string; title: string; description: string; method?: string; source?: { label: string; url: string }; entries?: TopListEntry[]; groups?: TopListTable[] }
interface ConstellationArticle { name: string; wikipedia: string; introduction: string; sections: { title: string; paragraphs: string[] }[] }
interface ConstellationEntry { slug: string; chart: ConstellationChart; article: ConstellationArticle }

function loadConstellations(): ConstellationEntry[] {
  const directory = join(root, 'src/data/constellations')
  return readdirSync(directory).filter((name) => /^[a-z-]+\.json$/.test(name)).sort().map((name) => {
    const chart = JSON.parse(readFileSync(join(directory, name), 'utf8')) as ConstellationChart
    const slug = constellationSlug(chart.name)
    return { slug, chart, article: JSON.parse(readFileSync(join(root, 'src/data/constellation-info', `${slug}.json`), 'utf8')) as ConstellationArticle }
  })
}

function pageId(pages: Record<string, ObjectPage | ObjectPageAlias>, id: string | undefined): string | undefined {
  const page = id === undefined ? undefined : pages[id]
  return page && ('canonical' in page ? page.canonical : id)
}

/** Turns Info links into page links, `[label](/path)`, or plain labels where no page exists or the link names the page itself. */
function pageLinks(pages: Record<string, ObjectPage | ObjectPageAlias>, text: string, self?: string): string {
  return parseInfoLinks(text).map((part) => {
    if (typeof part === 'string') return part
    const [kind, target = ''] = part.reference.split(':')
    const object = kind === 'object' ? pageId(pages, target.slice(target.indexOf('/') + 1)) : undefined
    const path = object ? objectPath(object) : kind === 'constellation' ? explorePath('constellations', constellationSlug(target)) : kind === 'list' ? explorePath('lists', target) : undefined
    return path && object !== self ? `[${part.label}](${path})` : part.label
  }).join('')
}

/** Pages for /lists/<id> and /constellations/<slug>, with values formatted as the Explore cards show them in light-years. */
function explorePages(pages: Record<string, ObjectPage | ObjectPageAlias>, constellationEntries: readonly ConstellationEntry[]): ExplorePages {
  const linked = (id: string | undefined) => {
    const target = pageId(pages, id)
    return target ? { id: target } : {}
  }
  // Literature distances carry about three significant figures.
  const lightYears = (pc: number) => (pc * LIGHT_YEARS_PER_PARSEC).toLocaleString('en-US', { maximumSignificantDigits: 3 })
  const fixed = (value: number, digits: number) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace('-', '−')
  const listTable = (table: TopListTable, title?: string): ExploreTable => ({
    ...title ? { title } : {},
    ranked: true,
    columns: ['Name', 'Distance (ly)', ...table.metric ? [table.unit ? `${table.metric} (${table.unit === 'distance' ? 'ly' : table.unit})` : table.metric] : [], ...table.columns ?? [], 'Constellation'],
    rows: table.entries.map((entry) => ({
      name: entry.name, ...linked(entry.object?.id),
      values: [lightYears(entry.distance_pc), ...table.metric ? [entry.value === undefined ? '—' : table.unit === 'distance' ? lightYears(entry.value) : fixed(entry.value, table.digits ?? 0)] : [],
        ...entry.fields?.map((field) => field || '—') ?? [], entry.constellation],
    })),
  })
  const lists = (topLists.lists as TopList[]).map((list): [string, ExplorePage] => {
    const entries = list.groups?.flatMap((group) => group.entries) ?? list.entries!
    return [list.id, {
      name: list.title, title: list.title, description: list.description,
      paragraphs: [list.description, ...list.method ? [list.method] : []], sections: [],
      tables: list.groups ? list.groups.map((group) => listTable(group, group.title)) : [listTable({ ...list, entries: list.entries! })],
      notes: entries.filter((entry) => entry.note).map((entry) => `${entry.name}: ${entry.note}`),
      ...list.source ? { source: list.source } : {},
      related: { title: 'Top lists', pages: topLists.lists.filter(({ id }) => id !== list.id).map(({ id, title }) => ({ path: explorePath('lists', id), name: title })) },
    }]
  })
  const names = new Set(constellationEntries.map(({ chart }) => chart.name))
  const links = (text: string) => pageLinks(pages, text)
  const constellations = constellationEntries.map(({ slug, chart, article }): [string, ExplorePage] => {
    const introduction = links(`${chart.name} ${article.introduction}`)
    const neighbors = [...new Set(chart.boundaries.map(({ neighbor }) => neighbor))].filter((name) => names.has(name)).sort()
    return [slug, {
      name: chart.name, title: constellationPageTitle(chart.name),
      description: brief(leadSentences(introduction.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'))),
      paragraphs: [introduction],
      sections: article.sections.map((section) => ({ title: section.title, paragraphs: section.paragraphs.map(links) })),
      tables: [{
        title: `Stars of the ${chart.name} figure`,
        columns: ['Star', 'Bayer designation', 'Apparent magnitude (V)', 'Distance (ly)'],
        rows: [...chart.stars].sort((first, second) => first.magnitude_v - second.magnitude_v).map((star) => ({
          name: star.name, ...linked(star.object.id),
          values: [star.bayer ? `${star.bayer} ${chart.abbreviation}` : '—', fixed(star.magnitude_v, 2), lightYears(Math.hypot(star.object.x_pc, star.object.y_pc, star.object.z_pc))],
        })),
      }],
      notes: [],
      source: { label: `Wikipedia: ${article.name}`, url: article.wikipedia },
      related: { title: 'Neighboring constellations', pages: neighbors.map((name) => ({ path: explorePath('constellations', constellationSlug(name)), name })) },
    }]
  })
  return { lists: Object.fromEntries(lists), constellations: Object.fromEntries(constellations) }
}

const WHITE_DWARF_REFERENCES = join(root, 'src/data/white-dwarf-class-references.json')

// Values retired as wrong by a reviewed correction stay in the ledger only.
const retirements = (JSON.parse(readFileSync(join(root, 'catalog-work/reviewed-data-retirements.json'), 'utf8')) as { retirements: ReviewedRetirement[] }).retirements
// Measured log g is attached, and model masses are set apart, after completion so that companion records are covered too.
const supplementCompleted = (stars: readonly Star[]) => withoutRetiredValues(supplementMasses(supplementSurfaceGravity(stars)), retirements).map(withReadableSources)
// Generation needs each catalog's completed records several times.
const shippedCatalogs = new WeakMap<readonly Star[], Star[]>()
const shipped = (stars: readonly Star[]): Star[] => {
  let records = shippedCatalogs.get(stars)
  if (!records) shippedCatalogs.set(stars, records = supplementCompleted(completeCatalogCompanions(stars)))
  return records
}

/** The selected-object card shows these records' source texts. */
function requirePublicText(files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    const found = REPOSITORY_REFERENCE.exec(content)
    if (found) throw new Error(`${file} refers to a repository file: …${content.slice(Math.max(0, found.index - 80), found.index + 80)}…`)
  }
}

function shippedStars(catalogs: { stars: Parameters<typeof completeCatalogCompanions>[0] }[]) {
  return catalogs.flatMap((catalog) => shipped(catalog.stars))
}

/** The committed table must hold exactly the references bundled white dwarfs request; the grid is not needed here. */
function requireWhiteDwarfReferences(catalogs: { stars: Parameters<typeof completeCatalogCompanions>[0] }[]): void {
  const required = [...requiredWhiteDwarfReferences(shippedStars(catalogs)).keys()]
  const committed = Object.keys((JSON.parse(readFileSync(WHITE_DWARF_REFERENCES, 'utf8')) as { references: Record<string, unknown> }).references)
  if (JSON.stringify(required) !== JSON.stringify(committed)) {
    const missing = required.filter((key) => !committed.includes(key))
    const unused = committed.filter((key) => !required.includes(key))
    throw new Error(`White dwarf class references are stale (missing: ${missing.join(', ') || 'none'}; unused: ${unused.join(', ') || 'none'}). Run \`npm run catalog:white-dwarf-references\`.`)
  }
}

function writeWhiteDwarfReferences(): void {
  const catalogs = loadCatalogPackages()
  writeManagedFiles(safeOutputDirectory(join(root, 'src/data')), {
    'white-dwarf-class-references.json': JSON.stringify(buildWhiteDwarfClassReferences(shippedStars(catalogs)), null, 2) + '\n',
  }, true)
  console.log(`Wrote ${requiredWhiteDwarfReferences(shippedStars(catalogs)).size} white dwarf class references.`)
}

function loadCatalogPackages() {
  return loadPackageStars(packageDefinitions()).map(({ manifest, stars }) => ({
    id: manifest.id,
    extends: manifest.extends,
    stars: supplement(stars),
  }))
}

function generate(): void {
  const catalogs = loadCatalogPackages()
  requireConsistentCatalogs(catalogs)
  const detailFiles: Record<string, string> = {}
  type MapRecord = ReturnType<typeof splitCatalogDetails>['mapStar']
  const splitRecords = (stars: Parameters<typeof splitCatalogDetails>[0][]) => new Map(stars.map((star) => {
    const content = JSON.stringify(catalogDetails(star))
    const hash = createHash('sha256').update(content).digest('hex').slice(0, 16)
    const key = `${star.id}-${hash}`
    const { mapStar, record, details } = splitCatalogDetails(star, key)
    const { catalog_detail_key: _key, sky_position: _sky, hip_numbers: _hip, ...mapFields } = mapStar
    if (!isDeepStrictEqual({ ...mapFields, ...details }, star)) throw new Error(`Catalog detail split lost data: ${star.id}`)
    const file = `catalog-detail-${key}.json`
    if (detailFiles[file] && detailFiles[file] !== content + '\n') throw new Error(`Catalog detail key collision: ${key}`)
    detailFiles[file] = content + '\n'
    return [star.id, { mapStar, record, hash, designations: details.designations }] as const
  }))
  const split = new Map(catalogs.map(({ id, stars }) =>
    [id, splitRecords(supplementObjectIdentities(shipped(stars), identities, { preserveAuthoredNames: true }))]))
  const effective = new Map([...split].map(([id, rows]) => [id, [...rows.values()].map(({ mapStar }) => mapStar)]))
  // An extending payload ships only records that its base payload lacks or differs in.
  const extensionRecords = (id: string, base: MapRecord[], records: MapRecord[]) => {
    const baseById = new Map(base.map((record) => [record.id, record]))
    const delta = records.filter((record) => !isDeepStrictEqual(baseById.get(record.id), record))
    const composed = new Map(composeCatalog(base, delta).map((record) => [record.id, record]))
    if (composed.size !== records.length || records.some((record) => !isDeepStrictEqual(composed.get(record.id), record))) {
      throw new Error(`Extending catalog payload does not reproduce its records: ${id}`)
    }
    return delta
  }
  const payloadRows = new Map(catalogs.map(({ id, extends: baseId }) =>
    [id, baseId ? extensionRecords(id, effective.get(baseId)!, effective.get(id)!) : effective.get(id)!]))
  const payload = (id: string, baseId: string | undefined, count: number, schemaVersion: number, rows: object[]) => JSON.stringify(
    { schemaVersion, catalogId: id, ...(baseId ? { extends: baseId } : {}), sourceObjectCount: count, stars: rows }) + '\n'
  const files = Object.fromEntries(catalogs.map(({ id, extends: baseId, stars }) =>
    [`${id}.json`, payload(id, baseId, stars.length, 4, payloadRows.get(id)!)]))
  // Rows with their designations and astrometry, for audits and tests; never shipped.
  writeGeneratedData('catalog-records', Object.fromEntries(catalogs.map(({ id, extends: baseId, stars }) =>
    [`${id}.json`, payload(id, baseId, stars.length, 3, payloadRows.get(id)!.map((row) => split.get(id)!.get(row.id)!.record))])))
  // Loaded when object search is first used; keyed like the detail entries, so merged rows can find theirs.
  writeGeneratedData('catalog-designations', Object.fromEntries(catalogs.map(({ id }) =>
    [`designations-${id}.json`, JSON.stringify(Object.fromEntries(payloadRows.get(id)!.flatMap((row) => {
      const { hash, designations } = split.get(id)!.get(row.id)!
      return designations ? [[hash, designations]] : []
    }))) + '\n'])))
  requirePublicText(detailFiles)
  writeGeneratedData('catalog-details', detailFiles)
  const references = buildCatalogClassReferences(catalogs.map((catalog) => ({ ...catalog, stars: shipped(catalog.stars) })), (id) => components.get(id))
  requireWhiteDwarfReferences(catalogs)
  writeManagedFiles(safeOutputDirectory(join(root, 'src/data')), {
    // Display summaries: six significant digits exceed the cards' precision and halve the bundled file.
    'catalog-class-references.json': JSON.stringify(references, (_key, value: unknown) =>
      typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value, 2) + '\n',
  }, true)
  console.log(`Generated ${references.classes.length} class samples from ${references.uniqueObjects} distinct objects across ${catalogs.length} catalogs.`)
  const output = safeOutputDirectory(join(root, 'src/data/generated/catalogs'))
  writeManagedFiles(output, files, true)
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.json') && !Object.hasOwn(files, entry.name)) rmSync(join(output, entry.name))
  }
  console.log(`Generated ${Object.keys(files).length} browser catalog payloads.`)
  const charts: Record<string, string> = {}
  const chartCompanions: Record<string, string> = {}
  // The observer sky's overlay: each figure's line stars with their motion, and every shared IAU border once.
  const figures: ConstellationFigures = { constellations: [], boundaries: [], boundarySides: [] }
  const borderNames: [string, string][] = []
  const borderKey = (abbreviation: string) => abbreviation.toUpperCase().replace(/^SER\d$/, 'SER')
  for (const file of readdirSync(join(root, 'src/data/constellations')).filter((file) => file.endsWith('.json'))) {
    const chart = JSON.parse(readFileSync(join(root, 'src/data/constellations', file), 'utf8')) as ConstellationChart
    const figureIndex = new Map(chart.stars.map((figure, index) => [figure.hip, index]))
    figures.constellations.push({
      name: chart.name, center: [chart.center.ra_deg, chart.center.dec_deg],
      stars: chart.stars.map(({ object: { x_pc, y_pc, z_pc, vx_kms, vy_kms, vz_kms, raw_astrometry: raw } }) => vx_kms === null || vy_kms === null || vz_kms === null
        // Without a stored velocity the map moves the star by its proper motion alone.
        ? { x_pc, y_pc, z_pc, vx_kms: null, vy_kms: null, vz_kms: null, raw_astrometry: raw && { ra_deg: raw.ra_deg, dec_deg: raw.dec_deg, parallax_mas: raw.parallax_mas, pm_ra_cosdec_masyr: raw.pm_ra_cosdec_masyr, pm_dec_masyr: raw.pm_dec_masyr, radial_velocity_kms: raw.radial_velocity_kms } }
        : { x_pc, y_pc, z_pc, vx_kms, vy_kms, vz_kms }),
      lines: chart.lines.flat().map((hip) => figureIndex.get(hip)!),
    })
    for (const { neighbor, neighbor_abbreviation, points } of chart.boundaries) {
      if (borderKey(chart.abbreviation) >= borderKey(neighbor_abbreviation)) continue
      figures.boundaries.push(points.flatMap(({ ra_deg, dec_deg }) => [ra_deg, dec_deg]))
      borderNames.push([chart.name, neighbor])
    }
    // Chart records are compared with component records, so both need the same source texts.
    charts[file] = JSON.stringify({ ...chart, stars: chart.stars.map((figure) => ({ ...figure, object: withReadableSources(figure.object) })),
      sources: chart.sources.map(({ label, url }) => ({ label, url })) }) + '\n'
    const needed = new Set(completeCatalogCompanions(chart.stars.map((figure) => figure.object))
      .map((star) => starComponentIdentity(star.id)?.canonicalStarId ?? star.id))
    chartCompanions[`${chart.name}.json`] = JSON.stringify(supplementObjectIdentities(supplementCompleted((companionData.stars as Star[]).filter((star) => needed.has(star.id))), identities, { preserveAuthoredNames: true })) + '\n'
  }
  const figureOrder = new Map(figures.constellations.map(({ name }, index) => [name, index]))
  figures.boundarySides = borderNames.map(([first, second]) => [figureOrder.get(first)!, figureOrder.get(second)!])
  requirePublicText({ ...charts, ...chartCompanions })
  writeGeneratedData('constellation-charts', charts)
  writeGeneratedData('constellation-companions', chartCompanions)
  // Six significant digits keep positions within arcseconds.
  writeGeneratedData('constellation-figures', { 'figures.json': JSON.stringify(figures, (_key, value: unknown) =>
    typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value) + '\n' })
  // Retired IDs serve their article from the surviving record; component IDs already resolve by identity.
  const legacyIds: Record<string, string> = legacyStarIds.ids
  const articleId = (id: string) => starComponentIdentity(id) ? id : legacyIds[id] ?? id
  // Exact catalog IDs of the same object in another catalog or record; resolved only through the startup index.
  const articleEntries = [starInfo, nearest100Info, constellationStarInfo, compactObjectInfo, nebulaInfo, galaxyInfo, starClusterInfo, darkCloudInfo].flatMap((dataset) =>
    Object.entries(dataset.articles).map(([id, definition]) => {
      const { aliases = [], ...article } = definition as typeof definition & { aliases?: string[] }
      return { id: articleId(id), reviewedAt: dataset.reviewedAt, article, aliases }
    }))
  const starInfoAliases = Object.fromEntries(articleEntries.flatMap(({ id, aliases }) => aliases.map((alias) => [alias, id])))
  const orbitFiles = Object.fromEntries([...stellarOrbits.systems, ...compactOrbits.systems].map((system) =>
    [`stellar-orbit-${system.systemId}.json`, JSON.stringify(system.orbits) + '\n']))
  writeGeneratedData('stellar-orbits', orbitFiles)
  const orbitSystemIds = [...stellarOrbits.systems, ...compactOrbits.systems].map((system) => system.systemId)
  const systemFiles = Object.fromEntries([...planetarySystems.systems, ...nearbyPlanets.systems].map((system) =>
    [`planetary-system-${system.hostStarId}.json`, JSON.stringify({ system, planets: nearbyPlanets.planets.filter((planet) => planet.hostStarId === system.hostStarId) }) + '\n']))
  writeGeneratedData('planetary-systems', systemFiles)
  const planetCounts = Object.fromEntries([...planetarySystems.systems, ...nearbyPlanets.systems].map((system) => [system.hostStarId, system.planets.length]))
  const nebulae = loadNebulaOverlay()
  // A remnant's neutron star, black hole or surviving star links back to the remnant without loading the nebula overlay.
  const remnantLinks = Object.fromEntries(nebulae.objects.flatMap(({ id, name, nebula }) =>
    [nebula?.remnant?.neutron_star, nebula?.remnant?.black_hole, nebula?.remnant?.surviving_star].flatMap((linked) => linked ? [[linked.id, { id, name }]] : [])))
  writeManagedFiles(safeOutputDirectory(join(root, 'src/data/generated')), {
    'startup-index.json': JSON.stringify({ catalogObjectCounts: Object.fromEntries(catalogs.map(({ id }) => [id, effective.get(id)!.length])), planetCounts, planetHostAliases: nearbyPlanets.aliases, starInfoIds: [...new Set(articleEntries.map(({ id }) => id))], starInfoAliases, planetInfoIds: [...planetDetails.planets, ...smallBodies.objects].map((planet) => planet.id), remnantLinks }) + '\n',
    'planet-details.json': JSON.stringify({ earth: planetDetails.earth, planets: planetDetails.planets }) + '\n',
    'planet-moons.json': JSON.stringify({ ...planetDetails.moons, ...smallBodies.moons }) + '\n',
    'small-body-details.json': JSON.stringify({ objects: smallBodies.objects }) + '\n',
    'exoplanet-source.json': JSON.stringify({ retrieved: nearbyPlanets.retrieved }) + '\n',
    // Loaded with the orbit module, so systems without solutions request nothing.
    'stellar-orbit-ids.json': JSON.stringify(orbitSystemIds) + '\n',
  }, true)
  const { manifest: overlayManifest, objects } = loadCompactOverlay()
  const molecularClouds = loadMolecularCloudOverlay()
  const bubbles = loadBubbleOverlay()
  const galaxies = loadGalaxyOverlay()
  const starClusters = loadStarClusterOverlay()
  const overlayFiles = {
    [`${overlayManifest.id}.json`]: JSON.stringify({ schemaVersion: 1, overlayId: overlayManifest.id, objects: objects.map(withReadableSources) }) + '\n',
    [`${nebulae.manifest.id}.json`]: JSON.stringify({ schemaVersion: 1, overlayId: nebulae.manifest.id, objects: nebulae.objects }) + '\n',
    [`${molecularClouds.manifest.id}.json`]: JSON.stringify({ schemaVersion: 1, overlayId: molecularClouds.manifest.id, objects: molecularClouds.objects }) + '\n',
    [`${bubbles.manifest.id}.json`]: JSON.stringify({ schemaVersion: 1, overlayId: bubbles.manifest.id, objects: bubbles.objects }) + '\n',
    [`${galaxies.manifest.id}.json`]: JSON.stringify({ schemaVersion: 1, overlayId: galaxies.manifest.id, objects: galaxies.objects }) + '\n',
    [`${starClusters.manifest.id}.json`]: JSON.stringify({ schemaVersion: 1, overlayId: starClusters.manifest.id, objects: starClusters.objects }) + '\n',
  }
  requirePublicText(overlayFiles)
  writeGeneratedData('overlays', overlayFiles)
  console.log(`Generated ${objects.length} compact-object, ${nebulae.objects.length} nebula, ${molecularClouds.objects.length} molecular-cloud, ${bubbles.objects.length} bubble, ${galaxies.objects.length} galaxy and ${starClusters.objects.length} star-cluster overlay rows.`)
  // Same resolution as starInfoArticleId: system, canonical component, then reviewed alias.
  const articles = new Map(articleEntries.map(({ id, article }) => [id, article as ArticleSummary]))
  const articleIdFor = (starId: string) => {
    const identity = starComponentIdentity(starId)
    return [identity?.systemId ?? starId, identity?.canonicalStarId ?? starId, starInfoAliases[starId]].find((candidate) => candidate !== undefined && articles.has(candidate))
  }
  const constellationEntries = loadConstellations()
  const extended = [nebulae, starClusters, galaxies, bubbles, molecularClouds]
  const pages = objectPages([...catalogs.map(({ id }) => ({ catalog: id, stars: effective.get(id)! })), { catalog: overlayManifest.id, stars: objects },
    ...extended.map(({ manifest, objects }) => ({ catalog: manifest.id, stars: objects, extended: true as const }))],
    new Set(constellationEntries.map(({ chart }) => chart.name)))
  // Named objects in the order that claims a shared name: what an article is about, then overlays, then catalogs.
  const overlays = [{ manifest: overlayManifest, objects }, ...extended]
  const extendedObjects = new Map<string, Star>(extended.flatMap(({ objects }) => objects.map((object) => [object.id, object as Star] as const)))
  const designations = new Map<string, string[]>()
  for (const star of catalogs.flatMap(({ stars }) => stars)) {
    const page = pages[star.id]
    const id = page && 'canonical' in page ? page.canonical : star.id
    designations.set(id, [...designations.get(id) ?? [], ...objectDesignations(star)])
  }
  const linkable = new Map<string, LinkableObject>([
    ...overlays.flatMap((overlay) => overlay.objects.map(({ id, name, designations }) => [id, { catalog: overlay.manifest.id, id, name, designations }] as const)),
    ...Object.entries(pages).flatMap(([id, page]) => 'canonical' in page || extendedObjects.has(id) ? [] : [[id, { catalog: page.catalog, id, name: page.name, designations: designations.get(id), star: page.catalog !== overlayManifest.id }] as const]),
  ])
  const linkableObject = (id: string) => {
    const page = pages[id]
    return linkable.get(page && 'canonical' in page ? page.canonical : id)
  }
  const articleSubjects = new Map<string, string[]>()
  for (const id of linkable.keys()) {
    const article = articleIdFor(id)
    if (article) articleSubjects.set(article, [...articleSubjects.get(article) ?? [], id])
  }
  const systemComponents = new Map(reviewedStarSystems.map((system) => [system.id, system.components.flatMap(({ starId, alternateStarIds = [] }) => [starId, ...alternateStarIds])]))
  const articleObjects = articleEntries.flatMap(({ id, article }) => {
    const object = [id, ...systemComponents.get(id) ?? [], ...articleSubjects.get(id) ?? []].map(linkableObject).find(Boolean)
    return object ? [{ ...object, name: article.name }] : []
  })
  const linkArticle = infoLinker([...articleObjects, ...linkable.values()], constellationEntries.map(({ chart }) => chart.name), new Map((topLists.lists as TopList[]).map((list) =>
    [list.id, new Set((list.groups?.flatMap((group) => group.entries) ?? list.entries!).flatMap(({ object }) => object ? [object.id] : []))])))
  const linkedArticles = new Map<string, ArticleSummary>()
  writeGeneratedData('star-articles', Object.fromEntries(articleEntries.map(({ id, reviewedAt, article }) => {
    const [introduction, ...texts] = linkArticle([article.introduction, ...article.sections.map(({ text }) => text)], { name: article.name, ids: articleSubjects.get(id) ?? [id] })
    const linked = { ...article, introduction: introduction!, sections: article.sections.map((section, index) => ({ ...section, text: texts[index]! })) }
    linkedArticles.set(id, linked)
    return [`star-article-${id}.json`, JSON.stringify({ reviewedAt, article: linked }) + '\n']
  })))
  // One page carries each article, with its mentions linked as on the Info card; the other objects it covers link to that page.
  for (const [id, page] of Object.entries(pages)) {
    if ('canonical' in page) continue
    const object = extendedObjects.get(id)
    const names = (object ? objectDesignations(object) : uniqueDesignations([...split.values()].flatMap((rows) => rows.get(id)?.designations ?? []), page.name)).slice(0, PAGE_DESIGNATIONS)
    if (names.length) page.facts.push(['Designations', names.join(', ')])
    const articleId = articleIdFor(id)
    if (!articleId) continue
    const owner = [articleId, ...systemComponents.get(articleId) ?? [], ...articleSubjects.get(articleId) ?? []].map((candidate) => pageId(pages, candidate))
      .find((candidate) => candidate !== undefined && articleIdFor(candidate) === articleId)!
    const article = linkedArticles.get(articleId)!
    if (owner !== id) {
      if (!page.related.some((object) => object.id === owner)) page.related.push({ id: owner, name: (pages[owner] as ObjectPage).name })
      continue
    }
    page.description = brief(`${article.name} ${articles.get(articleId)!.introduction}`)
    page.introduction = pageLinks(pages, `${article.name} ${article.introduction}`, id)
    if (article.sections.length) page.sections = article.sections.map(({ title, text }) => ({ title, text: pageLinks(pages, text, id) }))
  }
  // Authored `hip:` and `id:` references name an object; the linker adds the mentions without one.
  const linkedConstellations = constellationEntries.map(({ slug, chart, article }) => {
    const resolve = (text: string) => text.replace(/\[([^\]]+)\]\((hip|id):([^)]+)\)/g, (_, label: string, kind: string, reference: string) => {
      const id = kind === 'hip' ? chart.stars.find((star) => star.hip === Number(reference))!.object.id : reference
      const object = linkableObject(id)
      if (!object) throw new Error(`${chart.name} Info links to an unknown object: ${kind}:${reference}`)
      return infoLink(label, `object:${object.catalog}/${object.id}`)
    })
    const texts = linkArticle([article.introduction, ...article.sections.flatMap(({ paragraphs }) => paragraphs)].map(resolve), { name: chart.name, ids: [] })
    const introduction = texts.shift()!
    return { slug, chart, article: { ...article, introduction, sections: article.sections.map((section) => ({ ...section, paragraphs: texts.splice(0, section.paragraphs.length) })) } }
  })
  writeGeneratedData('constellation-info', Object.fromEntries(linkedConstellations.map(({ slug, article }) => [`${slug}.json`, JSON.stringify(article) + '\n'])))
  const explore = explorePages(pages, linkedConstellations)
  // The Worker bundles the Explore pages; the app never loads them.
  writeManagedFiles(safeOutputDirectory(join(root, 'src/data/generated')), {
    'object-pages.json': JSON.stringify(pages) + '\n',
    'explore-pages.json': JSON.stringify(explore) + '\n',
  }, true)
  console.log(`Generated ${Object.keys(pages).length} object pages, ${Object.keys(explore.lists).length} top-list pages and ${Object.keys(explore.constellations).length} constellation pages.`)
}

try {
  if (command === 'validate' && args.length <= 1) validate(args[0])
  else if (command === 'generate' && args.length === 0) generate()
  else if (command === 'white-dwarf-references' && args.length === 0) writeWhiteDwarfReferences()
  else if (command === 'build' && (args.length === 2 || (args.length === 3 && args[2] === '--force'))) {
    const inputPath = resolve(args[0]!)
    const output = resolve(args[1]!)
    const force = args[2] === '--force'
    const value: unknown = JSON.parse(readFileSync(inputPath, 'utf8'))
    if (!value || typeof value !== 'object') throw new Error('Adopted input must be a JSON object.')
    const input = value as Record<string, unknown>
    if (typeof input.candidatesCsv !== 'string' || !input.candidatesCsv.trim()) throw new Error('Adopted input requires candidatesCsv, relative to this JSON file.')
    const manifest = parseCatalogManifest(JSON.stringify(input.manifest))
    const candidates = readFileSync(containedInput(inputPath, input.candidatesCsv), 'utf8')
    const built = buildCatalog(manifest, candidates, input.provenance)
    const files = { 'catalog.json': JSON.stringify(built.manifest, null, 2) + '\n', 'stars.csv': built.csv, 'provenance.json': JSON.stringify(built.provenance, null, 2) + '\n' }
    writeManagedFiles(output, files, force)
    validate(output)
  } else throw new Error('Usage: catalogs.ts validate [catalog-directory] | generate | white-dwarf-references | build <adopted-input.json> <output-directory> [--force]')
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
