"""Exercise the lookup CLI without contacting any catalog service."""
import io
import json
import runpy
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import Mock, call, patch

SCRIPT = Path(__file__).resolve().parents[1] / "lookup-star.py"
sys.path.insert(0, str(SCRIPT.parent))
from catalog_sources import lookup_report
from catalog_sources.lookup_apply import POOL, check_records

NAME = "UPM J0838-2843"


class LookupStarTests(unittest.TestCase):
    def setUp(self):
        self.main = runpy.run_path(str(SCRIPT))["main"]
        self.script = self.main.__globals__
        self.output = io.StringIO()
        self.get = Mock(side_effect=TimeoutError("timed out"))
        self.gaia = Mock(return_value=[])
        self.ambre = Mock(return_value=[])
        self.kervella = Mock(return_value=[])
        self.wds = Mock(return_value=[])

    def lookup(self, name=NAME, *args, **overrides):
        with patch.object(sys, "argv", [str(SCRIPT), name, *args]), redirect_stdout(self.output), redirect_stderr(self.output), \
                patch.dict(self.script, get=self.get, gaia=self.gaia, ambre=self.ambre, kervella=self.kervella, wds=self.wds, **overrides):
            self.main()
        return self.output.getvalue()

    def test_outage_uses_exact_local_entry_and_skips_simbad_jobs(self):
        output = self.lookup()
        self.assertIn("Using local catalog entry cns5-2134", output)
        self.assertIn("Currently in app", output)
        self.assertIn("Skipped JMDC", output)
        self.assertEqual(self.get.call_count, 4)
        for mirror in ("Harvard", "IDIA"):
            self.assertIn(f"{mirror} TAP timeout", output)
            self.assertIn(f"{mirror} Sesame timeout", output)
        self.wds.assert_called_once_with("cfa.harvard.edu", "08386-2843")
        self.assertEqual(self.gaia.call_count, 2)
        self.assertCountEqual([c.args[0] for c in self.gaia.call_args_list], ["gaiadr3", "gaiadr4"])
        self.assertAlmostEqual(self.ambre.call_args.args[0], 129.641, places=3)
        self.assertEqual(self.ambre.call_args.args, self.kervella.call_args.args[1:])

    def test_missing_motion_does_not_use_companion_or_invent_zeroes(self):
        records = [{"id": "other", "raw_astrometry": {"ra_deg": 80, "dec_deg": 5}},
                   {"id": "cns5-2134", "ra_deg": "0", "dec_deg": "-1", "parallax_mas": "2"}]
        output = self.lookup(shipped=Mock(return_value=records))
        self.assertIn("Skipping Gaia", output)
        self.gaia.assert_not_called()
        self.ambre.assert_called_once_with(0, -1)

    def test_missing_or_ambiguous_identity_stops_cleanly(self):
        with patch.object(Path, "read_text", return_value='{"objects":{"a":{"designations":["shared"]},"b":{"designations":["shared"]}}}'):
            for name, reason in [("unknown", "No local match"), ("shared", "Multiple local matches")]:
                with self.assertRaisesRegex(SystemExit, reason):
                    self.lookup(name)
        self.gaia.assert_not_called()
        self.ambre.assert_not_called()

    def test_empty_simbad_result_is_distinct_from_an_outage(self):
        self.get.side_effect = ["oid,ids\n"]
        with self.assertRaisesRegex(SystemExit, "SIMBAD does not know"):
            self.lookup()
        self.assertNotIn("unavailable", self.output.getvalue())

    def test_second_mirror_success_keeps_live_coordinates_and_simbad_jobs(self):
        self.get.side_effect = [TimeoutError(), "oid,ids,ra,dec,plx_value,pmra,pmdec\n123,Gaia DR3 5645479806157346688,1,2,3,4,5\n", "filter,flux\n", "teff,fe_h\n"]
        output = self.lookup(NAME, "--raw")
        self.assertIn("## SIMBAD photometry", output)
        self.assertIn("## SIMBAD spectroscopy", output)
        self.assertNotIn("unavailable", output)
        self.gaia.assert_has_calls([call("gaiadr3", 1, 2, 3, 4, 5), call("gaiadr4", 1, 2, 3, 4, 5)], any_order=True)

    def test_blended_binary_report_excludes_bright_neighbour_and_blocks_apply(self):
        self.gaia.return_value = [
            {"source_id": "999", "teff_gspspec": "7000", "mass_flame": "4"},
            {"source_id": "5645479806157346688", "teff_gspspec": "3313", "mh_gspspec": "-0.77",
             "parallax": "73.25", "ruwe": "2.12", "parallax_corrected": 73.3189}]
        with patch.object(lookup_report, "apply_review") as write:
            with self.assertRaisesRegex(SystemExit, "Nothing applied"):
                self.lookup(NAME, "--apply")
            write.assert_not_called()
        text = self.output.getvalue()
        for item in ("Currently in app", "Lookup results", "0.295 M☉ (model)", "0.2 M☉ (model)", "3,313 K",
                     "-0.77 dex [M/H]", "73.3189 mas", "Conflicts and cautions", "shared source", "RUWE", "Next steps"):
            self.assertIn(item, text)
        self.assertNotIn("7,000", text)
        self.assertNotIn("{'source_id'", text)

    def test_sesame_identity_uses_typed_coordinates_and_never_approves_shared_light(self):
        xml = """<Sesame><Target><Resolver name="Sca=Simbad (CfA)">
          <oid>123</oid><oname>UPM J0838-2843</oname><otype>**</otype>
          <alias>Gaia DR3 5645479806157346688</alias><alias>WDS J08386-2843AB</alias>
          <jradeg>129.64</jradeg><jdedeg>-28.724</jdedeg><plx><v>73.316</v></plx>
          <pm><pmRA>77.6</pmRA><pmDE>-145.5</pmDE></pm><Vel><v>18.05</v><e>1.16</e></Vel>
        </Resolver></Target></Sesame>"""
        self.get.side_effect = [TimeoutError(), TimeoutError(), xml]
        self.gaia.return_value = [{"source_id": "5645479806157346688", "radial_velocity": "22.27", "radial_velocity_error": "0.18"}]
        self.wds.return_value = [{"WDS": "08386-2843", "Disc": "TSN 147", "sep2": "0.00", "Obs1": "2019"}]
        self.kervella.return_value = [{"EDR3-Source": "5645479806157346688", "Mass": "0.35", "Radius": "0.36"},
                                      {"EDR3-Parent": "5645479806157346688", "EDR3-Source": "222", "Mass": "9.99"}]
        with patch.object(lookup_report, "apply_review") as write:
            with self.assertRaisesRegex(SystemExit, "Nothing applied"):
                self.lookup(NAME, "--apply")
            write.assert_not_called()
        self.assertEqual(self.get.call_count, 3)
        self.assertIn("/nph-sesame/-oxI/S?UPM%20J0838-2843", self.get.call_args.args[0])
        self.gaia.assert_any_call("gaiadr3", 129.64, -28.724, 73.316, 77.6, -145.5)
        self.wds.assert_called_once_with("cfa.harvard.edu", "08386-2843")
        output = self.output.getvalue()
        self.assertRegex(output, r"Harvard Sesame 1 row \(\d+\.\ds\)")
        for value in ("radial velocities differ", "18.05 km/s (Sesame)", "TSN 147", "0.35 M☉ (Kervella, shared)", "0.36 R☉"):
            self.assertIn(value, output)
        self.assertNotIn("9.99", output)
        self.assertNotIn("0.00″", output)

    def test_invalid_sesame_falls_back_to_local(self):
        self.get.side_effect = [TimeoutError(), TimeoutError(), "<bad", "<Sesame><Target/></Sesame>"]
        self.assertIn("Using local catalog entry", self.lookup())
        self.ambre.assert_called_once()

    def test_kervella_multiple_tables_without_or_with_reordered_distance(self):
        self.get.side_effect = None
        self.get.return_value = ("#Table one\nT\tEDR3-Source\tMass\tRadius\n \t \tMsun\tRsun\n-\t---\t-----\t----\n"
                                 "1\t 123\t 0.35\t 0.36\n\n#Table two\nEDR3-Source\t_r\tSep\n \tarcsec\tarcsec\n"
                                 "---\t---\t---\n456\t0.00\t 1.2\n\n"
                                 "GaiaEDR3\tsnrPMaH2EG3b\n \t \n---\t----\n123\t3.45\n")
        with patch.dict(self.script, get=self.get):
            rows = self.script["kervella"]("cfa.harvard.edu", 129, -28)
        self.assertEqual(self.get.call_args.kwargs["-out.add"], "_r")
        self.assertEqual([row["EDR3-Source"] for row in rows[:2]], ["123", "456"])
        self.assertEqual(rows[2]["snrPMaH2EG3b"], "3.45")
        self.assertEqual(rows[0]["Mass"], "0.35")
        self.assertEqual(rows[1]["Sep"], "1.2")

    def test_vizier_retries_malformed_responses_and_filters_exact_wds(self):
        self.get.side_effect = ["<html>busy</html>", "WDS\tDisc\n \t \n---\t---\n08386-2843\tTSN 147\n99999-9999\tOther\n"]
        with patch.dict(self.script, get=self.get):
            rows, attempts = self.script["fetch"](self.script["vizier_options"](self.script["wds"], "08386-2843"))
        self.assertEqual(rows, [{"WDS": "08386-2843", "Disc": "TSN 147"}])
        self.assertEqual(len(attempts), 2)
        self.assertIn("vizier.idia.ac.za", self.get.call_args.args[0])

    def test_vizier_no_match_is_not_an_outage(self):
        self.get.side_effect = ["#RESOURCE=\n#Name:\n#Title:\n"]
        with patch.dict(self.script, get=self.get):
            rows, attempts = self.script["fetch"](self.script["vizier_options"](self.script["wds"], "08386-2843"))
        self.assertEqual(rows, [])
        self.assertEqual(len(attempts), 1)
        self.assertIn("no match", attempts[0])

    def test_esa_outage_uses_exact_dr3_only(self):
        self.gaia.side_effect = TimeoutError()
        self.get.side_effect = [TimeoutError()] * 4 + ["Source\tPlx\tRUWE\n \tmas\t \n---\t---\t---\n"
                                                    "5645479806157346688\t73.316\t2.247\n999\t55.55\t1.1\n"]
        output = self.lookup()
        self.assertIn("73.316 mas (Gaia DR3 via VizieR)", output)
        self.assertNotIn("55.55", output)
        self.assertEqual(self.get.call_args.kwargs["Source"], "5645479806157346688")
        self.assertEqual(self.get.call_count, 5)

    def simulate_resolved(self, temperature="4400"):
        self.gaia.return_value = [{"source_id": "123", "ruwe": "1.02", "non_single_star": "0"}]
        def response(url, timeout, **query):
            if "FROM basic" in query["QUERY"]:
                return "oid,main_id,otype,ra,dec,plx_value,pmra,pmdec,ids\n55,Example 1 B,*,1,2,3,4,5,Gaia DR3 123\n"
            if "mesFe_h" in query["QUERY"]:
                return f"teff,fe_h,bibcode\n{temperature},-0.18,2020ApJ...900..123A\n"
            return "filter,flux,bibcode\n"
        self.get.side_effect = response
        return [{"system": "sample", "components": {"B": "example"}},
                {"id": "example", "name": "Example 1 B", "type": "star", "temperature_k": 4400}]

    def resolved(self, *args, temperature="4400"):
        original = Path.read_text
        def read(path, *args, **kwargs):
            if path.name == "object-designations.json":
                return json.dumps({"objects": {"example": {"simbadId": "Example 1 B", "designations": ["Gaia DR3 123"]}}})
            return original(path, *args, **kwargs)
        with patch.object(Path, "read_text", read):
            return self.lookup("Example 1 B", *args, shipped=Mock(return_value=self.simulate_resolved(temperature)))

    def test_preview_and_apply_only_fill_cited_blank(self):
        with patch.object(lookup_report, "apply_review", return_value="test.log") as write:
            preview = self.resolved()
            write.assert_not_called()
            self.assertIn("--apply", preview)
            self.assertIn("Read-only", preview)
            result = self.resolved("--apply")
            write.assert_called_once()
            _, target, entry, evidence = write.call_args.args
            self.assertEqual(target, "example")
            self.assertEqual(set(entry["fields"]), {"metallicity_dex"})
            self.assertEqual(entry["fields"]["metallicity_dex"]["quantity"], "[Fe/H]")
            self.assertEqual(entry["fields"]["metallicity_dex"]["value"], -.18)
            self.assertEqual(evidence["gaiaDR3"]["source_id"], "123")
            self.assertIn("Applied to example", result)

    def test_an_existing_temperature_conflict_blocks_other_additions(self):
        with patch.object(lookup_report, "apply_review") as write:
            with self.assertRaisesRegex(SystemExit, "Nothing applied"):
                self.resolved("--apply", temperature="6500")
            write.assert_not_called()
            self.assertIn("Temperatures differ", self.output.getvalue())

    def test_only_the_target_can_gain_a_field_and_retained_records_are_protected(self):
        with tempfile.TemporaryDirectory() as directory:
            root, stage = Path(directory), Path(directory) / "stage"
            for base in (root, stage):
                (base / POOL).parent.mkdir(parents=True)
            data = {"stars": [{"id": "a", "catalog_sources": [{"uncertainty": .03}]}, {"id": "b"}]}
            (root / POOL).write_text(json.dumps(data))
            data["stars"][0]["temperature_k"] = 4400
            (stage / POOL).write_text(json.dumps(data))
            fields = {"temperature_k": {"value": 4400}}
            check_records(root, stage, "a", fields)
            data["stars"][0]["catalog_sources"] = []
            (stage / POOL).write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError, "catalog_sources"):
                check_records(root, stage, "a", fields)
            data["stars"][1]["mass_solar"] = 1
            (stage / POOL).write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError, "another component"):
                check_records(root, stage, "a", fields)
