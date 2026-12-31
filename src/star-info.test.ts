import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { generatedJsonFetch } from './test-support/generated-json'
import csv from './data/stars.csv?raw'
import nearest100Csv from './data/catalogs/nearest-100/stars.csv?raw'
import brightStarsCsv from '../catalog-work/bright-stars/retired-catalog/stars.csv?raw'
import definitions from './data/star-info.json'
import nearest100Definitions from './data/nearest-100-info.json'
import constellationDefinitions from './data/constellation-star-info.json'
import compactDefinitions from './data/compact-object-info.json'
import nebulaDefinitions from './data/nebula-info.json'
import nebulaObjects from './data/overlays/nebulae/objects.json'
import bubbleObjects from './data/overlays/bubbles/objects.json'
import galaxyDefinitions from './data/galaxy-info.json'
import galaxyObjects from './data/overlays/galaxies/objects.json'
import starClusterDefinitions from './data/star-cluster-info.json'
import starClusterObjects from './data/overlays/star-clusters/objects.json'
import darkCloudDefinitions from './data/dark-cloud-info.json'
import molecularCloudObjectsRaw from './data/overlays/molecular-clouds/objects.json?raw'
import legacyStarIds from './data/legacy-star-ids.json'
import westernCsv from './data/catalogs/western-constellation-stars/stars.csv?raw'
import nearest1000Csv from './data/catalogs/nearest-1000/stars.csv?raw'
import { parseStarCatalog } from './catalog'
import { loadStarInfo, starInfoForId } from './star-info'
import { starInfoAvailable } from './star-info-availability'
import { reviewedStarSystems, starComponentIdentity } from './star-systems'

const stars = parseStarCatalog(csv)
// Retired bright IDs serve their articles from the surviving record.
const surviving = (id: string) => (legacyStarIds.ids as Record<string, string>)[id] ?? id
beforeAll(async () => {
  vi.stubGlobal('fetch', generatedJsonFetch)
  await Promise.all([...Object.keys(definitions.articles), ...Object.keys(nearest100Definitions.articles),
    ...Object.keys(constellationDefinitions.articles).map(surviving), ...Object.keys(compactDefinitions.articles), ...Object.keys(nebulaDefinitions.articles), ...Object.keys(galaxyDefinitions.articles), ...Object.keys(starClusterDefinitions.articles), ...Object.keys(darkCloudDefinitions.articles)].map(loadStarInfo))
})
afterAll(() => vi.unstubAllGlobals())

describe('nearest-neighbor articles', () => {
  it('covers all 22 original objects with 15 distinct sourced articles', () => {
    expect(stars).toHaveLength(22)
    const articles = stars.map(({ id }) => starInfoForId(id))
    expect(articles.every(Boolean)).toBe(true)
    expect(new Set(articles).size).toBe(15)
    for (const info of new Set(articles)) {
      expect(info!.introduction.source?.url).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\//)
      expect(info!.sections.every((section) => section.source?.url.startsWith('https://'))).toBe(true)
    }
  })

  it.each([
    ['alpha-centauri-a', 'alpha-centauri-b', 'proxima-centauri', 'hip-71683'],
    ['sirius-a', 'sirius-b', 'hip-32349'],
    ['luhman-16-a', 'luhman-16-b'],
    ['luyten-726-8-a', 'luyten-726-8-b'],
    ['ez-aquarii-a', 'ez-aquarii-b', 'ez-aquarii-c'],
  ])('shares one article for %s and its companions or catalog aliases', (...ids) => {
    const article = starInfoForId(ids[0]!)
    expect(article).toBeDefined()
    for (const id of ids.slice(1)) expect(starInfoForId(id)).toBe(article)
  })

  it('does not associate unrelated stars by name or proximity', () => {
    // A familiar name alone is not a reviewed catalog identity.
    expect(starInfoForId('tau-ceti')).toBeUndefined()
    expect(starInfoForId('unknown')).toBeUndefined()
  })
})

describe('pulsar articles', () => {
  it('serve every article, sourced, with the pulsar and its measured companion sharing one', () => {
    for (const id of Object.keys(compactDefinitions.articles)) {
      const info = starInfoForId(id)
      expect(info?.introduction.text, id).toMatch(/^[a-z]/)
      expect(info!.introduction.source?.url).toMatch(/^https:\/\//)
      expect(info!.sections.every((section) => section.source?.url.startsWith('https://'))).toBe(true)
    }
    for (const pulsar of ['psr-j0437m4715', 'psr-j0453p1559', 'psr-j1537p1155', 'psr-j1614m2230', 'psr-j2222m0137', 'gaia-bh1', 'gaia-bh2', 'gaia-bh3', 'gaia-bh4', 'gaia-bh15', 'gaia-bh21', 'gaia-bh26', 'gaia-bh27', 'gaia-bh44', 'gaia-bh51', 'gaia-ns1', 'cygnus-x-1', 'a0535p26']) {
      expect(starInfoForId(pulsar)).toBeDefined()
      expect(starInfoForId(`${pulsar}-b`)).toBe(starInfoForId(pulsar))
    }
    expect(starInfoForId('v404-cygni-c')).toBe(starInfoForId('v404-cygni'))
    expect(starInfoForId('psr-j1959p2048-b')).toBe(starInfoForId('psr-j1959p2048'))
    // The Double Pulsar's two ATNF records share one article.
    expect(starInfoForId('psr-j0737m3039b')).toBe(starInfoForId('psr-j0737m3039a'))
  })
})

describe('nebula articles', () => {
  it('cover every nebula and bubble in the overlays, sourced', () => {
    const objects = [...nebulaObjects.objects, ...bubbleObjects.objects]
    expect(Object.keys(nebulaDefinitions.articles).sort()).toEqual(objects.map(({ id }) => id).sort())
    for (const { id } of objects) {
      const info = starInfoForId(id)
      expect(starInfoAvailable(id), id).toBe(true)
      expect(info?.introduction.text, id).toMatch(/^[a-z]/)
      expect(info!.introduction.source?.url, id).toMatch(/^https:\/\//)
      expect(info!.sections.every((section) => section.source?.url.startsWith('https://')), id).toBe(true)
    }
  })

  it('links names to Wikipedia and keeps explicit references for the text', () => {
    for (const dataset of [nebulaDefinitions, compactDefinitions]) {
      for (const [id, article] of Object.entries(dataset.articles)) {
        if (!('wikipedia' in article)) continue
        const info = starInfoForId(id)!
        expect(info.introduction.source?.url, id).toBe(article.wikipedia)
        if (!('source' in article)) continue
        expect(info.introduction.citation?.url, id).toBe(article.source.url)
        for (const [index, section] of article.sections.entries()) {
          if (!('source' in section)) expect(info.sections[index]?.source?.url, id).toBe(article.source.url)
        }
      }
    }
  })

  it('shares the Eta Carinae article across both stars and keeps the Homunculus separate', () => {
    const system = starInfoForId('eta-carinae-system')
    expect(system).toBeDefined()
    expect(starInfoForId('eta-carinae-a')).toBe(system)
    expect(starInfoForId('eta-carinae-b')).toBe(system)
    expect(starInfoForId('homunculus-nebula')).not.toBe(system)
  })

  it('resolve every local image with its dimensions and credit', () => {
    const illustrated = Object.keys(nebulaDefinitions.articles).filter((id) => 'image' in nebulaDefinitions.articles[id as keyof typeof nebulaDefinitions.articles])
    expect(illustrated).toHaveLength(169)
    for (const id of illustrated) {
      const image = starInfoForId(id)?.image
      expect(image?.src, id).toContain(`${id}`)
      expect(image?.width, id).toBeLessThanOrEqual(600)
      expect(image?.alt.length, id).toBeGreaterThan(0)
      expect(image?.credit.length, id).toBeGreaterThan(0)
    }
  })
})

describe('dark nebula and molecular cloud articles', () => {
  it('serve sourced articles for catalog objects, shared by the parts of one cloud', () => {
    const ids = new Set((JSON.parse(molecularCloudObjectsRaw) as { objects: { id: string }[] }).objects.map(({ id }) => id))
    for (const [id, article] of Object.entries(darkCloudDefinitions.articles)) {
      expect(ids.has(id), id).toBe(true)
      const info = starInfoForId(id)
      expect(starInfoAvailable(id), id).toBe(true)
      expect(info?.introduction.text, id).toMatch(/^[a-z]/)
      expect(info!.introduction.source?.url, id).toMatch(/^https:\/\//)
      expect(info!.sections.every((section) => section.source?.url.startsWith('https://')), id).toBe(true)
      if ('image' in article) expect(info?.image?.src, id).toContain(id)
      for (const alias of 'aliases' in article ? article.aliases : []) {
        expect(ids.has(alias), alias).toBe(true)
        expect(starInfoForId(alias), alias).toBe(info)
      }
    }
  })
})

describe.each([
  ['galaxy', galaxyDefinitions, galaxyObjects],
  ['star cluster', starClusterDefinitions, starClusterObjects],
] as const)('%s articles', (kind, articles, overlay) => {
  it(`cover every ${kind} with a sourced, illustrated article`, () => {
    // An article may be shared by its aliases, such as the two halves of the Double Cluster; its image is named after its key.
    const keyOf = Object.fromEntries(Object.entries(articles.articles).flatMap(([key, article]) =>
      [key, ...'aliases' in article ? article.aliases as string[] : []].map((id) => [id, key])))
    expect(Object.keys(keyOf).sort()).toEqual(overlay.objects.map(({ id }) => id).sort())
    for (const { id } of overlay.objects) {
      const info = starInfoForId(id)
      expect(info, id).toBe(starInfoForId(keyOf[id]!))
      expect(starInfoAvailable(id), id).toBe(true)
      expect(info?.introduction.text, id).toMatch(/^[a-z]/)
      expect(info!.sections.every((section) => section.source?.url.startsWith('https://')), id).toBe(true)
      expect(info?.image?.src, id).toContain(keyOf[id])
      expect(info?.image?.width, id).toBeLessThanOrEqual(600)
      // Public-domain images, such as NASA's, carry no license.
      if (info?.image?.license) expect(info.image.license.url, id).toMatch(/^https:\/\/creativecommons\.org\//)
    }
  })
})

describe('bright-star articles', () => {
  const brightStars = parseStarCatalog(brightStarsCsv)

  it('makes Info available for every bright catalog entry, with 114 distinct system articles', () => {
    expect(brightStars).toHaveLength(126)
    expect(brightStars.filter(({ id }) => !starInfoAvailable(surviving(id)) || !starInfoForId(surviving(id))).map(({ id }) => id)).toEqual([])
    expect(new Set(brightStars.map(({ id }) => starInfoForId(surviving(id)))).size).toBe(114)
  })

  it('shares each article with all reviewed components and aliases, including companions outside the bright cutoff', () => {
    const catalogIds = new Set(brightStars.map(({ id }) => id))
    for (const system of reviewedStarSystems) {
      const ids = system.components.flatMap((component) => [component.starId, ...component.alternateStarIds ?? []])
      const representedId = ids.find((id) => catalogIds.has(id))
      if (!representedId) continue
      const article = starInfoForId(representedId)
      expect(article, system.id).toBeDefined()
      for (const id of ids) {
        expect(starInfoForId(id), id).toBe(article)
        expect(starInfoAvailable(id), id).toBe(true)
      }
    }
  })

  it('adds sourced articles without duplicating or replacing existing content', () => {
    const existingKeys = new Set([...Object.keys(definitions.articles), ...Object.keys(nearest100Definitions.articles)])
    expect(Object.keys(constellationDefinitions.articles)).toHaveLength(788)
    for (const [id, definition] of Object.entries(constellationDefinitions.articles)) {
      expect(existingKeys.has(id), id).toBe(false)
      const article = starInfoForId(surviving(id))!
      expect(article.introduction.label, id).toBe(definition.name)
      expect(article.introduction.source?.title, id).toMatch(id === 'msc-10444-6000' ? /reviewed 2026-12-26$/ : id === 'msc-16413-4846' ? /reviewed 2026-12-31$/ : /reviewed 2026-11-06$/)
      expect(article.introduction.source?.url, id).toMatch(/^https:\/\//)
      expect(article.sections.length, id).toBeGreaterThan(0)
      expect(new Set(article.sections.map(({ id }) => id)).size, id).toBe(article.sections.length)
      expect(article.sections.every((section) => section.source?.url.startsWith('https://')), id).toBe(true)
      expect(article.image, id).toBeUndefined()
    }
  })
})

describe('nearest-100 articles', () => {
  const nearest100 = parseStarCatalog(nearest100Csv)

  it('covers the Sun and all 100 catalog objects with 76 distinct sourced articles', () => {
    expect(nearest100).toHaveLength(101)
    const articles = nearest100.map(({ id }) => starInfoForId(id))
    expect(nearest100.filter((_, index) => !articles[index]).map(({ id }) => id)).toEqual([])
    expect(new Set(articles).size).toBe(76)
    for (const article of new Set(articles)) {
      expect(article!.introduction.source?.url).toMatch(/^https:\/\//)
      expect(article!.introduction.source?.title).toMatch(/reviewed 2026-10-2[68]$/)
      expect(article!.sections.length).toBeGreaterThan(0)
      expect(article!.sections.every((section) => section.source?.url.startsWith('https://'))).toBe(true)
    }
  })

  it('shares each system article with every reviewed component and alias, including companions beyond the cutoff', () => {
    const catalogIds = new Set(nearest100.map(({ id }) => id))
    for (const system of reviewedStarSystems) {
      const ids = system.components.flatMap((component) => [component.starId, ...component.alternateStarIds ?? []])
      const representedId = ids.find((id) => catalogIds.has(id))
      if (!representedId) continue
      const article = starInfoForId(representedId)
      expect(article, system.id).toBeDefined()
      for (const id of ids) expect(starInfoForId(id), id).toBe(article)
    }
    expect(starInfoForId('gj-229-bb')!.introduction.label).toBe('Gliese 229')
  })

  it('adds 61 text-only articles without replacing the original articles', () => {
    const originalKeys = new Set(Object.keys(definitions.articles))
    const addedKeys = Object.keys(nearest100Definitions.articles)
    expect(addedKeys).toHaveLength(61)
    expect(addedKeys.some((key) => originalKeys.has(key))).toBe(false)
    for (const id of addedKeys) {
      const article = starInfoForId(id)!
      expect(article, id).toBeDefined()
      expect(article.image, id).toBeUndefined()
      expect(article.sections.some((section) => section.image), id).toBe(false)
    }
  })
})

describe('single-star catalog aliases', () => {
  const westernIds = new Set(parseStarCatalog(westernCsv).map(({ id }) => id))
  const catalogIds = new Set([westernCsv, nearest1000Csv].flatMap((source) => parseStarCatalog(source).map(({ id }) => id)))
  const aliased = [definitions, nearest100Definitions, constellationDefinitions].flatMap((dataset) =>
    Object.entries(dataset.articles as Record<string, { aliases?: string[] }>)
      .flatMap(([id, article]) => (article.aliases ?? []).map((alias) => [id, alias] as const)))

  it('shares articles with other catalog records of the same stars', () => {
    expect(Object.fromEntries(aliased.map(([, alias]) => [alias, starInfoForId(alias)?.introduction.label]))).toEqual({
      'hip-16537': 'Epsilon Eridani', 'hip-8102': 'Tau Ceti', 'hip-97649': 'Altair',
      'hip-91262': 'Vega', 'hip-37826': 'Pollux', 'hip-69673': 'Arcturus', 'hip-67927': 'Muphrid',
      'cns5-2899': 'Denebola', 'cns5-0125': 'Beta Hydri', 'cns5-3915': 'Beta Trianguli Australis',
      'cns5-1208': 'Tabit', 'cns5-0938': 'Rana', 'cns5-4994': 'Delta Pavonis',
      'cns5-3922': 'Gamma Serpentis', 'cns5-5836': 'Iota Piscium', 'cns5-5277': 'Gamma Pavonis', 'cns5-0102': 'Zeta Tucanae',
      'cns5-3247': 'Beta Comae Berenices', 'cns5-0843': 'e Eridani',
    })
    for (const [id, alias] of aliased) {
      expect(catalogIds.has(alias), alias).toBe(true)
      expect(starComponentIdentity(alias), alias).toBeUndefined()
      expect(starInfoForId(alias), alias).toBe(starInfoForId(id))
    }
  })

  it('gives every constellation system one article shared by all of its components', () => {
    for (const system of reviewedStarSystems) {
      const ids = system.components.flatMap((component) => [component.starId, ...component.alternateStarIds ?? []])
      if (!ids.some((id) => westernIds.has(id) && starInfoAvailable(id))) continue
      const article = starInfoForId(ids.find((id) => westernIds.has(id))!)
      for (const id of ids) expect(starInfoForId(id), `${system.id}/${id}`).toBe(article)
    }
  })
})
