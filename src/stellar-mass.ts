import type { Star } from './catalog-model.ts'
import sources from './data/mass-model-sources.json' with { type: 'json' }

export interface MassModel { value_solar: number; reference: string; source_url: string; scope: string }

type MassFields = Pick<Star, 'mass_solar'> & Partial<Pick<Star, 'compact' | 'stellar_observations'>>

/** The published model mass shown, greyed, where no mass is measured. */
export function massModel(star: MassFields): MassModel | undefined {
  if (star.mass_solar !== null) return undefined
  const model = star.compact?.mass_model ?? star.stellar_observations?.mass_model
  if (!model || !('source' in model)) return model
  const source = (sources as Record<string, Omit<MassModel, 'value_solar'>>)[model.source]
  if (!source) throw new Error(`Unknown model mass source: ${model.source}`)
  return { ...source, value_solar: model.value_solar }
}

/** The measured mass, or the model mass where none is measured. */
export function knownMass(star: MassFields): number | null {
  return star.mass_solar ?? star.compact?.mass_model?.value_solar ?? star.stellar_observations?.mass_model?.value_solar ?? null
}
