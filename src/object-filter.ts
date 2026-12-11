import type { Star } from './catalog-model'

export const FILTER_CATEGORIES = [
  {
    id: 'compact_objects',
    label: 'Compact objects',
    description: 'The Sun, stars, brown dwarfs, white dwarfs, neutron stars, pulsars and black holes. Open Object types below to choose which of them appear.',
    subtypes: [
      { key: 'sun', label: 'Sun' },
      { key: 'star', label: 'Stars' },
      { key: 'brown_dwarf', label: 'Brown dwarfs' },
      { key: 'white_dwarf', label: 'White dwarfs' },
      { key: 'neutron_star', label: 'Neutron stars' },
      { key: 'pulsar', label: 'Pulsars' },
      { key: 'black_hole', label: 'Black holes' },
    ],
  },
  {
    id: 'star_clusters',
    label: 'Star clusters',
    description: 'Groups of stars born together and still bound by their gravity: young open clusters, ancient globular clusters and young super star clusters, the most massive clusters still forming today. The checkboxes in this tile choose which of them appear; the brightest members of the nearby open clusters are ordinary stars under Compact objects.',
    subtypes: [
      { key: 'open_cluster', label: 'Open clusters' },
      { key: 'globular_cluster', label: 'Globular clusters' },
      { key: 'super_star_cluster', label: 'Super star clusters' },
    ],
  },
  {
    id: 'interstellar_medium',
    label: 'Interstellar medium',
    description: 'The gas and dust between the stars: molecular clouds, dark nebulae, reflection nebulae and H II regions. The checkboxes in this tile choose which of them appear.',
    subtypes: [
      { key: 'molecular_cloud', label: 'Molecular clouds' },
      { key: 'dark_nebula', label: 'Dark nebulae' },
      { key: 'reflection_nebula', label: 'Reflection nebulae' },
      { key: 'hii_region', label: 'H II regions' },
    ],
  },
  {
    id: 'stellar_remnants',
    label: 'Stellar remnants',
    description: 'The clouds that dying stars leave behind: planetary nebulae, supernova remnants and pulsar-wind nebulae. The checkboxes in this tile choose which of them appear. Neutron stars, pulsars and black holes are under Compact objects.',
    subtypes: [
      { key: 'planetary_nebula', label: 'Planetary nebulae' },
      { key: 'supernova_remnant', label: 'Supernova remnants' },
      { key: 'pulsar_wind_nebula', label: 'Pulsar-wind nebulae' },
    ],
  },
  {
    id: 'large_scale_structures',
    label: 'Large-scale structures',
    description: 'Bubbles, vast cavities blown into the gas between the stars, and dust sheets. The checkboxes in this tile choose which of them appear.',
    subtypes: [
      { key: 'bubble', label: 'Bubbles' },
      { key: 'dust_sheet', label: 'Dust sheets' },
    ],
  },
] as const

export type FilterCategoryId = typeof FILTER_CATEGORIES[number]['id']
export type FilterKey = typeof FILTER_CATEGORIES[number]['subtypes'][number]['key']

export const FILTER_KEYS: readonly FilterKey[] = FILTER_CATEGORIES.flatMap((category) => category.subtypes.map((subtype) => subtype.key))
export const FILTER_CATEGORY_IDS: readonly FilterCategoryId[] = FILTER_CATEGORIES.map((category) => category.id)

const categorySubtypes = (id: FilterCategoryId) => FILTER_CATEGORIES.find((category) => category.id === id)!.subtypes

// Bundled stellar catalogs always contain these; overlay keys come from manifest counts.
const CATALOG_FILTER_KEYS: readonly FilterKey[] = ['sun', 'star', 'brown_dwarf', 'white_dwarf']

export const DEFAULT_FILTER_CATEGORIES: readonly FilterCategoryId[] = ['compact_objects']
export const DEFAULT_FILTER_SUBTYPES: readonly FilterKey[] = ['sun', 'star', 'brown_dwarf', 'white_dwarf', 'molecular_cloud', 'dark_nebula', 'reflection_nebula', 'hii_region', 'planetary_nebula', 'supernova_remnant', 'bubble', 'open_cluster', 'globular_cluster', 'super_star_cluster']

// Types with data before saved filters and views recorded which types they knew.
const LEGACY_KNOWN_FILTER_KEYS: readonly FilterKey[] = ['sun', 'star', 'brown_dwarf', 'white_dwarf', 'neutron_star', 'pulsar', 'black_hole',
  'molecular_cloud', 'reflection_nebula', 'hii_region', 'planetary_nebula', 'bubble']

/** Restores saved subtypes; default types that gained data after the entry was saved start on, like in a fresh session. */
export function restoredFilterSubtypes(saved: readonly FilterKey[], known: readonly FilterKey[] | undefined, available: ReadonlySet<FilterKey>): Set<FilterKey> {
  const knownWhenSaved = new Set(known ?? LEGACY_KNOWN_FILTER_KEYS)
  return new Set([...saved, ...DEFAULT_FILTER_SUBTYPES.filter((key) => available.has(key) && !knownWhenSaved.has(key))])
}

/** Restores saved categories; a default category whose types all gained data after the entry was saved starts on, like in a fresh session. */
export function restoredFilterCategories(saved: readonly FilterCategoryId[], known: readonly FilterKey[] | undefined, available: ReadonlySet<FilterKey>): Set<FilterCategoryId> {
  const knownWhenSaved = new Set(known ?? LEGACY_KNOWN_FILTER_KEYS)
  return new Set([...saved, ...DEFAULT_FILTER_CATEGORIES.filter((id) => {
    const keys = categorySubtypes(id).map(({ key }) => key)
    return keys.some((key) => available.has(key)) && keys.every((key) => !knownWhenSaved.has(key))
  })])
}

export function isFilterKey(value: unknown): value is FilterKey {
  return FILTER_KEYS.includes(value as FilterKey)
}

export function isFilterCategoryId(value: unknown): value is FilterCategoryId {
  return FILTER_CATEGORY_IDS.includes(value as FilterCategoryId)
}

/** Galaxies have no filter type: the Galaxies filter shows or hides them. */
export function filterKeyForObject(star: Pick<Star, 'id' | 'type'>): FilterKey | 'galaxy' {
  if (star.id === 'sun') return 'sun'
  if (star.type === 'sub_brown_dwarf') return 'brown_dwarf'
  return star.type
}

export function availableFilterKeys(...overlayCounts: Readonly<Record<string, number>>[]): Set<FilterKey> {
  const available = new Set<FilterKey>(CATALOG_FILTER_KEYS)
  for (const counts of overlayCounts) {
    for (const [type, count] of Object.entries(counts)) if (count > 0 && isFilterKey(type)) available.add(type)
  }
  return available
}

export function categoryAvailable(id: FilterCategoryId, available: ReadonlySet<FilterKey>): boolean {
  return categorySubtypes(id).some((subtype) => available.has(subtype.key))
}

export function effectiveFilterKeys(
  categories: ReadonlySet<FilterCategoryId>,
  subtypes: ReadonlySet<FilterKey>,
  available: ReadonlySet<FilterKey>,
): Set<FilterKey> {
  const effective = new Set<FilterKey>()
  for (const category of FILTER_CATEGORIES) {
    if (!categories.has(category.id)) continue
    for (const { key } of category.subtypes) if (subtypes.has(key) && available.has(key)) effective.add(key)
  }
  return effective
}

export function filterSummary(effective: ReadonlySet<FilterKey>, available: ReadonlySet<FilterKey>): string {
  return effective.size === available.size ? 'All' : `${effective.size} of ${available.size}`
}
