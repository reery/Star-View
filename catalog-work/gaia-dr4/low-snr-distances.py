"""Gaia DR4 parallaxes for naked-eye and Western constellation stars whose distance rests on a parallax with S/N below 5.

The second DR4 adoption (decided 2026-12-04). It applies the identity and quality rules of the pilot (pilot.py,
approved 2026-12-03) to every such star with an exact Gaia DR3 ID, and adopts each clean DR4 parallax: RUWE < 1.4 or
NSS significance >= 5, not unreliable_astrometry, astrometry of its own source, S/N >= 5 after the tentative bias
correction, and more precise than the current value. Stars with a reviewed distance (literature, co-moving group,
cluster) are not candidates.

  python3 catalog-work/gaia-dr4/low-snr-distances.py --fetch   select the candidates, query ESA and freeze the rows
  python3 catalog-work/gaia-dr4/low-snr-distances.py           write the report and adopted-parallaxes-20261204.json from the frozen rows
"""

import argparse
import csv
import io
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import pilot  # noqa: E402

CANDIDATES = HERE / "low-snr-candidates-20261204.json"
NEIGHBOURHOOD = HERE / "low-snr-dr3-neighbourhood-20261204"
DR3 = HERE / "low-snr-gaia-dr3-20261204"
DR4 = HERE / "low-snr-gaia-dr4-20261204"
NSS = HERE / "low-snr-gaia-dr4-nss-20261204"
REPORT = HERE / "low-snr-20261204.json"
ADOPTED = HERE / "adopted-parallaxes-20261204.json"
HIPPARCOS = ROOT / "catalog-work/naked-eye-stars/hipparcos.csv"
CATALOGS = ("naked-eye-stars", "western-constellation-stars")
# Distances that rest on the star's own low-S/N parallax; reviewed distances are left alone.
OWN_PARALLAX = re.compile(r"(Bailer-Jones EDR3|inverse SIMBAD|inverse Hipparcos 2007)")
MINIMUM_SNR = 5


def freeze(stem, query, text, note):
    stem.with_suffix(".adql").write_text(f"-- {note} Retrieved 2026-12-04 from {pilot.GAIA_TAP}, CSV.\n{query}\n")
    stem.with_suffix(".csv").write_text(text)


def candidates():
    identities = json.loads((ROOT / "src/data/object-designations.json").read_text())["objects"]
    selected = {}
    for catalog in CATALOGS:
        provenance = json.loads((ROOT / f"src/data/catalogs/{catalog}/provenance.json").read_text())["objects"]
        for row in csv.DictReader((ROOT / f"src/data/catalogs/{catalog}/stars.csv").open()):
            if row["id"] in selected or not row["parallax_mas"] or not row["parallax_error_mas"]:
                continue
            method = ((provenance.get(row["id"]) or {}).get("adoptedDistance") or {}).get("method", "")
            if float(row["parallax_mas"]) / float(row["parallax_error_mas"]) >= MINIMUM_SNR or not OWN_PARALLAX.match(method):
                continue
            designations = identities.get(row["id"], {}).get("designations", [])
            gaia = [name.removeprefix("Gaia DR3 ") for name in designations if name.startswith("Gaia DR3 ")]
            hip = [name.removeprefix("HIP ") for name in designations if re.fullmatch(r"HIP \d+", name)]
            selected[row["id"]] = {"name": row["name"], "catalog": catalog, "spectralType": row["spectral_type"], "method": method,
                                   "parallaxMas": float(row["parallax_mas"]), "parallaxErrorMas": float(row["parallax_error_mas"]),
                                   "astrometryRef": row["astrometry_ref"],
                                   "distancePc": round(math.hypot(*(float(row[axis]) for axis in ("x_pc", "y_pc", "z_pc"))), 3),
                                   "gaiaDr3": gaia[0] if len(gaia) == 1 else None, "hip": hip[0] if len(hip) == 1 else None}
    return selected


def fetch():
    selected = candidates()
    CANDIDATES.write_text(json.dumps({"recordedOn": "2026-12-04", "selection": f"Rows of {', '.join(CATALOGS)} whose parallax has S/N below {MINIMUM_SNR} "
                                      "and whose adopted distance rests on it (Bailer-Jones, inverse SIMBAD or inverse Hipparcos 2007 parallax).",
                                      "objects": selected}, indent=1, ensure_ascii=False) + "\n")
    listed = lambda ids: ",".join(sorted(ids))
    dr3_ids = {item["gaiaDr3"] for item in selected.values() if item["gaiaDr3"]}
    query = ("SELECT n.source_id, n.dr3_source_id, n.magnitude_difference, n.angular_distance, n.proper_motion_propagation, n.probable_match "
             f"FROM gaiadr4.dr3_neighbourhood AS n WHERE n.dr3_source_id IN ({listed(dr3_ids)})")
    text = pilot.tap(query)
    freeze(NEIGHBOURHOOD, query, text, "Official DR3-to-DR4 cross-match for the candidates' Gaia DR3 IDs.")
    dr4_ids = {row["source_id"] for row in csv.DictReader(io.StringIO(text))} | dr3_ids
    query = ("SELECT source_id, ra, dec, pmra, pmdec, parallax, parallax_error, ruwe, phot_g_mean_mag "
             f"FROM gaiadr3.gaia_source WHERE source_id IN ({listed(dr3_ids)})")
    freeze(DR3, query, pilot.tap(query), "Gaia DR3 rows for the candidates' DR3 IDs.")
    query = ("SELECT source_id, ref_epoch, ra, dec, parallax, parallax_error, pmra, pmra_error, pmdec, pmdec_error, ruwe, astrometric_params, "
             "astrometry_origin, unreliable_astrometry, tentative_parallax_bias, phot_g_mean_mag, radial_velocity, radial_velocity_error, "
             "has_systemic_rv, rv_assumed_sb2, blended, winning_source_id_astro "
             f"FROM gaiadr4.gaia_source WHERE source_id IN ({listed(dr4_ids)})")
    text = pilot.tap(query)
    freeze(DR4, query, text, "Gaia DR4 rows: every DR4 neighbour of the candidates' DR3 IDs and the same IDs.")
    nss = {row["source_id"]: row["astrometry_origin"] for row in csv.DictReader(io.StringIO(text)) if row["astrometry_origin"].startswith("nss_")}
    queries, merged = [], []
    for table in sorted(set(nss.values())):
        query = (f"SELECT '{table}' AS nss_table, source_id, solution_type, parallax, parallax_error, significance, flags "
                 f"FROM gaiadr4.{table} WHERE source_id IN ({listed(source for source, origin in nss.items() if origin == table)})")
        queries.append(query)
        merged += list(csv.DictReader(io.StringIO(pilot.tap(query))))
    out = io.StringIO()
    writer = csv.DictWriter(out, ["nss_table", "source_id", "solution_type", "parallax", "parallax_error", "significance", "flags"])
    writer.writeheader()
    writer.writerows(merged)
    freeze(NSS, ";\n".join(queries), out.getvalue(), "Gaia DR4 NSS astrometry for candidates whose astrometry_origin names an NSS table.")
    print(f"{len(selected)} candidates, {len(dr3_ids)} with a Gaia DR3 ID; DR4 {len(dr4_ids)} IDs, NSS {len(merged)} rows")


def build():
    selected = json.loads(CANDIDATES.read_text())["objects"]
    neighbour_rows = pilot.rows(NEIGHBOURHOOD.with_suffix(".csv"))
    neighbours, claimed = {}, {}
    for row in neighbour_rows:
        neighbours.setdefault(row["dr3_source_id"], []).append(row)
        if row["probable_match"] == "true":
            claimed[row["source_id"]] = claimed.get(row["source_id"], 0) + 1
    dr3 = {row["source_id"]: row for row in pilot.rows(DR3.with_suffix(".csv"))}
    dr4 = {row["source_id"]: row for row in pilot.rows(DR4.with_suffix(".csv"))}
    nss = {(row["nss_table"], row["source_id"]): row for row in pilot.rows(NSS.with_suffix(".csv"))}
    hipparcos = {row["HIP"]: row for row in pilot.rows(HIPPARCOS)}
    bundles = json.loads(pilot.SHARED_REVIEW.read_text())["objects"].values()
    aliases = {identifier: bundle["starIds"] for bundle in bundles if "parallax_mas" in bundle["values"] for identifier in bundle["starIds"]}
    report, adopted, counts = {}, [], {}
    for identifier, item in sorted(selected.items()):
        now = {"parallaxMas": item["parallaxMas"], "parallaxErrorMas": item["parallaxErrorMas"]}
        if not item["gaiaDr3"]:
            result = {"outcome": "no DR4 match", "reasons": ["record has no Gaia DR3 identifier (exact identity only)"]}
        else:
            rule, source = pilot.identity(item["gaiaDr3"], neighbours, claimed, dr3, dr4)
            if rule is None:
                outcome = "no DR4 match" if source in ("no DR4 counterpart", "DR3 row missing") else "ambiguous cross-match"
                result = {"outcome": outcome, "reasons": [source]}
            else:
                row, problems = dr4[source], []
                origin = row["astrometry_origin"]
                if origin.startswith("nss_"):
                    solution = nss.get((origin, source), {})
                    parallax, error = pilot.number(solution.get("parallax")), pilot.number(solution.get("parallax_error"))
                    if (significance := pilot.number(solution.get("significance"))) is not None and significance < pilot.SIGNIFICANCE_LIMIT:
                        problems.append(f"NSS significance {significance:.1f}")
                else:
                    parallax, error = pilot.number(row["parallax"]), pilot.number(row["parallax_error"])
                    if (ruwe := pilot.number(row["ruwe"])) is not None and ruwe >= pilot.RUWE_LIMIT:
                        problems.append(f"RUWE {ruwe:.2f}")
                if row["unreliable_astrometry"] == "true":
                    problems.append("unreliable_astrometry")
                if row["winning_source_id_astro"] not in ("", source):
                    problems.append(f"astrometry from {origin} (winning_source_id_astro {row['winning_source_id_astro']})")
                bias = pilot.number(row["tentative_parallax_bias"])
                corrected = parallax - bias if parallax is not None and bias is not None else parallax
                outcome, reasons = pilot.judge(corrected, error, problems, now)
                hip = hipparcos.get(item["hip"] or "")
                result = {"outcome": outcome, "reasons": reasons, "rule": rule, "dr4SourceId": source, "astrometryOrigin": origin,
                          "parallaxMas": parallax, "parallaxBiasMas": bias, "correctedParallaxMas": corrected, "parallaxErrorMas": error,
                          "ruwe": pilot.number(row["ruwe"]),
                          "distanceChangePercent": round((1000 / corrected / item["distancePc"] - 1) * 100, 1) if corrected and corrected > 0 else None,
                          "agreesWithHipparcosSigma": hip and pilot.agreement(corrected, error, pilot.number(hip["Plx"]), pilot.number(hip["e_Plx"])),
                          "agreesWithCurrentSigma": pilot.agreement(corrected, error, item["parallaxMas"], item["parallaxErrorMas"])}
                if outcome == "adoptable":
                    adopted.append({
                        "starIds": sorted({identifier, *aliases.get(identifier, [])}), "name": item["name"], "set": "low-S/N distance",
                        "dr3SourceId": item["gaiaDr3"], "dr4SourceId": source, "identityRule": rule, "astrometryOrigin": origin,
                        "parallaxMas": round(corrected, 4), "parallaxErrorMas": round(error, 4), "publishedParallaxMas": round(parallax, 4),
                        "tentativeParallaxBiasMas": round(bias, 4), "ruwe": result["ruwe"], "agreesWithHipparcosSigma": result["agreesWithHipparcosSigma"],
                        "agreesWithReplacedSigma": result["agreesWithCurrentSigma"],
                        "replaces": {"parallaxMas": item["parallaxMas"], "parallaxErrorMas": item["parallaxErrorMas"], "astrometryRef": item["astrometryRef"]}})
        report[identifier] = {"name": item["name"], "current": {**now, "distancePc": item["distancePc"], "method": item["method"]}, **result}
        counts[result["outcome"]] = counts.get(result["outcome"], 0) + 1
    REPORT.write_text(json.dumps({"schemaVersion": 1, "recordedOn": "2026-12-04", "criteria": "pilot.py (approved 2026-12-03)", "counts": counts,
                                  "objects": report}, indent=1, ensure_ascii=False) + "\n")
    ADOPTED.write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": "2026-12-04", "pilotReport": REPORT.name,
        "decision": "Adopt every clean bias-corrected Gaia DR4 parallax of a naked-eye or Western constellation star whose distance rested on its own "
                    "parallax with S/N below 5. Supergiants are included: their replaced distances came from the same Gaia astrometry, only noisier.",
        "scope": "Parallax only. The sky direction and proper motion stay; the position is moved along the line of sight to 1000 / parallax, "
                 "the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is kept in provenance.",
        "objects": sorted(adopted, key=lambda item: item["starIds"][0]), "held": []}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(counts), f"adopted {len(adopted)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    if parser.parse_args().fetch:
        fetch()
    build()


if __name__ == "__main__":
    main()
