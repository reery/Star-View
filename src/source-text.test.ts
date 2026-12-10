import { describe, expect, it } from 'vitest'
import { readableSourceText, withReadableSources } from '../scripts/source-text'
import { catalogFlags } from './catalog-detail-model'
import type { Star } from './catalog-model'
import { withoutRepeatedSentences } from './catalog-source'
import { spaceMotionForStar } from './space-motion'

describe('readable source texts', () => {
  it.each([
    ['Component-scoped catalog measurements/estimates; details in catalog-work/star-systems/catalog-companions-audit.json.', 'These values apply to this component.'],
    ['No binary orbital motion; Galactic conversion documented in README. Mass 2.063 M_sun.', 'No binary orbital motion. Mass 2.063 M☉.'],
    ['Shared exact-identity physical supplements (temperature_k: 2022A&A...663A...4S; age_gyr: 2022A&A...663A...4S; mass_solar: Cheng et al. 2025; 2025Natur.641..853C).',
      'Temperature and age from 2022A&A...663A...4S; mass from Cheng et al. 2025; 2025Natur.641..853C.'],
    ['Adopted common system motion from Mizar Aa: RV -7.309 km/s (Behr et al. 2011; 2011AJ....142....6B; published-subsystem-proxy; shared systemic velocity approximation).',
      'Space motion shared with Mizar Aa: radial velocity -7.309 km/s (Behr et al. 2011; 2011AJ....142....6B; published subsystem velocity, used as a proxy).'],
    ['Naked-eye star: SIMBAD compiled Johnson V=6.44. SIMBAD identity *  20 Com; inverse Gaia DR4 parallax distance; absolute V uses no extinction correction.',
      'Naked-eye star: Johnson V=6.44 from SIMBAD. Matched in SIMBAD as 20 Com; distance from the Gaia DR4 parallax; absolute magnitude not corrected for extinction.'],
    ['Keep the already represented Ac record separate. Motion RV: 3.15 +/- 0.70 km/s from Cazorla et al. 2017; reviewed literature override.',
      'The component Ac has its own record. Radial velocity: 3.15 +/- 0.70 km/s from Cazorla et al. 2017.'],
    ['SIMBAD identity V* RV Tau; true systemic RV -8.47 km/s.', 'Matched in SIMBAD as RV Tau; true systemic radial velocity -8.47 km/s.'],
  ])('rewrites %s', (source, expected) => expect(readableSourceText(source)).toBe(expected))

  it('keeps the rules the app reads from source texts', () => {
    const star = { notes: 'Withheld individual fields: age_gyr, absolute_mag.', vx_kms: 1, vy_kms: 2, vz_kms: 3, raw_astrometry: { astrometry_ref: 'SIMBAD TAP snapshot 2026-10-01',
      radial_velocity_ref: 'SIMBAD TAP snapshot 2026-10-01; compiled-system-proxy; shared systemic velocity approximation' } } as Star
    const readable = withReadableSources(star)
    expect(readable.notes).toBe('Not used for this component: age, absolute magnitude.')
    expect(catalogFlags(readable).withheld).toEqual(['age_gyr', 'absolute_mag'])
    expect(spaceMotionForStar(readable)).toEqual(spaceMotionForStar(star))
  })

  it('shows a repeated sentence once without breaking citations', () => {
    expect(withoutRepeatedSentences([
      'These values apply to this component. Mass from Lane et al. Table 7. These values apply to this component.',
      'These values apply to this component.', 'Mass from Lane et al. Table 8.',
    ])).toBe('These values apply to this component. Mass from Lane et al. Table 7.\n\nMass from Lane et al. Table 8.')
  })
})
