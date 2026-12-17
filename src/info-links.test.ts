import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { infoLinker } from '../scripts/info-links'
import { constellationCharts } from './data/constellations'
import topLists from './data/top-lists.json'
import { GLOSSARY_TERMS } from './glossary-index'
import { GLOSSARY_TOOLS } from './glossary'
import { infoLink, parseInfoLinks } from './info-links'
import { planetInfoForId } from './planet-info'

const url = (path: string) => new URL(`./data/generated/${path}`, import.meta.url)
const json = <T>(path: string) => JSON.parse(readFileSync(url(path), 'utf8')) as T

describe('infoLinker', () => {
  const link = infoLinker([
    { catalog: 'stars', id: 'sirius-a', name: 'Sirius' },
    { catalog: 'stars', id: 'sirius-b', name: 'Sirius B', star: true },
    { catalog: 'stars', id: 'peacock', name: 'Peacock', star: true },
    { catalog: 'stars', id: 'agena', name: 'Agena', designations: ['Beta Centauri', 'bet Cen', 'HD 122451'], star: true },
    { catalog: 'nebulae', id: 'orion-nebula', name: 'Orion Nebula', designations: ['M 42', 'Lagoon'] },
  ], ['Orion', 'Perseus'], new Map([['brightest', new Set(['sirius-a'])]]))
  const other = { name: 'Other', ids: ['other'] }

  it('links the first mention of an object by name or exact designation', () => {
    expect(link(['Sirius outshines Beta Centauri.', 'Sirius again, M 42 and the Lagoon.'], other)).toEqual([
      '[Sirius](object:stars/sirius-a) outshines [Beta Centauri](object:stars/agena).',
      'Sirius again, [M 42](object:nebulae/orion-nebula) and the Lagoon.',
    ])
  })

  it('links components of a system but not the system itself', () => {
    expect(link(['Sirius has a companion, Sirius B.'], { name: 'Sirius', ids: ['sirius-a', 'sirius-b'] }))
      .toEqual(['Sirius has a companion, [Sirius B](object:stars/sirius-b).'])
  })

  it('leaves longer names, myths and classes alone', () => {
    const texts = ['Pavo, the Peacock, chases Orion.', 'Orion OB1 lies in the Perseus arm.', 'The Event Horizon Telescope saw it.']
    expect(link(texts, other)).toEqual(texts)
    const webb = ['The James Webb Space Telescope saw it.']
    expect(link(webb, other)).toEqual(webb)
    expect(link(['It lies in Orion, near the Orion Nebula.'], other)).toEqual(['It lies in [Orion](constellation:Orion), near the [Orion Nebula](object:nebulae/orion-nebula).'])
  })

  it('links a ranking only for a star on that list', () => {
    const text = 'is the brightest star in the night sky.'
    expect(link([text], { name: 'Sirius', ids: ['sirius-a'] })).toEqual(['is the [brightest star](list:brightest) in the night sky.'])
    expect(link([text], other)).toEqual([text])
  })

  it('keeps authored links and does not repeat their target', () => {
    const text = `${infoLink('The Dog Star', 'object:stars/sirius-a')} is Sirius, a red giant.`
    expect(link([text], other)).toEqual([`${infoLink('The Dog Star', 'object:stars/sirius-a')} is Sirius, a ${infoLink('red giant', 'term:subtype-red-giant')}.`])
  })
})

describe('Solar System Info links', () => {
  it('all lead to an existing body, moon or term', () => {
    const bodies = json<{ planetInfoIds: string[] }>('startup-index.json').planetInfoIds
    const moons = json<Record<string, { id: string }[]>>('planet-moons.json')
    const targets = new Set([...bodies.map((id) => `planet:${id}`), ...Object.entries(moons).flatMap(([planet, list]) => list.map(({ id }) => `moon:${planet}/${id}`)),
      ...GLOSSARY_TERMS.map(({ id }) => `term:${id}`)])
    for (const id of bodies) {
      const info = planetInfoForId(id)!
      const links = [info.introduction, ...info.sections.flatMap(({ paragraphs }) => paragraphs)].flatMap(({ text }) => parseInfoLinks(text)).filter((part) => typeof part !== 'string')
      for (const { reference } of links) expect(targets.has(reference), `${id} → ${reference}`).toBe(true)
      expect(links.map(({ reference }) => reference)).not.toContain(`planet:${id}`)
    }
  })
})

describe('generated Info links', () => {
  const texts = [
    ...readdirSync(url('star-articles/')).filter((file) => file.endsWith('.json')).map((file) => {
      const { article } = json<{ article: { introduction: string; sections: { text: string }[] } }>(`star-articles/${file}`)
      return [file, [article.introduction, ...article.sections.map(({ text }) => text)]] as const
    }),
    ...readdirSync(url('constellation-info/')).filter((file) => file.endsWith('.json')).map((file) => {
      const article = json<{ introduction: string; sections: { paragraphs: string[] }[] }>(`constellation-info/${file}`)
      return [file, [article.introduction, ...article.sections.flatMap(({ paragraphs }) => paragraphs)]] as const
    }),
  ]

  it('all lead to an existing object, constellation, term, list or tool', () => {
    const pages = json<Record<string, { catalog?: string }>>('object-pages.json')
    const objects = new Set(Object.entries(pages).flatMap(([id, { catalog }]) => catalog ? [`${catalog}/${id}`] : []))
    for (const overlay of ['nebulae', 'star-clusters', 'galaxies', 'molecular-clouds', 'bubbles']) {
      expect(existsSync(url(`overlays/${overlay}.json`)), overlay).toBe(true)
      for (const { id } of json<{ objects: { id: string }[] }>(`overlays/${overlay}.json`).objects) objects.add(`${overlay}/${id}`)
    }
    const terms = new Set(GLOSSARY_TERMS.map(({ id }) => id))
    const lists = new Set(topLists.lists.map(({ id }) => id))
    const broken = texts.flatMap(([file, paragraphs]) => paragraphs.flatMap(parseInfoLinks).flatMap((part) => {
      if (typeof part === 'string') return /\]\(/.test(part) ? [`${file}: ${part}`] : []
      const [kind, target = ''] = part.reference.split(':') as [string, string | undefined]
      const valid = kind === 'object' ? objects.has(target) : kind === 'constellation' ? constellationCharts.has(target) : kind === 'term' ? terms.has(target)
        : kind === 'list' ? lists.has(target) && Object.hasOwn(GLOSSARY_TOOLS, part.reference) : Object.hasOwn(GLOSSARY_TOOLS, part.reference)
      return valid ? [] : [`${file}: ${part.reference}`]
    }))
    expect(broken).toEqual([])
  })

  it('connect Capella to its ranking and the Large Magellanic Cloud to its sights', () => {
    const references = (file: string) => texts.find(([name]) => name === file)![1].flatMap(parseInfoLinks).flatMap((part) => typeof part === 'string' ? [] : [part.reference])
    expect(references('star-article-capella.json')).toContain('list:brightest')
    expect(references('star-article-large-magellanic-cloud.json')).toEqual(expect.arrayContaining(['object:nebulae/tarantula-nebula', 'object:nebulae/sn-1987a']))
  })
})
