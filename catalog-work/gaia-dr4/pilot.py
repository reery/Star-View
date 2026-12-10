"""Read-only Gaia DR4 pilot (temp/gaia-dr4-plan.md, step 3) over the baseline's three pilot sets.

Identity follows the approved cross-match policy (temp/gaia-dr4-plan.md):
  rule 2  exactly one probable_match row in gaiadr4.dr3_neighbourhood, not claimed by another of our DR3 IDs
  rule 3  no probable row, the same source_id in DR4 without proper motion, within 60 mas of the DR3
          position moved to J2017.5 and -0.25 <= G(DR4) - G(DR3) <= 0.35; astrometry from the NSS table it names
  bright  bright_source_astrometry rows reviewed by position in the baseline; Acrux's two solutions are held
Outcomes per pilot object and set: adoptable, held, ambiguous cross-match, no DR4 match. The step-4 selection approved on
2026-12-03 is written to adopted-parallaxes-20261203.json, and the bright stars approved on 2026-12-10 to
adopted-parallaxes-20261210.json; scripts/catalog_sources/gaia_dr4.py applies both.

  python3 catalog-work/gaia-dr4/pilot.py --fetch   query ESA (Gaia) and the VizieR IDIA mirror (Hipparcos); freeze the rows
  python3 catalog-work/gaia-dr4/pilot.py           write pilot-20261203.json and the two approved adoption files from the frozen rows
"""

import argparse
import csv
import io
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASELINE = HERE / "baseline-20261203.json"
NEIGHBOURHOOD = HERE / "dr3-neighbourhood-pilot-20261203.csv"
BRIGHT = HERE / "bright-source-20261203.csv"
DR3 = HERE / "pilot-gaia-dr3-20261203"
DR4 = HERE / "pilot-gaia-dr4-20261203"
NSS = HERE / "pilot-gaia-dr4-nss-20261203"
HIPPARCOS = HERE / "pilot-hipparcos-20261203"
OUTPUT = HERE / "pilot-20261203.json"
ADOPTED = HERE / "adopted-parallaxes-20261203.json"
ADOPTED_BRIGHT = HERE / "adopted-parallaxes-20261210.json"
SHARED_REVIEW = HERE.parents[1] / "catalog-work/shared-enrichment/reviewed-objects.json"
WEZEN_REVIEW = ("Held. Wezen is an F8Ia yellow supergiant, whose own parallax the catalogs treat as unreliable at any signal-to-noise "
                "(surface convection moves its photocentre). DR4's 1.46 +/- 0.29 mas agrees with Hipparcos 2007 (2.03 +/- 0.38 mas) "
                "within 1.2 sigma and is only modestly more precise, and no co-moving-group distance exists for it (it is not among "
                "the 28 stars of Kasikov et al. 2026). The current distance stays.")
GAIA_TAP = "https://gea.esac.esa.int/tap-server/tap/sync"
VIZIER = "https://vizier.idia.ac.za/viz-bin/asu-tsv"
# Acrux A: two bright-source solutions at one position (policy: held).
HELD_BRIGHT = {"6053808308391810048", "6053808308391809920"}
SEPARATION_MAS = 60
G_RANGE = (-0.25, 0.35)
# A clean single-star solution; NSS solutions are judged by their own significance.
RUWE_LIMIT = 1.4
SIGNIFICANCE_LIMIT = 5
AGREE_SIGMA = 3
# The 2026-12-10 control sample (Hipparcos stars with G < 6.5) holds too few stars brighter than this to exclude a bias.
BRIGHT_LIMIT = 2.5
# A companion without astrometry of its own ships its primary's (nearest-1000/reviewed-companions.json) and must move with it.
SHARED_ASTROMETRY = {"cns5-5833": ["gamma-cephei-b"]}
# Hernandez et al. 2026 (arXiv:2612.03167), section 7.4: over-fitted calibration makes errors and RUWE "much too small".
OVERFITTED = {"205499655244862208", "1823067317718285440", "4049506483413484672", "6227443304915069056"}


def tap(query):
    body = urllib.parse.urlencode({"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": query}).encode()
    return urllib.request.urlopen(GAIA_TAP, body, timeout=600).read().decode()


def freeze(stem, query, text, note):
    stem.with_suffix(".adql").write_text(f"-- {note} Retrieved 2026-12-03 from {GAIA_TAP}, CSV.\n{query}\n")
    stem.with_suffix(".csv").write_text(text)


def rows(path):
    return list(csv.DictReader(path.open())) if path.exists() else []


def number(value):
    return float(value) if value not in (None, "", "null") else None


def pilot_objects():
    baseline = json.loads(BASELINE.read_text())
    return baseline, {o["id"]: o for o in baseline["objects"]}


def fetch():
    baseline, objects = pilot_objects()
    dr3_ids = sorted({o["identifiers"]["Gaia DR3"] for o in objects.values() if "Gaia DR3" in o["identifiers"]})
    dr4_ids = sorted({int(r["source_id"]) for r in rows(NEIGHBOURHOOD)} | set(dr3_ids))
    listed = lambda ids: ",".join(map(str, ids))
    query = ("SELECT source_id, ra, dec, pmra, pmdec, parallax, parallax_error, ruwe, phot_g_mean_mag, radial_velocity, radial_velocity_error "
             f"FROM gaiadr3.gaia_source WHERE source_id IN ({listed(dr3_ids)})")
    freeze(DR3, query, tap(query), "Gaia DR3 rows for the DR3 IDs of the pilot objects.")
    query = ("SELECT source_id, ref_epoch, ra, dec, parallax, parallax_error, pmra, pmra_error, pmdec, pmdec_error, ruwe, astrometric_params, "
             "astrometry_origin, unreliable_astrometry, tentative_parallax_bias, phot_g_mean_mag, radial_velocity, radial_velocity_error, "
             "has_systemic_rv, rv_assumed_sb2, blended, winning_source_id_astro "
             f"FROM gaiadr4.gaia_source WHERE source_id IN ({listed(dr4_ids)})")
    text = tap(query)
    freeze(DR4, query, text, "Gaia DR4 rows: every DR4 neighbour of the pilot DR3 IDs and the same IDs.")
    nss = {row["source_id"]: row["astrometry_origin"] for row in csv.DictReader(io.StringIO(text)) if row["astrometry_origin"].startswith("nss_")}
    parts = []
    for table in sorted(set(nss.values())):
        ids = [source for source, origin in nss.items() if origin == table]
        query = (f"SELECT '{table}' AS nss_table, source_id, solution_type, parallax, parallax_error, significance, flags "
                 f"FROM gaiadr4.{table} WHERE source_id IN ({listed(ids)})")
        parts.append((query, list(csv.DictReader(io.StringIO(tap(query))))))
    merged = [row for _, table_rows in parts for row in table_rows]
    out = io.StringIO()
    writer = csv.DictWriter(out, ["nss_table", "source_id", "solution_type", "parallax", "parallax_error", "significance", "flags"])
    writer.writeheader()
    writer.writerows(merged)
    freeze(NSS, ";\n".join(query for query, _ in parts), out.getvalue(), "Gaia DR4 NSS astrometry for pilot sources whose astrometry_origin names an NSS table.")
    hips = sorted({o["identifiers"]["HIP"] for o in objects.values() if "HIP" in o["identifiers"]})
    lines, urls = [], []
    for start in range(0, len(hips), 150):
        url = f"{VIZIER}?-source=I/311/hip2&-out=HIP,Plx,e_Plx,Sn&-out.max=unlimited&HIP={','.join(map(str, hips[start:start + 150]))}"
        urls.append(url)
        lines += [line for line in urllib.request.urlopen(url, timeout=300).read().decode().splitlines() if line.split("\t")[0].strip().isdigit()]
    out = ["HIP,Plx,e_Plx,Sn"] + [",".join(part.strip() for part in line.split("\t")) for line in lines]
    HIPPARCOS.with_suffix(".csv").write_text("\n".join(out) + "\n")
    HIPPARCOS.with_suffix(".txt").write_text("Hipparcos 2007 (van Leeuwen 2007, I/311/hip2) rows for the pilot HIP numbers, retrieved 2026-12-03 "
                                             "from the VizieR IDIA mirror (CDS is down):\n" + "\n".join(urls) + "\n")
    print(f"DR3 {len(dr3_ids)} IDs, DR4 {len(dr4_ids)} IDs, NSS {len(merged)} rows, Hipparcos {len(out) - 1} rows")


def current(obj):
    values = obj["records"][0]["values"]
    astrometry = values.get("raw_astrometry") or {}
    return {"parallaxMas": astrometry.get("parallax_mas"), "parallaxErrorMas": astrometry.get("parallax_error_mas"),
            "distancePc": round(values["distance_pc"], 3), "ref": astrometry.get("astrometry_ref"),
            "rvKms": astrometry.get("radial_velocity_kms"), "rvErrorKms": astrometry.get("radial_velocity_error_kms"), "rvRef": astrometry.get("radial_velocity_ref")}


def identity(dr3_id, neighbours, claimed, dr3, dr4):
    """(rule, DR4 source_id) or (None, reason), following the approved policy."""
    probable = [row for row in neighbours.get(dr3_id, []) if row["probable_match"] == "true"]
    if len(probable) == 1:
        source = probable[0]["source_id"]
        return ("rule 2", source) if claimed[source] == 1 else (None, "DR4 source is the probable match of several pilot DR3 IDs")
    if probable:
        return None, "several probable DR4 matches"
    old, new = dr3.get(dr3_id), dr4.get(dr3_id)
    if not old or not new:
        return None, "no DR4 counterpart" if old else "DR3 row missing"
    if new["pmra"]:
        return None, "same ID in DR4 but no probable match"
    dec = float(old["dec"]) + float(old["pmdec"] or 0) * 1.5 / 3.6e6
    ra = float(old["ra"]) + float(old["pmra"] or 0) * 1.5 / 3.6e6 / math.cos(math.radians(dec))
    separation = math.hypot((float(new["ra"]) - ra) * math.cos(math.radians(dec)), float(new["dec"]) - dec) * 3.6e6
    delta_g = float(new["phot_g_mean_mag"]) - float(old["phot_g_mean_mag"])
    if separation < SEPARATION_MAS and G_RANGE[0] <= delta_g <= G_RANGE[1]:
        return "rule 3", dr3_id
    return None, f"same ID {separation:.0f} mas away, dG {delta_g:+.2f}"


def judge(dr4_parallax, dr4_error, quality_problems, now):
    """Outcome and reasons for one DR4 parallax against the current value."""
    reasons = list(quality_problems)
    if dr4_parallax is None:
        return "held", ["no DR4 parallax"]
    if dr4_parallax / dr4_error < 5:
        reasons.append(f"DR4 parallax S/N {dr4_parallax / dr4_error:.1f}")
    if now["parallaxErrorMas"] is None:
        reasons.append("current value has no uncertainty; compare by hand")
    elif dr4_error >= now["parallaxErrorMas"]:
        reasons.append(f"not more precise than the current value (+/- {now['parallaxErrorMas']} mas)")
    return ("held" if reasons else "adoptable"), reasons


def agreement(value, error, other, other_error):
    if None in (value, error, other, other_error):
        return None
    return round((value - other) / math.hypot(error, other_error), 2)


def build():
    baseline, objects = pilot_objects()
    neighbours = {}
    for row in rows(NEIGHBOURHOOD):
        neighbours.setdefault(row["dr3_source_id"], []).append(row)
    claimed = {}
    for row in rows(NEIGHBOURHOOD):
        if row["probable_match"] == "true":
            claimed[row["source_id"]] = claimed.get(row["source_id"], 0) + 1
    dr3 = {row["source_id"]: row for row in rows(DR3.with_suffix(".csv"))}
    dr4 = {row["source_id"]: row for row in rows(DR4.with_suffix(".csv"))}
    nss = {(row["nss_table"], row["source_id"]): row for row in rows(NSS.with_suffix(".csv"))}
    hipparcos = {row["HIP"]: row for row in rows(HIPPARCOS.with_suffix(".csv"))}
    bright = {row["source_id"]: row for row in rows(BRIGHT)}
    bright_of = {}
    for row in baseline["brightSource"]:
        for match in row["records"]:
            bright_of.setdefault(match["id"], []).append(row["dr4SourceId"])

    report, counts = [], {}
    for obj in objects.values():
        now = current(obj)
        hip = hipparcos.get(str(obj["identifiers"].get("HIP")))
        hip_values = hip and {"parallaxMas": number(hip["Plx"]), "parallaxErrorMas": number(hip["e_Plx"]), "solution": hip["Sn"]}
        entry = {"id": obj["id"], "name": obj["records"][0]["values"]["name"], "sets": obj["sets"], "current": now, "hipparcos2007": hip_values}
        if "queue" in obj:
            entry["queue"] = {key: obj["queue"][key] for key in ("gaiaParallaxMas", "hipparcosParallaxMas", "ruwe", "distanceGapPercent")}
        results = {}
        for pilot_set in obj["sets"]:
            if pilot_set == "bright":
                sources = bright_of[obj["id"]]
                if set(sources) & HELD_BRIGHT:
                    results[pilot_set] = {"outcome": "ambiguous cross-match", "reasons": ["two bright-source solutions at one position"]}
                    continue
                row = bright[sources[0]]
                parallax, error = number(row["parallax"]), number(row["parallax_error"])
                problems = [] if parallax is None or number(row["ruwe"]) < RUWE_LIMIT else [f"RUWE {float(row['ruwe']):.2f}"]
                outcome, reasons = judge(parallax, error, problems, now)
                results[pilot_set] = {"outcome": outcome, "reasons": reasons, "dr4SourceId": sources[0], "table": "bright_source_astrometry",
                                      "parallaxMas": parallax, "parallaxErrorMas": error, "ruwe": number(row["ruwe"])}
            else:
                dr3_id = obj["identifiers"].get("Gaia DR3")
                if dr3_id is None:
                    results[pilot_set] = {"outcome": "no DR4 match", "reasons": ["record has no Gaia DR3 identifier"]}
                    continue
                rule, source = identity(str(dr3_id), neighbours, claimed, dr3, dr4)
                if rule is None:
                    outcome = "no DR4 match" if source in ("no DR4 counterpart", "DR3 row missing") else "ambiguous cross-match"
                    results[pilot_set] = {"outcome": outcome, "reasons": [source]}
                    continue
                row, old = dr4[source], dr3.get(str(dr3_id), {})
                origin = row["astrometry_origin"]
                problems = []
                if origin.startswith("nss_"):
                    solution = nss.get((origin, source), {})
                    parallax, error = number(solution.get("parallax")), number(solution.get("parallax_error"))
                    significance = number(solution.get("significance"))
                    if significance is not None and significance < SIGNIFICANCE_LIMIT:
                        problems.append(f"NSS significance {significance:.1f}")
                else:
                    parallax, error = number(row["parallax"]), number(row["parallax_error"])
                    if number(row["ruwe"]) is not None and number(row["ruwe"]) >= RUWE_LIMIT:
                        problems.append(f"RUWE {float(row['ruwe']):.2f}")
                if row["unreliable_astrometry"] == "true":
                    problems.append("unreliable_astrometry")
                # Environment and crowded-field solutions may carry a neighbour's astrometry (Epsilon Indi Ba: 262.4 against 270.7 mas).
                if row["winning_source_id_astro"] not in ("", source):
                    problems.append(f"astrometry from {origin} (winning_source_id_astro {row['winning_source_id_astro']})")
                bias = number(row["tentative_parallax_bias"])
                corrected = parallax - bias if parallax is not None and bias is not None else parallax
                outcome, reasons = judge(corrected, error, problems, now)
                results[pilot_set] = {
                    "outcome": outcome, "reasons": reasons, "rule": rule, "dr4SourceId": source, "astrometryOrigin": origin,
                    "parallaxMas": parallax, "parallaxBiasMas": bias, "correctedParallaxMas": corrected, "parallaxErrorMas": error,
                    "ruwe": number(row["ruwe"]), "dr3ParallaxMas": number(old.get("parallax")), "dr3ParallaxErrorMas": number(old.get("parallax_error")),
                    "dr3Ruwe": number(old.get("ruwe")), "rvKms": number(row["radial_velocity"]), "rvErrorKms": number(row["radial_velocity_error"]),
                    "rvFlags": {key: row[key] for key in ("has_systemic_rv", "rv_assumed_sb2") if row[key] == "true"},
                }
        for pilot_set, result in results.items():
            if result.get("parallaxMas") is not None:
                value = result.get("correctedParallaxMas", result["parallaxMas"])
                result["distanceChangePercent"] = round((1000 / value / now["distancePc"] - 1) * 100, 1) if value > 0 else None
                result["agreesWithHipparcosSigma"] = hip_values and agreement(value, result["parallaxErrorMas"], hip_values["parallaxMas"], hip_values["parallaxErrorMas"])
                result["agreesWithCurrentSigma"] = agreement(value, result["parallaxErrorMas"], now["parallaxMas"], now["parallaxErrorMas"])
            counts.setdefault(pilot_set, {}).setdefault(result["outcome"], 0)
            counts[pilot_set][result["outcome"]] += 1
        report.append({**entry, "results": results})
    # Bright-source rows, counted once each: a row describes one object or one unresolved system.
    by_row = {}
    for entry in report:
        result = entry["results"].get("bright")
        for source in bright_of.get(entry["id"], []) if result else []:
            by_row.setdefault(source, result["outcome"])
    counts["brightRows"] = {outcome: list(by_row.values()).count(outcome) for outcome in sorted(set(by_row.values()))}
    output = {"schemaVersion": 1, "recordedOn": "2026-12-03", "policy": "temp/gaia-dr4-plan.md, draft cross-match policy (approved 2026-12-03)",
              "criteria": {"ruweLimit": RUWE_LIMIT, "nssSignificanceLimit": SIGNIFICANCE_LIMIT, "minimumParallaxSignalToNoise": 5,
                           "adoptable": "clean solution, S/N >= 5, and more precise than the current value; DR4 parallaxes corrected by tentative_parallax_bias",
                           "agreement": "difference in combined standard errors"},
              "counts": counts, "objects": report}
    OUTPUT.write_text(json.dumps(output, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(counts))
    adopt(report)


def adoption(entry, pilot_set, result, objects, aliases):
    now = entry["current"]
    return {
        "starIds": sorted({entry["id"], *aliases.get(entry["id"], [])}), "name": entry["name"], "set": pilot_set,
        "dr3SourceId": str(objects[entry["id"]]["identifiers"]["Gaia DR3"]), "dr4SourceId": result["dr4SourceId"], "identityRule": result["rule"], "astrometryOrigin": result["astrometryOrigin"],
        "parallaxMas": round(result["correctedParallaxMas"], 4), "parallaxErrorMas": round(result["parallaxErrorMas"], 4),
        "publishedParallaxMas": round(result["parallaxMas"], 4), "tentativeParallaxBiasMas": round(result["parallaxBiasMas"], 4),
        "ruwe": result["ruwe"], "agreesWithHipparcosSigma": result.get("agreesWithHipparcosSigma"), "agreesWithReplacedSigma": result["agreesWithCurrentSigma"],
        "replaces": {"parallaxMas": now["parallaxMas"], "parallaxErrorMas": now["parallaxErrorMas"], "astrometryRef": now["ref"]},
    }


def adopt(report):
    """The approved step-4 selection (2026-12-03): queue stars whose DR4 parallax agrees with Hipparcos 2007, and every
    adoptable nearest-100 parallax. Records sharing a reviewed astrometry bundle with a selected record take the same value."""
    _, objects = pilot_objects()
    bundles = json.loads(SHARED_REVIEW.read_text())["objects"].values()
    aliases = {identifier: bundle["starIds"] for bundle in bundles if "parallax_mas" in bundle["values"] for identifier in bundle["starIds"]}
    adopted, held = {}, []
    for entry in report:
        for pilot_set, result in entry["results"].items():
            hipparcos = result.get("agreesWithHipparcosSigma")
            if pilot_set == "bright" and result["outcome"] == "adoptable":
                held.append({"id": entry["id"], "name": entry["name"], "set": pilot_set, "dr4SourceId": result["dr4SourceId"],
                             "parallaxMas": result["parallaxMas"], "parallaxErrorMas": result["parallaxErrorMas"], "reason": WEZEN_REVIEW})
            selected = result["outcome"] == "adoptable" and (pilot_set == "nearest100" or (pilot_set == "queue" and hipparcos is not None and abs(hipparcos) < AGREE_SIGMA))
            if not selected or result["dr4SourceId"] in adopted:
                continue
            adopted[result["dr4SourceId"]] = adoption(entry, pilot_set, result, objects, aliases)
    for item in adopted.values():
        item["starIds"] = sorted({identifier for other in adopted.values() if set(other["starIds"]) & set(item["starIds"]) for identifier in other["starIds"]})
    output = {
        "schemaVersion": 1, "decidedOn": "2026-12-03", "pilotReport": OUTPUT.name,
        "decision": "Adopt the bias-corrected Gaia DR4 parallax of the queue stars whose DR4 value agrees with Hipparcos 2007 within 3 sigma, and of every "
                    "adoptable nearest-100 star. Hold the queue stars that agree with DR3 only or with neither, all bright_source_astrometry parallaxes, "
                    "and every DR4 radial velocity. Proper motions are not changed.",
        "scope": "Parallax only. The sky direction and proper motion stay; the position is moved along the line of sight to 1000 / parallax, "
                 "the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is kept in provenance.",
        "objects": sorted(adopted.values(), key=lambda item: item["starIds"][0]), "held": held,
    }
    ADOPTED.write_text(json.dumps(output, indent=1, ensure_ascii=False) + "\n")
    print(f"adopted {len(adopted)} DR4 parallaxes for {sum(len(item['starIds']) for item in adopted.values())} records; held {len(held)}")
    adopt_bright(report, objects, aliases, adopted)


def adopt_bright(report, objects, aliases, earlier):
    """The queue stars held on 2026-12-03, approved on 2026-12-10: DR4 agrees with the current value and the control sample shows no bias."""
    magnitudes = {row["source_id"]: float(row["phot_g_mean_mag"]) for row in rows(DR4.with_suffix(".csv"))}
    taken = {identifier for item in earlier.values() for identifier in item["starIds"]}
    adopted, held = {}, []
    for entry in report:
        result = entry["results"].get("queue")
        if not result or result["outcome"] != "adoptable" or entry["id"] in taken:
            continue
        source = result["dr4SourceId"]
        reason = ("DR4 errors and RUWE of this source are far too small (Hernandez et al. 2026, section 7.4)" if source in OVERFITTED
                  else f"G {magnitudes[source]:.2f}: the control sample holds too few stars this bright" if magnitudes[source] < BRIGHT_LIMIT
                  else "DR4 agrees with neither the current value nor Hipparcos 2007" if abs(result["agreesWithCurrentSigma"]) >= AGREE_SIGMA else None)
        if reason:
            held.append({"id": entry["id"], "name": entry["name"], "dr4SourceId": source, "parallaxMas": round(result["correctedParallaxMas"], 4),
                         "parallaxErrorMas": round(result["parallaxErrorMas"], 4), "reason": reason})
            continue
        item = adoption(entry, "queue", result, objects, aliases)
        item["starIds"] = sorted({*item["starIds"], *SHARED_ASTROMETRY.get(entry["id"], []), *adopted.get(source, {"starIds": []})["starIds"]})
        adopted[source] = item
    ADOPTED_BRIGHT.write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": "2026-12-10", "pilotReport": OUTPUT.name,
        "decision": f"Adopt the bias-corrected Gaia DR4 parallax of the adoptable queue stars that agree with the current value within {AGREE_SIGMA} sigma, "
                    f"from G {BRIGHT_LIMIT}. 6,044 bright Hipparcos stars with clean DR4 solutions show no bias against Hipparcos 2007.",
        "scope": "Parallax only. The sky direction and proper motion stay; the position is moved along the line of sight to 1000 / parallax, "
                 "the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is kept in provenance.",
        "objects": sorted(adopted.values(), key=lambda item: item["starIds"][0]), "held": held}, indent=1, ensure_ascii=False) + "\n")
    print(f"adopted {len(adopted)} bright-star DR4 parallaxes for {sum(len(item['starIds']) for item in adopted.values())} records; held {len(held)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    if parser.parse_args().fetch:
        fetch()
    build()


if __name__ == "__main__":
    main()
