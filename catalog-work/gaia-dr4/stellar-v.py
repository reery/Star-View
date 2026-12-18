"""Johnson V of catalog stars that have no brightness at all, from their own Gaia DR4 photometry (decided 2026-12-18).

Targets: stellar catalog records of 2026-12-18 without V, system light or a map estimate (no luminosity, radius or dwarf-sequence
temperature), with one Gaia DR3 ID. L, T and Y dwarfs keep an unknown V. A control sample of single catalog stars with a compiled
SIMBAD V (frozen CNS5 snapshots) checks two DR4 methods in BP-RP bins of BIN mag:
- synthetic V: v_jkc_mag of gaiadr4.synthetic_photometry_gspc where v_jkc_flag marks it reliable (as for white dwarfs);
- colour V: G minus the mean dwarf G-V at the source's BP-RP (Pecaut & Mamajek, catalog-work/component-fill/mean-dwarf-sequence.txt).
A method is adopted in a bin where at least MIN_CONTROL control stars give a median offset within MAX_OFFSET mag and a robust
scatter within MAX_SCATTER mag; synthetic V first. Only an unblended source (blended 0, ipd_frac_multi_peak at most 2 percent) of
one catalog star is used, matched to DR4 as its single probable match.

  python3 catalog-work/gaia-dr4/stellar-v.py --fetch    query ESA and freeze the rows
  python3 catalog-work/gaia-dr4/stellar-v.py            write adopted-stellar-v-20261218.json from the frozen rows
"""

import argparse
import collections
import csv
import importlib.util
import json
import math
import re
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("system_orbits", HERE / "system-orbits.py")
orbits = importlib.util.module_from_spec(spec)
spec.loader.exec_module(orbits)
ROOT, pilot = orbits.ROOT, orbits.pilot

DAY = "20261218"
ROWS = HERE / f"stellar-v-{DAY}"
ADOPTED = HERE / f"adopted-stellar-v-{DAY}.json"
RECORDS = ROOT / "src/data/generated/catalog-records"
SIMBAD = [ROOT / f"catalog-work/{catalog}/simbad.csv" for catalog in ("nearest-1000", "nearest-5000")]
SEQUENCE = ROOT / "catalog-work/component-fill/mean-dwarf-sequence.txt"
NEIGHBOURS = ("SELECT dr3_source_id, source_id FROM gaiadr4.dr3_neighbourhood WHERE probable_match = 'true' AND dr3_source_id IN ({ids})")
PHOTOMETRY = ("SELECT g.source_id, g.phot_g_mean_mag, g.bp_rp, g.ipd_frac_multi_peak, g.blended, g.unreliable_g_photometry, "
              "s.v_jkc_mag, s.v_jkc_flux_over_error, s.v_jkc_flag FROM gaiadr4.gaia_source AS g "
              "LEFT OUTER JOIN gaiadr4.synthetic_photometry_gspc AS s ON s.source_id = g.source_id WHERE g.source_id IN ({ids})")
STELLAR = {"star", "white_dwarf", "brown_dwarf", "sub_brown_dwarf"}
CLASS_KELVIN = {"O": 30000, "B": 15000, "A": 8500, "F": 6500, "G": 5500, "K": 4500, "M": 3500}
BROWN_DWARF_KELVIN = {"M": 2400, "L": 1800, "T": 1000, "Y": 350}
# The coolest dwarf-sequence row with a V - Ks colour (src/wavelength-vision.ts).
COOLEST_DWARF_COLOUR_K = 1710
MAX_MULTI_PEAK_PERCENT = 2
BIN, MIN_CONTROL, MAX_OFFSET, MAX_SCATTER = 0.5, 20, 0.05, 0.1


def kelvin(star):
    """The temperature the map's estimate would use (src/astronomy.ts appearanceKelvin)."""
    if star.get("temperature_k"):
        return star["temperature_k"]
    spectrum = star.get("spectral_type") or ""
    if star["type"] in ("brown_dwarf", "sub_brown_dwarf"):
        match = re.search(r"([MLTY])\d", spectrum)
        return BROWN_DWARF_KELVIN[match[1]] if match else 1300
    if star["type"] != "star":
        return None
    match = re.search(r"[OBAFGKM]", "O" if re.match(r"W[NCO]", spectrum) else spectrum)
    return CLASS_KELVIN[match[0]] if match else None


def without_brightness(star):
    """No V, system light or map estimate (src/wavelength-vision.ts mapVisualMagnitude), and not an L, T or Y dwarf."""
    if star["type"] not in STELLAR or star.get("absolute_mag") is not None or star.get("unresolved_photometry"):
        return False
    temperature = kelvin(star)
    if temperature is not None and ((star.get("luminosity_solar") or 0) > 0 or (star.get("radius_solar") or 0) > 0):
        return False
    dwarf = star["type"] != "white_dwarf" and "I" not in (star.get("spectral_type") or "")
    if temperature is not None and dwarf and temperature >= COOLEST_DWARF_COLOUR_K:
        return False
    return not re.match(r"[LTY]", star.get("spectral_type") or "") and not (star["type"] != "star" and temperature is not None and temperature < COOLEST_DWARF_COLOUR_K)


def gaia_ids(star):
    return {name.removeprefix("Gaia DR3 ") for name in star.get("designations") or [] if re.fullmatch(r"Gaia DR3 \d+", name)}


def catalog_records():
    stars = {}
    for path in sorted(RECORDS.glob("*.json")):
        for star in json.loads(path.read_text())["stars"]:
            stars.setdefault(star["id"], star)
    return stars


def targets():
    """DR3 ID -> catalog star IDs without any brightness; a DR3 ID that names stars of other names is shared light."""
    stars = catalog_records()
    names = collections.defaultdict(set)
    for star in stars.values():
        ids = gaia_ids(star)
        if len(ids) == 1:
            names[next(iter(ids))].add(star["name"])
    result = collections.defaultdict(list)
    for identifier, star in stars.items():
        ids = gaia_ids(star)
        if without_brightness(star) and len(ids) == 1:
            result[next(iter(ids))].append(identifier)
    return {source: identifiers for source, identifiers in result.items() if len(names[source]) == 1}


def control():
    """DR3 ID -> compiled SIMBAD V of single, non-white-dwarf catalog stars in the frozen CNS5 snapshots."""
    result = {}
    for path in SIMBAD:
        for row in csv.DictReader(path.open()):
            ids = [name.removeprefix("Gaia DR3 ") for name in row["ids"].split("|") if name.startswith("Gaia DR3 ")]
            if row["V"] and len(ids) == 1 and row["otype"] not in {"WD*", "**", "SB*", "EB*"}:
                result.setdefault(ids[0], float(row["V"]))
    return result


def fetch():
    ids = set(targets()) | set(control())
    matched = orbits.rows_of(NEIGHBOURS, ids)
    rows = orbits.rows_of(PHOTOMETRY, {row["source_id"] for row in matched})
    orbits.freeze(ROWS, [NEIGHBOURS, PHOTOMETRY], [{"kind": "neighbour", **row} for row in matched] + [{"kind": "photometry", **row} for row in rows],
                  f"Probable DR4 matches of {len(ids)} Gaia DR3 IDs (catalog stars without any brightness, and a control sample with a "
                  "compiled SIMBAD V), and the DR4 G, BP-RP, blend indicators and synthetic Johnson V of those sources.")
    adql = ROWS.with_suffix(".adql")
    adql.write_text(adql.read_text().replace("Retrieved 2026-12-10", "Retrieved 2026-12-18", 1))
    print(f"{len(ids)} DR3 IDs, {len(matched)} probable matches, {len(rows)} DR4 rows")


def dwarf_colours():
    """(BP-RP, G-V) of the mean dwarf sequence, bluest first."""
    points = []
    for line in SEQUENCE.read_text().splitlines():
        if line.startswith("#SpT") and points:
            break
        fields = line.split()
        if len(fields) > 12 and re.match(r"[OBAFGKMLTY]\d", fields[0]):
            try:
                points.append((float(fields[11]), float(fields[10])))
            except ValueError:
                pass
    return sorted(points)


def interpolate(points, x):
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x0 <= x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return None


def candidates(row, colours):
    """Each usable DR4 V of a source: method -> (V, photometric error or None)."""
    if row["blended"] != "0" or float(row["ipd_frac_multi_peak"] or 0) > MAX_MULTI_PEAK_PERCENT or row["unreliable_g_photometry"] == "true":
        return {}
    result = {}
    if row["v_jkc_mag"] and row["v_jkc_flag"] == "true":
        result["synthetic"] = (float(row["v_jkc_mag"]), 2.5 / math.log(10) / float(row["v_jkc_flux_over_error"]))
    if row["phot_g_mean_mag"] and row["bp_rp"] and (colour := interpolate(colours, float(row["bp_rp"]))) is not None:
        result["colour"] = (float(row["phot_g_mean_mag"]) - colour, None)
    return result


def colour_bin(row):
    return math.floor(float(row["bp_rp"]) / BIN) * BIN if row["bp_rp"] else None


def build():
    frozen = pilot.rows(ROWS.with_suffix(".csv"))
    matches = collections.defaultdict(list)
    for row in frozen:
        if row["kind"] == "neighbour":
            matches[row["dr3_source_id"]].append(row["source_id"])
    claimed = collections.Counter(source for sources in matches.values() for source in sources)
    photometry = {row["source_id"]: row for row in frozen if row["kind"] == "photometry"}
    colours = dwarf_colours()

    def dr4(dr3_id):
        sources = matches.get(dr3_id, [])
        if len(sources) != 1:
            return None, "no probable DR4 match" if not sources else "several probable DR4 matches"
        if claimed[sources[0]] > 1:
            return None, "DR4 source is the probable match of several DR3 IDs"
        return sources[0], None

    offsets = collections.defaultdict(list)
    for dr3_id, compiled in control().items():
        source, _ = dr4(dr3_id)
        if source and (row := photometry.get(source)) and (bin_ := colour_bin(row)) is not None:
            for method, (value, _) in candidates(row, colours).items():
                offsets[method, bin_].append(compiled - value)
    calibration = {}
    for (method, bin_), values in sorted(offsets.items()):
        centre = median(values)
        scatter = 1.4826 * median(abs(value - centre) for value in values)
        calibration[f"{method} {bin_:+.1f}"] = {"method": method, "bpRpFrom": bin_, "bpRpTo": bin_ + BIN, "controlStars": len(values),
                                                "medianOffset": round(centre, 3), "robustScatter": round(scatter, 3),
                                                "adopted": len(values) >= MIN_CONTROL and abs(centre) <= MAX_OFFSET and scatter <= MAX_SCATTER}
    objects, without = [], {}
    for dr3_id, identifiers in sorted(targets().items()):
        source, reason = dr4(dr3_id)
        row = photometry.get(source or "")
        if not row:
            without[dr3_id] = reason or "no DR4 photometry"
            continue
        usable = candidates(row, colours)
        bin_ = colour_bin(row)
        chosen = next(((method, usable[method]) for method in ("synthetic", "colour") if method in usable
                       and calibration.get(f"{method} {bin_:+.1f}", {}).get("adopted")), None) if bin_ is not None else None
        if not chosen:
            without[dr3_id] = ("blended or multi-peaked DR4 source" if not usable else
                               "no DR4 V within a validated colour range" + (f" (BP-RP {float(row['bp_rp']):.2f})" if row["bp_rp"] else " (no BP-RP)"))
            continue
        method, (value, error) = chosen
        entry = calibration[f"{method} {bin_:+.1f}"]
        objects.append({"dr3SourceId": dr3_id, "dr4SourceId": source, "starIds": sorted(identifiers), "method": method,
                        "johnsonV": round(value, 4), "photometricError": None if error is None else round(error, 4),
                        "calibrationScatter": entry["robustScatter"], "G": float(row["phot_g_mean_mag"]),
                        "BP-RP": float(row["bp_rp"]) if row["bp_rp"] else None})
    ADOPTED.write_text(json.dumps({
        "schemaVersion": 1,
        "decidedOn": "2026-12-18",
        "policy": "Johnson V for catalog stars with no brightness at all, from their own unblended Gaia DR4 source: the synthetic V of its XP "
                  "spectrum where v_jkc_flag marks it reliable, else G minus the mean dwarf G-V at its BP-RP. Each method is adopted only in "
                  f"BP-RP bins of {BIN} mag where at least {MIN_CONTROL} control stars with a compiled SIMBAD V give a median offset within "
                  f"{MAX_OFFSET} mag and a robust scatter within {MAX_SCATTER} mag. No extinction correction.",
        "references": {"synthetic": {"name": "Gaia DR4 synthetic photometry from XP spectra", "url": "https://arxiv.org/abs/2612.04279"},
                       "colour": {"name": "Pecaut & Mamajek mean dwarf sequence, G-V by BP-RP, version 2022.04.16",
                                  "url": "https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt"}},
        "calibration": calibration,
        "objects": objects,
        "without": without,
    }, indent=2) + "\n")
    print(f"{len(objects)} adopted ({collections.Counter(item['method'] for item in objects)}), {len(without)} without: "
          f"{collections.Counter(re.sub(r' [(].*', '', reason) for reason in without.values())}")
    for key, entry in calibration.items():
        print(f"  {key}: n={entry['controlStars']} offset {entry['medianOffset']:+.3f} scatter {entry['robustScatter']:.3f} {'adopted' if entry['adopted'] else ''}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fetch", action="store_true")
    fetch() if parser.parse_args().fetch else build()
