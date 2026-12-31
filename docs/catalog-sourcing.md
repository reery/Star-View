# Offline Catalog Sourcing

## Gaia DR4 bulk refresh (2026-12-22)

9,050 parallaxes, 8,230 proper motions and 4,599 radial velocities of 9,887 stars now come from Gaia DR4. They cover the nearest-1000, nearest-5000, naked-eye and Western catalogs;
nearest-100 stars that appear there changed too. `gaia-dr4/bulk-refresh.py` compares every star with DR4 (report `bulk-refresh-20261222.json`), and `--adopt`
writes `adopted-bulk-20261222.csv` with the new and the replaced values. `adopt_bulk` in `scripts/catalog_sources/gaia_dr4.py` applies it after all reviewed values.

- **Adopted.** A clean DR4 solution (RUWE below 1.4 or a significant orbit solution, signal-to-noise of at least 5) that is more precise than the current value. Parallaxes
  are corrected by `tentative_parallax_bias` and may move the shown distance by at most 5%; proper motions may change by at most 1 mas/yr. Parallax errors
  shrink to a median third and distances move by a median 0.2%.
- **Differences over 3 sigma** within those limits are adopted too: the formal errors of both releases are too small, and the values barely differ.
- **What follows.** The star moves along its direction; velocity and absolute magnitude follow. Bailer-Jones distances of these stars become the inverse
  DR4 parallax. Luminosity, radius, mass and age stay, as in the earlier adoptions below 5%.
- **Reviewed values stay.** Held are literature bundles, group and reviewed distances, members of a reviewed common motion (Fomalhaut B and C), stars
  an earlier DR4 review held, and the hand-authored distant stars. The reasons and star IDs are in `adopted-bulk-20261222.json`.
- **System distances.** Bulk parallaxes rank as clean Gaia values, below reviewed distances.
- **Radial velocities (4,599).** Stars up to 6,500 K: 4,505 replace a value they agree with within 3 sigma, and 94 fill a blank with an error of at most 2 km/s. Both criteria of
  2026-12-05 apply: a renormalised goodness of fit below 4, when given (287 fail), and no companion within 1.8″ less than 3 mag fainter (119 fail). Hotter stars keep their values,
  because DR4 and DR3 scatter by 2.8 km/s for them.
- **Larger distance changes: 452 adopted, 111 held.** 563 parallaxes would move the shown distance by over 5%. `bulk-refresh.py --review-large-changes` writes a verdict for each to
  `large-changes-20261222.json`: 452 adopted (150 orbit or acceleration solutions, 87 where DR3 was disturbed, 210 clean in both releases, 5 without a DR3 fit quality) and 111 held
  (32 contradict Hipparcos and move away from it, 29 large stars whose photocentre moves, 20 yellow supergiants, 12 reviewed, 8 where two clean releases disagree, 9 held earlier or hand-authored, and Menkib).
  Hipparcos is too imprecise to decide most cases: before any hold, DR4 is closer to it than the current value for 291 of 526 stars.
  - **How.** `adopted-parallaxes-20261222.json` (446 stars) uses the path of the earlier reviewed parallaxes, so the distance enters before the physical values. Six nearby
    stars join `adopted-distances-20261216.json`, which recalculates their Mann masses and radii.
  - **Physical values.** Luminosity scales with the distance squared and a radius from it or from an angular diameter with the distance. Gaia DR3 FLAME luminosity and radius are rescaled from
    their own parallax; FLAME mass and age are withheld. Literature masses, ages and 1999A&A...352..555A radii rest on a Hipparcos distance: they stay where it lies within 10% of the
    new one and are withheld otherwise. Withheld values stay in provenance with the reason. CD-32 11389 leaves the range of the Mann radius relation and has no radius or luminosity.
  - **Components.** ORB6 components with a SIMBAD row of their own now take the adopted DR4 parallax too (13 stars, such as Tau Scl A).
  - **Menkib (Xi Persei) held.** DR4 gives 3.066 ± 0.100 mas (326 pc) with RUWE 1.25, but its fit is poor (goodness of fit 7.5, excess noise 0.59 mas) and it is 2.2σ from DR3
    (2.446 ± 0.262 mas, RUWE 2.24). At 326 pc the CHARA diameter of 0.218 ± 0.016 mas (Gordon et al. 2018) gives 7.6 R☉ and 87,000 L☉, too small and faint for an O7.5 giant.
    Interstellar Ca II gives 486 ± 57 pc (Megier et al. 2009). The star keeps the Bailer-Jones distance of 418 (+58, −39) pc, which gives 9.8 R☉ and 143,000 L☉. The California Nebula,
    which it lights, takes the same distance instead of the inverse parallax. Dust does not decide it: the densest layer towards the nebula lies at 440–460 pc, a thinner one at
    280–320 pc (Edenhofer et al. 2024). Extinctions of Gaia DR3 stars behind the nebula rise most at about 435 pc.
  - **Nebulae that follow their star.** vdB 49 (Omega Ori, 426.5 pc), Sh 2-126 (10 Lac, 498.2), Toby Jug (V341 Car, 418.7), vdB 134 (Omega-1 Cyg, 380.8), vdB 26 (HD 26676, 155.6) and
    IC 4605 (22 Sco, 133.3) take the DR4 parallax adopted for the star. Five fits are clean (RUWE 0.97–1.06); HD 26676 has an orbit solution at 17σ. Rows not listed in
    `nebulae/additions.json` (vdB 26, IC 4605) were rescaled in `overlays/nebulae/objects.json`, position and size alike.
    A second pass moved IC 4604 (Rho Oph A, 139.6 pc), vdB 101 (HD 146834, 127.9), vdB 109 (24 Sco, 120.7), IC 1287 (HD 170740, 231.0) and IC 4591 (c2 Sco, 145.7) to the DR4 parallax of the star,
    and vdB 7 (RZ Cas, 65.18), vdB 9 (SU Cas, 453.54) and vdB 127 (Delta Sge, 169.27) from the inverse EDR3 parallax to its Bailer-Jones distance. The dust towards vdB 101 and vdB 109 lies
    at 140–160 pc (Edenhofer et al. 2024), behind both stars, so these two may be chance alignments. On 2026-12-23
    the Blue Horsehead Nebula (IC 4592) followed Nu Sco A from its Hipparcos distance (145.35 ± 16.06 pc) to the DR4 one (144.03 ± 2.26 pc).

## Blank physical fields from Gaia DR4 (2026-12-22)

`bulk-refresh.py --fetch-physical` fills blank fields of single stars from the DR4 tables `ap_xp` and `ap_rvs`, and `fill_physical` in `scripts/catalog_sources/gaia_dr4.py`
applies `gaia-dr4/adopted-physical-20261222.json`: 95 temperatures, 73 luminosities, 66 radii and 38 [Fe/H] of 174 stars. A value never replaces another. Where two of
temperature, luminosity and radius are then known, the third is derived.

- **Rules.** Those of the component fill (2026-12-10): the temperature must fit the colour and the spectral type, luminosity and radius need agreeing DR4 temperatures (or a star hotter than
  G2 by colour), RUWE up to 1.4 and a distance within 5%, and [Fe/H] needs clean GSP-Spec flags.
- **Neighbours.** With a star less than 2.5 mag fainter within 3.5″, only a temperature on which both DR4 methods agree is used (8 values dropped).
- **Left blank.** 237 components of multiple stars, which the component fill already judged; unresolved binaries; hand-authored distant stars; [Fe/H] of M stars; values withheld on purpose.
- **Accuracy against known values of other catalog stars** (1.48 × the median deviation): temperature 2–4%, luminosity 5–11%, radius 6–8%, [Fe/H] 0.08–0.12 dex for F, G and K stars. M-star luminosities run 12% low
  and radii 9% low.
- **Retired RAVE temperatures.** 11 of the blanks were failed RAVE fits retired earlier; the DR4 values are independent of them.

## Component fill uses the spectroscopy consensus (2026-12-22)

The component fill took a plain median of SIMBAD's spectroscopic measurements. It now drops papers whose temperature contradicts the star's class by more than
20 percent and applies `consistent_spectroscopy`, as the catalogs do.

- **Wrong star:** Izar B (A0V) had [Fe/H] +0.05 from a 4,826 K fit, and Tyl B (F5III) −0.32 from a 4,966 K fit. Both are withdrawn.
- **Failed fits:** TX PsA (M5IVe) changes from 3,648 to 3,030 K without two RAVE solutions of 4,266 K.
- **Contradictory papers:** BD-18 3019, HD 153557B, Ross 733 and CD-33 13497 lose their averaged [Fe/H].
- **Small changes:** PM J06353-5737 [Fe/H] −0.13 → +0.01, Porrima A 6,941 → 6,922 K and −0.08 → −0.07, Delta Boo A −0.39 → −0.385.

## Gaia GSP-Phot metallicities withdrawn (2026-12-21)

Gaia DR3 GSP-Phot [M/H] is now used only for K stars, in every catalog (`gsp_phot_metallicity_rejected` in `scripts/catalog_sources/adapters.py`). O and B0–B4 stars of the bright catalogs had already lost it on 2026-12-19.

- **Evidence.** GSP-Phot minus spectroscopy of the same catalog stars, median ± robust scatter in dex:

  | Class | Difference | Stars |
  |---|---|---|
  | M | −0.61 ± 0.36 | 646 |
  | A | −0.59 ± 0.72 | 23 |
  | B5–B9 | −0.18 ± 1.21 | 12 |
  | F | −0.41 ± 0.19 | 64 |
  | G | −0.32 ± 0.19 | 132 |
  | K (kept) | −0.07 ± 0.28 | 326 |

  F and G were compared in the nearest-5000 catalog only.
- **Stars without a spectral class.** Of 308 nearby ones, 289 have the BP−RP of an M dwarf (1.84 or redder), 14 more its temperature
  (2,809–3,671 K), 4 are late K and 84 Cet A is an F star. In the same colour ranges GSP-Phot misses spectroscopy by more than 0.3 dex for
  35 to 92 percent of the stars, so a missing class rejects the value too.

- **Effect of the B, A and M rule.** 510 catalog stars and 23 companions that exist only in the companion pool lose the value. A literature [Fe/H] takes over for 24 of the nearest stars, which the Gaia value had been blocking: Barnard's Star −0.91 → −0.34, GX And −1.44 → −0.39.
- **Effect of the wider rule.** 324 catalog stars change: the 308 without a class and 16 F and G stars, such as 212 Pup (−0.83) and HD 144415 (−1.12).
  Only 188 Pup has a replacement, Gaia's spectroscopic +0.12. In the companion pool 99 components change, among them Epsilon Vol B (−1.37 at 10,444 K).
  UPM J0901-6526 has its own ledger entry, because its wrong K5 class is withheld after the rule runs.
- **Masses that became available.** The rejected values had blocked published masses that assume near-solar metallicity (1999A&A...352..555A):
  I Car 1.40, 212 Pup 1.28, Kappa Tuc 1.56 and HD 190422 0.99 M☉.
- **Kept.** GSP-Spec [M/H] from Gaia's own spectra, and GSP-Phot values of K stars.
- **FLAME unchanged.** The raw GSP-Phot value still decides whether a FLAME mass or age is usable, so no FLAME mass, age, radius or luminosity changed.

## Plausibility audit fixes (2026-12-19)

`npm run catalog:plausibility` flagged 550 objects. The largest errors came from three sources:

- **RAVE solutions outside its range.** RAVE DR4 (2013AJ....146..134K) and DR6 (2020AJ....160...83S) often stop on a model-grid node. A Teff that is a multiple of 50 K occurs in 307 of 1068 frozen DR6 and 198 of 352 DR4 solutions, against 2% by chance, usually with log g on a 0.5 node as well. Typical values are 3200 K with log g 1.0 for M dwarfs, 4500 K for M dwarfs and 8000 K for B stars. DR4 and DR6 often repeat the same failed fit, which looked like two agreeing papers. The grid ends near 8000 K, and RAVE's B-star fits that are not on a node still run a median 39 percent cool. For M dwarfs, 355 of 678 solutions sit on a node and the rest run hot, giving luminosities up to nine times what the absolute magnitude allows. Spectroscopy selection (`rave_failed` in `scripts/catalog_sources/enrichment.py`) now withholds RAVE grid-node solutions and every RAVE solution for O, B and M-dwarf stars and for stars without a spectral type. Examples: HD 171961 (B8III) changes from 8000 to 12,257 K. HD 4391D loses log g 1.0, and UPM J0409-4435 and UCAC4 329-061734 lose 4500 K. Their temperatures are now blank or come from other papers and the Pecaut-Mamajek sequence.
- **Failed model fits in every catalog.** A McDonald et al. 2012 or Allende Prieto & Lambert 1999 fit whose temperature lies more than 20 percent from the adopted measurement is now rejected in every catalog, not only the naked-eye catalog. GJ 3072 (M0V, 3915 K measured) had a 2422 K McDonald fit at 2.2 L☉. It now has 0.083 L☉, from its Mann radius and the measured temperature.
- **Peacock.** The retired bright archive supplied an Allende Prieto & Lambert temperature of 12,023 K for this B2IV star. The hot-star review now adopts 17,560 K (see `docs/hot-star-temperature-review.md`).
- **A-type supergiants.** Their McDonald fits run a median 26 percent cooler than the frozen spectroscopy, 18 of 33 by over 20 percent. The naked-eye builder now uses them only beside a measured temperature they match, as the 20 percent check already requires. Eleven stars without a measurement lose the fit's temperature, luminosity and derived radius; examples are Omicron2 Cen (A2Ia, 5,800 K), HD 100198 (A3Ia, 5,679 K) and Nu Cep (A2Iae, 6,201 K). No value is inferred from the spectral label.
- **HD 155603.** This K0Ia-0 hypergiant had a 3,457 K McDonald fit, an M-star temperature. A reviewed retirement with `sourceId: mcdonald-2012` rejects it by exact value (`retired_source_values` in `enrichment.py`). Its Gaia DR3 GSP-Phot temperature, 4,573 K, now applies.
- **M7 "brown dwarfs" heavier than 0.1 M☉.** These are `LM*` rows without an UltracoolSheet row whose Gaia colour and brightness show field M5.5–M6 dwarfs. They are now stars; see the eligibility rules under M-Dwarf Physical Supplements.

- **Western O and B stars.** The Western builder had no counterpart to the naked-eye rules for hot stars. A McDonald et al. 2012 or Allende Prieto & Lambert 1999 solution of an O or B star is now used only where a measured temperature confirms it within 20 percent. Without a measurement, an Allende Prieto & Lambert temperature may also lie within 35 percent of its spectral class (`failed_hot_star_models` in `author-landmark-stars.py`). This keeps 75 confirmed McDonald luminosities, as the Alkaid and Peacock reviews did. It removes 35 unconfirmed fits, including the values that the retired bright archive copied from them. Agena changes from 21,001 to 33,250 K, Pleione from 8,601 to 13,366 K and Beta Lup from 15,722 to 24,090 K. Polis (6,455 K), 4 Lac, Heka, Fang, Gamma Cir and Theta1 Sgr are left blank. GSP-Phot and FLAME values are no longer used for Western O and B0–B4 stars either, as in the naked-eye catalog; this removes GSP-Phot [M/H] values such as +0.79 for B stars. Naked-eye records of these stars share the Western row.
- **Dwarf classes of giants.** Old HD and Michigan classifications label some giants V. A class V is withheld when the absolute V lies more than 3 mag above the Pecaut-Mamajek dwarf sequence for the type and is brighter than 3.5 (`contradicted_dwarf_class` in `scripts/catalog_sources/classification.py`). An unresolved twin adds only 0.75 mag. Be stars, fast rotators and evolved A dwarfs stay below the limit, and M dwarfs within 25 pc are too faint to qualify. 25 stars changed, such as HD 148513 (K3V → K3, absolute V −0.24) and HD 216595 (K2V: → K2, −2.51). No other class is inferred, and the dwarf-sequence temperature estimate no longer applies to them.
- **Audit: cool stars measured in Ks.** Below 4000 K, `npm run catalog:plausibility` now compares luminosity with absolute Ks and BC_Ks = BC_V + (V − Ks) of the dwarf sequence. TiO bands and variability distort V for M giants, while BC_Ks barely depends on gravity. Brightness-check flags fell from 122 to 36.
- **Gaia values of M dwarfs in the nearest catalogs: kept.** In the nearest catalogs, FLAME luminosities of M dwarfs agree with the absolute V: median +0.02 dex, with 14 of 507 off by more than 0.4 dex. GSP-Phot temperatures run a median 6 percent cooler than spectroscopy. The flagged cases mostly have a V magnitude, a K magnitude and a spectral type that disagree, or are companions of bright stars. They are not Gaia failures, so these values are not withheld wholesale.
- **Stellar oddities.** The stars the audit flags because the star itself is unusual form the top list *Stellar oddities* (`catalog-work/top-lists/oddities.json`, read by `author-top-lists.py`). It has 67 stars: chemically peculiar stars (magnetic Ap/Bp, mercury-manganese, metallic-line Am), pulsating red giants, hot variable stars, two hypervelocity stars and the white-dwarf merger remnant in Pa 30.

Every replaced or withheld wrong value is listed in `catalog-work/reviewed-data-retirements.json`. Superseded valid values, such as a class-sequence estimate replaced by a measurement, are not listed. Flagged objects fell from 550 to 420.

## Extreme-value review: luminosities, radial velocities, ages, distances and variability (2026-11-14)

Ranking every catalog by luminosity, radius, space velocity and age exposed four kinds of wrong values. Each rule below now applies to the whole catalog, and every value it removed is listed in `catalog-work/reviewed-data-retirements.json`.

- **McDonald et al. (2012) luminosities from negative parallaxes.** The shared enrichment rescales a McDonald luminosity from its source distance to the adopted one. Thirteen naked-eye fits came from a non-positive Hipparcos parallax, so they had no luminosity scale: X Oph reached 9×10¹² L☉ and a radius of 10⁷ R☉. These luminosities are no longer used, and neither are the radii derived from them. The SED temperature does not depend on distance and is kept. The landmark catalog already had this guard.
- **Naked-eye radial velocities.** `catalog-work/naked-eye-stars/velocities.csv` freezes every SIMBAD `mesVelocities` measurement of the snapshot objects and hierarchy parents (CfA mirror, 2026-11-14). SIMBAD's compiled velocity is replaced when it lies more than 50 km/s from the median of at least two other measurements, and a strict majority of those lie within 25 km/s of that median. The replacement is the most precise measurement within 10 km/s of the median; single epochs of a binary further out are not used. This replaced 29 velocities, most of them APOGEE DR16 fits of hot stars (HD 163318 at −830 km/s), dropped decimals (Tau1 Lup −215 for −21.5) and flipped signs (33 Tau). The rejected value stays in `radialVelocity.review` of the provenance.
- **Rejected companion velocity.** G 188-49B's Gaia DR3 velocity of −351 ± 8 km/s contradicts its bound primary (+20 km/s at 59 au). A `radial-velocity-overrides.csv` row with an empty velocity now withholds a rejected measurement; the system velocity of G 188-49 remains in use.
- **FLAME ages at the grid limit.** Gaia DR3 FLAME ages stop at 13.5 Gyr. An age whose upper bound reaches that limit comes from a posterior cut off by the grid, so its median is no measurement. Such ages are no longer adopted. This affected 39 stars; their medians ran from 6.9 to 13.4 Gyr, most of them above 12 Gyr.

- **Truncated MSC spectra.** The Multiple Star Catalog stores spectral types in a five-character field, so B9.5III becomes B9.5I. A component now keeps its own longer spectrum when the MSC value is its truncation. Theta Aql Aa was labelled a supergiant from B9.5I, Zeta Cyg Aa a bright giant from G8+II, and Alpheratz A a subgiant from B8IV- (its own spectrum is B8IV-VHgMn, which spans two classes).
- **SIMBAD supergiant classes.** A red, yellow, blue or evolved supergiant secondary class is withheld when the star's own single spectrum has only luminosity classes III to VI (c Vel K2III, B Vel B2III, HD 48434 B0III).

- **Hipparcos distances for uncertain parallaxes.** A naked-eye star whose adopted parallax has a signal-to-noise below 5 takes its own Hipparcos 2007 parallax (van Leeuwen 2007, frozen as `catalog-work/naked-eye-stars/hipparcos.csv` through `refresh-catalog-sources.py hipparcos-models`) when that one is more precise. This moved 21 of 66 such stars, among them Omicron Cas from 2312 to 216 pc and 15 Eri from 170 to 78 pc. The replaced parallax stays in `adoptedDistance.parallaxReview`. FLAME values stay withheld for these stars, as they assumed the Gaia distance. The same rule now also applies to Western constellation stars (`reviewed_distance` in `scripts/author-landmark-stars.py`, shared by both catalogs). This moved Xamidimura from 1197 to 154 pc, Saclateni from 952 to 241 pc, and Propus, Xi Pav, Iota1 Sco and Omicron2 CMa.
- **Co-moving group distances for yellow super- and hypergiants.** Surface convection makes these stars' own parallaxes unreliable at any signal-to-noise, so each of the 28 stars in Kasikov et al. (2026) adopts the inverse-variance mean of the zero-point-corrected Gaia DR3 parallaxes of its co-moving neighbours. The neighbours are frozen as `catalog-work/naked-eye-stars/kasikov.csv`, with each paper name resolved to its exact SIMBAD identity; R Pup there is V* R Pup, not r Pup. The mean reproduces the paper's x Car distance (2619 against 2623 pc). Ten catalog stars moved, among them Rho Cas from 1056 to 2806 pc, b Vel from 2532 to 1655 pc and Omicron1 Cen from 3783 to 2878 pc. This rule ranks above the cluster rule.
- **Cluster distances for uncertain parallaxes.** Before falling back on Hipparcos, a star with parallax signal-to-noise below 5 adopts the distance of an open cluster that SIMBAD lists it in. The membership must be at least 50 percent, the cluster parallax must come from a Gaia DR2 or DR3 cluster catalogue with a known global zero-point (−0.029 mas for DR2, −0.017 mas for DR3, Lindegren et al. 2018, 2021), and the corrected parallax must agree with the star's own within 3σ. The memberships are frozen in `catalog-work/naked-eye-stars/clusters.csv`. The rule moved Tau CMa (NGC 2362, 1297 pc), HD 152234 (NGC 6231, 1618 pc), Phi Cas (NGC 457, 2882 pc) and V810 Cen (Stock 14, 2415 pc).
- **Reviewed literature distances.** `catalog-work/landmark-stars/distance-overrides.csv` now applies to both catalogs and takes precedence over every rule above. Rows added in this review: Erakis (Mu Cep) at 940 pc from neighbouring OB stars (Davies & Beasor 2020), down from 1818 pc, which lowers its luminosity from 850,000 to 227,000 L☉; Sigma Ori at 387.5 pc from its interferometric orbit (Schaefer et al. 2016); Zeta1 Sco at the NGC 6231 distance, because its Hipparcos parallax disagrees with the cluster; 26 Aur at 137 pc from its Hipparcos 1997 parallax, because the 2007 re-reduction of this double star failed; Eta Ori A at the 299 pc of its own system, Eta Ori, instead of 908 pc from its Gaia DR3 parallax. Still open, because no published distance was found: 16 Sgr, QS Aql, HD 129092, CD-56 2005, V450 Sct, a Lup, HD 72127 and HD 50820. Hipparcos 1997 is not used as a batch rule, because a higher signal-to-noise there does not mean a more accurate value: it would place the K6 Ib supergiant 47 Cyg at 285 pc, too faint for its class.
- **Not naked-eye after all.** Five SIMBAD objects had a compiled V that Tycho-2, Gaia and 2MASS rule out: HD 17706 (V 8.5), Gamma PsA B (the primary's V; B is about V 8.1), Cl Melotte 20 772 (about V 12), HD 117630 (VT 10.3) and ASAS J091626-6728.7, whose "V = 3.27" is its Mira amplitude. `catalog-work/naked-eye-stars/reviewed-photometry-exclusions.json` keeps each former row and the evidence.
- **GCVS variability types.** `catalog-work/object-stats/gcvs.csv` freezes every GCVS 5.1 name and type (`refresh-object-stats.py --gcvs`). An object whose exact designation is a GCVS name (V0399 Car = V399 Car, omi 1 Ori = omi01 Ori, khi = chi) gains the GCVS class, which also replaces a different SIMBAD pulsation class: L2 Pup, Sigma Lib and T Cen are semiregular, not Miras, and R Sct is an RV Tauri star. A firm GCVS "constant" (CST, not the uncertain CST:) withholds SIMBAD's variability classes except eclipses, which are often found later. A SIMBAD Cepheid class needs a GCVS entry on stars brighter than V 8, where GCVS lists every known Cepheid, and an F-K spectrum. A Mira needs a K-M spectrum, an RR Lyrae star an A-F one. In multiple systems the GCVS pulsation class goes to the one evolved member when every other member is a known dwarf or has no spectrum (Polaris Aa, Eta Aql A, Propus Aa, Mira Aa). The luminosity-class parser now also reads classes followed by notes (F1VFe-0.8, K1.5IIIFe-0.5, B2Vn).

The 360 K temperatures of five Y1 dwarfs are Pecaut-Mamajek class estimates marked `estimated`, not measurements, and stay. Where neither Gaia nor Hipparcos measured a usable parallax (mostly distant supergiants such as Erakis, now 1.8 kpc against about 0.9 kpc in the literature), the distance remains uncertain; cluster and association distances would be the next source.

## Shared supplements: ages, interferometric radii, RVS metallicity and Gaia V (2026-11-10)

Two frozen snapshots extend the shared enrichment for every stellar catalog. Both select rows by identities already frozen elsewhere, never by position. `catalog-work/shared-enrichment/gaia-supplement` holds Gaia DR3 photometry, blending indicators and GSP-Spec parameters for the 13,423 exact Gaia DR3 sources of the landmark, naked-eye, nearest-1000 and nearest-5000 snapshots (`refresh-catalog-sources.py gaia-supplement`). `catalog-work/shared-enrichment/vizier-supplement` holds Casagrande et al. (2011), David & Hillenbrand (2015) and JMDC rows for exact HIP and SIMBAD identifiers (`refresh-catalog-sources.py vizier-supplement --vizier-url <mirror>`; frozen from the IDIA mirror while Strasbourg is down). Each rule was checked against the frozen measurements before adoption:

- **Radius**: JMDC limb-darkened angular diameters from direct techniques, with the catalog's adopted distance. Only measurements precise to 5 percent are kept, with no binarity or doubt note. Keck Interferometer Nuller values (2014ApJ...797..119M) are excluded: they are exozodi-survey by-products, and Gamma Lep's 1.87 mas compares with about 1.25 mas. The most precise value within 10 percent of the star's median is adopted, provided a strict majority agrees. It ranks after reviewed linear diameters and before every model radius. Unresolved systems are skipped.
- **Metallicity**: Gaia DR3 GSP-Spec [M/H] with the Recio-Blanco et al. (2023) field-star log g calibration, and only when all first 13 flags are zero and the GSP-Spec temperature is 4,000-7,000 K. Against SIMBAD spectroscopic [Fe/H], these values scatter by 0.08 dex (robust), with a -0.07 dex median offset expected for [M/H] against [Fe/H]. Medium-quality flags miss by more than 0.3 dex for half of the stars, so they are not used. GSP-Spec ranks after the spectroscopic [Fe/H] consensus and before GSP-Phot.
- **Age**: Casagrande et al. (2011) BaSTI ages (not for blended multi-component photometry) and David & Hillenbrand (2015) ages with a complete 68 percent interval, when the interval's half-width is within 30 percent of the median. The tightest qualifying age wins and ranks ahead of Gaia FLAME. Hunt & Reffert (2023) cluster ages were evaluated and left out, because only 21 of 189 qualifying members had ages within 0.2 dex.
- **Johnson V** (nearest-1000 and nearest-5000 stars without a compiled V): the exact Gaia DR3 source's G and BP-RP, using the Riello et al. (2021) Table C.2 cubic (constant term first). It is used only for BP-RP between -0.5 and 3.0, a corrected flux excess |C*| below 0.05 and non-duplicated sources. Against 3,458 SIMBAD V values the robust scatter is 0.028 mag. Redder M dwarfs come out 0.07-0.27 mag too bright, and white dwarfs and substellar objects are outside the fitted sample, so all of these stay blank.
- **Johnson V from Gaia DR4** (2026-12-18; stars with no V, system light or map estimate, which the DR3 relation leaves blank): `catalog-work/gaia-dr4/stellar-v.py` freezes the exact DR4 source of each one and of 2,364 control stars with a compiled SIMBAD V. It adopts the synthetic V of the source's XP spectrum (reliable `v_jkc_flag`), else G minus the Pecaut & Mamajek mean dwarf G-V at its BP-RP, only in 0.5 mag BP-RP bins where at least 20 control stars give a median offset within 0.05 mag and a robust scatter within 0.1 mag. The colour method passes up to BP-RP 3.5; redder bins scatter by 0.09-0.17 mag and stay blank. Blended or multi-peaked sources (blended > 0 or `ipd_frac_multi_peak` above 2 percent) and sources of several catalog stars are not used. Components take it through `author-component-fill.py` under its light rules; notable distant stars only in the detached Gaia black hole and neutron star systems, where the dark object adds no light. X-ray binary donors keep a blank V, as an accretion disc may add light.
- **System light** (`author-stellar-companions.py`, `apply_system_light`): an inner pair whose MSC magnitude was withheld as blended keeps it as the pair's light on its primary, and a member at the very position of the one member that carries its system's light shows that light through `map_star_id`, so the map draws it once. A reviewed nearest-1000 primary whose blended V was withheld keeps its frozen SIMBAD V the same way.

In the naked-eye catalog, McDonald et al. (2012) fits are no longer used for O and B stars. Of 130 such fits beyond 20 percent of their spectral class, 129 were too cool, and half of the others with spectra missed them by more than 20 percent.

## Gaia flags and long-baseline proper motions (2026-11-07)

`scripts/author-gaia-flags-review.py` reads three downloads in `catalog-work/downloads/`,
which is not committed: Gaia DR3 flags and non-single-star orbits for our exact source
IDs, the Hipparcos-Gaia catalog (Brandt 2021) and Kervella et al. (2022). Their hashes
are recorded in the outputs, `src/data/long-baseline-motion.json` and
`catalog-work/star-systems/gaia-flags-review.json`.

- **Proper motion:** a Gaia fit or a catalog value can be shifted by an unseen orbit.
  The long-baseline value replaces it when the same Gaia source shows significant
  acceleration (χ² > 11.8), the shift exceeds 1 mas/yr, the value lies closer to the
  independent Hipparcos proper motion than the catalog value does, the row's parallax
  is within 30% of Gaia, and the star does not become implausibly fast. The velocity
  changes only by the proper-motion term, at the row's adopted distance (the one its
  position uses). The file records that distance as `distance_pc`, and a record placed
  at another distance scales the change with it. The old value stays in the notes. Single
  stars change through `supplementLongBaselineMotion`, system members through the
  companion pool. Members with reviewed common motion keep it.
- **Held:** `held` in the motion file gives each star's reason. Reviewed cluster members
  keep their frozen astrometry. Very long orbits are corrected less well.
- **Merged identities, fixed:** identity keys compared single-letter Bayer and Lacaille
  names without case, so 36 pairs such as `E Pup` and `e Pup` shared one record with both
  stars' HIP and Gaia numbers. The keys in `author-object-designations.py` and
  `author-naked-eye-stars.py` now keep case for those names only. This restored six
  naked-eye stars that had been treated as duplicates (Q Car, D01 Car, i Car, y Vel,
  Q Vel and a Cen) and removed 32 Wikipedia links that pointed to the lowercase twin.
  SIMBAD itself lists both cases for some stars, such as `* G Her` and `* g Her` for 30 Her;
  those aliases stay.
- **Gaia orbits:** plain `OrbitalTargetedSearch` solutions are not adopted, because only
  6 of 12 agreed with known periods. An orbit attaches only when the two components
  share one Gaia source or sit close enough for it to describe them. Otherwise it
  usually marks a hidden inner pair, as for CM Dra and BY Dra. `heldOrbits` lists these.
- **Double-lined Gaia orbits:** `gaia-double-lined-review.json` adds a stellar companion
  to an otherwise single star through the SB9 authoring path. A star is held when it
  lists several Gaia sources or SB9 orbits, SB9 gives a different period, it is already
  a component of a wider pair, tides should have circularized its orbit, or its velocities
  imply a total mass its spectral class cannot have. Where SB9 also has the orbit, the
  periods agree (GX Peg, HD 112014, Iota TrA), except 72 Psc, which is held. Nine of these orbits were
  corrected or withdrawn after Gaia DR4; see "Gaia DR4 orbits (2026-12-10)".
- **Review lists:** `singleStarOrbits` sorts single stars with a Gaia orbit, and
  `distancesForGaiaDr4` lists Hipparcos and Gaia parallax conflicts for Gaia DR4.
  Neither changes any catalog value.

## Naked-eye double-lined SB9 systems (2026-11-07)

`nakedEyeParents` also admits every double-lined SB9 system whose exact identity
matches one otherwise single naked-eye row, when the SB9 entry is the whole star or
its A component. Of 233 candidates, 192 are authored; 25 have several SB9 entries or
identities, 14 are entries for a B or sub-component, one matches two catalog rows,
and HD 27483 is held in `nakedEyeHeld` because its composite spectrum would make the
primary a white dwarf. Existing ORB6 and composite-spectrum rules author 69 of the
192 systems; the rest use the SB9 path.

- **Motion:** admitted parents keep their motion. All components share the parent's
  proper motion with the orbit's fitted systemic velocity, or the parent's own radial
  velocity when SB9 held the velocity fixed or gives none.
- **Orbits:** every SB9 system now gets orbital elements unless a better solution
  exists. `best_orbit` picks the highest SB9 grade, then the smallest fractional
  period error. SB9 gives no inclination, node or size, so no orbit is drawn.
- **Map:** an unresolved parent shows its blended V on the map through
  `mapAbsoluteMagnitude`. Before this, such parents, including Rasalhague A and
  Porrima A, were drawn as faint background points. The blended light is display-only.
- **Spectral class differs from the parent, for hand review:** HD 18894, 31 Men,
  17 Lep, 19 Lyn, b Gem, S Ant, Zeta Sct and HD 70442.

A component without its own mass opens the Mass card with the retained source value
that Specs shows, greyed, with the same tooltip. A model mass opens the card too (see “Model masses”).

Run `npm run catalog:regenerate` after changing reviewed companion data. It repeats
the dependent authoring steps until their outputs stop changing, then generates and
validates the catalogs.

## Model masses (2026-12-10)

A mass read from stellar-evolution tracks, isochrones or brown-dwarf cooling models never ships in
`mass_solar`. Specs, the Mass card and the object table show it greyed as "Mass (model)"; the graphs,
paint settings, class samples and orbit tool use it like any other mass (`knownMass` in `src/stellar-mass.ts`).

- **Reviewed sources:** `catalog-work/stellar-masses/mass-methods.json` lists every model source with
  its citation and tooltip, the statuses that count as measured, and single objects reviewed by hand.
- **Author script:** `scripts/author-stellar-masses.py` traces each shipped mass to the recorded
  observation with the same value and writes `src/data/mass-models.json`. A mass with an unknown or
  contradictory source stops it, so a new source must be reviewed first.
- **Source rows keep their values.** `supplementMasses` moves the mass during catalog generation,
  after companion completion. Constellation charts apply the same split.
- **Stay in `mass_solar`:** orbits, eclipses, lensing, asteroseismic and granulation scaling, surface
  gravity with radius, and empirical relations (Mann 2019, Cifuentes 2020 and 2025, TIC). White dwarfs stay too:
  their masses follow from a radius or gravity and the mass–radius relation.

### Red dwarfs without a spectral type (2026-12-10)

The Mann relations normally need a parsed K5–M9.5 type. 504 single nearest-1000 and nearest-5000 stars had
neither a type nor a mass; 336 of them now have a Mann 2019 mass (0.094–0.557 M☉, typical uncertainty 2.4%)
and a Mann 2015 radius. 148 radii fill blanks; 188 replace Gaia DR3 FLAME radii (159, kept in
`physicalObservations`) or radii derived from Gaia luminosity and temperature (29). 17 stars also gain a
luminosity derived from the new radius and their temperature. Masses count as measured (`empirical-relation`).

- **Evidence:** `catalog-work/untyped-dwarfs/evidence.csv` freezes Gaia DR3 G, the DR4 quality and binary flags
  and the brightest Gaia DR3 neighbour within 5″ for the 448 stars with one clean 2MASS Ks source and M_Ks 4.5–10.5.
  Only listed stars are eligible; the rule is `untyped_rejection` in `scripts/catalog_sources/mdwarf.py`.
- **Dwarf test:** M_Ks must lie between 0.75 mag above and 1.0 mag below the G−Ks sequence of 1,342 nearby
  K5–M9.5 dwarfs. Applied to 4,202 nearby objects with known types, the colour and DR3 quality limits selected 1,573;
  22 (1.4%) were not plainly typed K5–M9.5 dwarfs: subdwarfs, K2–K4 dwarfs, unusual type strings and two L0 objects.
- **Withheld:** 70 with a DR4 binary or orbit solution, 17 with DR4 RUWE above 1.4, 14 too faint for their colour
  (possible subdwarfs), 5 too bright (possible pairs or young stars), 4 with a double image or spectrum, 2 with a
  bright neighbour. Another 36 have no unique 2MASS identifier, 14 no clean Ks and 6 lie outside M_Ks 4.5–10.5.
- **DR4 over DR3:** 43 adopted stars fail the DR3 RUWE or multi-peak limit and pass in DR4, which covers more years.
- **Limits:** an undetected companion still makes a mass too high, and 56 adopted stars lie over 0.6 mag below the
  sequence, so a few may be metal-poor beyond the calibrated range.

### New masses (2026-12-10)

The same script fills single stars without a mass from seven frozen tables (`catalog-work/stellar-masses`,
exact HIP, HD, TIC or Gaia DR3 identifiers) with the rules in `scripts/catalog_sources/mass_candidates.py`.
It added 2,859 masses and replaced 196 model masses of giants; coverage of stars rose from 32% to 53%.

| Source | Stars | Used for |
|---|---|---|
| Hon et al. 2021 (TESS) | 663 | G and K giants, as measured values (equation 1 with the published inputs) |
| Gaia DR4 FLAME, GSP-Spec inputs | 989 | F, G and K giants up to 2,500 L☉; dwarfs as a last choice |
| Gaia DR4 FLAME, GSP-Phot inputs | 500 | A–K non-giants, B5 and later |
| Tetzlaff et al. 2011, Hohle et al. 2010 | 573 | O and B stars, bright giants, supergiants |
| Casagrande 2011, David 2015, Zorec 2012 | 330 | F–K dwarfs; A and late B stars |

- **Accuracy against 843 TESS giants:** GSP-Spec FLAME +1% (20% scatter, 18% of stars off by over 30%);
  GSP-Phot FLAME +22%, so it is not used for giants. Against Casagrande, GSP-Phot FLAME of F–K dwarfs is +1% (5% scatter).
- **Limits:** DR4 flags A = 3 and B = 1 excluded; temperature within 5% and luminosity within 25% of the adopted
  values; TESS RUWE ≤ 1.4, typical-mass flag and uncertainty ≤ 35% (median 26%); source distance within 10% (Hohle and Tetzlaff 25%).
- **Withheld:** unresolved binaries, system members, values a review retired, and 23 stars whose sources
  disagree by over 35%. Counts per reason are in `selection-audit.json`.
- **Not used:** Kervella et al. 2022 (+59% for giants, −27% against Tetzlaff for hot stars). Recomputing the TESS
  masses with the adopted temperatures was also rejected: it put 56 giants below 0.8 M☉.
- **Still missing:** M giants, most companions, and nearby red dwarfs without a spectral type.

### Component values from Gaia DR4, SB9 and SIMBAD (2026-12-10)

`scripts/author-component-fill.py` fills blank fields of multiple-star components from frozen tables in
`catalog-work/component-fill` and writes `star-systems/reviewed-component-fill.json`, which `author-stellar-companions.py`
applies through `apply_literature`. It never replaces a value. With the traced masses below it filled 1,354 fields of 682 components; 413 of the 1,247 stars
without a spectral type, temperature, luminosity, radius or mass now have at least one (153 a value shown normally).

| Source | Fields (components) | Shown |
|---|---|---|
| SB9 velocities with a measured inclination | mass (30) | normal |
| Gaia DR4 `resolved_pair_orbit`; `nss_masses` with both masses from orbits | mass (10; 2) | normal |
| Mann 2019/2015 with the component's own 2MASS Ks | mass (77), radius (36) | normal |
| Gaia DR4 GSP-Spec/GSP-Phot/FLAME | temperature (99), luminosity (23), radius (22), [Fe/H] (9) | normal |
| SIMBAD object of the exact component | spectral type (18), temperature (14), [Fe/H] (22) | normal |
| V from Gaia G and BP−RP | apparent and absolute magnitude (33) | normal |
| Gaia DR4 FLAME, F–K stars | mass (78) | greyed |
| Mean dwarf sequence at the component's M_V | temperature, radius (266 each), mass (260) | greyed |

Existing rules then derived 28 luminosities and 5 class temperatures from the new values.

- **Shared light:** a component's "own" Gaia ID is often the whole pair's. 720 of 2,086 stars with a Gaia ID have a companion
  within 1″ without a source of its own; they get nothing from Gaia. A companion 2 mag fainter still allows temperature and [Fe/H].
- **DR3 gaps were not rejections:** of the 315 empty stars with a Gaia ID, 277 have no DR3 temperature at all.
- **DR4 temperatures** (against spectroscopy of 9,300 single stars): GSP-Spec, calibrated, 1–2% scatter for G–M stars; GSP-Phot
  1–2.5% for A–G but over 30% off for 24% of M dwarfs. A cool star's luminosity or radius needs both within 5%. With a comparably bright
  neighbour within 3.5″ a temperature needs the same agreement (63 stars).
- **Not used:** FLAME masses of dwarfs with BP−RP above 1.3 (10–14% above Mann) and [Fe/H] outside 4,000–7,000 K or with any of the
  first 13 GSP-Spec flags set.
- **Dynamical masses:** SB9 needs published velocity errors, a total error of at most 10%, an inclination with a listed error, from ORB6 where it
  passes Kepler's law within 10% or from DR4, no disagreement over 15% between inclinations or with the visual orbit's total, and masses
  within a factor 1.3 of the dwarf's type. Against other published masses the DR4-inclination values scatter by 1.7%. Checked against the velocity papers (2026-12-10): the six
  readable ones give the same minimum masses (GJ 1029, GJ 3612, GJ 1182, HD 23626, HD 144253, HD 149632); EO Psc, Pi1 Cnc, c UMa,
  16 Psc, HD 16399, HD 47703, Kui, HD 145849 and HD 179094 have no openly readable one. Totals of
  the adopted `resolved_pair_orbit` pairs agree with the visual orbits within 8%.
- **Held pairs** with their reasons are in `withheldPairs`, for example Omicron2 Cyg (velocities without errors) and 108 Her.
  Kui and HD 47703, held on 2026-11-20 for a Kepler mismatch, pass with the current distance or the DR4 inclination.
- **Main-sequence estimates** go only to stars left without any of the five values, at M_V 4–16. Against known values: temperature 3–4%,
  radius 7%, mass 8% for single red dwarfs and 11–14% for 19 components. Brighter companions are often evolved. About 9% of typed
  companions fainter than M_V 10 are white dwarfs, so a few estimates will be wrong. Luminosity and spectral type are not estimated.
- **Held back:** `nss_masses` with a model primary mass (2 of 10 checks off by over 20%) and its ranges or limits, MSC masses
  from brightness, type or mass ratio, and the Mann relation with MSC's K magnitudes (origin not recorded).
- **Rerun:** values of an earlier run count as blank, so the script reproduces its file (`--check`). Run it, then
  `npm run catalog:regenerate`.

### Masses traced from MSC to their papers (2026-12-10)

`star-systems/reviewed-published-masses.json` holds 89 orbital masses in 40 systems, applied before the automatic fill. They are
the components that MSC marks as published ("r") in double-lined pairs with an inclination, and SB9 pairs held for velocities
without errors. Each was read from the cited paper or a newer one: arXiv LaTeX sources or SIMBAD's abstract, hashed per value.

- **MSC is not a substitute for the paper.** 11 values differ by over 3%: f Vel has MSC's evolutionary masses (20.2 and 11.5 M☉)
  where the orbit gives 16.8 and 9.5, Eta Mus 3.05 for 3.30, and the masses of HD 93206 (QZ Car) Ac1 and Ac2 are swapped.
- **SB9 velocities are not either.** V Puppis came out at 13.1 and 6.46 M☉ from SB9 and the DR4 inclination; Budding et al. (2021)
  give 14.0 ± 0.5 and 7.3 ± 0.3. BD+11 2874 came out 15% too heavy (0.589 for 0.510 M☉): its nearly face-on ORB6 orbit lists no
  inclination error, which the fill now requires. V1010 Oph was 4% too heavy. 64 Psc, UX Ari, V923 Sco, Omega Dra, HD 172088, HD 184467,
  HD 195987 and Zaniah agreed within 3% and now take their papers' values and uncertainties.
- **Two papers combined:** Wolf 1051 uses the minimum masses of Baroch et al. (2021) and the later visual inclination (84.2°).
- **No uncertainty** is recorded where the paper gives none (G 152-50, G 237-78, HD 146836 B, Lambda Tau, Eta Mus, Saclateni).
- **Held**, with reasons in `held`: Xi Tau, HD 173093 B, HD 196795 (estimates), SU Cyg's companions, H Cen, 55 UMa B, Dabih,
  Psi Sgr, Delta Lib and eight SB9 pairs without a readable modern paper.

## 49 Lib binary review (2026-11-06)

49 Lib was a single naked-eye row although SB9 lists it as system 3221. It is now
the reviewed system `sb9-3221`, with components 49 Lib Aa (`hip-78400`) and the
unseen white dwarf 49 Lib Ab (`sb9-3221-ab`). `nakedEyeParents` in
`catalog-work/star-systems/spectroscopic-binaries-review.json` admits this one
naked-eye row to the companion pool. Other naked-eye rows stay out. Source values
are frozen in `literature-components/49-lib-20261106-selected.json`.

- **Physical values:** temperature, [Fe/H], V and the 12 ± 1 Gyr age come from
  [Fuhrmann & Chini (2017), Table 1](https://iopscience.iop.org/article/10.3847/1538-4357/834/2/114);
  errors are 2σ. The earlier 6321 K and [Fe/H] +0.1 (Soubiran et al. 2022) stay in
  the retained naked-eye source.
- **Luminosity and radius:** 4.48 L☉ and 1.84 R☉ are rescaled to the adopted Gaia
  DR3 distance. The paper's M_bol of 2.64 and radius of 2.24 ± 0.13 R☉ imply
  35.3 pc, the Hipparcos scale.
- **Masses:** both ship as greyed `mass_model` values and `mass_solar` stays null.
  Aa's 1.55 +0.07/−0.13 M☉ is a track mass on the same Hipparcos scale. Ab's
  0.50 +0.03/−0.04 M☉ follows from the mass function and scales with that primary
  mass; Willmarth et al. (2016) obtain 0.45 M☉ for 1.4 M☉.
- **Orbit:** [Willmarth et al. (2016), Tables 2–3](https://doi.org/10.3847/0004-6256/152/2/46)
  give the spectroscopic elements and the Hipparcos inclination and node. The total
  axis of 2.72 AU is from Fuhrmann & Chini.
- **Motion:** the systemic velocity is −20.111 ± 0.036 km/s (Willmarth). Proper
  motion is the Hipparcos–Gaia long-baseline value from Brandt (2021), −630.554,
  −394.931 mas/yr, which agrees with Tycho-2. Gaia DR3's −667.446, −378.224 is a
  short-baseline fit shifted by the orbit and stays in the retained source.
- **Distance is unresolved:** Hipparcos (28.40 ± 1.23 mas), Gaia DR2 (34.23 ± 0.19)
  and Gaia DR3 (35.27 ± 0.60, RUWE 4.33) are all single-star fits to an astrometric
  binary. The photocentric orbit implies about 31.8 ± 2.2 pc. The Gaia DR3 distance
  stays until a solution that models the orbit is available.
- **Not a member:** WDS ENG 55 B shares no proper motion with 49 Lib.

`scripts/author-stellar-orbits.py` now skips the naked-eye catalog, as the companion
pool does, and counts compact systems as reviewed. A full run otherwise reports 44
naked-eye name pairs and V404 Cygni as unreviewed. Those 44 pairs have no system yet.

## Alniyat binary review (2026-11-20)

Alniyat (sigma Sco) was a single naked-eye row with the composite spectrum B1III+B1:V.
SB9 lists it as system 896, but only with a single-lined grade-1 orbit from 1961, so
the double-lined rule left it out. `nakedEyeParents` now admits it by review, and
`compositeLabels` in the same file names the pair Aa1 and Aa2: the automatic A/B labels
would collide with the B9 visual companion B, 20″ away. The system is
`spectroscopic-hip-80112`; Aa1 keeps the catalog row `hip-80112`. Source values are frozen
in `literature-components/alniyat-20261120-selected.json`.

- **Temperatures:** 25,200 ± 1,500 K and 25,000 ± 2,400 K (3σ) from the disentangled
  spectra of [Tkachenko et al. (2014), Table 7](https://arxiv.org/abs/1405.0924).
- **Masses:** the dynamical 14.7 ± 4.5 and 9.5 ± 2.9 M☉ (Table 8), from their orbit and the
  interferometric inclination of [North et al. (2007)](https://arxiv.org/abs/0707.0897).
  The seismic model masses of 13.5 and 8.7 M☉ that Wikipedia quotes stay in the review.
  Aa2's 8.7 M☉ is the model mass of Aa1 times the mass ratio. North's 18.4 and 11.9 M☉
  rest on older velocity amplitudes.
- **Radii and luminosities:** 9.2 and 4.2 R☉ follow from mass and spectroscopic log g;
  log L of 4.49 and 3.80 then follows from Stefan-Boltzmann (Table 8).
- **Age:** 12.1 +2.0/−1.0 Myr from seismic modelling of Aa1, applied to both stars.
- **Photometry:** V = 3.44 ± 0.03 and 4.23 ± 0.04. The V = 2.88 total includes the
  tertiary Ab (2.23 mag fainter), which North et al. left in their component M_V.
- **Distance is unchanged:** the orbital parallax of 5.76 ± 0.68 mas (174 pc) is 1.3σ from
  Hipparcos (4.68 ± 0.60 mas, 214 pc), which Sh 2-9 also uses.
- **Not added:** Ab (B7, 0.4″) and B (B9 V, 20″) have no individual records yet.

## Naked-eye batch admission (2026-11-20)

`nakedEyeBatchAdmission` in `spectroscopic-binaries-review.json` sends every naked-eye
row through the exact-identity companion rules. A row is left out when another catalog
also provides it, because that catalog's copy stays authoritative. Reviewed
`nakedEyeParents` and `nakedEyeHeld` rows are also left out. The batch added 111 systems:
101 from composite spectra and 10 from SB9 orbits.

- **Integrated values move to provenance.** A split primary shows its own component
  spectrum, while the blended V stays as unresolved photometry. Temperature, luminosity
  and radius move to `catalog_sources`, as for every split.
- **ORB6 visual pairs are split only when every component has an individual SIMBAD
  object.** Components were looked up by exact `WDS J<wds><label>` and `<main id> <label>`
  identifiers in `naked-eye-components-simbad-20261120.csv`, taken from the IDIA mirror
  while CDS was down.
  - Of 820 lookups, 521 had no SIMBAD object and 173 resolved to the unresolved system.
  - 379 pairs stay held (`held-naked-eye-batch`). A split would mostly blank the primary's
    card, and most pairs differ by less than 2 mag, so the blended spectrum cannot stand
    in for A.
  - 53 pairs are split (106 components). 104 components get their own V, 43 a spectrum,
    and 37 a temperature.
  - Gaia DR3 astrophysical parameters of components that Gaia resolves come from
    `naked-eye-components-gaia-20261120.csv` (ESA archive, 44 sources), under the usual
    Gaia quality and FLAME rules.
  - Where the A row has no RV (Lambda Oph, 12 Lyn, y Cen), the shared system motion comes
    from the first admitted member with full astrometry and RV.
- **Resolved rows are reused.** Eta Ori's composite B1V+B2: belongs to the integrated
  WDS AB row `hip-25281`, and its A and B already exist as separate naked-eye rows. Those
  rows become the components, the AB row is an alias of A, and its measured motion is
  shared by both.
- **Ambiguous composites wait for review** in the audit's `compositeReviewQueue`:
  - 16 Dra is WDS C, and A and B are 17 Dra.
  - Delta Cep's B7-8 part is probably the WDS C row.
  - Upsilon1 Pup's B3IVne part is probably Upsilon2 Pup, which is WDS B.
- **Identity fixes that also guard the existing rules:**
  - The ORB6 HIP column links a star only to an A-led pair. ORB6 repeats 52 Her's HIP
    for its faint BC pair.
  - An SB9 companion spectrum of ":" counts as unclassified. 105 Her is a barium star,
    and its companion may be a white dwarf.

## DEBCat eclipsing-binary components (2026-11-20)

`reviewed-debcat-components.json` adopts component values from the frozen DEBCat table
(`literature-components/debcat-20261011.dat`, Southworth 2015) through `apply_literature`.

- **Identity rule:**
  1. A DEBCat name must match exactly one companion-pool system. Matching uses exact
     identifier forms only: `V* <name>`, `* <greek abbreviation> <constellation>`, and
     HD/HIP/KIC/TIC/EPIC.
  2. That system must have exactly one orbit whose period agrees within 1%.
  3. That orbit's primary receives DEBCat star 1, and its secondary star 2.
- **Coverage:** 31 of the 388 DEBCat systems are in Star View catalogs.
- **Adopted:** 36 components in 18 systems get dynamical masses, light-curve radii,
  temperatures and luminosities.
- **Precedence:**
  - DEBCat values replace only Pecaut-Mamajek temperatures estimated from spectral type
    (12 components). The previous record is retained under `debcat-before-20261120`.
  - Castor C, Menkalinan and Thuban keep their primary-paper reviews. Their DEBCat
    values are recorded under `alternatives` in the plan, not adopted.
- **Skipped:**
  - CM Dra: there is no orbit, and the pool B is the white dwarf.
  - CU Cnc: hierarchical.
  - V1031 Ori, V906 Sco and VV Ori: the eclipsing pair sits inside one visual component.
- **Not adopted:** DEBCat's [M/H], because the table does not say whether it was measured
  or assumed.

## Dynamical masses from SB9 and ORB6 (2026-11-20)

`reviewed-dynamical-masses.json` combines a double-lined SB9 orbit (K1, K2, e, P) with the
inclination of the ORB6 orbit of the same pair, where the periods agree within 2%. Each
mass is M sin³i / sin³i. Mixing papers can be inconsistent: Capella came out 33% above its
reviewed masses. A pair is therefore adopted only when it passes every guard:

- **Orbit quality:**
  - The SB9 orbit is the best one for that system.
  - ORB6 grade 1–5 or 8.
  - sin³i known to 5%.
  - The system has exactly two components.
- **Kepler check:** M1 + M2 agrees within 10% with a³/P², computed from the ORB6
  angular semi-major axis and the parent parallax. This independent total rejects 22 pairs,
  including Pi And (×3.8), Beta LMi (+43%), Epsilon Cet and Meleph.
- **Identity:**
  - The ORB6 labels equal the system labels, or the A/B system was authored from that SB9 orbit.
  - The primary has no remaining composite spectrum. BY Dra's 6-day pair sits inside A,
    while the system's second member is the wide BY Dra C.
  - HD 188088's Aa/Ab orbit passes the Kepler check but belongs inside A, not to A and B.
- **Orientation and plausibility:**
  - SB9 stars 1 and 2 are matched to components by spectral class when SB9 gives both spectra.
  - The more evolved star must be the heavier one. Subra comes out with the giant lighter
    than its Am companion, so it is held, as is HD 174881.

Result: 16 masses in 8 systems. Uncertainties are propagated from the SB9 and ORB6 errors;
GJ 268's 1986 orbit gives no errors, so its uncertainty is unknown. 14 components that already
have masses keep them, and the plan lists the new values as `alternatives`. All of these
agree within about 6%, among them Sheratan, Chamukuy and Delta Equ exactly. `held` lists the
27 rejected pairs with their reasons.

## Temperatures of evolved components (2026-11-20)

`scripts/catalog_sources/giant_temperatures.py` runs last in `author-stellar-companions.py`.
It fills only components with luminosity class I–IV that every earlier source left without
a temperature: 238 of them on 2026-11-20. Audit: `giantTemperatures` in
`catalog-companions-audit.json`. The counts below are from the first run; after the MSC
re-selection (next section) the pass adopts 69, queues 28 for review and models 122.

- **Frozen inputs** (`catalog-work/star-systems/`, SIMBAD IDIA mirror):
  - `giant-temperatures-combined-simbad-20261120`: SIMBAD objects for the HIP/HD
    identifiers of the unresolved records the components came from.
  - `giant-temperatures-combined-atmospheres-20261120`: their `mesFe_H` measurements.
  - `giant-temperatures-class-reference-20261120`: single, non-variable stars (`*`, `RG*`,
    `HB*`, `PM*` and similar; classification quality A–C) with exactly the MK classes that
    were needed. Stored as one median per star (21,703 stars).
- **Measured (44 components):** the median spectroscopic temperature of the unresolved
  combined star.
  - It is adopted only for the component that dominates the combined light:
    - Δm ≥ 2 to every unresolved sibling;
    - the primary carries the single combined spectral type; or
    - a cool F–M giant whose companion is at least two classes hotter.
  - Measurements more than 25% from the component's class temperature belong to another star
    in the same object (a white dwarf or a hot companion), so they are dropped.
  - The retained catalog temperatures are not used, because most are SED fits to the blend.
- **Review queue (18 components):** the measurement disagrees with the class calibration by
  more than 10% (the dwarf sequence by more than 15% where the calibration has no class), or
  the measurements spread by more than 10%. These components get no value, measured or
  modelled. Examples: 3 Boo B and HD 105151 A, which their A-type companions pull about
  1,000 K too hot, and the Cepheids Eta Aql, T Mon and SU Cyg.
- **Modelled (100 components):** the median of the per-star medians for the component's
  class, shown greyed through `stellar_observations.modelled_values.temperature_k`.
  - A class qualifies with at least 10 stars and a 16–84% half-width of at most 10%.
  - A missing class is interpolated only between qualifying neighbours at most one subtype
    apart.
  - The calibration agrees with the 44 measured values to 1.9% (median).
  - Early-A giants and subgiants fail the cut: SIMBAD's A0 III median is a contaminated
    7,750 K.
  - O and B classes are never modelled (`hot-star-temperature-review.json`).
- **Left empty:** 54 O/B components without a dominant measurement, and 22 A–M components
  without a qualifying class.

## MSC re-selection for naked-eye stars (2026-11-20)

`catalog-companions-msc.json` was re-selected from the same MSC archive
(`newmsc-20260619.tar.gz`, identical SHA-256) with the same rule: complete MSC systems with
an exact HIP of any catalog row. Naked-eye rows now count too. The earlier 191 systems are
verbatim; `reselectionExcludedWds` lists what was left out and why.

- **Added:**
  - 507 WDS systems, which author 385 new systems (369 naked-eye only) and 1,116 new pool
    records. No existing system or record changed.
  - Orbits: 745 → 999 systems with solutions, 809 → 1,142 orbits.
  - Held ORB6 pairs: 379 → 245 (134 are now inside an MSC hierarchy).
- **Excluded:**
  - 82 systems that touch a reviewed or held naked-eye parent; those reviews keep precedence.
  - 66 whose MSC hierarchy would replace a composite, ORB6 or SB9 system authored on
    2026-11-20. They were added on 2026-11-26; see the next section.
  - 2 that would only add orbits to reviewed CNS5 systems (a duplicate GJ 564 orbit, and a
    grade "5?" 640 kyr orbit for GJ 649.1).
- **Spectral class conflicts:** for batch-admitted naked-eye rows, MSC's compiled class can
  contradict the row's SIMBAD MK type.
  - A conflict is a different class letter or luminosity class, or an MSC I/II class for a
    SIMBAD type without one. A truncated MSC field is not a conflict.
  - A measured temperature picks the class it fits; otherwise SIMBAD's type stays.
  - All 55 conflicts are in `mscSpectralConflicts` for review (72 Psc A keeps F4V((Sr)) over
    MSC F4II; HD 158704 A keeps B9pHgMn over B9Iab; Bunda A stays K0III against MSC A7V
    pending review).
- **GCVS pulsation classes:** an O or B member no longer blocks assigning a Cepheid, Mira,
  semiregular or RV Tauri class to a system's single evolved component. Delta Cep Aa is a
  Classical Cepheid again (C is B7IV); VV Cep A gains Semiregular variable.
- **Parallax of unresolved members:** in the re-selected systems (`reselectedWds`), unresolved
  members share the source object's own catalog astrometry, with its errors, when that
  parallax is precise to 10%.
  - MSC's value is kept when it is binary-aware: `dyn`, `orb`/`ORB`, `bib` or `DR3N`.
  - It is also kept when the row's parallax is poor (16 Sgr: 0.06 ± 0.32 mas).
  - 476 records changed; 65 moved by more than 5% (103 Tau: MSC DR2 5.42 mas → EDR3
    2.11 ± 0.14 mas, which fits its B2V class).
  - Older systems keep MSC's parallax, because reviewed astrometry and motion depend on it.
- **Delta Cep Aa:** reviewed override F5Iab: (`catalog-companions-overrides.json`). The B7-8
  part of SIMBAD's F5Iab:+B7-8 is C, not Ab.
- **Pinned checksums:** the snapshot hash (it changed again when `reselectedWds` was added) in `famous-cluster-stars/astrometry-review.json` and
  `motion-review.json` was updated (their MSC branches are verbatim), and with it their
  entries in `shared-enrichment/source-manifest.json`.

## MSC reconciliation of batch systems (2026-11-26)

The 66 WDS systems held back on 2026-11-20 are now in `catalog-companions-msc.json` (same
archive and SHA-256, archive order, the 698 earlier systems verbatim) and in `reselectedWds`.
Their MSC hierarchies replace 33 composite, 25 ORB6 and 8 SB9 systems. MSC has the real WDS
labels, individual V magnitudes and per-component classes; the batch splits had guessed A/B
labels and, for 24 primaries, empty cards.

- **Record IDs are kept.** `msc-batch-reconciliation.json` puts each earlier component's ID on
  the MSC component it is (67 IDs, 7 of them in the published sitemap). Identity, in order:
  - the same catalog record, or the earlier record's individual SIMBAD object (61 Cet B, Eta Mus B);
  - the MSC orbit row citing the SB9 system or ORB6 reference, else the MSC subsystem with the
    same period (2%);
  - the same WDS label, else the first leaf of that label's MSC branch;
  - for a composite part, the nearest MSC component of the same spectral class.
- **Spectral types:** an earlier component spectrum fills an MSC component without one only
  with reviewed evidence (7, e.g. FF And Ab M1Ve and Eta Mus Ab B7III, both double-lined pairs).
  MSC's own type is never replaced, except 26 Aur, whose composite A2.5V+F6III lists the giant
  second: A is G3III and B A2V, as in MSC.
- **Wrong values retired** (`reviewed-data-retirements.json`, marked `msc-batch-20261126`):
  - FF Aql Ab "F8Ia" (and its modelled temperature) and Gamma1 Sgr Ab "G2Ib": the single-lined
    SB9 entries list the Cepheid's own spectral range, not a companion.
  - Automatic labels that name another WDS component ("HD 29104 B" is MSC Ab) and subtypes or
    models derived from superseded types.
- **Kept with scope:** shared parent astrometry and system RV of 42 earlier records, which MSC
  does not adopt, as `batch-split-before-20261126` catalog sources.
- **Rule fixes found on the way** (all MSC systems; additive except where noted):
  - A leaf without an MSC component row joins its exact catalog row (Eta Ori B) instead of a
    blank duplicate.
  - `E*` (eclipse-time variation) counts as physical, like `E` (V505 Sgr Aab–Ac).
  - The hierarchical root outranks a trapezium group with the same primary (Sigma Ori keeps B).
  - The naked-eye component snapshot fills MSC components by WDS or SIMBAD name; its V never
    replaces MSC's (e Gem B: SIMBAD 9.05 is too faint for G4V, MSC 7.8 fits).
  - Definite white dwarfs ("WD", DA4, DC) get the white-dwarf type; "WD?" stays a star.
  - A row's own type wins over MSC's when it is within one subtype and adds the luminosity
    class (FF And Aa M1Ve, AB Dor Aa K0V).
  - Giant temperatures: the combined composite itself can show the hot companion when MSC puts
    it in another branch; such evidence only adds a clean measurement (12 Mus Aa, V1334 Cyg Aa).
- **Orbits** (`author-stellar-orbits.py`): in MSC systems an SB9 orbit goes to the MSC pair that
  cites it or has its period, never just the first two components; 14 orbits drawn on the wrong
  pair are gone (HD 895's 6-day Ca–Cb orbit was on A–B). An ORB6 pair whose MSC period is off by
  over a factor two moves to the one subsystem with its period (Eta Ori's 9.4-yr orbit is Aab–Ac;
  Xi Tau, HD 197226, UX Ari, 74 Cyg). Orbits: 1,142 → 1,155.
- **Result:** 1,643 systems (unchanged count), 3,843 → 3,907 components; no record removed;
  preservation passes against the working pool and HEAD.
- **Blended catalog rows** (rule below): in 116 MSC components (19 here), the catalog row matches
  MSC's "A" while a close B (< 1") has no component row.

### Catalog rows blended with a close companion (2026-11-26)

`author-stellar-companions.py` treats a catalog row as the light of both stars when it matches an
MSC leaf whose partner within 1" has no MSC component row and no catalog row of its own.

- **Always withheld:** luminosity and radius, which include the companion's light.
- **Withheld unless the leaf is at least 2 mag brighter in V** (MSC subsystem magnitudes; an
  unknown difference counts as not dominant): temperature, [Fe/H], mass and age.
- **Kept:** a temperature the row estimated from the leaf's own spectral class (J Cen A, Lambda
  Lup A), spectral type (MSC gives it per component), astrometry, and any value a later reviewed
  pass adopts for the component (overrides, reviewed literature, physical reviews). A reviewed
  component can keep a named pair value with `keepsPairValues` (12 Per A's [Fe/H]).
- **Shown:** the withheld values stay in the row's own catalog source, greyed, and its scope says
  why, e.g. "Measured on 72 Peg A and B together. B, 0.57″ away and 0.44 mag fainter in V, is not
  separated in this source, so its light is included." The luminosity, radius and temperature
  cards show the same scope.
- **Effect:** 87 records change: luminosity 66, radius 67, temperature 54 withheld and 14 replaced
  by the component's own class value (Psi Sgr A G8III: 5,682 K with its A9 companion, now
  4,810 K), [Fe/H] 25, age 3; Alpheratz A takes Piccotti's orbital-parallax mass (3.45 M☉).
- **Preservation:** per-run snapshot sources (`constellation-motion-before-20261019` and similar)
  no longer repeat a withheld value; the guard accepts that while another retained source of the
  record holds it unchanged.
- **Batch sources checked for component values:** Söderhjelm (1999) mass ratios (5 pairs),
  Piccotti et al. (2020) (6), Malkov et al. (2012) (system mass sums only), Gaia DR3 NSS (no A–B
  orbit), SIMBAD component objects (17 pairs, no measurements). Temperature, luminosity, radius
  and [Fe/H] of individual components come from per-system papers, as for 12 Per.
- **Batch masses** (`reviewed-dynamical-masses.json`, the 2026-11-20 SB9 + ORB6 rule): HD 158614 A
  0.976 ± 0.050 and B 0.906 ± 0.045 M☉ (Kepler check within 2%; Piccotti agrees). Held: V819 Her
  and Psi Sgr (B is a pair, and the Kepler check fails), HD 189340 (i = 17°, sin³i uncertain by 25%),
  HD 3443 (orientation unproven). Not adopted from Söderhjelm: HD 2475 (mass ratio 1.01 makes the
  brighter star lighter), HD 84121 (A is a Gaia 3-day double-lined pair), Kappa Peg (B is Ba+Bb;
  Muterspaugh et al. measured A directly), HD 189340 (his 9.7-yr orbit is superseded by 4.87 yr).

### 12 Per component review (2026-11-26)

Per field, the most accurate published value
(`literature-components/12-per-20261126-selected.json`, hashed PDFs):

- **Masses:** 1.382 ± 0.019 and 1.240 ± 0.017 M☉, dynamical, from the CHARA orbit of
  Bagnuolo et al. 2006 (1.3%; supersedes Barlow et al. 1998, 2.7%). They match Kepler's law for
  our orbit at the Hipparcos parallax to 1%.
- **Temperature, radius, luminosity:** Barlow, Scarfe & Fekel 1998 Table 4 (6125 ± 80 and
  5800 ± 70 K; 1.58 ± 0.05 and 1.37 ± 0.04 R☉; L from M_bol 3.47 and 4.00 with the IAU zero
  point). They replace A's unresolved-pair values (6103 K, 5.37 L☉, 2.07 R☉), which stay as a
  retained source. Spectroscopic temperatures (Smalley 2002, Leushin 2008) have larger errors.
- **V:** Barlow's absolute magnitudes plus the orbital distance modulus (5.42 and 5.99; their
  measured ΔV = 0.57 ± 0.02), replacing MSC's 5.50 and 5.90.
- **B spectral type:** G1.5 V (Barlow). A keeps SIMBAD's F9 V (Abt 2009).
- **Age:** 1.12 Gyr from tracks (Leushin & Kuznetsov 2008), model-derived.
- **[Fe/H]:** A keeps Maldonado et al. 2012's +0.21; no component value with a stated solar zero
  point exists for B.
- **System RV:** −23.035 ± 0.042 km/s (Pourbaix 2000, SB9 136 orbit 2) for both stars in
  `bright-stars/gap-motion-review.json`, so the system now moves.
- **Not changed:** distance stays at Gaia EDR3 (41.80 ± 0.34 mas). The orbital parallax
  41.19 ± 0.21 mas is more precise, but catalog distances have no reviewed path for it yet.

### Kappa Peg and V819 Her component masses (2026-11-26)

Both are triples whose B is a close pair, so batch orbits cannot split them. One dynamical mass per
star, the most precise published (`literature-components/*-20261126-selected.json`, hashed PDFs):

- **Kappa Peg:** A 1.391 ± 0.044, Ba 1.616 ± 0.049, Bb 0.835 ± 0.026 M☉ from the combined
  CHARA/MIRC-X, PHASES and velocity fit of Gardner et al. (2021, Table 5). Muterspaugh et al.
  (2008) give 1.533, 1.646 and 0.825 M☉ at 34.57 pc; the combined fit's 33.88 pc lowers A by
  2.1σ. Gardner's text quotes 0.814 ± 0.046 M☉ for Bb, matching neither table column.
- **V819 Her:** A 1.954 (+0.072/−0.068) M☉ from the joint astrometry, eclipse-timing and velocity
  fit of Akar & Baştürk (2026), with no external mass input; Ba 1.469 ± 0.040 and Bb
  1.090 ± 0.030 M☉ from Muterspaugh et al. (2008), the only individual inner masses. Akar's inner
  sum (2.721 ± 0.055 M☉) is 1.7σ above Muterspaugh's; with Muterspaugh's mass ratio it would give
  1.562 and 1.159 M☉, recorded as caveats.
- **V819 Her components** (Scarfe et al. 1994, Table 6 and Section 4; ADS scans hashed): A is
  G7 III-IV from KPNO spectra matched to HR 5823 (Van Hamme et al. 1994 give G8 IV-III from
  colours). It replaces F7V, SIMBAD's unreferenced type of the composite spectrum, which also made
  A "Main-sequence" and gave it a dwarf class temperature. Temperatures from log Teff, luminosities
  from M_bol with the IAU zero point (4.74; the paper used 4.71), radii (Ba, Bb from the light
  curve and orbit; A model-iterated and less accurate), system age 1.5 ± 0.3 Gyr (tracks). A:
  4,898 ± 135 K, 17.9 L☉, 5.82 R☉; Ba: 6,761 ± 467 K, 7.31 L☉, 1.866 R☉; Bb: 6,166 ± 994 K,
  1.98 L☉, 1.263 R☉. Ba and Bb's temperatures replace class estimates. Luminosities use Scarfe's
  68.8 pc; Akar & Baştürk's 71.0 pc would raise them about 6%.
- **Not changed:** distances (orbital parallaxes have no catalog path yet); Kappa Peg's
  temperatures, luminosities and radii (no paper derives them per star).

### Leepwal (zeta Cen) modelled components (2026-12-01)

Waisberg & Katz (2026, RNAAS 10, 345) resolved the 8-day SB9 793 pair in one archival
VLTI/GRAVITY epoch (2019): K-band flux ratio 51.4 ± 0.1%, separation 2.2 mas. MIST isochrones at
the Sco–Cen age (16 ± 2 Myr) fitted to each star's absolute K give A 8.9 ± 0.2 M☉, ~22,100 K,
~4.8 R☉ and B 7.0 ± 0.1 M☉, ~20,000 K, ~3.7 R☉ (`literature-components/leepwal-20261201-selected.json`).

- **Shown as modelled:** a reviewed field with `"modelled": true` (mass, temperature, radius) goes to
  `stellar_observations.mass_model` / `modelled_values`, so the card greys it with the scope as
  tooltip; a model mass never fills `mass_solar`. Stefan-Boltzmann luminosity is not derived from
  modelled inputs, which would present a model output as a measurement.
- **Orbit:** `reviewed-constellation-orbits.json` keeps the SB9 elements and adds the paper's
  a = 0.20 au (Kepler with the model total mass) flagged by `axisModel`, which greys the axis. The
  SB9 solution is retained under `superseded` in the orbit audit. Not adopted: Wikipedia's i ≈ 60°,
  from Popper's (1943) minimum mass; Maury (1922) implies i ≈ 90° and a TESS heartbeat fit 28°. One
  epoch cannot fix the inclination or node; a dynamical mass needs further interferometry.
- **View from above:** the system card draws any pair with a positive axis and an eccentricity from
  above, and uses that view when the sky projection lacks inclination, node or ω convention
  (Leepwal plus 60 catalog pairs, 57 of them MSC orbits whose ω component is unknown).
- **Orbit replay tool:** a star without a measured mass may use its published model mass
  (`mass_model`); the tool greys modelled masses and a modelled axis, with their scope as tooltip,
  until the reader changes them. This adds Leepwal A–B and 49 Lib Aa–Ab.

### ET UMa components (2026-12-01)

ET UMa (HD 89822) is an 11.6-day double-lined pair that the CHARA Array resolves; the catalog
already ships its VB+SB2 orbit (ORB6 grade 1, CIA2022e). Lester et al. (2022, AJ 164, 228, Table 3;
`literature-components/et-uma-20261201-selected.json`, hashed PDF) give each star's own values, which
fill the blanks left when the naked-eye row was split:

- **A (HgMn):** 2.779 ± 0.153 M☉ dynamical, 3.16 ± 0.11 R☉, 10,260 ± 100 K, 101.0 ± 8.0 L☉,
  [M/H] +0.11 ± 0.04.
- **B (Am):** 1.708 ± 0.094 M☉ dynamical, 1.73 ± 0.06 R☉, 7,860 ± 140 K, 9.7 ± 1.0 L☉,
  [M/H] −0.05 ± 0.07.
- **Method:** masses from K1, K2 and the interferometric inclination; temperatures and log Z from
  Doppler tomography against scaled-solar model spectra; radii from SED angular diameters;
  luminosities by Stefan-Boltzmann. log Z is shown as [M/H], with the caveat that both stars are
  chemically peculiar, so it is a surface abundance, not a bulk metallicity.
- **Checks:** the radii follow from the angular diameters at the 101.1 pc orbital distance, although
  the text names Gaia DR3 (103.8 pc would give 3.25 and 1.78 R☉). Stefan-Boltzmann reproduces A's
  luminosity (99.7 L☉) and B's within 1σ (10.3 L☉).
- **Retained:** the composite row (A1:VpSiSrHg, 11,000 K, 2.74 M☉, 102 L☉, [Fe/H] +0.10, V 4.93)
  stays as the naked-eye source of A; V stays system-scoped.
- **Not adopted:** the 315 Myr age, the closest track point to a primary that lies off both model
  grids; a spectral type for either star (the paper classifies neither); individual V (only the
  6500 Å ratio 0.18 ± 0.07 and the H-band ratio are published).
- **Not changed:** distance (Bailer-Jones 103.6 pc; the orbital 101.1 ± 2.0 pc agrees within 1.2σ).
  With the catalog parallax, the orbit's axis in au gives 8% more total mass by Kepler's law than
  the dynamical sum, which does not depend on distance.

## Subtype labels of split catalog rows (2026-12-01)

A catalog row that becomes several components used to lose its SIMBAD/GCVS labels: each component
took luminosity classes from its own spectrum, and the row's other labels survived only in the
retained source record, not on any card (195 components showed no label although their row had some).
`scripts/catalog_sources/component_subtypes.py` now runs last in `author-stellar-companions.py` and
places each label of a split row (current rows and retained earlier records):

- **Luminosity classes** (Main-sequence, Giant…): not carried; each component keeps its own.
- **Pair labels** (spectroscopic binary, eclipsing binary, ellipsoidal, RS CVn): both stars of the
  innermost pair with evidence for the label, among the stars the row did not resolve. Evidence: an
  orbit under 10 years, or a spectroscopic orbit (SB9, Gaia NSS, measured velocities) for a
  spectroscopic binary; else an MSC subsystem code (S1/S2, or E for eclipses). Without such a pair the
  label stays on the catalogued star and is listed for review.
- **Spectral-range classes** (Beta Cephei, Delta Scuti, Be star, Alpha² CVn, red giant, Mira…): the
  one component whose own spectrum fits the class, when every other member's spectrum rules it out or
  the member is fainter. A spectrum with the right letter but no stage (X Oph A, M0-8e) can still be the
  source, so the label waits for review.
- **General classes** (variable, pulsating, eruptive, rotating, irregular, emission-line, young):
  the component at least 2 mag brighter in V than every other member of the row. A single-lined
  secondary of unknown V counts as fainter.
- **Interacting classes** (cataclysmic, X-ray binary, symbiotic) and anything ambiguous: not
  assigned. They stay in the retained source record and in `subtypeReviewQueue` of
  `catalog-companions-audit.json`. Each assigned label records its rule and evidence under
  `componentRecords.<id>.sourceSubtypes`.
- **Resolved members (2026-12-21):** an orbit of 1" or more separates two stars only when they are on opposite sides
  of it. A wide AB-C orbit used to count A and B as resolved, so pair labels missed the second star (Wurren Ab, Propus Ab)
  and one star took labels of blended light (41 Ara Ba emission-line, Ashlesha A rotating; both now in the review queue).
- **Reviewed component:** `REVIEWED` in `component_subtypes.py` gives a label to the one star a publication names. HD 9770 B is itself the 0.48-day
  eclipsing binary BB Scl (Cutispoto et al. 1997), so A does not carry "Eclipsing binary".
- **Withdrawn MSC companion (2026-12-21):** Wasat Ab. It rested on one velocity orbit of 6.1 years (SB9 442, grade 2) that Abt & Levy (1974) could not
  confirm. The orbit needs at least 6 M☉, and neither a lunar occultation nor interferometry found a companion (Rowan et al. 2025, arXiv:2512.02116).
  `mscSubsystem` in `reviewed-companion-withdrawals.json` keeps that MSC row out of the hierarchy. Wasat A now shows its own V, position and motion.
  `rejectedLabels` there drops SIMBAD's "Spectroscopic binary" from Wasat A, which rests on the same orbit.
- **Guard:** `catalog:preservation` fails when a split row's label is on no component of its system
  and not in the review queue (1,197 such labels before this change).
- **Effect:** 1,558 labels on 1,194 components; only `subtypes` changed. Pair labels on both stars
  1,310, the dominant component 109, the fitting spectrum 79, the catalogued star only 60. Components
  without a label although their row had some: 195 → 49. Examples: Pleione Aa (Be star, chemically
  peculiar, eruptive, irregular), Epsilon Per Aa (Beta Cephei), Algol Aa and Ab (eclipsing), Furud
  Aa (pulsating; Aa and Ab spectroscopic). Some "Giant" labels give way to the more specific "Red
  giant". Review queue: 336 entries in 241 systems, such as Spica and Eta Ori (several stars fit
  Beta Cephei), Mizar and 74 Psc (no dominant star), X Oph (Mira: A has no luminosity class), UX Ari
  (cataclysmic, probably a SIMBAD misclassification) and Furud's retained "Cepheid variable", which
  a B2.5V star cannot be.

## Reviewed MSC parallaxes (2026-12-01)

In the older MSC systems, unresolved members take MSC's compiled parallax, without an error.
For 32 members it differed from the catalog row's own parallax by more than 1σ. Each case was
checked against Gaia DR3 (with RUWE, for the star and its wide companions), Hipparcos 2007,
the MSC notes and the literature.

- **The row's own value is often the problem.** 14 of the 32 own values are the bright
  primary's Gaia DR3 parallax with RUWE 2–9, distorted by the companion (Sigma Cet A 43.38 mas;
  its companion B 37.19). A wide single companion's DR3 parallax is usually the best distance.
- **Reviewed values:** `catalog-work/star-systems/reviewed-msc-parallaxes.json`, applied
  where `author-stellar-companions.py` places unresolved members.
  - Gaia values are read by `source_id` from `msc-parallax-gaia-20261201.csv`, taken from the
    ARI Heidelberg mirror (the ESA TAP returned a web page). Hipparcos values come from
    `naked-eye-stars/hipparcos.csv`.
  - `mscParallax` stops the build if the MSC snapshot changes under a review.
- **Replaced (11):**
  - Albireo A: Hipparcos 7.51 ± 0.33 instead of MSC's DR2 9.95. This agrees with the Aa,Ab
    orbital parallax of 7.75 ± 1.2 ([Drimmel et al. 2021](https://arxiv.org/abs/2012.01277)).
    B is very likely unbound, so its parallax is not used.
  - Rho Her: B's DR3 8.911 ± 0.078. Wasat: B's DR3 53.951 ± 0.045. Nu Cet: B's DR3 8.696 ± 0.021.
    Sigma Cet: B's DR3 37.188 ± 0.019.
  - Pleione: its own DR3 7.241 ± 0.126 (RUWE 1.3).
  - Furud, Epsilon Per and Kaffaljidhma: Hipparcos 2007.
  - Delta Cep: MSC's 3.36 is the DR2 parallax of companion C (HD 213307); its DR3 value
    3.454 ± 0.051 is adopted (290 pc).
- **Kept, with the source's error added (11):** Polaris (B's DR3 7.287 ± 0.018, the distance
  [Evans et al. 2024](https://arxiv.org/abs/2407.09641) adopt), f Eri, Ashlesha, Mizar, Kappa Cen,
  Xi Pav, Tania Australis, Delta Cen, Sheliak, Alsephina, and Shaula (112 ± 5 pc,
  [Tango et al. 2006](https://arxiv.org/abs/astro-ph/0605311)).
- **Kept as they are (4):** Mintaka (companion C's DR3 2.62 agrees), Theta1 Tau, and Theta1 Ori
  A and D.
- **Orbital solutions outrank single-star solutions.** A Gaia DR3 orbital solution
  (`msc-parallax-gaia-nss-20261201.csv`) or a Hipparcos orbital solution models the
  star's wobble. Hipparcos marks these with 1997 MultFlag O and 2007 solution type 75; the rows are
  frozen in `msc-parallax-hipparcos-20261201.csv` from the VizieR IDIA mirror. A single-star
  solution of the same star does not model the wobble.
- **Second pass, per star:**
  - Lambda Mus: the Gaia DR3 orbital solution (474-day period, significance 48) gives
    24.008 ± 0.063 mas. This replaces the Hipparcos 2007 value adopted in the first pass. The
    Hipparcos orbital solutions are 3–5σ higher.
  - Beta Ret: the Hipparcos 2007 orbital solution, 33.49 ± 0.53, for the 5.2-year orbit. Gaia
    DR3 has no orbital solution for it.
  - G 202-45: the Hipparcos 2007 orbital solution, 124.12 ± 1.16, for the 3.7-year orbit. It
    replaces MSC's Gaia DR2 value.
  - Epsilon Her: Gaia DR3, 19.764 ± 0.155. It agrees with Gaia DR2 and Hipparcos 1997 (20.04);
    Hipparcos 2007 (21.04) is the outlier. The 4-day orbit is too small to matter.
  - Fang: Hipparcos 1997, 7.10 ± 0.84 (141 pc). Gaia DR3's 9.67 would put this Upper Sco
    member 40 pc in front of the association, and the Hipparcos 2007 solution is stochastic. A
    co-moving Upper Sco star 177″ away has 6.19 mas.
  - G 237-78: MSC's orbital 103 mas is kept, because Hipparcos does not model its 7.4-year orbit.
  - Alula Australis A and B: MSC's dynamical 120.6 mas is kept. The catalog row's 114.49 is a
    Gaia DR2 value for this 2″ binary that DR3 dropped, and Hipparcos has no parallax for it.
  - Both kept values are listed as `keep` and still guarded against drift.
- **Orion Belt: robust beats formally precise** (the user's decision).
  - Alnitak: 387 ± 54 pc. Hummel et al. 2013 ([arXiv:1306.0330](https://arxiv.org/abs/1306.0330))
    derive an orbital parallax of 3.4 ± 0.2 mas (294 pc), but "regard the photometric distance as
    more robust than the orbital parallax" and adopt 387 ± 54 pc. MSC's dynamical 3.07 and
    Hipparcos 2007's 4.43 are not used. The Orion Belt stars around Alnitak in Gaia DR3 lie at
    2.58–2.72 mas.
  - Mintaka A and C: 381 pc, from companion C's Gaia DR3 parallax, 2.624 ± 0.054 mas (RUWE 1.11).
    Oplištilová et al. 2023 ([arXiv:2301.10290](https://arxiv.org/abs/2301.10290)) find that it
    "constrains the distance of the system to (381 ± 8) pc".
  - Alnilam: 384 ± 8 pc, the preferred distance of Oplištilová et al. 2025
    ([arXiv:2507.02276](https://arxiv.org/abs/2507.02276)), the median distance of Orion OB1b.
    It replaces Hipparcos 2007's 1.65 ± 0.45 mas (606 pc). Alnilam is not in an MSC system, so it
    uses `landmark-stars/distance-overrides.csv`. The pinned position and motion in
    `shared-enrichment/reviewed-objects.json` were refreshed from the rebuilt row.
  - Effect: Alnitak 326 → 387 pc, Mintaka 383 → 381 pc (C 389 → 381 pc), Alnilam 606 → 384 pc.
    Alnitak leaves the "Nearest O-type stars" top list.
  - Fix found on the way: the landmark builder appended the retired bright archive's notes
    whenever they differed from the row's. For a shared reviewed object those archive notes are
    an older copy of the review's own notes, so Alnilam showed both. They are no longer appended.

## Alnilam physical parameters (2026-12-01)

Alnilam had only a mechanically selected spectroscopic temperature (28,000 K). Its mass,
23.61 ± 4.35 M☉, was a Hohle et al. 2010 evolutionary-model median, inherited from the
discarded bright-star catalog and based on the rejected 606 pc Hipparcos distance. It had no
luminosity or radius. It now uses the self-consistent compromise model of Oplištilová et al.
2025 ([arXiv:2507.02276](https://arxiv.org/abs/2507.02276), Table 5). That study combines VLTI
interferometry, spectroscopy and the SED at the adopted 384 pc:

- **Temperature:** 24,985 ± 1,000 K. It agrees with their SED fit (24,880 K) and with Code et
  al. 1976's angular-diameter and bolometric-flux value (24,820 ± 920 K). The catalogued NLTE
  values, 24,670–28,000 K, stay as alternatives; the hotter ones do not fit the measured angular
  diameter and flux at 384 pc.
- **Luminosity:** 271,000 ± 38,000 L☉, from the observed flux.
- **Radius:** 27.36 ± 1.5 R☉, the equivalent radius of the rotating star (polar 22.3,
  equatorial 33.6).
- **Mass:** none measured; 28.42 ± 2.0 M☉ is shown greyed as a model value
  (`stellar-observations.json` `mass_model`). In the paper it is a free parameter of the PHOEBE2
  rotating-star model, tied to the fixed log g and the assumed 384 pc. The paper calls it "not
  well-constrained" by spectroscopy and "certainly correlated with the distance", its own fits
  span 20–29 M☉, and the ±2.0 has no stated method. Alnilam is single, so no dynamical mass
  exists. The shared review withholds `mass_solar`, and the Hohle et al. 2010 evolutionary mass
  stays retired in the ledger.
- **Where it lives:** the hot-star review record `* eps Ori`, which keeps the rejected SED fit
  and records the superseded 28,000 K selection, and the shared object `* eps Ori`, with a
  `literatureReview` for the mass. The study also rules out the suspected companion.
- **Brightness in the app:** Alnilam is drawn from M_V −6.23 (V 1.69 at 384 pc, no extinction
  correction, as for every star). That makes it the most luminous Belt star in V, which is
  correct. Before the distance review it was drawn at 606 pc, a magnitude too bright.

## Review fixes (2026-12-01)

- **UX Ari:** SIMBAD's `CV*` gave it "Cataclysmic variable". GCVS classifies it RS (RS CVn): a
  detached, chromospherically active K0IV binary has no accreting white dwarf. New rule in
  `gcvs_contradicted`: a GCVS RS or BY type rules out a cataclysmic variable. UX Ari is the only
  star affected. Retired in the ledger.
- **Furud:** its western-constellation record retained from before the 2026-10-26 temperature
  review still said "Cepheid variable" (B2.5V; GCVS does not list it). Retired in the ledger, so
  generation strips it from shipped records.
- **Bunda (xi Aqr):** SIMBAD adopts Houk & Swift 1999's K0III; nine other classifications
  (1955–1975) give A6V–A7IV, the colours are B−V 0.17 and V−K 0.44, and both measured
  temperatures (7,691 K, Erspamer & North 2003; 7,925 K, Zorec & Royer 2012) fit A7V, as does MSC.
  Shared review `* ksi Aqr`: A7V, 7,925 K (the batch rule's choice, newest within 10% of the
  median), [Fe/H] −0.03. K0III, the "Giant" label and the K0III-calibrated 4,810 K are retired.
- **Upsilon1 Pup:** WDS J07183-3644 has only AB at 239″, BC and CD. SIMBAD's composite
  B2V+B3IVne (Houk 1982) is A + B, and B is Upsilon2 Pup's own record. Shared review
  `* ups01 Pup`: B2V (Hiltner et al. 1969); the star is not split.
- **HD 112014 and 31 Cyg:** reviewed `compositeLabels` Ba/Bb (HD 112014 is WDS B; A is HD 112028)
  and Aa/Ab (31 Cyg carries WDS J20136+4644Aa,Ab; 30 Cyg is D). The optional `componentIds` keeps
  the earlier record IDs. The Aa/Ab labels let ORB6's interferometric 10.04-yr orbit (Mason 2013)
  replace the SB9 elements of the same pair.
- **Spectroscopic-binary label with a visual orbit:** a visual orbit whose period matches the
  system's SB9 orbit within 5% is spectroscopic evidence for the pair (31 Cyg Ab, 58 Per B,
  VV Cep B, 51 Tau Ab, HD 172088 B). Short inner SB9 pairs (77 Cyg, 20 Leo, 96 Her) do not label
  the wide companion.
- **Shared reviews in the naked-eye catalog:** `author-naked-eye-stars.py` now applies them to
  its own rows too. Only Bunda and Upsilon1 Pup are affected.

### Held dynamical masses, reviewed (2026-12-01)

None of the five held systems has a robust individual mass, so none is adopted. Kepler totals use
the adopted orbit and parallax.

- **Psi Sgr:** the total of the three stars is 5.1 M☉ (SOAR 2025 orbit, Gaia EDR3 10.67 mas).
  The mass ratio conflicts: SB9 (Fekel 1975) makes A heavier (q = 0.72), while the three-star
  study (IAU Colloquium, A 2.7, Ba 2.1, Bb 1.7 M☉) makes B heavier. The orbital parallax
  (9.49 ± 0.29 mas, Piccotti et al. 2020) is 2.6σ from Gaia.
- **HD 189340:** the total is 1.6 M☉ at Hipparcos 45.04 mas, too low for F8V + F7V. Piccotti's
  parallaxes span 39.6–46.9 mas (the Gaia value differs by 3σ), and SB9's q ≈ 1 contradicts
  Δm = 1.5 mag.
- **HD 3443:** the total is 1.80 ± 0.16 M☉ (grade-1 orbit, Hipparcos 64.93 mas). SB9's q = 0.74
  contradicts Δm = 0.34 mag, and catalogs disagree on which letter is the brighter G star. The
  Andrade 2019 masses (0.915/0.864) are dynamical-parallax values from a mass–luminosity relation.
- **HD 2475:** the total is 2.14 M☉ (grade-1 orbit, Hipparcos 31.06 mas) for two near-equal F9
  dwarfs (Δm 0.17). No spectroscopic orbit gives a mass ratio; Söderhjelm 1999's astrometric
  ratio makes the brighter star lighter.
- **HD 84121:** the outer orbit (Tokovinin 2015, 10.63 yr) gives 5.2 M☉ for three stars.
  Waisberg et al. 2023 (VLTI/GRAVITY) resolve the inner pair in the companion, 1 + (2+3), which
  matches MSC's A, Ba, Bb (the earlier note put the inner pair in A). Individual masses there
  are isochrone values that could not be checked against the paper's table.

## Alnitak temperature (2026-12-01)

Alnitak's catalog row and its Aa component showed 17,188 K, 30,119 L☉ and 19.57 R☉. These came
from the McDonald et al. 2012 zero-reddening broadband SED fit (2012MNRAS.427..343M) to the
unresolved system, far too cool for an O9.7 supergiant. The hot-star temperature review had
missed it, because SIMBAD catalogues the spectroscopic measurements under `* zet Ori A`, not
`* zet Ori`.

- **Catalog row** (`hot-star-temperature-review.json` record `* zet Ori`, applied through
  `reviewed-objects.json`): 31,000 K (de Burgos et al. 2024, 2024A&A...687A.228D). This is the
  newest of the two `* zet Ori A` values in the frozen naked-eye mesFe_h snapshot, both within
  10% of their median; Holgado et al. 2022 gives 30,100 K. The fit's luminosity and radius are
  withheld.
- **Aa** (`reviewed-companion-literature.json`): the same 31,000 K, scoped to Aa. `* zet Ori A`
  is the unresolved Aa+Ab pair, and Ab is 2.2 mag fainter (Hummel et al. 2013, Table 4). The
  luminosity, 332,814 L☉, follows by Stefan-Boltzmann scaling from Hummel's radius of 20 R☉.
  B keeps its own 30,450 K.
- **Retirements:** the fit's three values for `hip-26727` (western and naked-eye) and for
  `bright-alnitak` (the retired bright-star record retained on Aa). Shipped records strip them.
  The frozen retired archive and the McDonald snapshot keep them as evidence.
- **Fix:** the landmark builder refilled missing fields from the retired bright archive, so the
  withheld luminosity and radius came back. A field that a shared review withholds is no longer
  refilled. Rebuilding the archive instead would have pulled in unrelated changes it has
  accumulated since 2026-11-10.
- **Effect of the second pass:** 11 records in 5 systems changed. The largest moves are Fang
  103 → 141 pc, Lambda Mus 39.0 → 41.7 pc and Beta Ret 31.3 → 29.9 pc. Motion pins were
  refreshed for 4 systems.
- **Effect of the first pass:** 68 records in 22 systems changed. Positions, astrometry, the shared system motion
  and 25 absolute magnitudes follow the parallax, and 24 orbits' semi-major axes in AU were
  recomputed. No physical field changed.
  - Pins in `reviewed-constellation-motion.json` were refreshed for the 20 affected systems.
    Only the parallax, its error and the astrometry reference changed.
  - Top lists: Delta Cep at 289.5 pc instead of 297.6 pc.

## Mimosa, Alnitak and Acrux fixes (2026-12-03)

Three problems found while building the "Brightest stars in the sky" list and the Gaia DR4
baseline. The selected source values are frozen in
`star-systems/literature-components/bright-fixes-20261203-selected.json`.

- **Mimosa distance: 85.4 → 108.1 pc.** The catalog used Hipparcos 2007, 11.71 ± 0.98 mas. That
  is a stochastic solution (I/311 `Sn` 1): the single-star model did not fit the 5-year
  spectroscopic binary. Hipparcos 1997 fitted an acceleration solution (I/239 `MultFlag` G),
  9.25 ± 0.61 mas. The Gaia DR4 bright-source parallax, 9.93 ± 0.75 mas (RUWE 2.1), agrees with it,
  and Gratton et al. 2023 ([arXiv:2308.09962](https://arxiv.org/abs/2308.09962), Appendix A) find that
  the interferometric and asteroseismic radii agree with the original Hipparcos parallax.
  - Applied as in the Alnilam case: a row in `landmark-stars/distance-overrides.csv`, and the pinned
    bundle of `* bet Cru` in `shared-enrichment/reviewed-objects.json`. That bundle now carries the
    1997 parallax itself, so position, velocity and parallax agree.
  - The catalog row's luminosity is a McDonald et al. 2012 SED fit made at 85.4 pc. It is rescaled
    to the new distance with the landmark builder's own rule for these fits (15,443.5 → 24,748.3 L☉),
    and the Stefan–Boltzmann radius follows (7.12 → 9.02 R☉). Both describe the unresolved
    Aa+Ab light and appear only greyed on the component cards.
- **Spectroscopic pairs now move.** Mimosa Aa and Ab had no position data or motion. The rule that
  splits SB9 pairs withheld the parent's astrometry and motion, and only naked-eye batch parents
  and Gaia double-lined pairs got the shared system motion back. The unresolved parent of every
  SB9, Gaia double-lined or composite-spectrum pair now passes on its astrometry, with the SB9
  systemic velocity where one was fitted. This adds astrometry and motion to 58 records in
  29 SB9 systems, Mimosa included. No other field changed.
- **Alnitak Ab: V 4.0 → 4.23 ± 0.09; Aa 2.0 → 2.03 ± 0.02** (`reviewed-companion-literature.json`).
  MSC's rounded 2.0 and 4.0 made the system's combined V 1.66, while 1.75–1.77 is measured. The
  Tycho double-star V of the unresolved A (Fabricius & Makarov 2002, 1.90 ± 0.01) is split by the
  interferometric Aa–Ab difference of 2.2 ± 0.1 mag (Hummel et al. 2013). B keeps its measured 3.73.
  The combined V is now 1.72, so Alnitak falls just outside the top 30 brightest, as in the
  standard lists.
- **Acrux B position, and the Acrux distance** (`reviewed-msc-parallaxes.json`).
  - MSC places B only 1.5″ from A. WDS, the Tycho Double Star Catalogue and Waisberg & Katz 2026
    ([arXiv:2603.11194](https://arxiv.org/abs/2603.11194)) give 4″. A and B now take the Tycho
    double-star positions (J2000): B is 4.02″ from A at 112.7°. Moved to J2017.5, A's position lies
    within 0.02″ of both Gaia DR4 bright-source solutions.
  - A review entry may now carry a `position`. It replaces MSC's rounded component position, and
    `msc` guards MSC's own coordinates against drift (`component_position` in
    `author-stellar-companions.py`).
  - Distance: Waisberg & Katz adopt companion C's Gaia DR3 distance for A+B. C (HD 108250) has
    9.396 ± 0.129 mas with RUWE 1.32, added to `msc-parallax-gaia-20261201.csv`. MSC's 10.20 is the
    Hipparcos 1997 component solution. Acrux moves from 98 to 106.4 pc. Its pins in
    `reviewed-constellation-motion.json` were refreshed; only position, parallax, error and
    reference changed.
- **Effect:** 64 component records changed (the 58 above, Alnitak Aa and Ab, Acrux Aa, Ab, B and
  CD). Nothing was removed, and preservation passes. Top lists: Alnitak leaves "Brightest stars in
  the sky"; Acrux stays 13th at 347 ly.

## First Gaia DR4 parallaxes (2026-12-03)

Step 4 of `temp/gaia-dr4-plan.md`, decided on 2026-12-03 after the read-only pilot
(`gaia-dr4/pilot-20261203.json`). The selection is frozen in `gaia-dr4/adopted-parallaxes-20261203.json`,
which `gaia-dr4/pilot.py` writes from the frozen DR4 rows.

- **Adopted: 111 DR4 parallaxes for 114 records.**
  - 52 queued stars whose DR3 and Hipparcos parallaxes disagreed, where DR4 agrees with
    Hipparcos 2007 within 3σ. 30 are DR4 orbit solutions that repair a DR3 parallax a binary had
    biased: HD 150608 moves from 363 to 143 pc, HD 177365 from 114 to 175 pc.
  - 59 nearest-100 stars, where DR4 is clean and more precise. None moves by more than 1%.
  - Three records follow through a shared astrometry bundle: Beta Com, Epsilon Eri and Tau Cet.
- **Held:** the queued stars where DR4 agrees with DR3 only (114) or with neither (8). Also held are
  all `bright_source_astrometry` parallaxes and every DR4 radial velocity. Wezen is the only bright-source
  row that qualified. It stays on Hipparcos, because the catalogs treat a yellow supergiant's own
  parallax as unreliable, and DR4 (1.46 ± 0.29 mas) agrees with Hipparcos within 1.2σ anyway.
- **Value:** the DR4 parallax minus `tentative_parallax_bias`, with the published error. A clean
  solution has RUWE < 1.4 or an NSS significance ≥ 5. Identity follows the approved
  `dr3_neighbourhood` policy, and only the parallax changes; proper motions stay.
- **How it is applied** (`scripts/catalog_sources/gaia_dr4.py`):
  - SIMBAD-based rows (western and naked-eye) take it in `checked_parallax`, by their exact Gaia DR3
    alias, before the distance is chosen. The distance is then the inverse DR4 parallax, recorded as
    `adoptedDistance.parallaxReview`. Gaia DR3 FLAME values used the replaced parallax, so they are not
    adopted (the existing Hipparcos-replacement rule). Values they would have filled are kept under
    `withheldSourceValues`, including radii derived from them. This affects HD 206540 and HD 27026
    (luminosity, radius) and C Pup (mass, age).
  - Every other row takes it after any shared bundle (`adopt_shared_object`). The position moves along
    the line of sight, only the transverse velocity scales, and the absolute magnitude follows. The
    replaced values are kept under `gaiaDr4Parallax`. Published literature luminosities and radii keep
    their own scope. A change above 5% on a row with such values stops the build for review.
  - In the companion pool, a reviewed MSC parallax may name `gaiaDr4`. Fang (Pi Sco) now uses
    DR4 7.289 ± 0.127 mas (RUWE 1.05), which agrees with its Hipparcos 1997 value (7.10 ± 0.84).
    Fang and Cor Caroli had their pins refreshed in `reviewed-constellation-motion.json`; only the
    parallax, its error and the reference changed.
- **Effect:** the 114 records and seven companions that share a system's distance or motion,
  such as HD 23626 B, HR CMa B and Fang Aa2. Nothing was removed, and preservation passes.

## Gaia DR4 parallaxes of bright stars (2026-12-10)

The remaining adoptable stars of the 2026-12-03 pilot, held until bright-star systematics were checked.
`gaia-dr4/pilot.py` writes the selection to `gaia-dr4/adopted-parallaxes-20261210.json`; it is applied like
the earlier ones.

- **Control sample:** 7,982 Hipparcos stars with G < 6.5 that have one probable DR4 match, 6,044 of them with a clean DR4
  solution (not frozen). The median DR4 − Hipparcos 2007 difference is between −0.16 and −0.04 mas in every magnitude bin.
  The scatter, 0.5–0.8 mas, does not grow from G 6 to G 2.5, so it comes from Hipparcos.
- **Adopted: 110 parallaxes for 112 records.** DR4 agrees with the replaced Gaia DR3 value within 3σ and G ≥ 2.5. All of them
  differ from Hipparcos 2007 by more than 3σ or have no usable comparison. The median error falls to 29% of the old one.
- **Held: 12.** Gamma Sge A is one of four sources whose DR4 errors are "much too small" (Hernandez et al. 2026,
  arXiv:2612.03167, section 7.4). Tarazed (G 2.24) is brighter than the control sample can test. Ten stars agree with neither value:
  Theta Psc, h Eri A, 11 Lyn, 30 Mon, Omega Car, HD 94491, HD 125490, HD 135263, Delta Lup and HD 162496.
- **Reviewed: 12 stars whose distance moves by more than 5%.** McDonald luminosities follow the distance squared, and interferometric or
  Stefan–Boltzmann radii follow the distance. HD 190056 keeps its published radius.

  | Star | Distance (pc) | Luminosity (L☉) |
  |---|---|---|
  | HD 49331 | 945.5 → 751.5 | 32,717 → 20,668 |
  | UU Aur | 489.3 → 431.5 | 19,181 → 14,914 |
  | Fulu | 150.1 → 165.0 | 5,278 → 6,381 |
  | Pipirima | 177.3 → 161.7 | none |
  | Delta1 Aps | 191.3 → 207.6 | 3,996 → 4,708 |
  | Chi Pup | 579.9 → 534.0 | 2,891 → 2,451 |
  | HD 130942 | 443.8 → 409.1 | none |
  | HD 51799 | 362.2 → 334.7 | 4,773 → 4,076 |
  | Apamvatsa | 144.0 → 135.1 | 868 → 764 |
  | HD 56779 | 282.1 → 297.3 | none |
  | HD 190056 | 106.6 → 100.9 | 168 → 150 |
  | Tau Gem A | 120.5 → 114.4 | 328 → 295 |

- **Gaia DR3 FLAME values** at a replaced distance are withheld, as before. Psi2 Lup loses its luminosity and radius this way
  (kept under `withheldSourceValues`); others now use Stefan–Boltzmann values. 106 Vir gains a model mass (2.01 M☉).
- **Companions move with their primary:** Gamma Cep B shares A's adoption. Tau Gem B and Epsilon Her Ab take the DR4 value through
  `reviewed-msc-parallaxes.json`. Five systems had their pins refreshed in `reviewed-constellation-motion.json`; only the
  parallax, its error, its reference and the velocity changed.
- **Wording:** a DR4 review now says "differs from Hipparcos 2007 by" above 3σ, not "agrees within".

## Gaia DR4 orbits (2026-12-10)

`gaia-dr4/system-orbits.py` checks every catalog star with one Gaia DR3 ID against the DR4 binary tables, including the `_supp`
tables that hold mainly bright stars. The report is `gaia-dr4/system-orbits-20261210.json`, and the approved selection
is `gaia-dr4/adopted-orbits-20261210.json`, which the companion and orbit scripts read. ESA's lists of rejected and
swapped EclipsingSpectro solutions (DR4 known issues) are applied.

- **Reliability:** DR4 periods were compared with independent SB9 orbits (within 10%, no poor-fit flag). Combined and double-lined solutions agree in
  95–100% of cases, SB1 in 93%, OrbitalAlternative in 86% and Orbital in 77%; many misses are the outer orbit of a triple.
- **DR3 double-lined orbits:** where SB9 confirms the DR3 orbit, DR4 repeats 27 of 30. Where SB9 contradicts it, DR4 repeats none of 8, and all 8 fitted
  poorly in DR3 (goodness of fit above 22). Of the 35 adopted ones, DR4 confirms 18; HD 112014 (SB9), 76 Tau, HD 34557 and HD 38735 (ORB6) have other orbits.
  - **Orbit replaced (3):** HD 45450 (1.79 → 16.80 days), HD 45983 (13.7 → 1,284 days) and HD 153234 (82.1 → 672.6 days).
  - **Orbit withdrawn, companion kept (2):** HD 81157 and Mu Cha. DR4 finds only an astrometric orbit (826 and 484 days).
  - **Companion withdrawn (4):** HD 62226, 4 LMi, HD 115365 and HD 119727. DR4 has no reliable orbit and the DR3 fit was poor (30–48).
    Their former component records are kept in `reviewed-companion-withdrawals.json`; the catalog rows are unchanged.
  - **Unchanged until a literature check (4):** 63 And, 110 Tau, Eta1 Dor and c Lup. DR4 has no orbit, but the DR3 fit was good.
- **New companions (27):** single stars with a double-lined DR4 orbit. Two more are held. Tau1 Aqr's velocities imply at least 47 M☉ for a B9V star, and
  HD 33541's solution gives an A0V star 8.5 M☉. As for SB9 pairs, values measured for both stars together, such as luminosity and radius, stay on
  the system and are not given to a component. Ten model masses that assumed a single star are gone.
- **New orbits for known systems (6):** m Pup (its 2.58 days match MSC's eclipsing 2.57), G Car, Delta Men, HD 24497, V829 Ara and BD+01 1148.
- **Not adopted:** companions known only from a single-lined (391) or astrometric (433) DR4 orbit.

## Omega Lupi system review (2026-12-10)

Omega Lupi (HIP 76552) shipped as a single K3III star with astrometry and V only. It is now the reviewed pair `omega-lupi`:
A is `hip-76552`, B is the new record `omega-lupi-b`. Source rows and decisions are frozen in
`catalog-work/star-systems/literature-components/omega-lupi-20261210-selected.json`.

- **Bound pair:** WDS 15381-4234 (HDO 250), 11.61″ at 28° (J2017.5), a projected 757 AU. Kervella et al. 2022 list B as bound (score 0.87;
  0.82 ± 0.11 km/s against an escape velocity of 2.65 km/s). No orbit is known.
- **Distance: 65.18 pc for both stars**, from B's Gaia DR4 parallax (15.3411 ± 0.0096 mas after the bias correction, RUWE 1.03), like 16 Sgr. A's own
  values scatter: DR2 17.41 ± 0.46, DR3 15.28 ± 0.17 (RUWE 1.83), DR4 14.61 ± 0.10 (RUWE 1.32), Hipparcos 14.92 ± 0.27. The previous distance was 65.37 pc.
- **Motion:** both stars share A's Hipparcos–Gaia long-baseline proper motion and compiled radial velocity.

| Field | A | B |
|---|---|---|
| Spectral type | K4.5III, Landi Dessy & Keenan 1966 (was K3III, Houk 1978) | none published |
| Temperature | 4,112 ± 120 K, FEROS spectrum (AMBRE) | 4,480 K, Gaia DR3 GSP-Phot |
| [M/H] | +0.13 ± 0.10, same spectrum | blank |
| Luminosity | 142.6 L☉, Gaia DR4 FLAME 158.96 moved from 68.82 to 65.18 pc | 0.2075 L☉, Gaia DR3 FLAME |
| Radius | 23.5 R☉, Stefan–Boltzmann | 0.756 R☉, Gaia DR3 FLAME |
| V | 4.33 (unchanged) | 11.16, measured (Mermilliod 1987) |
| Mass | 1.49 M☉, greyed, Kervella et al. 2022 | 0.72 M☉, greyed, mean dwarf sequence |

- **DR3 before DR4 for B:** the DR4 fit needs 0.23 mag of extinction at 65 pc and [M/H] = +0.41. The DR3 fit finds 0.06 mag and +0.13, A's measured value.
- **A's mass is a model value** and uncertain: DR4 FLAME gives 1.0 M☉, but at 68.8 pc, and photometric FLAME masses of giants are not used
  (see "New masses"). No age is given.
- **Corrected article:** it said interferometers had measured A's disk at 40 times the Sun's width. The 40 R☉ rests on a wrong parallax of 8.97 mas,
  and the JMMC catalog of measured diameters has no entry for A. The quoted 3.39 mas would give 23.8 R☉ at 65.18 pc.
- **Open:** A's proper-motion anomaly (10.8σ) may mean a close, unseen companion. DR4 lists no binary solution. VizieR was unreachable for the
  CHARM2, JSDC, Bordé and Cohen diameter tables, so the origin of the 3.39 mas is unchecked.

## LP 804-27 brown dwarf pair (2026-12-31)

LP 804-27 (HIP 79431, `cns5-3975`) shipped as a single M3V star with one planet. It is now the reviewed system `lp-804-27`: A is `cns5-3975`,
and the brown dwarfs are the new records `lp-804-27-ba` and `lp-804-27-bb`. The source is arXiv:2612.27749, submitted to ApJL and not yet accepted
when adopted; check the values again when it is published. Selected rows are frozen in
`catalog-work/star-systems/literature-components/lp-804-27-20261231-selected.json`.

- **Detection:** JWST/MIRI and Keck/NIRC2 (2026) and VLT/NACO (2016) show common proper motion with A. Keck splits the companion into two objects
  0.0705 ± 0.0017″ apart, about 1 AU. They lie 1.97″ and 2.04″ from A, a projected 29–30 AU, and are drawn at A's position.

| Field | Ba | Bb |
|---|---|---|
| Spectral type | T6.5, from its infrared brightness | T7, from its infrared brightness |
| Temperature | 900 ± 150 K, greyed | 800 ± 150 K, greyed |
| Luminosity | log L = −5.24 ± 0.07 | log L = −5.37 ± 0.07 |
| Mass | 0.048 M☉ (50.3 Jupiter masses), greyed | 0.0431 M☉ (45.1 Jupiter masses), greyed |

- **Masses are model values** for an assumed age of 5 Gyr. At 0.5 Gyr the same models give 17 and 15 Jupiter masses.
- **Not adopted:** the outer orbit (400 +160/−140 years) and the dynamical mass of the pair (178 +67/−68 Jupiter masses) rest on a short arc.
  The planet's refined period (109.56 days) waits for the refereed paper or the NASA archive.
- **Motion:** all three share A's Hipparcos–Gaia long-baseline proper motion and Gaia DR4 radial velocity.

## Twenty-five more black holes (2026-12-31)

Added at the user's request from BlackCAT, a 2026 review of accreting black holes (arXiv:2606.19952), the Gaia DR4 papers and MUSE studies: 13 X-ray
binaries, 6 dormant Gaia systems, 2 in NGC 3201, and 4 in other galaxies. Each visible star is component B in Notable distant stars. All but
XTE J1650-500 and Gaia DR4 4072369144058313216 lie beyond the overlay's 10,000 light-years and carry an `outside_radius` reason.

- **Blank masses:** no mass is stored where only a lower limit exists (Swift J1727.8-1613, GRS 1009-45, GS 1354-64, both NGC 3201 systems) or where the
  error is larger than the value (Gaia BH50: 36.4 +41.7/−18.4 M☉; Gaia BH52: 41.4 +120.5/−21.5 M☉). The limits are in the notes.
- **Published ranges** (XTE J1650-500, GX 339-4, H 1705-250) are stored as their midpoint with half the range as the error, like GS 2000+25.
- **Candidates:** Gaia BH50 and BH52. Archival images do not detect their predicted motion and no velocities confirm them.
- **Distances that replace common values:** 4U 1543-475 at 4.6 ± 0.2 kpc from X-ray dust rings (was 7.5; Gaia agrees with the nearer value);
  V4641 Sagittarii at 4.7 kpc from Gaia (was 6.2); M33 X-7 at the app's distance of the Triangulum Galaxy.
- **M33 X-7:** 11.4 M☉ (Ramachandran et al. 2022) instead of 15.65 M☉ (Orosz et al. 2007), whose companion mass of 70 M☉ was too high.
- **Disputed distances:** GS 1354-64 (about 25 kpc, but Gaia suggests far less), Swift J1727.8-1613 (3.7 or 5.5 kpc), GX 339-4 (8-12 kpc, midpoint shown).
- **Names:** Tenachi et al. 2026 number their objects differently, so their 3.96-day system keeps its Gaia DR4 number.
- **Positions of the Gaia systems** are from DR3; the DR4 archive was overloaded on the day.
- **Not added:** the third NGC 3201 candidate (4.4 ± 2.8 M☉), 55 BlackCAT systems without a dynamical mass, and MWC 656, which holds no black hole.

## oMEGACat BH-2 in Omega Centauri (2026-12-31)

The black hole `omegacat-bh-2` and its visible star `omegacat-bh-2-b` come from Whitaker et al. 2026 (ApJL 1006, L1; arXiv:2606.18350).

- **Status:** candidate, like the other black holes known only from astrometry. The paper rules out a single neutron star almost completely
  (2σ range 2.69–7.26 M☉) but not a rare pair of compact objects.
- **Orbit:** 94 +63/−42 years, eccentricity 0.72 +0.08/−0.13. The paper's 31 AU is the star's own orbit around the center of mass; the app
  shows the separation from Kepler's third law, about 36 AU.
- **Distance and motion** are the cluster's (5,430 pc, Baumgardt & Vasiliev 2021), not the paper's 5,494 ± 61 pc, so that the pair stays inside it.
- **Star:** 0.78 M☉ is a model mass and greyed. Its metallicity stays blank: the spectrum is contaminated by a neighbor.
- **Not added:** the suspected intermediate-mass black hole at the center, whose mass is disputed.

## Beta Pictoris dynamical mass (2026-12-31)

The mass of Beta Pic (`hip-27321`) is 1.789 +0.024/−0.027 M☉, from the orbits of its planets (Sutlieff et al. 2026, 2026ApJ..1006L..10S). It replaces
the model mass of 1.54 M☉ (Allende Prieto & Lambert 1999), which stays in provenance. Gaia DR4 time-series astrometry gives 1.76 ± 0.02 M☉
(arXiv:2612.31651, submitted). That paper's planet values, such as 12.59 Jupiter masses for b, are not adopted before acceptance.

## System velocity from the adopted distance (2026-12-03)

`sb9_system_motion` (`author-stellar-companions.py`) gave split SB9, Gaia double-lined and
composite-spectrum pairs the parent's motion. It computed the transverse velocity from the raw
parallax, while the position used the adopted distance: Bailer-Jones, reviewed, co-moving-group or
DR4. Both now use the adopted distance.

- 1,443 records changed velocity, 97 of them by 1 km/s or more. The largest corrections are stars with
  poor raw parallaxes:
  - 16 Sgr: its DR3 parallax is 0.06 ± 0.32 mas. vz went from −231 to −55 km/s.
  - HD 152234 (1.26 ± 0.63 mas) and 89 Aqr (5.87 ± 1.12 mas): about 11–13 km/s each.
- 30 unresolved companions now share their primary's Hipparcos–Gaia long-baseline proper motion
  (48 Cas B, 23 Vul B). That rule moves members that share one velocity vector, and these now do.
- **Not changed, for review:**
  - Many MSC components still carry their own rounded MSC proper motion while sharing the system
    velocity. This is by design, so members do not drift apart.
  - About 100 catalog rows adjust their velocity for a long-baseline proper motion using the row's
    own parallax, not its adopted distance. Fixed on 2026-12-04; see below.
  - 16 Sgr's velocity still uses the 3.7 kpc Bailer-Jones distance, while MSC places it at 2.1 kpc.
    Fixed on 2026-12-04; see below.

## Long-baseline velocities, low-S/N distances and 16 Sgr (2026-12-04)

- **Long-baseline velocity change at the adopted distance.** `author-gaia-flags-review.py` computed
  the velocity change of a long-baseline proper motion from the row's raw parallax. The stored
  changes were also stale wherever a reviewed Hipparcos or DR4 parallax had since replaced a row's
  parallax. Each change in `src/data/long-baseline-motion.json` is now computed at the row's adopted
  distance, which is recorded as `distance_pc`. `supplementLongBaselineMotion` and the companion pool
  scale the change by the record's current distance divided by `distance_pc`, so later distance
  changes no longer leave it stale.
  - The set of adoptions and holds is unchanged. Of 1,432 entries, 1,415 changed, 13 of them by
    1 km/s or more (HD 117919, HD 203338, Xamidimura, Saclateni, Xi Pav and others).
- **`author-gaia-flags-review.py` reruns safely again.** A rerun now reproduces the reviewed state:
  - The proper-motion identity check ("row parallax within 30% of Gaia DR3") had started to compare
    reviewed Hipparcos and DR4 parallaxes with Gaia DR3, which would have dropped 9 adoptions
    (Xamidimura, Saclateni, Xi Pav, HD 150608 …). It now uses the row's source parallax, the one a
    reviewed value replaced (`adoptedDistance.parallaxReview` or `gaiaDr4Parallax` in provenance).
  - At today's distances HD 135345 (541 pc, Hipparcos) now qualifies for its long-baseline proper
    motion (speed 26 → 34 km/s). It had been held only because the change was computed at its former
    Gaia distance. VY CMa, added since, is held because it is not in the download.
  - System orbits now pass the same plausibility checks as double-lined adoptions. An eccentricity
    that tides rule out for the period holds the orbit, and so does a period that contradicts an SB9
    orbit of the star. Components without astrometry of their own are judged by MSC's measured
    separation, at most ten times the orbit's size.
    - Of the four systems created since 2026-11-07 that have a Gaia orbit, only CD-35 2947
      (astrometric, 1,013 d) is adopted.
    - V883 Cen (e 0.45 at 0.92 d), 72 Psc (MSC A–C 167.6″; SB9 gives Aa1,Aa2 50.4 d) and HD 54958
      (MSC A–B 0.81″, 37 AU; MSC calls its SB1 orbit of Aa,Ab suspect) are held.
    - None of the 34 earlier orbits changed.
- **Gaia DR4 for low-S/N distances** (`gaia-dr4/low-snr-distances.py`, decided 2026-12-04). There are
  47 naked-eye and Western stars whose distance rested on their own parallax with S/N below 5. They
  went through the pilot's approved identity and quality rules. The selection is frozen in
  `gaia-dr4/adopted-parallaxes-20261204.json`, which `catalog_sources/gaia_dr4.py` reads with the
  2026-12-03 file.
  - **Adopted: 16** clean DR4 parallaxes (RUWE < 1.4 or NSS significance ≥ 5, S/N ≥ 5, more
    precise). Supergiants are included, because their replaced distances came from the same Gaia
    astrometry, only noisier. The largest moves: HD 129092 from 5,320 to 517 pc (M_V −7.2 → −2.2,
    which fits B3IV; speed 363 → 37 km/s), V450 Sct from 3,481 to 649 pc, HD 47240 from 4,104 to
    1,788 pc, HD 100198 from 5,885 to 3,028 pc, Alpha Cam from 1,718 to 1,173 pc and 67 Oph from 377 to 567 pc.
    McDonald luminosities follow the distance (V450 Sct: 263,900 → 9,171 L☉). HD 186519's MSC
    members now take the row's precise DR4 distance (733 pc) instead of MSC's 435 pc.
  - **Held: 12** (RUWE up to 33, or a neighbour's astrometry), among them QS Aql, 47 Cyg, HD 50820 and 16 Sgr.
    **3** have an ambiguous cross-match and **16** have no DR4 match, 13 of these because they have
    no Gaia DR3 ID (exact identity only).
- **16 Sgr: 1,383 pc for the whole system.** A's own parallaxes are unusable: Gaia DR3 0.06 ± 0.32 mas
  (RUWE 4.9), DR4 1.29 ± 0.22 mas (RUWE 11.8), Hipparcos 2007 −0.43 ± 0.39 mas. The common-proper-
  motion companion B (6.1″, A3V) has a clean Gaia DR3 parallax, 0.7058 ± 0.0516 mas (RUWE 1.09),
  corrected by the global zero-point of −0.017 mas. The naked-eye row takes it as a distance override
  (`landmark-stars/distance-overrides.csv`), and the MSC members A and B take it in
  `reviewed-msc-parallaxes.json` (whose entries may now carry their own `reviewedOn`).
  B's DR4 value (0.882 ± 0.020 mas, RUWE 1.46) was not used. Position and velocity now agree:
  the row and all four members sit at 1,383.5 pc and move at 24 km/s, not 58.

## Gaia DR4 for nearby binaries and planets (2026-12-05)

`gaia-dr4/nearby-systems.py` freezes the ESA rows (`nearby-systems-*-20261205`) and writes the report
`nearby-systems-20261205.json` and three adoption files, which `catalog_sources/gaia_dr4.py` and
`author-nearby-planets.py` read.

- **Resolved pairs: 5 systems, 10 records** (`adopted-parallaxes-20261205.json`).
  - DR4's `nss_resolved_pair` fits both stars of a pair at once, with one common parallax. The resolved-pairs
    paper ([arXiv:2612.05719](https://arxiv.org/abs/2612.05719), sect. 5.1) calls it the preferred distance of a
    bound pair. Its error is an upper bound.
  - The pair processing applies no parallax-bias correction, so the primary's `tentative_parallax_bias` is
    subtracted. Eps Ind Ba has no `gaia_source` astrometry of its own, so its bias comes from DPAC's
    `nearest_stars_dynamics`.
  - Each pair now shares one distance. Before, the two stars of a pair were placed thousands of AU apart along
    the line of sight:

    | System | Before (mas) | DR4 pair (mas) |
    |---|---|---|
    | eps Ind Ba/Bb | 270.658 (eps Ind A: 274.72) | 274.908 ± 0.303 |
    | EI Cnc A/B | 194.144 / 194.959 | 194.973 ± 0.019 |
    | SCR J1845-6357 A/B | 249.665 | 249.712 ± 0.033 |
    | Kruger 60 A/B | 249.393 / 249.967 (DR2) | 247.103 ± 0.074 |
    | Luyten 726-8 A/B | 371.92 (system position) | 370.733 ± 0.033 |

  - DPAC's per-star jerk refits in `nearest_stars_dynamics` agree with every pair value within a few tenths of a mas.
  - **Kruger 60, reviewed.** DR2 fitted each star alone, and DR3 published no parallax for either. The pair
    value agrees with Hipparcos 2007 (HIP 110893, 249.94 ± 1.87 mas) within 1.5σ, so it meets the approved
    rule of 2026-12-03.
  - **Luyten 726-8, reviewed.** The replaced 371.92 ± 0.42 mas (Kervella et al. 2022, adopted by GRAVITY 2024)
    is the weighted mean of the A and B EDR3 parallaxes. Those two disagree by 7σ, and both have RUWE above 10.
    The pair value agrees with Kervella et al. 2016 (373.70 ± 2.70 mas) within 1.1σ.
    - The rows' positions and velocities rested on 371.92 mas, not on their own parallax column. The adoption
      names this as `positionParallaxMas`, and `adopt_parallax` checks it before scaling.
    - The GRAVITY masses keep their published scope.
  - EI Cnc B's single-star DR4 parallax of 2026-12-03 is superseded by the pair value. A later adoption file may
    replace an earlier one only by naming its date in `supersedes`.
  - **Effect:** Kruger 60 moves from 4.010 to 4.047 pc, Luyten 726-8 from 2.689 to 2.697 pc and eps Ind B from
    3.695 to 3.638 pc. The orbit sizes in `stellar-orbits.json` follow, for example Luyten 726-8 at 5.454 AU
    (GRAVITY: 5.459 AU).
- **Radial velocities: 3 adopted, 1 held** (`adopted-radial-velocities-20261205.json`).
  - A value is adopted when the DR4 RVS value is at least twice as precise and its fit is clean (renormalised
    goodness of fit below 4, when given). No companion within 1.8″ may be less than 3 mag fainter.
  - Only the line-of-sight part of the velocity changes (`adopt_radial_velocity`).

    | Star | Before (km/s) | DR4 (km/s) |
    |---|---|---|
    | SCR J1845-6357 A | −18 ± 2 | −21.41 ± 0.55 |
    | EI Cnc A | 14 ± 5 | 14.25 ± 0.44 |
    | DENIS J1048-3956 | −11 ± 2 | −8.94 ± 0.73 |

  - **Held:** Kruger 60 A, DR4 −36.2 ± 1.2 km/s. Its goodness of fit is 17, and Kruger 60 B lies 1.57″ away
    inside the RVS window. The 1953 value of −24 ± 5 km/s stays.
- **Planets** (`adopted-planet-orbits-20261205.json`).
  - **GJ 9066 c:** the DR4 orbit (Gaia-ASOI-01514, significance 24.6, P = 764.0 ± 4.6 d against the archive's
    771.4 d) gives an inclination of 155.1 ± 6.8°.
    - The archive minimum mass (Quirrenbach et al. 2022, 66.7 M⊕) divided by sin i gives 158 ± 43 M⊕
      (0.50 MJ), shown as an inclination-corrected mass. DR4's own astrometric estimate, 0.40 MJ, agrees
      within 1σ.
    - The minimum mass is kept under `supersededMetrics`. So are the archive's estimated radius (9.6 R⊕) and
      density (0.415 g/cm³), which were calculated from the minimum mass and no longer fit; the card does not
      show them.
  - **Recovered, archive values kept:** GJ 876 b, where the archive already has an inclination. Eps Ind A b has
    no DR4 orbit.
  - **Held as unconfirmed DR4 candidates**, not shown in the app (user decision, 2026-12-05):

    | Host | Candidate | DR4 orbit |
    |---|---|---|
    | Luyten 726-8 A | Gaia-ASOI-08077 | about 42 M⊕, P ≈ 1312 d, significance 2.7; ESA names it GJ 65 A b |
    | van Maanen's Star | Gaia-ASOI-07932 | P = 6.2 d |
    | Stein 2051 B | Gaia-ASOI-01310 | poorly constrained |

    GRAVITY 2024's 156-day candidate in GJ 65 (36 ± 7 M⊕, host unknown) is a different signal.
- **Nearest-100 refresh from `nearest_stars_dynamics` (user decision, 2026-12-05).**
  - **Source:** DPAC's per-star refits of the 10 pc census (Gaia Collaboration, Kervella et al. 2026,
    [arXiv:2612.03619](https://arxiv.org/abs/2612.03619)). There are linear, acceleration and jerk models per star,
    and the parallaxes are already bias-corrected. The frozen rows are `nearby-systems-nearest-stars-20261205`.
  - **Model:** jerk when the jerk is significant (≥ 3σ), else acceleration when the acceleration is, else linear.
  - **Rule:** a reviewed system takes its most precise member's value for every member. All members must agree with
    it within 3σ, and so must Hipparcos where the system has a parallax there. The value must also be at least 20%
    more precise than every value shipped now. Other records are judged alone by the same rule. Pairs with a
    resolved-pair parallax keep it.
  - **Adopted: 8 systems, 15 records.** Each system now sits at one distance:

    | System | Value (mas) | Before |
    |---|---|---|
    | Sirius A/B | 380.669 ± 0.028 (B, jerk) | 378.9 system position (Bond et al. 2017); Hipparcos 0.9σ |
    | 61 Cyg A/B | 286.141 ± 0.013 (B, acceleration) | 286.03 / 286.01 |
    | GJ 1245 A/B/C | 214.710 ± 0.007 (B, acceleration) | 213.13 / 214.57, up to 0.035 pc apart |
    | 70 Oph A/B | 195.677 ± 0.018 (B, acceleration) | 195.57 / 195.86; Hipparcos 1.3σ |
    | Ross 614 (V577 Mon A/B) | 245.69 ± 0.42 (A, jerk) | 242.97 (DR2); Hipparcos 1.1σ |
    | Wolf 424 (FL Vir A/B) | 228.914 ± 0.045 (A, jerk) | 231.12 / 223.48, 0.15 pc apart |
    | DY Eri (40 Eri C) | 199.626 ± 0.013 | 199.45 (DR3, RUWE 9); now matches 40 Eri A and B |
    | Stein 2051 B | 181.286 ± 0.009 | 181.27 |

  - **Superseded:** 61 Cyg A's single-star DR4 value of 2026-12-03 (`supersedes`).
  - **Sirius.** Sirius A is too bright for Gaia, so it takes Sirius B's value.
    - The position and the shared velocity both rested on Bond et al.'s 378.9 mas (`positionParallaxMas`) and scale
      from it. A and B keep one vector. Until 2026-12-21 the velocity was scaled from Hipparcos' 379.21 mas by mistake,
      which left it 0.01 km/s off.
    - The Sirius pin in `star-systems/reviewed-constellation-motion.json` was refreshed: parallax, error, reference
      and the resulting velocity.
    - Bond et al.'s dynamical masses keep their scope at 378.9 mas.
  - **Compact systems** (Wolf 424, GJ 1245, Ross 614) keep their reviewed shared velocity (`keepVelocity`). It is an
    approximation with errors of up to ±4 km/s, built from the old component distances, and rescaling it per star
    would split the shared vector.
  - **Held:**
    - 60 records, because the refit is not 20% more precise than their shipped DR4 parallax. They agree within about
      1σ, so the refresh would add churn without gain.
    - 9 records with a resolved-pair parallax.
    - Records the table lacks: Alpha Cen, Procyon, Altair, the T and Y dwarfs.
    - Records where the table is less precise: Luhman 16 (Lazorenko & Sahlmann 2018 stays), EZ Aqr, and Epsilon
      Eridani (saturated; its models span 0.6 mas).
  - **Reported, not adopted:**
    - **Radial velocities:** L 143-23's single HARPS epoch (163.08 km/s) disagrees with Gaia DR3 and DR4 (155.1 km/s);
      the astrometric RV, 157 ± 9 km/s, cannot decide. The 8 blank-RV fills come from white dwarfs, whose RVs are
      withheld by policy, or from an untraced compilation (`wdbd`).
    - **Proper motions:** the shipped long-baseline proper motions stay.
    - **Mass, radius and temperature:** these are calibration estimates. Several of the blanks they would fill are
      deliberate, and EZ Aqr A/B/C would get one blended value.
- **Pulsar-planet snapshot refreshed (2026-12-05).** The planet build failed because two pulsar hosts
  had gained planet counts after the 2026-10-26 snapshot: PSR B0329+54 b and PSR J2322-2650 b. Both are now
  included. No other pulsar planet changed.

## Measured diameters of red giants (2026-12-07)

Four red giants had no radius. They belong near the top of the "Largest stars in the sky" top list, which ranks
2 R / d. Each radius comes from a published limb-darkened angular diameter at the star's adopted distance, with the
uncertainty taken from the diameter only.

| Star | Diameter (mas) | Source | Radius (R☉) | Where |
|---|---|---|---|---|
| R Dor | 51.18 ± 2.24, K-band continuum | Ohnaka et al. 2019, Sect. III.1 | 300.5 at 54.61 pc | `shared-enrichment/reviewed-physical.json` |
| R Lyr (13 Lyr) | 18.016 ± 0.224, 800 nm | Mozurkewich et al. 2003 (JMDC) | 186.4 at 96.23 pc | `shared-enrichment/reviewed-physical.json` |
| Rasalgethi A | 36.026 ± 0.439, 800 nm | Mozurkewich et al. 2003 (JMDC) | 390.9 at 100.91 pc | `star-systems/reviewed-companion-literature.json` |
| L2 Pup A | 17.9 ± 1.6, K band, upper limit | Kervella et al. 2014 | 110.7 at 57.51 pc | `star-systems/reviewed-companion-literature.json` |

- The JMDC rule had skipped these values. Rasalgethi A is a system component (B is resolved at 4.6″). R Lyr's two JMDC
  diameters disagree: 18.0 mas at 800 nm against 13.6 mas in the K band (Dyck et al. 1996). The 800 nm value matches the
  source of the Rasalgethi and Erakis diameters. R Dor's and L2 Pup's diameters are not in the JMDC snapshot with a
  limb-darkened value.
- R Lyr and L2 Pup A carry a `radius_note` in `src/data/stellar-observations.json`. The card shows it as a radius
  tooltip: the wavelength dependence for R Lyr, and the upper limit for L2 Pup. The value stays a measurement and is not greyed.
- Stefan-Boltzmann then fills the luminosity from the existing temperature: R Lyr 3,205 L☉, Rasalgethi A 15,756 L☉ and
  L2 Pup A 1,656 L☉. L2 Pup A's luminosity inherits the upper limit.
- **Held:** R Hya. Its published diameters (34 mas at 902 nm, 23 mas optical, 24 mas in the near-infrared, unpublished)
  are not robust.
- Checksums: `reviewed-physical.json` and `stellar-observations.json` in the shared source manifest. The manifest hash
  was replaced in the nearest-100 and nearest-1000 provenance, and nearest-100 still reproduces. Preservation passes.

## Optical WDS letters and Lambda Mus (2026-12-13)

- **Rule** (`optical_wds_source` in `author-stellar-companions.py`): SIMBAD can keep an MSC letter for an older optical
  companion of WDS. A SIMBAD `WDS J<wds><label>` star is not MSC's component when its parallax differs from the system's by
  more than 5σ and 30%, and it lies over 1.5 times MSC's separation plus 2″ from the primary. Its values, identifiers and
  WDS designation are not adopted; the audit keeps it as `rejectedOpticalSimbadSource`. Three components carried such stars:
  - Lambda Mus B: HJ 4471B, 33″ away at 1.19 mas, not MSC's 0.155″ M4 dwarf (system 24.0 mas).
  - Alpha Mus B: DON 541B, 29″ away at 0.36 mas, not MSC's co-moving Gaia star at 13.8″ (10.3 mas).
  - Theta PsA C: HJ 5296C, a background giant 33″ away at 0.80 mas, not MSC's star at 6.3″ (10.5 mas).
  Their values are retired, including retained copies. Alpha Mus B and Theta PsA C now take main-sequence estimates from
  MSC's V. Sualocin's B is unaffected: MSC splits it into Ba and Bb.
- **Lambda Mus** (`reviewed-companion-literature.json`, `reviewed-constellation-motion.json`,
  `reviewed-constellation-orbits.json`, `reviewed-msc-labels.json`):
  - MSC's B is shown as C, the letter of Waisberg, Klein & Katz 2024 (2024RNAAS...8..206W), with their model mass 0.16 M☉.
  - Aa: temperature 7,908 K from the infrared flux method (1998A&AS..129..505B) replaces the A7V class estimate, radius
    re-derived. Its Gaia DR3 GSP-Phot [M/H] of −2.23 (RUWE 3.7; DR4 gives +0.74) is retired.
  - Model masses from Gaia DR4 `nss_masses_supp` (ORBITAL_SB1_M1): Aa 2.20 M☉, Ab 0.344 M☉ (Waisberg et al. 0.43 M☉).
  - Orbit: the Gaia DR4 astrometric solution (465.8 d, e = 0.26, i = 146.6°) supersedes the Hipparcos 452.5-day orbit,
    which stays as the retained solution. System RV: Gaia DR4 SB1 systemic 13.88 ± 0.12 km/s instead of the compiled 12.28.

## Nearby admissions and missing companions (2026-12-16)

The nearest catalogs dropped every CNS5 record SIMBAD files as a multiple star (`**`) or brown dwarf candidate (`BD?`). A comparison with the
Kirkpatrick et al. (2024) 20 pc census, Gaia DR4, SIMBAD, UltracoolSheet and the NASA Exoplanet Archive found what was missing to 24.16 pc.

- **Admitted: 258 rows** (`catalog-work/nearby-admissions/admissions.json`, applied by `catalog_sources/admissions.py`). They are additive: 61 go to
  nearest-1000 (inside its edge), 197 to nearest-5000, and no ranked row is displaced.
  - Within 20 pc an object must be in the census with a measured parallax or have a reliable DR4 solution. Beyond it, CNS5, DR4 or a published
    parallax suffices. The parallax error is at most 25%; 20 objects, mostly Y and late T dwarfs, have 10–25%.
  - Parallax choice: clean DR4, clean DR3, orbital and literature values, then perturbed Gaia fits with their error multiplied by RUWE. A DR4
    `gaia_source_environment` value counts only when an independent value agrees within 5%. Two disagreeing stars of a pair are averaged. A clean wide
    companion's parallax outranks a perturbed one. Every considered value is kept under `parallaxAlternatives`.
  - Not admitted although listed elsewhere: WISEA J2005+1911, PM J21137+3634, LP 566-4, UPM J1051-5052 and HD 217486 (DR4 or brightness places them
    beyond the limit), and LP 546-37 and CWISE J2057-1704 (parallax errors above 25%). About 700 DR4 rows with large parallaxes carry
    `unreliable_astrometry` or have no plausible brightness and motion; they are not stars nearby.
- **Companions: 280 records.** 62 systems follow from the existing MSC, ORB6, SB9 and composite rules once the primary exists. The rest are in
  `star-systems/reviewed-nearby-splits.json`, with values in `reviewed-nearby-split-data.json`.
  - Confirmed means resolved by imaging, double-lined, eclipsing, a measured mass, or two co-moving DR4 sources. 107 companions known only from a
    wobble without data of their own, or disputed, are listed there under `notAdded`.
  - The first member keeps its own measurements when the companion is at least 1.5″ away, a brown dwarf beside a star, or much fainter (then
    without luminosity and radius). Other combined-light values are withheld and stay in the retained source.
  - Census masses and temperatures estimated from brightness or type ship as modelled values only.
  - LP 575-35 B: 31.2 −5.0 +8.8 Jupiter masses, dynamical (Takarada et al. 2026, arXiv:2612.19800, Table 4). Not imaged.
- **Removed as wrong: 4 rows.** `cns5-4613` and `cns5-3820` are background objects, `cns5-4361` and `cns5-4456` have spurious DR3 parallaxes
  (census Table 3). DR4 gives 1.06, 0.40 and 0.17 mas for the first three and no longer lists the fourth. The former rows are kept in
  `nearest-1000/reviewed-membership-exclusions.json`. They are not refilled, so the ranked sizes are 999 and 3,997.
- **Also corrected:** LP 574-21's mass came from the light of both stars and is retired. HD 212168 B's SIMBAD type G0-V is its primary's and is withheld.
  L 433-153 is M4 (Gaidos et al. 2014), not M7.
- **Distances of stars already listed:** see the next section.

## Nearby distances against Gaia DR4 (2026-12-16)

61 stars within 25 pc shipped a parallax more than 10% from their Gaia DR4 value. The decisions are in `gaia-dr4/adopted-distances-20261216.json`
(29 changed, 26 kept with their reason) and, for three bright stars, in `landmark-stars/distance-overrides.csv`.

- **DR4 adopted (22 stars).** Its fit is clean, an orbit solution, or confirmed by the pair's second star, another release or the star's brightness and
  colour. Examples in mas: LP 22-174 58.2 → 32.95, HD 254229 44.8 → 31.47, SIPS J2330-0347 42 → 29.87, GJ 886 61.9 → 54.46, HD 122742 66.2 → 59.42.
  CD-36 1252, LEHPM 2-1265 and SCR J0837-2819 have perturbed fits, so their error is half the spread between releases. Nu Oct is the 22nd (override).
- **Another source beats DR4 (10 stars).** A bound companion's clean parallax: Kappa Tuc A, HD 224953 A, HD 99279 A, BD+27 4120 B, GJ 644 A. An orbit:
  LP 788-1 (DR3). Hipparcos 2007: HD 10307 (78.50; DR4 85.6 with RUWE 13), Kappa For, Alpha Hyi and 10 UMa.
- **Kept.** DR4 flags its own value as unreliable for most. HD 189340 stays at 45.0, because DR4's 67.2 makes an F9V star too faint. G 152-50, MCC 124,
  G 110-14, LP 12-382 and Aljanah have no trustworthy better value.
- **Added 2026-12-21.** HD 61606 C (BD-02 2198) takes A's clean parallax, 71.06. Its own, 70.30 in DR3 and 70.65 in DR4, is perturbed by the 18-year
  orbit of Ca and Cb. The change is about 1%, below the 10% limit of the original review.
- **How it is applied.** `normalize` in `author-nearest1000.py` replaces the parallax before anything that depends on distance. Gaia DR3 luminosity and
  radius are rescaled, FLAME mass and age are not used, and the Mann relations take the new absolute magnitude. The ranking keeps the old distance,
  so no star leaves the catalog: nine now lie beyond 79 light-years, up to 109.
- **Wrong magnitude:** SIMBAD's V = 6.75 for HD 254229 is retired. Gaia measures G = 9.00.
- **New pairs:** DR4 resolves G 14-8, LP 22-174, LSPM J1929+6835 and LP 160-22 into two stars each.

**Wavelength photometry** was refreshed for the new objects (2MASS and SIMBAD K queried only for them, through the Gaia archive and the IDIA SIMBAD mirror; the
other tables are unchanged). 218 gained a near-infrared value and 84 an X-ray flux. Most of the coldest brown dwarfs have only upper limits in K, which are not
used. Values stored under a second catalog ID of a star now also serve the ID the map shows: 50 near-infrared, 36 X-ray, 24 far-infrared and 9 radio values,
including Fomalhaut, Rigel, Polaris and Procyon, were never drawn before.

## System distances (2026-12-18)

Each member of a system was placed at its own parallax, so ordinary parallax errors scattered bound stars along the line of sight: 128 Car C sat
341,000 AU behind A although they are 19" apart. `apply_system_distances` in `author-stellar-companions.py` now shows the members of every system
at one distance. Its policy and every move are in `star-systems/catalog-companions-audit.json` (`systemDistances`).

- **Order.** Own astrometry before shared approximations; then a reviewed distance, a clean Gaia DR3 parallax (RUWE ≤ 1.4, from
  `star-systems/system-distance-gaia-dr3-20261218.csv`), another measured one, a perturbed Gaia DR3 one; the most precise first.
- **Placement.** Each member is compared with the placed member nearest to it on the sky. It keeps its own distance when the line-of-sight offset is
  at most three times their projected separation (Proxima Cen), otherwise it moves to that member's distance along its own direction (AT Mic C joins
  AT Mic B, not AU Mic). Its own parallax stays in `raw_astrometry`; a moved catalog row keeps its own-parallax record as a retained source.
- **Limit.** Moves above 5% mean the parallaxes disagree. Those systems were matched to Gaia DR4 (`gaia-dr4/system-distances.py`, pilot rules):
  88 of 125 take their best clean DR4 parallax (`gaia-dr4/adopted-system-distances-20261218.json`), for example Regor at 340 pc and Albireo at 123 pc.
  37 stay held: 31 without a clean DR4 match (Eta Ori, Almach, Porrima) and 6 whose members contradict each other (14 Ari, Delta Ser, HD 142165).
- **Shared motion** (corrected 2026-12-21). Members that share one system velocity keep one vector, that of the star it came from, at that star's shown
  distance. Before the correction each moved member was rescaled on its own, which split the shared vectors of 582 moved stars (Ross 614, Capella, Beta1 Tuc).
- **Physical values** of a star moved by more than 5% follow the 2026-12-16 review: luminosity scales with the distance squared and radius with the
  distance; masses and ages that rest on its own distance are withheld, except masses from velocity amplitudes and an inclination. Main-sequence and
  Mann estimates follow the new absolute magnitude, because `regenerate-companions.py` now reruns `author-component-fill.py` until both settle.
- **Fill values no longer adopted** keep their previous records in `star-systems/retained-component-fill-adoptions.json`: three Gaia DR4 values of
  sources that also hold an unresolved companion's light (the fill file was stale before this change), and HD 173087 Ca, which at 377 pc is brighter
  than the main-sequence relation allows.
- **Component values superseded by the `LM*` type review** (2026-12-19) keep their previous records in `star-systems/retained-ultracool-type-adoptions.json`:
  as stars, VB 8 and G 184-19B take metallicity and radius from their own catalog records instead of Cifuentes et al. (2025) Table A.1.

## WISE 0855-0714 physical review (2026-11-06)

Reviewed values live in `catalog-work/nearest-100/physical-overrides.json`, which
also corrects the position.

- **Luminosity:** log(L/L☉) = −7.22 ± 0.02 from [Leggett (2026), Table 1](https://arxiv.org/abs/2603.24740),
  integrated over JWST NIRSpec and MIRI spectra plus a Rayleigh–Jeans tail (16% of
  the total). It replaces −8.57 ± 0.06 from Zapatero Osorio et al. (2016), a
  model scaled to the W2 band, which stays in the notes as superseded.
- **Temperature:** 276 ± 9 K from the same table, based on luminosity and evolutionary
  models. It replaces the assigned 250 K. The inspector labels it
  “Temperature (model)”, because published estimates span about 250–297 K.
- **Radius:** 0.1074 R☉ (1.045 R♃) by Stefan-Boltzmann scaling from those inputs,
  labelled “Radius (model)”. The previous 0.0277 R☉ is retired as wrong.
- **Position:** Kirkpatrick et al. (2021) astrometry propagated to J2000. Earlier
  rows used coordinates from about epoch 2010.5, 86″ away.

## WISE 0855-0714 scoped observations (2026-10-15)

The reviewed supplement in `src/data/stellar-observations.json` is applied after
exact object identities during browser-payload generation. All three nearby
catalogs receive the same observations, and cross-catalog consistency checks
include this metadata. Existing CSV measurements and effective components are
preserved.

- **Mass:** 3–10 Jupiter masses from [Luhman (2014), Section 3.2](https://arxiv.org/pdf/1404.6501),
  conditional on an assumed age of 1–10 Gyr; this is a model range, not a
  dynamical measurement or confidence interval. The inspector labels it
  “Mass (model)”; scalar mass, measured age and mass-derived physics stay
  unavailable. The earlier Zapatero Osorio (2016) context remains preserved.
- **Magnitude:** WISE W2 (4.6 μm, Vega) apparent magnitude **13.89 ± 0.05**,
  from Luhman (2014), Table 1. This is the moving object's photometry after
  correction for the two stationary background sources, not the blended
  All-Sky W2 value of 13.63. Its observing dates, uncertainty and correction
  scope remain attached. A separate W2 row preserves the Johnson V fields and
  visible-light comparisons as unavailable.
- **Radial velocity:** [Rowland et al. (2024), Appendix B, Figure 7](https://arxiv.org/html/2411.14541v2)
  reports discrepant retrieval velocities attributed to wavelength calibration.
  These fits are not adopted as bulk radial velocity. The reason is retained
  in the inspector tooltip and source notes; the existing proper motion,
  astrometric uncertainties and transverse-only motion remain intact.

## Shared enrichment policy (2026-10-05)

Every stellar catalog builder now consults the same frozen physical-source pool
in `scripts/catalog_sources/enrichment.py`. Exact SIMBAD identities and unique
Hipparcos/Gaia DR3 identifiers share eligible measurements and model results
across catalog selections. Curated rows retain their existing values while blank
fields remain eligible for enrichment. There are no name or sky-position guesses
in this source-sharing step. Generic single-star evolutionary masses and radii
remain ineligible for unresolved binary entries; component-resolved papers can
supply those properties explicitly.

The pool combines the existing SIMBAD physical measurements, Allende Prieto &
Lambert (1999) evolutionary models, McDonald et al. (2012) SEDs, and quality-filtered
Gaia DR3 parameters. SED luminosities are rescaled to each row's adopted distance.
Missing radius/luminosity is completed by Stefan-Boltzmann scaling when the other
two inputs exist, with input values and inherited assumptions recorded. Remaining
unambiguous luminosity-class V spectra and normal L/T/Y brown-dwarf subtypes can
receive a **temperature estimate**, using the frozen Pecaut-Mamajek 2022.04.16
sequence with interpolation and no extrapolation. Giants, subgiants, white dwarfs,
peculiar/uncertain/composite spectra do not receive that generic estimate. No
generic age, metallicity, mass, or Johnson V is invented.

### Union-wide literature expansion (2026-10-05)

`scripts/refresh-shared-physical.py --retrieved YYYY-MM-DD` explicitly acquires a
separate, immutable literature snapshot for the union of all four frozen SIMBAD
identity exports. The 2026-10-05 snapshot queries 1,791 exact SIMBAD identities and
1,062 HIP identifiers, yielding 18,812 `mesFe_h` spectroscopy records, 433
Allende Prieto & Lambert model rows and 552 McDonald SED rows. Queries, raw values,
bibliography and hashes live in `catalog-work/shared-enrichment/literature/`.
Every stellar builder reads this same pool; no overlay needs to be enabled for
its measurements to be available in a base catalog.

Existing curated values and previously reviewed spectroscopy choices retain
priority. The automatic spectroscopy fallback excludes missing/nonfinite values,
temperature outside 1,000–100,000 K and iron abundance outside −5 to +1.5 dex,
including common sentinel values. For an F–M dwarf (luminosity class V or none),
a solution whose temperature lies more than 20 percent from the Pecaut-Mamajek
dwarf sequence for its spectral type is excluded together with its [Fe/H]. Survey
pipelines such as RAVE, LAMOST and APOGEE Net otherwise return grid-edge or G-star
solutions for M dwarfs, or describe a blended brighter neighbour. RAVE DR4 and DR6
solutions are never used for O, B and M-dwarf stars or stars without a spectral type,
nor when their temperature sits on a 50 K grid node (2026-12-19 above). If three distinct
papers agree on the contradicting temperature, they are kept, since the spectral
type is then the likelier error. Giants, O–A stars and ultracool dwarfs are not
checked. A contradicted spectral type is withheld only by an explicit shared
review: UPM J0901-6526's sole K5 label (Riaz et al. 2006, SIMBAD quality D)
conflicts with its Gaia colour, absolute magnitudes, mass and temperature, all of
which indicate a mid-M dwarf. No replacement type is inferred. Among multiple
observations, a strict majority
must lie within 10 percent of the median temperature or 0.3 dex of the median
metallicity; select the newest publication in that group. This is a conservative
selection heuristic, not a guarantee that the newest paper is the best. No new
mean measurement or invented uncertainty is exported. The entire measurement
pool remains available for later review; selected references and record IDs are
retained per field. Spectroscopic iron abundance is explicitly **photospheric
[Fe/H]**, distinct from Gaia's model-derived [M/H]. Unresolved spectra may describe
the primary-dominated light, and no single-star model mass is adopted for a binary.

Mu Cas previously had no Gaia physical parameters, no applicable frozen
Hipparcos-literature subset, and a `G5Vb` spectrum ineligible for the mean-dwarf
temperature fallback. `reviewed-physical.json` now adopts Bond et al. (2020) primary
**Mu Cas A** properties: 5,346 ± 70 K, 0.7440 ± 0.0122 solar masses,
0.458 ± 0.014 solar luminosities, 0.789 ± 0.008 solar radii, photospheric
[Fe/H] = −0.81 ± 0.03 and a **model age** of 12.7 ± 2.7 Gyr. Temperature and
luminosity follow the preferred §9.1 discussion rather than the earlier Table 9
temperature/luminosity pair; radius remains the Table 9 interferometric value.
The paper suspects a systematic overestimate in angular diameter and calls its
age conclusions suggestive. Scope, sections, formal errors and those caveats stay
in provenance and row notes. The existing system marker, position and motion are
retained; the displayed mass is not the binary's total mass.

This expansion adds 698 previously blank physical fields across the shipped
snapshots (each shared object counts once per catalog): default 3, nearest-100 25,
nearest-1000 295, bright 45, constellation 318 and cluster 12. Most gains are
metallicity. Published object-specific temperatures replace some previously
generated automatic fallbacks; existing curated properties remain authoritative.
New metallicities also exclude the older solar-composition evolutionary masses
for Vega and Fomalhaut in nearest-1000; these masses stay unavailable pending a
better applicable source.

Nearest-1000 non-Sun coverage after this expansion is temperature 858, mass 550,
bolometric luminosity 597, radius 610, metallicity 617 and age 83. Equal source
access does not imply equal completeness: binaries, faint substellar objects and
white dwarfs still have different applicable measurements. Unsupported fields
remain null.

**Gorgonea Tertia review (2026-10-06).**

Rho Persei (HIP 14354 / HD 19058) gains mass **1.9 ± 0.7 M☉**, bolometric
luminosity **2,692 +192/−180 L☉**, and radius **143 ± 12 R☉** from
[Kallinger et al. (2019), Tables 2–3, row E](https://arxiv.org/html/1902.07531).
The radius uses that paper's 3,479 K temperature; existing spectroscopy remains
unchanged. These are derived/SED properties. Age stays unavailable. Inputs,
uncertainties and caveats are frozen in `reviewed-physical.json` and provenance.

Reviewed additions include Procyon A/B (Bond 2015, Chiavassa 2012, Allende Prieto
2002, and resolved visual photometry), LAWD 37 (McGill 2023), Stein 2051 B (Sahu
2017), and Epsilon Indi Ba/Bb (Chen 2022; King 2010). Procyon B's displayed age is
the preferred **total binary age**, not its white-dwarf cooling age. The age's
strong model dependence and alternative Procyon A tracks remain in the notes.
Ordinary stellar [Fe/H] is not assigned to polluted white-dwarf atmospheres.

The earlier shared-source pass filled 411 previously blank fields across the shipped snapshots (shared
objects count once per catalog). The nearest-1000 physical coverage, excluding
Sun, changes as follows:

| Field | Before | After |
| --- | ---: | ---: |
| Temperature | 559 | 823 |
| Mass | 530 | 547 |
| Bolometric luminosity | 526 | 575 |
| Radius | 585 | 605 |
| Metallicity | 385 | 390 |
| Age | 78 | 82 |
| Absolute Johnson V | 544 | 546 |

The shared input manifest is `catalog-work/shared-enrichment/source-manifest.json`;
its checksums are verified during authoring and its digest is retained in each
package's provenance. Per-object records distinguish measured, model-derived,
estimated and derived fields. Remaining blanks indicate a missing eligible source,
an ambiguous component match, or an inapplicable parameter, and stay eligible for
future reviewed supplements.

## This Release

The project now ships four snapshots. **Nearest 1000 objects** contains 1000 non-Sun individuals plus Sun. Corrected CNS5 (13-Dec-2023) defines its membership backbone; exact CNS5 identifiers enrich through a frozen SIMBAD TAP export and exact Gaia DR3 identifiers enrich through a frozen Gaia TAP export. All 101 enriched nearest-100 rows are retained field-for-field as higher-curation overrides.

**Bright stars** was consolidated into Western constellation stars on 23 October 2026 ([consolidation note](bright-catalog-consolidation.md)); its package is archived under `catalog-work/bright-stars/retired-catalog/` and remains the authoring source described here. It retains its 114 original qualifying landmarks within 3000 light-years and adds 11 reviewed individual companions, for 125 non-Sun records plus Sun. The [overlay companion review](overlay-companion-expansion.md) describes the six implemented systems, including Rigel A/Ba/Bb/C. Companion records are exempt from the landmark brightness cutoff. Membership includes every stellar entry in the frozen SIMBAD snapshots with compiled apparent Johnson V below 2.70. A SIMBAD stellar-hierarchy join excludes NGC 1980: its integrated V=2.50 qualifies numerically, but it is an open cluster rather than a star. The aggregate Alpha Centauri system row is omitted in favor of its separately qualifying A and B components, while Acrux uses the Bright Star Catalogue combined V=0.76 because SIMBAD does not supply the required combined V row. The 1000-2000 light-year shell contains Alnilam, Aludra, Deneb, Naos, Regor, Sadr and Wezen; Arneb is the sole qualifying 2000-3000 light-year row. System-level names remain system-level where SIMBAD identifies an unresolved or spectroscopic system. Excluding Sun, current physical coverage is 121 temperatures, 55 masses, 110 luminosities, 111 radii, 76 metallicities and 11 ages. Reviewed individual component rows replace formerly blended primaries; the original source identity and selection remain in provenance. No age is adopted without a source that resolves the represented component or system and publishes a compatible estimate.

**Compact remnants** is a separate opt-in overlay, not a fifth stellar catalog. Its frozen ATNF v2.9.0 subset contains 420 non-candidate, non-interim pulsars: every pulsar within 0.9198041814 kpc (3000 ly), plus those out to 3.0660139380 kpc (10,000 ly) whose distance is independent of the dispersion-measure model. Model distances beyond 3000 ly are too uncertain to place an object, which leaves out 948 further ATNF pulsars. That selection uses ATNF's own YMW16 model distances, but the plotted model distances come from NE2025 (Ocker & Cordes 2026) since 2026-12-26: among 41 pulsars with a 5-sigma parallax that YMW16 places within 3000 ly, YMW16 is off by more than a factor of two for 9 and NE2025 for none, although NE2025 was calibrated on pulsar distances and so has an advantage in this test. `catalog-work/compact-remnants/ne2025-distances.json` freezes them, and ATNF's value stays in the notes. PSR J0657-4657 keeps YMW16 because its dispersion measure exceeds the NE2025 total. All selected pulsars stay in the overlay, so 131 model distances now lie beyond 3000 ly and 19 beyond 10,000 ly; pulsars that only NE2025 places within 3000 ly are not included. The app greys model distances and marks them as modelled, and the nearest-pulsars list leaves them out. ATNF adopted distance can come from an independent estimate, significant parallax or a dispersion-measure model, and the per-row method/reference is retained. Companion-mass limits are deliberately not represented as pulsar masses. Beyond the radius, reviewed landmark pulsars can also come straight from ATNF: `catalog-work/compact-remnants/atnf-landmarks.json` names each with its reason, their verbatim records are frozen in `atnf-landmarks.db` from the same package, and they render like the pulsars inside the radius. Twenty more joined on 2026-12-26, from the Hulse-Taylor pulsar to PSR J0952-0607; reviewed distances and masses apply to them like to the others, and pulsars in the Magellanic Clouds and beside Sagittarius A* take their host's distance. The first is PSR J1748-2446ad, the fastest-spinning pulsar known, in Terzan 5 at the Baumgardt & Vasiliev (2021) cluster distance. ATNF writes its P1 as 0 ± 6 × 10⁻¹⁹, a bound rather than a measurement, so no spin-down value is stored and the bound stays in its notes.

`catalog-work/compact-remnants/pulsar-binaries.json` holds the reviewed lists. `dispersionMeasures` fills a dispersion measure that ATNF does not list; it does not change the distance. PSR J2238+5903 (247.5 ± 3.0 pc cm⁻³, Zhang et al. 2026) keeps ATNF's 2.83 kpc, because the 7.4 ± 3.9 kpc modelled from it is no better. `adoptedDistances` replaces an ATNF distance only where newer work supersedes it, or supplies one ATNF lacks; the ATNF value stays in the record's notes. PSR J2322-2650 uses 0.80 kpc from Shamohammadi et al. 2024, not the 2.0 kpc ATNF adopts or the 230 pc of Spiewak et al. 2018. J1022+1001 and J2145-0750 keep ATNF's 0.725 and 0.625 kpc because those values rest on VLBI parallaxes more precise than the newer timing parallaxes. An entry with `outside_radius` keeps a pulsar whose reviewed distance lies beyond the radius (PSR J0955-3947, 3.2 kpc from Gaia DR4). `pulsarMasses` and `neutronStarCompanions` hold individually measured masses. `modelledMasses`, like a curated row's `mass_model`, holds published model values: they stay out of `mass_solar` and appear greyed as “Mass (model)” with a tooltip saying they are not measured.

Their visible stars live in the Notable distant stars catalog as component B of each system (`catalog-work/notable-distant-stars/binary-companions.json`), with empty values where no individual measurement was verified. That covers the curated X-ray and gamma-ray binaries, Gaia BH2, V404 Cygni's outer star as component C, and pulsars whose companion has an ATNF optical counterpart or main-sequence class, except PSR J2322-2650, whose companion is planet-mass with only a tentative optical match. J0348+0432's and the Black Widow's companions are included from their papers. The curated portion in `curated.json` contains 14 black holes, 11 neutron stars and 2 magnetars. Beyond the 10,000 ly radius it keeps only reviewed landmarks, each naming its reason in `outside_radius`: the neutron stars of Cassiopeia A and SN 1987A, the microquasars SS 433 (5.5 kpc, Blundell & Bowler 2004; a black-hole candidate whose mass is not adopted) and GRS 1915+105 (9.4 kpc and 11.2 M☉, Reid & Miller-Jones 2023), the magnetars SGR 1806-20 (8.7 kpc, Bibby et al. 2008) and SGR 1900+14 (12.5 kpc, Davies et al. 2009), and Sagittarius A*. The magnetars carry their ATNF v2.9.0 spin period, period derivative and proper motion; `scripts/author-compact-remnants.py` derives their characteristic age, field and spin-down power with the same psrcat formulas as the catalogue pulsars. Reviewed remnant distances also replace ATNF's for three pulsars, so each stays inside its remnant: PSR J0205+6449 (3C 58, 2 kpc, Kothes 2013), PSR J0821-4300 (Puppis A, 1.3 kpc, Reynoso et al. 2017) and PSR B1853+01 (W44, 3 kpc); the first and last thereby fall inside the radius, and the same ATNF package was refrozen on 2026-11-18 to add them. Sagittarius A*: mass (4.297 ± 0.012 stat ± 0.040 sys) million M☉ and distance 8277 ± 9 ± 30 pc from the GRAVITY Collaboration (2022) four-star fit, SIMBAD's VLBA position and the apparent proper motion of Reid & Brunthaler (2020). The Milky Way's center takes the black hole's plotted position, so the 2019 S2-only distance of 8178 pc is superseded there too; it predates GRAVITY's 2021 correction of optical aberrations. Each records compact-object mass, uncertainty, orbital period, visible companion, detection method and primary-paper links, and states its system class in `subtypes` because SIMBAD's types often describe the visible companion. Gaia NS1 is not promoted to confirmed: its source paper favors a neutron star but does not fully exclude a close double-white-dwarf alternative. Published mass ranges and asymmetric intervals are stored as a midpoint or the larger side, as each row's notes state.

Reviewed and left out on 2026-11-05: GRS 1716-249, revised to 6.9 kpc; GRS 1124-683, whose listed 1.7 ± 1.4 kpc is too uncertain to place it; 2A 1822-371, about 7 kpc from its Gaia parallax; Calvera, for which no distance was verified; the candidates Gaia18ajz, Gaia18cbf and MACHO-96-BLG-5; and RBS 1223 and RBS 1774, nearby members of the Magnificent Seven with no defensible single distance. RX J1605.3+3249 is a neutron star here, not a pulsar, because its spin is unconfirmed and ATNF's 6.88 s candidate did not hold up. The live BlackCAT page was unreachable, so its catalogue paper and newer primary literature were reviewed instead. This is a reproducible source-defined catalog, not a claim that every compact remnant physically present inside 10,000 ly has been discovered.

**Nebulae** is a second opt-in overlay: a census of the catalogued nebulae within about 2000 ly, added in reviewed batches on top of the hand-curated 500-ly census and the Orion Nebula showcase. The 500-ly census rules follow; the 2000-ly batches are described after them. A nebula is included when it is a reflection nebula, H II region or planetary nebula listed in NGC/IC, van den Bergh (1966), Sharpless (1959) or HASH, spans at least 5 arcmin, and its adopted distance minus its 1σ error is at most 153.3 pc (500 ly). Distances use the SIMBAD-adopted parallax of the illuminating or central star (Gaia EDR3, else Hipparcos 2007); nebulae lit by several stars use their inverse-variance mean parallax. Apparent sizes come from the Lynds Bright Nebula catalog for named NGC/IC nebulae, the Sharpless diameter for H II regions, the HASH radius (via Chornay & Walton 2021) for Sh 2-216, and twice van den Bergh's maximum radius for vdB-only nebulae. Rendering brightness follows the LBN, vdB or Sharpless surface-brightness class. The census was assembled from all 158 vdB illuminating stars, the southern entries of Magakian's (2003) merged reflection catalog, SIMBAD planetary nebulae and H II regions with qualifying parallaxes, and the nearby Sharpless regions. Van den Bergh type II nebulae (star outside the nebulosity) adopt the star's distance as an approximation; Antares (IC 4606) qualifies only through its large Hipparcos error, so its center lies at about 554 ly. Abell 35 is typed as an H II region because Frew & Parker (2010) identify it as a planetary-nebula mimic. Excluded near misses of the 500-ly census: the Corona Australis nebulae NGC 6726/6727 and IC 4812 (illuminating stars at about 155 pc), the possible planetary nebula FP J1912-0331 (not confirmed in HASH), the Helix Nebula (200 pc, now in the 2000-ly batches), sub-5-arcmin young-star nebulae, dark nebulae and molecular clouds, and H-alpha-only ionized regions such as Spica's. The Orion Nebula (M42, H II region) uses the SIMBAD M42 center, the 388 ± 5 pc VLBA distance of Kounkel et al. (2017), the 65 × 60 arcmin revised-NGC apparent size and the blister geometry of O'Dell (2001): emission mainly from the back surface of a cavity open toward us, ionized by theta1 Orionis C. The Pleiades reflection nebulosity uses the Gaia DR3 cluster center, the 135.74 ± 0.10 pc distance of Alfonso & García-Varela (2023), an approximate 90 × 70 arcmin visual extent and the two dust layers along the line of sight described by Gibson & Nordsieck (2003); the dust is an unrelated cloud the cluster is passing through. Sky extents follow the apparent sizes at the adopted distances; depths, sheet offsets, thicknesses, orientations and palettes are illustrative and documented in each row's `model_note`. The hand-authored rows have no frozen survey input or Python recipe; validation recomputes each Cartesian position from RA, Dec and distance with the shared ICRS-to-Galactic rotation. The 2000-ly batches extend the same rules to an adopted distance minus its error of at most 613.2 pc. Their reviewed inputs live in `catalog-work/nebulae/additions.json` and `scripts/author-nebulae.py` (checked by `npm run catalog:check-authored`) appends them to the overlay without touching the hand-authored rows. Where a star's own parallax is unreliable or the ionizing star is embedded, Gaia DR2 cluster parallaxes (Cantat-Gaudin & Anders 2020; Cantat-Gaudin et al. 2020) or VLBA parallaxes of cluster members (Dzib et al. 2026) are used instead, and planetary-nebula sizes are the SIMBAD-adopted angular diameters. H II regions larger than about 1 degree take their sky shape and relative brightness from a frozen 8-bit mask of the Finkbeiner (2003) H-alpha composite (`catalog-work/nebulae/halpha-masks.json`, rebuilt from the LAMBDA HEALPix map with `--masks`). The mask is a gnomonic grid spanning 1.25 catalogued diameters with the median diffuse background between 1 and 1.5 field radii subtracted and an asinh stretch. The viewer places one puff per lit pixel, weighted by its brightness, and derives the nebula's overall brightness from the peak H-alpha excess. South of the Lynds limit, sizes come from the van den Bergh & Herbst (1975) blue-plate diameters or the ESO/Uppsala Survey (Lauberts 1982), which also brought in the Corona Australis nebulae. Lynds nebulae with a Cederblad or Dorschner & Gürtler identification also qualify, and planetary nebulae without a usable SIMBAD diameter use HASH radii via Chornay & Walton (2021). W40 adopts the 502 ± 4 pc mean Gaia EDR3 parallax of its members (Comerón et al. 2022) rather than the 436 ± 9 pc VLBA value (Ortiz-León et al. 2017), and Sh 2-174 is typed as an H II region for the same reason as Abell 35. Deferred so far: Barnard's Loop, whose published distances (about 170 pc against about 440 pc) disagree. Beyond the census, batch 8 adds the nine most important far nebulae (Lagoon, Trifid, Eagle, Omega, Rosette, Carina, North America and Pelican, Veil and Tarantula) at Gaia cluster or remnant distances and the eclipsing-binary distance of the Large Magellanic Cloud. They are kept out of the surface-brightness zero points. Batch 9 adds seven landmark supernova remnants beyond the census: Simeis 147, the Jellyfish Nebula (IC 443), Puppis A, W44, G1.9+0.3, the Manatee Nebula (W50) around SS 433, and the pulsar wind nebula 3C 58; a remnant whose explosion left a black hole links it through `remnant.black_hole` instead of `remnant.neutron_star`. The Eagle Nebula's sky shape and dark lanes are traced from the ESO wide-field image eso0926a (`catalog-work/nebulae/image-masks.json`), and its Pillars of Creation are 3D columns, rising from a measured, unlit dust base, set in the 3D cavity model of Karim et al. (2025), whose positions, lengths and widths are measured on Hubble's heic1501a and whose order along the line of sight follows McLeod et al. (2015); depths remain illustrative. Batch 10 adds seven landmark H II regions and star-forming complexes beyond the census: W49A and W51 at the VLBA parallaxes of their masers (Zhang et al. 2013; Sato et al. 2010), Cygnus X at the common maser distance of its star-forming regions (Rygl et al. 2012), RCW 49 and the Heart Nebula at the Villafranca Gaia distances of Westerlund 2 and IC 1805, the Soul Nebula at the Hunt & Reffert (2023) distance of IC 1848, and Sh 2-106 at the Gaia DR3 distance of its young cluster (preprint arXiv:2606.31835). Dust hides W49A and W51 in visible light: they carry `"obscured": true`, so the H-alpha of foreground gas in their field only caps their faint hand estimate, and the wavelength bands draw them bright in radio waves and the far infrared. Batch status, open candidates and the step-by-step batch procedure are kept in `docs/nebula-census.md`.

**Molecular clouds** are a separate opt-in overlay built from [Cahlon et al. (2024)](https://doi.org/10.3847/1538-4357/ad0cf8) and its [Harvard Dataverse tables](https://doi.org/10.7910/DVN/BFYDG8). All 65 filtered 3D features in Table 1 are retained; their centers span 116–440 pc (about 378–1435 ly), so every catalog row is within 2000 ly. This is the complete published feature table, not a complete volume-limited cloud census: the underlying Leike et al. (2020) map is effectively limited to about 400 pc, and the paper excludes the incomplete outer 440–613 pc shell from its population analysis. Source mass, equivalent radius, mean and peak hydrogen density, surface area, segmented volume, centers and all 78,326 one-parsec voxel coordinates are retained. Runtime geometry uses a deterministic quarter-sample of 19,606 source voxels, chosen by stable coordinate hash separately within each cloud. Larger, noise-shaped body and rim puffs visually join those sparse samples; those colors, opacity and puff radii are illustrative. The checked-in source manifest pins the two FITS files by Dataverse file ID, byte size and SHA-256, and the native authoring script reproduces the overlay without external packages.

Within 1000 ly the same overlay adds the clouds Cahlon et al. leave out and the catalogued **dark nebulae**; [dark-clouds.md](dark-clouds.md) documents the procedure. New clouds are connected structures above Cahlon's n_H = 25 cm⁻³ boundary with at least 150 one-parsec voxels in the [Edenhofer et al. (2024)](https://doi.org/10.1051/0004-6361/202347628) map, without Cahlon's 500 M☉ floor, unless a Cahlon cloud already holds them. Corona Australis comes from the [Zucker et al. (2021)](https://doi.org/10.3847/1538-4357/ac1f96) cutout of the Leike map, because Edenhofer places most of its dust about 70 pc behind the Gaia distance of its young stars. Dark nebulae come from [Lynds (1962)](https://doi.org/10.1086/190072), Feitzinger & Stüwe (1984) for the southern Milky Way and Barnard (1927). Each is placed at the dust layer where it holds more dust than its surroundings; a [Zucker et al. (2020)](https://doi.org/10.1051/0004-6361/201936145) distance measured inside it replaces the map distance when they agree within 25%, and nebulae whose measured distance contradicts the map are left out. A nebula is drawn with the cloud whose voxels fill it, or with its own map voxels. Unnamed clouds take a name only from evidence: a Zucker et al. sightline through them at its measured distance, or the largest dark nebula they hold.

**Interstellar bubbles** are a third opt-in overlay. This release includes only the Local Bubble, using the mean shell distance, radial range, coordinate spans, typical thickness and geometric center reported by [O'Neill et al. (2024)](https://doi.org/10.3847/1538-4357/ad61de). Its geometry is frozen from the authors' published [interactive Figure 3](https://theo-oneill.github.io/localbubble/plots/distance_interactive.html) at source commit `52aa44614f3036b90fab8fd1beed996d285a7995`. The 786,392-sightline peak-extinction point cloud is reduced to a 128 by 64 Galactic longitude-latitude radius grid using the 95th-percentile published radius in each angular cell. This retains the compact main cavity, narrow Local Chimney, tunnels and nearly the full published coordinate envelope without letting a single parsec-scale source pixel create a long mesh spike. Duplicated pole vertices use the mean of their source samples so the runtime mesh remains watertight. The frozen grid is a faithful low-resolution derivative, not the original parsec-resolution reconstruction.

**Nova rates of galaxies (2026-12-31).** `NOVA_RATES` in `scripts/author-galaxies.py` gives 15 galaxies their novae per year, from the paper of each survey, corrected there for missed novae. Where surveys disagree beyond their errors, the card shows the range: the Milky Way (26 ± 5, Kawash et al. 2022; 47.9 +3.1/−8.3, Zuckerman et al. 2023; the infrared survey of De et al. 2021 gives 46 ± 12) and M51 (18 ± 7 from the ground, Shafter et al. 2000; 172 +46/−37 with Hubble, Mandel et al. 2022, from candidates without spectra). M87 gets a range as well (154 +23/−19 from the ground, Curtin et al. 2015; 352 ± 37 with Hubble, Shara et al. 2023), so other ground-based rates may be too low. Centaurus A takes 28 +17/−11 (Mlangeni et al. 2026, accepted by MNRAS), equal to the independent 28 ± 7 of Ciardullo et al. (1990). Left out: M32 and M110, which rest on one nova or candidate each (Neill & Shara 2005), and the upper limits of NGC 147 and NGC 185.

**Star clusters** are a fourth opt-in overlay, under the Star clusters filter, with Open clusters and Globular clusters as its types. This release holds the open clusters Hyades, Pleiades, Beehive Cluster (Praesepe), the two halves of the Double Cluster (NGC 869 and NGC 884), Messier 67 and NGC 3532, and the globular clusters Omega Centauri, 47 Tucanae, Messier 4, Messier 13, Messier 22, Messier 15 and Terzan 5, all listed in `temp/galactic-landmarks.md`. The globular clusters are described at the end of this paragraph. Centers, member counts within the tidal (Jacobi) radius and in total, masses within that radius, half-member and tidal radii come from the [Hunt & Reffert (2024)](https://doi.org/10.1051/0004-6361/202348662) rows `Melotte_25`, `Melotte_22`, `NGC_2632`, `NGC_869`, `NGC_884`, `NGC_2682` and `NGC_3532`, frozen in `catalog-work/star-clusters/`. The first two come from their [VizieR](https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=J/A%2BA/686/A42) query. The other five were added while every VizieR mirror was unreachable, from the full table redistributed with [Zenodo record 19177686](https://zenodo.org/records/19177686), which matches both VizieR rows in every shared column. The Hunt & Reffert (2023) row `CWNU_1242` lies on the Hyades sightline at 290 pc and is a separate group. Proper motions and radial velocities are the members' Gaia DR3 means from the same rows; the derived space velocities agree with the published (U, V, W) of the Hyades and the Pleiades within 1 km/s. Gaia DR3 holds radial velocities for only 6 and 2 members of NGC 869 and NGC 884, and the NGC 869 mean (−67.6 km/s) is far from spectroscopic values, so both halves of the Double Cluster take the HARPS-N mean of [Dalessandro et al. (2021)](https://doi.org/10.3847/1538-4357/abda43), −47.4 km/s with a 2.9 km/s dispersion. Metallicities are the high-quality spectroscopic [Fe/H] of [Netopil et al. (2016)](https://doi.org/10.1051/0004-6361/201526370); its NGC 2632, NGC 2682 and NGC 3532 rows are frozen from the arXiv source of the paper. The Double Cluster is not in that table and takes the [Fe/H] = −0.30 of 27 red supergiants across the surrounding Perseus complex ([Fanelli et al. 2022](https://doi.org/10.1051/0004-6361/202142492)). Its two halves take the King-profile core radii of [Al et al. (2026)](https://doi.org/10.1093/mnras/stag2280), 2.00′ and 2.38′, converted at the adopted distances; they do not shape the glow. That paper's age (12 ± 1 Myr), photometric distances (2.29 kpc) and observed masses (2,500 and 1,900 M☉) agree with the adopted values and are not more precise once their systematic errors count. Its LAMOST radial velocities (−43.9 and −38.0 km/s) are not adopted: they come from spectra with unremoved binaries, and the literature it cites disagrees on which half moves faster. Its King tidal radii (102′ and 82′) are not the Jacobi radii used here. All are recorded in `catalog-work/star-clusters/source-manifest.json`. The Hyades and the Pleiades take lithium-depletion-boundary ages, the least model-dependent for clusters this young: 125 ± 8 Myr for the Pleiades ([Stauffer et al. 1998](https://doi.org/10.1086/311379); a 2026 Bayesian reanalysis gives 124.5 Myr) and 650 ± 70 Myr for the Hyades ([Martín et al. 2018](https://doi.org/10.3847/1538-4357/aaaeb8)). The other clusters are too old or too distant for that method. The Beehive Cluster takes 670 ± 67 Myr, the median and spread of eleven isochrone ages compiled by [Douglas et al. (2019)](https://doi.org/10.3847/1538-4357/ab2468); the Double Cluster 14 ± 2 Myr, where its main-sequence turnoff, red supergiants and pre-main-sequence stars agree ([Currie et al. 2010](https://doi.org/10.1088/0067-0049/186/2/191)); Messier 67 3.95 ± 0.35 Gyr from asteroseismology of its subgiants and giants ([Reyes et al. 2025](https://doi.org/10.1093/mnras/staf353)); and NGC 3532 300 ± 50 Myr from isochrones fitted to its spectroscopic members ([Fritzewski et al. 2019](https://doi.org/10.1051/0004-6361/201833587)). Integrated apparent V magnitudes of the open clusters are the star-by-star sums of B. Skiff in [Lyngå (1987)](https://cdsarc.cds.unistra.fr/viz-bin/cat/VII/92A) (`lynga-1987.tsv`), adopted with a 0.1 mag error where the summed V light of the Hunt & Reffert (2023) members agrees within 0.1 mag: NGC 869 (5.3), NGC 884 (6.1), the Beehive Cluster (3.1), NGC 3532 (3.0) and the Jewel Box (4.2). Absolute magnitudes follow from the adopted distance and the Hunt & Reffert extinction. Messier 67 has none, since its 6.9 disagrees with the 5.7–6.1 of its Gaia members; neither have the Hyades, the Pleiades and Trumpler 14, which lack a Skiff value. [Kharchenko et al. (2009)](https://doi.org/10.1051/0004-6361/200911979) is not adopted: it makes both halves of the Double Cluster 2–3 mag too bright. The Hunt & Reffert isochrone ages (122, 577, 346, 18, 18, 1,688 and 238 Myr) are less precise and are not adopted. The Pleiades take the Alfonso & García-Varela (2023) distance shared with the Pleiades Nebula; the other clusters take the Hunt & Reffert (2023) member distance. Notable members are reviewed SIMBAD members held by a bundled catalog: those of the former famous-cluster-stars selection in the Western constellation catalog, and HD 14433 (NGC 884) and HD 96544 (NGC 3532) in the naked-eye catalog. NGC 869 and Messier 67 have none; 60 Cancri, a SIMBAD member of Messier 67, lies at a third of its distance. Gaia DR3 astrometry of Alcyone, Merope and Taygeta is too poor for Hunt & Reffert to list them, but SIMBAD lists them as members. No member star record changes. Globular clusters take their centers (Goldsbury et al. 2010; Lanzoni et al. 2010 for Terzan 5), distances ([Baumgardt & Vasiliev 2021](https://doi.org/10.1093/mnras/stab1474)), masses, core, half-light and tidal radii and radial velocities from [Baumgardt’s globular cluster database](https://people.smp.uq.edu.au/HolgerBaumgardt/globular/), and Gaia EDR3 proper motions from [Vasiliev & Baumgardt (2021)](https://doi.org/10.1093/mnras/stab1475), frozen in `catalog-work/star-clusters/baumgardt-globular-clusters.tsv`. [Fe/H] is the [Carretta et al. (2009)](https://doi.org/10.1051/0004-6361/200913003) scale and ages are the isochrone ages of [VandenBerg et al. (2013)](https://doi.org/10.1088/0004-637X/775/2/134), both frozen from the arXiv sources of the papers. Omega Centauri takes the mean age of 8,100 subgiants with their 0.75-Gyr spread ([Clontz et al. 2024](https://arxiv.org/abs/2409.13855)). Terzan 5 holds several populations; it takes the [Fe/H] of its dominant old population, −0.25 ([Origlia et al. 2011](https://doi.org/10.1088/2041-8205/726/2/L20)), and its age, 12.5 ± 0.5 Gyr ([Zullo et al. 2026](https://doi.org/10.1051/0004-6361/202659349)); the Carretta value, a Harris (1996) entry that blends both populations, is kept in the frozen table but not adopted. Integrated apparent V magnitudes are those of [Baumgardt, Sollima & Hilker (2020)](https://doi.org/10.1017/pasa.2020.38), summed star by star, from the same database. Absolute magnitudes are derived from them with the adopted distance and the E(B−V) of Harris (1996, 2010 edition; `harris-2010.tsv`) times 3.1, with his 10 percent error (at least 0.01 mag). Two clusters name a dedicated study: Messier 4, whose dust is not standard, takes A_V = 1.39 ± 0.05 ([Hendricks et al. 2012](https://doi.org/10.1088/0004-6256/144/1/25)), and Terzan 5 takes the average E(B−V) = 2.38 quoted by [Massari et al. (2012)](https://doi.org/10.1088/2041-8205/755/2/L32), so A_V = 7.38, with an assumed 10 percent error for its patchy dust. The mean closest and farthest distances from the Galactic center are the perigalactic and apogalactic distances of the database’s orbit table, computed in model I of [Irrgang et al. (2013)](https://doi.org/10.1051/0004-6361/201220540). The app integrates the same axisymmetric model from the catalog position and space velocity, with the solar motion the table assumes (11.1, 252.24, 7.25 km/s) and the Sun 8.15 kpc from the center, where the Milky Way is drawn, for the trip time, tilt, direction and drawn path, and for the closest and farthest distances of the open clusters, which no table gives; `src/galactic-orbit.test.ts` checks that both agree. The model has no rotating bar, so the paths of clusters that stay in the inner few kiloparsecs, such as Terzan 5, are the least certain. The clusters added on 2026-12-26 and 2026-12-27 follow the same recipe. Messier 80 and NGC 2419, which VandenBerg et al. (2013) lack, take 13.5 ± 1.0 and 13.0 ± 1.0 Gyr from [Dotter et al. (2010)](https://doi.org/10.1088/0004-637X/708/1/698), and Palomar 5 12.0 ± 1.0 Gyr from [Dotter et al. (2011)](https://doi.org/10.1088/0004-637X/738/1/74). NGC 2419 takes the [Fe/H] = −2.09 of 49 giants ([Mucciarelli et al. 2012](https://doi.org/10.1111/j.1365-2966.2012.21847.x)) and Palomar 5 the −1.56 of 15 stars ([Koch & Côté 2017](https://doi.org/10.1051/0004-6361/201629872)) instead of the older −2.20 and −1.41. Messier 14, which VandenBerg et al. (2013) lack, takes an age of 12.5 ± 0.5 Gyr from the isochrones of [Arellano Ferro et al. (2022)](https://doi.org/10.1093/mnras/stac054) and the mean [Fe/H] = −1.13 of 41 red giants ([Johnson et al. 2019](https://doi.org/10.1093/mnras/stz587)) instead of the older −1.39. The Jewel Box takes the Hunt & Reffert row `NGC_4755`, the age of 14 ± 2 Myr of [Bonatto et al. (2006)](https://doi.org/10.1051/0004-6361:20065092) (the Hunt & Reffert isochrone age is 23 Myr) and the mean velocity of 56 stars, −20 km/s with a 5 km/s dispersion, of [Evans et al. (2005)](https://doi.org/10.1051/0004-6361:20042446), since Gaia DR3 holds only 10 members’ velocities; no spectroscopic [Fe/H] exists to adopt. Harris’s own V of 13.85 for Terzan 5 is superseded by 12.36 and kept in the frozen table only. Globular clusters have no member counts; the glow follows an Elson–Fall–Freeman profile whose slope is fitted so that, cut at the tidal radius, it has the published core and half-light radii, and its brightest giants are drawn as tiny star puffs that resolve as the camera approaches.

Bright-star temperatures and metallicities come from frozen `mesFe_h` ranked bibliographic measurements. Linear diameter measurements from `mesDiameter` become radii using the IAU nominal solar-radius scale. The reviewed physical-property subsets refreshed on 2026-10-01 contain 54 exact-Hipparcos rows from the 17,219-star evolutionary-model catalog of Allende Prieto & Lambert (1999), 77 rows from the 107,619-star McDonald et al. (2012) SED catalog, and ten unambiguous Hohle et al. (2010) massive-star rows. Eligible single-star masses, radii and temperatures use the former; its masses are withheld for unresolved systems and for stars whose adopted metallicity falls outside ±0.3 dex. The latter supplies fallback temperatures and luminosities, with Stefan–Boltzmann radii derived when no stronger radius exists. Reviewed source rows add interferometric and spectroscopic parameters for Menkar, high-quality exact-Hipparcos 2017 SED parameters for Beta Gruis and Gacrux, Antares A's mass and age-range midpoint, and Shaula A's component mass. Fields without a reviewed frozen source remain blank; Mizar A remains unfilled because the available system/component matches are ambiguous. The row notes and provenance retain the contributing bibcodes.

The policy-aware rank-1000 object is **WISE J105553.59-165216.3** (`cns5-2673`) at **13.947001394700 pc**; the next eligible object is `cns5-0851` at **13.948647963283 pc**. Their linearized parallax-only one-sigma intervals overlap, so nominal ranking is retained without claiming statistically secure membership. The original audited 1100-row buffer excluded 47 aggregate SIMBAD `**` records and nine tentative `BD?` records before selecting 1000 individuals. Nine individually reviewed component exceptions now admit source rows carrying broad `**` classifications; 38 unreviewed aggregate rows and nine tentative `BD?` rows remain excluded.

On 2026-10-20, **Gaia DR3 6305165514134625024 / CNS5 3707** (`cns5-3707`) was excluded from confirmed nearby membership. [Reyle et al. (2023)](https://arxiv.org/abs/2302.02810) identified a likely red background object blended with a blue source. [Kirkpatrick et al. (2024), Tables 3 and A2](https://arxiv.org/pdf/2312.03639), list it as a background object following Palomar/DBSP spectroscopy on 2022-05-24. Its Gaia/CNS5 parallax must not imply a reliable nearby distance or inferred stellar properties. The exact-identity [membership review](../catalog-work/nearest-1000/reviewed-membership-exclusions.json) retains the previous catalog row, full provenance, original CNS5 line (including photometry), Gaia and SIMBAD records, and the nearest-100 candidate record as historical observations. Nearest-100 already excludes this candidate. Nearest-1000 refills its place with the next ranked eligible object, WISE J105553.59-165216.3, keeping 1036 non-Sun objects plus Sun. All surviving catalog rows and effective component records are unchanged.

After the 2026-10-06 [companion property review](companion-property-enrichment.md), nearest-1000 non-Sun coverage is: 1036 constellations and source astrometric snapshots (including explicitly shared component approximations), 976 spectra, 552 absolute Johnson V magnitudes, 872 temperatures, 601 masses, 610 bolometric luminosities, 631 radii, 611 metallicities, 90 ages and 684 raw radial velocities. These counts include reviewed shared physical enrichment and explicitly labeled estimates; they are not counts of independent measurements. Radial-velocity precedence is existing nearest-100 curated data, then a reviewed literature override, CNS5, and finally an exact-identifier Gaia DR3 fallback; existing curated values retain precedence. Individual-component reviews can explicitly withhold a former blended or orbit-contaminated velocity, with the source alternative retained in provenance. After splitting, a component-specific property supplement may restore reviewed physical observations and explicitly shared systemic RVs for approximate bulk motion; individual orbital velocities remain unmodeled. The literature override supplies Tabit's missing motion from Maldonado et al. (2010). Gaia fallback uncertainties and source quality flags remain in provenance for review, and new white-dwarf spectroscopic velocities remain withheld because gravitational redshift may contaminate space motion. Gaia physical parameters are model-derived, while Gaia radial velocities are spectroscopic measurements. GSP-Phot temperature and `[M/H]` metallicity plus FLAME percentile bounds are retained in provenance. FLAME mass and age are adopted only when the first `flags_flame` digit is `0` and Gaia's own GSP-Phot `[M/H]` lies within 0.3 dex of solar, because they assume solar-metallicity tracks ([literature-conflict review](literature-conflict-review.md)); luminosity and radius may remain valid when mass/age is unavailable (`A=2`), and use the accepted distance/parallax flag policy. Brown dwarfs and white dwarfs do not receive generic Gaia stellar-model properties.

Display names prefer a frozen SIMBAD `NAME` alias when one exists, so machine identifiers such as `* alf Boo` become `Arcturus`. Remaining SIMBAD object-class prefixes are removed, repeated whitespace is collapsed, and Bayer abbreviations are expanded (`* bet Hyi` becomes `Beta Hyi`). Stable Star View IDs do not change, and the original SIMBAD `main_id` remains in provenance.

On 2026-10-05, Fomalhaut C (LP 876-10, CNS5 5623, Gaia DR3
6623351805412369024) was admitted as a reviewed individual-component exception
to the SIMBAD `**` exclusion. [Mamajek et al. 2013](https://arxiv.org/abs/1310.0764)
supports its wide-system membership and does not confirm the reported close
companion. The review is frozen in
`catalog-work/nearest-1000/individual-object-overrides.json`, hashed in generated
provenance, and applied by the authoring recipe. C keeps its own exact astrometry,
Gaia radial velocity, Mann mass/radius supplements, and individually matched
physical enrichment. No hypothetical Ca/Cb records are created. Reviewed
companions are additive: the 1000-object baseline is retained, so the package
now contains 1036 non-Sun objects plus Sun after the broader
[25 pc companion review](companion-expansion-25pc.md). Baseline cutoffs and overall
ranks are recorded separately; selection flags use actual selected IDs. Reviewed
close companions have their own records, with component measurements adopted
only when individually sourced. Shared source positions/proper motions are
explicitly approximate, and individual radial velocities and blended physical
estimates are withheld. The review inputs and their hashes are retained in
provenance; the smaller catalogs keep their frozen membership snapshots.

The Nearest 100 objects package contains exactly **100 individual non-Sun objects plus Sun**, ranked by adopted nominal J2000 distance. It is a frozen source-based catalog, not a complete or continuously current 2026 census. Stars, white dwarfs, brown dwarfs and sub-brown dwarfs are eligible; planet rows, aggregate system rows and tentative source `ObjType` endings `?` are excluded. The only explicitly approved exceptions are the vetted default members **EZ Aquarii B/C (Seq 27/28)**, whose raw `LM?` classifications remain recorded unchanged. Preserving these two existing rows is not a new classification measurement.

The release contains 78 stars, 6 white dwarfs, 15 brown dwarfs and 1 sub-brown dwarf, excluding Sun. Including Sun, all 101 rows have spectral types, 97 have temperatures, 50 have absolute Johnson V magnitudes, 66 have masses, 68 have bolometric luminosities, 67 have radii and 70 have complete velocity triplets. These counts include preserved neighbor data, [M-dwarf supplements](#m-dwarf-physical-supplements) and explicitly estimated class temperatures, not just individually measured values. All 100 non-Sun rows have a constellation; Sun deliberately does not.

The default catalog retains its 22 objects, IDs, positions, and curated physical properties. It now includes raw astrometry and constellations; unreviewed legacy radial velocities are withheld rather than silently promoted into full motion. All 22 rows are retained as curated overrides in both larger packages, including the corrected Sirius systemic velocity and the Akeson et al. (2021) Alpha Centauri AB barycentric motion shared by A and B. Their original source notes remain authoritative; source-table alternatives are recorded for audit, not silently substituted.

## Files and Sources

- Runtime packages: [nearest-100](../src/data/catalogs/nearest-100/), and [nearest-1000](../src/data/catalogs/nearest-1000/).
- Per-object field statuses, raw classifications/measurement references/errors, epoch assumptions, complete 160-candidate buffer audit, 155 eligible ranks, five explicit exclusions, two approved default exceptions and CNS5 crossmatches: [provenance.json](../src/data/catalogs/nearest-100/provenance.json). This is authoring metadata, not browser geometry input.
- Frozen adopted source subset, default-row overrides and extracted temperature calibration: [source-input.json](../catalog-work/nearest-100/source-input.json), checked by [source-input.sha256](../catalog-work/nearest-100/source-input.sha256).
- Executable authoring recipe: [author-nearest100.py](../scripts/author-nearest100.py); environment: the project's [requirements.txt](../requirements.txt).
- Nearest-1000 frozen CNS5/SIMBAD/Gaia inputs, ADQL, manifest, and checksums: [catalog-work/nearest-1000](../catalog-work/nearest-1000/); executable recipe: [author-nearest1000.py](../scripts/author-nearest1000.py).
- Bright-stars frozen SIMBAD snapshot and selection query: [catalog-work/bright-stars](../catalog-work/bright-stars/); the retired catalog built from it is frozen in [retired-catalog](../catalog-work/bright-stars/retired-catalog/).
- Compact-remnant frozen ATNF v2.9.0 records and glitches, reviewed binary masses, dormant systems, manifest and checksums: [catalog-work/compact-remnants](../catalog-work/compact-remnants/); executable recipe: [author-compact-remnants.py](../scripts/author-compact-remnants.py) (`--freeze <psrcat.db> <glitch.db>` reselects from a new ATNF package; `--freeze-model` then refreshes the NE2025 distances with the `mwprop` package from `requirements.txt`, whose undeclared dependencies matplotlib, mpmath and scipy are listed there too); runtime provenance: [provenance.json](../src/data/overlays/compact-remnants/provenance.json).
- Naked-eye stars (SIMBAD V <= 6.5 within 20,000 ly): frozen SIMBAD, hierarchy-parent, Gaia DR3, Bailer-Jones and mesFe_h snapshot in [catalog-work/naked-eye-stars](../catalog-work/naked-eye-stars/), refreshed with `python3 scripts/refresh-catalog-sources.py naked-eye-stars --simbad-url <mirror>`; exact-HIP Allende Prieto & Lambert (1999) and McDonald et al. (2012) rows are added with `python3 scripts/refresh-catalog-sources.py hipparcos-models --output catalog-work/naked-eye-stars --retrieved <date> --vizier-url <mirror>`, which reads the complete VizieR tables over ASU (served by official mirrors such as vizier.idia.ac.za while TAPVizieR is unavailable) and keeps rows whose HIP equals a unique SIMBAD HIP alias; executable recipe: [author-naked-eye-stars.py](../scripts/author-naked-eye-stars.py).
- Notable distant stars (measured pulsar companions): [catalog-work/notable-distant-stars](../catalog-work/notable-distant-stars/); executable recipe: [author-notable-distant-stars.py](../scripts/author-notable-distant-stars.py).
- Pulsar planets: separately frozen [pulsar-planets.csv](../catalog-work/nearby-planets/pulsar-planets.csv) NASA Exoplanet Archive query; refresh only it with `python3 scripts/author-nearby-planets.py --refresh --pulsars --retrieved <date>`.
- Hand-curated nebula overlay: [manifest.json](../src/data/overlays/nebulae/manifest.json) and [objects.json](../src/data/overlays/nebulae/objects.json); per-row sources and model notes are inline.
- Cahlon molecular-cloud overlay: frozen [source manifest](../catalog-work/molecular-clouds/source-manifest.json), generated [manifest](../src/data/overlays/molecular-clouds/manifest.json) and [objects](../src/data/overlays/molecular-clouds/objects.json); reproduce from the two pinned FITS downloads with `node scripts/author-molecular-clouds.mjs check <Table1.fits> <positions.fits>`; the added clouds and dark nebulae come from the frozen [additions](../catalog-work/molecular-clouds/additions.json), measured by `scripts/author-dark-clouds.py --measure`.
- Interstellar-bubble overlay: [manifest.json](../src/data/overlays/bubbles/manifest.json), [objects.json](../src/data/overlays/bubbles/objects.json) and the frozen [directional surface grid](../src/data/overlays/bubbles/local-bubble-surface.json). Reproduce the grid from the authors' `distance_interactive.html` with `node scripts/author-local-bubble-surface.mjs <path> --check`.
- M-dwarf supplement inputs (Cifuentes et al. 2020 table, exact-identifier crossmatch, 2MASS PSC export and query, checksums): [catalog-work/physical-supplements](../catalog-work/physical-supplements/); shared logic: [mdwarf.py](../scripts/catalog_sources/mdwarf.py).

| Source | Frozen Version | Use |
| --- | --- | --- |
| [Reyle et al., 10pc census](https://cdsarc.cds.unistra.fr/ftp/J/A+A/650/A201/ReadMe), 2021A&A...650A.201R | tablea1, 25-Aug-2023; 562 actual records | Primary individual membership, astrometry, spectral types, compiled V |
| [Golovin et al., CNS5](https://cdsarc.cds.unistra.fr/ftp/J/A+A/670/A19/ReadMe), 2023A&A...670A..19G | Corrected 13-Dec-2023; 5,909 actual records | Independent membership, identity and parallax audit |
| [Pecaut & Mamajek](https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt), 2013ApJS..208....9P | Online dwarf sequence 2022.04.16 | Mean class temperature estimates only |
| [NASA Sun Fact Sheet](https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html) | 9-May-2024 | Solar absolute visual magnitude +4.83, not bolometric magnitude |
| [SIMBAD](https://simbad.cds.unistra.fr/simbad/) and [Bright Star Catalogue V/50](https://cdsarc.cds.unistra.fr/viz-bin/cat/V/50) | TAP baseline 25-Sep-2026 and V=2.42-2.69 expansion 30-Sep-2026; BSC5 combined V for Acrux | Bright-star identities, astrometry, spectra, Johnson V and radial velocities |
| [Allende Prieto & Lambert](https://cdsarc.cds.unistra.fr/viz-bin/cat/J/A+A/352/555), [McDonald et al.](https://cdsarc.cds.unistra.fr/viz-bin/cat/J/MNRAS/427/343), and [Hohle et al.](https://cdsarc.cds.unistra.fr/viz-bin/cat/J/AN/331/349) | Exact-Hipparcos subsets frozen 1-Oct-2026; 54, 77 and 10 rows | Bright-star model masses, temperatures and radii; SED luminosities; massive-star model masses |
| [McDonald et al. (2017)](https://cdsarc.cds.unistra.fr/viz-bin/cat/J/MNRAS/471/770) and [Wittkowski et al. (2006)](https://doi.org/10.1051/0004-6361:20066032) | Reviewed exact-Hipparcos rows and Menkar interferometry frozen 1-Oct-2026 | Temperature, luminosity and radius for Beta Gruis/Gacrux; temperature, mass, luminosity and radius for Menkar |
| [Astropy get_constellation](https://docs.astropy.org/en/stable/api/astropy.coordinates.get_constellation.html) | Astropy 8.0.2; Roman 1987 [VI/42](https://cdsarc.cds.unistra.fr/viz-bin/cat/VI/42) | Offline IAU boundary assignment |
| [Cifuentes et al.](https://cdsarc.cds.unistra.fr/ftp/J/A+A/642/A115/ReadMe), 2020A&A...642A.115C | CDS 20-Jul-2020, 2479 records; frozen 2026-09-29 | M-dwarf SED luminosity, temperature, radius and mass |
| [Mann et al. 2019](https://ui.adsabs.harvard.edu/abs/2019ApJ...871...63M/abstract) and [2015](https://ui.adsabs.harvard.edu/abs/2015ApJ...804...64M/abstract) | 2019 Table 6 (n=5, no [Fe/H]); 2015 Table 1 Eq. 4 | Masses and radii from absolute 2MASS Ks |
| [2MASS PSC](https://cdsarc.cds.unistra.fr/viz-bin/cat/II/246), 2006AJ....131.1163S | VizieR TAP II/246/out, 937 exact designations; frozen 2026-09-29 | Ks photometry and quality flags for Mann relations |

The nearest-1000 CNS5/SIMBAD/Gaia snapshot was refreshed on 2026-09-25; the nearest-100 frozen inputs were acquired on 2026-09-15. SHA-256 hashes of the original ReadMe files, decompressed CDS tables and complete temperature reference are retained inside the frozen inputs. Counts are verified against downloaded records, not the older paper abstracts. The original full survey downloads are temporary authoring inputs and are **not** checked into the browser source tree. Cite the source catalogs, individual bibliography in their records, CDS/VizieR and the temperature-table author when reusing these data; review their current redistribution terms for republication. No new upstream license is asserted here.

## Membership and Cutoff Audit

The complete 562-row 10pc table was scanned: 85 Planet rows were excluded, leaving 477 non-planet source-listed entries, not all release-eligible. All 160 non-planet records with source parallax at least 150 mas were frozen, extending to 6.6667 pc before epoch normalization. No magnitude, temperature or RV requirement was used to choose membership. Every candidate has the required position, parallax, epoch and both proper-motion components.

Policy revision `confirmed-membership-v2` keeps those same raw source snapshots and all candidate records. Seven buffer records have tentative types: Seq 27, 28, 146, 161, 198, 199 (`LM?`) and 1001 (`BD?`). Exclude **146 (GJ 570 C), 161 (GJ 661 B), 198 (GJ 644 Ba), 199 (GJ 644 Bb), and 1001 (Gaia EDR3 6305165514134625024)**. Preserve only Seq 27/28 under the explicitly approved default-membership exception, including their existing type, measurements, unknowns and source notes. This yields 155 eligible candidates. No raw `ObjType` is rewritten or stripped of `?`. The frozen input records exclusion/exception lists; provenance records raw types, reasons and per-object overrides. CNS5 crossmatching accounts for an object but does not by itself confirm its classification.

All 141 CNS5 rows with parallax at least 150 mas were audited. Exact Gaia-ID matching covers 112; the other 29 have explicit reviewed direction/identity matches, including one-to-many mappings for unresolved systems. No CNS5 aggregate row is added as another star. Raw epoch separations are retained as a crossmatch check, not mistaken for common-epoch precision astrometry. No matching CNS5 object inside this buffer remains unaccounted for. Curated 10pc astrometry remains primary: for example, GJ 1005 A/B uses 166.6 +/-0.3 mas from Benedict et al. (2016AJ....152..141B), rather than CNS5's less accurate Hipparcos 200.53 mas. This matters because the latter would move it inside the cutoff.

Eligible non-Sun objects are sorted by **unrounded adopted J2000 distance, then ASCII stable ID for exact distance ties**. Exactly 100 are retained, then Sun is added. Existing object IDs take precedence; other IDs use the frozen 10pc object sequence, not its system number. Gaia IDs are strings throughout. Existing Cartesian vectors stay at their original precision; their adopted distances are the unrounded vector norms. New rank keys and constellation assignments use full-precision normalized directions, independently of the nine-decimal Cartesian export. In provenance, `bufferRank` covers all 160 candidates; `rank` covers only the 155 eligible objects and is null for excluded rows. Exclusions always have `selected: false`, regardless of distance or uncertainty.

Nominal rank 100 is **GJ 229 A**, ID `10pc-0138`, Seq 138/system 75, at **5.7611540773387215 pc**, in **Lepus**. Its source classification is confirmed `LM`, with M1 spectrum (2002AJ....123.2002H). The adopted 10pc Gaia EDR3 solution (2020yCat.1350....0G) has J2016.0 RA 92.643579082 deg, Dec -21.867823113 deg, parallax 173.574 +/-0.017 mas, and proper motion -135.691607948/-719.178133955 mas/yr (RA includes cos Dec); RV is 4.734 km/s (2018A&A...616A...7S). Full space motion is propagated to J2000. CNS5 1528/GJ 229 A matches Gaia ID `2940856402123426176` exactly and records parallax 173.59297083190438 +/-0.019386925 mas with the same J2016 position/proper motion to source precision. The curated 10pc solution remains primary. Its 3660 K temperature is a class estimate; component V, mass and luminosity remain unadopted.

Rank 101 is **Alsafi**, 5.763454098527352 pc; rank 102 is **GJ 229 B**, 5.774005427565103 pc. There is no exact cutoff tie or split cutoff-tied system, although A is selected and B is outside the nominal cutoff under their separately adopted parallaxes. GJ 229 A has linearized parallax-only distance sigma 0.000564260407 pc; Alsafi's 0.002485038826 pc and GJ 229 B's 0.037339835319 pc intervals both overlap it. CNS5 1529 records an alternate GJ 229 B parallax of 173.6999969482422 +/-0.05 mas (2018A&A...616A...1G), which could move B inside the cutoff; the curated dedicated 10pc value 173.19 +/-1.12 mas (2012ApJ...752...56F) is retained. This is an explicit solution-choice and cutoff uncertainty, not statistically secure membership or a posterior rank probability.

The removed Gaia candidate remains at buffer position 100, 5.746290912879668 pc, with raw `BD?`, CNS5 3707/GJ 12151 crossmatch, and parallax 174.0253 +/-1.9006 mas (linearized distance sigma 0.062757544501 pc). Its uncertainty cannot restore eligibility. Nominal-cutoff and one-sigma-interval overlap flags are retained for all 160 buffer records as diagnostics only. No confirmed spectrum, V, temperature or velocity is invented for it.

Possible companions mentioned only in source comments are not invented as extra rows. In particular, the frozen 2023 interpretation of 2MASS J09393548-2448279 is one catalog entry with a possible unresolved companion. Later discoveries or resolved multiplicity require a new audited source release. GJ 229 B and its potential multiplicity are outside this nominal cutoff. Neither this catalog nor the finite buffer establishes undiscovered-object completeness, nor does the buffer cover every remote low-significance distance tail.

## Astrometry and Unknown Values

Enriched runtime rows retain source ICRS right ascension, declination, source epoch, parallax, `mu_alpha cos(delta)`, declination proper motion, uncertainties, compact references, and nullable radial velocity. These measurements are distinct from the adopted Cartesian J2000 snapshot. A full Cartesian triplet remains authoritative when already curated. Otherwise raw astrometry with RV can produce full motion; raw proper motion without RV produces only a Sun-relative transverse vector. Missing RV is never stored or computed as zero.

Luhman 16 A/B use resolved Johnson V snapshots of `23.25 +/- 0.10` and `24.07 +/- 0.10` from [Boffin et al. (2014), Table 2](https://arxiv.org/pdf/1312.1303), observed on 2013-06-16. Absolute V is derived with the retained catalog distance, giving approximately `26.75` and `27.57`. The frozen primary overrides also retain the [Ishikawa et al. (2025), Table 2](https://arxiv.org/html/2503.19322v1#S4.T2) component RVs, `16.7 +/- 0.3` and `20.4 +/- 0.4 km/s`, from 2018-04-21 through 2018-06-29. Those uncertainties are weighted scatter across spectral orders, not formal standard errors. The shared component pool exposes these as independent `radial_velocity_observation` records with their dates and scope; the inspector displays them without treating them as systemic velocities or combining them with different-epoch proper motions into a constant bulk vector. Original astrometry, physical properties, and nullable Cartesian velocities remain preserved across the default, nearest-100 and nearest-1000 catalogs.

Targeted landmark overrides are stored in `catalog-work/landmark-stars/radial-velocity-overrides.csv` instead of altering the frozen SIMBAD exports. Tabit adopts `24.11 +/- 0.08 km/s` from Maldonado et al. (2010). Tau Scorpii adopts `3.15 +/- 0.70 km/s`, the mean of Cazorla et al.'s two same-epoch HEROS measurements while retaining their individual uncertainty, in place of the frozen `-650.47 km/s` survey outlier. Theta Carinae is an SB1, so it adopts Hubrig et al.'s orbital systemic velocity `20.18 +/- 0.04 km/s` rather than the frozen `+459.7 km/s` survey value. The rejected values, adopted measurements, references, and rationale remain together in provenance.

Solid arrows show complete motion after the existing approximate Galactic-rest display offset, including a solar-motion arrow for the Sun. Dashed shafts show incomplete Sun-relative transverse motion and receive no solar offset. The arrowhead remains solid so its projected direction is legible. The inspector states `Full space motion` or `Transverse only; radial velocity unavailable` in addition to the line style.

Positions are Galactic Cartesian **Sun-relative** parsecs: x toward Galactic center, y toward longitude 90 degrees, z toward the north Galactic pole. They are not Three.js world coordinates and have no solar Galactic-center position offset. The axes are the standard Astropy ICRS/Galactic frame transformation. Small Solar-System barycentric/heliocentric offsets are neglected at this map's precision.

The source coordinate frame is ICRS, while its separate Epoch column is the position epoch. The helper uses Astropy `SkyCoord.apply_space_motion` to normalize to J2000.0 and then transforms to Galactic coordinates. Source decimal years are treated consistently as Julian years TT; their published precision (including 0.1-year epoch rounding) is not improved by the transformation. Full propagation uses available proper motion and an adopted RV. If RV is missing or withheld, propagation is transverse-only using Astropy's implicit zero-RV approximation. This is an assumption for the position calculation, **not a measured zero velocity**. All output velocity fields remain blank in that case.

New white-dwarf spectroscopic RVs are withheld because gravitational redshift may contaminate them. Sirius A/B preserve the true systemic RV correction from Bond et al. (2017), not Sirius B's gravitationally redshifted spectrum. Alpha Centauri A/B share the Akeson et al. (2021) barycenter proper motion and systemic RV, rather than their orbit-contaminated component motions. Other complete motions follow the source proper motion and spectroscopic RV; no binary orbit solution or solar Galactic velocity offset is added. The map is static, not an orbit integrator. Individual binary components can share rounded system positions: no fabricated AU separation is introduced, and distinct coincident objects cannot yield meaningful observer-relative companion brightness.

Only the source **Vmag** column is considered for new absolute Johnson V. For new members in a system with multiple non-planet census entries, even an apparently plausible V is conservatively withheld unless separately vetted; combined flux is never assigned to each component. System member counts use the full census, not just the selected 100. For accepted single-source V, `M_V = V - 5 log10(distance_pc / 10)`, with negligible local extinction assumed. The compilation does not give individual V uncertainties, photometric epochs or passband measurement bibliography: these remain explicitly unavailable. Variability and observer-to-target extinction are not modeled. Gaia G, estimated GCode 10/20 values, infrared magnitudes and class mean Mv are never substituted for V.

Suitable dwarf spectral classes get **estimated**, not measured, temperatures from Pecaut-Mamajek. Intermediate subtypes interpolate between bracketing entries of the same family; no extrapolation is made. Unknown/limited/peculiar/subdwarf types, new white dwarfs and the subgiant Procyon A receive no generic dwarf temperature. Mean-sequence masses and luminosities are never substituted; blank masses, luminosities and radii may be filled only by the [M-dwarf supplements](#m-dwarf-physical-supplements). The pre-existing measured/adopted/estimated neighbor fields remain unchanged. Empty cells always mean unknown/not adopted, never zero; zero and negative magnitudes are valid measurements.

## M-Dwarf Physical Supplements

Two frozen sources fill physical properties of K5–M9.5 dwarfs across the default, nearest-100 and nearest-1000 catalogs:

- **Cifuentes et al. (2020)**: VOSA SED-integrated bolometric luminosity (`measured`), BT-Settl effective temperature (`model-derived`, ±50 K or ±25 K at or below 2400 K), Stefan–Boltzmann radius (`derived`) and Schweitzer et al. (2019) radius–mass relation mass (`empirical-relation`).
- **Mann et al. (2019)** mass, $\log_{10} M = \sum_{i=0}^{5} a_i (M_{K_S} - 7.5)^i$ (Table 6, n=5, no [Fe/H], 2.0% scatter, valid $4 \le M_{K_S} \le 11$), and **Mann et al. (2015)** radius, $R = 1.9515 - 0.3520\,M_{K_S} + 0.01680\,M_{K_S}^2$ (Table 1, 2.89% scatter, valid $4.6 \le M_{K_S} \le 9.8$ and K7–M7). Both are `empirical-relation` values from 2MASS Ks and the row's adopted distance: $M_{K_S} = K_S - 5 \log_{10}(d/10)$. Uncertainties combine the published scatter with Ks and parallax errors.

**Identity** uses exact identifiers only. The frozen `crossmatch.csv` maps each Star View ID to the 2MASS, CARMENES Karmn and Gaia DR2 aliases in its exact SIMBAD CNS5 record; nearest-100 components that share a CNS5 system record, or have none, use only their 10pc Gaia DR2 identifier. Cifuentes rows match by Karmn or Gaia DR2 primary identifier. An identifier or catalog row claimed by several objects, or a SIMBAD record listing several 2MASS designations, adopts nothing. No positional matching is used.

**Eligibility** (stars without a spectral type have [their own rule](#red-dwarfs-without-a-spectral-type-2026-12-10)) requires type `star` or `brown_dwarf` and a parsed K5–M9.5 dwarf spectral type: subdwarfs, giants/subgiants, composite, peculiar-abundance and unparsed types are excluded, as are white dwarfs and L/T/Y objects. SIMBAD `LM*` (low-mass star) rows earlier than M7 are typed `star`. SIMBAD also gives `LM*` to young brown dwarfs near the hydrogen-burning limit (Eta Tel B, LP 944-20), so later or unclassified `LM*` rows are stars only when [author-ultracool-types.py](../scripts/author-ultracool-types.py) finds a field age in UltracoolSheet v2.1.0: no youth evidence, an M7–M9.5 type and a field age (field gravity alone only up to M8.5), or a system-age mass more than 3σ above the limit. An `LM*` row without an UltracoolSheet row is a star when its CNS5 Gaia BP−RP is bluer than an M6.5 dwarf (4.50) and its absolute G lies within 1 mag of the Pecaut-Mamajek dwarf sequence at that colour: a brown dwarf is that warm only while very young, when it lies well above the sequence. This retyped 28 objects, among them six M7 labels with the colour and brightness of M5.5–M6 dwarfs and Mann masses of 0.11–0.15 M☉ (LP 623-40, LP 546-24, LP 89-187, LSPM J1025+0512, 2MASS J11154810+2746157, 2MASS J04362265+5211506). All others stay brown dwarfs. Frozen rows: `catalog-work/shared-enrichment/ultracool-types`; result: `reviewed-ultracool-types.json`. Brown dwarfs with a T or Y type, their own or UltracoolSheet's, do not keep SIMBAD's low-mass-star class among their subtypes (no star is that cool; WISE J0628-8057 has only UltracoolSheet's photometric T9). Cifuentes values are withheld for close multiples (`Multiple`), Gaia DR2 RUWE>1.41 (`RUWE`) or when the Cifuentes distance differs from the adopted distance by more than 5%; `Young` withholds only the mass. Mann relations are withheld when the 2MASS Ks quality is not A/B, the blend flag is not 1 or the contamination flag is not 0; when another CNS5 object lies within 5 arcsec after linear propagation to J2016.0; or when Cifuentes flags the star as multiple, RUWE or young. Metallicity is not used as a gate because nearest-1000 metallicities are GSP-Phot estimates.

**Precedence** per field is: existing curated value (never overwritten, including class-estimated temperatures) > mass: Mann 2019 > Cifuentes > Gaia FLAME; radius: Cifuentes > Mann 2015 > Gaia FLAME; temperature and luminosity: Cifuentes > Gaia DR3. In nearest-1000 non-override rows, supplements therefore replace Gaia DR3 values; the replaced Gaia observation stays in `physicalObservations`. Each supplemented row appends a source sentence to its notes, and provenance records the identity, per-source audit, withholding reasons and adopted source per field under `physicalSupplements`.

On the overlap, Mann masses run a median 7% below Cifuentes masses (248 stars), Cifuentes and Mann radii agree to 1.5% (236), and Cifuentes radii are a median 10% below Gaia FLAME radii (141). Ages and metallicities are not supplemented.

## Constellations

Constellation means the object's **Earth-view IAU sky region at the adopted snapshot**, independent of brightness, the selected visibility observer, camera direction or distance units. It does not imply membership in a physical stellar group or a visible stick figure. Brown dwarfs and objects without V photometry still have sky coordinates and receive assignments.

The helper calls Astropy `get_constellation(..., short_name=False, constellation_list='iau')` on the high-precision normalized direction before Cartesian rounding. Astropy transforms the coordinates to the B1875 boundary frame and applies Roman's Delporte-boundary table. It does **not** propagate physical stellar motion to 1875. The original default positions are inverted from Galactic to ICRS instead of being overwritten.

Astropy's full-name table (checked with 8.0.2) uses the spellings `Chamaleon`, `Ophiucus` and `Pisces Austrinus`; the helper normalizes these to canonical **Chamaeleon**, **Ophiuchus** and **Piscis Austrinus**, normalizes Bootes to ASCII, and trims name-table whitespace (including trailing whitespace after Crux). All **88 normalized names** were compared with the parent parser's canonical vocabulary, with no parser changes. This does not change boundary calculations. Every shipped assignment is checked again from its exported vector and at eight offsets one arcsecond away. Known landmarks include Sirius A/B in Canis Major, Proxima in Centaurus, Barnard's Star in Ophiuchus and GJ 229 A in Lepus. A synthetic two-arcsecond pair straddling the Cepheus/Ursa Minor boundary is also frozen in provenance and tested during reproduction. The Sun has no fixed constellation in this static origin-centered model; its cell stays blank. Custom unknown non-Sun values are distinct from this Sun exception.

## Reproduce Offline

Normal application builds, tests and browsing use **Node/TypeScript and checked-in data only**. No Python, live catalog query or network request is needed to use the package. Python is optional authoring tooling. This recipe was executed with Python 3.11.9 on macOS; use Python 3.11 or newer compatible with the pinned packages. No sudo or application package changes are required.

The recipes use the project environment from `requirements.txt`. With it installed, these commands are offline and make no changes:

```sh
python3 scripts/author-nearest100.py default
python3 scripts/author-nearest100.py build --check
python3 -m unittest scripts.tests.test_catalog_sources
python3 scripts/author-nearest1000.py build --check
```

To generate the same three package files into a fresh authoring directory:

```sh
python3 scripts/author-nearest100.py build --output /tmp/star-view-rebuilt-catalog
```

The build verifies the input checksum and policy revision, all 160 candidates' required astrometry, 155 eligible/five excluded records, two approved tentative-default exceptions, duplicate IDs/names, exact equality of all 22 frozen default rows plus M-dwarf supplements with the current default catalog, all constellation assignments, the boundary fixture and exact count/cutoff. It refuses to overwrite existing output without `--force`. The `--check` mode compares all three files, including provenance, byte for byte. IERS auto-download is disabled. The default helper's `--write` mode only appends missing constellation and physical columns and fills blank physical fields from the frozen M-dwarf supplements, after asserting that all existing field values are unchanged (notes may only gain a source sentence); the source-reviewed NASA Sun edit is not a generic runtime fallback.

For this policy-only correction, the five original raw-download SHA-256 values were verified unchanged before regenerating decisions/checksum with the updated helper. All 160 raw candidate records, 141 CNS5 audit rows/matches, 22 default rows, calibration values and source metadata were then compared unchanged. With those same already-downloaded snapshots, the intentional regeneration commands are:

```sh
python3 scripts/author-nearest100.py freeze /tmp/star-view-nearest100-sources --force
python3 scripts/author-nearest100.py build --force
python3 scripts/author-nearest100.py build --check
```

This revises input decisions and therefore the input checksum, not the upstream releases or raw classifications. Do not use newly downloaded or changed snapshots as a policy-only correction.

Application-parser sanity, using the project's Node 24 setup:

```sh
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {parseStarCatalog} from "./src/catalog.ts"; const stars=parseStarCatalog(readFileSync("src/data/catalogs/nearest-100/stars.csv","utf8")); if(stars.length!==101 || stars.filter(star=>star.constellation).length!==100) throw Error("Catalog coverage"); console.log("101 objects; 100 constellations");'
npm run test -- src/catalog.test.ts src/astronomy.test.ts
```

## Refresh the Sources

The reusable adapters under `scripts/catalog_sources/` normalize CNS5, Gaia DR3 TAP, SIMBAD TAP, the Cifuentes CDS fixed-width table, 2MASS VizieR TAP exports, and reviewed primary-paper overrides. Identifiers remain strings. Identity resolution prefers Star View ID, Gaia DR3 ID, SIMBAD ID, then reviewed aliases; positional candidates are emitted for review and never auto-adopted. Per-field resolution retains competing observations and distinguishes measured, model-derived, estimated, inherited, withheld, conflicting, and unknown values.

Nearest-1000 source refresh is explicit and network-backed; normal builds remain offline:

```sh
python3 scripts/refresh-catalog-sources.py nearest-1000 \
  --output /tmp/star-view-nearest1000-refresh --retrieved YYYY-MM-DD
```

The command writes corrected CNS5, exact SIMBAD/Gaia TAP exports, ordered ADQL text, source releases, retrieval date, and SHA-256 checksums. It refuses existing output unless `--force` is supplied. Review cardinality, classifications, component/system identities, physical-property flags, and the cutoff before replacing `catalog-work/nearest-1000`; then run `author-nearest1000.py build --force` and `build --check`.

The M-dwarf supplements refresh separately. It downloads the Cifuentes ReadMe and table, rebuilds `crossmatch.csv` from the frozen nearest-1000 SIMBAD export and nearest-100 identities, and queries 2MASS by exact designation in chunks of 200:

```sh
python3 scripts/refresh-catalog-sources.py physical-supplements \
  --output /tmp/star-view-supplements-refresh --retrieved YYYY-MM-DD
```

After review, replace `catalog-work/physical-supplements`, then run in order: `author-nearest100.py default --write`, `author-nearest100.py build --force`, `author-nearest1000.py build --force`, and both `build --check` commands. Refresh the supplements after any nearest-1000 SIMBAD refresh, because the crossmatch derives from it.

Source refresh is a separate, explicit research step, not part of normal builds. Download the complete files into a temporary directory outside src; the 10pc data endpoint is compressed, while CNS5 is uncompressed:

```sh
mkdir -p /tmp/star-view-nearest100-sources
curl --fail --location 'https://cdsarc.cds.unistra.fr/ftp/J/A+A/650/A201/ReadMe' -o /tmp/star-view-nearest100-sources/10pc.ReadMe
curl --fail --location 'https://cdsarc.cds.unistra.fr/ftp/J/A+A/650/A201/tablea1.dat.gz' -o /tmp/star-view-nearest100-sources/tablea1.dat.gz
gzip -dk /tmp/star-view-nearest100-sources/tablea1.dat.gz
curl --fail --location 'https://cdsarc.cds.unistra.fr/ftp/J/A+A/670/A19/ReadMe' -o /tmp/star-view-nearest100-sources/cns5.ReadMe
curl --fail --location 'https://cdsarc.cds.unistra.fr/ftp/J/A+A/670/A19/cns5.dat' -o /tmp/star-view-nearest100-sources/cns5.dat
curl --fail --location 'https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt' -o /tmp/star-view-nearest100-sources/mamajek.txt
python3 scripts/author-nearest100.py inspect /tmp/star-view-nearest100-sources
```

Compare checksums and source versions before changing the frozen input. Review the full source, rank buffer, uncertain classifications, parallax outliers, system/component identities and V passbands. Modify the explicit source decisions only when the supporting evidence justifies it. Then an intentional `freeze /tmp/star-view-nearest100-sources --force` regenerates the adopted subset/checksum, and `build --force` regenerates the package. New releases with changed counts/schema require adapting and revalidating the helper, not disabling its guards. Raw downloads can be removed after the frozen source subset, checksums and decisions are verified; no automated tests depend on them.

## Add Another Package

The project-native format is a folder under `src/data/catalogs/<your-id>/` containing sibling files named `stars.csv` and `catalog.json`; they are project assets discovered at build time, not browser uploads or remote URLs. No raw survey download belongs in that folder. The Node CLI builds already-vetted native candidate data; the Python helper specifically reproduces this audited release. Neither is a generic live-data scraper.

Use this base CSV header for legacy authored data:

```csv
type,id,name,spectral_type,x_pc,y_pc,z_pc,vx_kms,vy_kms,vz_kms,temperature_k,mass_solar,luminosity_solar,absolute_mag,epoch,notes,constellation
```

The original 16 headers are required exactly once; constellation is optional for legacy/custom data. Enriched data may append the complete raw-astrometry group:

```csv
ra_deg,dec_deg,astrometry_epoch,parallax_mas,parallax_error_mas,pm_ra_cosdec_masyr,pm_ra_error_masyr,pm_dec_masyr,pm_dec_error_masyr,radial_velocity_kms,radial_velocity_error_kms,astrometry_ref,radial_velocity_ref
```

Optional `designations` may be appended as a pipe-separated list of alternate names. The bundled catalogs and overlays use the separately reproducible [object identity supplement](object-designations.md), applied when generating browser payloads. Stable IDs and scientific source rows are preserved.

Optional physical columns may be appended independently:

```csv
radius_solar,metallicity_dex,age_gyr
```

No other columns or partial raw groups are accepted. Every row must use one common Cartesian epoch and finite coordinates. Include exactly one `sun` at zero position, with zero or blank velocity and blank constellation. Use unique stable object IDs and names, reuse existing IDs for shared objects, and use one of `star`, `white_dwarf`, `brown_dwarf`, `sub_brown_dwarf`. Put only full canonical IAU names in constellation. Supply positive finite temperatures/masses/luminosities when known; leave unknown optional values empty. Each Cartesian velocity component may be independently blank. Complete raw proper motion and positive parallax can produce a dashed transverse arrow without radial velocity; adding a finite radial velocity produces full motion. Quote CSV cells containing commas with standard CSV quoting. A native subset of the supplied data plus Sun is supported; do not invent missing measurements to improve coverage.

Radius and age must be positive; metallicity may be negative, zero or positive. In the bundled nearest-1000 package, `metallicity_dex` stores Gaia GSP-Phot `[M/H]`, a model-derived metallicity estimate rather than a high-resolution spectroscopic `[Fe/H]` measurement.

The manifest has this shape; set its count to the actual total including Sun:

```json
{
  "schemaVersion": 1,
  "id": "my-catalog",
  "label": "My catalog",
  "description": "A documented individual-object sample.",
  "epoch": 2000,
  "objectCount": 101,
  "sources": [{"name": "Source release", "url": "https://example.org/source"}],
  "cutoffPolicy": "Describe membership, exclusions and tie breaking.",
  "snapshot": "Describe coordinate epoch and frozen source version."
}
```

Keep the manifest ID unique, including against reserved `nearest-neighbors`. Include per-field provenance for researched packages, especially inherited component astrometry, estimated temperatures, unknown values and passband decisions. Derive constellations offline from authoritative sky directions before rounding; do not infer them from names. Rebuild after adding project files and validate the native CSV with `parseStarCatalog` before using it. The finite loaded catalog is not the entire sky from every selected observer: an object absent from that package remains absent even if it would be visible from that location.

### Native Build And Validation

For another sample, first repeat the source audit and coordinate normalization steps above. Keep the adopted candidate CSV and a recipe in `catalog-work/<your-id>/`, outside browser discovery. The candidate CSV includes Sun and the vetted individual-object buffer at one epoch, using the header above. It must already exclude planets, uncertain candidates and aggregate systems according to your documented policy. The generic builder does not research or certify those choices, propagate epochs, assign constellations, merge aliases or infer missing values.

The recipe is a JSON object with three keys:

```json
{
  "manifest": {
    "schemaVersion": 1,
    "id": "my-catalog",
    "label": "My catalog",
    "description": "My audited stellar and substellar sample.",
    "epoch": 2000,
    "objectCount": 101,
    "sources": [{"name": "Pinned source release", "url": "https://example.org/source"}],
    "cutoffPolicy": "100 vetted individuals, nominal distance then stable ID; Sun added.",
    "snapshot": "J2000; name the frozen source releases here."
  },
  "candidatesCsv": "candidates.csv",
  "provenance": {
    "sun": {"source": "NASA Sun Fact Sheet; record adopted reference values"},
    "your-object-id": {"sources": ["catalog/table/component IDs and bibliography"], "fields": {"temperature_k": {"status": "unknown"}}}
  }
}
```

This is a schema example, not a ready dataset: replace the placeholder source, include a nonempty provenance record for **every** candidate ID, and supply at least `objectCount` rows. `candidatesCsv` resolves relative to the recipe. `objectCount` includes Sun. Use stable shared IDs from the bundled catalogs. A native subset is supported; unknown optional data stays unknown.

```sh
npm run catalog:build -- catalog-work/my-catalog/adopted.json src/data/catalogs/my-catalog
npm run catalog:validate -- src/data/catalogs/my-catalog
npm run catalog:validate
npm run catalog:generate
npm run build
```

The builder emits deterministic `stars.csv`, `catalog.json` and `provenance.json`. It validates the entire candidate table, sorts non-Sun rows by the unrounded norm of the supplied parsec vector then lexical stable ID, takes exactly `objectCount - 1`, and prepends Sun. It retains all candidate ranks and provenance, including the unselected buffer. This native rank uses supplied precision; use the source-specific high-precision Python recipe to reproduce the audited nearest-100 release exactly. No clocks or network queries affect output.

Existing output directories are refused. An intentional regeneration requires `--force` as the final argument; only the three generated sibling files are replaced. Recipe candidate paths must remain beneath the recipe directory. Catalog tools reject symlinked output roots and managed files, and publish generated files through atomic sibling replacements. Keep authored originals and adopted inputs separate. Do not run the builder over the preserved default catalog. Validation reports per-catalog counts and non-Sun coverage; production builds validate all packages and require full constellation coverage in the four shipped catalogs. Legacy custom packages may omit constellations. No hand-maintained registry edit is required: after rebuilding, the new package appears as a Catalog slider stop, ordered by object count (the `bright-stars` package is reserved for the additive bright-star toggle).

`catalog:generate` converts every validated CSV package into deterministic browser JSON. Those derived files are ignored and regenerated before `npm run dev` or `npm run build`; CSV, manifests and provenance remain the tracked source of truth. Runtime catalog payloads are emitted as separate content-hashed assets and loaded once on first selection.

Network-backed refreshes use a 60-second per-operation timeout by default. Override it with `--timeout SECONDS` when necessary; the value must be positive. Downloads and generated metadata are staged and atomically replaced so an interrupted request does not publish a partial managed file.
