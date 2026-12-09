# Writing Info articles

Read this before adding or editing Info text for a star, system or other object (`src/data/star-info.json`, `nearest-100-info.json`, `constellation-star-info.json`, `nebula-info.json`, `galaxy-info.json`, `dark-cloud-info.json`). The Info tab is where a reader learns why an object is worth their attention. Write for a curious reader without astronomy training.

## What an article must do

1. **Lead with what makes the object special.** The introduction says what the object is, how far away it is, in which constellation, and the single most remarkable fact: the coldest known brown dwarf, the closest system found since 1916, the brightest red dwarf in the northern sky. Do not bury the best fact in the last section.
2. **Give a few important details.** Use concrete numbers that a reader can picture: “a quarter of a degree in a human lifetime, about half the full Moon”, “ten times as bright as the full Moon if it replaced the Sun”, “less than a tenth of Mercury’s distance”. Choose numbers that tell a story; the Specs tab already lists the measurements.
3. **Tell the stories.** Discovery, famous mistakes, cultural history, records, future encounters, missions, appearances in fiction: these are what make a reader want to keep going.
4. **Scale the length to the material.** There is no fixed number of sections or words. A well-studied system such as Alpha Centauri or Sirius can have five or six sections; a star with little known about it gets an introduction and one or two short sections. Never add a section only to fill space.

## Structure

- `introduction` starts with a lowercase verb, because the name is rendered in front of it: `"is the brightest star in Earth’s night sky…"`. Two or three sentences.
- Each section has a short title that works as a hook (“The sky’s fastest-moving star”, “Planets that were not there”, “A red Sirius?”). Avoid generic titles such as “Activity matters”, “Rotation and companions” or “Discovery and motion”.
- One section covers one theme, usually 40–90 words in a single paragraph. Order the sections from the most striking to the least.
- Multiple systems share one article. Key it by the reviewed system ID from `stellar-system-identities.json`, not by a component ID, so that A, B and every other component show the same Info. Name the components clearly (A, B, C) and explain how they relate to each other. A component with a story of its own, such as a star orbiting a black hole (S2 around Sagittarius A*), can have its own article keyed by its star ID; it takes precedence over the system article, which the other components keep.
- If the same single star appears in another catalog under a different ID, add that exact ID to the article’s `aliases` list instead of writing a second article. Link only by an exact shared identifier, such as a HIP number, never by name or position.

## Links

Objects and terms mentioned in an article can link throughout the app: to other stars, nebulae, clusters and galaxies, planets and moons, constellations, glossary terms, and Explore top lists, tools and wavelength bands. Write with that in mind. When a story involves another object the app has, name it, so the reader can go there next: the supernova that left a remnant, the nebula inside a galaxy, the star that lights a cloud. Mention only what belongs to the story; never add a name just to get a link.

`npm run catalog:generate` links object and constellation articles by itself, so write plain text:

- The first mention of an object links to it, by its catalog name, its article’s name or an exact designation such as Beta Centauri, M42 or HD 93129. So do constellations after a word such as “in” or “near”, and glossary terms.
- Phrases link to Explore: “sixth-brightest star in the night sky” opens that top list when the object is on it, “one of the largest stars known” and “brightest X-ray sources in the sky” open theirs, and “will pass within 17 light-years of the Sun” opens Closest stellar encounters or Stellar motion.
- Name an object instead of describing it: “Supernova 1987A exploded here” links, “a supernova exploded here in 1987” does not. Constellation articles can link such words themselves with `[supernova](id:sn-1987a)` or `[Rigel](hip:24436)`.
- Planet and small-body articles (`src/planet-info.ts`, `src/small-body-info.ts`) are not generated, so write their links into the text: `[Neptune](planet:neptune)`, `[Triton](moon:neptune/triton)` or `[ecliptic](term:ecliptic)`, on the first mention only. Planets and moons link only from these articles so far. `src/info-links.test.ts` checks that every target exists.
- The names, phrases and exceptions are in `scripts/info-links.ts`. Add a name there when an article uses one the catalogs lack, or when a word links that should not.

## Sources

- Every fact must be supported by the section’s source. A section without its own `source` falls back to the article’s Wikipedia page, so facts from any other page need an explicit section `source`. Each section has exactly one source, so group facts by source when planning sections.
- Use Wikipedia for established background. Link papers, NASA, ESA or ESO directly for recent or contested findings.
- Comparisons derived from catalog values (for example “only Sirius A and Alpha Centauri A give off more light within 11 light-years”) are fine when they hold in the shipped catalogs.
- Verify every number before writing it. When sources disagree, prefer the primary source or use a rounded value that covers both.
- Use absolute dates (“in 2025”, “September 2026”), never “recently”.

## Do not write

- **Stock absence lines** such as “No confirmed planets are reported in the sources reviewed for this article.” Leave out what is not known. Mention an absence only when it is a story in itself, such as a famous planet claim that was refuted.
- **Process or editorial language:** “in the sources reviewed”, “should be described as”, “should not be treated as”, “these are projections, not a fixed timetable”. Write about the object, not about how the article was written.
- **Stacked caveats.** Qualify an uncertain claim once, in plain words (“still a candidate”, “disputed”, “unconfirmed”), and move on. Do not repeat general method caveats such as “Doppler measurements give minimum masses” in every article.
- **Redundant judgements** such as “small for its class” (see `AGENTS.md`).
- **Speculation without a source**, such as “Could planets fit here?” sections.

## Style

- Plain, vivid English. Short sentences. Active voice.
- Typography: curly apostrophes and quotes (’ “ ”), en dashes for ranges (3–4), the minus sign for negative values (−1.46), °C and K with a space.
- Use the object names that appear in the catalog, and mention other common designations once in the introduction.
- Do not mention images unless a caption is not enough to prevent a misunderstanding, for example that an image is an artist’s concept.

## Checklist before committing

- Introduction answers: what, where, and why it matters.
- Every section title is a hook, and every section is supported by its source.
- No stock lines, editorial instructions or repeated caveats.
- Related objects and terms the app has are named, so they link.
- The length matches how much there is to tell.
- `reviewedAt` is updated when an article file’s content is reviewed.
- Run `npm run catalog:generate` and the focused tests in `src/star-info.test.ts`.
- Keep data-provenance sections that document catalog values (adopted or alternative measurements, model estimates with their assumptions) unchanged unless the catalog data changes; tests check some of their wording.

## Glossary articles

Glossary text lives in `src/glossary-index.ts` (the one-line summary) and `src/glossary-articles-*.ts` (everything else, one file per group). Write for someone who has never heard the term, while leaving something for a keen hobbyist. The style rules above apply; these differ because a term is an idea, not an object.

- `summary` is one plain sentence defining the term. It appears first in the article and is what search reads, so avoid jargon and do not start with a lowercase verb.
- `details` gives a picture or comparison that makes the idea click. Short terms can stop here. Do not pad.
- `sections` tell the stories, or explain how something works, for terms that deserve it: one theme each, with a hook for a title. A section whose facts come from another page needs its own `source`.
- `deeper` is the one collapsed part: notation, formulas, exact values and caveats for hobbyists. Everything needed to understand the term must be above it.
- `figure` adds a picture, and each section can have its own. Add a schematic when a drawing explains a mechanism better than words, and describe it in `alt`. Schematics are listed in `src/assets/glossary/README.md`.
- `interactive` adds a diagram when playing with a value teaches what text cannot. Keep it to a few controls, say in its note whether values are simplified, and start it on a meaningful default, such as the Sun. Diagrams never animate until the reader presses play.
- `related` lists three to five terms worth reading next. Mentions of other terms in the text link themselves.
- Keep every fact supported by the cited sources, and check each number against them before committing. When a fact comes from another page, such as a specific star’s, add that page to `also` (or give a section its own `source`). `reference` can add a page beside the main source, such as a class definition.
