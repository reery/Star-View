// Links the mentions of objects, constellations, glossary terms and Explore lists in Info articles when they are generated,
// so the app needs no index of names. src/info-links.ts renders the links.
import { linkGlossaryTerms } from '../src/glossary-index.ts'
import { INFO_LINK, infoLink } from '../src/info-links.ts'

export interface LinkableObject {
  catalog: string
  id: string
  name: string
  designations?: readonly string[]
  /** A star from a catalog, rather than a nebula, cluster, galaxy or remnant of an overlay. */
  star?: boolean
}
/** What an article is about: its name, or its constellation's, and the objects that show it. */
export interface ArticleSubject { name: string; ids: readonly string[] }

// Catalog numbers are unmistakable in running text; other designations, such as "Lagoon" or the spectral type M4, are not.
const CATALOG_NUMBER = /^(?:Messier|M(?= ?\d\d)|NGC|IC|Barnard|LDN|Sh 2-|SN|RCW|Caldwell|HD|GJ|Gliese) ?\d+[A-Za-z]?$/
const BAYER_NAME = /^(?:Alpha|Beta|Gamma|Delta|Epsilon|Zeta|Eta|Theta|Iota|Kappa|Lambda|Mu|Nu|Xi|Omicron|Pi|Rho|Sigma|Tau|Upsilon|Phi|Chi|Psi|Omega)[¹²³]? \p{Lu}\p{Ll}{3,}(?: \p{Lu}\p{Ll}{3,})?$/u
// Names that mostly mean something else in an article: a myth, a person, a word or another object.
const UNLINKED_NAMES = new Set(['Sun', 'The Sun', 'Morla', 'Formosa', 'Solitaire', 'Copernicus', 'Cervantes', 'Anser', 'Felis', 'Sham', 'Rana', 'Chow', 'Kang', 'Zhang', 'Lich'])
// Other names the articles use for an object.
const OTHER_NAMES: Readonly<Record<string, readonly string[]>> = {
  'sn-1987a': ['Supernova 1987A', 'supernova 1987A'], 'beehive-cluster': ['Praesepe'], 'tarantula-nebula': ['30 Doradus'],
  'tychos-supernova-remnant': ['Tycho’s Star'], 'pa-30': ['supernova of 1181'],
}

const PASSING = /(?:will pass|passed)(?= (?:only |within |about |roughly )*[\d.]+ light-years (?:of|from) the Sun)/

/** Explore lists, tools and bands by the phrase that refers to them; `listed` ones only link in the article of a listed object. */
const EXPLORE_PHRASES: readonly { tool: string; phrase: RegExp; listed?: true }[] = [
  { tool: 'list:brightest', phrase: /(?:\p{L}+-)?brightest star(?= in (?:the|Earth’s) (?:night )?sky| of the night)/u, listed: true },
  { tool: 'list:largest', phrase: /largest (?:known stars?|stars? known)(?! outside)/u },
  { tool: 'list:hottest', phrase: /hottest (?:known stars?|stars? known)/u },
  { tool: 'list:proper-motion', phrase: /(?:\p{L}+-)?(?:highest|fastest) (?:proper motion|motion across the sky)/u, listed: true },
  { tool: 'list:encounters', phrase: PASSING, listed: true },
  // The motion clock runs 500,000 years either way.
  { tool: 'motion', phrase: new RegExp(`(?<=\\b[1-4]?\\d?\\d,\\d{3} years[^.]*)${PASSING.source}|${PASSING.source}(?=(?:[^.]|\\.\\d)*\\b[1-4]?\\d?\\d,\\d{3} years)`) },
  { tool: 'list:supernova', phrase: /(?:explode|end) as a supernova/u, listed: true },
  { tool: 'list:fastest-pulsars', phrase: /fastest-spinning pulsars?/u },
  { tool: 'list:pioneer-plaque', phrase: /plaques(?= of Pioneer 10)/u },
  { tool: 'band:x-ray', phrase: /brightest X-ray (?:point )?sources?(?= in the sky)/u },
  { tool: 'band:radio', phrase: /brightest radio sources?(?= in the sky)/u },
]

// Everyday words of these articles, the colors the object type card explains, and terms that link to an object instead.
const UNLINKED_TERMS = ['lightyear', 'constellation', 'star-cluster', 'spectrum', 'star-o', 'star-b', 'star-a', 'star-f', 'star-g', 'milky-way', 'local-bubble']
// Part of a proper name, such as "Event Horizon Telescope" or "Rosette Molecular Cloud".
const properName = (term: string, after: string) => /^\p{Lu}\p{Ll}+ \p{Lu}/u.test(term) || /^\p{Lu}\p{Ll}+$/u.test(term) && /^ \p{Lu}/u.test(after)

const CONSTELLATION_CONTEXT = /\b(?:in|of|and|from|into|between|across|near|constellations?)(?: the)? (?:constellations? )?$/

const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** `lists` holds the object IDs of each top list. An object listed earlier keeps a name that a later one shares. */
export function infoLinker(objects: readonly LinkableObject[], constellations: readonly string[], lists: ReadonlyMap<string, ReadonlySet<string>>) {
  const targets = new Map<string, LinkableObject>()
  const add = (name: string, object: LinkableObject) => {
    for (const typeset of new Set([name.replace(/'/g, '’'), name.replace(/^GJ (?=\d)/, 'Gliese ')])) {
      if (!targets.has(typeset) && !UNLINKED_NAMES.has(typeset)) targets.set(typeset, object)
    }
  }
  for (const object of objects) add(object.name, object)
  for (const object of objects) [...object.designations?.filter((name) => CATALOG_NUMBER.test(name) || BAYER_NAME.test(name)) ?? [], ...OTHER_NAMES[object.id] ?? []].forEach((name) => add(name, object))
  const constellationNames = new Set(constellations)
  const names = [...targets.keys(), ...constellations].sort((first, second) => second.length - first.length).map(escape)
  // A capital or number right after a name belongs to a longer name, such as "Vega X-1" or "Orion OB1".
  const mention = new RegExp(`(?<![\\p{L}\\p{N}-])(?:${names.join('|')})(?![\\p{L}\\p{N}-]|[ –](?:\\p{Lu}|\\p{N}))`, 'gu')

  /** Links the first mention of each target across an article's paragraphs; links already in the text stay. */
  return (paragraphs: readonly string[], subject: ArticleSubject): string[] => {
    const seen = new Set(paragraphs.flatMap((paragraph) => [...paragraph.matchAll(/\]\(([^)]+)\)/g)].map(([, reference]) => reference!)))
    const seenTerms = new Set(UNLINKED_TERMS)
    const once = (reference: string, text: string) => {
      if (seen.has(reference)) return text
      seen.add(reference)
      return infoLink(text, reference)
    }
    // Each pass only reads text that no earlier link covers.
    const unlinked = (text: string, replace: (part: string) => string) => text.split(INFO_LINK).map((part, index) => index % 2 ? part : replace(part)).join('')
    const linkMention = (name: string, before: string, after: string) => {
      const object = targets.get(name)
      // "The" turns a star's name into something else, such as the Peacock or the Castor stream, and "variables" into a class.
      if (object?.star && (!name.includes(' ') && /\b[Tt]he $/.test(before) || /^ (?:variable|star|pulsation)s?\b/.test(after))) return name
      // A system's article links its components by their own names, but not itself.
      if (object) return subject.ids.includes(object.id) && (subject.ids.length === 1 || name === subject.name || name !== object.name) ? name : once(`object:${object.catalog}/${object.id}`, name)
      // Elsewhere a constellation's name mostly means its myth, a spiral arm or a cloud.
      return constellationNames.has(name) && name !== subject.name && CONSTELLATION_CONTEXT.test(before) && !/^ (?:spiral )?(?:arm|cloud|stream)/.test(after) ? once(`constellation:${name}`, name) : name
    }
    return paragraphs.map((paragraph) => {
      let text = paragraph
      for (const { tool, phrase, listed } of EXPLORE_PHRASES) {
        if (listed && !subject.ids.some((id) => lists.get(tool.slice(5))?.has(id))) continue
        text = unlinked(text, (part) => part.replace(phrase, (match) => once(tool, match)))
      }
      text = unlinked(text, (part) => part.replace(mention, (name, offset: number) => linkMention(name, part.slice(0, offset), part.slice(offset + name.length))))
      return unlinked(text, (part) => linkGlossaryTerms(part, seenTerms).map((piece, index, pieces) => {
        if (typeof piece === 'string') return piece
        // “Event Horizon” may itself already be a glossary match in the preceding pieces.
        if (piece.text === 'Telescope' && /\p{Lu}\p{Ll}+ Telescope\b/u.test(part)) return piece.text
        const after = pieces[index + 1]
        return properName(piece.text, typeof after === 'string' ? after : '') ? piece.text : infoLink(piece.text, `term:${piece.id}`)
      }).join(''))
    })
  }
}
