import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from catalog_sources.component_subtypes import apply_component_subtypes, unplaced_labels


def star(identifier, spectrum, subtypes, magnitude=None):
    return {"id": identifier, "name": identifier, "type": "star", "spectral_type": spectrum, "subtypes": subtypes,
            "apparent_mag": magnitude, "absolute_mag": None, "luminosity_solar": None}


class ComponentSubtypeTests(unittest.TestCase):
    def run_pass(self, row_labels, members, orbits, subsystems=None, sb9_days=None):
        """One split catalog row "row" (component Aa) and its system's members; returns pool, audit."""
        pool = {member["id"]: member for member in members}
        system = {"id": "sys", "name": "Sys", "components": [{"starId": member["id"], "label": member["id"]} for member in members],
                  **({"sb9Id": "9"} if sb9_days else {})}
        sources = [{"catalog_id": "test", "record": {**star("Aa", "B1V", row_labels), "subtypes": row_labels}}]
        audit = {"componentRecords": {identifier: {"membership": {"subsystem": subsystem}} for identifier, subsystem in (subsystems or {}).items()}}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "src/data").mkdir(parents=True)
            (root / "src/data/stellar-orbits.json").write_text(json.dumps({"systems": [{"orbits": orbits}]}))
            if sb9_days:
                (root / "catalog-work/star-systems/sb9-20240621").mkdir(parents=True)
                (root / "catalog-work/star-systems/sb9-20240621/Orbits.dta").write_text(f"9|1|{sb9_days}||0||0|0.1||0||13.9||||0||||||5.0|test|DAO|PUB|MJD\n")
            apply_component_subtypes(root, [system], pool, sources, {"Aa": {"simbadId": "* row"}}, audit)
        return pool, audit

    def orbit(self, years, primary, secondary, **extra):
        return {"id": "o", "catalog": "SB9", "periodYears": years, "primaryIds": [primary], "secondaryIds": [secondary], **extra}

    def test_pair_label_goes_to_both_stars_of_the_evidenced_pair_only(self):
        members = [star("Aa", "B1V", ["Main-sequence"]), star("Ab", "B3V", ["Main-sequence"]), star("B", "A0V", ["Main-sequence"])]
        pool, audit = self.run_pass(["Eclipsing binary", "Main-sequence"], members, [self.orbit(0.02, "Aa", "Ab")])
        self.assertIn("Eclipsing binary", pool["Aa"]["subtypes"])
        self.assertIn("Eclipsing binary", pool["Ab"]["subtypes"])
        self.assertNotIn("Eclipsing binary", pool["B"]["subtypes"])
        self.assertEqual(audit["componentRecords"]["Ab"]["sourceSubtypes"][0]["evidence"], "orbit o")

    def test_visual_orbit_of_the_sb9_pair_counts_as_spectroscopic_evidence(self):
        # 31 Cyg: ORB6's 10.04-yr Aa,Ab orbit outranks SB9's 10.36-yr elements of the same pair.
        members = [star("Aa", "B1V", []), star("Ab", None, [])]
        pool, _ = self.run_pass(["Spectroscopic binary"], members, [self.orbit(10.04, "Aa", "Ab", catalog="ORB6")], sb9_days=3783.3)
        self.assertIn("Spectroscopic binary", pool["Ab"]["subtypes"])
        # A short inner SB9 pair is not the visual pair (77 Cyg: 1.8 d against 26 yr).
        members = [star("Aa", "B1V", []), star("Ab", None, [])]
        pool, _ = self.run_pass(["Spectroscopic binary"], members, [self.orbit(26.5, "Aa", "Ab", catalog="ORB6")], sb9_days=1.8)
        self.assertNotIn("Spectroscopic binary", pool["Ab"]["subtypes"])

    def test_pair_label_without_evidence_stays_on_the_catalogued_star_and_is_listed(self):
        members = [star("Aa", "B1V", []), star("Ab", None, []), star("B", None, [])]
        pool, audit = self.run_pass(["Eclipsing binary"], members, [self.orbit(40, "Aa", "Ab", catalog="ORB6")])
        self.assertEqual(pool["Aa"]["subtypes"], ["Eclipsing binary"])
        self.assertEqual(pool["Ab"]["subtypes"], [])
        self.assertTrue(audit["subtypeReviewQueue"][0]["status"].startswith("assigned to the catalogued star"))

    def test_spectral_class_goes_to_the_one_fitting_component(self):
        members = [star("Aa", "K0III", ["Giant"], 5.0), star("Ab", "B2V", ["Main-sequence"], 5.5)]
        pool, _ = self.run_pass(["Beta Cephei variable"], members, [])
        self.assertIn("Beta Cephei variable", pool["Ab"]["subtypes"])
        self.assertNotIn("Beta Cephei variable", pool["Aa"]["subtypes"])

    def test_a_fitting_letter_without_the_required_stage_keeps_the_class_unassigned(self):
        # X Oph: the Mira is A (M0-8e, no luminosity class), not the K giant B.
        members = [star("Aa", "M0-8e", []), star("Ab", "K2:III", ["Giant"])]
        pool, audit = self.run_pass(["Mira variable"], members, [])
        self.assertEqual(pool["Ab"]["subtypes"], ["Giant"])
        self.assertEqual(audit["subtypeReviewQueue"][0]["status"], "unassigned; another member could be the source")

    def test_general_label_needs_a_dominant_component(self):
        dominant = [star("Aa", "B1V", [], 3.0), star("Ab", None, [], 5.5)]
        pool, _ = self.run_pass(["Variable star"], dominant, [])
        self.assertEqual(pool["Aa"]["subtypes"], ["Variable star"])
        comparable = [star("Aa", "B1V", [], 3.0), star("Ab", None, [], 4.0)]
        pool, audit = self.run_pass(["Variable star"], comparable, [])
        self.assertEqual(pool["Aa"]["subtypes"] + pool["Ab"]["subtypes"], [])
        self.assertEqual(audit["subtypeReviewQueue"][0]["status"], "unassigned; no component dominates the light")

    def test_only_an_orbit_between_two_stars_resolves_them(self):
        # HD 45088: the wide AB-C orbit holds Aa and Ab on one side, so the row still blends their light.
        inner = self.orbit(0.02, "Aa", "Ab")
        outer = {**self.orbit(287, "Aa", "B", catalog="ORB6"), "primaryIds": ["Aa", "Ab"], "axisDerivation": {"angularAxisArcsec": 3.6}}
        members = [star("Aa", "K2V", [], 7.3), star("Ab", None, [], 7.8), star("B", None, [], 7.9)]
        pool, audit = self.run_pass(["Spectroscopic binary", "Eruptive variable"], members, [inner, outer])
        self.assertEqual([member["subtypes"] for member in pool.values()], [["Spectroscopic binary"], ["Spectroscopic binary"], []])
        self.assertEqual([entry["label"] for entry in audit["subtypeReviewQueue"]], ["Eruptive variable"])
        # Its opposite sides are resolved: B, as bright as Aa, does not keep the label from Aa.
        members = [star("Aa", "K2V", [], 7.3), star("B", None, [], 7.9)]
        pool, _ = self.run_pass(["Eruptive variable"], members, [{**outer, "primaryIds": ["Aa"]}])
        self.assertEqual(pool["Aa"]["subtypes"], ["Eruptive variable"])

    def test_unseen_single_lined_secondary_does_not_block_dominance(self):
        members = [star("Aa", "B1V", [], None), star("Ab", None, [], None)]
        subsystems = {"Ab": ["w", "Aa", "Ab", "A", "S1", "10", "d", "1", "m", "0", "4.0", "B1V", "", "", "", "", "", "", ""]}
        pool, _ = self.run_pass(["Pulsating variable"], members, [], subsystems)
        self.assertEqual(pool["Aa"]["subtypes"], ["Pulsating variable"])

    def test_check_reports_a_label_that_reached_neither_a_component_nor_the_queue(self):
        record = star("Aa", "B1V", ["Be star"])
        pool = {"systems": [{"id": "sys", "components": [{"starId": "Aa"}, {"starId": "Ab"}]}],
                "stars": [{**star("Aa", "B1V", []), "catalog_sources": [{"catalog_id": "test", "record": record}]}, star("Ab", None, [])]}
        self.assertEqual(len(unplaced_labels(pool, [])), 1)
        self.assertEqual(unplaced_labels(pool, [{"sourceStarIds": ["Aa"], "label": "Be star"}]), [])


if __name__ == "__main__":
    unittest.main()
