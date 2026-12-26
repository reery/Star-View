# Galaxy structure maps

Each file shows one galaxy from above its disk, in three panels side by side: old stars, young stars and dust. `scripts/author-galaxy-maps.py` measures them from sky surveys, read through the CDS hips2fits service on 2026-12-22, and writes the brightest star-forming regions to `src/data/galaxy-regions.json`. Tilts and choices for each galaxy are in `src/data/galaxy-map-geometry.json`.

| Panel | Survey |
| --- | --- |
| Old stars | WISE 3.4 µm (AllWISE, NASA/JPL-Caltech/UCLA) |
| Young stars | GALEX near ultraviolet (GR6/7, NASA/JPL-Caltech). IC 342, NGC 4945, the Circinus Galaxy and M109 use their warm dust instead: GALEX has no usable image of them |
| Dust | WISE 12 µm; Spitzer 8 µm (NASA/JPL-Caltech) for M51, M58, M63, M64, M66, M74, M90, M94, M95, M99, NGC 6946, NGC 7793 and the Sombrero Galaxy. WISE fills in where Spitzer did not look |

Thirty-six maps add finer detail from surveys in visible light, on 1024 px panels instead of 256: SDSS DR9 g and i ([SDSS](https://www.sdss.org)) for M51, M58, M61, M63, M64, M65, M66, M74, M88, M90, M91, M94, M95, M96, M98, M99, M101, M106, M108, M109, NGC 2403, NGC 4214, NGC 4449, Sextans B and the Pegasus Dwarf, SkyMapper DR4 g and i (Australian National University) for M83, NGC 4945, NGC 7793 and the Circinus Galaxy, DESI Legacy Imaging Surveys DR10 g and i ([Legacy Surveys](https://www.legacysurvey.org/acknowledgment/)) for NGC 247, NGC 1313, NGC 3109 and NGC 6744, and Pan-STARRS DR1 g and i (Institute for Astronomy, University of Hawaii) for NGC 4236, NGC 6946 and Sextans A. Pan-STARRS subtracts a galaxy's soft light, so WISE restores it. The surveys above set the brightness over several arcseconds. Visible light only sets how it varies within that: clusters from green light, dust from reddening. So the finest detail in the ultraviolet and infrared bands is inferred, not measured. IC 342 has too many foreground stars for this, six galaxies are seen from the side, and NGC 5195 overlaps an arm of M51.

Foreground stars and companions are removed. For galaxies marked `gaia` in the geometry file, Gaia DR3 (ESA/Gaia/DPAC) parallaxes and proper motions tell the stars of the Milky Way apart. With `healed`, the spots of removed stars are filled from the light around them, with fine detail from the opposite side of the disk.

Small galaxies are too faint for WISE to resolve. Bands listed under `smooth` keep only their measured fall-off from the center. In the Circinus Galaxy the nucleus is saturated (`saturated`) and filled from the light around it. In M58, dust heated by the active nucleus is left out (`hot_core`).

The Whale Galaxy, the Sombrero Galaxy, the Needle Galaxy, NGC 891, NGC 3628 and NGC 4244 are seen from the side: their light along the disk is measured, their depth is illustrative. In all but the Whale, so are the spiral arms (`arms` in the geometry file: pitch, strength, patchiness).

Turning a steeply tilted disk to face-on stretches every spot into a streak. For M98, M108, NGC 247, NGC 3109, NGC 4236, NGC 4945 and the Circinus Galaxy, `arms` breaks these streaks with an illustrative pattern; the brightness along the disk stays measured.

The gas arms of M106 in `src/nearby-galaxies.ts` were traced by eye on the LOFAR Two-metre Sky Survey DR2 (ASTRON, Shimwell et al. 2022) at 144 MHz.

The Antennae Galaxies (added 2026-12-26) are a merging pair without a disk, so their map is the view from the Sun, in four panels, two by two: old stars, young stars, dust and glowing hydrogen. The bodies' detail is measured from the colors of the Hubble composite [potw1345a](https://esahubble.org/images/potw1345a/) (ESA/Hubble & NASA, CC BY 4.0), placed by the coordinates in its metadata (`close` in the geometry file): dust from reddening and dark lanes, hydrogen from its pink light, young stars from blue light. Its display colors are not calibrated, so the amounts are relative. The outskirts and tidal tails come from the DESI Legacy Imaging Surveys DR10 i and g images, the tails inside hand-traced paths (`tails`) and brightened as in a long exposure (`tail_light`). The map is drawn out around the bodies, whose detail it holds to about 25 pc. The ultraviolet, infrared, radio and X-ray views are inferred from the four panels.
