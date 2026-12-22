import sys
import copy
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from catalog_sources import preservation


class CatalogPreservationTests(unittest.TestCase):
    def test_reports_lost_values_including_zero_and_negative_values(self):
        old = {"mass_solar": 7.7, "absolute_mag": -2.13, "metallicity_dex": 0,
               "radius_solar": None}
        self.assertEqual(preservation.lost_fields(old, {}),
                         ["mass_solar", "absolute_mag", "metallicity_dex"])

    def test_retained_source_scope_prevents_loss_without_assigning_to_component(self):
        source = {"luminosity_solar": 1609.358708, "radius_solar": 5.76435}
        component = {"luminosity_solar": None, "radius_solar": None}
        self.assertEqual(preservation.lost_fields(source, component, [source]), [])
        self.assertIsNone(component["luminosity_solar"])

    def test_checks_nested_uncertainties_and_classification_labels(self):
        old = {"raw_astrometry": {"parallax_mas": 9, "parallax_error_mas": 0.13},
               "subtypes": ["Variable star", "Main-sequence"]}
        new = {"raw_astrometry": {"parallax_mas": 9, "parallax_error_mas": None},
               "subtypes": ["Main-sequence"]}
        self.assertEqual(preservation.lost_fields(old, new),
                         ["raw_astrometry.parallax_error_mas", "subtypes"])
        self.assertEqual(preservation.lost_fields(old, new, [old]), [])

    def test_blocks_regeneration_that_drops_records_or_individual_fields(self):
        old = {"stars": [{"id": "a", "mass_solar": 7.7}, {"id": "b", "mass_solar": 1.1}]}
        new = {"stars": [{"id": "a", "mass_solar": None}]}
        self.assertEqual(preservation.pool_losses(old, new, []),
                         ["a: mass_solar", "b: missing component record"])

    def test_previous_source_errors_cannot_disappear_during_regeneration(self):
        star = {"id": "a", "catalog_sources": [{"catalog_id": "western", "record": {
            "id": "a", "raw_astrometry": {"parallax_mas": 9, "parallax_error_mas": 0.13}}}]}
        new = {"id": "a", "catalog_sources": [{"catalog_id": "western", "record": {
            "id": "a", "raw_astrometry": {"parallax_mas": 9, "parallax_error_mas": None}}}]}
        self.assertEqual(preservation.pool_losses({"stars": [star]}, {"stars": [new]}, []),
                         ["a: catalog_sources.western.raw_astrometry.parallax_error_mas"])

    def test_retained_source_retirement_must_state_exact_source_values(self):
        source = lambda labels: {"id": "a", "catalog_sources": [{"catalog_id": "nearest", "record": {"id": "a", "subtypes": labels}}]}
        old, new = source(["Carbon star", "Low-mass star"]), source(["Low-mass star"])
        entry = {"path": "src/data/stellar-companions.json", "id": "a", "field": "catalog_sources.nearest.subtypes",
                 "expectedPrevious": ["Carbon star", "Low-mass star"], "expectedCurrent": ["Low-mass star"], "reason": "reviewed"}
        self.assertEqual(preservation.pool_losses({"stars": [old]}, {"stars": [new]}, [entry]), [])
        vague = {**entry, "expectedPrevious": None, "expectedCurrent": None}
        self.assertEqual(preservation.pool_losses({"stars": [old]}, {"stars": [new]}, [vague]),
                         ["a: catalog_sources.nearest.subtypes"])

    def test_nested_retained_source_retirement_must_state_the_exact_value(self):
        source = lambda observations: {"id": "a", "catalog_sources": [{"catalog_id": "before", "record": {"id": "a", "stellar_observations": observations}}]}
        old, new = source({"mass_model": {"value_solar": 0.792}}), source({})
        field = "catalog_sources.before.stellar_observations.mass_model.value_solar"
        entry = {"path": "src/data/stellar-companions.json", "id": "a", "field": field,
                 "expectedPrevious": 0.792, "expectedCurrent": None, "reason": "reviewed"}
        self.assertEqual(preservation.pool_losses({"stars": [old]}, {"stars": [new]}, [entry]), [])
        for wrong in (None, 0.8):
            self.assertEqual(preservation.pool_losses({"stars": [old]}, {"stars": [new]}, [{**entry, "expectedPrevious": wrong}]), [f"a: {field}"])

    def test_withheld_source_value_must_match_and_state_a_reason(self):
        source = lambda mass: {"id": "a", "catalog_sources": [{"catalog_id": "naked", "record": {"id": "a", "mass_solar": mass}}]}
        old, new = source("2.3928595"), source("")
        kept = {"naked": {"a": {"mass_solar": {"value": 2.3928595, "reason": "superseded temperature"}}}}
        self.assertEqual(preservation.pool_losses({"stars": [old]}, {"stars": [new]}, [], kept), [])
        for withheld in ({"naked": {"a": {"mass_solar": {"value": 2.4, "reason": "superseded temperature"}}}},
                         {"naked": {"a": {"mass_solar": {"value": 2.3928595}}}}):
            self.assertEqual(preservation.pool_losses({"stars": [old]}, {"stars": [new]}, [], withheld),
                             ["a: catalog_sources.naked.mass_solar"])

    def test_membership_removal_requires_exact_complete_archive_and_evidence(self):
        path = "src/data/catalogs/nearest-1000/stars.csv"
        old = {"id": "cns5-3707", "parallax_mas": "174.03640225187837", "parallax_error_mas": "1.8315082"}
        retirements = [{"path": path, "id": old["id"], "reason": "Background object", "reviewPath": "review.json"}]
        item = {"id": old["id"], "status": "excluded-background-object", "reason": "Spectroscopic follow-up",
                "references": [{"url": "https://arxiv.org/pdf/2312.03639"}],
                "previousCatalogRecords": [{"path": path, "record": old.copy()}]}
        check = lambda record, review: preservation.reviewed_record_removal(path, record, retirements, lambda _: {"objects": [review]})
        self.assertTrue(check(old, item))
        self.assertFalse(check({**old, "parallax_error_mas": "2.0"}, item))
        self.assertFalse(check({**old, "id": "other"}, item))
        for field, empty in [("references", []), ("reason", ""), ("status", "candidate"), ("previousCatalogRecords", [])]:
            with self.subTest(field=field):
                changed = copy.deepcopy(item)
                changed[field] = empty
                self.assertFalse(check(old, changed))


if __name__ == "__main__":
    unittest.main()
