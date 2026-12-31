import { describe, expect, it } from 'vitest'
import { constellationCharts } from './data/constellations'
import data from './data/top-lists.json'
import clusterObjects from './data/overlays/star-clusters/objects.json'
import planets from './data/nearby-planets.json'
import { listGroups } from './top-lists'

type Entry = { name: string; value?: number; fields?: string[]; distance_pc: number; constellation: string; object: { id: string; planet?: string } | null }
type Group = { title: string; metric?: string; ascending?: boolean; order?: string; entries: Entry[] }
type List = { title: string; metric?: string; ascending?: boolean; order?: string; columns?: string[]; entries?: Entry[]; groups?: Group[] }
const lists = data.lists as List[]
const sorted = (values: number[], ascending = false) => [...values].sort((a, b) => ascending ? a - b : b - a)

describe('top lists', () => {
  it('places every list in one sidebar group', () => {
    expect(listGroups.flatMap(([, ids]) => ids).sort()).toEqual(lists.map((list) => (list as { id?: string }).id).sort())
  })

  it('ranks entries by value with chartable constellations', () => {
    for (const list of lists) {
      for (const entry of list.entries ?? list.groups!.flatMap((group) => group.entries)) expect(constellationCharts.has(entry.constellation), entry.name).toBe(true)
      if (!list.metric) continue
      const values = list.entries!.map((entry) => list.order === 'distance' ? entry.distance_pc : entry.value ?? NaN)
      expect(values, list.title).toEqual(sorted(values, list.order === 'distance' || list.ascending))
    }
  })

  it('orders descriptive lists by distance with one field per column', () => {
    for (const list of lists) {
      if (!list.columns) continue
      const distances = list.entries!.map((entry) => entry.distance_pc)
      if (!list.metric) expect(distances).toEqual(sorted(distances, true))
      for (const entry of list.entries!) expect(entry.fields?.length, entry.name).toBe(list.columns.length)
    }
  })

  it('ranks each group by its metric, else by distance, with every entry selectable', () => {
    for (const group of lists.flatMap((list) => list.groups ?? [])) {
      const ranked = group.metric && group.order !== 'distance'
      const values = group.entries.map((entry) => ranked ? entry.value! : entry.distance_pc)
      expect(group.entries.length, group.title).toBeGreaterThan(0)
      expect(values, group.title).toEqual(sorted(values, ranked ? group.ascending : true))
      expect(group.entries.every((entry) => entry.object), group.title).toBe(true)
    }
  })

  it('lists every black hole and marks the confirmed ones, leaving disputed masses blank', () => {
    const entries = lists.find((list) => list.title === 'Black holes')!.entries!
    expect(entries).toHaveLength(85)
    expect(entries.filter((entry) => !entry.fields![0])).toHaveLength(13)
    expect(entries.find((entry) => entry.name === 'oMEGACat BH-2')).toMatchObject({ value: 4.46, fields: ['', 'Astrometric binary orbit (Hubble and Webb)'] })
    expect(entries.filter((entry) => entry.value === undefined).map((entry) => entry.name)).toEqual(
      ['Swift J1727.8-1613', 'Gaia BH52', 'GRS 1009-45', 'NGC 3201 BH2', 'NGC 3201 BH1', 'SS 433', 'Gaia BH50', 'Cygnus X-3', 'GS 1354-64'])
  })

  it('lists the brightest star systems once, with their combined light', () => {
    const entries = lists.find((list) => list.title === 'Brightest stars in the sky')!.entries!
    const value = (name: string) => entries.find((entry) => entry.name === name)?.value
    expect(entries).toHaveLength(30)
    expect(new Set(entries.map((entry) => entry.name)).size).toBe(30)
    expect(entries.slice(0, 3).map((entry) => entry.name)).toEqual(['Sirius', 'Canopus', 'Alpha Centauri'])
    // A and B added up; Capella Aa and Ab likewise; Castor from the measured V of the unresolved system.
    expect(value('Alpha Centauri')).toBeCloseTo(-0.28, 2)
    expect(value('Capella')).toBeCloseTo(0.07, 2)
    expect(value('Castor')).toBe(1.58)
    expect(entries.every((entry) => entry.object)).toBe(true)
  })

  it('ranks the stars that look largest from Earth, R Doradus first', () => {
    const entries = lists.find((list) => list.title === 'Largest stars in the sky')!.entries!
    expect(entries).toHaveLength(20)
    expect(new Set(entries.map((entry) => entry.object!.id)).size).toBe(20)
    expect(entries.slice(0, 4).map((entry) => entry.name)).toEqual(['R Dor', 'Betelgeuse', 'Antares A', 'Rasalgethi A'])
    // Reviewed measured diameters: 51.18 mas (Ohnaka et al. 2019) and 36.03 mas (Mozurkewich et al. 2003).
    expect(entries[0]!.value).toBe(51.2)
    expect(entries[3]!.value).toBe(36)
  })

  it('splits each fastest star system into radial and tangential velocity', () => {
    const entries = lists.find((list) => list.title === 'Fastest stars relative to the Sun')!.entries!
    const number = (text: string) => Number(text.replace('−', '-').replace(',', ''))
    expect(entries).toHaveLength(20)
    expect(new Set(entries.map((entry) => entry.object!.id)).size).toBe(20)
    expect(entries.map((entry) => entry.name)).toContain("Kapteyn's Star")
    for (const entry of entries) {
      const [radial, tangential] = entry.fields!.map(number)
      expect(Math.hypot(radial!, tangential!), entry.name).toBeCloseTo(entry.value!, -0.5)
    }
  })

  it('lists every star cluster by kind', () => {
    const groups = lists.find((list) => list.title === 'Star clusters')!.groups!
    expect(groups.map(({ title, entries }) => [title, entries.length])).toEqual(
      [['Open clusters', 'open_cluster'], ['Globular clusters', 'globular_cluster'], ['Super star clusters', 'super_star_cluster']]
        .map(([title, type]) => [title, clusterObjects.objects.filter((object) => object.type === type).length]))
  })

  it('opens each listed planet from its own host', () => {
    const hosts = new Map(planets.planets.map((planet) => [planet.id, planet.hostStarId]))
    const aliases: Record<string, string> = planets.aliases
    for (const entry of lists.flatMap((list) => list.groups ?? []).flatMap((group) => group.entries).filter((entry) => entry.object?.planet)) {
      const host = hosts.get(entry.object!.planet!)
      expect(host, entry.name).toBeDefined()
      expect([host, aliases[host!]], entry.name).toContain(entry.object!.id)
    }
  })
})
