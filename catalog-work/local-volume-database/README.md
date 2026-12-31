# Local Volume Database rows

`lvdb-v1.1.2-galaxies.csv` holds the rows of the Local Volume Database (Pace 2025, [The Open Journal of Astrophysics 8, 142](https://doi.org/10.33232/001c.144859)) for the dwarf galaxies in the galaxy overlay, with the columns `scripts/author-galaxies.py` reads. It was cut from `comb_all.csv` of [release v1.1.2](https://github.com/apace7/local_volume_database/releases/tag/v1.1.2) (2026-11-04), retrieved 2026-11-16. The database is CC0 1.0. The `M_V_em`, `M_V_ep` and `ref_m_v` columns were added from the same release CSV on 2026-12-18; the `M_V` values themselves are unchanged.

The integrated absolute V magnitudes of the Large and Small Magellanic Clouds (`lmc`, `smc`) and M33 (`m_033`) come from their rows in the same release. They are copied with their uncertainties into the curated records in `scripts/author-galaxies.py`. The release has no `M_V` for M31 or the Milky Way; theirs come from van den Bergh (2003) and Licquia, Newman & Brinchmann (2015), cited in the script.

Every value keeps its database reference (`ref_*`, ADS bibcodes). `mass_dynamical_wolf` is the database’s mass within the 3D half-light radius from `vlos_sigma` and `rhalf` (Wolf et al. 2010 estimator), as log₁₀ M☉; `surface_brightness_rhalf` is the mean V-band surface brightness within the half-light radius, mag/arcsec².

To add galaxies, append their rows from a newer release and their curated fields in `scripts/author-galaxies.py`.

## Nearby galaxies

`lvdb-v1.1.2-nearby.csv` is a second projection of the same [v1.1.2 release CSV](https://github.com/apace7/local_volume_database/releases/download/v1.1.2/comb_all.csv), retrieved 2026-12-18. It preserves the original reference keys and asymmetric uncertainties. The additions include integrated absolute V magnitude, log₁₀ neutral hydrogen mass in solar units, and spectroscopic stellar [Fe/H]. Missing uncertainties stay blank. The UI uses the mean of the two error bars for symmetric displays. A dispersion mass within the half-light radius is used only for Leo T, Segue 1 and Reticulum II among these additions.

For ten optical ellipses the major and minor axes in arcminutes come from [OpenNGC](https://github.com/mattiaverga/OpenNGC/blob/master/database_files/NGC.csv) by Mattia Verga ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)), retrieved 2026-12-18. The generator converts these axes to degrees. WLM, Leo A, Leo T, Segue 1 and Reticulum II use the LVDB half-light ellipse. The disk parameters describe approximate model geometry. They do not determine the physical diameters. Centaurus A’s disk represents its dust lane.

## Showpiece galaxies

Ten more rows of the same release were appended to `lvdb-v1.1.2-nearby.csv` on 2026-12-22: IC 342, NGC 2403, M64, M94, M83, M101, NGC 4631, M51, NGC 5195 and M106. `scripts/author-galaxies.py` replaces two kinds of values. IC 342 takes 3.45 ± 0.13 Mpc from red giants in the near infrared (Wu et al. 2014) instead of 2.29 Mpc. Total V magnitudes come from RC3 (de Vaucouleurs et al. 1991), read through NED, because the database's M_V for M94 is about 1.6 mag off. RC3 has no V total for IC 342, so its database M_V is moved to the adopted distance and has no uncertainty.

The next ten were appended the same day: NGC 6946, M63, NGC 6744, M104, M74, NGC 891, M66, M65, NGC 3628 and NGC 4565. M65 and NGC 3628 take the distance of M66, 11.12 ± 0.51 Mpc from its red giants ([Hoyt et al. 2019](https://ui.adsabs.harvard.edu/abs/2019ApJ...882..150H/abstract)), as members of the Leo Triplet. Their V magnitudes come from RC3, as B minus B−V. RC3 has none for NGC 6744, so it keeps the database's M_V.

## Messier galaxies and neighbors

Nineteen more rows were appended the same day: M95, M96, M108, NGC 247, NGC 1313, NGC 3109, NGC 4214, NGC 4236, NGC 4244, NGC 4449, NGC 4945, NGC 7793, the Circinus Galaxy, Sextans A and B, and the Pegasus, Phoenix, Antlia II and Crater II dwarfs. Three take another distance: M96 11.43 ± 0.33 Mpc from its red giants (Hoyt et al. 2019), the Circinus Galaxy 4.21 ± 0.78 Mpc and M108 9.18 ± 1.70 Mpc from their rotation. NGC 3109 has no V magnitude, because the published ones contradict each other. Phoenix, Antlia II and Crater II get no dispersion mass: tides or gas disturb the motions of their stars.

M49, M58, M59, M60, M61, M85, M88, M89, M90, M91, M98, M99, M105 and M109 are not taken from this database. Their distances, each with its source, are in `scripts/author-galaxies.py`:

- Surface brightness fluctuations: M49, M59, M60, M85 and M89 ([Blakeslee et al. 2009](https://doi.org/10.1088/0004-637X/694/1/556)), M58 ([Cosmicflows-4](https://doi.org/10.3847/1538-4357/ac94d8)).
- Cepheids: M91 ([Freedman et al. 2001](https://doi.org/10.1086/320638)). Red giants: M105 (Cosmicflows-4).
- Distances of their groups or supernovae, as adopted by PHANGS: M61, M90 and M99 ([Anand et al. 2021](https://doi.org/10.1093/mnras/staa3668)).
- Rotation (Tully–Fisher): M98 (Kourkchi et al. 2020) and M109 (Cosmicflows-4).
- M88 takes the distance of the Virgo Cluster, 16.5 ± 1.6 Mpc ([Mei et al. 2007](https://doi.org/10.1086/509598)), because its rotation distances disagree (14 and 19 Mpc).

M102 is left out: astronomers disagree about which galaxy Messier meant.

## Spindle and Antennae Galaxies

Added on 2026-12-26 without a database row of their own.

- NGC 3115 takes 10.2 ± 0.54 Mpc from its red giants ([Peacock et al. 2015](https://arxiv.org/abs/1412.2752), statistical and systematic errors combined). The database has 9.68 Mpc from surface brightness fluctuations (Tonry et al. 2001); its velocity, 681 ± 6 km/s (Wegner et al. 2003), is adopted.
- NGC 4038 and NGC 4039 share one record. Distance 20.92 ± 1.12 Mpc from Cepheids (modulus 31.603 ± 0.116, [Riess et al. 2022](https://doi.org/10.3847/2041-8213/ac5c5b)), velocity from RC3. RC3 has no color for NGC 4039, so the pair's V = 9.59 ± 0.16 uses that of NGC 4038.

## Messier 84, 86 and 87

Added on 2026-12-31 without a database row, like the other Virgo Cluster ellipticals.

- Distances from surface brightness fluctuations: 18.5, 17.9 and 16.7 ± 0.6 Mpc ([Blakeslee et al. 2009](https://doi.org/10.1088/0004-637X/694/1/556), Table 2). Centers and velocities from ATLAS3D (Cappellari et al. 2011), sizes and magnitudes from RC3, position angles from the 2MASS Extended Source Catalog.
- Black holes: M87 6.5 ± 0.7 billion solar masses (Event Horizon Telescope 2019, statistical and systematic errors combined), M84 850 million (Walsh et al. 2010, which revises the 1.5 billion of Bower et al. 1998 and the 400 million of Maciejewski & Binney 2001). M86 has no measured one.
- Nova rates: M84 95 (+15, −14) per year (Curtin et al. 2015). M87 154 from the same survey, 352 ± 37 from Hubble (Shara et al. 2023), so the card shows the range.

## Fornax and Eridanus galaxies

Eleven galaxies added on 2026-12-31 without database rows. Sizes and V magnitudes come from RC3; NGC 1427A has no total magnitude there.

- Red giants: NGC 1399 20.05, NGC 1404 18.74 and NGC 1380 19.03 Mpc from JWST ([Anand et al. 2024](https://arxiv.org/abs/2405.03743), Table 4). They replace the surface brightness fluctuations of Blakeslee et al. (2009): 20.9, 20.2 and 21.2 Mpc. Fornax A 18.62 Mpc (Cosmicflows-4, HST); its fluctuations give 21.0 Mpc.
- Cepheids: NGC 1365 18.86 Mpc (Riess et al. 2022). Surface brightness fluctuations: NGC 1395 24.4 Mpc. Rotation: NGC 1532 19.2 ± 3.5 Mpc (both Cosmicflows-4). NGC 1427A takes the mean of the Fornax Cluster, 19.3 ± 0.7 Mpc (Anand et al. 2024).
- As adopted by PHANGS (Anand et al. 2021): NGC 1300 18.99 ± 2.85, NGC 1097 13.58 ± 2.04 and NGC 1433 18.63 ± 1.86 Mpc.
- Disk angles of NGC 1097, 1300, 1365 and 1433 come from their CO gas (Lang et al. 2020); trailing arms give the far side. Velocities of the spirals and NGC 1427A come from HIPASS (Koribalski et al. 2004), of the others from RC3.
- NGC 1404 and NGC 1427A belong to the Fornax Cluster but lie inside the borders of Eridanus.

## Groups and clusters

`galaxy_group` names the group or cluster in Specs. The Local Group follows McConnachie (2012), with the Milky Way satellites found later; NGC 3109, Sextans A and Sextans B lie outside it. The Fornax Cluster follows Ferguson (1989). Other groups have at least five members in Kourkchi & Tully (2017); smaller ones and loners have no entry. The Virgo Cluster is set only for certain members in both the Extended Virgo Cluster Catalog (Kim et al. 2014, read on 2026-12-31 through VizieR as J/ApJS/215/22) and the older Virgo Cluster Catalog: M49, M58, M59, M60, M84 to M91, M98 and M99. Both list M61 only as a possible member, so it takes its own group in Kourkchi & Tully.

## Apparent magnitudes

The database's `apparent_magnitude_v` is corrected for the Milky Way's dust, so it is not what the sky shows. `scripts/author-galaxies.py` ships RC3's total V magnitude as observed. Sixteen dwarfs and NGC 6744 have none; for them the database value gets the dust in front of it back (Schlafly & Finkbeiner 2011, from IRSA). Four galaxies ship without one: the Milky Way, NGC 3109, IC 342 and NGC 4945. For the last two, the database value would imply B − V of about 1.8, far redder than such spirals are.
