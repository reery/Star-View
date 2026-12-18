"""Gaia DR4 distances for star systems whose members' parallaxes disagree (decided 2026-12-18).

scripts/author-stellar-companions.py (apply_system_distances) shows each system's members at one distance, but holds a
member whose move would exceed 5 percent: there its catalog parallaxes disagree. For those systems every distinct member
position is matched to Gaia DR4 (within 2 arcsec at the member's epoch, G - V between -3 and +1, one source per position).
Each match is judged by the pilot rules (pilot.py, approved 2026-12-03): RUWE < 1.4 or NSS significance >= 5, not
unreliable_astrometry, astrometry of its own source, S/N >= 5 after the tentative bias correction. The most precise clean
parallax becomes the system distance, unless another clean match disagrees by over 3 sigma and 5 percent, or a precise
(S/N >= 20) perturbed one disagrees by over 3 sigma and 10 percent while that member's current distance also differs from
the reference by over 10 percent; such systems, and those without a clean match, stay held.

  python3 catalog-work/gaia-dr4/system-distances.py --fetch   freeze the candidates from the companion audit and query ESA
  python3 catalog-work/gaia-dr4/system-distances.py           write the report and adopted-system-distances-20261218.json
"""

import argparse
import collections
import csv
import io
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DATE = "2026-12-18"
CANDIDATES = HERE / "system-distances-candidates-20261218.json"
ROWS = HERE / "system-distances-gaia-dr4-20261218"
NSS = HERE / "system-distances-gaia-dr4-nss-20261218"
REPORT = HERE / "system-distances-20261218.json"
ADOPTED = HERE / "adopted-system-distances-20261218.json"
TAP = "https://gea.esac.esa.int/tap-server/tap/sync"
COLUMNS = ("source_id, ref_epoch, ra, dec, parallax, parallax_error, pmra, pmdec, ruwe, astrometry_origin, unreliable_astrometry, "
           "tentative_parallax_bias, phot_g_mean_mag, winning_source_id_astro")
MATCH_ARCSEC = 2.0
RUWE_LIMIT = 1.4
SIGNIFICANCE_LIMIT = 5


def tap(query):
    data = urllib.parse.urlencode({"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": query}).encode()
    for attempt in range(6):
        try:
            text = urllib.request.urlopen(urllib.request.Request(TAP, data=data), timeout=300).read().decode()
            if text.startswith(("source_id", "nss_table")):
                return list(csv.reader(io.StringIO(text)))
            raise RuntimeError(text[:200])
        except Exception as error:  # ESA answers 503 when overloaded
            print("retry", error)
            time.sleep(10 * (attempt + 1))
    raise SystemExit("Gaia archive unavailable")


def freeze(path, queries, header, rows):
    path.with_suffix(".adql").write_text(f"-- Retrieved {DATE} from {TAP}, CSV.\n" + ";\n".join(queries) + ";\n")
    with path.with_suffix(".csv").open("w", newline="") as handle:
        csv.writer(handle).writerows([header, *rows])


def fetch():
    audit = json.loads((ROOT / "catalog-work/star-systems/catalog-companions-audit.json").read_text())["systemDistances"]
    pool = json.loads((ROOT / "src/data/stellar-companions.json").read_text())
    stars, systems = {s["id"]: s for s in pool["stars"]}, {s["id"]: s for s in pool["systems"]}
    candidates = []
    for system_id in sorted({entry["systemId"] for entry in audit["held"]}):
        members = []
        for component in systems[system_id]["components"]:
            star, raw = stars[component["starId"]], stars[component["starId"]]["raw_astrometry"]
            members.append({"id": star["id"], "name": star["name"], "ra": raw["ra_deg"], "dec": raw["dec_deg"], "epoch": raw.get("epoch") or 2000,
                            "pmra": raw.get("pm_ra_cosdec_masyr"), "pmdec": raw.get("pm_dec_masyr"), "V": star["apparent_mag"],
                            "distancePc": math.hypot(star["x_pc"], star["y_pc"], star["z_pc"])})
        candidates.append({"systemId": system_id, "name": systems[system_id]["name"], "members": members})
    CANDIDATES.write_text(json.dumps({"schemaVersion": 1, "recordedOn": DATE, "systems": candidates}, indent=1, ensure_ascii=False) + "\n")
    circles = {}
    for member in (m for system in candidates for m in system["members"]):
        motion = math.hypot(member["pmra"] or 0, member["pmdec"] or 0)
        key = (round(member["ra"], 5), round(member["dec"], 5))
        circles[key] = max(circles.get(key, 0), 5 + motion * abs(2017.5 - member["epoch"]) / 1000)
    circles = sorted(circles.items())
    queries, rows = [], {}
    for start in range(0, len(circles), 10):
        cone = " OR ".join(f"1=CONTAINS(POINT('ICRS',ra,dec),CIRCLE('ICRS',{ra},{dec},{radius / 3600:.6f}))" for (ra, dec), radius in circles[start:start + 10])
        queries.append(f"SELECT {COLUMNS} FROM gaiadr4.gaia_source WHERE phot_g_mean_mag < 19 AND ({cone})")
        header, *found = tap(queries[-1])
        rows.update({row[0]: row for row in found})
    freeze(ROWS, queries, header, sorted(rows.values(), key=lambda row: int(row[0])))
    identifiers = ",".join(row[0] for row in rows.values() if row[header.index("astrometry_origin")].startswith("nss_"))
    queries = [f"SELECT '{table}' AS nss_table, source_id, solution_type, parallax, parallax_error, significance, flags FROM gaiadr4.{table} "
               f"WHERE source_id IN ({identifiers})" for table in ("nss_acceleration_astro", "nss_multiple_orbits", "nss_two_body_orbit")]
    results = [tap(query) for query in queries]
    freeze(NSS, queries, results[0][0], [row for result in results for row in result[1:]])


def number(value):
    return float(value) if value not in ("", None) else None


def separation(ra1, dec1, ra2, dec2):
    d1, d2 = math.radians(dec1), math.radians(dec2)
    cosine = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(math.radians(ra1 - ra2))
    return math.degrees(math.acos(max(-1, min(1, cosine)))) * 3600


def at_epoch(row, epoch):
    if row["pmra"] is None:
        return row["ra"], row["dec"]
    years = epoch - row["ref_epoch"]
    return row["ra"] + row["pmra"] * years / 3.6e6 / math.cos(math.radians(row["dec"])), row["dec"] + row["pmdec"] * years / 3.6e6


def judge(row, nss):
    """Bias-corrected parallax, its error and the pilot-rule problems of one DR4 row."""
    problems = []
    if row["astrometry_origin"].startswith("nss_"):
        solution = nss.get(row["source_id"])
        if not solution:
            return None, None, ["no NSS parallax"]
        parallax, error = float(solution["parallax"]), float(solution["parallax_error"])
        if solution["significance"] and float(solution["significance"]) < SIGNIFICANCE_LIMIT:
            problems.append(f"NSS significance {float(solution['significance']):.1f}")
    else:
        parallax, error = row["parallax"], row["parallax_error"]
        if row["ruwe"] is not None and row["ruwe"] >= RUWE_LIMIT:
            problems.append(f"RUWE {row['ruwe']:.2f}")
    if row["unreliable_astrometry"] == "true":
        problems.append("unreliable_astrometry")
    if row["winning_source_id_astro"] not in ("", row["source_id"]):
        problems.append(f"astrometry from {row['astrometry_origin']} (winning_source_id_astro {row['winning_source_id_astro']})")
    if parallax is None:
        return None, None, [*problems, "no parallax"]
    corrected = parallax - (row["tentative_parallax_bias"] or 0)
    if corrected / error < 5:
        problems.append(f"S/N {corrected / error:.1f}")
    return corrected, error, problems


def disagrees(entry, reference, limit):
    a, b = entry["match"], reference["match"]
    return abs(a["parallaxMas"] - b["parallaxMas"]) > 3 * math.hypot(a["parallaxErrorMas"], b["parallaxErrorMas"]) and abs(a["parallaxMas"] / b["parallaxMas"] - 1) > limit


def decide(system, rows, nss):
    groups = collections.OrderedDict()
    for member in system["members"]:
        groups.setdefault((round(member["ra"], 5), round(member["dec"], 5)), []).append(member)
    groups = list(groups.values())
    pairs = []
    for index, members in enumerate(groups):
        magnitudes = [m["V"] for m in members if m["V"] is not None]
        visual = -2.5 * math.log10(sum(10 ** (-0.4 * value) for value in magnitudes)) if magnitudes else None
        for row in rows:
            distance = separation(members[0]["ra"], members[0]["dec"], *at_epoch(row, members[0]["epoch"]))
            if distance <= MATCH_ARCSEC and (visual is None or row["phot_g_mean_mag"] is None or -3 <= row["phot_g_mean_mag"] - visual <= 1):
                pairs.append((distance, index, row))
    # One source per position and one position per source, closest first.
    matched, taken = {}, set()
    for distance, index, row in sorted(pairs, key=lambda pair: pair[0]):
        if index not in matched and row["source_id"] not in taken:
            matched[index] = (distance, row)
            taken.add(row["source_id"])
    entries = []
    for index, members in enumerate(groups):
        entry = {"starIds": [m["id"] for m in members], "names": [m["name"] for m in members], "currentDistancePc": members[0]["distancePc"], "match": None}
        if index in matched:
            distance, row = matched[index]
            parallax, error, problems = judge(row, nss)
            entry["match"] = {"dr4SourceId": row["source_id"], "separationArcsec": round(distance, 2), "G": row["phot_g_mean_mag"],
                              "astrometryOrigin": row["astrometry_origin"], "parallaxMas": parallax, "parallaxErrorMas": error,
                              "publishedParallaxMas": parallax and parallax + (row["tentative_parallax_bias"] or 0), "tentativeParallaxBiasMas": row["tentative_parallax_bias"], "ruwe": row["ruwe"], "problems": problems}
        entries.append(entry)
    clean = [e for e in entries if e["match"] and not e["match"]["problems"]]
    if not clean:
        return entries, None, "no clean Gaia DR4 parallax"
    reference = min(clean, key=lambda e: e["match"]["parallaxErrorMas"] / e["match"]["parallaxMas"])
    conflicts = [e for e in clean if e is not reference and disagrees(e, reference, 0.05)]
    conflicts += [e for e in entries if e["match"] and e["match"]["problems"] and e["match"]["parallaxMas"] and e["match"]["parallaxMas"] >= 20 * e["match"]["parallaxErrorMas"]
                  and disagrees(e, reference, 0.10) and abs(e["currentDistancePc"] * reference["match"]["parallaxMas"] / 1000 - 1) > 0.10]
    if conflicts:
        return entries, reference, "contradicted by " + "; ".join(f"{'/'.join(e['names'])} ({e['match']['parallaxMas']:.2f} +/- {e['match']['parallaxErrorMas']:.2f} mas, "
                                                              f"{', '.join(e['match']['problems']) or 'clean'}; current {e['currentDistancePc']:.0f} pc)" for e in conflicts)
    return entries, reference, None


def build():
    systems = json.loads(CANDIDATES.read_text())["systems"]
    rows = [{**row, **{key: number(row[key]) for key in ("ra", "dec", "parallax", "parallax_error", "pmra", "pmdec", "ruwe", "tentative_parallax_bias",
                                                           "phot_g_mean_mag", "ref_epoch")}} for row in csv.DictReader(ROWS.with_suffix(".csv").open())]
    origins = {row["source_id"]: row["astrometry_origin"] for row in rows}
    nss = {}
    for row in csv.DictReader(NSS.with_suffix(".csv").open()):
        if row["parallax"] and row["nss_table"] == origins[row["source_id"]] and float(row["significance"] or 0) >= float(nss.get(row["source_id"], {}).get("significance") or 0):
            nss[row["source_id"]] = row
    report, adopted, held = [], [], []
    for system in systems:
        entries, reference, reason = decide(system, rows, nss)
        report.append({"systemId": system["systemId"], "name": system["name"], "outcome": "held" if reason else "adopted", "reason": reason, "members": entries})
        if reason:
            held.append({"systemId": system["systemId"], "name": system["name"], "reason": reason})
            continue
        match = reference["match"]
        adopted.append({"systemId": system["systemId"], "name": system["name"], "anchorStarId": reference["starIds"][0], "matchedStarIds": reference["starIds"],
                        "dr4SourceId": match["dr4SourceId"], "astrometryOrigin": match["astrometryOrigin"], "parallaxMas": round(match["parallaxMas"], 4),
                        "parallaxErrorMas": round(match["parallaxErrorMas"], 4), "publishedParallaxMas": round(match["publishedParallaxMas"], 4),
                        "tentativeParallaxBiasMas": round(match["tentativeParallaxBiasMas"], 4), "ruwe": match["ruwe"]})
    REPORT.write_text(json.dumps({"schemaVersion": 1, "recordedOn": DATE, "systems": report}, indent=1, ensure_ascii=False) + "\n")
    ADOPTED.write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": DATE, "report": REPORT.name,
        "decision": "Show every member of these systems at the clean, bias-corrected Gaia DR4 parallax of their best-measured member (user decision, 2026-12-18).",
        "scope": "Position only, through apply_system_distances in scripts/author-stellar-companions.py: the anchor star moves to 1000 / parallax along its own "
                 "direction and the other members join it unless their own offset is plausible; each star's own parallax stays in raw_astrometry, and the "
                 "transverse velocity and absolute magnitude follow the shown distance.",
        "systems": adopted, "held": held}, indent=1, ensure_ascii=False) + "\n")
    print(f"adopted {len(adopted)}, held {len(held)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    if parser.parse_args().fetch:
        fetch()
    build()
