import importlib.util
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location("author_stellar_masses", ROOT / "scripts/author-stellar-masses.py")
author = importlib.util.module_from_spec(spec)
spec.loader.exec_module(author)
METHODS = json.loads(author.METHODS.read_text())
MATCHES = {match: key for key, source in METHODS["modelSources"].items() for match in source["matches"]}


class StellarMassTests(unittest.TestCase):
    def classify(self, *evidence, mass=1.5):
        return author.classify("test-star", mass, evidence, METHODS, MATCHES)

    def test_source_decides_between_model_and_measurement(self):
        self.assertEqual(self.classify((1.5, "model-derived", "1999A&A...352..555A")), ("allende-prieto-1999", None))
        self.assertEqual(self.classify((1.5, "dynamical", "2020MNRAS.492.2709P")), (None, None))
        self.assertEqual(self.classify((.3, "empirical-relation", "2019ApJ...871...63M"), mass=.3), (None, None))

    def test_uncertain_masses_are_reported_rather_than_guessed(self):
        self.assertIsNotNone(self.classify()[1])
        self.assertIsNotNone(self.classify((1.5, "model-derived", "2030ApJ...999..999X"))[1])
        self.assertIsNotNone(self.classify((1.5, "model-derived", "1999A&A...352..555A"), (1.5, "dynamical", "2020MNRAS.492.2709P"))[1])
        # An observation of another value says nothing about the shipped one.
        self.assertIsNotNone(self.classify((1.6, "dynamical", "2020MNRAS.492.2709P"))[1])

    def test_withheld_and_superseded_branches_are_not_evidence(self):
        node = {"withheldSourceValues": {"mass_solar": {"value": 1.5, "status": "model-derived", "reference": "x"}},
                "physicalObservations": {"mass_solar": {"value": 1.5, "status": "dynamical", "reference": "y"}}}
        self.assertEqual(list(author.observations(node)), [(1.5, "dynamical", "y")])


class MassCandidateTests(unittest.TestCase):
    GIANT = {"type": "star", "spectral_type": "K0III", "temperature_k": 4800, "luminosity_solar": 60, "distance_pc": 100, "subtypes": []}
    SEISMIC = {"numax": "40", "e_numax": "2", "Teff": "4800", "e_Teff": "90", "Rstar": "10.5", "e_Rstar": "0.4", "Dist": "0.1", "RUWE": "1.0", "Flag": "1"}
    FLAME = {"mass_flame_spec": "1.4", "mass_flame_spec_lower": "1.3", "mass_flame_spec_upper": "1.5", "flags_flame_spec": "0010", "teff_gspspec": "4790", "lum_flame_spec": "61",
             "mass_flame": "2.2", "mass_flame_lower": "2", "mass_flame_upper": "2.4", "flags_flame": "0010", "teff_gspphot": "4790", "lum_flame": "61"}

    def select(self, star=None, seismic=None, flame=None, **tables):
        empty = {name: {} for name in json.loads((author.FROZEN / "source-manifest.json").read_text())["sources"]}
        found = {**empty, **tables, "hon-2021": {"1": {**self.SEISMIC, **seismic}} if seismic is not None else {},
                 "gaia-dr4": {"1": {**self.FLAME, **flame}} if flame is not None else {}}
        return author.mass_candidates.select({**self.GIANT, **(star or {})}, {"TIC 1", "Gaia DR3 1", "HIP 1", "HD 1"}, found)

    def test_giants_prefer_seismic_then_spectroscopic_masses(self):
        source, mass, uncertainty = self.select(seismic={}, flame={})
        self.assertEqual(source, "hon-2021")
        self.assertAlmostEqual(mass, 1.301, 3)
        self.assertAlmostEqual(uncertainty, .119, 3)
        self.assertEqual(self.select(flame={})[:2], ("gaia-dr4-spectroscopic", 1.4))
        # Photometric masses of giants are biased and never used.
        self.assertIsInstance(self.select(flame={"mass_flame_spec": ""}), str)

    def test_quality_limits_withhold_a_mass(self):
        for seismic in ({"RUWE": "1.9"}, {"Flag": "0"}, {"Dist": "0.13"}, {"e_Rstar": "2"}):
            self.assertIsInstance(self.select(seismic=seismic), str, seismic)
        for flame in ({"flags_flame_spec": "0110"}, {"teff_gspspec": "5200"}, {"lum_flame_spec": "90"}):
            self.assertIsInstance(self.select(flame=flame), str, flame)
        self.assertEqual(self.select({"subtypes": ["Spectroscopic binary"]}, seismic={}), "unresolved binary")

    def test_disagreeing_models_are_withheld(self):
        star = {"spectral_type": "A5V", "temperature_k": 4790, "luminosity_solar": 61}
        david = lambda mass: {"1": {"Mmed": mass, "M68lo": "1.5", "M68up": "1.7", "M68t": "68"}}
        self.assertEqual(self.select(star, flame={}, **{"david-2015": david("2.0")})[:2], ("gaia-dr4-photometric", 2.2))
        self.assertEqual(self.select(star, flame={}, **{"david-2015": david("1.2")}), "sources disagree by over 35 percent")


if __name__ == "__main__":
    unittest.main()
