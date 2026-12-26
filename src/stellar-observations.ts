import type { Star, StellarObservations } from './catalog-model.ts'
import systemPhotometry from '../catalog-work/wavelength-photometry/reviewed-systems.json' with { type: 'json' }
import observationData from './data/stellar-observations.json' with { type: 'json' }
import longBaselineData from './data/long-baseline-motion.json' with { type: 'json' }
import { starComponentIdentity } from './star-systems.ts'
import gravityData from './data/surface-gravity.json' with { type: 'json' }
import massData from './data/mass-models.json' with { type: 'json' }

interface ReviewedObservation {
  expected_name: string
  expected_designation: string
  observations: StellarObservations
}

const reviewed = observationData.objects as Record<string, ReviewedObservation>

const systemLight = new Map(Object.entries(systemPhotometry).map(([systemId, { map_star_id, johnson }]) => {
  const { magnitude_v, colors_minus_v, source, source_url, scope } = johnson
  const johnson_magnitudes = Object.fromEntries(Object.entries(colors_minus_v).map(([band, color]) =>
    [band, Math.round((magnitude_v + color) * 100) / 100]))
  return [systemId, { map_star_id, magnitude_v, error_mag: null, ...(Object.keys(johnson_magnitudes).length && { johnson_magnitudes }), source, source_url, scope }]
}))

/** Preserve scoped observations without turning them into physical/motion inputs. */
export function supplementStellarObservations(stars: readonly Star[]): Star[] {
  return stars.map((star) => {
    const entry = Object.hasOwn(reviewed, star.id) ? reviewed[star.id] : undefined
    // A member with its own V does not need the light it shares with the others.
    const light = star.absolute_mag === null ? systemLight.get(starComponentIdentity(star.id)?.systemId ?? '') : undefined
    if (light && star.unresolved_photometry) throw new Error(`Conflicting system photometry: ${star.id}`)
    if (!entry) return light ? { ...star, unresolved_photometry: light } : star
    if (star.name !== entry.expected_name || !star.designations?.includes(entry.expected_designation)) {
      throw new Error(`Reviewed observation identity drifted: ${star.id}`)
    }
    return {
      ...star,
      ...(light && { unresolved_photometry: light }),
      stellar_observations: { ...star.stellar_observations, ...entry.observations },
    }
  })
}

const gravity = gravityData.objects as Record<string, NonNullable<StellarObservations['surface_gravity']> & { source_record_id: string }>

/** Attach measured log g; its source record stays in surface-gravity.json. */
export function supplementSurfaceGravity(stars: readonly Star[]): Star[] {
  return stars.map((star) => {
    if (!Object.hasOwn(gravity, star.id)) return star
    const { source_record_id: _record, ...surface_gravity } = gravity[star.id]!
    return { ...star, stellar_observations: { ...star.stellar_observations, surface_gravity } }
  })
}

interface MassEntry { value_solar: number; source: string }
const massModels = massData.objects as Record<string, MassEntry & { fills_blank?: boolean }>
const measuredMasses = massData.measured as Record<string, MassEntry & { error_solar: number; superseded?: MassEntry }>
const measuredMassSources = massData.measuredSources as Record<string, { reference: string; source_url: string; scope: string }>

/**
 * Move masses read from stellar-evolution models out of `mass_solar`, and add the published masses adopted for stars without one.
 * Every catalog ID of one star shares its component's entry.
 */
export function supplementMasses(stars: readonly Star[]): Star[] {
  return stars.map((star) => {
    const id = starComponentIdentity(star.id)?.canonicalStarId ?? star.id
    const measured = Object.hasOwn(measuredMasses, id) ? measuredMasses[id] : undefined
    const entry = measured ?? (Object.hasOwn(massModels, id) ? massModels[id] : undefined)
    if (!entry) return star
    const expected = measured ? measured.superseded?.value_solar ?? null : massModels[id]!.fills_blank ? null : entry.value_solar
    // A component without its own mass keeps the retained system value.
    if (star.mass_solar === null && expected !== null) return star
    if (star.mass_solar !== expected) throw new Error(`Mass input drifted: ${star.id}`)
    if (!measured) return { ...star, mass_solar: null, stellar_observations: { ...star.stellar_observations, mass_model: { value_solar: entry.value_solar, source: entry.source } } }
    const { reference, source_url, scope } = measuredMassSources[measured.source]!
    return { ...star, mass_solar: measured.value_solar,
      notes: `${star.notes} Mass ${measured.value_solar} ± ${measured.error_solar} M_sun: ${scope}; ${reference}, ${source_url}.${measured.superseded
        ? ` It replaces the stellar-evolution model value of ${measured.superseded.value_solar} M_sun (${measured.superseded.source}).` : ''}` }
  })
}

const longBaseline = longBaselineData.objects as Record<string, {
  previous: number[]
  pm_ra_cosdec_masyr: number
  pm_ra_error_masyr: number
  pm_dec_masyr: number
  pm_dec_error_masyr: number
  delta_velocity_kms: number[]
  distance_pc: number
}>

const moved = (velocity: number | null, delta: number) => velocity === null ? null : Math.round((velocity + delta) * 1e6) / 1e6

/** Replace a proper motion shifted by an unseen orbit or a bad catalog value; the old value stays in the notes. */
export function supplementLongBaselineMotion<T extends Star>(stars: readonly T[]): T[] {
  return stars.map((star) => {
    const entry = Object.hasOwn(longBaseline, star.id) ? longBaseline[star.id] : undefined
    const raw = star.raw_astrometry
    // System members take this motion from the companion pool.
    if (!entry || !raw || starComponentIdentity(star.id)) return star
    const { previous, delta_velocity_kms: delta, distance_pc: distance, ...motion } = entry
    if (raw.pm_ra_cosdec_masyr !== previous[0] || raw.pm_dec_masyr !== previous[1]) throw new Error(`Reviewed proper motion input drifted: ${star.id}`)
    // The velocity change is transverse, so it scales with the distance the position now uses.
    const scale = Math.hypot(star.x_pc, star.y_pc, star.z_pc) / distance
    return { ...star,
      raw_astrometry: { ...raw, pm_ra_cosdec_masyr: motion.pm_ra_cosdec_masyr, pm_ra_error_masyr: motion.pm_ra_error_masyr, pm_dec_masyr: motion.pm_dec_masyr, pm_dec_error_masyr: motion.pm_dec_error_masyr,
        astrometry_ref: `${raw.astrometry_ref ?? ''}; proper motion 2021ApJS..254...42B (Hipparcos-Gaia long baseline)` },
      vx_kms: moved(star.vx_kms, delta[0]! * scale), vy_kms: moved(star.vy_kms, delta[1]! * scale), vz_kms: moved(star.vz_kms, delta[2]! * scale),
      notes: `${star.notes} Proper motion is the Hipparcos-Gaia long-baseline value (Brandt 2021), replacing the catalog's ${previous[0]}, ${previous[1]} mas/yr.` }
  })
}
