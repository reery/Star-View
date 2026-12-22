"""Reviewed Gaia DR4 parallaxes: the row-level scaling and the shipped catalogs."""
import csv
import json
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

    def test_resolved_pairs_share_one_distance(self):
        # The DR4 pair parallax supersedes EI Cnc B's single-star value of 2026-12-03.
        self.assertEqual(gaia_dr4.adopted()[0]["10pc-0114"]["decidedOn"], "2026-12-05")
        for catalog in ("nearest-100", "nearest-1000"):
            # Resolved pairs, then systems refreshed from nearest_stars_dynamics (Sirius, 61 Cyg, 70 Oph, Ross 614, Wolf 424, GJ 1245).
            for pair in (("10pc-0113", "10pc-0114"), ("10pc-0061", "10pc-0062"), ("10pc-0042", "10pc-0043"), ("luyten-726-8-a", "luyten-726-8-b"),
                         ("sirius-a", "sirius-b"), ("10pc-0029", "10pc-0030"), ("10pc-0115", "10pc-0116"), ("10pc-0066", "10pc-0067"),
                         ("10pc-0074", "10pc-0075"), ("10pc-0087", "10pc-0089")):
                rows = [catalog_row(catalog, identifier) for identifier in pair]
                self.assertEqual(rows[0]["parallax_mas"], rows[1]["parallax_mas"])
                distances = [math.hypot(*(float(row[key]) for key in ("x_pc", "y_pc", "z_pc"))) for row in rows]
                self.assertAlmostEqual(distances[0], distances[1], delta=5e-4)
        # Sirius A and B keep one shared velocity; a reviewed compact-system velocity (Wolf 424) stays as reviewed.
        sirius = [catalog_row("nearest-100", identifier) for identifier in ("sirius-a", "sirius-b")]
        self.assertEqual([sirius[0][key] for key in ("vx_kms", "vy_kms", "vz_kms")], [sirius[1][key] for key in ("vx_kms", "vy_kms", "vz_kms")])
        self.assertEqual(catalog_row("nearest-100", "10pc-0075")["vx_kms"], "-33.435401")
        # Luyten 726-8 sat at its reviewed system parallax (371.92 mas), not its own parallax column; it now sits at the DR4 value.
        for row in csv.DictReader((ROOT / "src/data/stars.csv").open()):
            if row["id"].startswith("luyten-726-8"):
                self.assertAlmostEqual(math.hypot(*(float(row[key]) for key in ("x_pc", "y_pc", "z_pc"))), 1000 / 370.7326, delta=1e-5)

    def test_bright_queue_stars_adopted_on_20261210(self):
        # 1.102 -> 1.3307 mas is the largest move; the McDonald luminosity follows the distance squared.
        star = catalog_row("naked-eye-stars", "hip-32558")
        self.assertEqual(star["parallax_mas"], "1.3307")
        self.assertAlmostEqual(float(star["luminosity_solar"]), 32717.18072 * (1000 / 1.3307 / 945.5008) ** 2, delta=5)
        # Held: over-fitted DR4 errors (Gamma Sge A), too bright for the control sample (Tarazed), neither value agrees (Delta Lup).
        for identifier in ("hip-98337", "hip-97278", "hip-75141"):
            self.assertNotIn(identifier, gaia_dr4.adopted()[0])
        # Companions without astrometry of their own move with their primary.
        pool = {star["id"]: star for star in json.loads((ROOT / "src/data/stellar-companions.json").read_text())["stars"]}
        for pair in (("cns5-5833", "gamma-cephei-b"), ("hip-34693", "msc-07111+3015-b"), ("hip-83207", "msc-17003+3056-ab")):
            distances = [math.hypot(*(pool[identifier][key] for key in ("x_pc", "y_pc", "z_pc"))) for identifier in pair]
            self.assertAlmostEqual(distances[0], distances[1], delta=1e-3)

    def test_reviewed_dr4_orbits(self):
        load = lambda path: json.loads((ROOT / path).read_text())
        adopted = load("catalog-work/gaia-dr4/adopted-orbits-20261210.json")
        orbits = {system["systemId"]: system["orbits"] for system in load("src/data/stellar-orbits.json")["systems"]}
        members = {component["starId"]: system["id"] for system in load("src/data/stellar-system-identities.json")["systems"] for component in system["components"]}
        dr3 = {item["sourceId"] for item in load("catalog-work/star-systems/gaia-flags-review.json")["orbits"]}
        for source, entry in adopted["withdrawnDr3"].items():
            self.assertNotIn(source, dr3)
            system = members.get(entry["starId"])
            if entry["action"] == "companion withdrawn":
                # A single star again; its catalog row was never changed.
                self.assertIsNone(system)
                continue
            periods = [orbit["periodYears"] * 365.25 for orbit in orbits.get(system, [])]
            self.assertEqual(len(periods), entry["action"] == "orbit replaced")
            self.assertFalse(any(abs(period / entry["previousDr3Orbit"]["periodDays"] - 1) < 0.1 for period in periods))
        for identifier in adopted["companions"]:
            self.assertIn(identifier, members)
        # ORB6 already had HD 15064's 142-day orbit, and DR4 agrees with it.
        self.assertAlmostEqual(orbits[members[next(identifier for identifier, item in adopted["companions"].items() if item["name"] == "HD 15064")]][0]["periodYears"] * 365.25, 142.5, delta=1)
        # Held: velocities or masses no star of this class can have.
        self.assertEqual({item["name"] for item in adopted["held"]}, {"Tau1 Aqr", "HD 33541"})
        self.assertFalse({item["id"] for item in adopted["held"]} & set(members))

    def test_radial_velocity_changes_only_the_line_of_sight_velocity(self):
        item = gaia_dr4.adopted_velocities()["10pc-0065"]
        row = {"id": "10pc-0065", "ra_deg": "162.0578", "dec_deg": "-39.9351", "radial_velocity_kms": str(item["replaces"]["radialVelocityKms"]),
               "radial_velocity_error_kms": "2", "radial_velocity_ref": "source", "vx_kms": "10.000000", "vy_kms": "-20.000000", "vz_kms": "5.000000", "notes": ""}
        before = [float(row[key]) for key in ("vx_kms", "vy_kms", "vz_kms")]
        gaia_dr4.adopt_radial_velocity(row, provenance := {})
        direction = gaia_dr4.line_of_sight(row)
        change = [float(row[key]) - value for key, value in zip(("vx_kms", "vy_kms", "vz_kms"), before)]
        self.assertAlmostEqual(sum(c * u for c, u in zip(change, direction)), item["radialVelocityKms"] - item["replaces"]["radialVelocityKms"], places=5)
        self.assertAlmostEqual(math.dist(change, [0, 0, 0]), abs(item["radialVelocityKms"] - item["replaces"]["radialVelocityKms"]), places=5)
        self.assertEqual(provenance["gaiaDr4RadialVelocity"]["replaced"]["radialVelocityKms"], -11)
        # Kruger 60 A's DR4 value is held: a poor fit, with its companion inside the RVS window.
        self.assertNotIn("10pc-0061", gaia_dr4.adopted_velocities())
        self.assertEqual(catalog_row("nearest-100", "10pc-0061")["radial_velocity_kms"], "-24.0")

    def bulk_row(self, wanted, needs_velocity=False):
        """A shipped row that the bulk refresh changed, its table entry and its previous values."""
        catalog = ROOT / "src/data/catalogs/naked-eye-stars"
        provenance = json.loads((catalog / "provenance.json").read_text())["objects"]
        with (catalog / "stars.csv").open(newline="") as handle:
            for row in csv.DictReader(handle):
                item, entry = gaia_dr4.bulk().get(row["id"]), provenance.get(row["id"], {}).get("gaiaDr4Bulk")
                if item and entry and wanted(item) and (row["vx_kms"] or not needs_velocity):
                    return row, item, entry["previousValues"]
        self.fail("no bulk row")

    def test_bulk_refresh_moves_the_star_along_its_direction(self):
        after, item, previous = self.bulk_row(lambda item: item["parallax_mas"] and item["pm_dec_masyr"], needs_velocity=True)
        distance = math.hypot(*(float(after[key]) for key in ("x_pc", "y_pc", "z_pc")))
        self.assertAlmostEqual(distance, 1000 / float(item["parallax_mas"]), places=3)
        self.assertLessEqual(abs(distance / previous["distance_pc"] - 1), 0.0501)
        # The space velocity is the one the shown astrometry gives.
        radial, east, north = gaia_dr4.equatorial_axes(after)
        scale = gaia_dr4.KMS_PER_MASYR_KPC * distance / 1000
        for index, key in enumerate(("vx_kms", "vy_kms", "vz_kms")):
            expected = (float(after["radial_velocity_kms"]) * radial[index] + scale * float(after["pm_ra_cosdec_masyr"]) * east[index]
                        + scale * float(after["pm_dec_masyr"]) * north[index])
            self.assertAlmostEqual(float(after[key]), expected, places=2)
        self.assertEqual(previous["parallax_mas"], item["replaced_parallax_mas"])

    def test_larger_changes_keep_pairs_together(self):
        verdicts = json.loads((ROOT / "catalog-work/gaia-dr4/large-changes-20261222.json").read_text())["objects"]
        held = {identifier for identifier, item in verdicts.items() if item["verdict"] == "hold"}
        self.assertFalse([identifier for identifier in held if gaia_dr4.larger_change(identifier)])
        row = catalog_row("naked-eye-stars", "tau-scl-a")
        self.assertAlmostEqual(math.hypot(*(float(row[key]) for key in ("x_pc", "y_pc", "z_pc"))), 1000 / gaia_dr4.larger_change(row["id"])["parallaxMas"], places=3)
        pool = {star["id"]: star for star in json.loads((ROOT / "src/data/stellar-companions.json").read_text())["stars"]}
        distances = [math.hypot(*(pool[key][axis] for axis in ("x_pc", "y_pc", "z_pc"))) for key in ("tau-scl-a", "orb6-01361-2954-a-b-b")]
        self.assertAlmostEqual(*distances, places=2)

    def test_physical_fill_only_fills_blanks(self):
        identifier, item = next((key, item) for key, item in gaia_dr4.physical().items() if "temperature_k" in item["values"])
        row = {"id": identifier, "temperature_k": "", "luminosity_solar": "", "radius_solar": "", "metallicity_dex": "", "metallicity_kind": "", "notes": ""}
        provenance = {}
        self.assertTrue(gaia_dr4.fill_physical(row, provenance))
        self.assertEqual(float(row["temperature_k"]), item["values"]["temperature_k"])
        self.assertEqual(provenance["physicalObservations"]["temperature_k"]["reference"], f"Gaia DR4 {item['dr4SourceId']}")
        self.assertFalse(gaia_dr4.fill_physical(row, {}))
        with self.assertRaisesRegex(ValueError, "no longer blank"):
            gaia_dr4.fill_physical({**row, "temperature_k": "1"})

    def test_bulk_refresh_is_idempotent_and_rejects_drift(self):
        after, item, _ = self.bulk_row(lambda item: item["parallax_mas"])
        again = dict(after)
        gaia_dr4.adopt_bulk(again)
        self.assertEqual(again, after)
        with self.assertRaisesRegex(ValueError, "drifted"):
            gaia_dr4.adopt_bulk({**after, "parallax_mas": "1"})

    def test_bulk_refresh_leaves_reviewed_values_alone(self):
        selected = {identifier for identifier, item in gaia_dr4.bulk().items() if item["parallax_mas"]}
        self.assertFalse(selected & gaia_dr4.adopted()[0].keys())
        self.assertFalse(selected & gaia_dr4.nearby_distances().keys())
        self.assertNotIn("cns5-5660", gaia_dr4.bulk())  # Fomalhaut B: reviewed common motion


if __name__ == "__main__":
    unittest.main()
