"""Focused checks for cross-catalog physical enrichment."""

import csv
import importlib.util
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from unittest import mock

from catalog_sources import enrichment
from catalog_sources.enrichment import FIELDS, _age_candidate, corrected_excess, derive_physical, enrich_from_frozen, estimate_temperature, flame_withheld, select_spectroscopy


def empty_row(**values):
    return {"id": "unmatched", "type": "star", "spectral_type": "", "notes": "",
            "x_pc": "1", "y_pc": "0", "z_pc": "0", **dict.fromkeys(FIELDS, ""), **values}


class EnrichmentTests(unittest.TestCase):
    def test_flame_mass_and_age_need_near_solar_gaia_metallicity(self):
        self.assertEqual(flame_withheld(None, gaia_metallicity=-0.3), set())
        self.assertEqual(flame_withheld(None, gaia_metallicity=-0.31), {"mass_solar", "age_gyr"})
        self.assertEqual(flame_withheld(None, metallicity=0.1, gaia_metallicity=0.45), {"mass_solar", "age_gyr"})
        self.assertEqual(flame_withheld(5000, 5200, gaia_metallicity=-0.6), {"radius_solar", "mass_solar", "age_gyr"})

    def test_zeta_sco_review_precedes_reddened_sed_and_derived_radius(self):
        spec = importlib.util.spec_from_file_location("landmark_author", Path(__file__).resolve().parents[1] / "author-landmark-stars.py")
        author = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(author)
        with author.WESTERN_SOURCE.joinpath("simbad.csv").open() as handle:
            source = next(item for item in csv.DictReader(handle) if item["main_id"] == "* zet01 Sco")
        row = empty_row(id="hip-82671", name="Zeta1 Sco", spectral_type="B1.5Ia+")
        provenance = author.enrich_physical(row, source, author.reviewed_distance(source)[1][0])
        self.assertEqual(row["temperature_k"], "17200")
        self.assertEqual(float(row["radius_solar"]), 103)
        self.assertAlmostEqual(float(row["luminosity_solar"]), 10 ** 5.93, places=3)
        for field in ("temperature_k", "luminosity_solar", "radius_solar"):
            self.assertEqual(provenance["adoptedPhysicalFields"][field], "shared:2012A&A...541A.145C")
            observation = next(item for item in provenance["physicalObservations"] if item["field"] == field)
            self.assertEqual(observation["reference"], "2012A&A...541A.145C")
            self.assertEqual(observation["status"], "model-derived")
        temperature = next(item for item in provenance["physicalObservations"] if item["field"] == "temperature_k")
        self.assertEqual(temperature["uncertainty"], 500)
        self.assertIn("zero-reddening", row["notes"])
        self.assertEqual(enrich_from_frozen(empty_row(), "* zet02 Sco", reviewed_only=True), {})

    def test_betelgeuse_review_preserves_other_fields_and_current_mass_range(self):
        row = empty_row(id="bright-betelgeuse", temperature_k="3659", luminosity_solar="73524.200",
                        radius_solar="674.7501", metallicity_dex="-0.111",
                        notes="Curated star. No component-resolved age was adopted from the reviewed sources.")
        before = dict(row)
        adopted = enrich_from_frozen(row, "* alf Ori", ["HIP 27989", "HD 39801"])
        self.assertEqual(set(adopted), {"mass_solar", "age_gyr"})
        self.assertEqual(float(row["mass_solar"]), 17.75)
        self.assertEqual(float(row["age_gyr"]) * 1000, 9.25)
        for field in ("temperature_k", "luminosity_solar", "radius_solar", "metallicity_dex"):
            self.assertEqual(row[field], before[field])
        for item in adopted.values():
            self.assertEqual(item["status"], "model-derived")
            self.assertIn("not a 1-sigma", item["caveat"])
        mass, age = adopted["mass_solar"], adopted["age_gyr"]
        self.assertEqual(mass["reference"], "2020ApJ...902...63J")
        self.assertEqual(age["reference"], "2026A&A...711L..12M")
        self.assertEqual(mass["quantity"], "present-day stellar mass")
        self.assertEqual(mass["value"] - mass["uncertainty"]["lower"], 16.5)
        self.assertEqual(mass["value"] + mass["uncertainty"]["upper"], 19)
        self.assertAlmostEqual(age["value"] - age["uncertainty"]["lower"], .008)
        self.assertAlmostEqual(age["value"] + age["uncertainty"]["upper"], .0105)
        self.assertNotIn("No component-resolved age", row["notes"])
        self.assertEqual(enrich_from_frozen(row, "* alf Ori"), {})
        self.assertEqual(enrich_from_frozen(empty_row(), "* alf Ori B"), {})

    def test_gj65_reviews_keep_components_and_field_sources_distinct(self):
        for component, temperature, mass, radius, luminosity in (
            ("A", 2784, .122, .165, .00147),
            ("B", 2728, .116, .159, .00125),
        ):
            with self.subTest(component=component):
                row = empty_row()
                adopted = enrich_from_frozen(row, f"G 272-61{component}")
                for field, value in (("temperature_k", temperature), ("mass_solar", mass),
                                     ("radius_solar", radius), ("luminosity_solar", luminosity)):
                    self.assertEqual(float(row[field]), value)
                    self.assertEqual(adopted[field]["component"], component)
                self.assertEqual(adopted["radius_solar"]["reference"], "2016A&A...593A.127K")
                self.assertEqual(adopted["radius_solar"]["uncertainty"], .006)
                self.assertEqual(adopted["luminosity_solar"]["reference"], "2018ApJ...860...15M")
                self.assertEqual(adopted["luminosity_solar"]["sourceUrl"], "https://arxiv.org/abs/1711.09434")
                self.assertEqual(adopted["mass_solar"]["reference"], "2024A&A...685L...9G")
                self.assertEqual(adopted["temperature_k"]["status"], "derived")
                self.assertEqual(row["metallicity_dex"], "-0.12" if component == "B" else "-0.03")
                self.assertEqual(adopted["metallicity_dex"]["reference"], "2016A&A...593A.127K")
                self.assertEqual(adopted["metallicity_dex"]["uncertainty"], .2)
                if component == "B":
                    self.assertIn("combined A+B spectrum", adopted["metallicity_dex"]["caveat"])
                    self.assertIn("2023ApJS..266...41P", adopted["metallicity_dex"]["caveat"])
                self.assertEqual(row["age_gyr"], "")
                self.assertEqual(enrich_from_frozen(row, f"G 272-61{component}"), {})
        self.assertEqual(enrich_from_frozen(empty_row(), "GJ 65"), {})

    def test_rho_per_fills_missing_fields_with_source_inputs_and_preserves_spectroscopy(self):
        row = empty_row(id="hip-14354", spectral_type="M4+IIIa", temperature_k="3619", metallicity_dex="-0.4384")
        adopted = enrich_from_frozen(row, "* rho Per", ["HIP 14354", "HD 19058"])
        self.assertEqual(set(adopted), {"mass_solar", "luminosity_solar", "radius_solar"})
        self.assertEqual(row["temperature_k"], "3619")
        self.assertEqual(row["metallicity_dex"], "-0.4384")
        self.assertEqual(row["age_gyr"], "")
        self.assertEqual(float(row["mass_solar"]), 1.9)
        self.assertEqual(adopted["mass_solar"]["uncertainty"], .7)
        self.assertEqual(adopted["mass_solar"]["status"], "derived")
        self.assertAlmostEqual(float(row["luminosity_solar"]), 10 ** 3.43, places=6)
        error = adopted["luminosity_solar"]["uncertainty"]
        self.assertAlmostEqual(error["lower"], 10 ** 3.43 - 10 ** 3.40, places=5)
        self.assertAlmostEqual(error["upper"], 10 ** 3.46 - 10 ** 3.43, places=5)
        self.assertEqual(float(row["radius_solar"]), 143)
        self.assertEqual(adopted["radius_solar"]["inputs"]["temperature_k"], 3479)
        self.assertIn("Rho Persei (Gorgonea Tertia)", row["notes"])
        self.assertNotIn("Mu Cas", row["notes"])
        self.assertEqual(enrich_from_frozen(row, "* rho Per"), {})

    def test_mu_cas_uses_reviewed_primary_parameters_and_retains_caveats(self):
        row = empty_row(id="cns5-0317", spectral_type="G5Vb")
        adopted = enrich_from_frozen(row, "* mu. Cas")
        self.assertEqual(set(adopted), set(FIELDS))
        self.assertEqual(float(row["mass_solar"]), .7440)
        self.assertEqual(adopted["mass_solar"]["component"], "A")
        self.assertEqual(adopted["mass_solar"]["uncertainty"], .0122)
        self.assertEqual(adopted["age_gyr"]["status"], "model-derived")
        self.assertIn("angular diameter", row["notes"])
        # An exact companion ID never inherits the system/primary override.
        companion = empty_row()
        self.assertEqual(enrich_from_frozen(companion, "* mu. Cas B"), {})

    def test_spectroscopic_conflicts_and_sentinels_are_withheld(self):
        def observation(value, year):
            return {"fe_h": str(value), "bibcode": f"{year}A&A...123..456A", "mespos": "1"}
        self.assertIsNone(select_spectroscopy([observation(-9.99, 2024)], "fe_h"))
        self.assertIsNone(select_spectroscopy([observation(-1, 2020), observation(0, 2024)], "fe_h"))
        values = [observation(-.1, 2010), observation(-.12, 2015), observation(-.09, 2020), observation(1, 2025)]
        self.assertEqual(select_spectroscopy(values, "fe_h")["bibcode"][:4], "2020")

    def test_solutions_contradicting_a_dwarf_spectral_type_are_withheld(self):
        def observation(teff, fe_h, bibcode):
            return {"teff": str(teff), "fe_h": str(fe_h), "bibcode": bibcode, "mespos": "1"}
        # WOH G 618: APOGEE Net returned a G-star solution for an M6 dwarf.
        apogee_net = observation(5623, -.267, "2022AJ....163..152S")
        self.assertEqual(select_spectroscopy([apogee_net], "teff"), apogee_net)
        self.assertIsNone(select_spectroscopy([apogee_net], "teff", "M6.0"))
        self.assertIsNone(select_spectroscopy([apogee_net], "fe_h", "M6.0"))
        survey = [observation(4297, -.1, "2020AJ....160...83S"), observation(4297, -.1, "2013AJ....146..134K")]
        self.assertEqual(select_spectroscopy([*survey, observation(2936, "", "2018MNRAS.475.1960F")], "teff", "M4.0Ve")["teff"], "2936")
        # Three agreeing papers indicate a wrong spectral type instead; giants are not checked.
        agreeing = [observation(3535, -.39, "2019ApJ...878..134K"), observation(3538, 0, "2024A&A...683A.125P"), observation(3461, "", "2014MNRAS.443.2561G")]
        self.assertEqual(select_spectroscopy(agreeing, "teff", "M6V")["teff"], "3538")
        self.assertEqual(select_spectroscopy([apogee_net], "teff", "M6III"), apogee_net)

    def test_failed_rave_solutions_are_withheld(self):
        def rave(teff, log_g):
            return {"teff": str(teff), "log_g": str(log_g), "fe_h": "", "bibcode": "2020AJ....160...83S", "mespos": "1"}
        # HD 171961 (B8III) at the 8000 K node; an M dwarf at 3200 K and log g 1.0.
        self.assertIsNone(select_spectroscopy([rave(8000, 4.5)], "teff", "B8III"))
        self.assertIsNone(select_spectroscopy([rave(3200, 1.0), {**rave(3200, 1.0), "bibcode": "2013AJ....146..134K"}], "log_g", "K2III"))
        self.assertEqual(select_spectroscopy([rave(4297, 4.62)], "teff", "K5V")["teff"], "4297")
        # L 645-73 (M3.5V): its off-node fit runs 450 K hot; untyped stars are mostly such M dwarfs.
        self.assertIsNone(select_spectroscopy([rave(3720, 4.681)], "teff", "M3.5V"))
        self.assertIsNone(select_spectroscopy([rave(3720, 4.681)], "teff"))
        self.assertEqual(select_spectroscopy([rave(3617, 0.696)], "teff", "M3III")["teff"], "3617")
        # HD 20144 (B8V): an off-node fit far below its grid-limited range.
        self.assertIsNone(select_spectroscopy([rave(9698, 3.656)], "teff", "B8V"))

    def test_unknown_identity_does_not_match_a_nearby_star(self):
        row = empty_row(name="Procyon", ra_deg="114.825497908", dec_deg="5.224987557")
        self.assertEqual(enrich_from_frozen(row), {})
        self.assertFalse(any(row[field] for field in FIELDS))

    def test_unresolved_procyon_does_not_receive_single_star_model_mass(self):
        row = empty_row()
        adopted = enrich_from_frozen(row, "* alf CMi")
        self.assertEqual(row["mass_solar"], "")
        self.assertEqual(row["radius_solar"], "")
        self.assertEqual(adopted["metallicity_dex"]["reference"], "2002ApJ...567..544A")

    def test_existing_component_fields_are_preserved(self):
        row = empty_row(id="10pc-0031", temperature_k="6591", mass_solar="1.478", radius_solar="2.019", luminosity_solar="6.9")
        before = dict(row)
        enrich_from_frozen(row)
        for field in ("temperature_k", "mass_solar", "radius_solar", "luminosity_solar"):
            self.assertEqual(row[field], before[field])

    def test_published_diameter_precedes_evolutionary_model_radius(self):
        row = empty_row(temperature_k="7760")
        adopted = enrich_from_frozen(row, "* alf Aql")
        self.assertAlmostEqual(float(row["radius_solar"]), 2530000 / 1391400)
        self.assertEqual(adopted["radius_solar"]["reference"], "2018AJ....155...30B")

    def test_derived_luminosity_retains_small_nonzero_values_and_inputs(self):
        row = empty_row(type="white_dwarf", temperature_k="7740", radius_solar="0.01232")
        adopted = derive_physical(row)["luminosity_solar"]
        self.assertGreater(float(row["luminosity_solar"]), 0)
        self.assertEqual(adopted["status"], "derived")
        self.assertEqual(adopted["inputs"], {"temperature_k": 7740, "radius_solar": .01232})
        self.assertEqual(derive_physical(row), {})

    def test_class_temperatures_require_an_unambiguous_dwarf_subtype(self):
        for spectrum in ("F5IV-V", "M3III", "M?", "sdM3", "L5pec", "T9:", "G2V+M3V"):
            row = empty_row(spectral_type=spectrum)
            self.assertEqual(estimate_temperature(row), {})
        row = empty_row(spectral_type="M3.2V")
        adopted = estimate_temperature(row)["temperature_k"]
        self.assertEqual(row["temperature_k"], "3366")
        self.assertEqual(adopted["status"], "estimated")
        self.assertIn("not an object-specific measurement", row["notes"])

    def test_brown_dwarf_estimates_are_not_applied_to_white_dwarfs(self):
        brown = empty_row(type="brown_dwarf", spectral_type="T8")
        self.assertEqual(estimate_temperature(brown)["temperature_k"]["value"], 680)
        white = empty_row(type="white_dwarf", spectral_type="DA2")
        self.assertEqual(estimate_temperature(white), {})


    def test_gaia_visual_magnitude_needs_validated_colour_and_unblended_photometry(self):
        def gaia(colour, excess, duplicated="false"):
            return {"1": {"phot_g_mean_mag": "10.0", "bp_rp": str(colour), "phot_bp_rp_excess_factor": str(excess), "duplicated_source": duplicated}}
        nominal = lambda colour: 1.162004 + 0.011464 * colour + 0.049255 * colour ** 2 - 0.005879 * colour ** 3
        self.assertAlmostEqual(corrected_excess(1.0, nominal(1.0)), 0)
        with mock.patch.object(enrichment, "supplement_index", return_value=(gaia(0.82, nominal(0.82)), {}, {})):
            value, detail = enrichment.gaia_visual_magnitude("1")
            # Sun-like colour: V lies about 0.15 mag fainter than G.
            self.assertAlmostEqual(value, 10.1525, places=3)
            self.assertEqual(detail["reference"], "2021A&A...649A...3R")
        for rows in (gaia(3.2, nominal(3.2)), gaia(1.0, nominal(1.0) + 0.06), gaia(1.0, nominal(1.0), "true")):
            with mock.patch.object(enrichment, "supplement_index", return_value=(rows, {}, {})):
                self.assertIsNone(enrichment.gaia_visual_magnitude("1"))

    def test_gsp_spec_metallicity_needs_best_flags_and_validated_temperature(self):
        row = {"mh_gspspec": "-0.2", "logg_gspspec": "4.5", "teff_gspspec": "5500", "mh_gspspec_lower": "-0.25", "mh_gspspec_upper": "-0.15",
               "flags_gspspec": "0" * 13 + "9" * 28}
        with mock.patch.object(enrichment, "supplement_index", return_value=({"1": row}, {}, {})):
            result = enrichment.gsp_spec_metallicity("1")
            self.assertAlmostEqual(result["value"], -0.2 + 0.274 - 0.1373 * 4.5 - 0.0050 * 4.5 ** 2 + 0.0048 * 4.5 ** 3)
            self.assertAlmostEqual(result["uncertainty"], 0.05)
        for change in ({"flags_gspspec": "0" * 12 + "1" + "9" * 28}, {"teff_gspspec": "7100"}, {"teff_gspspec": "3900"}):
            with mock.patch.object(enrichment, "supplement_index", return_value=({"1": {**row, **change}}, {}, {})):
                self.assertIsNone(enrichment.gsp_spec_metallicity("1"))

    def test_isochrone_ages_need_a_tight_posterior(self):
        self.assertAlmostEqual(_age_candidate("1866", "1403", "2380", 1e-3, "ref", "HIP 1", "m")["value"], 1.866)
        self.assertIsNone(_age_candidate("556", "335", "1122", 1e-3, "ref", "HIP 1", "m"))
        self.assertIsNotNone(_age_candidate("2.0", "1.5", "2.5", 1, "ref", "HIP 1", "m"))
        self.assertIsNone(_age_candidate("2.0", "1.3", "2.6", 1, "ref", "HIP 1", "m"))

if __name__ == "__main__":
    unittest.main()
