import { scientificPlanetValue } from './planet-value.ts'

export const MISSING_VALUE = '—'

const formatters = new Map<string, Intl.NumberFormat>()

/** Reuses formatters: building one costs far more than formatting with it. */
function formatDigits(value: number, option: 'maximumFractionDigits' | 'maximumSignificantDigits', digits: number): string {
  const key = `${option}${digits}`
  let formatter = formatters.get(key)
  if (!formatter) formatters.set(key, formatter = new Intl.NumberFormat('en-US', { [option]: digits }))
  return formatter.format(value)
}

export function significant(value: number, digits = 3): string {
  return formatDigits(value, 'maximumSignificantDigits', digits)
}

export const stellarDuration = (gyr: number, digits = 2): [string, string] => gyr >= 1000 ? [significant(gyr / 1000, digits), 'trillion years']
  : gyr >= 1 ? [significant(gyr, digits), 'billion years'] : [significant(gyr * 1000, digits), 'million years']

/** Fixed decimals, falling back to significant digits so tiny nonzero values never display as 0. */
export function formatNumber(value: number, maximumFractionDigits = 3): string {
  const rounded = formatDigits(value, 'maximumFractionDigits', maximumFractionDigits)
  return value !== 0 && Number(rounded.replace(/,/g, '')) === 0
    ? significant(value)
    : rounded
}

export function quantity(value: number | null, unit = '', maximumFractionDigits = 3): string {
  if (value === null) return MISSING_VALUE
  return `${formatNumber(value, maximumFractionDigits)}${unit ? ` ${unit}` : ''}`
}

export function measurement(value: number | null, error: number | null, unit: string, maximumFractionDigits = 3): string {
  if (value === null) return MISSING_VALUE
  const uncertainty = error === null ? '' : ` ± ${formatNumber(error, maximumFractionDigits)}`
  return `${formatNumber(value, maximumFractionDigits)}${uncertainty} ${unit}`
}

export function preciseMeasurement(value: number | null, unit: string, digits = 8): string {
  if (value === null) return MISSING_VALUE
  const absolute = Math.abs(value)
  const formatted = absolute > 0 && (absolute < 1e-6 || absolute >= 1e9)
    ? scientificPlanetValue(value, digits)
    : value.toLocaleString('en-US', { maximumSignificantDigits: digits })
  return `${formatted} ${unit}`
}

/** Rounds to the last digit of the uncertainty (at most two digits), so 2.9766 ± 0.07 reads 2.98. */
export function measuredValue(value: number | null, error: number | null, unit: string): string {
  if (!value || !error) return preciseMeasurement(value, unit)
  const [mantissa, exponent] = error.toExponential(1).split('e')
  const lastPlace = Number(exponent) - (mantissa!.endsWith('0') ? 0 : 1)
  const digits = Math.floor(Math.log10(Math.abs(value))) - lastPlace + 1
  return preciseMeasurement(value, unit, Math.min(8, Math.max(1, digits)))
}

export function scientificQuantity(value: number | null, unit: string): string {
  if (value === null) return MISSING_VALUE
  return `${scientificPlanetValue(value)} ${unit}`
}
