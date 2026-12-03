"""Reviewed Gaia DR4 parallaxes: the row-level scaling and the shipped catalogs."""
import csv
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from catalog_sources import gaia_dr4

ROOT = Path(__file__).resolve().parents[2]


def catalog_row(catalog, identifier):
    with (ROOT / "src/data/catalogs" / catalog / "stars.csv").open() as handle:
        return next(row for row in csv.DictReader(handle) if row["id"] == identifier)


class GaiaDr4Tests(unittest.TestCase):
    def test_row_scaling_keeps_direction_radial_velocity_and_decimals(self):
        item = gaia_dr4.adopted()[0]["10pc-0029"]
        replaced = item["replaces"]["parallaxMas"]
        row = {"id": "10pc-0029", "parallax_mas": str(replaced), "parallax_error_mas": "0.0599", "astrometry_ref": "source",
               "ra_deg": "316.748479294", "dec_deg": "38.763862446", "x_pc": "0.465033", "y_pc": "3.448412", "z_pc": "-0.354558",
               "vx_kms": "-94.387", "vy_kms": "-54.934", "vz_kms": "-8.431", "absolute_mag": "7.48", "notes": ""}
        provenance = {}
        gaia_dr4.adopt_parallax(row, provenance)
        scale = replaced / item["parallaxMas"]
        self.assertEqual(row["parallax_mas"], str(item["parallaxMas"]))
        self.assertEqual(row["x_pc"], f"{0.465033 * scale:.6f}")
        self.assertEqual(row["absolute_mag"], f"{7.48 - 5 * math.log10(scale):.2f}")
        self.assertEqual(provenance["gaiaDr4Parallax"]["replaced"]["parallaxMas"], replaced)
        # Applying it again, as a copying catalog does, changes nothing.
        before = dict(row)
        gaia_dr4.adopt_parallax(row, {})
        self.assertEqual(row, before)
        row["parallax_mas"] = "1.0"
        with self.assertRaises(ValueError):
            gaia_dr4.adopt_parallax(row)

    def test_catalogs_ship_the_adopted_parallaxes(self):
        # A binary-orbit solution repairs DR3 (HD 150608: 2.81 -> 6.98 mas, Hipparcos 6.17 +/- 0.61).
        self.assertEqual(float(catalog_row("naked-eye-stars", "hip-81904")["parallax_mas"]), 6.9792)
        # A shared astrometry bundle (Beta Com) and its two records take the same value.
        for catalog, identifier in [("western-constellation-stars", "hip-64394"), ("nearest-1000", "cns5-3247")]:
            self.assertEqual(float(catalog_row(catalog, identifier)["parallax_mas"]), 109.129)
        proxima = catalog_row("nearest-100", "proxima-centauri")
        self.assertEqual(proxima["parallax_mas"], "768.0851")
        self.assertIn("Gaia DR4 5853498713190525696", proxima["astrometry_ref"])
        # Wezen stays on Hipparcos: its DR4 bright-source parallax is held.
        self.assertEqual(catalog_row("western-constellation-stars", "hip-34444")["parallax_mas"], "2.03")


if __name__ == "__main__":
    unittest.main()
