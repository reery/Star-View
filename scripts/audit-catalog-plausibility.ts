/**
 * Dry-run plausibility audit of the shipped stellar records.
 *
 * Reports values that contradict each other or physics: Stefan–Boltzmann, surface gravity,
 * bolometric correction (Ks below 4000 K, else V), spectral class against temperature, H-R position,
 * mass against the main sequence, per-type ranges and space velocity. It reads the generated
 * audit records (src/data/generated/catalog-records), so run it after catalog generation.
 * Distance modulus is not checked: absolute_mag is derived from apparent_mag and distance.
 * It never fails; tolerances are deliberately generous and listed below.
 *
 * Usage: npm run catalog:plausibility [-- [--json <path>] [--examples <n>]]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Star } from '../src/catalog-model.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
const option = (name: string) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined }
const jsonPath = option('--json')
const exampleCount = Number(option('--examples') ?? 6)

const SUN_TEFF = 5772
const SUN_MBOL = 4.74
const TOLERANCE = {
  stefanBoltzmannDex: Math.log10(2), // L against R²T⁴
  surfaceGravityDex: 0.5, // log g against M/R²
  bolometricDex: 0.4, // L against M_V + BC_V(T), 1 mag: BC_V is steep for M stars
  dwarfTemperatureDex: Math.log10(1.25), // T against the dwarf sequence for its class
  giantTemperatureDex: Math.log10(1.45),
  dwarfLuminosityDex: 1, // class V above or below the main sequence
  giantBelowSequenceDex: 0.3, // classes I–III fainter than the main sequence
  belowSequenceDex: 1.5, // any star far below the main sequence
  dwarfMassFactor: 2, // class V mass against the main sequence at its temperature
  spaceVelocityKms: 600,
}

// Pecaut & Mamajek mean dwarf sequence, frozen for component filling.
interface SequenceRow { spt: string; ordinal: number; logT: number; BCv: number | null; BCk: number | null; logL: number | null; Msun: number | null }
const CLASSES = 'OBAFGKMLTY'
const ordinalOf = (letter: string, subtype: number) => CLASSES.indexOf(letter) * 10 + subtype
const sequence: SequenceRow[] = (() => {
  let header: string[] | null = null
  const rows: SequenceRow[] = []
  for (const line of readFileSync(join(root, 'catalog-work/component-fill/mean-dwarf-sequence.txt'), 'utf8').split('\n')) {
    const parts = line.trim().split(/\s+/)
    if (line.startsWith('#SpT') && !header) header = [parts[0]!.slice(1), ...parts.slice(1)]
    else if (header && /^[OBAFGKMLTY]\d(\.\d+)?V\s/.test(line) && parts.length >= header.length - 1) {
      const value = (key: string) => { const raw = parts[header!.indexOf(key)]?.replace(/:$/, ''); const number = Number(raw); return raw && raw !== '...' && Number.isFinite(number) ? number : null }
      const teff = value('Teff')
      const BCv = value('BCv'), VKs = value('V-Ks')
      if (teff) rows.push({ spt: parts[0]!, ordinal: ordinalOf(parts[0]![0]!, Number(parts[0]!.slice(1, -1))), logT: Math.log10(teff), BCv, BCk: BCv != null && VKs != null ? BCv + VKs : null, logL: value('logL'), Msun: value('Msun') })
    }
  }
  return rows
})()

/** Linear interpolation of a sequence column over x; null outside the tabulated range. */
function interpolate(x: number, along: (row: SequenceRow) => number, column: (row: SequenceRow) => number | null): number | null {
  const points = sequence.flatMap((row) => { const y = column(row); return y == null ? [] : [[along(row), y] as const] }).sort((a, b) => a[0] - b[0])
  for (let index = 1; index < points.length; index++) {
    const [x0, y0] = points[index - 1]!, [x1, y1] = points[index]!
    if (x >= x0 && x <= x1) return x1 === x0 ? y0 : y0 + (y1 - y0) * (x - x0) / (x1 - x0)
  }
  return null
}
const atTemperature = (temperature: number, column: (row: SequenceRow) => number | null) => interpolate(Math.log10(temperature), (row) => row.logT, column)
// Below 4000 K, BC_V steepens and TiO bands and variability distort V (M giants), so Ks is used where available:
// BC_Ks = BC_V + (V - Ks) of the dwarf sequence barely depends on gravity.
const KS_BELOW_K = 4000
const ksMagnitudes = new Map(Object.entries((JSON.parse(readFileSync(join(root, 'src/data/wavelength/near-infrared.json'), 'utf8')) as { objects: Record<string, [number | null]> }).objects)
  .flatMap(([id, [value]]) => value == null ? [] : [[id, value] as const]))

interface Spectral { letter: string; subtype: number; luminosityClass: string | null; prefix: string; composite: boolean }
function parseSpectral(type: string | null): Spectral | null {
  if (!type) return null
  const match = /^\s*(sd|esd|usd|d|g)?\s*([OBAFGKMLTY])\s*(\d+(?:\.\d+)?)?\s*(?:[-/]\s*\d*(?:\.\d+)?)?\s*((?:Ia\+?|Iab|Ib|III|II|IV|VI|V|0)?)/.exec(type)
  if (!match) return null
  const prefix = match[1] ?? ''
  return { letter: match[2]!, subtype: Number(match[3] ?? 5), luminosityClass: match[4] || (prefix === 'd' ? 'V' : prefix === 'g' ? 'III' : prefix.endsWith('sd') ? 'VI' : null), prefix, composite: /\+/.test(type) }
}
const isGiantClass = (value: string | null) => value != null && /^(0|I|II|III|Ia|Iab|Ib|Ia\+)$/.test(value)
// Chemically peculiar (Ap, Bp, Am, kA..hA..mF..) stars have misleading classes and surface abundances.
const PECULIAR = /[OBAF]\d*(?:\.\d+)?(?:I{1,3}|IV|V)?p|^k[AF]|\bAm\b/

interface Finding { check: string; id: string; name: string; type: string; spectral_type: string | null; catalogs: string[]; deviation: number; detail: string; tags: string[] }

// Effective component records, one per distinct version of an object.
const versions = new Map<string, { star: Star; catalogs: string[] }>()
const directory = join(root, 'src/data/generated/catalog-records')
for (const file of readdirSync(directory).filter((name) => name.endsWith('.json')).sort()) {
  const payload = JSON.parse(readFileSync(join(directory, file), 'utf8')) as { catalogId: string; stars: Star[] }
  for (const star of payload.stars) {
    const key = JSON.stringify([star.id, star.temperature_k, star.mass_solar, star.luminosity_solar, star.radius_solar, star.absolute_mag, star.apparent_mag, star.spectral_type, star.x_pc, star.y_pc, star.z_pc, star.vx_kms, star.vy_kms, star.vz_kms, star.stellar_observations?.surface_gravity?.log_g])
    const entry = versions.get(key)
    if (entry) entry.catalogs.push(payload.catalogId)
    else versions.set(key, { star, catalogs: [payload.catalogId] })
  }
}

const findings: Finding[] = []
const checked: Record<string, number> = {}
const significant = (value: number, digits = 3) => Number(value.toPrecision(digits))

for (const { star, catalogs } of versions.values()) {
  if (star.id === 'sun') continue
  const observations = star.stellar_observations
  const modelled = Object.keys(observations?.modelled_values ?? {})
  const baseTags = [
    ...modelled.map((field) => `modelled ${field}`),
    ...star.unresolved_photometry ? ['unresolved photometry'] : [],
    ...observations?.variability ? ['variable'] : [],
    ...PECULIAR.test(star.spectral_type ?? '') ? ['peculiar type'] : [],
  ]
  const flag = (check: string, deviation: number, detail: string, tags: string[] = []) => findings.push({
    check, id: star.id, name: star.name, type: star.type, spectral_type: star.spectral_type, catalogs, deviation: significant(Math.abs(deviation)), detail, tags: [...baseTags, ...tags],
  })
  const count = (check: string) => { checked[check] = (checked[check] ?? 0) + 1 }
  const { temperature_k: T, luminosity_solar: L, radius_solar: R, absolute_mag: MV } = star
  const modelMass = observations?.mass_model?.value_solar ?? null
  const M = star.mass_solar ?? modelMass
  const massTags = star.mass_solar == null && modelMass != null ? ['model mass'] : []
  const spectral = star.type === 'star' || star.type === 'brown_dwarf' ? parseSpectral(star.spectral_type) : null
  const spectralTags = spectral?.composite ? ['composite spectral type'] : []

  if (T && L && R) {
    count('stefan-boltzmann')
    const deviation = Math.log10(L) - (2 * Math.log10(R) + 4 * Math.log10(T / SUN_TEFF))
    if (Math.abs(deviation) > TOLERANCE.stefanBoltzmannDex) flag('stefan-boltzmann', deviation, `L ${significant(L)} vs R²T⁴ ${significant(R ** 2 * (T / SUN_TEFF) ** 4)} (${deviation > 0 ? '+' : ''}${deviation.toFixed(2)} dex)`)
  }

  const logG = observations?.surface_gravity?.log_g
  if (logG != null && M && R) {
    count('surface-gravity')
    const expected = 4.438 + Math.log10(M) - 2 * Math.log10(R)
    const deviation = logG - expected
    if (Math.abs(deviation) > TOLERANCE.surfaceGravityDex) flag('surface-gravity', deviation, `log g ${logG} vs ${expected.toFixed(2)} from M ${M}, R ${R}`, massTags)
  }

  const ks = ksMagnitudes.get(star.id)
  const distancePc = Math.hypot(star.x_pc, star.y_pc, star.z_pc)
  const band = T && T < KS_BELOW_K && ks != null && distancePc > 0
    ? { name: 'K', absolute: ks - 5 * Math.log10(distancePc / 10), bc: atTemperature(T, (row) => row.BCk) }
    : MV != null && T ? { name: 'V', absolute: MV, bc: atTemperature(T, (row) => row.BCv) } : null
  if (T && L && band && band.bc != null && star.type === 'star') {
    count('bolometric')
    const expected = (SUN_MBOL - (band.absolute + band.bc)) / 2.5
    const deviation = Math.log10(L) - expected
    if (Math.abs(deviation) > TOLERANCE.bolometricDex) flag('bolometric', deviation, `L ${significant(L)} vs ${significant(10 ** expected)} from M_${band.name} ${significant(band.absolute, 4)}, BC_${band.name} ${band.bc.toFixed(2)} (${deviation > 0 ? '+' : ''}${deviation.toFixed(2)} dex)`)
  }

  if (spectral && T) {
    const expected = interpolate(ordinalOf(spectral.letter, spectral.subtype), (row) => row.ordinal, (row) => 10 ** row.logT)
    if (expected) {
      count('spectral-temperature')
      const giant = isGiantClass(spectral.luminosityClass)
      const deviation = Math.log10(T / expected)
      if (Math.abs(deviation) > (giant ? TOLERANCE.giantTemperatureDex : TOLERANCE.dwarfTemperatureDex)) flag('spectral-temperature', deviation, `${T} K vs ${Math.round(expected)} K for a ${spectral.letter}${spectral.subtype} dwarf${giant ? ' (giant tolerance)' : ''}`, spectralTags)
    }
  }

  if (star.type === 'star' && T && L) {
    const sequenceLogL = atTemperature(T, (row) => row.logL)
    if (sequenceLogL != null) {
      count('hr-position')
      const deviation = Math.log10(L) - sequenceLogL
      const lumClass = spectral?.luminosityClass ?? null
      const detail = `L ${significant(L)} at ${T} K is ${deviation > 0 ? '+' : ''}${deviation.toFixed(2)} dex from the main sequence`
      if (lumClass === 'V' && Math.abs(deviation) > TOLERANCE.dwarfLuminosityDex) flag('hr-position', deviation, `class V: ${detail}`, spectralTags)
      else if (isGiantClass(lumClass) && deviation < -TOLERANCE.giantBelowSequenceDex) flag('hr-position', deviation, `class ${lumClass}: ${detail}`, spectralTags)
      else if (deviation < -TOLERANCE.belowSequenceDex) flag('hr-position', deviation, detail, [...spectralTags, ...spectral?.prefix.endsWith('sd') ? ['subdwarf type'] : []])
    }
  }

  if (star.type === 'star' && T && M && T >= 2700 && spectral?.luminosityClass === 'V') {
    const expected = atTemperature(T, (row) => row.Msun)
    if (expected) {
      count('dwarf-mass')
      const deviation = Math.log10(M / expected)
      if (Math.abs(deviation) > Math.log10(TOLERANCE.dwarfMassFactor)) flag('dwarf-mass', deviation, `M ${M} vs ${significant(expected, 2)} for a dwarf at ${T} K`, [...massTags, ...spectralTags])
    }
  }

  count('type-range')
  const ranges: Record<string, Partial<Record<'T' | 'M' | 'R' | 'L' | 'MV', [number, number]>>> = {
    star: { T: [2000, 250000], M: [0.07, 300], R: [0.07, 2500], L: [1e-5, 1e7] },
    white_dwarf: { T: [2500, 250000], M: [0.1, 1.45], R: [0.003, 0.05], L: [1e-6, 100], MV: [7, 20] },
    brown_dwarf: { T: [200, 3200], M: [0.008, 0.1], R: [0.05, 0.5] },
    sub_brown_dwarf: { T: [100, 2500], M: [0, 0.015], R: [0.04, 0.3] },
  }
  const values = { T, M, R, L, MV }
  for (const [field, range] of Object.entries(ranges[star.type] ?? {}) as [keyof typeof values, [number, number]][]) {
    const value = values[field]
    if (value != null && (value < range[0] || value > range[1])) flag('type-range', Math.log10(Math.max(value / range[1], range[0] / value, 1.0001)), `${field} ${value} outside ${range[0]}–${range[1]} for ${star.type}`, field === 'M' ? massTags : [])
  }
  if (star.age_gyr != null && star.age_gyr > 14) flag('type-range', star.age_gyr - 14, `age ${star.age_gyr} Gyr exceeds the age of the universe`)
  if (star.metallicity_dex != null && (star.metallicity_dex < -5 || star.metallicity_dex > 1)) flag('type-range', star.metallicity_dex, `metallicity ${star.metallicity_dex} dex`)

  if (star.vx_kms != null && star.vy_kms != null && star.vz_kms != null) {
    count('space-velocity')
    const speed = Math.hypot(star.vx_kms, star.vy_kms, star.vz_kms)
    if (speed > TOLERANCE.spaceVelocityKms) flag('space-velocity', speed, `${Math.round(speed)} km/s relative to the Sun`)
  }
}

const checks = Object.keys(checked)
const byObject = new Map<string, Finding[]>()
for (const finding of findings) byObject.set(finding.id, [...byObject.get(finding.id) ?? [], finding])
const flaggedObjects = new Set(findings.map((finding) => finding.id))

console.log(`Plausibility dry run: ${versions.size} record versions, ${new Set([...versions.values()].map(({ star }) => star.id)).size} objects.`)
console.log(`${flaggedObjects.size} objects flagged, ${[...byObject.values()].filter((list) => new Set(list.map((finding) => finding.check)).size > 1).length} by more than one check.\n`)
for (const check of checks) {
  const list = findings.filter((finding) => finding.check === check).sort((a, b) => b.deviation - a.deviation)
  const objects = new Set(list.map((finding) => finding.id)).size
  const clean = list.filter((finding) => !finding.tags.length).length
  console.log(`${check}: ${objects} of ${checked[check]} flagged (${clean} findings without tags)`)
  for (const finding of list.slice(0, exampleCount)) console.log(`  ${finding.name} [${finding.id}] ${finding.spectral_type ?? '—'}: ${finding.detail}${finding.tags.length ? ` {${finding.tags.join('; ')}}` : ''}`)
}
const multiple = [...byObject.entries()].map(([id, list]) => ({ id, list, checks: new Set(list.map((finding) => finding.check)) }))
  .filter(({ checks }) => checks.size > 1).sort((a, b) => b.checks.size - a.checks.size || b.list.length - a.list.length)
console.log(`\nFailing several checks (${multiple.length}):`)
for (const { list, checks } of multiple.slice(0, exampleCount * 2)) console.log(`  ${list[0]!.name} [${list[0]!.id}] ${list[0]!.spectral_type ?? '—'}: ${[...checks].join(', ')}`)

if (jsonPath) {
  writeFileSync(jsonPath, JSON.stringify({ tolerances: TOLERANCE, checked, findings: findings.sort((a, b) => a.check.localeCompare(b.check) || b.deviation - a.deviation) }, null, 2) + '\n')
  console.log(`\nWrote ${findings.length} findings to ${jsonPath}`)
}
