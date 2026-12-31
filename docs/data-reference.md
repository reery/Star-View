# Data Reference

## Coordinate Convention

Positions use a **right-handed, Sun-centered, Galactic-aligned Cartesian frame**:

| Catalog axis | Positive direction |
| --- | --- |
| `x_pc` | Galactic longitude 0 degrees, latitude 0 degrees, toward the Galactic center |
| `y_pc` | Galactic longitude 90 degrees, latitude 0 degrees |
| `z_pc` | North Galactic pole |

The reference plane is `z_pc = 0`, passing through the Sun. It is not a claim about the physical Galactic midplane or the Sun's offset from it. This is not a Galactocentric frame.

The renderer maps `(x_pc, y_pc, z_pc)` to Three.js Y-up coordinates `(x_pc, z_pc, -y_pc)`. One scene unit equals one parsec on every axis, with no height exaggeration. A parsec is approximately 3.26156 light-years. Grid spacing follows the visibility-distance band: 0.5 pc through 100 ly, then 1, 2, 5, 10, 20, 30, 40, and 60 pc at 150, 200, 300, 500, 1000, 1500, 2000, and 3000 ly.

A selected object has a direct origin-to-object line and, when off the origin's plane, a dashed perpendicular height line to a square projection marker. The faint dashed in-plane line completes the spatial triangle. The square is a measurement marker, not another object. Selecting the active origin removes the zero-length guides; Observer view hides the selected object's guides entirely.

Only the origin-distance text is shown on the map; the height text (such as “0.40 pc below”) is omitted. The distance label stays in the foreground centered on the direct line's midpoint, with its dark backing interrupting the line. It remains on the line even when the projected endpoints are close, clamps only at the scene edge, and reserves its bounds so ordinary object names yield to it.

## CSV Data

The default data stays in [src/data/stars.csv](../src/data/stars.csv). Other packages have sibling `catalog.json` and `stars.csv` files under `src/data/catalogs/<id>/`. `npm run catalog:generate` validates those tracked sources and creates ignored runtime JSON under `src/data/generated/`; development and production builds run it automatically. This version has no browser-upload UI. For repeatable multi-source research, frozen inputs, native authoring, provenance and validation commands, see the [catalog sourcing guide](catalog-sourcing.md).

All original 16 headers must occur exactly once; `constellation` is optional for legacy/custom files. Enriched files may append the complete raw-astrometry group below. A partial raw group and unknown/duplicate headers are rejected.

An optional `designations` column contains alternate names separated by `|`, for example `GJ 551|HIP 70890|Alpha Centauri C`. Bundled catalogs and overlays also receive a frozen [identity supplement](object-designations.md) during browser-payload generation. It provides common display names and alternate identifiers for search without rewriting scientific CSVs or changing stable IDs. Legacy CSVs and JSON payloads may omit aliases. A shared [object-statistics supplement](object-stats.md) adds sub-types and confirmed-planet counts to all bundled catalogs and overlays. The optional CSV columns `subtypes`, `known_planets` and `apparent_mag` can also be supplied independently.

```csv
type,id,name,spectral_type,x_pc,y_pc,z_pc,vx_kms,vy_kms,vz_kms,temperature_k,mass_solar,luminosity_solar,absolute_mag,epoch,notes,constellation
```

```csv
ra_deg,dec_deg,astrometry_epoch,parallax_mas,parallax_error_mas,pm_ra_cosdec_masyr,pm_ra_error_masyr,pm_dec_masyr,pm_dec_error_masyr,radial_velocity_kms,radial_velocity_error_kms,astrometry_ref,radial_velocity_ref
```

Optional physical-property columns may also be appended independently:

Every bundled catalog carries the same adopted Sun record: radius 1 R☉ (695,700 km), mass 1 M☉, luminosity 1 L☉, effective temperature 5,772 K, spectral class G2V, absolute V magnitude +4.83, [M/H] = 0 dex, and approximate formation age 4.6 Gyr. Zero dex defines the solar-relative abundance reference; it does not mean the Sun contains no metals. The age is rounded, and the nominal radius is a conversion reference rather than a measurement with zero uncertainty. The reviewed values, source links, and caveats live in [the solar reference](../catalog-work/solar-reference/adopted.json); offline authoring preserves them during regeneration.

```csv
radius_solar,metallicity_dex,metallicity_kind,age_gyr
```

Raw astrometry is source-epoch ICRS data. `pm_ra_cosdec_masyr` includes `cos(dec)`. Parallax must be positive; uncertainties are nonnegative. Radial velocity and its source may be blank, but are never replaced by zero. A star without a usable parallax may fill only the three radial-velocity columns; the value is then shown on its own and gives no space motion. The common Cartesian `epoch` remains the static J2000 map snapshot and is distinct from `astrometry_epoch`.

| Field | Meaning |
| --- | --- |
| `type` | Required object class: `star`, `white_dwarf`, `brown_dwarf`, or `sub_brown_dwarf` |
| `id` | Required, unique string; `sun` is reserved for the reference Sun |
| `name` | Required display name |
| `designations` | Optional alternate names, pipe-separated in CSV and a string array in browser JSON |
| `subtypes` | Optional physical/variability classifications; pipe-separated in CSV, array in JSON |
| `known_planets` | Optional nonnegative integer count of confirmed planets around this host; null means coverage unavailable |
| `apparent_mag` | Optional Earth-view Johnson V catalog magnitude; independent of the selected observer |
| `spectral_type` | Optional spectral classification |
| `x_pc`, `y_pc`, `z_pc` | Required finite coordinates in parsecs |
| `vx_kms`, `vy_kms`, `vz_kms` | Optional Cartesian velocities, relative to the Sun, along the same axes in km/s |
| `temperature_k` | Optional, positive effective temperature in kelvin; estimates distinguished in source notes |
| `mass_solar` | Optional, positive mass relative to the Sun |
| `luminosity_solar` | Optional, positive bolometric luminosity relative to the Sun |
| `radius_solar` | Optional, positive radius relative to the Sun |
| `metallicity_dex` | Optional abundance value in dex; requires its explicit `metallicity_kind` |
| `metallicity_kind` | `[M/H]` for overall metallicity or `[Fe/H]` for iron abundance, as reported by the source. Blank when the value is blank. CSV and browser payload loaders reject missing or invalid kinds; these quantities are never relabeled or converted into each other. |
| `age_gyr` | Optional, positive age in billions of years |
| `absolute_mag` | Optional Johnson V absolute magnitude, not bolometric magnitude |
| `epoch` | Required decimal Julian year of the coordinate snapshot; initially `2000.0` |
| `notes` | Optional source and object notes; quote cells containing commas or newlines |
| `constellation` | Optional full canonical IAU name; blank for Sun |

The Sun must be present at `(0, 0, 0)`, with velocities zero or blank. All rows must share an epoch. Blank optional values mean **unknown**, never zero. Values must use finite decimal numbers, optionally with an exponent. Signed coordinates, velocities, and magnitudes are valid. Invalid catalogs produce a record/field error instead of silently omitting objects. CSV text is rendered as text, not HTML.

The epoch describes the astrometric snapshot, not the observation date of every physical parameter. Positions are static; neither proper motion nor binary orbits are propagated to the current date. A radial velocity is not interchangeable with a Cartesian velocity component.

## Compact-remnant Overlay

Compact objects are not valid rows in the stellar CSV format and are not mixed into a selectable stellar catalog. The tracked source package under `src/data/overlays/compact-remnants/` contains its own manifest, JSON objects and provenance; `npm run catalog:generate` validates and emits a separately loadable browser payload. Runtime objects share the common scene fields but add a `compact` record for confirmation status, distance and position provenance, mass uncertainty, spin measurements, radio luminosity, orbital context, detection method and a source link. Missing values are JSON `null`, never fabricated zeroes. Types are `pulsar`, `neutron_star`, and `black_hole`; the neutron-star category excludes rows already presented as pulsars.

Pulsars come from verbatim ATNF v2.9.0 records; `scripts/author-compact-remnants.py` reproduces psrcat's derived spin-down, field, age and companion-mass values and adds readable pulsar classes, associations, glitch counts and orbit elements. Distances follow psrcat too, except that NE2025 replaces its YMW16 dispersion-measure model and reviewed distances replace superseded values. Pre-1993 pulsars display their B names. Reviewed masses from relativistic timing, companion spectroscopy or astrometric orbits (`catalog-work/compact-remnants/pulsar-binaries.json`) fill pulsar masses and add measured neutron-star companions as `neutron_star` rows (`<pulsar-id>-b`) at the pulsar's system position.

## Notable Distant Stars

`src/data/catalogs/notable-distant-stars/` holds reviewed stars beyond the nearby catalogs that belong to notable systems: measured pulsar companions and the luminous stars of the Gaia black holes and Gaia NS1. `scripts/author-notable-distant-stars.py` builds it from `catalog-work/notable-distant-stars/pulsar-companions.json` and `gaia-companions.json`; each companion shares its compact host's position and system astrometry and carries only its own published measurements. The same script writes `compact-system-identities.json` and `compact-system-orbits.json`, which join each compact object (A) to its companion (B) for component buttons, shared Info articles and the System tab, without entering the stellar companion pool. The catalog loads with its filter switch or whenever pulsars are visible. Pulsar articles live in `src/data/compact-object-info.json`.

`galactic-center-stars.json` adds the S-stars S2, S29, S38, S55 and S4716 as named components of Sagittarius A* (labeled by their own names, with the black hole as “Sgr A*”), each with a complete published orbit: GRAVITY Collaboration (2022) Table 1 for the first four, whose angular axes are converted at that fit's R0 = 8277 pc and whose periods follow from its 4.297 million M☉, and Peißker et al. (2022) for S4716. In the catalog they share the black hole's position; the map places them on their orbits (see `src/galactic-center-layer.ts`). The same file adds the red supergiant GCIRS 7, placed at the black hole's distance in its own direction because its depth along the line of sight is unmeasured. Without a parallax, these rows carry no raw-astrometry columns: the position and radial velocity stay in the notes. A component with its own Info article (S2, S29, S4716) shows it instead of the system's.

`massive-stars.json` adds extreme giants (VY Canis Majoris, UY Scuti, Stephenson 2-18, WOH G64, Westerlund 1 W26), the Pistol Star and R136a1, and the Wolf–Rayet binaries WR 140 and WR 104. Each star sits at the distance its adopted values were derived for: a maser, Gaia or orbital parallax, its cluster, the Galactic Center or the Large Magellanic Cloud. Where published values disagree, the notes give the spread with ± ranges and every source. Model masses (VY CMa, R136a1) and spectral-type temperatures with the radii derived from them (Stephenson 2-18, W26) are flagged in `stellar-observations.json`. The two binaries list their components under `systems`, each sharing the system's position; the script adds them to `compact-system-identities.json` and `compact-system-orbits.json`, and `author-stellar-companions.py` treats every star in those systems as already reviewed, so SB9 and ORB6 do not add duplicate companions.

`hypervelocity-stars.json` adds the hypervelocity stars S5-HVS1, flung out by Sagittarius A* (Koposov et al. 2020), and US 708, the surviving companion of a thermonuclear supernova (Geier et al. 2015). Gaia DR3 parallaxes cannot place them, so each sits at its spectroscopic distance, which also stands in for the parallax of its astrometry: with its Gaia DR3 proper motion and measured radial velocity, the app moves it at its published speed. Model masses and ages stay in the notes.

`solar-twins.json` adds the 14 solar twin candidates of the Explore list that lie beyond the nearby catalogs, from HD 150248 to Kepler-452 and YBP 1194 in Messier 67. Each sits at its own Gaia parallax: DR4 (corrected by `tentative_parallax_bias`) where it is cleaner than DR3, including the acceleration solutions of HD 138573, HD 98649 and HIP 11915, and DR3 for HD 150248 and HD 129357, whose DR4 fits are poorer. Johnson V comes from Hipparcos, or for the two faint stars from Gaia DR4 synthetic photometry, and sets the absolute magnitude without extinction correction. Temperature, metallicity, age and mass come from one spectroscopic study per star, a differential analysis against the Sun where one exists; masses read from isochrones are model masses registered in `catalog-work/stellar-masses/mass-methods.json`. Luminosity is the Gaia FLAME value scaled to the adopted distance (DR3 where DR4 fits more than 0.1 mag of extinction within 100 pc), and radius follows from luminosity and temperature. Their SIMBAD identities are an appended `extended.adql` query plus entries in `preferred-names.json`.

## Naked-eye Stars

`src/data/catalogs/naked-eye-stars/` holds every star with a SIMBAD Johnson V of 6.5 or brighter out to 20,000 light-years, so its filter switch shows the whole naked-eye sky on its own. `scripts/author-naked-eye-stars.py` builds it from the frozen snapshot in `catalog-work/naked-eye-stars/` (SIMBAD via the Harvard mirror, Gaia DR3, Bailer-Jones distances, and the Allende Prieto & Lambert 1999 and McDonald et al. 2012 Hipparcos model tables via the IDIA VizieR mirror). Stars already curated by the nearby or constellation catalogs, matched by exact identifier or by J2000 position at a consistent distance, are copied verbatim with their ID; their home catalog stays the only place they are authored, and their reviewed companions follow. New records use Bailer-Jones distances where SIMBAD adopts the Gaia parallax, otherwise the inverse SIMBAD parallax; a close component without a parallax of its own uses its SIMBAD multiple-star record's parallax and motion. Physical values come from the shared exact-identity enrichment without Gaia GSP-Phot [M/H]; GSP-Phot and FLAME values are withheld for O, B0–B4 and M spectral types and FLAME values for parallax signal-to-noise below 10, and temperatures more than 35% from their spectral class are withheld before selection. A Hipparcos model solution whose temperature fails that test, or lies more than 20% from an adopted spectroscopic temperature, is withheld with the mass, radius or luminosity from the same fit; McDonald fits are not used for O and B stars, whose zero-reddening fits run systematically cool. The more accurate temperature wins, and FLAME values that assumed a different GSP-Phot temperature are kept with their reason in provenance (`withheldSourceValues`) instead of being shown. The provenance audit lists every excluded or represented SIMBAD record. New records are not yet resolved into stellar companions.

## Nebula Overlay

Nebulae are likewise not valid stellar CSV rows. The hand-curated package under `src/data/overlays/nebulae/` holds `manifest.json` (id `nebulae`, epoch, `objectCount`, per-type `counts`, sources, cutoff policy) and `objects.json`; `npm run catalog:generate` validates both and emits a separately loadable payload. Types are `reflection_nebula`, `hii_region` and `planetary_nebula`. Rows share the common scene fields with null physical and motion values and a null `absolute_mag`, plus a `nebula` record:

| Field | Meaning |
| --- | --- |
| `designations` | Catalog names, searchable in the object list |
| `ra_deg`, `dec_deg`, `distance_pc`, `distance_error_pc` | ICRS center and adopted distance; `x_pc`, `y_pc`, `z_pc` must equal their Galactic conversion within 0.001 pc |
| `distance_source`, `position_source` | Provenance text |
| `angular_size_arcmin` | Major and minor apparent size |
| `illuminating_stars` | Ionizing or illuminating sources, as text |
| `illuminating_star_links` | Optional. The stars named in `illuminating_stars` that a shipped catalog holds, as `{catalog, id, name}`; `name` is the exact text it links. Matched by exact name or designation only |
| `shape.kind` | `ellipsoid`, `blister` (bowl open toward the Sun), `layers` (sheets along the line of sight) or `shell` (hollow shell between 0.8 and 1 of the semi-axes) |
| `shape.semi_axes_pc` | Line-of-sight depth (sheet half-thickness for `layers`), then sky-plane major and minor semi-axes |
| `shape.position_angle_deg` | Major axis from Galactic north toward increasing Galactic longitude |
| `shape.layer_offsets_pc` | Sheet centers along the line of sight relative to the center; required for `layers` |
| `palette.real`, `palette.exaggerated` | At least two `#rrggbb` colors from the illuminated core outward; the middle color is the swatch/label color |
| `brightness`, `puff_count`, `seed` | Rendering density (0-1], number of volume samples (16-1024) and deterministic sampling seed |
| `source_label`, `source_url`, `model_note` | Primary reference (HTTPS) and a statement of which geometry is modeled |

The bundled release holds 22 nebulae: 17 reflection nebulae, 4 H II regions and the planetary nebula Sh 2-216, selected by the census rule in [catalog-sourcing.md](catalog-sourcing.md). It places the Orion Nebula (M42) at 388 pc from VLBA parallaxes (Kounkel et al. 2017) as a blister following O'Dell (2001), and the Pleiades reflection nebulosity at the Gaia cluster distance of 135.74 pc (Alfonso & García-Varela 2023) as two dust sheets following Gibson & Nordsieck (2003). Census reflection nebulae and H II regions are ellipsoids (H II regions spherical) and Sh 2-216 is a shell. Sky extents follow apparent sizes; depths, sheet offsets and orientations are illustrative.

## Molecular-cloud Overlay

The separately loaded package under `src/data/overlays/molecular-clouds/` contains all 65 filtered three-dimensional cloud features from Cahlon et al. (2024), the smaller clouds within 1000 ly from the Edenhofer et al. (2024) map and the Leike et al. cutout of Corona Australis, and the catalogued dark nebulae within 1000 ly ([dark-clouds.md](dark-clouds.md)). Cloud rows share the selectable scene fields, use type `molecular_cloud`, and add a `molecular_cloud` record:

| Field | Meaning |
| --- | --- |
| `catalog_id`, `complex_name` | Source Table 1 identifier (100 and up for added clouds) and the named complex the source supplies |
| `association` | Optional complex this catalog associates an unnamed cloud with, and its evidence |
| `distance_pc`, `galactic_longitude_deg`, `galactic_latitude_deg` | Published center position; whole-parsec Cartesian centers introduce sub-degree roundoff |
| `equivalent_radius_pc`, `mass_solar` | Source equivalent radius and cloud mass |
| `mean_density_cm3`, `peak_density_cm3` | Mean and peak hydrogen-nucleus number densities |
| `surface_area_pc2`, `volume_pc3` | Surface area and segmented volume of the source feature |
| `source_voxel_count`, `sample_points_pc`, `bounds_pc` | Exact source count, deterministic 25% display sample and full source-coordinate bounds |
| `palette`, `opacity` | Real/Exaggerated body and rim display styling |
| `position_source`, `source_label`, `source_url`, `model_note` | Provenance and explicit display-model note |

The source centers span 116–440 pc (about 378–1435 ly), placing all 65 inside the 2000-ly scope. The 78,326 published one-parsec voxels are reduced to 19,606 display samples by stable coordinate-hash ordering; each cloud retains `ceil(source_voxel_count / 4)` points, so runtime level-of-detail can take an unbiased prefix. This is faithful source geometry with softened display puffs, not a complete molecular-cloud census: the underlying Leike et al. map is effectively limited to about 400 pc, and Cahlon et al. warn against treating the outer 440–613 pc shell as complete.

Dark-nebula rows use type `dark_nebula`, carry their catalogue designations in `designations` and add a `dark_nebula` record:

| Field | Meaning |
| --- | --- |
| `catalog`, `galactic_longitude_deg`, `galactic_latitude_deg` | Source catalogue and its position |
| `angular_diameter_arcmin`, `opacity_class` | Diameter of the circle with the catalogued area; Lynds or Feitzinger & Stüwe opacity class 1 (faintest) to 6 (darkest), null for Barnard |
| `distance_pc`, `distance_range_pc`, `distance_source`, `distance_url` | Adopted distance with its 16th–84th percentile range: a Zucker et al. (2020) measurement, the voxels of the drawn Leike cloud, or the Edenhofer et al. (2024) dust layer |
| `parent_cloud_id`, `geometry` | The drawn cloud whose dust makes the nebula, or, when none does, the nebula's own map voxels in the same form as a cloud's samples |
| `position_source`, `source_label`, `source_url` | Provenance |

## Bubble Overlay

Large interstellar cavities use another non-stellar package under `src/data/overlays/bubbles/`. A row shares the common selectable scene fields and adds a `bubble` record containing the published mean radius, radial shell-distance range, typical thickness, coordinate bounds, source, colors and a reusable shape. A `directional_grid` shape stores a south-to-north series of wrapped Galactic-longitude radius rows sampled from `shape.origin_pc`; an `analytic` shape remains available for future bubbles without published surfaces.

The first row is the Local Bubble. It follows O'Neill et al. (2024), who report an average dust-shell distance of 170 pc, a 70–600+ pc range, typical 35 pc thickness and coordinate spans of `x=-300..330`, `y=-355..445`, `z=-300..600` pc. The bundled 128 by 64 grid is downsampled from the authors' 786,392-sightline interactive Figure 3 surface. It retains the roughly 500–550 ly characteristic radius while keeping the much narrower 600+ pc northern chimney and lateral tunnels. It is one indexed display mesh, not a claim to reproduce the source point cloud at parsec resolution.

## Star-cluster Overlay

Star clusters use the non-stellar package under `src/data/overlays/star-clusters/`, authored by `scripts/author-star-clusters.py` from the frozen rows in `catalog-work/star-clusters/`. A row has type `open_cluster` or `globular_cluster`, the common selectable scene fields, a space velocity (`vx_kms`–`vz_kms`) from the mean Gaia DR3 proper motion and radial velocity of its members, and a `cluster` record: center, distance, age, [Fe/H], Gaia DR3 member counts within the tidal radius and in total (null for globular clusters), mass within the tidal radius, half-member (half-light for globular clusters), core (globular clusters, and the Double Cluster with its own `core_radius_source`; else null) and tidal radii, radial velocity, a source for each, and notable members linked to stars of a bundled catalog. Globular clusters and five open clusters (NGC 869, NGC 884, the Beehive Cluster, NGC 3532 and the Jewel Box) also carry their integrated apparent and absolute V magnitudes (`apparent_v`, `absolute_v`, each with an error and source; null for the other clusters). Globular clusters add `orbit`: the published mean closest and farthest distances from the Galactic center with their errors and source (absent for the other clusters; the app computes those of open clusters). The trip time, tilt, direction and drawn path are not stored: `src/galactic-orbit.ts` follows the cluster from its position and space velocity in the same gravity model when its card opens. The common fields `absolute_mag` and `mass_solar` stay null: the cluster is not a point source. The viewer draws a glow for the faint members that no catalog holds, a Plummer sphere with the half-member radius as its scale, cut at the tidal radius. Where the bundled catalogs hold the bright members (at least three of their stars inside the tidal radius: the Hyades, the Pleiades and the Beehive Cluster), it fades out between 30 and 8 half-member radii from the camera, where the catalog stars take over. A globular cluster’s glow instead follows an Elson–Fall–Freeman profile fitted to its core and half-light radii and cut at the tidal radius, and its brightest giants are drawn as a second set of tiny star puffs that only resolve as the camera comes close. No glow puff grows beyond 6% of the view height: it keeps its opacity, so the glow dims as the camera enters a cluster and its fill stays within a few screens. A globular cluster’s detail follows twice its half-light radius, so a distant one draws a few dozen glow puffs, and its giants are drawn only within 4 kpc of its edge, where they can show. A cluster without catalog members, such as the Double Cluster, Messier 67, NGC 3532 or any globular cluster, keeps its glow up close, and the cluster picks within its half-member radius where no star is hit. While its half-member radius spans less than a tenth of the view, a click near one of its members (a notable member, or a star within its tidal radius) selects the cluster instead; a click right on the member's drawn core still selects the star. Star text that names a loaded cluster, in Info articles and source notes, links to it. Selecting a cluster whose bright members are catalog stars keeps the current visibility base: nobody observes from its empty center, where the members would dazzle the adapted eye. Any other cluster becomes the visibility base like a nebula, so the sky is rated from where the camera arrives rather than from a base thousands of light-years away.

The release holds the Hyades, the Pleiades, the Beehive Cluster, the two halves of the Double Cluster (NGC 869 and NGC 884, which share one Info article), Messier 67 and NGC 3532. Centers, members, masses and radii come from Hunt & Reffert (2023, 2024), metallicities from Netopil et al. (2016), except the Double Cluster's radial velocity (Dalessandro et al. 2021) and [Fe/H] (Fanelli et al. 2022). The Pleiades use the 135.74 ± 0.10 pc distance of Alfonso & García-Varela (2023), as its reflection nebulosity does; the others use the Hunt & Reffert (2023) member distance, from 47.19 pc for the Hyades to 2.29 kpc for NGC 884. The ages are 125 ± 8 Myr for the Pleiades (Stauffer et al. 1998), 650 ± 70 Myr for the Hyades (Martín et al. 2018), 670 ± 67 Myr for the Beehive Cluster (Douglas et al. 2019), 14 ± 2 Myr for the Double Cluster (Currie et al. 2010), 3.95 ± 0.35 Gyr for Messier 67 (Reyes et al. 2025) and 300 ± 50 Myr for NGC 3532 (Fritzewski et al. 2019); ages of 1,000 Myr or more display in billions of years. Notable members may come from any bundled catalog; NGC 869 and Messier 67 have none. The Jewel Box (NGC 4755) was added on 2026-12-26 at 1,978 pc with an age of 14 ± 2 Myr (Bonatto et al. 2006) and the VLT radial velocity of Evans et al. (2005), together with twelve globular clusters: Messier 3, 5, 12, 14, 68, 92 and 107, NGC 2808, NGC 3201, NGC 4833, NGC 6397 and NGC 6752. Messier 10, 30, 54, 71 and 80, NGC 2419 and Palomar 5 followed on 2026-12-27.

Constellations are the Earth-view IAU regions at the adopted snapshot, assigned offline from sky directions using the IAU Roman/Delporte boundaries. They do not change with visibility observer, units or camera orientation. Every non-Sun object in all four bundled catalogs has one, even without V photometry. The Sun’s constellation row is hidden; a legacy/custom unknown displays Not available. Boundary-frame transformation is not physical motion propagation to 1875.

## Catalog Policy And Provenance

The default sample ranks individual stellar and substellar objects beyond the Sun, rather than systems. It includes hydrogen-fusing stars, Sirius B, the Luhman 16 brown dwarfs, and WISE 0855-0714. The nominal rank-20 boundary cuts through the co-distant EZ Aquarii triple, so all three components are retained: 21 objects beyond the Sun, 22 rows total. Its historical row order is preserved. Nearest-100 keeps those rows as curated overrides over an audited 10pc census with CNS5 crosschecks. Nearest-1000 uses CNS5 membership with exact SIMBAD and Gaia DR3 enrichment and keeps all nearest-100 rows as higher-curation overrides. Bright stars contains every frozen qualifying stellar entry within 3000 light-years with compiled apparent Johnson V below 2.70, with the aggregate Alpha Centauri row replaced by its qualifying A and B components and Acrux using its Bright Star Catalogue combined V. The SIMBAD stellar hierarchy excludes NGC 1980's integrated open-cluster row. Cutoffs, exclusions, uncertainties, and frozen source versions are recorded in the [sourcing guide](catalog-sourcing.md).

Positions combine J2000 Galactic directions from [SIMBAD](https://simbad.cds.unistra.fr/simbad/) with selected parallaxes. Gaia EDR3/CNS5 values are used where suitable; dedicated measurements are retained for systems Gaia does not resolve cleanly or objects it does not measure well. Those sources include Akeson et al. (2021) for Alpha Centauri AB, Bedin et al. (2024) for Luhman 16, Kirkpatrick et al. (2021) for WISE 0855-0714, [Bond et al. (2017)](https://arxiv.org/html/1703.10625) for Sirius, the GRAVITY Collaboration (2024) for Luyten 726-8, and Torres et al. (2010) for EZ Aquarii. Each CSV row names its adopted source.

Temperatures use directly published values where available and spectral-class estimates otherwise. The Sun uses [NASA Sun facts](https://science.nasa.gov/sun/facts/) and the nominal effective temperature associated with [IAU 2015 Resolution B3](https://arxiv.org/abs/1510.07674). Main-sequence class estimates follow the [Pecaut-Mamajek dwarf sequence](https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt). Nearest-1000 radii, metallicities and ages use Gaia DR3 model outputs when they pass the documented source policy. For eligible K5–M9.5 dwarfs, Cifuentes et al. (2020) CARMENES SED values and the Mann et al. (2019/2015) absolute-Ks mass/radius relations with 2MASS Ks fill blank temperatures, masses, luminosities and radii in the default, nearest-100 and nearest-1000 catalogs; in nearest-1000 they also outrank Gaia DR3 values. Curated values are never overwritten, and each supplemented row names its source in its notes. All stellar catalogs also share JMDC interferometric radii, calibrated best-quality Gaia DR3 GSP-Spec [M/H], and Casagrande et al. (2011) or David & Hillenbrand (2015) isochrone ages; nearby stars without a compiled V use Gaia photometry converted to Johnson V where that conversion was verified (see catalog-sourcing.md, 2026-11-10). Bright-stars physical values use frozen SIMBAD bibliographic measurements, the Allende Prieto–Lambert Hipparcos model catalog, McDonald et al. Hipparcos SED models, and two component-specific primary papers. Blank optional fields mean the source set did not justify a value. The [resolved companion review](companion-property-enrichment.md) fills blank component properties from individually resolved literature and exact Gaia-ID matches, with estimates and shared systemic velocities identified in provenance.

Coordinates are derived as `d = 1 / parallax`, `x = d cos(b) cos(l)`, `y = d cos(b) sin(l)`, and `z = d sin(b)`. Close components share a system position when their physical separation is below this catalog's spatial precision; separation is not exaggerated for display. The app derives all distance and height readouts from the loaded coordinates. Positions are a curated static snapshot, source uncertainties are not modeled, and the catalog is not a precision ephemeris.

## Motion Sources And Conversion

The default catalog velocities cover nine individually measured stars, both Sirius components, and both Alpha Centauri AB components. Most adopted inputs were verified through [SIMBAD TAP](https://simbad.cds.unistra.fr/simbad/sim-tap), using `basic.ra`, `dec`, `pmra`, `pmdec`, `rvz_radvel`, `pm_bibcode`, and `rvz_bibcode`, joined to `ident` by `basic.oid = ident.oidref`. Alpha Centauri instead uses the dedicated system barycenter solution from Akeson et al. (2021). Coordinates are ICRS directions in degrees; proper motions are in mas/year, with RA motion already including cos(dec). Radial velocity is positive away from the Sun, in km/s. Distances are the norms of the existing bundled positions, not a newly adopted parallax set. Additional catalog motions and propagation assumptions are documented separately in the sourcing guide.

| Object / SIMBAD identifier | RA | Dec | RA motion | Dec motion | Adopted RV | RV reference |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Proxima Centauri / GJ 551 | 217.42894222 | -62.67949019 | -3781.741 | 769.465 | -20.578199 | J20 |
| Alpha Centauri A and B barycenter | 219.85892215 | -60.83163195 | -3639.95 | 700.40 | -22.3796 | A21 |
| Barnard's Star / GJ 699 | 269.45207696 | 4.69336497 | -801.551 | 10362.394 | -110.11 | F18 |
| Wolf 359 / GJ 406 | 164.12050363 | 7.01472313 | -3866.338 | -2699.215 | 19.57 | F18 |
| Lalande 21185 / GJ 411 | 165.83414508 | 35.96988227 | -580.057 | -4776.589 | -84.64 | F18 |
| Sirius A and B / HIP 32349 | 101.28715533 | -16.71611586 | -546.01 | -1223.07 | -8.47 | B17 |
| Ross 154 / GJ 729 | 282.45568240 | -23.83623538 | 639.368 | -193.958 | -10.494 | S18 |
| Ross 248 / GJ 905 | 355.47931792 | 44.17744970 | 112.527 | -1591.65 | -77.51 | F18 |
| Epsilon Eridani / GJ 144 | 53.23268538 | -9.45826097 | -974.758 | 20.876 | 16.376 | S18 |
| Lacaille 9352 / GJ 887 | 346.46681577 | -35.85307088 | 6765.995 | 1330.285 | 8.82 | S18 |
| Ross 128 / GJ 447 | 176.93498862 | 0.80455565 | 607.299 | -1223.028 | -30.66 | F18 |

Proper motions use [Gaia EDR3 (2020yCat.1350....0G)](https://ui.adsabs.harvard.edu/abs/2020yCat.1350....0G/abstract), except Sirius, which uses [van Leeuwen 2007 Hipparcos (2007A&A...474..653V)](https://ui.adsabs.harvard.edu/abs/2007A%26A...474..653V/abstract), and Alpha Centauri AB, which uses the Akeson et al. barycenter. Radial-velocity references are [A21 (Akeson et al. 2021)](https://doi.org/10.3847/1538-3881/abfaff), [J20 (2020AJ....160..120J)](https://ui.adsabs.harvard.edu/abs/2020AJ....160..120J/abstract), [F18 (2018MNRAS.475.1960F)](https://ui.adsabs.harvard.edu/abs/2018MNRAS.475.1960F/abstract), and [S18 (2018A&A...616A...7S)](https://ui.adsabs.harvard.edu/abs/2018A%26A...616A...7S/abstract).

B17 is [Bond et al. (2017), section V.1](https://arxiv.org/html/1703.10625#S5.SS1), which uses the Hipparcos proper motion and gives the true Sirius systemic radial space-motion component as -8.47 km/s after correcting the spectroscopic -7.70 km/s for Sirius A's gravitational redshift. This replaces the SIMBAD basic RV for Sirius. Both components explicitly inherit this same system vector; neither component's orbital velocity nor Sirius B's gravitational redshift is used.

A21 supplies the Alpha Centauri AB barycenter at J2019.5: parallax `750.81 +/- 0.38 mas`, proper motion `(-3639.95 +/- 0.42, +700.40 +/- 0.17) mas/yr`, and systemic radial velocity `-22.3796 +/- 0.0020 km/s`. Both component rows retain their separate J2000 positions but inherit the same derived barycentric Galactic velocity `(-29.339, +1.746, +13.592) km/s`; the visualizer does not add the A/B orbital velocities.

The landmark overlays also carry three reviewed exceptions to their frozen SIMBAD radial-velocity column. [Maldonado et al. (2010)](https://doi.org/10.1051/0004-6361/201014948) supplies Tabit at `24.11 +/- 0.08 km/s`. [Cazorla et al. (2017)](https://doi.org/10.1051/0004-6361/201629841) gives two same-epoch HEROS measurements for Tau Scorpii, `3.0` and `3.3 +/- 0.7 km/s`; the catalog adopts their mean `3.15 km/s` but retains `0.70 km/s` as the uncertainty. For the single-lined binary Theta Carinae, [Hubrig et al. (2008)](https://doi.org/10.1051/0004-6361:200810124) supplies the orbital systemic velocity `20.18 +/- 0.04 km/s`, with the paper's warning that the absolute uncertainty is larger than the formal fit error. These replace the clearly incompatible frozen survey values for Tau Scorpii and Theta Carinae in every catalog copy.

For RA `alpha`, declination `delta`, distance `distancePc`, proper motions `pmra`, `pmdec`, and radial velocity `rv`, the offline conversion is:

```text
radial = (cos(delta) cos(alpha), cos(delta) sin(alpha), sin(delta))
east   = (-sin(alpha), cos(alpha), 0)
north  = (-sin(delta) cos(alpha), -sin(delta) sin(alpha), cos(delta))
equatorialVelocity = rv * radial + 4.74047 * distancePc / 1000 * (pmra * east + pmdec * north)
galacticVelocity = rotation * equatorialVelocity
rotation = [ -0.0548755604  -0.8734370902  -0.4838350155
              0.4941094279  -0.4448296300   0.7469822445
             -0.8676661490  -0.1980763734   0.4559837762 ]
```

This is the conventional ICRS-to-Galactic rotation. No local-standard-of-rest or solar Galactic-orbit correction is added to the CSV values. Components are rounded to 0.001 km/s for storage, not as an uncertainty claim. Apart from the explicit Sirius and Alpha Centauri systemic solutions, published spectroscopic radial velocities are used as space-motion estimates; source epochs and spectroscopic systematics are not homogenized. These are illustrative headings for the static snapshot, not precision epoch-propagated velocities. The unit tests invert the rotation and recover each adopted proper motion and RV within storage-rounding tolerance.

Luyten 726-8 AB and EZ Aquarii ABC retain no adopted full Cartesian velocity because this source set has no consistently paired systemic astrometric/RV solution for them. Luhman 16 and WISE 0855-0714 lack radial velocities in the queried system records, so their raw proper motions produce dashed transverse arrows. This is not a claim that no measurements exist elsewhere. Unverified component values are not substituted or averaged; the Sun retains its zero reference vector.

## Motion Arrows

Complete motion arrows convert the stored Sun-relative velocities to approximate Galactic-rest velocities: `arrowVelocity = catalogVelocity + solarVelocity`, before the `(x, y, z) -> (x, z, -y)` renderer mapping. Every known vector receives the same offset, preserving relative velocities. The Sun's arrow uses `solarVelocity` directly, including when its reference velocity fields are blank. Unknown velocities of other objects are not replaced by solar motion. Dashed arrows remain Sun-relative because they contain only a known transverse component and cannot receive a meaningful full-frame offset.

The adopted solar vector is `(12.9, 245.6, 7.78) km/s`, from the documented [Astropy v4.0 Galactocentric defaults](https://docs.astropy.org/en/stable/api/astropy.coordinates.galactocentric_frame_defaults.html). It includes Galactic rotation, not just the Sun's peculiar velocity relative to nearby stars. For this illustrative nearby-star display, its axes are treated as aligned with the catalog's Galactic axes; the small Galactocentric-axis tilt due to the Sun's height above the Galactic plane is neglected. This is a local direction approximation, not a full Astropy coordinate transformation or a modeled Galactic orbit.

The Motion direction paint setting colors objects by their velocity in the Galactic plane relative to the Local Standard of Rest: `paintVelocity = catalogVelocity + solarPeculiarVelocity`, with `solarPeculiarVelocity = (11.1, 12.24, 7.25) km/s` from [Schönrich, Binney & Dehnen 2010](https://ui.adsabs.harvard.edu/abs/2010MNRAS.403.1829S). The Sun takes that vector directly, including when its reference velocity fields are blank, so it gets a color and objects sharing its motion share its paint. Only the in-plane X and Y components are painted. The catalog, Sun-relative values in the inspector and motion arrows are unchanged.

The Arrow length filter selects a linear interval of 1,000, 5,000, 10,000, 25,000, or 50,000 Julian years, defaulting to 1,000. Speed is converted to parsecs using `distancePc = speedKms * years * 31557600 / 30856775814913.673`, then projected at the star's position through the current camera. The dot-to-tip distance represents that projected travel; the visible shaft begins at the dot edge. This is a constant-velocity vector scale, not epoch propagation or an integration of Galactic and binary orbits.
