import Papa from 'papaparse'
import { uniqueDesignations } from './designations.ts'
import { composeCatalog } from './catalog-manifest.ts'
import { STELLAR_OBJECT_TYPES, type ObjectType, type RawAstrometry, type Star } from './catalog-model.ts'

export { OBJECT_TYPES, describeObject, objectTypeLabel, type ObjectType, type RawAstrometry, type Star } from './catalog-model.ts'

export const BASE_CATALOG_HEADERS = [
  'type', 'id', 'name', 'spectral_type', 'x_pc', 'y_pc', 'z_pc',
  'vx_kms', 'vy_kms', 'vz_kms', 'temperature_k', 'mass_solar',
  'luminosity_solar', 'absolute_mag', 'epoch', 'notes', 'constellation',
] as const

export const PHYSICAL_CATALOG_HEADERS = [
  'radius_solar', 'metallicity_dex', 'metallicity_kind', 'age_gyr',
] as const

export const RAW_ASTROMETRY_HEADERS = [
  'ra_deg', 'dec_deg', 'astrometry_epoch', 'parallax_mas', 'parallax_error_mas',
  'pm_ra_cosdec_masyr', 'pm_ra_error_masyr', 'pm_dec_masyr', 'pm_dec_error_masyr',
  'radial_velocity_kms', 'radial_velocity_error_kms', 'astrometry_ref', 'radial_velocity_ref',
] as const

export const OBJECT_STATS_HEADERS = ['subtypes', 'known_planets', 'apparent_mag'] as const
export const CATALOG_HEADERS = [...BASE_CATALOG_HEADERS, 'designations', ...OBJECT_STATS_HEADERS, ...PHYSICAL_CATALOG_HEADERS, ...RAW_ASTROMETRY_HEADERS] as const

export const CONSTELLATIONS = [
  'Andromeda', 'Antlia', 'Apus', 'Aquarius', 'Aquila', 'Ara', 'Aries', 'Auriga',
  'Bootes', 'Caelum', 'Camelopardalis', 'Cancer', 'Canes Venatici', 'Canis Major',
  'Canis Minor', 'Capricornus', 'Carina', 'Cassiopeia', 'Centaurus', 'Cepheus',
  'Cetus', 'Chamaeleon', 'Circinus', 'Columba', 'Coma Berenices', 'Corona Australis',
  'Corona Borealis', 'Corvus', 'Crater', 'Crux', 'Cygnus', 'Delphinus', 'Dorado',
  'Draco', 'Equuleus', 'Eridanus', 'Fornax', 'Gemini', 'Grus', 'Hercules',
  'Horologium', 'Hydra', 'Hydrus', 'Indus', 'Lacerta', 'Leo', 'Leo Minor', 'Lepus',
  'Libra', 'Lupus', 'Lynx', 'Lyra', 'Mensa', 'Microscopium', 'Monoceros', 'Musca',
  'Norma', 'Octans', 'Ophiuchus', 'Orion', 'Pavo', 'Pegasus', 'Perseus', 'Phoenix',
  'Pictor', 'Pisces', 'Piscis Austrinus', 'Puppis', 'Pyxis', 'Reticulum', 'Sagitta',
  'Sagittarius', 'Scorpius', 'Sculptor', 'Scutum', 'Serpens', 'Sextans', 'Taurus',
  'Telescopium', 'Triangulum', 'Triangulum Australe', 'Tucana', 'Ursa Major',
  'Ursa Minor', 'Vela', 'Virgo', 'Volans', 'Vulpecula',
] as const

type CatalogField = typeof CATALOG_HEADERS[number]
type CsvRecord = Partial<Record<CatalogField, string>>

function isObjectType(value: string | undefined): value is ObjectType {
  return STELLAR_OBJECT_TYPES.some((candidate) => candidate === value)
}

function invalid(record: number, field: string, reason: string): never {
  throw new Error(`CSV record ${record}, ${field}: ${reason}`)
}

function numeric(value: string | undefined, field: string, record: number): number
function numeric(value: string | undefined, field: string, record: number, optional: true): number | null
function numeric(value: string | undefined, field: string, record: number, optional = false): number | null {
  const text = value?.trim() ?? ''
  if (optional && text === '') return null
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    invalid(record, field, 'expected a decimal number.')
  }
  const number = Number(text)
  if (!Number.isFinite(number)) invalid(record, field, 'expected a finite number.')
  return number
}

/** With `base`, the CSV holds an extending catalog's additions; checks apply to the composition. */
export function parseStarCatalog(csv: string, base?: readonly Star[]): Star[] {
  const result = Papa.parse<CsvRecord>(csv, {
    delimiter: ',',
    header: true,
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
    transformHeader: (header) => header.trim(),
  })

  const headers = result.meta.fields ?? []
  const expected = new Set<string>(CATALOG_HEADERS)
  const hasRawAstrometry = RAW_ASTROMETRY_HEADERS.some((header) => headers.includes(header))
  if (
    BASE_CATALOG_HEADERS.some((header) => header !== 'constellation' && !headers.includes(header)) ||
    (hasRawAstrometry && RAW_ASTROMETRY_HEADERS.some((header) => !headers.includes(header))) ||
    new Set(headers).size !== headers.length ||
    headers.some((header) => !expected.has(header))
  ) {
    throw new Error(`CSV headers must contain each required field exactly once: ${BASE_CATALOG_HEADERS.filter((header) => header !== 'constellation').join(', ')}. Optional fields: constellation; designations; ${OBJECT_STATS_HEADERS.join(', ')}; ${PHYSICAL_CATALOG_HEADERS.join(', ')}. Optional complete group: ${RAW_ASTROMETRY_HEADERS.join(', ')}.`)
  }
  const firstError = result.errors[0]
  if (firstError) {
    throw new Error(`CSV record ${(firstError.row ?? 0) + 1}: ${firstError.message}`)
  }
  if (result.data.length === 0) throw new Error('The object catalog is empty.')

  const ids = new Set<string>()
  const rows = result.data.map((row, index): Star => {
    const record = index + 1
    const type = row.type?.trim()
    if (!isObjectType(type)) {
      invalid(record, 'type', `expected one of: ${STELLAR_OBJECT_TYPES.join(', ')}.`)
    }
    const id = row.id?.trim() ?? ''
    const name = row.name?.trim() ?? ''
    if (!id) invalid(record, 'id', 'a unique ID is required.')
    if (ids.has(id)) invalid(record, 'id', `duplicate ID "${id}".`)
    if (!name) invalid(record, 'name', 'a name is required.')
    ids.add(id)

    let rawAstrometry: RawAstrometry | null = null
    let velocityObservation: Star['radial_velocity_observation']
    if (hasRawAstrometry) {
      const rawValues = ['ra_deg', 'dec_deg', 'astrometry_epoch', 'parallax_mas', 'pm_ra_cosdec_masyr', 'pm_dec_masyr'] as const
      const hasAnyValue = RAW_ASTROMETRY_HEADERS.some((field) => row[field]?.trim())
      // A star without a usable parallax can still have a measured radial velocity.
      if (row.radial_velocity_kms?.trim() && !RAW_ASTROMETRY_HEADERS.some((field) => !field.startsWith('radial_velocity') && row[field]?.trim())) {
        const reference = row.radial_velocity_ref?.trim()
        if (!reference) invalid(record, 'radial_velocity_ref', 'is required when radial velocity is present.')
        const error = numeric(row.radial_velocity_error_kms, 'radial_velocity_error_kms', record, true)
        if (error !== null && error < 0) invalid(record, 'radial_velocity_error_kms', 'must be non-negative.')
        velocityObservation = { value_kms: numeric(row.radial_velocity_kms, 'radial_velocity_kms', record), error_kms: error, reference }
      } else if (hasAnyValue) {
        for (const field of rawValues) {
          if (!row[field]?.trim()) invalid(record, field, 'is required when raw astrometry is present.')
        }
        const astrometryRef = row.astrometry_ref?.trim() ?? ''
        if (!astrometryRef) invalid(record, 'astrometry_ref', 'is required when raw astrometry is present.')
        const radialVelocity = numeric(row.radial_velocity_kms, 'radial_velocity_kms', record, true)
        const radialVelocityError = numeric(row.radial_velocity_error_kms, 'radial_velocity_error_kms', record, true)
        const radialVelocityRef = row.radial_velocity_ref?.trim() || null
        if (radialVelocity === null && (radialVelocityError !== null || radialVelocityRef !== null)) {
          invalid(record, 'radial_velocity_kms', 'is required when radial-velocity uncertainty or reference is present.')
        }
        if (radialVelocity !== null && radialVelocityRef === null) {
          invalid(record, 'radial_velocity_ref', 'is required when radial velocity is present.')
        }
        rawAstrometry = {
          ra_deg: numeric(row.ra_deg, 'ra_deg', record),
          dec_deg: numeric(row.dec_deg, 'dec_deg', record),
          epoch: numeric(row.astrometry_epoch, 'astrometry_epoch', record),
          parallax_mas: numeric(row.parallax_mas, 'parallax_mas', record),
          parallax_error_mas: numeric(row.parallax_error_mas, 'parallax_error_mas', record, true),
          pm_ra_cosdec_masyr: numeric(row.pm_ra_cosdec_masyr, 'pm_ra_cosdec_masyr', record),
          pm_ra_error_masyr: numeric(row.pm_ra_error_masyr, 'pm_ra_error_masyr', record, true),
          pm_dec_masyr: numeric(row.pm_dec_masyr, 'pm_dec_masyr', record),
          pm_dec_error_masyr: numeric(row.pm_dec_error_masyr, 'pm_dec_error_masyr', record, true),
          radial_velocity_kms: radialVelocity,
          radial_velocity_error_kms: radialVelocityError,
          astrometry_ref: astrometryRef,
          radial_velocity_ref: radialVelocityRef,
        }
        if (rawAstrometry.ra_deg < 0 || rawAstrometry.ra_deg >= 360) invalid(record, 'ra_deg', 'must be in the range [0, 360).')
        if (rawAstrometry.dec_deg < -90 || rawAstrometry.dec_deg > 90) invalid(record, 'dec_deg', 'must be in the range [-90, 90].')
        if (rawAstrometry.parallax_mas <= 0) invalid(record, 'parallax_mas', 'must be positive.')
        for (const field of ['parallax_error_mas', 'pm_ra_error_masyr', 'pm_dec_error_masyr', 'radial_velocity_error_kms'] as const) {
          if (rawAstrometry[field] !== null && rawAstrometry[field] < 0) invalid(record, field, 'must be non-negative.')
        }
      }
    }

    const star: Star = {
      type, id, name,
      designations: uniqueDesignations((row.designations ?? '').split('|'), name),
      subtypes: uniqueDesignations((row.subtypes ?? '').split('|')),
      known_planets: numeric(row.known_planets, 'known_planets', record, true),
      apparent_mag: numeric(row.apparent_mag, 'apparent_mag', record, true),
      spectral_type: row.spectral_type?.trim() || null,
      constellation: row.constellation?.trim() || null,
      x_pc: numeric(row.x_pc, 'x_pc', record),
      y_pc: numeric(row.y_pc, 'y_pc', record),
      z_pc: numeric(row.z_pc, 'z_pc', record),
      vx_kms: numeric(row.vx_kms, 'vx_kms', record, true),
      vy_kms: numeric(row.vy_kms, 'vy_kms', record, true),
      vz_kms: numeric(row.vz_kms, 'vz_kms', record, true),
      temperature_k: numeric(row.temperature_k, 'temperature_k', record, true),
      mass_solar: numeric(row.mass_solar, 'mass_solar', record, true),
      luminosity_solar: numeric(row.luminosity_solar, 'luminosity_solar', record, true),
      radius_solar: numeric(row.radius_solar, 'radius_solar', record, true),
      metallicity_dex: numeric(row.metallicity_dex, 'metallicity_dex', record, true),
      metallicity_kind: (row.metallicity_kind?.trim() || null) as Star['metallicity_kind'],
      age_gyr: numeric(row.age_gyr, 'age_gyr', record, true),
      absolute_mag: numeric(row.absolute_mag, 'absolute_mag', record, true),
      epoch: numeric(row.epoch, 'epoch', record),
      notes: row.notes?.trim() ?? '',
      raw_astrometry: rawAstrometry,
      ...(velocityObservation && { radial_velocity_observation: velocityObservation }),
    }
    if (star.metallicity_dex !== null) {
      if (star.metallicity_kind !== '[M/H]' && star.metallicity_kind !== '[Fe/H]') {
        invalid(record, 'metallicity_kind', 'a metallicity value requires its source quantity: [M/H] or [Fe/H].')
      }
    } else if (star.metallicity_kind !== null) {
      invalid(record, 'metallicity_kind', 'must be blank when the metallicity value is blank.')
    }
    if (star.known_planets != null && (!Number.isInteger(star.known_planets) || star.known_planets < 0)) {
      invalid(record, 'known_planets', 'must be a non-negative integer or blank.')
    }
    if (star.constellation !== null && !CONSTELLATIONS.some((name) => name === star.constellation)) {
      invalid(record, 'constellation', 'expected a full IAU constellation name or blank.')
    }
    if (id === 'sun' && star.constellation !== null) invalid(record, 'constellation', 'the Sun has no fixed constellation.')
    for (const field of ['temperature_k', 'mass_solar', 'luminosity_solar', 'radius_solar', 'age_gyr'] as const) {
      if (star[field] !== null && star[field] <= 0) invalid(record, field, 'must be positive.')
    }
    return star
  })

  const stars = base ? composeCatalog(base, rows) : rows
  const sun = stars.find((star) => star.id === 'sun')
  if (!sun) throw new Error('The catalog must contain the reference star with id "sun".')
  if (sun.x_pc !== 0 || sun.y_pc !== 0 || sun.z_pc !== 0) {
    throw new Error('The Sun must be at the origin (0, 0, 0).')
  }
  if ([sun.vx_kms, sun.vy_kms, sun.vz_kms].some((velocity) => velocity !== null && velocity !== 0)) {
    throw new Error('The Sun must have zero velocity in this Sun-relative frame, or blank values.')
  }
  if (sun.raw_astrometry !== null) throw new Error('The Sun must not have object raw astrometry in this origin-centered catalog.')
  if (stars.some((star) => star.epoch !== sun.epoch)) {
    throw new Error('All stars must share the same epoch; position propagation is not supported.')
  }
  return stars
}
