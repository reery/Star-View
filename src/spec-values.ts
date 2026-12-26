import { distanceModelNote, formatDistance, galacticToWorld, galacticVelocityToWorld, sunRelativeMetrics, type DistanceUnit } from './astronomy'
import { describeObject, type Star } from './catalog-model'
import { objectSkyPosition } from './constellations'
import { catalogMeasurement, catalogSourceFor } from './catalog-source'
import { formatNumber, measurement, MISSING_VALUE, quantity } from './format'
import { superscript } from './planet-value'
import { planetCountForStar } from './planetary-systems'
import { solarBandMagnitude, WAVELENGTH_MAGNITUDE_BANDS } from './magnitude-properties'
import { massModel } from './stellar-mass'
import { spaceMotionForStar } from './space-motion'
import { wavelengthBandData, type MeasuredEntry, type WavelengthBandId } from './wavelength-vision'

export interface SpecValue {
  text: string
  title?: string
  unresolved?: boolean
  label?: string
}

/** A system record's radial velocity, used when the component has no measurement of its own. */
export function radialVelocitySource(star: Star) {
  return star.raw_astrometry?.radial_velocity_kms == null
    ? star.catalog_sources?.find((entry) => entry.record.raw_astrometry?.radial_velocity_kms != null) : undefined
}

/** The radial velocity along the line of sight from the Sun: the bulk motion that moves the object on the map, otherwise a scoped measurement. */
export function radialVelocityKms(star: Star): number | null {
  const velocity = galacticVelocityToWorld(star)
  return velocity ? galacticToWorld(star).normalize().dot(velocity)
    : star.radial_velocity_observation?.value_kms ?? radialVelocitySource(star)?.record.raw_astrometry?.radial_velocity_kms ?? null
}

const degrees = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: 9 })} deg`
/** Keeps a compact mass at least as fine as its uncertainty, so 1.338185 never reads as 1.3 ± 0.000014. */
const compactMassDigits = (error: number | null) => error === null ? 1 : Math.max(1, Math.ceil(-Math.log10(error)) + 1)
const modelRange = (min: number, max: number, unit: string) => `${quantity(min, '', 1)}–${quantity(max, '', 1)} ${unit}`

const BAND_VALUE_LABELS: Partial<Record<WavelengthBandId, string>> = {
  gamma: 'Gamma-ray flux', 'x-ray': 'X-ray flux', ultraviolet: 'Apparent mag. (U)', 'near-infrared': 'Apparent mag. (K)', 'far-infrared': 'Apparent mag. (60 µm)', radio: 'Radio flux density',
}

/** A measured band value in its file's unit: magnitudes, flux densities in mJy or energy fluxes in erg cm⁻² s⁻¹. */
function bandValueText([value, error]: MeasuredEntry, unit: string): string {
  if (unit === 'mag') return measurement(value, error, '', 2).trim()
  if (unit === 'mJy') return value >= 1000 ? quantity(value / 1000, 'Jy', 1) : quantity(value, 'mJy')
  const exponent = Number(value.toExponential(2).split('e')[1])
  const mantissa = (scaled: number) => formatNumber(scaled / 10 ** exponent, 2)
  const power = `× 10${superscript(exponent)} erg/cm²/s`
  return error === null ? `${mantissa(value)} ${power}` : `(${mantissa(value)} ± ${mantissa(error)}) ${power}`
}

/** A star's measured value in a map band, from its own entry or its unresolved system's, with the source as a tooltip. */
export function measuredBandValue(star: Star, band: WavelengthBandId) {
  const data = wavelengthBandData(band)
  const mapStarId = star.unresolved_photometry?.map_star_id
  const entry = data?.objects[mapStarId ?? star.id]
  if (!entry) return undefined
  // A source key can name the cited paper after a colon, as in simbad:<bibcode>.
  const [sourceKey, citation] = entry[2].split(':')
  const source = data!.sources[sourceKey!]
  return {
    entry, unit: data!.unit, system: Boolean(mapStarId),
    title: source ? [entry[3], `${source.label}, ${source.reference}`, source.note, citation, entry[4]].filter(Boolean).join('. ') + '.' : undefined,
  }
}

/**
 * Formats the Specs values once, keyed by the element id of each value, so the
 * selected and comparison columns share units, precision and source scopes.
 */
export function specValues(star: Star, sun: Star, unit: DistanceUnit, band: WavelengthBandId = 'visible'): Record<string, SpecValue> {
  const values: Record<string, SpecValue> = {}
  const set = (id: string, text: string, title?: string, label?: string) => { values[id] = { text, title, label } }
  const source = <T extends Parameters<typeof catalogSourceFor>[1]>(id: string, field: T, format: (value: Exclude<Star[T], undefined> | null) => string, label?: string) => {
    const retained = catalogSourceFor(star, field)
    values[id] = { text: format(catalogMeasurement(star, field)), title: retained?.scope, unresolved: Boolean(retained), label }
    return retained
  }
  const metrics = sunRelativeMetrics(star, sun)
  const observations = star.stellar_observations
  const markModelled = (id: string, field: 'temperature_k' | 'radius_solar', label: string) => {
    const modelled = star[field] === null ? undefined : observations?.modelled_values?.[field]
    if (modelled) values[id] = { ...values[id]!, unresolved: true, title: `Modelled, not measured. ${modelled.scope}`, label }
  }
  const compact = star.compact
  const raw = star.raw_astrometry

  const distanceModel = distanceModelNote(star)
  values['distance-toggle'] = { text: formatDistance(metrics.distancePc, unit), title: distanceModel, unresolved: Boolean(distanceModel) }
  set('object-type', describeObject(star))
  set('known-planets', String(planetCountForStar(star.id) ?? star.known_planets ?? 0))
  set('object-subtypes-empty', star.subtypes?.length ? String(star.subtypes.length) : MISSING_VALUE, star.subtypes?.join(', '))
  set('constellation', star.id === 'sun' ? MISSING_VALUE : star.constellation ?? MISSING_VALUE, star.constellation ?? undefined)
  const temperatureRange = star.temperature_k === null ? observations?.temperature_range : undefined
  if (star.spectral_type === null && temperatureRange?.spectral_class) {
    set('spectral-type', `${temperatureRange.spectral_class} (model)`, temperatureRange.scope)
  } else source('spectral-type', 'spectral_type', (value) => value ?? MISSING_VALUE)

  const atmosphere = star.temperature_k === null ? observations?.atmosphere_temperature : undefined
  if (temperatureRange) set('temperature', `${quantity(temperatureRange.min_k, '', 0)}–${quantity(temperatureRange.max_k, 'K', 0)}`, temperatureRange.summary, 'Temperature (model)')
  else if (atmosphere) set('temperature', `${atmosphere.value_k.toLocaleString('en-US')} ± ${quantity(atmosphere.error_k, 'K', 0)}`, atmosphere.scope, 'Temperature T*')
  else source('temperature', 'temperature_k', (value) => quantity(value, 'K', 0), 'Temperature')
  markModelled('temperature', 'temperature_k', 'Temperature (model)')

  const luminosityModel = star.luminosity_solar === null ? observations?.luminosity_model : undefined
  if (luminosityModel) {
    const value = 'upper_solar' in luminosityModel ? `≲ ${quantity(luminosityModel.upper_solar, 'L☉')}` : quantity(luminosityModel.value_solar, 'L☉')
    set('luminosity', value, luminosityModel.scope, 'Luminosity (model)')
  } else source('luminosity', 'luminosity_solar', (value) => quantity(value, 'L☉', 1), 'Bolometric luminosity')
  const massRange = star.mass_solar === null ? observations?.mass_range : undefined
  const modelledMass = massModel(star)
  if (massRange) set('mass', 'min_solar' in massRange ? modelRange(massRange.min_solar, massRange.max_solar, 'M☉')
    : modelRange(massRange.min_jupiter, massRange.max_jupiter, 'M♃'), `${massRange.reference}. ${massRange.scope}`, 'Mass (model)')
  else if (modelledMass) values.mass = { text: quantity(modelledMass.value_solar, 'M☉', 2), title: `Modelled, not measured. ${modelledMass.scope}`, unresolved: true, label: 'Mass (model)' }
  else source('mass', 'mass_solar', (value) => compact ? measurement(value, compact.mass_error_solar, 'M☉', compactMassDigits(compact.mass_error_solar)) : quantity(value, 'M☉', 1), 'Mass')
  const radiusRange = star.radius_solar === null ? observations?.radius_range : undefined
  if (radiusRange) {
    const value = 'inner_solar' in radiusRange ? `${formatNumber(radiusRange.inner_solar)} / ${quantity(radiusRange.photosphere_solar, 'R☉')}`
      : 'min_solar' in radiusRange ? modelRange(radiusRange.min_solar, radiusRange.max_solar, 'R☉')
        : modelRange(radiusRange.min_jupiter, radiusRange.max_jupiter, 'R♃')
    set('radius', value, radiusRange.summary, 'inner_solar' in radiusRange ? 'Wind radii (model)' : 'Radius (model)')
  } else source('radius', 'radius_solar', (value) => quantity(value, 'R☉', 1), 'Radius')
  markModelled('radius', 'radius_solar', 'Radius (model)')
  if (star.radius_solar !== null && observations?.radius_note) values.radius!.title = observations.radius_note.scope
  const metallicitySource = source('metallicity', 'metallicity_dex', (value) => quantity(value, 'dex'))
  values.metallicity!.label = `Metallicity ${(metallicitySource ? metallicitySource.record.metallicity_kind : star.metallicity_kind) ?? ''}`.trim()
  // Ages below 10 Myr would round away in Gyr.
  const ageRange = star.age_gyr === null ? observations?.age_range : undefined
  if (ageRange) set('age', `≈ ${modelRange(ageRange.min_myr, ageRange.max_myr, 'Myr')}`, ageRange.scope)
  else source('age', 'age_gyr', (value) => value !== null && value < 0.01 ? quantity(value * 1000, 'Myr', 2) : quantity(value, 'Gyr'))

  source('absolute-mag', 'absolute_mag', (value) => quantity(value, '', 2))
  const resolved = star.resolved_photometry
  const unresolved = star.apparent_mag == null ? star.unresolved_photometry : undefined
  if (resolved) set('apparent-mag', measurement(resolved.magnitude_v, resolved.error_mag, '', 2).trim(), `${resolved.reference}; ${resolved.observed_on}. ${resolved.scope}`)
  else if (unresolved) values['apparent-mag'] = {
    text: measurement(unresolved.magnitude_v, unresolved.error_mag, '', 2).trim(),
    title: `${unresolved.scope}. ${unresolved.source}. Earth-view snapshot; component fluxes are not separated.`,
    unresolved: true,
  }
  else if (star.apparent_mag != null) set('apparent-mag', quantity(star.apparent_mag, '', 2), 'Earth-view catalog V magnitude; a snapshot, not current variable-star photometry.')
  else source('apparent-mag', 'apparent_mag', (value) => quantity(value, '', 2))
  const johnson = unresolved?.johnson_magnitudes
  for (const filters of ['UB', 'RI', 'JHK', 'LM']) {
    const magnitudes = johnson && [...filters].map((filter) => johnson[filter]!.toFixed(2)).join(' / ')
    set(`system-mag-${filters}`, magnitudes ?? MISSING_VALUE, johnson ? values['apparent-mag']!.title : undefined)
  }
  const infrared = observations?.infrared_photometry
  set('infrared-magnitude', infrared ? measurement(infrared.magnitude, infrared.error_mag, '', 2).trim() : MISSING_VALUE,
    infrared ? `${infrared.instrument} ${infrared.band}, ${infrared.wavelength_microns} μm, ${infrared.system} system; ${infrared.observed_on.join(', ')}. ${infrared.reference}. ${infrared.scope}` : undefined,
    infrared ? `Apparent mag. (${infrared.band})` : '')
  // The measured value in the band the map shows, while one other than visible light is chosen.
  const measured = measuredBandValue(star, band)
  const magnitudeBandId = WAVELENGTH_MAGNITUDE_BANDS[band]
  const solar = star.id === 'sun' && magnitudeBandId && magnitudeBandId !== 'V' ? solarBandMagnitude(magnitudeBandId) : null
  set('band-value', measured ? bandValueText(measured.entry, measured.unit) : solar ? quantity(solar.value, '', 2) : MISSING_VALUE,
    measured?.title ?? solar?.title, (measured?.system ? 'A+B · ' : '') + (BAND_VALUE_LABELS[band] ?? ''))

  for (const axis of ['x', 'y', 'z'] as const) {
    set(`coordinate-${axis}`, formatDistance(star[`${axis}_pc`], unit, 3))
    source(`velocity-${axis}`, `v${axis}_kms`, (value) => quantity(value, 'km/s'))
  }
  set('plane-distance', formatDistance(metrics.planeDistancePc, unit, 3))
  set('epoch', `J${star.epoch.toFixed(1)}`)

  const motion = spaceMotionForStar(star)
  const rvSource = radialVelocitySource(star)
  const rvReview = raw?.radial_velocity_kms == null && !rvSource ? observations?.radial_velocity_review : undefined
  const observedRv = star.radial_velocity_observation
  const motionTitle = observedRv && !motion.fullVelocity && raw
    ? 'The measured component radial velocity includes orbital motion and belongs to a different epoch from the catalog proper motion; a constant bulk space-motion vector is not inferred.'
    : rvReview?.reason ?? motion.title
  set('motion-data', motion.label ?? MISSING_VALUE, motionTitle)

  const sky = raw ?? compact ?? star.nebula ?? (star.molecular_cloud || star.dark_nebula ? objectSkyPosition(star) : null)
  set('right-ascension', sky ? degrees(sky.ra_deg) : MISSING_VALUE)
  set('declination', sky ? degrees(sky.dec_deg) : MISSING_VALUE)
  set('astrometry-epoch', raw ? `J${raw.epoch.toFixed(1)}` : MISSING_VALUE)
  set('parallax', raw ? measurement(raw.parallax_mas, raw.parallax_error_mas, 'mas', 6) : MISSING_VALUE)
  set('proper-motion-ra', raw ? measurement(raw.pm_ra_cosdec_masyr, raw.pm_ra_error_masyr, 'mas/yr', 6) : MISSING_VALUE)
  set('proper-motion-dec', raw ? measurement(raw.pm_dec_masyr, raw.pm_dec_error_masyr, 'mas/yr', 6) : MISSING_VALUE)
  if (observedRv) {
    set('radial-velocity', measurement(observedRv.value_kms, observedRv.error_kms, 'km/s', 6),
      observedRv.observed_from ? `${observedRv.reference}; ${observedRv.observed_from} to ${observedRv.observed_to}. ${observedRv.uncertainty_kind} ${observedRv.scope}` : observedRv.reference)
  } else {
    const rv = rvSource?.record.raw_astrometry ?? raw
    set('radial-velocity', rv ? measurement(rv.radial_velocity_kms, rv.radial_velocity_error_kms, 'km/s', 6) : MISSING_VALUE,
      rvReview ? `${rvReview.reference}. ${rvReview.reason}` : rvSource?.scope ?? raw?.radial_velocity_ref ?? undefined)
  }
  set('astrometry-source', raw?.astrometry_ref || compact?.position_source || star.nebula?.position_source
    || star.molecular_cloud?.position_source || star.dark_nebula?.position_source || star.bubble?.position_source || star.galaxy?.position_source || star.cluster?.position_source || MISSING_VALUE)
  return values
}
