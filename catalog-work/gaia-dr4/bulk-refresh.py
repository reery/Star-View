"""Read-only dry run of the Gaia DR4 bulk refresh (temp/gaia-dr4-plan.md, step 6), and the selection approved from it.

Identity follows the approved cross-match policy (pilot.identity), and parallaxes the pilot's acceptance rules.

  python3 catalog-work/gaia-dr4/bulk-refresh.py --fetch   query ESA; rows go to catalog-work/downloads/gaia-dr4-refresh
  python3 catalog-work/gaia-dr4/bulk-refresh.py           write bulk-refresh-20261222.json from those rows
  python3 catalog-work/gaia-dr4/bulk-refresh.py --review-large-changes   write large-changes-20261222.json (verdicts, nothing adopted)
  python3 catalog-work/gaia-dr4/bulk-refresh.py --fetch-physical         query neighbours and write adopted-physical-20261222.json (--adopt-physical: offline)
  python3 catalog-work/gaia-dr4/bulk-refresh.py --adopt-large-changes    write adopted-parallaxes-20261222.json from the recommended verdicts
  python3 catalog-work/gaia-dr4/bulk-refresh.py --adopt   write adopted-bulk-20261222.csv, which scripts/catalog_sources/gaia_dr4.py applies

The report describes the catalogs of commit BASELINE. Rebuilt after the adoption it gives other counts, so --adopt reads the
frozen per-star results and the catalog rows of that commit.
"""

import argparse
import collections
import csv
import hashlib
import importlib.util
import io
import json
import math
import re
import statistics
import subprocess
import sys
import time
import urllib.request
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
BASELINE = "7975b7f"
BATCH, WORKERS, ATTEMPTS = 1500, 4, 8
ADOPTED = HERE / f"adopted-bulk-{DAY}.csv"
MOTION = ("pm_ra_cosdec_masyr", "pm_ra_error_masyr", "pm_dec_masyr", "pm_dec_error_masyr")
VELOCITY = ("radial_velocity_kms", "radial_velocity_error_kms")
ADOPTED_FIELDS = ("star_id", "dr3_source_id", "dr4_source_id", "astrometry_origin", "parallax_mas", "parallax_error_mas", "parallax_bias_mas",
                  "replaced_parallax_mas", "replaced_parallax_error_mas", *MOTION, *(f"replaced_{key}" for key in MOTION), *VELOCITY, *(f"replaced_{key}" for key in VELOCITY))
# As in nearby-systems.py, approved 2026-12-05.
GOF_LIMIT, RVS_COMPANION_ARCSEC, RVS_COMPANION_DELTA_G = 4, 1.8, 3
VELOCITY_QUALITY = "SELECT source_id, rv_renormalised_gof FROM gaiadr4.gaia_source WHERE source_id IN ({ids})"
# Uploaded (stars): source_id, ra, dec and G of each star; a join on an ID list times out.
VELOCITY_NEIGHBOURS = ("SELECT u.source_id, g.source_id AS neighbour_id, g.phot_g_mean_mag - u.g AS delta_g, DISTANCE(u.ra, u.dec, g.ra, g.dec) * 3600 AS separation_arcsec "
                       "FROM TAP_UPLOAD.stars AS u JOIN gaiadr4.gaia_source AS g ON DISTANCE(u.ra, u.dec, g.ra, g.dec) < 0.0005 WHERE g.source_id <> u.source_id")
# The spectrum window of the component fill (3.5 arcsec).
WINDOW_NEIGHBOURS = VELOCITY_NEIGHBOURS.replace("0.0005", "0.00097222")
SOLAR_RADII_PER_AU = 215
PHYSICAL = HERE / f"adopted-physical-{DAY}.json"
LARGE = HERE / f"adopted-parallaxes-{DAY}.json"
NEARBY = HERE / "adopted-distances-20261216.json"
LARGE_DR3 = "SELECT source_id, parallax, parallax_error, ruwe FROM gaiadr3.gaia_source WHERE source_id IN ({ids})"
GEOMETRIC = "geometric posterior median distance"
DEFAULT_METHODS = {"Bailer-Jones EDR3 geometric posterior median", "inverse SIMBAD compiled parallax"}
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


def blank_fields():
    """What DR4 could fill for single stars, before the neighbour check, with the current distances. Components of multiple stars were judged by
    author-component-fill.py on 2026-12-10, distant stars are hand-authored, and an unresolved binary's light describes no single star."""
    pool = {identifier for system in json.loads((ROOT / "src/data/stellar-system-identities.json").read_text())["systems"] for component in system["components"]
            for identifier in [component["starId"], *component.get("alternateStarIds", [])]}
    pool |= {star["id"] for star in json.loads((ROOT / "src/data/stellar-companions.json").read_text())["stars"]}
    results = json.loads((DOWNLOADS / "objects.json").read_text())
    source_rows, nss = {row["source_id"]: row for row in rows("source")}, {(row["nss_table"], row["source_id"]): row for row in rows("nss")}
    columns = sorted({row[5]: row[2] for row in fill.mean_sequence() if row[5] is not None and row[1][0] in "AFGKM"}.items())
    found = {}
    for name in CATALOGS[:-1]:
        objects = json.loads((ROOT / f"src/data/catalogs/{name}/provenance.json").read_text())["objects"]
        provenance = objects if isinstance(objects, dict) else {item["id"]: item for item in objects}
        with (ROOT / f"src/data/catalogs/{name}/stars.csv").open(newline="") as handle:
            stored = {row["id"]: row for row in csv.DictReader(handle)}
        for star in json.loads((RECORDS / f"{name}.json").read_text())["stars"]:
            entry, details = results.get(star["id"]), provenance.get(star["id"], {})
            kind = details.get("simbadType") or details.get("sourceType") or ""
            if star["id"] in pool or star["id"] in found or not entry or not entry["identity"].startswith("rule") or kind.startswith(("**", "SB*", "EB")):
                continue
            row = source_rows[entry["dr4SourceId"]]
            parallax, _, _ = quality(row, nss)
            distance = math.hypot(*(star[key] for key in ("x_pc", "y_pc", "z_pc")))
            fields = judge_physical(star, row, {"shownDistanceChangePercent": (1000 / parallax / distance - 1) * 100} if parallax else {}, columns)
            withheld = details.get("withheldSourceValues") or {}
            fields = {field: value for field, value in fields.items() if field not in withheld
                      and not stored.get(star["id"], {}).get(field)  # the app hides it on purpose (Alpha For B's class estimate)
                      and not (field == "metallicity_dex" and re.match(r"(?:e?sd|[dkg])?M", star["spectral_type"] or ""))}
            if fields:
                found[star["id"]] = (star, row, fields)
    return found


def adopt_physical(refresh):
    """Fill blank temperatures, luminosities, radii and [Fe/H] of single stars from Gaia DR4 (approved on 2026-12-22), under the rules of
    author-component-fill.py. With a neighbour less than 2.5 mag fainter within 3.5 arcsec only a temperature on which both DR4 methods agree is used.
    No [Fe/H] for M stars. A value never replaces another."""
    found = blank_fields()
    if PHYSICAL.exists() and json.loads(PHYSICAL.read_text())["objects"].keys() - found.keys():
        raise SystemExit("The catalogs already have these values. Restore the catalogs from before the adoption to select again.")
    if refresh:
        stars = sorted((row["source_id"], row["ra"], row["dec"], row["phot_g_mean_mag"]) for _, row, _ in found.values())
        save("physical-neighbours", WINDOW_NEIGHBOURS, neighbours_of(stars, WINDOW_NEIGHBOURS))
    near = {row["source_id"] for row in rows("physical-neighbours") if number(row["delta_g"]) is None or number(row["delta_g"]) < fill.NEIGHBOUR_DELTA_G}
    dr3, objects, dropped = catalog_gaia(), {}, collections.Counter()
    for identifier, (star, row, fields) in sorted(found.items()):
        photometric, spectroscopic = number(row["teff_gspphot"]), number(row["teff_gspspec_calib"])
        agreeing = bool(photometric and spectroscopic and abs(photometric / spectroscopic - 1) <= fill.AGREEMENT)
        if row["source_id"] in near:
            dropped.update(field for field in fields if field != "temperature_k" or not agreeing)
            fields = {field: value for field, value in fields.items() if field == "temperature_k" and agreeing}
        if not fields:
            continue
        spectral = (spectroscopic < 6000 if agreeing else photometric is None or not (number(row["bp_rp"]) < .95)) if spectroscopic else False
        objects[identifier] = {"name": star["name"], "dr3SourceId": dr3[identifier], "dr4SourceId": row["source_id"], "table": "ap_rvs" if spectral else "ap_xp",
                               "values": {field: fill.significant(value, 4) if field in ("luminosity_solar", "radius_solar") else float(value) for field, value in fields.items()}}
    counts = collections.Counter(field for item in objects.values() for field in item["values"])
    PHYSICAL.write_text(json.dumps({"schemaVersion": 1, "decidedOn": "2026-12-22", "decision": " ".join(adopt_physical.__doc__.split()),
                                    "counts": {"stars": len(objects), **counts}, "droppedForNeighbour": dropped, "objects": objects}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({"candidates": len(found), "stars": len(objects), **counts, "droppedForNeighbour": dropped}))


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


def velocity_ids():
    """DR4 sources whose velocity the dry run would adopt or fill."""
    return {entry["dr4SourceId"] for entry in json.loads((DOWNLOADS / "objects.json").read_text()).values()
            if entry.get("radialVelocity", {}).get("outcome") in ("adopt", "fill")}


def fetch_velocity_quality():
    ids = velocity_ids()
    (found,) = query_all([(VELOCITY_QUALITY, ids)])
    save("velocity-quality", VELOCITY_QUALITY, found)
    stars = sorted((row["source_id"], row["ra"], row["dec"], row["phot_g_mean_mag"]) for row in rows("source") if row["source_id"] in ids)
    parts = [stars[start:start + BATCH] for start in range(0, len(stars), BATCH)]
    with ThreadPoolExecutor(2) as pool:
        neighbours = [row for part in pool.map(neighbours_of, parts) for row in part]
    save("velocity-neighbours", VELOCITY_NEIGHBOURS, neighbours)
    print(f"{len(found)} fits, {len(neighbours)} neighbours of {len(stars)} stars")


def neighbours_of(stars, query=None):
    """DR4 sources near the uploaded stars, by default within 1.8 arcsec. Like query_all, it retries and keeps finished batches."""
    query = query or VELOCITY_NEIGHBOURS
    kept = DOWNLOADS / "batches" / f"neighbours-{hashlib.sha256(repr((query, stars)).encode()).hexdigest()[:16]}.csv"
    fields = "".join(f'<FIELD name="{name}" datatype="{kind}"/>' for name, kind in (("source_id", "long"), ("ra", "double"), ("dec", "double"), ("g", "double")))
    table = "".join("<TR>" + "".join(f"<TD>{value}</TD>" for value in star) + "</TR>" for star in stars)
    votable = ('<?xml version="1.0"?><VOTABLE version="1.3" xmlns="http://www.ivoa.net/xml/VOTable/v1.3"><RESOURCE><TABLE name="stars">'
               f"{fields}<DATA><TABLEDATA>{table}</TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>")
    parameters = {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": query, "UPLOAD": "stars,param:stars"}
    boundary = "star-view-upload"
    body = "".join(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n' for name, value in parameters.items())
    body += f'--{boundary}\r\nContent-Disposition: form-data; name="stars"; filename="stars.vot"\r\nContent-Type: application/x-votable+xml\r\n\r\n{votable}\r\n--{boundary}--\r\n'
    for attempt in range(ATTEMPTS if not kept.exists() else 0):
        try:
            request = urllib.request.Request(pilot.GAIA_TAP, body.encode(), {"Content-Type": f"multipart/form-data; boundary={boundary}"})
            text = urllib.request.urlopen(request, timeout=600).read().decode()
            if text.startswith("source_id"):
                kept.write_text(text)
                break
            print("no table:", text[:300], flush=True)
        except OSError as error:
            print("retry:", error, flush=True)
        time.sleep(5 * (attempt + 1))
    return list(csv.DictReader(io.StringIO(kept.read_text())))


def velocity_problems():
    """The criteria approved on 2026-12-05 (nearby-systems.py): a clean RVS fit and no companion's light in the RVS window.
    None until both tables are there."""
    if not all((DOWNLOADS / f"{name}.csv").exists() for name in ("velocity-quality", "velocity-neighbours")):
        return None
    problems = {row["source_id"]: "RVS fit not clean" for row in rows("velocity-quality") if (number(row["rv_renormalised_gof"]) or 0) >= GOF_LIMIT}
    checked = {row["source_id"] for row in rows("velocity-quality")}
    problems.update({source: "RVS fit not checked" for source in velocity_ids() - checked})
    for row in rows("velocity-neighbours"):
        contrast = number(row["delta_g"])
        if float(row["separation_arcsec"]) < RVS_COMPANION_ARCSEC and (contrast is None or contrast < RVS_COMPANION_DELTA_G):
            problems[row["source_id"]] = "companion in the RVS window"
    return problems


def fetch_large_changes():
    review = large_changes()
    dr3 = catalog_gaia()
    (found,) = query_all([(LARGE_DR3, {dr3[identifier] for identifier in review})])
    save("large-changes-dr3", LARGE_DR3, found)


def large_changes():
    return {identifier: item for identifier, item in json.loads((HERE / f"bulk-refresh-{DAY}.json").read_text())["parallaxesToReview"].items()
            if abs(item["shownDistanceChangePercent"]) > 5}


# Decided one by one on 2026-12-22, with the evidence in docs/catalog-sourcing.md.
REVIEWED_HOLDS = {"hip-18614": "contradicts the star's size, brightness and nebula"}


def review_large():
    """Verdicts for the parallaxes that move the shown distance by more than 5 percent. It adopts nothing. A clean, more precise DR4 value is
    recommended unless one of these speaks against it, in this order: a hold decided star by star, a hand-authored distant star, an earlier hold, a reviewed distance or motion,
    a yellow supergiant (user decision on Wezen, 2026-12-21), a star larger than about 1 au whose photocentre moves, a move away from a Hipparcos 2007
    parallax (signal-to-noise of at least 5) that DR4 contradicts by over 3 sigma, two clean Gaia releases that differ by over 5 sigma without support
    from Hipparcos, or an absolute magnitude that no longer fits a dwarf's type."""
    review, dr3 = large_changes(), catalog_gaia()
    ruwe = {row["source_id"]: number(row["ruwe"]) for row in rows("large-changes-dr3")}
    hipparcos = {row["HIP"]: row for row in pilot.rows(ROOT / "catalog-work/naked-eye-stars/hipparcos.csv")}
    earlier = {identifier for day in ("20261203", "20261210") for item in json.loads((HERE / f"adopted-parallaxes-{day}.json").read_text())["held"]
               for identifier in item.get("starIds", [item.get("id")])}
    settled = {identifier for bundle in json.loads(pilot.SHARED_REVIEW.read_text())["objects"].values() if {"parallax_mas", "x_pc"} & bundle["values"].keys() for identifier in bundle["starIds"]}
    settled |= {identifier for path in ("star-systems/reviewed-constellation-motion.json", "famous-cluster-stars/motion-review.json")
                for system in json.loads((ROOT / "catalog-work" / path).read_text())["systems"] for identifier in system["expectedInputs"]}
    stars = {}
    for name in CATALOGS:
        for star in json.loads((RECORDS / f"{name}.json").read_text())["stars"]:
            stars.setdefault(star["id"], star)
        objects = json.loads((ROOT / f"src/data/catalogs/{name}/provenance.json").read_text())["objects"]
        for identifier, entry in objects.items() if isinstance(objects, dict) else ((item["id"], item) for item in objects):
            if (entry.get("adoptedDistance") or {}).get("method") not in (None, *DEFAULT_METHODS) or "reviewedDistance" in entry or "nearbyAdmission" in entry:
                settled.add(identifier)
    sequence = {row[1]: row[0] for row in fill.mean_sequence()}
    verdicts = {}
    for identifier, item in review.items():
        star = stars[identifier]
        spectrum, radius = star["spectral_type"] or "", star["radius_solar"]
        class_ = next(iter(re.findall(r"[OBAFGKM]", spectrum)), "")
        luminosity = next(iter(re.findall(r"Ia|Ib|II(?!I)|III|IV|V", spectrum)), "")
        supergiant = luminosity in ("Ia", "Ib") or bool(re.search(r"(?<![IV])I(?![IV])", spectrum))
        shown, new = math.hypot(*(star[key] for key in ("x_pc", "y_pc", "z_pc"))), 1000 / item["dr4"]
        own = next((hipparcos[name[4:]] for name in star["designations"] if name.startswith("HIP ") and name[4:] in hipparcos), None)
        value, error = (float(own["Plx"]), float(own["e_Plx"])) if own else (None, None)
        sigma = own and (item["dr4"] - value) / math.hypot(item["dr4Error"], error)
        useful = bool(own) and 0 < error <= 0.2 * value
        closer = bool(own) and abs(item["dr4"] - value) < abs(item["current"] - value)
        quality3 = ruwe.get(dr3[identifier])
        change = (item["dr4"] - item["current"]) / math.hypot(item["dr4Error"], item["currentError"])
        dwarf = re.search(r"[OBAFGKM]\d", spectrum) if luminosity == "V" and star["absolute_mag"] is not None else None
        expected = sequence.get(dwarf[0] + "V") if dwarf else None
        offsets = expected is not None and [abs(star["absolute_mag"] - 5 * math.log10(distance / shown) - expected) for distance in (shown, new)]
        hold = (REVIEWED_HOLDS[identifier] if identifier in REVIEWED_HOLDS else "hand-authored distant star" if "notable-distant-stars" in item["catalogs"] else "held by an earlier review" if identifier in earlier
                else "reviewed distance or motion" if identifier in settled else "yellow supergiant" if supergiant and class_ in ("F", "G")
                else "large star, its photocentre moves" if radius and radius * new / shown > SOLAR_RADII_PER_AU
                or not radius and (supergiant and class_ in ("K", "M") or luminosity != "V" and re.match(r"C|S|M[5-9]", spectrum))
                else "contradicts Hipparcos and moves away from it" if useful and abs(sigma) >= 3 and not closer
                else "two clean Gaia releases disagree" if quality3 and quality3 < pilot.RUWE_LIMIT and abs(change) >= 5 and not (useful and abs(sigma) < 3 and closer)
                else "no longer fits its dwarf type" if offsets and offsets[1] > 2 and offsets[1] > offsets[0] + 0.2 else None)
        basis = ("orbit or acceleration solution" if item["origin"].startswith("nss_") else "DR3 fit quality unknown" if quality3 is None
                 else "DR3 disturbed, DR4 clean" if quality3 >= pilot.RUWE_LIMIT else "both clean, DR4 more precise")
        verdicts[identifier] = {"name": item["name"], "spectralType": star["spectral_type"], "verdict": "hold" if hold else "adopt", "reason": hold or basis,
                                **{key: item[key] for key in ("dr4SourceId", "current", "currentError", "dr4", "dr4Error", "shownDistanceChangePercent", "origin")},
                                "dr3Ruwe": quality3 and round(quality3, 2), "hipparcos2007": own and [value, error], "dr4MinusHipparcosSigma": own and round(sigma, 1)}
    counts = collections.Counter((item["verdict"], item["reason"]) for item in verdicts.values())
    recommended = [identifier for identifier, item in verdicts.items() if item["verdict"] == "adopt"]
    summary = {"adopt": len(recommended), "hold": len(verdicts) - len(recommended), "reasons": {f"{verdict}: {reason}": count for (verdict, reason), count in counts.most_common()},
               "adoptWithLuminosityOrRadius": sum(bool(stars[key]["luminosity_solar"] or stars[key]["radius_solar"]) for key in recommended),
               "adoptWithMassOrAge": sum(any((stars[key]["mass_solar"], stars[key]["age_gyr"], (stars[key].get("stellar_observations") or {}).get("mass_model"))) for key in recommended),
               "adoptOver20Percent": sum(abs(verdicts[key]["shownDistanceChangePercent"]) > 20 for key in recommended)}
    (HERE / f"large-changes-{DAY}.json").write_text(json.dumps({"schemaVersion": 1, "recordedOn": "2026-12-22", "status": "Review only. Nothing is adopted.",
        "criteria": " ".join(review_large.__doc__.split()), "counts": summary, "objects": verdicts}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(summary, indent=1))


def adopt_large():
    """The 452 parallaxes review_large recommends, approved on 2026-12-22, in the form of the earlier reviewed adoptions. The six nearby stars
    join the reviewed nearby distances, which recalculate their brightness-based masses and radii."""
    verdicts, dr3 = json.loads((HERE / f"large-changes-{DAY}.json").read_text())["objects"], catalog_gaia()
    review, source_rows = large_changes(), {row["source_id"]: row for row in rows("source")}
    nearby = json.loads(NEARBY.read_text())
    nearby["objects"] = [item for item in nearby["objects"] if item.get("decidedOn") != "2026-12-22"]
    objects = []
    for identifier, item in verdicts.items():
        if item["verdict"] != "adopt":
            continue
        source = source_rows[item["dr4SourceId"]]
        bias = round(number(source["tentative_parallax_bias"]) or 0, 4)
        replaces = {"parallaxMas": item["current"], "parallaxErrorMas": item["currentError"]}
        if review[identifier]["catalogs"] == ["nearest-5000"]:
            nearby["objects"].append({"starId": identifier, "name": item["name"], "decidedOn": "2026-12-22", "parallaxMas": item["dr4"], "parallaxErrorMas": item["dr4Error"],
                                      "reference": f"Gaia DR4 {item['dr4SourceId']} ({item['origin']}; corrected by tentative_parallax_bias {bias:+.4f} mas)",
                                      "kind": "gaia-dr4", "basis": f"Gaia DR4 is more precise and its fit is clean ({item['reason']}).", "replaces": replaces})
            continue
        own, value = item["hipparcos2007"], item["dr4"]
        sigma = lambda other, error: round((value - other) / math.hypot(item["dr4Error"], error), 2)
        objects.append({"starIds": [identifier], "name": item["name"], "set": "larger distance change", "dr3SourceId": dr3[identifier], "dr4SourceId": item["dr4SourceId"],
                        "astrometryOrigin": item["origin"], "parallaxMas": value, "parallaxErrorMas": item["dr4Error"], "tentativeParallaxBiasMas": bias,
                        "agreesWithHipparcosSigma": own and sigma(*own), "agreesWithReplacedSigma": sigma(item["current"], item["currentError"]),
                        "hipparcosParallaxMas": own and own[0], "basis": item["reason"], "shownDistanceChangePercent": item["shownDistanceChangePercent"],
                        "replaces": {**replaces, "astrometryRef": review[identifier]["ref"]}})
    LARGE.write_text(json.dumps({"schemaVersion": 1, "decidedOn": "2026-12-22", "report": f"large-changes-{DAY}.json",
        "decision": "Adopt the bias-corrected Gaia DR4 parallax of the recommended stars, whose shown distance changes by more than 5 percent.",
        "scope": "The distance enters before the physical values. Gaia DR3 FLAME luminosity and radius are rescaled to it and FLAME mass and age withheld; model masses, ages and "
                 "radii that rest on a Hipparcos distance are withheld where that distance differs by over 10 percent.", "objects": objects}, indent=1, ensure_ascii=False) + "\n")
    NEARBY.write_text(json.dumps(nearby, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(objects)} reviewed parallaxes, {len(verdicts) and sum(i.get('decidedOn') == '2026-12-22' for i in nearby['objects'])} nearby distances")


def adopt():
    """The selection approved on 2026-12-22: parallaxes that move the shown distance by at most 5 percent, proper motions that change by at
    most 1 mas/yr, and radial velocities of stars up to 6,500 K (replacing one DR4 agrees with, or filling a blank with an error up to 2 km/s).
    A velocity also needs a clean RVS fit and no companion in the RVS window. Reviewed values stay: literature bundles, reviewed or group distances, the hand-authored distant stars and velocities withheld on purpose."""
    results = json.loads((DOWNLOADS / "objects.json").read_text())
    show = lambda path: subprocess.run(["git", "show", f"{BASELINE}:{path}"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    records, provenance = {}, collections.defaultdict(list)
    for name in ("nearest-100", *CATALOGS):
        for row in csv.DictReader(io.StringIO(show(f"src/data/catalogs/{name}/stars.csv"))):
            records.setdefault(row["id"], (name, row))
        objects = json.loads(show(f"src/data/catalogs/{name}/provenance.json"))["objects"]
        for identifier, entry in objects.items() if isinstance(objects, dict) else ((item["id"], item) for item in objects):
            provenance[identifier].append(entry)
    temperature = {}
    for name in CATALOGS:
        for star in json.loads((RECORDS / f"{name}.json").read_text())["stars"]:
            temperature.setdefault(star["id"], star["temperature_k"])
    bundles = {identifier: bundle["values"] for bundle in json.loads(pilot.SHARED_REVIEW.read_text())["objects"].values() for identifier in bundle["starIds"]}
    # A reviewed common motion was calculated from the exact astrometry of its members.
    reviewed_motion = {identifier for path in ("star-systems/reviewed-constellation-motion.json", "famous-cluster-stars/motion-review.json")
                       for system in json.loads((ROOT / "catalog-work" / path).read_text())["systems"] for identifier in system["expectedInputs"]}
    # Stars an earlier decision held one by one.
    earlier = lambda name: {identifier for item in json.loads((HERE / name).read_text()).get("held", []) for identifier in item.get("starIds", [item.get("id")])}
    held_parallax = earlier("adopted-parallaxes-20261203.json") | earlier("adopted-parallaxes-20261210.json")
    held_velocity, unfit = earlier("adopted-radial-velocities-20261205.json"), velocity_problems()
    source_rows = {row["source_id"]: row for row in rows("source")}
    nss = {(row["nss_table"], row["source_id"]): row for row in rows("nss")}
    selected, held = [], collections.defaultdict(list)
    for identifier, entry in results.items():
        if not entry["identity"].startswith("rule"):
            continue
        catalog, row = records[identifier]
        source = source_rows[entry["dr4SourceId"]]
        parallax, motion, velocity = entry["parallax"], entry["properMotion"], entry["radialVelocity"]
        bundle, details = bundles.get(identifier, {}), provenance[identifier]
        item = {"star_id": identifier, "dr3_source_id": "", "dr4_source_id": entry["dr4SourceId"]}
        cool = 0 < (temperature[identifier] or 0) <= 6500
        methods = {(detail.get("adoptedDistance") or {}).get("method") for detail in details} - {None}
        if parallax["outcome"] in ("adopt", "disagrees") and abs(parallax["shownDistanceChangePercent"]) <= 5:
            distance = math.hypot(*(float(row[key]) for key in ("x_pc", "y_pc", "z_pc")))
            # A system member may be shown at its system's distance; its own catalog row then moves by more.
            own = (1000 / parallax["dr4"] / distance - 1) * 100 if GEOMETRIC in row["notes"] else parallax["parallaxChangePercent"]
            reason = ("hand-authored distant star" if catalog == "notable-distant-stars" else "held by an earlier review" if identifier in held_parallax
                      else "reviewed literature bundle" if "parallax_mas" in bundle or "x_pc" in bundle
                      else "reviewed or group distance" if methods - DEFAULT_METHODS or any("reviewedDistance" in detail or "nearbyAdmission" in detail for detail in details)
                      else "position does not rest on the parallax" if GEOMETRIC not in row["notes"] and abs(distance * float(row["parallax_mas"]) / 1000 - 1) > 0.01
                      else "its luminosity and radius rest on a distance of its own that changes by over 5 percent" if abs(own) > 5 and (row["luminosity_solar"] or row["radius_solar"]) else None)
            if reason:
                held[f"parallax: {reason}"].append(identifier)
            else:
                value, error, _ = quality(source, nss)
                item.update(astrometry_origin=source["astrometry_origin"], parallax_mas=round(value, 4), parallax_error_mas=round(error, 4), parallax_bias_mas=round(number(source["tentative_parallax_bias"]) or 0, 4),
                            replaced_parallax_mas=row["parallax_mas"], replaced_parallax_error_mas=row["parallax_error_mas"])
        if motion["outcome"] in ("adopt", "disagrees") and motion["changeMasyr"] <= 1:
            reason = "hand-authored distant star" if catalog == "notable-distant-stars" else "reviewed literature bundle" if "pm_ra_cosdec_masyr" in bundle else None
            if reason:
                held[f"proper motion: {reason}"].append(identifier)
            else:
                item.update({key: round(float(source[name]), 4) for key, name in (("pm_ra_cosdec_masyr", "pmra"), ("pm_ra_error_masyr", "pmra_error"), ("pm_dec_masyr", "pmdec"), ("pm_dec_error_masyr", "pmdec_error"))})
                item.update({f"replaced_{key}": row[key] for key in MOTION})
        if cool and (velocity["outcome"] == "adopt" or velocity["outcome"] == "fill" and velocity["dr4Error"] <= 2):
            statuses = {detail["radialVelocity"].get("status") for detail in details if isinstance(detail.get("radialVelocity"), dict)}
            reason = ("hand-authored distant star" if catalog == "notable-distant-stars" else "reviewed literature bundle" if "radial_velocity_kms" in bundle or "vx_kms" in bundle
                      else "reviewed or withheld velocity" if any("reviewed" in (status or "") or "withheld" in (status or "") for status in statuses)
                      or velocity["outcome"] == "fill" and row["radial_velocity_kms"]
                      else "held by an earlier review" if identifier in held_velocity else "quality not checked yet" if unfit is None else unfit.get(entry["dr4SourceId"]))
            if reason:
                held[f"radial velocity: {reason}"].append(identifier)
            else:
                item.update(radial_velocity_kms=round(float(source["radial_velocity"]), 3), radial_velocity_error_kms=round(float(source["radial_velocity_error"]), 3),
                            replaced_radial_velocity_kms=row["radial_velocity_kms"], replaced_radial_velocity_error_kms=row["radial_velocity_error_kms"])
        if len(item) > 3 and identifier in reviewed_motion:
            held["all values: member of a reviewed common motion"].append(identifier)
        elif len(item) > 3:
            selected.append(item)
    dr3 = catalog_gaia()
    for item in selected:
        item["dr3_source_id"] = dr3[item["star_id"]]
    with ADOPTED.open("w", newline="") as handle:
        writer = csv.DictWriter(handle, ADOPTED_FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(selected, key=lambda item: item["star_id"]))
    counts = {"stars": len(selected), "parallaxes": sum("parallax_mas" in item for item in selected), "properMotions": sum("pm_dec_masyr" in item for item in selected),
              "radialVelocitiesReplaced": sum(bool(item.get("replaced_radial_velocity_kms")) for item in selected),
              "radialVelocitiesFilled": sum("radial_velocity_kms" in item and not item["replaced_radial_velocity_kms"] for item in selected)}
    ADOPTED.with_suffix(".json").write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": "2026-12-22", "report": f"bulk-refresh-{DAY}.json", "baselineCommit": BASELINE, "decision": " ".join(adopt.__doc__.split()),
        "counts": counts, "held": {reason: sorted(ids) for reason, ids in sorted(held.items())}}, indent=1) + "\n")
    print(json.dumps({**counts, "held": {reason: len(ids) for reason, ids in held.items()}}, indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--fetch-velocity-quality", action="store_true")
    parser.add_argument("--fetch-large-changes", action="store_true")
    parser.add_argument("--review-large-changes", action="store_true")
    parser.add_argument("--adopt-physical", action="store_true")
    parser.add_argument("--fetch-physical", action="store_true")
    parser.add_argument("--adopt-large-changes", action="store_true")
    parser.add_argument("--adopt", action="store_true")
    arguments = parser.parse_args()
    if arguments.fetch:
        fetch()
    if arguments.fetch_velocity_quality:
        fetch_velocity_quality()
    elif arguments.fetch_large_changes:
        fetch_large_changes()
    elif arguments.review_large_changes:
        review_large()
    elif arguments.adopt_physical or arguments.fetch_physical:
        adopt_physical(arguments.fetch_physical)
    elif arguments.adopt_large_changes:
        adopt_large()
    elif arguments.adopt:
        adopt()
    else:
        build()
