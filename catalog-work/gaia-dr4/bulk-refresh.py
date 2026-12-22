"""Read-only dry run of the Gaia DR4 bulk refresh (temp/gaia-dr4-plan.md, step 6). It adopts nothing.

Identity follows the approved cross-match policy (pilot.identity), and parallaxes the pilot's acceptance rules.

  python3 catalog-work/gaia-dr4/bulk-refresh.py --fetch   query ESA; rows go to catalog-work/downloads/gaia-dr4-refresh
  python3 catalog-work/gaia-dr4/bulk-refresh.py           write bulk-refresh-20261222.json from those rows
"""

import argparse
import collections
import csv
import hashlib
import importlib.util
import io
import json
import math
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(ROOT / "scripts")]
import pilot  # noqa: E402

spec = importlib.util.spec_from_file_location("system_orbits", HERE / "system-orbits.py")
orbits = importlib.util.module_from_spec(spec)
spec.loader.exec_module(orbits)

spec = importlib.util.spec_from_file_location("component_fill", ROOT / "scripts/author-component-fill.py")
fill = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fill)
from catalog_sources.snapshots import sha256  # noqa: E402

number = pilot.number
DAY = "20261222"
DOWNLOADS = ROOT / "catalog-work/downloads/gaia-dr4-refresh"
RECORDS = ROOT / "src/data/generated/catalog-records"
CATALOGS = ("nearest-1000", "nearest-5000", "naked-eye-stars", "western-constellation-stars", "notable-distant-stars")
BATCH, WORKERS, ATTEMPTS = 1500, 4, 8
NEIGHBOURS = ("SELECT dr3_source_id, source_id, angular_distance, magnitude_difference, probable_match FROM gaiadr4.dr3_neighbourhood "
              "WHERE probable_match = 'true' AND dr3_source_id IN ({ids})")
POSITION = "SELECT source_id, ra, dec, pmra, pmdec, phot_g_mean_mag FROM {table}.gaia_source WHERE source_id IN ({{ids}})"
SOURCE = ("SELECT g.source_id, g.ref_epoch, g.ra, g.dec, g.parallax, g.parallax_error, g.pmra, g.pmra_error, g.pmdec, g.pmdec_error, g.ruwe, "
          "g.astrometry_origin, g.unreliable_astrometry, g.tentative_parallax_bias, g.winning_source_id_astro, g.winning_source_id_phot, g.blended, "
          "g.ipd_frac_multi_peak, g.phot_g_mean_mag, g.bp_rp, g.radial_velocity, g.radial_velocity_error, g.rv_nb_transits, g.rv_invalid_reason, "
          "g.has_systemic_rv, g.rv_assumed_sb2, a.teff_gspphot, a.logg_gspphot, a.lum_flame, a.radius_flame, r.teff_gspspec_calib, r.logg_gspspec_calib, "
          "r.feh_gspspec, r.flags_gspspec, r.lum_flame_spec, r.radius_flame_spec FROM gaiadr4.gaia_source AS g "
          "LEFT JOIN gaiadr4.ap_xp AS a ON a.source_id = g.source_id LEFT JOIN gaiadr4.ap_rvs AS r ON r.source_id = g.source_id WHERE g.source_id IN ({ids})")


def catalog_gaia():
    """The DR3 ID of every star the refreshed catalogs ship."""
    _, gaia, _ = orbits.catalog_stars()
    shipped = {star["id"] for name in CATALOGS for star in json.loads((RECORDS / f"{name}.json").read_text())["stars"]}
    return {identifier: source for identifier, source in gaia.items() if identifier in shipped}


def query_all(jobs):
    """Rows of several (query, ids) jobs, in order. A few batches run at once. The archive is often overloaded, so failed batches
    are retried and finished ones are kept on disk for the next run."""
    def one(task):
        query = task[0].format(ids=",".join(task[1]))
        kept = DOWNLOADS / "batches" / f"{hashlib.sha256(query.encode()).hexdigest()[:16]}.csv"
        for attempt in range(ATTEMPTS if not kept.exists() else 0):
            try:
                text = pilot.tap(query)
                if text.startswith(("source_id", "dr3_source_id", "nss_table")):
                    kept.write_text(text)
                    print("batch done", flush=True)
                    break
            except OSError as error:
                print("retry:", error, flush=True)
            time.sleep(5 * (attempt + 1))
        if not kept.exists():
            raise RuntimeError(f"ESA archive gave no table for: {query[:80]}")
        return list(csv.DictReader(io.StringIO(kept.read_text())))

    parts = [[(query, sorted(ids)[start:start + BATCH]) for start in range(0, len(ids), BATCH)] for query, ids in jobs]
    with ThreadPoolExecutor(WORKERS) as pool:
        futures = [[pool.submit(one, task) for task in tasks] for tasks in parts]
        return [[row for future in group for row in future.result()] for group in futures]


def save(name, query, rows):
    fields = list(dict.fromkeys(key for row in rows for key in row))
    with (DOWNLOADS / f"{name}.csv").open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    (HERE / f"bulk-refresh-{name}-{DAY}.adql").write_text(
        f"-- Retrieved 2026-12-22 from {pilot.GAIA_TAP}, CSV, in batches of {BATCH} IDs. Rows: catalog-work/downloads/gaia-dr4-refresh/{name}.csv\n{query}\n")


def fetch():
    (DOWNLOADS / "batches").mkdir(parents=True, exist_ok=True)
    ids = set(catalog_gaia().values())
    # The cross-match frozen on 2026-12-10 covers nearly every ID; only later ones are queried.
    frozen = pilot.rows(orbits.IDENTITY.with_suffix(".csv"))
    known = {row["dr3_source_id"] if row["kind"] == "neighbour" else row["source_id"] for row in frozen if row["kind"] != "dr4"}
    (matched,) = query_all([(NEIGHBOURS, ids - known)])
    unmatched = ids - known - {row["dr3_source_id"] for row in matched}
    identities = frozen + [{"kind": "neighbour", **row} for row in matched]
    without = ids - {row["dr3_source_id"] for row in identities if row["kind"] == "neighbour"}
    sources = {row["source_id"] for row in identities if row["kind"] == "neighbour" and row["dr3_source_id"] in ids} | without
    old, new, source = query_all([(POSITION.format(table="gaiadr3"), unmatched), (POSITION.format(table="gaiadr4"), unmatched), (SOURCE, sources)])
    save("identity", ";\n".join((NEIGHBOURS, POSITION.format(table="gaiadr3"), POSITION.format(table="gaiadr4"))),
         identities + [{"kind": kind, **row} for kind, found in (("dr3", old), ("dr4", new)) for row in found])
    save("source", SOURCE, source)
    tables = sorted({row["astrometry_origin"] for row in source if row["astrometry_origin"].startswith("nss_")})
    nss_query = ("SELECT '{table}' AS nss_table, source_id, solution_type, parallax, parallax_error, significance, flags "
                 "FROM gaiadr4.{table} WHERE source_id IN ({{ids}})")
    queries = [nss_query.format(table=table) for table in tables]
    nss = query_all([(query, {row["source_id"] for row in source if row["astrometry_origin"] == table}) for query, table in zip(queries, tables)])
    save("nss", ";\n".join(queries), [row for rows in nss for row in rows])
    print(f"{len(ids)} DR3 IDs, {len(ids - known)} not in the frozen cross-match, {len(source)} DR4 sources, NSS tables {tables}")


def rows(name):
    return pilot.rows(DOWNLOADS / f"{name}.csv")


def quality(row, nss):
    """DR4 parallax corrected for its bias, its error and the pilot's quality problems."""
    source, origin = row["source_id"], row["astrometry_origin"]
    problems = []
    if origin.startswith("nss_"):
        solution = nss.get((origin, source), {})
        parallax, error, significance = (number(solution.get(key)) for key in ("parallax", "parallax_error", "significance"))
        if significance is not None and significance < pilot.SIGNIFICANCE_LIMIT:
            problems.append("NSS significance below 5")
    else:
        parallax, error = number(row["parallax"]), number(row["parallax_error"])
        if (number(row["ruwe"]) or 0) >= pilot.RUWE_LIMIT:
            problems.append("RUWE 1.4 or more")
    if row["unreliable_astrometry"] == "true":
        problems.append("unreliable_astrometry")
    if row["winning_source_id_astro"] not in ("", source):
        problems.append("astrometry of a neighbouring source")
    if source in pilot.OVERFITTED or number(row["phot_g_mean_mag"]) is not None and number(row["phot_g_mean_mag"]) < pilot.BRIGHT_LIMIT:
        problems.append("too bright for a trusted DR4 error")
    bias = number(row["tentative_parallax_bias"])
    return parallax if parallax is None or bias is None else parallax - bias, error, problems


def verdict(value, error, now, now_error, problems):
    """(outcome, reason): adopt, disagrees or held."""
    if problems:
        return "held", problems[0]
    if now_error is None:
        return "held", "current value has no uncertainty"
    if error >= now_error:
        return "held", "current value is at least as precise"
    return ("disagrees", "over 3 sigma from the current value") if abs(value - now) > 3 * math.hypot(error, now_error) else ("adopt", None)


def judge_parallax(star, raw, row, nss):
    reference = raw.get("astrometry_ref") or ""
    if "parallax Gaia DR4" in reference:
        return {"outcome": "held", "reason": "already Gaia DR4"}
    parallax, error, problems = quality(row, nss)
    if not parallax or not error:
        return {"outcome": "held", "reason": "no DR4 parallax"}
    if parallax / error < 5:
        problems.append("DR4 parallax S/N below 5")
    if "shared" in reference:
        problems.insert(0, "takes the astrometry of its system")
    now, now_error = raw.get("parallax_mas"), raw.get("parallax_error_mas")
    outcome, reason = verdict(parallax, error, now, now_error, problems) if now else ("held", "no current parallax")
    shown = math.hypot(*(star[key] for key in ("x_pc", "y_pc", "z_pc")))
    return {"outcome": outcome, "reason": reason, "dr4": round(parallax, 4), "dr4Error": round(error, 4), "current": now, "currentError": now_error, "ref": reference,
            "parallaxChangePercent": now and round((now / parallax - 1) * 100, 2), "shownDistanceChangePercent": round((1000 / parallax / shown - 1) * 100, 2),
            "origin": row["astrometry_origin"], "ruwe": number(row["ruwe"])}


def judge_motion(raw, row, nss):
    reference = raw.get("astrometry_ref") or ""
    if "long baseline" in reference:
        return {"outcome": "held", "reason": "long-baseline proper motion is kept"}
    if row["astrometry_origin"].startswith("nss_") or not row["pmra"]:
        return {"outcome": "held", "reason": "no single-star DR4 proper motion"}
    _, _, problems = quality(row, nss)
    if "shared" in reference:
        problems.insert(0, "takes the astrometry of its system")
    results = []
    for axis, key in (("pm_ra_cosdec_masyr", "pmra"), ("pm_dec_masyr", "pmdec")):
        if raw.get(axis) is None:
            return {"outcome": "held", "reason": "no current proper motion"}
        value, error = number(row[key]), number(row[f"{key}_error"])
        results.append((*verdict(value, error, raw[axis], raw.get("pm_ra_error_masyr" if key == "pmra" else "pm_dec_error_masyr"), problems), value - raw[axis]))
    outcome, reason, _ = min(results, key=lambda item: ("held", "disagrees", "adopt").index(item[0]))
    return {"outcome": outcome, "reason": reason, "changeMasyr": round(math.hypot(results[0][2], results[1][2]), 3)}


def judge_velocity(raw, row):
    value, error = number(row["radial_velocity"]), number(row["radial_velocity_error"])
    now, reference = raw.get("radial_velocity_kms"), raw.get("radial_velocity_ref") or ""
    if value is None or error is None:
        return {"outcome": "held", "reason": "no DR4 radial velocity"}
    if reference.startswith("Gaia DR4"):
        return {"outcome": "held", "reason": "already Gaia DR4"}
    problems = [reason for reason, found in (("shared or systemic value is kept", "shared" in reference or "proxy" in reference or "systemic" in reference),
                                             ("DR4 marks a double-lined star", row["rv_assumed_sb2"] == "true")) if found]
    if now is None:
        outcome, reason = ("held", problems[0]) if problems else ("fill", None)
    else:
        outcome, reason = verdict(value, error, now, raw.get("radial_velocity_error_kms"), problems)
    return {"outcome": outcome, "reason": reason, "dr4": round(value, 2), "dr4Error": round(error, 2), "current": now,
            "currentError": raw.get("radial_velocity_error_kms"), "ref": reference}


def judge_physical(star, row, parallax, columns):
    """Blank fields DR4 could fill, under the rules of author-component-fill.py (gaia_parameters). Light from neighbours is judged only by
    DR4's own blend flags here, so the counts are upper limits."""
    kind = fill.colour_type(row) if row["bp_rp"] else None
    if star["type"] != "star" or not kind:
        return {}
    colour, giant = kind[0], kind[1] or fill.evolved(star)
    photometric, spectroscopic = number(row["teff_gspphot"]), number(row["teff_gspspec_calib"])
    flags = (row["flags_gspspec"] or "9" * 13)[:13]
    agreeing = bool(photometric and spectroscopic and abs(photometric / spectroscopic - 1) <= fill.AGREEMENT)
    if agreeing:
        temperature, suffix = (spectroscopic, "_spec") if spectroscopic < 6000 else (photometric, "")
    elif spectroscopic and colour > .95 and sum(int(digit) if digit.isdigit() else 9 for digit in flags) <= 3:
        temperature, suffix = spectroscopic, "_spec"
    elif photometric and -.03 < colour < .95 and 5300 < photometric < 10000:
        temperature, suffix = photometric, ""
    else:
        return {}
    blended = row["blended"] == "true" or row["winning_source_id_phot"] not in ("", row["source_id"]) or (number(row["ipd_frac_multi_peak"]) or 0) > 10
    if blended or not giant and abs(temperature / fill.np.interp(colour, *zip(*columns)) - 1) > .12 or fill.contradicts_class(temperature, star["spectral_type"], .15):
        return {}
    found = {}
    if star["temperature_k"] is None:
        found["temperature_k"] = round(temperature)
    if star["temperature_k"] and abs(temperature / star["temperature_k"] - 1) > fill.AGREEMENT:
        return found
    iron = number(row["feh_gspspec"])
    if star["metallicity_dex"] is None and iron is not None and flags == "0" * 13 and 4000 <= (spectroscopic or 0) <= 7000:
        found["metallicity_dex"] = round(iron, 3)
    if (agreeing or not suffix and colour < .95) and (number(row["ruwe"]) or 99) <= pilot.RUWE_LIMIT and abs(parallax.get("shownDistanceChangePercent", 99)) <= 5:
        for field, column in (("luminosity_solar", "lum_flame"), ("radius_solar", "radius_flame")):
            if star[field] is None and (value := number(row[f"{column}{suffix}"])):
                found[field] = value
    return found


def build():
    number_of = collections.Counter
    gaia = catalog_gaia()
    owners = collections.defaultdict(list)
    for identifier, source in gaia.items():
        owners[source].append(identifier)
    neighbours, claimed = collections.defaultdict(list), number_of()
    identities = rows("identity")
    for row in identities:
        if row["kind"] == "neighbour":
            neighbours[row["dr3_source_id"]].append(row)
            claimed[row["source_id"]] += 1
    dr3, dr4 = ({row["source_id"]: row for row in identities if row["kind"] == kind} for kind in ("dr3", "dr4"))
    source_rows = {row["source_id"]: row for row in rows("source")}
    nss = {(row["nss_table"], row["source_id"]): row for row in rows("nss")}
    columns = sorted({row[5]: row[2] for row in fill.mean_sequence() if row[5] is not None and row[1][0] in "AFGKM"}.items())
    stars, catalogs = {}, collections.defaultdict(list)
    for name in CATALOGS:
        for star in json.loads((RECORDS / f"{name}.json").read_text())["stars"]:
            if star["type"] in orbits.review.STELLAR_TYPES and star["id"] != "sun":
                stars.setdefault(star["id"], star)
                catalogs[star["id"]].append(name)
    results = {}
    for identifier, star in stars.items():
        entry = {"name": star["name"], "catalogs": catalogs[identifier]}
        results[identifier] = entry
        source = gaia.get(identifier)
        if source is None:
            entry["identity"] = "no Gaia DR3 ID"
            continue
        rule, value = pilot.identity(source, neighbours, claimed, dr3, dr4)
        if rule is None or value not in source_rows:
            entry["identity"] = "held: " + (value if rule is None else "no DR4 row")
            continue
        if len(owners[source]) > 1:
            entry["identity"] = "held: one DR3 ID on several records"
            continue
        row, raw = source_rows[value], star.get("raw_astrometry") or {}
        entry.update(identity=rule, dr4SourceId=value, parallax=judge_parallax(star, raw, row, nss), properMotion=judge_motion(raw, row, nss), radialVelocity=judge_velocity(raw, row))
        entry["blankFields"] = judge_physical(star, row, entry["parallax"], columns)

    def summary(entries):
        tally = {"stars": len(entries), "identity": number_of("matched" if e["identity"].startswith("rule") else e["identity"].split(" mas away")[0] if "mas away" not in e["identity"] else "held: same ID out of limits" for e in entries)}
        for key in ("parallax", "properMotion", "radialVelocity"):
            judged = [e[key] for e in entries if key in e]
            tally[key] = {"outcomes": number_of(j["outcome"] for j in judged), "heldReasons": dict(number_of(j["reason"] for j in judged if j["outcome"] == "held").most_common())}
        moved = [e["parallax"] for e in entries if e.get("parallax", {}).get("outcome") == "adopt"]
        if moved:
            shifts = [abs(j["shownDistanceChangePercent"]) for j in moved]
            tally["parallax"]["adoptEffect"] = {"medianErrorRatio": round(statistics.median(j["dr4Error"] / j["currentError"] for j in moved), 2), "medianDistanceChangePercent": round(statistics.median(shifts), 2),
                                                **{f"over{limit}Percent": sum(shift > limit for shift in shifts) for limit in (1, 5, 10, 20)}}
        tally["blankFields"] = number_of(field for e in entries for field in e.get("blankFields", {}))
        return tally

    counts = {name: summary([e for e in results.values() if name in e["catalogs"]]) for name in CATALOGS}
    counts["allUnique"] = summary(list(results.values()))
    (DOWNLOADS / "objects.json").write_text(json.dumps(results, ensure_ascii=False))
    # The committed report keeps the counts and the parallaxes that need a look: over 3 sigma or 5 percent from the current value.
    review = {key: {"name": e["name"], "catalogs": e["catalogs"], "dr4SourceId": e["dr4SourceId"], **e["parallax"]} for key, e in results.items()
              if e.get("parallax", {}).get("outcome") == "disagrees" or e.get("parallax", {}).get("outcome") == "adopt" and abs(e["parallax"]["shownDistanceChangePercent"]) > 5}
    (HERE / f"bulk-refresh-{DAY}.json").write_text(json.dumps({
        "schemaVersion": 1, "recordedOn": "2026-12-22", "status": "Dry run. Nothing is adopted.", "allObjects": "catalog-work/downloads/gaia-dr4-refresh/objects.json",
        "rows": {path.name: sha256(path) for path in sorted(DOWNLOADS.glob("*.csv"))}, "counts": counts, "parallaxesToReview": review}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(counts, indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    if parser.parse_args().fetch:
        fetch()
    build()
