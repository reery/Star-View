"""Gaia DR4 orbits (temp/gaia-dr4-plan.md, step 5): every catalog star with one exact Gaia DR3 ID.

Identity follows the approved cross-match policy (pilot.identity). The plausibility checks are those of
scripts/author-gaia-flags-review.py. The report counts what DR4 confirms, contradicts or adds. It describes the
catalogs of 2026-12-10 before any adoption, so a later --report gives other counts. The selection approved on
2026-12-10 is read from the frozen report.

  python3 catalog-work/gaia-dr4/system-orbits.py --fetch    query ESA, freeze the rows and write the report
  python3 catalog-work/gaia-dr4/system-orbits.py --report   write system-orbits-20261210.json from the frozen rows
  python3 catalog-work/gaia-dr4/system-orbits.py            write adopted-orbits-20261210.json from the frozen report and rows
"""

import argparse
import collections
import csv
import importlib.util
import io
import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(ROOT / "scripts")]
import pilot  # noqa: E402

spec = importlib.util.spec_from_file_location("flags_review", ROOT / "scripts/author-gaia-flags-review.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)

DAY = "20261210"
IDENTITY = HERE / f"system-orbits-identity-{DAY}"
ORBITS = HERE / f"system-orbits-rows-{DAY}"
MASSES = HERE / f"system-orbits-masses-{DAY}"
REPORT = HERE / f"system-orbits-{DAY}.json"
ADOPTED = HERE / f"adopted-orbits-{DAY}.json"
ISSUES = ROOT / "catalog-work/downloads/gaia-dr4-known-issues"
BATCH = 1500
SHARED = ("source_id, solution_type, period, period_error, eccentricity, eccentricity_error, center_of_mass_velocity, center_of_mass_velocity_error, "
          "semi_amplitude_primary, semi_amplitude_primary_error, semi_amplitude_secondary, semi_amplitude_secondary_error, arg_periastron, arg_periastron_error, "
          "inclination, inclination_error, pos_ascending_node, pos_ascending_node_error, semi_major_axis, semi_major_axis_error, parallax, parallax_error, "
          "significance, gof, flags, conf_spectro_period")
# ESA published the solutions of mainly bright sources in the _supp tables (DR4 known issues).
ORBIT_TABLES = ("nss_two_body_orbit", "nss_two_body_orbit_supp", "nss_multiple_orbits", "nss_multiple_orbits_supp")
MASS_TABLES = ("nss_masses", "nss_masses_supp")
# Bits of nss_two_body_orbit.flags that mark a poor fit: large GoF, eccentricity or angle errors, no convergence or covariance, infinite variance.
POOR_FLAGS = sum(1 << bit for bit in (0, 1, 2, 12, 13, 15, 16, 17, 22, 24, 25, 32, 40, 49))
DOUBLE = ("SB2", "AstroSpectroSB2", "EclipsingSpectroSB2")
# Best first. Share whose period matches an independent SB9 orbit within 10 percent (2026-12-10, 844 catalog stars with one): combined and
# double-lined 95-100 percent, SB1 93 percent without a poor flag, OrbitalAlternative 86, Orbital 77 (often the outer orbit of a triple).
STRONG = ("AstroSpectroSB2", "EclipsingSpectroSB2", "SB2", "AstroSpectroSB1", "EclipsingSpectroSB1", "SB1", "SB2ScanAngleK1", "SB1ScanAngleK1", "SB1ScanAngleK12")
WEAK = ("Orbital", "OrbitalAlternative")
STRONG_SIGNIFICANCE = 20
# A DR4 period confirms a DR3 one within 1 percent or 3 combined standard errors.
PERIOD_TOLERANCE, SIGMA = 0.01, 3


def batches(ids):
    ids = sorted(ids)
    return [ids[start:start + BATCH] for start in range(0, len(ids), BATCH)]


def rows_of(query, ids):
    return [row for part in batches(ids) for row in csv.DictReader(io.StringIO(pilot.tap(query.format(ids=",".join(part)))))]


def freeze(stem, queries, rows, note):
    fields = list(dict.fromkeys(key for row in rows for key in row))
    out = io.StringIO()
    writer = csv.DictWriter(out, fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    stem.with_suffix(".csv").write_text(out.getvalue())
    stem.with_suffix(".adql").write_text(f"-- {note} Retrieved 2026-12-10 from {pilot.GAIA_TAP}, CSV, in batches of {BATCH} IDs.\n" + ";\n\n".join(queries) + "\n")


def catalog_stars():
    identities = json.loads((ROOT / "src/data/object-designations.json").read_text())["objects"]
    stars = {}
    for path in sorted((ROOT / "src/data/catalogs").glob("*/stars.csv")):
        for row in review.read_csv(path):
            if row["type"] in review.STELLAR_TYPES:
                stars.setdefault(row["id"], row)
    for star in json.loads((ROOT / "src/data/stellar-companions.json").read_text())["stars"]:
        raw = star.get("raw_astrometry") or {}
        stars.setdefault(star["id"], {**{key: star.get(key) for key in ("id", "name", "type", "spectral_type", "mass_solar")},
                                      "ra_deg": raw.get("ra_deg"), "dec_deg": raw.get("dec_deg"), "parallax_mas": raw.get("parallax_mas")})
    gaia = {}
    for identifier in stars:
        ids = {name.removeprefix("Gaia DR3 ") for name in identities.get(identifier, {}).get("designations", []) if name.startswith("Gaia DR3 ")}
        if len(ids) == 1:
            gaia[identifier] = ids.pop()
    return stars, gaia, identities


def fetch():
    _, gaia, _ = catalog_stars()
    ids = set(gaia.values())
    neighbours = ("SELECT dr3_source_id, source_id, angular_distance, magnitude_difference, probable_match FROM gaiadr4.dr3_neighbourhood "
                  "WHERE probable_match = 'true' AND dr3_source_id IN ({ids})")
    matched = rows_of(neighbours, ids)
    unmatched = ids - {row["dr3_source_id"] for row in matched}
    position = "SELECT source_id, ra, dec, pmra, pmdec, phot_g_mean_mag FROM {table}.gaia_source WHERE source_id IN ({{ids}})"
    old, new = (rows_of(position.format(table=table), unmatched) for table in ("gaiadr3", "gaiadr4"))
    freeze(IDENTITY, [neighbours, position.format(table="gaiadr3"), position.format(table="gaiadr4")],
           [{"kind": kind, **row} for kind, rows in (("neighbour", matched), ("dr3", old), ("dr4", new)) for row in rows],
           f"Probable DR4 matches of the {len(ids)} Gaia DR3 IDs of the catalog stars, and both releases' rows of the IDs without one.")
    sources = {row["source_id"] for row in matched} | unmatched
    queries, rows = [], []
    for table in ORBIT_TABLES:
        query = f"SELECT {SHARED}{', mass_ratio' if 'two_body' in table else ', period2, period2_error, eccentricity2'} FROM gaiadr4.{table} WHERE source_id IN ({{ids}})"
        queries.append(query)
        rows += [{"table": table, **row} for row in rows_of(query, sources)]
    freeze(ORBITS, queries, rows, "Gaia DR4 orbits of those sources.")
    queries, masses = [], []
    for table in MASS_TABLES:
        query = f"SELECT source_id, combination_method, m1_ref, flag, m1, m1_lower, m1_upper, m2, m2_lower, m2_upper, fluxratio FROM gaiadr4.{table} WHERE source_id IN ({{ids}})"
        queries.append(query)
        masses += [{"table": table, **row} for row in rows_of(query, sources)]
    freeze(MASSES, queries, masses, "Gaia DR4 binary masses of those sources.")
    print(f"{len(ids)} DR3 IDs, {len(matched)} probable matches, {len(unmatched)} without; {len(rows)} orbits, {len(masses)} masses")



def number(value):
    return review.number(value)


def excluded():
    """ESA's corrections to nss_two_body_orbit: solutions to reject, and those whose primary and secondary are swapped."""
    return tuple({row["source_id"] for row in review.read_csv(ISSUES / name)} for name in ("esbxtoReject.csv", "esbxtoSwap.csv"))


def dr4_sources(gaia):
    """DR4 source of each DR3 ID under the approved policy, and the reasons of those without one."""
    rows = pilot.rows(IDENTITY.with_suffix(".csv"))
    neighbours, claimed = collections.defaultdict(list), collections.Counter()
    for row in rows:
        if row["kind"] == "neighbour":
            neighbours[row["dr3_source_id"]].append(row)
            claimed[row["source_id"]] += 1
    dr3, dr4 = ({row["source_id"]: row for row in rows if row["kind"] == kind} for kind in ("dr3", "dr4"))
    found, missing = {}, {}
    for source in sorted(set(gaia.values())):
        rule, value = pilot.identity(source, neighbours, claimed, dr3, dr4)
        (found if rule else missing)[source] = value
    return found, missing


def orbit_index():
    reject, swap = excluded()
    orbits = collections.defaultdict(list)
    for row in pilot.rows(ORBITS.with_suffix(".csv")):
        kind = row["solution_type"]
        if not number(row["period"]) or kind.startswith("EclipsingSpectro") and row["source_id"] in reject:
            continue
        if kind.startswith("EclipsingSpectro") and row["source_id"] in swap:
            for suffix in ("", "_error"):
                first, second = f"semi_amplitude_primary{suffix}", f"semi_amplitude_secondary{suffix}"
                row[first], row[second] = row[second], row[first]
        orbits[row["source_id"]].append(row)
    return orbits


def poor(row):
    return bool(int(number(row["flags"]) or 0) & POOR_FLAGS)


def grade(row):
    """strong, weak or None, from the SB9 comparison."""
    if poor(row):
        return None
    strong = row["solution_type"] in STRONG and (number(row["significance"]) or 0) >= STRONG_SIGNIFICANCE or row["solution_type"] in ("AstroSpectroSB2", "EclipsingSpectroSB2")
    return "strong" if strong else "weak" if row["solution_type"] in (*STRONG, *WEAK) and (number(row["significance"]) or 0) >= STRONG_SIGNIFICANCE else None


def best(rows):
    ranked = [row for row in rows if grade(row)]
    return min(ranked, key=lambda row: (grade(row) != "strong", (*STRONG, *WEAK).index(row["solution_type"]))) if ranked else None


def same_period(first, first_error, row):
    period, error = number(row["period"]), number(row["period_error"])
    return abs(period / first - 1) < PERIOD_TOLERANCE or abs(period - first) < SIGMA * math.hypot(first_error or 0, error or 0)


def summary(row):
    keys = {"solution": "solution_type", "periodDays": "period", "periodErrorDays": "period_error", "eccentricity": "eccentricity", "eccentricityError": "eccentricity_error",
            "k1Kms": "semi_amplitude_primary", "k2Kms": "semi_amplitude_secondary", "inclinationDeg": "inclination", "inclinationErrorDeg": "inclination_error",
            "systemicKms": "center_of_mass_velocity", "significance": "significance", "goodnessOfFit": "gof"}
    return {"table": row["table"], "grade": grade(row), **{name: row[key] if name == "solution" else number(row[key]) for name, key in keys.items()}}


def compare(item, rows):
    """DR4's verdict on one adopted DR3 orbit: confirmed, conflict (another period only) or no DR4 orbit."""
    matching = [row for row in rows if same_period(item["periodDays"], item["periodErrorDays"], row)]
    if matching:
        row = best(matching) or min(matching, key=lambda row: poor(row))
        result = {"outcome": "confirmed", "dr4": summary(row), "poorFit": poor(row)}
        if item.get("eccentricity") is not None and (value := number(row["eccentricity"])) is not None:
            error = math.hypot(item.get("eccentricityError") or 0, number(row["eccentricity_error"]) or 0)
            result["eccentricityDifference"] = round(value - item["eccentricity"], 4)
            result["eccentricityAgrees"] = abs(value - item["eccentricity"]) < max(0.02, SIGMA * error)
        return result
    if rows:
        ratio = min((number(row["period"]) / item["periodDays"] for row in rows), key=lambda value: abs(math.log(value)))
        return {"outcome": "different period", "nearestPeriodRatio": round(ratio, 4), "dr4": [summary(row) for row in rows]}
    return {"outcome": "no DR4 orbit"}


def build():
    stars, gaia, identities = catalog_stars()
    found, missing = dr4_sources(gaia)
    orbits = orbit_index()
    masses = collections.defaultdict(list)
    for row in pilot.rows(MASSES.with_suffix(".csv")):
        masses[row["source_id"]].append({key: value for key, value in row.items() if value and key != "source_id"})
    flags = json.loads(review.REVIEW.read_text())
    doubles = json.loads(review.DOUBLE_LINED.read_text())
    shared = collections.Counter(gaia.values())
    of_source = lambda source: orbits.get(found.get(source), [])
    confirmed = {"systemOrbits": [{**{key: item[key] for key in ("systemId", "name", "sourceId", "solution", "periodDays", "eccentricity")}, **compare(item, of_source(item["sourceId"]))}
                                  for item in flags["orbits"]],
                 "doubleLinedCompanions": [{"id": identifier, **{key: item[key] for key in ("name", "sourceId", "solution", "periodDays", "eccentricity")},
                                            **compare(item, of_source(item["sourceId"]))} for identifier, item in doubles["adopted"].items()]}

    # Systems that have no orbit from another catalog, with the checks of author-gaia-flags-review.py.
    systems = json.loads((ROOT / "src/data/stellar-system-identities.json").read_text())["systems"]
    known = {system["systemId"]: system["orbits"] for system in json.loads((ROOT / "src/data/stellar-orbits.json").read_text())["systems"]}
    members, new_systems, held_systems = set(), [], []
    for system in systems:
        components = system["components"]
        members |= {identifier for component in components for identifier in [component["starId"], *component.get("alternateStarIds", [])]}
        if known.get(system["id"]):
            continue
        ids = {component["starId"]: gaia.get(component["starId"]) for component in components}
        rows = [row for source in {source for source in ids.values() if source} for row in of_source(source)]
        row = best(rows)
        if not row:
            continue
        period, reason = number(row["period"]), None
        separation = msc = None
        if len(components) != 2:
            reason = "More than two components, so the orbit's pair is not identified."
        else:
            first, second = (stars.get(component["starId"], {}) for component in components)
            if len({source for source in ids.values() if source}) > 1:
                separation = review.separation_au(first, second)
                reason = None if separation is not None else "Two Gaia sources without astrometry to compare the separation with the orbit."
            else:
                msc = review.msc_separations().get((system["id"].removeprefix("msc-"), *(component.get("label") for component in components)))
                parallax = number(first.get("parallax_mas"))
                separation = msc * 1000 / parallax if msc and parallax and parallax > 0 else None
            if not reason and separation and separation > review.MAXIMUM_SEPARATION_RATIO * review.orbit_axis_au(period):
                reason = f"The pair is {separation:.0f} AU apart, far wider than this {period:.1f}-day orbit, which points to a hidden inner companion."
        reason = reason or review.circularization_problem(period, number(row["eccentricity"]) or 0)
        if not reason and review.sb9_period_conflict(identities.get(components[0]["starId"], {}), period):
            reason = "SB9 gives a different period."
        entry = {"systemId": system["id"], "name": system["name"], "dr4": summary(row)}
        (held_systems if reason else new_systems).append({**entry, **({"reason": reason} if reason else {})})

    # Catalog stars that are in no system: a DR4 orbit means an unlisted companion.
    single, seen = collections.defaultdict(list), set()
    for identifier in sorted(stars):
        source = gaia.get(identifier)
        row = best(of_source(source)) if source and identifier not in members else None
        if not row or found[source] in seen:
            continue
        seen.add(found[source])
        star, period, eccentricity = stars[identifier], number(row["period"]), number(row["eccentricity"]) or 0
        numbers = review.sb9_numbers(identities.get(identifier, {}))
        reason = ("Another catalog star lists the same Gaia source." if shared[source] > 1 else None) or review.circularization_problem(period, eccentricity)
        if not reason and numbers and review.sb9_period_conflict(identities[identifier], period):
            reason = "SB9 gives a different period."
        if not reason and row["solution_type"] in DOUBLE and number(row["semi_amplitude_secondary"]):
            reason = review.double_lined_problem(row, star["spectral_type"], {source}, star["name"])
        previous = next((item for group in flags["singleStarOrbits"].values() for item in group if item["id"] == identifier), None)
        mass = masses.get(found[source], [])
        single["held" if reason else "double-lined" if row["solution_type"] in DOUBLE else grade(row)].append(
            {"id": identifier, "name": star["name"], "spectralType": star["spectral_type"], "dr4": summary(row), "inSb9": bool(numbers), "masses": mass,
             **({"dr3PeriodAgrees": bool(previous["periodDays"]) and same_period(previous["periodDays"], None, row)} if previous else {}), **({"reason": reason} if reason else {})})
    dr3_single = [item["id"] for group in flags["singleStarOrbits"].values() for item in group]
    counts = {
        "starsWithDr3Id": len(gaia), "dr3Sources": len(set(gaia.values())), "dr4Matched": len(found), "dr4Unmatched": len(missing), "sourcesWithDr4Orbit": len(orbits),
        **{name: dict(collections.Counter(item["outcome"] for item in items)) for name, items in confirmed.items()},
        "systemsWithoutOrbit": sum(not known.get(system["id"]) for system in systems), "newSystemOrbits": dict(collections.Counter(item["dr4"]["grade"] for item in new_systems)), "heldSystemOrbits": len(held_systems),
        "singleStars": {name: len(items) for name, items in single.items()},
        "dr3SingleStarOrbits": {"total": len(dr3_single), "stillSingle": sum(identifier not in members for identifier in dr3_single),
                                "dr4SamePeriod": sum(item.get("dr3PeriodAgrees") is True for items in single.values() for item in items),
                                "dr4OtherPeriod": sum(item.get("dr3PeriodAgrees") is False for items in single.values() for item in items)},
    }
    REPORT.write_text(json.dumps({"schemaVersion": 1, "recordedOn": "2026-12-10", "identityPolicy": "pilot.py (approved 2026-12-03)",
                                  "issueLists": {path.name: review.sha256(path) for path in sorted(ISSUES.glob("*.csv"))}, "counts": counts, **confirmed,
                                  "newSystemOrbits": new_systems, "heldSystemOrbits": held_systems, "singleStars": single}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(counts, indent=1))


# Approved on 2026-12-10: what happens to the adopted DR3 double-lined orbits that DR4 does not confirm.
REPLACED = ("HD 45450", "HD 45983", "HD 153234")
ORBIT_WITHDRAWN = ("HD 81157", "Mu Cha")
COMPANION_WITHDRAWN = ("HD 62226", "4 LMi", "HD 115365", "HD 119727")
HELD = {"Tau1 Aqr": "The velocities imply at least 47 solar masses; nss_masses gives 2.4 and 1.8 for this B9V star, so the period is wrong.",
        "HD 33541": "nss_masses combines the orbit into 8.5 and 3.4 solar masses, over three times what an A0V star has."}


def elements(source, chosen):
    """The full frozen row of an orbit in the report, in the form of gaia-flags-review.json."""
    row = next(row for row in orbit_index()[source] if row["table"] == chosen["table"] and row["solution_type"] == chosen["solution"] and number(row["period"]) == chosen["periodDays"])
    keys = {"periodDays": "period", "periodErrorDays": "period_error", "eccentricity": "eccentricity", "eccentricityError": "eccentricity_error", "argumentDeg": "arg_periastron",
            "argumentErrorDeg": "arg_periastron_error", "k1Kms": "semi_amplitude_primary", "k2Kms": "semi_amplitude_secondary", "systemicKms": "center_of_mass_velocity",
            "systemicErrorKms": "center_of_mass_velocity_error", "goodnessOfFit": "gof", "significance": "significance"}
    astrometric = {"inclinationDeg": "inclination", "nodeDeg": "pos_ascending_node", "photocenterAxisMas": "semi_major_axis"} if number(row["inclination"]) is not None else {}
    return {"solution": row["solution_type"], "table": row["table"], **{name: number(row[key]) for name, key in {**keys, **astrometric}.items()}}


def adopt():
    report = json.loads(REPORT.read_text())
    stars, gaia, _ = catalog_stars()
    found, _ = dr4_sources(gaia)
    by_name = {item["name"]: item for item in report["doubleLinedCompanions"]}
    companions, system_orbits, withdrawn, held = {}, [], {}, []

    def companion(identifier, name, spectral_type, source, chosen, double):
        orbit = elements(found[source], chosen)
        companions[identifier] = {"name": name, "sourceId": source, "dr4SourceId": found[source], "spectralType": spectral_type, "doubleLined": double, **orbit}
        if double:
            system_orbits.append({"systemId": f"gaia-{source}", "name": name, "sourceId": source, "dr4SourceId": found[source], **orbit})

    for name in (*REPLACED, *ORBIT_WITHDRAWN, *COMPANION_WITHDRAWN):
        item = by_name[name]
        rows = [row for row in item.get("dr4", []) if row["grade"]]
        previous = {key: item[key] for key in ("solution", "periodDays", "eccentricity")}
        if name in REPLACED:
            chosen = next(row for row in rows if row["solution"] in DOUBLE)
            companion(item["id"], name, stars[item["id"]]["spectral_type"], item["sourceId"], chosen, True)
            action, reason = "orbit replaced", f"Gaia DR4 finds a double-lined orbit of {chosen['periodDays']:.4g} days."
        elif name in ORBIT_WITHDRAWN:
            chosen = next(row for row in rows if row["solution"] in WEAK)
            companion(item["id"], name, stars[item["id"]]["spectral_type"], item["sourceId"], chosen, False)
            action, reason = "orbit withdrawn", f"Gaia DR4 finds only an astrometric orbit of {chosen['periodDays']:.4g} days; the companion stays, without an orbit."
        else:
            action, reason = "companion withdrawn", "Gaia DR4 has no reliable orbit, and the DR3 orbit fitted poorly (goodness of fit 30-48), like all eight DR3 double-lined orbits that SB9 contradicts."
        withdrawn[item["sourceId"]] = {"starId": item["id"], "name": name, "action": action, "reason": reason, "previousDr3Orbit": previous}
    for item in report["singleStars"]["double-lined"]:
        if item["name"] in HELD:
            held.append({"id": item["id"], "name": item["name"], "reason": HELD[item["name"]], "dr4": item["dr4"]})
        else:
            companion(item["id"], item["name"], item["spectralType"], gaia[item["id"]], item["dr4"], True)
    systems = {system["id"]: system for system in json.loads((ROOT / "src/data/stellar-system-identities.json").read_text())["systems"]}
    for item in report["newSystemOrbits"]:
        if item["dr4"]["grade"] == "strong":
            source, = {gaia[component["starId"]] for component in systems[item["systemId"]]["components"] if component["starId"] in gaia}
            system_orbits.append({"systemId": item["systemId"], "name": item["name"], "sourceId": source, "dr4SourceId": found[source], **elements(found[source], item["dr4"])})
    ADOPTED.write_text(json.dumps({"schemaVersion": 1, "decidedOn": "2026-12-10", "pilotReport": REPORT.name,
        "decision": "Correct the adopted Gaia DR3 double-lined orbits that DR4 does not confirm; add a companion to stars with a reliable DR4 double-lined orbit, and an orbit "
                    "from a reliable DR4 solution type to systems without one. Single-lined and purely astrometric companions of other single stars are not adopted.",
        "companions": companions, "orbits": system_orbits, "withdrawnDr3": withdrawn, "held": held}, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(companions)} companions, {len(system_orbits)} orbits, {len(withdrawn)} DR3 orbits withdrawn or replaced, {len(held)} held")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--report", action="store_true")
    arguments = parser.parse_args()
    if arguments.fetch:
        fetch()
    if arguments.fetch or arguments.report:
        build()
    else:
        adopt()
