import { renderObjectInfoContent, type InfoImage, type InfoInline, type InfoSource, type ObjectInfo } from './object-info-content'
import { starInfoArticleId } from './star-info-availability'
import { loadDataShardEntry } from './data-shards'
import sun from './assets/stars/sun.jpg'
import alphaCentauri from './assets/stars/alpha-centauri.jpg'
import luhman from './assets/stars/luhman-16.jpg'
import wise from './assets/stars/wise-0855.jpg'
import wolf from './assets/stars/wolf-359.jpg'
import sirius from './assets/object-types/white_star.jpg'
import epsilonEridani from './assets/stars/epsilon-eridani.jpg'
import ross128 from './assets/stars/ross-128.jpg'

const ccBy = { title: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }
const ccBySa = { title: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' }
const images: Readonly<Record<string, InfoImage>> = {
  sun: {
    src: sun, width: 760, height: 760,
    alt: 'A golden-colored ultraviolet mosaic of the Sun’s corona, with bright magnetic loops and dark filaments.',
    caption: 'ESA & NASA/Solar Orbiter/EUI Team, E. Kraaikamp (ROB) · ultraviolet mosaic · March 9, 2025',
    credit: 'ESA & NASA/Solar Orbiter/EUI Team, E. Kraaikamp (ROB). Mosaic of 200 images at 17.4 nm, March 9, 2025. False color; not a visible-light photograph. Resized to 760 × 760 for this card; full frame and colors retained.',
    source: { title: 'ESA: Solar Orbiter’s widest high-resolution view of the Sun', url: 'https://www.esa.int/ESA_Multimedia/Images/2025/04/Solar_Orbiter_s_widest_high-res_view_of_the_Sun' },
    license: { title: 'CC BY-SA 3.0 IGO', url: 'https://creativecommons.org/licenses/by-sa/3.0/igo/' },
  },
  'alpha-centauri': {
    src: alphaCentauri, width: 1080, height: 1096,
    alt: 'A wide star field with brilliant Alpha Centauri and faint Proxima circled below it; Beta Centauri is at right.',
    caption: 'Digitized Sky Survey 2 · Acknowledgement: Davide De Martin/ Mahdi Zamani · released 2016',
    credit: 'Digitized Sky Survey 2. Acknowledgement: Davide De Martin/ Mahdi Zamani. Archival survey composite, released August 24, 2016. Alpha Centauri A and B are blended; Proxima is circled. ESO screensize download, unmodified.',
    source: { title: 'ESO: The sky around Alpha Centauri and Proxima Centauri', url: 'https://www.eso.org/public/images/eso1629i/' }, license: ccBy,
  },
  'luhman-16': {
    src: luhman, width: 956, height: 956,
    alt: 'Two orange-red points of light resolve the brown dwarfs Luhman 16 A and B in a VLT/MUSE image.',
    caption: 'ESO VLT MUSE; Melina Thévenot · visible-light composite · reprocessed 2026',
    credit: 'ESO VLT MUSE; Melina Thévenot. Published May 25, 2026, reprocessing an archival MUSE spectral cube. Multiple visible spectral bands combined, with a brightness correction in the upper quarter by the author. Downloaded unmodified; publication date is not an observation date.',
    source: { title: 'Wikimedia Commons: Luhman 16 in visible light, ESO VLT MUSE', url: 'https://commons.wikimedia.org/wiki/File:Luhman_16_in_visible_light_ESO_VLT_MUSE.jpg' }, license: ccBySa,
  },
  'wise-0855-0714': {
    src: wise, width: 760, height: 496,
    alt: 'WISE 0855 is the orange point with diffraction spikes near the center of a Webb infrared image, observed April 27, 2023.',
    caption: 'NASA/ESA/CSA JWST NIRCam; Alves de Oliveira et al. · Melina Thévenot · April 27, 2023',
    credit: 'NASA/ESA/CSA JWST NIRCam; Alves de Oliveira et al. Image processing: Melina Thévenot; GIF animation: 文爻林夕. Single April 27, 2023 frame extracted from the animation and resized to 760 × 496. F200W and F444W infrared observations, false color; no local recoloring. Animation published June 9, 2024.',
    source: { title: 'Wikimedia Commons: WISE 0855 NIRCam motion', url: 'https://commons.wikimedia.org/wiki/File:WISE_0855-0714_NIRCam_gif.gif' }, license: ccBySa,
  },
  'wolf-359': {
    src: wolf, width: 659, height: 494,
    alt: 'Wolf 359 is the small orange star just above the center of a telescope photograph of a scattered star field.',
    caption: 'Klaus Hohmann · Wolf 359 · March 21, 2009',
    credit: 'Klaus Hohmann. March 21, 2009. Telescope photograph, north up and east left; Wolf 359 is slightly above center. Public domain, downloaded unmodified. Its position relative to background stars changes with time.',
    source: { title: 'Wikimedia Commons: Wolf359.jpg by Klaus Hohmann', url: 'https://commons.wikimedia.org/wiki/File:Wolf359.jpg' },
  },
  sirius: {
    src: sirius, width: 1080, height: 1180,
    alt: 'Bright Sirius A with long diffraction spikes and its much fainter white dwarf companion Sirius B near the lower left.',
    caption: 'NASA, ESA, H. Bond (STScI), and M. Barstow (University of Leicester) · Hubble · 2003',
    credit: 'NASA, ESA, H. Bond (STScI), and M. Barstow (University of Leicester). Hubble image, October 15, 2003; released December 2005. Sirius B is the faint point at lower left. Diffraction spikes are telescope artifacts. Reuses the existing local Hubble image.',
    source: { title: 'ESA/Hubble: The Dog Star, Sirius A, and its tiny companion', url: 'https://esahubble.org/images/heic0516a/' },
  },
  'epsilon-eridani': {
    src: epsilonEridani, width: 800, height: 652,
    alt: 'An artist’s concept of a giant planet above a dusty disk around Epsilon Eridani.',
    caption: 'NASA, ESA, and A. Feild (STScI) · artist’s concept · 2006',
    credit: 'NASA, ESA, and A. Feild (STScI). October 2006. Artist’s concept, not a detected planet image or a current orbital solution. NASA’s 800 × 652 rendition, unmodified.',
    source: { title: 'NASA: Epsilon Eridani’s Tilt', url: 'https://science.nasa.gov/asset/hubble/epsilon-eridanis-tilt/' },
  },
  'ross-128': {
    src: ross128, width: 1080, height: 1027,
    alt: 'A wide telescope survey field centered on the red dwarf Ross 128 in Virgo.',
    caption: 'Digitized Sky Survey 2 · Acknowledgement: Davide De Martin · released 2017',
    credit: 'Digitized Sky Survey 2. Acknowledgement: Davide De Martin. Archival survey composite centered on Ross 128, released November 15, 2017. The planet is not resolved. ESO screensize download, unmodified.',
    source: { title: 'ESO: The sky around the red dwarf Ross 128', url: 'https://www.eso.org/public/images/eso1736b/' }, license: ccBy,
  },
}

// Nebula, galaxy, star-cluster and compact-object articles name their own image file, so the credits stay in the deferred article payloads.
const articleImages = import.meta.glob<string>(['./assets/nebulae/*.avif', './assets/galaxies/*.avif', './assets/star-clusters/*.avif', './assets/compact-objects/*.avif'], { query: '?url&no-inline', import: 'default', eager: true })

interface ArticlePayload {
  reviewedAt: string
  article: {
    name: string
    introduction: string
    wikipedia?: string
    // Set on an article written or reviewed after the rest of its file.
    reviewedAt?: string
    source?: InfoSource
    image?: Omit<InfoImage, 'src'> & { file: string }
    sections: { id: string; title: string; text: string; source?: InfoSource }[]
  }
}

function articleContent(id: string, dataset: ArticlePayload): ObjectInfo {
  const { article } = dataset
  const wikipedia = article.wikipedia
    ? { title: `Wikipedia: ${article.name} · reviewed ${article.reviewedAt ?? dataset.reviewedAt}`, url: article.wikipedia }
    : undefined
  const source = article.source
    ? { ...article.source, title: `${article.source.title} · reviewed ${article.reviewedAt ?? dataset.reviewedAt}` }
    : wikipedia
  const file = article.image?.file
  const image = article.image && { ...article.image, src: ['nebulae', 'galaxies', 'star-clusters', 'compact-objects'].map((folder) => articleImages[`./assets/${folder}/${file}`]).find(Boolean)! }
  return {
    image: images[id] ?? image,
    introduction: {
      label: article.name, text: article.introduction, source: wikipedia ?? source,
      citation: wikipedia && article.source ? source : undefined,
    },
    sections: article.sections.map((section) => ({
      id: section.id, title: section.title,
      source: section.source ?? source,
      paragraphs: [{ text: section.text }],
    })),
  }
}

const articles = new Map<string, ObjectInfo>()
const pending = new Map<string, Promise<void>>()

export function loadStarInfo(starId: string): Promise<void> {
  const id = starInfoArticleId(starId)
  if (!id) return Promise.resolve()
  let result = pending.get(id)
  if (!result) {
    result = loadDataShardEntry<ArticlePayload>('star-article', id).then((payload) => {
      if (!payload) throw new Error(`Missing star article: ${id}`)
      articles.set(id, articleContent(id, payload))
    }).catch((error: unknown) => { pending.delete(id); throw error })
    pending.set(id, result)
  }
  return result
}

/** Resolve explicit catalog identities so every component shares its system article. */
export function starInfoForId(starId: string): ObjectInfo | undefined {
  const id = starInfoArticleId(starId)
  return id ? articles.get(id) : undefined
}

export function renderStarInfo(container: HTMLElement, starId: string | null, inline?: InfoInline): boolean {
  return renderObjectInfoContent(container, starId ? starInfoForId(starId) : undefined, inline)
}
