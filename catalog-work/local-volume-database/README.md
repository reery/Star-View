# Local Volume Database rows

`lvdb-v1.1.2-galaxies.csv` holds the rows of the Local Volume Database (Pace 2025, [The Open Journal of Astrophysics 8, 142](https://doi.org/10.33232/001c.144859)) for the dwarf galaxies in the galaxy overlay, with the columns `scripts/author-galaxies.py` reads. It was cut from `comb_all.csv` of [release v1.1.2](https://github.com/apace7/local_volume_database/releases/tag/v1.1.2) (2026-11-04), retrieved 2026-11-16. The database is CC0 1.0. The `M_V_em`, `M_V_ep` and `ref_m_v` columns were added from the same release CSV on 2026-12-18; the `M_V` values themselves are unchanged.

The integrated absolute V magnitudes of the Large and Small Magellanic Clouds (`lmc`, `smc`) and M33 (`m_033`) come from their rows in the same release. They are copied with their uncertainties into the curated records in `scripts/author-galaxies.py`. The release has no `M_V` for M31 or the Milky Way; theirs come from van den Bergh (2003) and Licquia, Newman & Brinchmann (2015), cited in the script.

Every value keeps its database reference (`ref_*`, ADS bibcodes). `mass_dynamical_wolf` is the database’s mass within the 3D half-light radius from `vlos_sigma` and `rhalf` (Wolf et al. 2010 estimator), as log₁₀ M☉; `surface_brightness_rhalf` is the mean V-band surface brightness within the half-light radius, mag/arcsec².

To add galaxies, append their rows from a newer release and their curated fields in `scripts/author-galaxies.py`.

## Nearby galaxies

`lvdb-v1.1.2-nearby.csv` is a second projection of the same [v1.1.2 release CSV](https://github.com/apace7/local_volume_database/releases/download/v1.1.2/comb_all.csv), retrieved 2026-12-18. It preserves the original reference keys and asymmetric uncertainties. The additions include integrated absolute V magnitude, log₁₀ neutral hydrogen mass in solar units, and spectroscopic stellar [Fe/H]. Missing uncertainties stay blank. The UI uses the mean of the two error bars for symmetric displays. A dispersion mass within the half-light radius is used only for Leo T, Segue 1 and Reticulum II among these additions.

For ten optical ellipses the major and minor axes in arcminutes come from [OpenNGC](https://github.com/mattiaverga/OpenNGC/blob/master/database_files/NGC.csv) by Mattia Verga ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)), retrieved 2026-12-18. The generator converts these axes to degrees. WLM, Leo A, Leo T, Segue 1 and Reticulum II use the LVDB half-light ellipse. The disk parameters describe approximate model geometry. They do not determine the physical diameters. Centaurus A’s disk represents its dust lane.
