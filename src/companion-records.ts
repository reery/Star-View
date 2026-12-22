import type { Star } from './catalog-model.ts'
import { uniqueDesignations, combinedDesignations } from './designations.ts'
import { reviewedStarSystems, starComponentIdentity } from './star-systems.ts'
import { missingCatalogMeasurements } from './catalog-source.ts'

const systems = new Map(reviewedStarSystems.flatMap((system) => system.components.flatMap((component) =>
  [component.starId, ...component.alternateStarIds ?? []].map((id) => [id, system] as const))))

/** Close catalog membership over explicit stellar systems, without magnitude,
 * distance, spectral-class or luminosity cuts on their individual companions.
 * Keep selection IDs stable, including direct selection of a B/C component.
 */
export function completeCompanionRecords(stars: readonly Star[], records: ReadonlyMap<string, Star>): Star[] {
  const present = new Set(stars.map((star) => starComponentIdentity(star.id)?.canonicalStarId ?? star.id))
  const result = stars.map((star) => {
    const canonicalId = starComponentIdentity(star.id)?.canonicalStarId
    const reviewed = canonicalId ? records.get(canonicalId) : undefined
    if (!reviewed) return star
    // Exact-identity observations of this component survive; reviewed component values win.
    const component = star.stellar_observations
      ? { ...reviewed, stellar_observations: { ...star.stellar_observations, ...reviewed.stellar_observations } } : reviewed
    const catalogSources = [...component.catalog_sources ?? [], ...star.catalog_sources ?? []]
      .filter((source, index, sources) => sources.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(source)) === index)
    if (missingCatalogMeasurements(star, { ...component, catalog_sources: catalogSources }).length) {
      const { catalog_sources: _sources, unresolved_photometry: _photometry, ...record } = star
      catalogSources.push({ catalog_id: 'input', record,
        scope: `Original ${star.name} input source; component contributions are not separated here. Retained source measurements, not individual component measurements.` })
    }
    return {
      ...component,
      id: star.id,
      ...(catalogSources.length ? { catalog_sources: catalogSources } : {}),
      ...combinedDesignations(component, star.name, star, component.name),
    }
  })
  for (const star of stars) {
    const system = systems.get(star.id)
    if (!system) continue
    for (const { starId, alternateStarIds = [] } of system.components) {
      if (present.has(starId)) continue
      // A catalog may carry the component under another of its IDs.
      const companion = [starId, ...alternateStarIds].map((id) => records.get(id)).find((record) => record)
      if (!companion) throw new Error(`Missing reviewed stellar component: ${starId}`)
      result.push(companion.designations === undefined && companion.catalog_detail_key ? companion
        : { ...companion, designations: uniqueDesignations(companion.designations ?? [], companion.name) })
      present.add(starId)
    }
  }
  return result
}
