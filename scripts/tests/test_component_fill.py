import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location("author_component_fill", ROOT / "scripts/author-component-fill.py")
author = importlib.util.module_from_spec(spec)
spec.loader.exec_module(author)


class ComponentFillTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fill = author.Fill()
        cls.plan = cls.fill.run()

    def fields(self, identifier):
        return self.plan["objects"].get(identifier, {}).get("fields", {})

    def test_rerun_reproduces_the_reviewed_plan(self):
        self.assertEqual(self.plan, author.read_json(author.OUTPUT))

    def test_light_shared_with_a_companion_gives_no_size_or_brightness(self):
        self.assertEqual(self.fill.light("hip-128"), "shared")
        for identifier, entry in self.plan["objects"].items():
            for field, item in entry["fields"].items():
                if item["source"] in ("Gaia DR4", "Gaia DR4 V", "Gaia DR4 model mass", "Mann relation") and field not in ("temperature_k", "metallicity_dex"):
                    self.assertEqual(self.fill.light(identifier), "own", (identifier, field))

    def test_withheld_brightness_stays_withheld(self):
        # Their reviews withheld absolute_mag: the measured V includes a companion.
        for identifier in ("cns5-4401", "cns5-1464", "cns5-5833"):
            self.assertNotIn("apparent_mag", self.fields(identifier))

    def test_doubtful_orbits_are_held_with_a_reason(self):
        reasons = {(entry["pair"], entry["source"]): entry["reason"] for entry in self.plan["withheldPairs"]}
        source = "SB9 velocities with an inclination"
        self.assertEqual(reasons["Omicron2 Cyg A", source], "no published velocity errors")
        self.assertEqual(reasons["62 UMa Aa", source], "visual and DR4 inclinations disagree")
        self.assertEqual(reasons["Subra A", source], "held by an earlier review")

    def test_calculated_masses_follow_the_minimum_masses_of_the_velocity_paper(self):
        # GJ 1182, Baroch et al. 2018: M sin^3 i = 0.1550 and 0.1031, seen at 79.9 degrees.
        self.assertAlmostEqual(self.fields("cns5-3515")["mass_solar"]["value"], .162)

    def test_an_orbit_without_a_tilt_error_gives_no_mass(self):
        # BD+11 2874: ORB6 has 34.6 degrees without an error; the paper's 36.5 degrees gives 15 percent less mass.
        pair = "cns5-3904", "orb6-15521+1052-a-b-b"
        orbit = {"orbit": "1", "eccentricity": "0.3459", "grade": None, "bibcode": "2020MNRAS.496.1355H"}
        matches = [item for _, primary, item in self.fill.data.pair_orbits(*pair) if primary]
        self.assertTrue(matches)
        self.assertIsNone(self.fill.spectroscopic_pair(*pair, "1521", orbit, (1016.2, 6.749, 6.78), (.061, .044), matches, {}))

if __name__ == "__main__":
    unittest.main()
