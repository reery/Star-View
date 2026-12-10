# Updating one star or system

For requests such as "update star xyz". Aim for about ten minutes. One lookup, one decision per field, one regeneration.

1. **Look up.** `python3 scripts/lookup-star.py "ome Lup"` prints what the app ships, and what SIMBAD, Gaia DR3 and DR4, AMBRE, Kervella et al. 2022
   and the JMMC diameters say, in about a minute. Skip a source that does not answer.
   A companion can be missing from one Gaia release (Eta Cas B in DR4), so check both lists and the WDS identifier. Add at most one web search, for an orbit or a dedicated paper.
2. **Decide per field.** Leave a field blank when no source qualifies, and say so. Do not chase a value that would not change the result.
   - Distance: the cleanest parallax in the system (RUWE below 1.4). A bright star takes a bound companion’s. DR4 uses `parallax_corrected`.
   - Temperature and metallicity: a spectrum before a Gaia fit. For a Gaia fit, reject extinction above about 0.1 mag within 100 pc.
   - Luminosity and radius: scale a Gaia value with the distance (squared for luminosity). With temperature and one of the two, the other is derived.
   - Mass: measured, else a model mass shown greyed. Photometric FLAME masses of giants, and of dwarfs with BP−RP above 1.3, are not used.
   - Companion: similar parallax and proper motion, and a velocity difference below escape velocity (`dVtan` < `Vesc`).
3. **Write.** Notes describe the star and name no repository files. Omega Lupi (`omega-lupi`) is the worked example for each file.

   | Change | File |
   |---|---|
   | Values of a system member | `catalog-work/star-systems/reviewed-companion-literature.json` (`replaces` to overwrite) |
   | New companion | `catalog-work/star-systems/catalog-companions-reviewed.json`, plus shared motion in `reviewed-constellation-motion.json` and its two counts in `src/constellation-data.test.ts` |
   | Distance of a naked-eye or Western star | `catalog-work/landmark-stars/distance-overrides.csv` and its hash in `source-manifest.json`; then `author-landmark-stars.py --write` and `author-naked-eye-stars.py` |
   | Info article, if it states a changed number | `src/data/constellation-star-info.json`, keyed by the system ID |

   Each entry carries its own source and section. A separate evidence file and a section in `catalog-sourcing.md` are only for disputed values.
4. **Build and check once.** `npm run catalog:regenerate` (includes validation and preservation), then
   `npx vitest run src/constellation-data.test.ts src/star-info.test.ts src/stellar-companions.test.ts`. No browser check for data-only changes.
5. **Report briefly:** the new values with their sources, what stayed blank, and anything doubtful.
