import type { Star } from '../src/catalog-model.ts'
import { catalogFlags } from '../src/catalog-detail-model.ts'
import { FIELD_LABELS } from '../src/catalog-source.ts'
import rewrites from './source-text-rewrites.json' with { type: 'json' }

/** Never allowed in a shipped source text. */
export const REPOSITORY_REFERENCE = /\bREADME\b|\bcatalog-work\/|\bsrc\/data\/|\/Users\//

const FIELD = Object.keys(FIELD_LABELS).join('|')
const label = (field: string) => FIELD_LABELS[field]!
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const list = (items: string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/** "temperature_k: A; mass_solar: B; age_gyr: A" → "temperature and age from A; mass from B" */
function valuesBySource(entries: string): string {
  const bySource = new Map<string, string[]>()
  // A citation may itself contain a semicolon.
  for (const entry of entries.split(new RegExp(`; (?=(?:${FIELD}): )`))) {
    const [field, source] = entry.split(/: (.*)/s) as [string, string]
    bySource.set(source, [...bySource.get(source) ?? [], FIELD_LABELS[field] ?? field])
  }
  return [...bySource].map(([source, fields]) => `${list(fields)} from ${source}`).join('; ')
}

/**
 * The catalog scripts write source notes for maintainers. These rules turn their recurring wording into plain text for
 * the app, in order: whole sentences first, then shared terms. Values, errors, dates and citations always stay.
 */
const RULES: [RegExp, string | ((...match: string[]) => string)][] = [
  // Pointers to repository files.
  [/; details in catalog-work\/\S+\.json(?=\.)| \(catalog-work\/[^)]+\)|(?:; Galactic conversion| as) documented in README(?=\.)| Previous withholding and source data retained in catalog-work\/\S+\.json\./g, ''],
  // Bookkeeping that says nothing about the object.
  [/(?:No orbital phase integration or binding-energy inference|Native positions, proper motions, parallaxes and their uncertainties are retained|Previous RVs, errors and vectors are retained as source observations|Existing non-null values retain their independent sources|Only blank fields are filled|No parent flux or unreviewed individual velocity is copied|Original component measurements remain in the compact-system review and catalog provenance|Preserve the existing reviewed component-scoped physical parameters and their published\/derived provenance|Original Southworth 2007 measurements and provenance are retained|Existing numeric physical values and motion are preserved|Existing individual photometry, photospheric abundance and astrometry are retained|Retain the original raw type in provenance|Native component directions\/proper motions remain source-scoped|Identify the individually confirmed primary, retaining its stable ID|Frozen J2000 positions? (?:are )?retained|Reviewed companion expansion of [a-z0-9-]+: [^;]+; adopted [^\s]+|Adopted coordinate\/motion bundle: [^\s]+)\.(?=\s|$)/g, ''],
  [/; retain(?:ing)? the existing stable ID for the cooler primary|, retaining the former [A-Z]+ selection ID|; retain the original SIMBAD \*\* classification in provenance|; earlier measurements and their scope remain in retained source records| \(\)(?=\.)/g, ''],
  // Identity and position.
  [/\bCorrected CNS5 (\d+); exact source identity ([^.]+(?:\.\d+ [A-Z][a-z]+)?)\./g, 'CNS5 entry $1 (corrected release); matched as $2.'],
  [/\bCorrected CNS5 (\d+)/g, 'CNS5 entry $1 (corrected release)'],
  [/SIMBAD exact CNS5 identity\./g, 'Matched in SIMBAD by its CNS5 number.'],
  [/SIMBAD identity /g, 'Matched in SIMBAD as '],
  [/Bailer-Jones EDR3 geometric posterior median distance/g, 'geometric distance from Bailer-Jones et al. (Gaia EDR3)'],
  [/inverse SIMBAD compiled parallax distance/g, 'distance from the SIMBAD parallax'],
  [/inverse (Hipparcos 2007|Gaia DR4) parallax distance/g, 'distance from the $1 parallax'],
  [/absolute V uses no extinction correction/g, 'absolute magnitude not corrected for extinction'],
  [/SIMBAD compiled Johnson V=(-?\d+(?:\.\d+)?)/g, 'Johnson V=$1 from SIMBAD'],
  [/; no compiled V\./g, '; SIMBAD lists no V magnitude.'],
  [/MSC physical hierarchy (\S+), component /g, 'Multiple Star Catalog (MSC) system $1, component '],
  [/Shared (?:parent|system sky) position\/distance is approximate/g, 'Position and distance are shared with the parent system and approximate'],
  [/no orbital phase or individual (radial velocity|space motion) inferred/g, 'orbital motion and an individual $1 are not known'],
  [/Former (?:unresolved subsystem|combined giant-pair source|system source) snapshot,? (?:shared as|used as|used for) (?:an )?approximate (?:component |Aa\/Ab )?position and proper motion/g, 'Position and proper motion are those of the unresolved system, as an approximation'],
  [/Position(?: and |\/)proper motion (?:share the (?:parent|original combined source) snapshot(?: as an approximation)?|use the source subsystem snapshot as an approximation)/g, 'Position and proper motion are those of the unresolved system, as an approximation'],
  [/Shared system snapshot from [a-z0-9-]+: /g, 'shared with the system: '],
  // Motion.
  [/Full source space motion using exact-ID Gaia DR3 radial velocity fallback\./g, 'Full space motion, with the radial velocity from Gaia DR3.'],
  [/Full (?:source )?space motion using (?:a reviewed literature radial velocity override|exact-object literature radial velocity)\./g, 'Full space motion, with a published radial velocity.'],
  [/Full source space motion/g, 'Full space motion'],
  [/Transverse-only source motion; radial velocity unavailable or withheld\./g, 'Only motion across the sky is known; there is no usable radial velocity.'],
  [/ via Astropy; full-space-motion\./g, '; full space motion.'],
  [/ via Astropy; transverse-only; unknown\/withheld RV, no exported velocity\./g, '; only motion across the sky is known, with no usable radial velocity.'],
  [/reviewed literature override/g, 'published value'],
  [/Shared primary astrometric basis and a single Galactic Cartesian velocity for all listed targets\./g, 'All members share the astrometry of the primary and one space velocity.'],
  [/All adopted members use the same Galactic velocity vector for linear propagation; component orbital velocities are not modeled\./g, 'All members move with the same space velocity; their orbital motion is not modeled.'],
  [/This is a common linear-propagation approximation; individual measured positions, distances and proper motions are not overwritten\./g, 'This is an approximation; the measured positions, distances and proper motions stay unchanged.'],
  [/This adoption supersedes earlier motion assumptions in the source notes\./g, 'This replaces earlier statements about motion in these notes.'],
  [/Published gamma where identified; otherwise the existing compiled parent\/member RV is a proxy that may contain orbital, pulsation, wind, or gravitational shifts\./g, 'The radial velocity is the published systemic value where there is one; otherwise a catalog value stands in, which may include orbital, pulsation, wind or gravitational shifts.'],
  [/Measurement uncertainty does not bound those effects\./g, 'The quoted uncertainty does not cover those effects.'],
  [/Existing individual RVs and existing velocity vectors are preserved; no orbital phase is modeled\./g, 'Orbital motion is not modeled.'],
  [/Adopted common system motion from (.+?): RV (\S+) km\/s \((.*?)\)\.(?=\s|$)/g, (_, star, velocity, reference) =>
    `Space motion shared with ${star}: radial velocity ${velocity} km/s (${[...new Set(reference.split('; '))].filter((part) => part !== 'shared systemic velocity approximation').join('; ')}).`],
  [/Systemic space velocity of (.+?) adopted from (.+?) \([a-z0-9-]+\); individual orbital motion is not modelled\./g, (_, star, source) =>
    `${star.trim() === source.trim() ? 'Space velocity shared with another member of the system' : `Space velocity of ${star.trim()} taken from ${source.trim()}`}; orbital motion is not modeled.`],
  // Physical values.
  [/Shared exact-identity physical supplements \(([^)]*)\)\./g, (_, entries) => `${capitalized(valuesBySource(entries))}.`],
  [/Earlier shared physical supplements superseded for ([^.]+)\./g, 'Newer values replace the earlier $1.'],
  [new RegExp(`\\b(${FIELD}) derived by Stefan-Boltzmann scaling from adopted inputs \\(solar Teff=5772 K\\); inherits their measurement/model/estimate assumptions\\.`, 'g'), (_, field) =>
    `${capitalized(label(field))} calculated from the other values with the Stefan–Boltzmann law (Sun: 5772 K), so it depends on their uncertainties and assumptions.`],
  [/Component-scoped catalog measurements\/estimates\./g, 'These values apply to this component.'],
  [/Catalog magnitude\/spectral-type masses and minimum companion masses are withheld\./g, 'Masses estimated only from brightness or spectral type, and minimum companion masses, are not used.'],
  [/Unresolved parent photometry, physical parameters and space motion withheld\./g, 'The photometry, physical parameters and space motion of the unresolved system are not used.'],
  [/Unresolved parent photometry, physical parameters withheld\./g, 'The photometry and physical parameters of the unresolved system are not used.'],
  [/Integrated system photometry and physical estimates withheld\./g, 'The photometry and physical estimates of the whole system are not used.'],
  [/Withheld individual fields: ([^.]+)\./g, 'Not used for this component: $1.'],
  [/Estimated temperature from Pecaut-Mamajek 2022\.04\.16 (\S+) mean dwarf sequence \(interpolation where needed\); not an object-specific measurement\./g, 'Temperature estimated from the average for type $1 dwarfs (Pecaut & Mamajek, version 2022.04.16, interpolated where needed), not measured for this object.'],
  [/Individual (\S+) spectrum from catalog composite (.+?); component spectral ordering retained\./g, 'Spectral type of component $1 taken from the combined type $2, in the order listed.'],
  [/published Hipparcos-source models for/g, 'published models of Hipparcos stars for'],
  [/Stefan-Boltzmann scaling for/g, 'Stefan–Boltzmann law for'],
  [/(?:reviewed Star View|targeted literature) values for/g, 'published values for'],
  [/Star View class calibration from SIMBAD mesFe_H/g, 'Average for this spectral class, from spectroscopic measurements in SIMBAD'],
  [/Gaia DR3 exact-ID model values/g, 'Gaia DR3 model values'],
  [/Supplementary (\w)/g, (_, letter) => letter.toUpperCase()],
  [/Reviewed individual literature: Blank fields filled from (.+?) \((\d{4}-\d\d-\d\d)\)\./g, 'Missing values filled from $1 ($2).'],
  [/filled from Main-sequence estimate/g, 'filled from a main-sequence estimate'],
  [/filled from Mann relation/g, 'filled from the Mann relation'],
  [/Reviewed \d+-target enrichment \((\d{4}-\d\d-\d\d)\)\. /g, 'From the literature, reviewed $1: '],
  [/Individually reviewed physical values\/withholding: (.+?); supersedes blended-source values for these fields\./g, 'Component values reviewed from $1; they replace blended values of the whole system.'],
  [/Reviewed membership and individual physical parameters: /g, 'Membership and individual parameters: '],
  [/Component-specific published measurements supersede earlier withholding of aggregate measurements\./g, 'Published measurements of this component are used.'],
  [/Reviewed (?:individual literature|component supplement): */g, ''],
  [/Exact Gaia DR3 component match to /g, 'Gaia DR3 component matched to '],
  [/Adopted fields: /g, 'Sources: '],
  [/Reviewed physical values describe /g, 'The physical values are those of '],
  [/Exact-identity individual (?:ultracool object|white dwarf); no unresolved (?:binary|companion light or system) totals\./g, 'The values describe this object alone, not an unresolved system.'],
  [/(?:; |\. )?SIMBAD mesFe_h records no uncertainty for this value; none is invented\./g, (match) => `${/^[;.]/.test(match) ? '. ' : ''}SIMBAD lists no uncertainty for this value.`],
  [/ mesFe_h record \d+(?=,)/g, ' in SIMBAD'],
  [/ SIMBAD mesFe_H (values?)/g, ' SIMBAD $1'],
  [/Parallax: reviewed Gaia DR4 value/g, 'Parallax: Gaia DR4 value'],
  [/; no component-safe replacement is adopted in this review/g, '; there is no replacement for this component'],
  [/ is retained in provenance and not converted into an invented point estimate/g, ' is not reduced to a single value'],
  [/ are retained in provenance rather than collapsed into misleading scalar mass or age values/g, ' are not reduced to single values'],
  [/ remain in source provenance but are not adopted/g, ' are not used'],
  [/Split the companion into a separate record; withhold blended physical measurements and individual radial velocity\./g, 'The companion has its own record; blended measurements and an individual radial velocity are not used.'],
  [/Add the confirmed companion separately and withhold combined-source physical parameters and individual radial velocity\./g, 'The confirmed companion has its own record; combined physical parameters and an individual radial velocity are not used.'],
  [/Preserve the previously curated 1999 model mass separately; it is not a new dynamical mass measurement\./g, 'The 1999 model mass is not a dynamical measurement.'],
  [/Retain the existing explicitly curated Allende Prieto & Lambert 1999 model mass, with its original model scope; do not reinterpret it as a dynamical measurement\./g, 'The mass is the Allende Prieto & Lambert 1999 model value, not a dynamical measurement.'],
  // Scopes of retained catalog values.
  [/Original (.+?) (?:catalog|input) source; component contributions are not separated here\./g, 'Catalog values for $1 as a whole; its components are not separated.'],
  [/Retained source measurements, not individual component measurements\./g, 'They are not measurements of one component.'],
  [/Retained source values, not current adoptions\.|Retained original values, photometry, astrometry, uncertainties and provenance; superseded values are not the current adoption\./g, 'Kept for reference; newer values are used instead.'],
  [/Original component observations and adopted velocity before shared system propagation\. Individual\/source RVs include their original scope and may contain orbital motion; not the adopted common bulk velocity\./g, 'Measurements of this component before the shared system motion was applied. The radial velocity may include orbital motion and is not the shared system velocity.'],
  [/Previous effective component record\./g, 'Earlier values for this component.'],
  [/Previous component adoption before the exact-component literature review\./g, 'Earlier values for this component, before published ones were reviewed.'],
  [/Catalog source record before/g, 'Catalog values before'],
  [/Earlier automatic (?:composite|sb9|orb6) split \S+ \((\d{4}-\d\d-\d\d)\), replaced by (MSC \S+): shared parent astrometry\/motion and values whose component identity MSC does not confirm\./g, 'Earlier values ($1), replaced by $2: astrometry and motion shared with the parent system, and values that MSC does not confirm for this component.'],
  [/Reviewed parent catalog Johnson V; inverse of its adopted distance modulus/g, 'Johnson V of the whole system from the catalog'],
  [/Retained unresolved parent catalog source/g, 'Catalog value of the unresolved system'],
  // References.
  [/SIMBAD TAP snapshot (\d{4}-\d\d-\d\d)/g, 'SIMBAD, retrieved $1'],
  [/Frozen exact-component SIMBAD astrometry/g, 'SIMBAD astrometry of this component'],
  [/compiled-(primary|system)-proxy/g, 'catalog value for the $1, used as a proxy'],
  [/published-subsystem-proxy/g, 'published subsystem velocity, used as a proxy'],
  [/published-systemic/g, 'published systemic velocity'],
  [/; corrected by tentative_parallax_bias (\S+) mas/g, ', corrected for a parallax bias of $1 mas'],
  [/all_source_astrometry/g, 'main astrometric solution'],
  [/nss_two_body_orbit/g, 'binary-orbit solution'],
  [/nss_multiple_orbits/g, 'multiple-orbit solution'],
  [/nss_acceleration_astro/g, 'acceleration solution'],
  [/nss_resolved_pair \w+Jerk/g, 'resolved-pair solution'],
  [/nearest_stars_dynamics (?:jrk|acc) model/g, 'nearest-stars solution'],
  [/bh_two_body_orbit center_of_mass_velocity/g, 'black-hole orbit, center-of-mass velocity'],
  [/bh_two_body_orbit/g, 'black-hole orbit'],
  [/gaia_source radial_velocity/g, 'radial velocity'],
  [/shared (?:parent|system) astrometry (?:for unresolved members \(approximate\)|approximation)/g, 'shared with the parent system (approximate)'],
  // Shared terms.
  [/astrophysical_parameters/g, 'astrophysical parameters'],
  [/resolved_pair_orbit/g, 'resolved-pair orbits'],
  [/nss_masses/g, 'binary-star masses'],
  [/nu_max/g, 'ν max'],
  [/source_id /g, 'source '],
  [/\(allende-prieto-1999\)/g, '(Allende Prieto & Lambert 1999)'],
  [/\b([MRL])_sun\b/g, '$1☉'],
  [/\bmodel-derived\b/g, 'from models'],
  [/\bsystemic-approximation\b/g, 'systemic, approximate'],
  [/\bfrozen (?=\S)/g, ''],
  [/\bFrozen (\w)/g, (_, letter) => letter.toUpperCase()],
  [/\bwere withheld\b/g, 'were set aside'],
  [/\b(is|are)( intentionally)? withheld\b/g, '$1 not used'],
  [/\bwithheld\b/g, 'not used'],
  [/\bsupersede(s|d)?\b/g, 'replace$1'],
  [/\bSupersede(s|d)\b/g, 'Replace$1'],
  // The date of a review stays; that a value was reviewed goes without saying.
  [/\breviewed (?!from\b)(?=[a-z]|\d+\.\d)/g, ''],
  [/\bReviewed (?!from\b)([A-Za-z])/g, (_, letter) => letter.toUpperCase()],
  [/\bExact (?=(?:[^.]|\b(?:ksi|mu|nu|pi)\.)* \/ (?:HIP|HD) )/g, 'Matched as '],
  [/; no companion or subsystem-total transfer\./g, '; values of companions or the whole system are not included.'],
  [/: (?:reviewed )?individual literature\./g, ': values from the literature.'],
  [/\bPrefer (the [^.]+?) over the 1999 model temperature[,;] retain(?:ing)? /g, (_, temperature) => `${capitalized(temperature)} is used instead of the 1999 model temperature, with `],
  [/\bPrefer (the [^.]+?) over the 1999 model temperature\./g, (_, temperature) => `${capitalized(temperature)} is used instead of the 1999 model temperature.`],
  [/\binvented\b/g, 'assumed'],
  // SIMBAD prefixes a star's catalog name with * or V*.
  [/(^|[\s(])(?:V?\*+) +(?=[A-Za-z\d])/g, '$1'],
  [new RegExp(`\\b(${FIELD})\\b`, 'g'), (_, field) => label(field)],
]

/** Remarks that occur for a few objects only, as the rules above leave them, with their hand-written replacements. */
const REWRITES = new Map(Object.entries(rewrites))
// Longest first, so a remark wins over a shorter one it contains.
const REMARK = new RegExp([...REWRITES.keys()].sort((a, b) => b.length - a.length).map((remark) => remark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')

const FINAL_RULES: typeof RULES = [
  // One-off curator remarks share these patterns.
  [/\bMotion RV: (.+?); published value\./g, 'Radial velocity: $1.'],
  [/\bIndividual companion: /g, 'Companion data from '],
  [/\bIndividual-component membership: /g, 'Component membership from '],
  [/^(.+?) catalog source; unresolved component contributions$/g, 'Catalog values for $1 as a whole; its components are not separated'],
  [/^(.+?) catalog source; unresolved (\w\+\w)( brown dwarf)? contributions; not an individual \w\/\w measurement$/g, 'Catalog values for $1: the combined light of $2, not a measurement of one component'],
  [/\bDetached eclipsing binary (.+?) \(DEBCat star (\d)\); mapped through the (.+?) orbit with the same ([\d.]+) d period\./g, 'Star $2 of the detached eclipsing binary $1 in DEBCat, matched by the $4 d period of its $3 orbit.'],
  [/\bExact ([\d.]+-day) (\w+),(\w+) spectroscopic solution\./g, 'Values from the $1 spectroscopic orbit of $2 and $3.'],
  [/, exact (HD \d+|[^.;]+?) pair\./g, ', for the pair $1.'],
  [/\bIndividual Bayesian evolutionary posterior with HB probability ([\d.]+)\./g, 'Values from a Bayesian evolutionary fit to this star, with a probability of $1 that it is on the horizontal branch.'],
  [/\bAbsolute Johnson V derived from 10pc Vmag=(-?[\d.]+) and adopted distance; negligible extinction assumed\./g, 'Absolute magnitude calculated from V=$1 in the 10pc census and the adopted distance, assuming negligible extinction.'],
  [/\bWestern constellation line-figure star \(/g, 'Part of a Western constellation figure ('],
  [/Δm ≥ 2 to every unresolved sibling/g, 'at least 2 magnitudes brighter than every unresolved companion'],
  [/\bthe larger side is stored\b/g, 'the larger side is used as the error'],
  [/\bthe larger sides are stored\b/g, 'the larger sides are used as the errors'],
  [/\bFROM:(?=\w)/g, 'taken from '],
  [/\bCompact-system bulk motion: /g, 'System motion: '],
  // Abbreviations, but not variable stars such as RV Tau.
  [/(^|[.:] )RV (?![A-Z][a-z]{2}\b)/g, '$1Radial velocity '],
  [/\bRVs\b/g, 'radial velocities'],
  [/\bRV\b(?! [A-Z][a-z]{2}\b)/g, 'radial velocity'],
  [/\b([MRL])sun\b/g, '$1☉'],
]

// Thousands of records share the same texts.
const readableTexts = new Map<string, string>()

export function readableSourceText(text: string): string {
  const known = readableTexts.get(text)
  if (known !== undefined) return known
  let result = text
  for (const [pattern, replacement] of RULES) result = result.replace(pattern, replacement as string)
  result = result.replace(/ {2,}/g, ' ').replace(REMARK, (remark) => REWRITES.get(remark)!)
  for (const [pattern, replacement] of FINAL_RULES) result = result.replace(pattern, replacement as string)
  result = result.replace(/ {2,}/g, ' ').replace(/ +(?=\n|$)/g, '').trim()
  readableTexts.set(text, result)
  return result
}

/** A combined record can repeat a qualifier; the parts of a reference are separated by semicolons. */
const readableReference = (text: string) => [...new Set(readableSourceText(text).split('; '))].join('; ')

const readableStrings = <T>(value: T): T => (typeof value === 'string' ? (/^https?:/.test(value) ? value : readableSourceText(value))
  : Array.isArray(value) ? value.map(readableStrings)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, readableStrings(entry)])) : value) as T

type SourceTexts = Partial<Pick<Star, 'notes' | 'raw_astrometry' | 'stellar_observations' | 'unresolved_photometry'>>

// Retained source records may lack any of these.
function withReadableTexts<T extends SourceTexts>(record: T): T {
  const astrometry = record.raw_astrometry
  return {
    ...record,
    ...(record.notes ? { notes: readableSourceText(record.notes) } : {}),
    ...(astrometry ? { raw_astrometry: { ...astrometry,
      ...(astrometry.astrometry_ref ? { astrometry_ref: readableReference(astrometry.astrometry_ref) } : {}),
      ...(astrometry.radial_velocity_ref ? { radial_velocity_ref: readableReference(astrometry.radial_velocity_ref) } : {}) } } : {}),
    ...(record.stellar_observations ? { stellar_observations: readableStrings(record.stellar_observations) } : {}),
    ...(record.unresolved_photometry ? { unresolved_photometry: readableStrings(record.unresolved_photometry) } : {}),
  }
}

/** The record as the app shows it. Map merging reads rules from the original notes, so those are kept as flags. */
export function withReadableSources(star: Star): Star {
  const flags = Object.fromEntries(Object.entries(catalogFlags(star)).filter(([, value]) => value !== undefined))
  return {
    ...withReadableTexts(star),
    ...(Object.keys(flags).length ? { catalog_flags: flags } : {}),
    ...(star.catalog_sources ? { catalog_sources: star.catalog_sources.map((source) => ({ ...source, scope: readableSourceText(source.scope), record: withReadableTexts(source.record) })) } : {}),
  }
}
