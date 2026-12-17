# Clouds and dark nebulae within 1000 ly

How the molecular-cloud overlay (`src/data/overlays/molecular-clouds/`) was extended beyond the 65 Cahlon et al. (2024) features, and how to rebuild it. Read this before changing the dust data.

## Status (2026-12-17)

| Part | Rows | Source |
|---|---:|---|
| Cahlon et al. (2024) clouds | 65 | Leike et al. (2020) map, unchanged |
| Added clouds within 1000 ly | 49 | Edenhofer et al. (2024) map |
| Corona Australis | 1 | Zucker et al. (2021) cutout of the Leike map |
| Dark nebulae within 1000 ly | 607 | Lynds (1962), Feitzinger & Stüwe (1984), Barnard (1927) |
| Chamaeleon I, II and III | 3 | Revised Planck CO (1–0) outlines |
| Lupus, Musca, Eos, Lynds 483 | 4 | Grouped 3D samples and survey layers |

436 dark nebulae use their parent cloud’s dust and 174 carry their own map voxels. Four further entries use survey maps or a group of existing clouds. The overlay contains 28,243 display samples.

## Clouds

- The Edenhofer et al. (2024) mean map (`mean_and_std_healpix.fits`, Zenodo 8187943, 3.2 GB, md5 `10c823a5fcf81b47b6e15530bcdf54dc`) is resampled to a one-parsec grid within 360 pc. Densities use A_V = 2.8 E(ZGR23) and N_H/A_V = 2.21 × 10²¹ cm⁻², about 2005 cm⁻³ per E/pc. Integrated over the Taurus, Perseus and Corona Australis cutouts, the Leike densities Cahlon used give 1650–2450 times E, so the boundary means the same in both maps.
- Segmentation follows Cahlon et al.: 6-connected voxels above n_H = 25 cm⁻³, at least 150 voxels. Their 500 M☉ floor is not applied; it drops clouds such as Lupus 1, Pegasus and Hercules. Only structures centred within 1000 ly are added.
- Voxels within 6 pc of a Cahlon cloud are already drawn. A remaining structure covering half its sky (Nside 16 cells) with a drawn cloud at a distance within 50% is that cloud displaced between the maps and is skipped (15 cases).
- Corona Australis: Edenhofer places most of its dust at about 224 pc, while Zucker et al. (2020) and the Gaia distances of its young stars put it at about 150 pc. Its geometry comes from the Leike cutout of Zucker et al. (2021, Dataverse file 4327240), which is already in n_H: the cloud body and the head around R CrA, the two pieces above 25 cm⁻³ with at least 100 voxels.
- Names: a cloud without a published complex takes one only from evidence. A Zucker et al. (2020) sightline through its voxels at the measured distance names its complex; otherwise the largest dark nebula it holds names it ("LDN 590 Cloud"); MBM 12 is the one curated name. Cahlon's style applies: "Pegasus Molecular Cloud" for a lone member, "Coalsack - Cloud 30" otherwise; Aquila Rift features are always named as parts. Published `complex_name` values are never changed; the association is a separate field.

## Dark nebulae

- Sources: Lynds (VizieR VII/7A; 7 rows without an LDN number are skipped), Feitzinger & Stüwe (VII/68A, Galactic longitude 240–360°, merged into a Lynds record whose outline holds its centre) and the Barnard objects no Lynds row lists (VII/220A).
- Distance: the nearest dust layer, along the nebula's outline, where it holds more dust than a ring around it, with at least half the column of the strongest such layer and a contrast column of at least 100 cm⁻³ pc (A_V ≈ 0.14 mag). A nebula without contrast at the map's 14′ resolution, such as Barnard 68, is placed by a single layer holding at least 80% of the layered dust, only at |b| ≥ 3°, where the map's 1.25 kpc hold nearly all the dust along the sightline.
- A Zucker et al. (2020) distance measured inside the nebula replaces the map distance when they agree within 25%. When it disagrees, the nebula is kept only where a drawn cloud fills its outline at the measured distance (Corona Australis); otherwise it is left out and listed under `conflictingDistances` (16 nebulae, mostly toward M8, M16, M20 and IC 1396, where Zucker measured a distant cloud).
- Against the Zucker distances, the map layers have a median offset of +0.8% and a median absolute difference of 5%.
- Anchoring: the cloud with the most voxels inside the outline (at least 0.3°) within max(15 pc, 15%) of the layer. Where the layer is an Edenhofer copy of a drawn Leike cloud, the nebula takes the Leike voxel distance. A nebula no cloud holds keeps its own map voxels above half the layer's peak density; their opacity is scaled down below the 25 cm⁻³ boundary.

## Chamaeleon Complex

The mass, density and volume of `cahlon-cloud-20` cover the full Musca and Chamaeleon feature. Its three selectable Chamaeleon regions share those dust samples. Their positions and equal-area diameters come from a 5 K km/s display contour in the [revised Planck CO (1–0) map](https://lambda.gsfc.nasa.gov/product/planck/curr/planck_revisited_co_map_get.html). The windows follow the lobes in the [Musca and Chamaeleon map](https://www.aanda.org/articles/aa/pdf/2020/12/aa38281-20.pdf). The split at Galactic latitude −16° is approximate. Width, height and depth describe the sampled one-parsec cells inside each circular aperture.

[Galli et al. (2021), Table 3](https://arxiv.org/abs/2012.00329) give the distances of the stellar groups in I and II. For III we use 193 pc from [Voirin et al. (2018), Table 7 and conclusions](https://www.aanda.org/articles/aa/pdf/2018/02/aa31153-17.pdf). The abstract quotes 199 pc. The stored interval represents the statistical error. The paper also gives a systematic uncertainty of −11/+12 pc.

The relative weights sample SFD98 reddening, IRIS 100 μm and Planck CO along each Cahlon sightline. Each projected map includes the whole line of sight. The modeled contrast, depth assignment and blue reflection near [IC 2631](https://www.eso.org/public/images/eso1605a/) are illustrative. No separate volume is added for the reflection. The CDS HiPS cutouts come from IRAP/CADE and CNRS/Unistra using NASA’s LAMBDA archive.

To repeat the measurement, download the three FITS cutouts from the URLs in `catalog-work/molecular-clouds/chamaeleon.json` as `dust.fits`, `fir.fits` and `co.fits`, and verify their SHA-256 digests. `scripts/measure-nearby-clouds.py` measures them against the existing Cahlon sample together with the nearby survey models below.

## Nearby survey models

Lupus reuses all five existing cloud samples. Its distance is anchored to Cloud 33 and the interval spans the five centers. Musca adds a fine ridge at the [171–173 pc dust layer](https://doi.org/10.3847/1538-4357/ac1f96) inside the Chamaeleon envelope. The ridge follows the Planck CO contour above 5 K km/s. The depth of the filament remains disputed.

[Eos](https://doi.org/10.1038/s41550-025-02541-7) uses the midpoint of 94–130 pc. Dust in the [search field](https://academic.oup.com/mnrasl/article/540/1/L109/8124389) approximates its fluorescent ultraviolet outline. [Lynds 483](https://simbad.cds.unistra.fr/simbad/sim-id?Ident=LDN+483) uses its optical ellipse and the [241 pc dust distance](https://doi.org/10.3847/1538-3881/ae76cb). Near-infrared cavity walls follow the [105° outflow axis](https://www.aanda.org/articles/aa/pdf/2025/03/aa53386-24.pdf). The cavity opening, intensity and depth scatter are illustrative. Angular survey contrasts can include unrelated foreground and background material.

To rebuild, put the Chamaeleon cutouts and the files listed under `sources` in `catalog-work/molecular-clouds/nearby.json` in the same directory. Check their SHA-256 digests and run `python3 scripts/measure-nearby-clouds.py <directory>` with NumPy and Astropy. It writes both `chamaeleon.json` and `nearby.json`. Run the molecular-cloud authoring command below to check the Chamaeleon and Lupus sample hashes and merge the new weights.

## Left out

- The local interstellar clouds around the Sun (Redfield & Linsky 2008): only sky footprints and velocities are measured, not their 3D extent, and at A_V ≈ 10⁻⁴ mag they are invisible in every band.
- Hartley et al. (1986) southern dark clouds: not on the reachable VizieR mirrors with their original sizes. South of the Lynds limit the Feitzinger & Stüwe longitudes 240–360° are covered; Corona Australis and the other far-southern clouds appear as clouds only.

## Rebuild

1. Collect the inputs in one directory: `mean_and_std_healpix.fits`, `Galactic_Positions_For_All_Filtered_Clouds_Table1_Cahlon2023.fits` (Dataverse 7280031), `coraus_3D_density.fits` (Dataverse 4327240) and the VizieR tables `VII_7A.tsv`, `VII_220A.tsv`, `VII_68.tsv` and `J_A_A_633_A51.tsv` (asu-tsv, `-out.all=1`, `-out.max=unlimited`). Zenodo blocked automated downloads in November 2026; a browser download worked.
2. `python3 scripts/author-dark-clouds.py --measure <directory>` freezes `catalog-work/molecular-clouds/additions.json` (numpy and astropy; about 25 s).
3. `node scripts/author-molecular-clouds.mjs build <Table1.fits> <positions.fits>` merges it into the overlay.
4. Identities, stats and links follow the nebula procedure in [nebula-census.md](nebula-census.md): SIMBAD rows for new designations in `catalog-work/object-designations/extended.csv` (dark nebulae resolve only to cloud records; LDN 1535 resolves to a protostar), `author-object-designations.py`, `author-object-stats.py`, `author-object-links.py --extend`, then the checksum followers.
5. `npm run catalog:generate`, `npx vitest run src/molecular-cloud.test.ts src/designations.test.ts`.
