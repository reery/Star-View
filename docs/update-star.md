# Updating one star or system

## Terminal workflow

Run a comparison first.

    python3 scripts/lookup-star.py "UPM J0838-2843"

The default run only prints results. It compares current Star View values with source measurements, lists conflicts and recommends next steps. A dash means no matching value was returned. Use `--raw` to include the full source records, including nearby stars and candidate matches. A Gaia DR4 candidate has the same source number as DR3 but lacks a confirmed DR4 designation.

The source list shows each attempted mirror and elapsed time. The script tries SIMBAD TAP at Harvard and IDIA, then their Sesame name resolvers, then an exact local match. Sesame supplies basic measurements and aliases only. Its response cannot authorize an update.

ESA is the primary Gaia source. If the DR3 search fails, the script can check a single exact DR3 identifier through VizieR. Kervella and Washington Double Star (WDS) queries also use Harvard VizieR with IDIA as backup. A valid empty result ends that query. The comparison uses Kervella mass and radius only when the row's own EDR3 identifier matches the target's unique DR3 identifier. WDS observations describe pairs. Inspect the returned rows with `--raw` to check component labels.

For unresolved systems, check the component labels. UPM J0838-2843 has separate model masses for A and B. A spectrum of their combined light cannot supply a temperature for either member.

When the report offers an update, rerun the command it prints with `--apply`. The script repeats the lookup and checks the new results. Automatic additions are limited to blank spectral type, temperature and [Fe/H] fields supported by cited SIMBAD observations of an exact system member with a matching Gaia DR3 identity. Other measurements need the manual review below.

The update saves a source snapshot in `catalog-work/star-systems/literature-components/` and adds its checksum and adopted fields to `reviewed-companion-literature.json`. It stages regeneration and preservation checks in a temporary directory, using the project's Python environment and installed npm dependencies. If validation fails, inspect the reported log and correct the problem before retrying. On success, review the changed files with `git diff` and reload the app.

## Manual review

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
