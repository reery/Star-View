"""Johnson V of catalog white dwarfs from their own Gaia DR4 XP spectra (decided 2026-12-13).

The Gaia DR3 G and BP-RP relation for V was fitted to ordinary stars, so white dwarfs take the synthetic photometry of
their measured spectra instead. Identity follows the approved cross-match policy (pilot.identity) through the frozen
identity rows of 2026-12-10. Checked on 2026-12-13 against the 80 catalog white dwarfs with both a V and synthetic V:
median difference +0.012 mag, median absolute deviation 0.029 mag.

A white dwarf without a compiled V takes the synthetic V. One with a compiled V from the frozen CNS5 SIMBAD snapshots
keeps it unless both Gaia methods agree and the compiled V disagrees with them: the synthetic V and the G and BP-RP
relation within AGREEMENT, the compiled V more than SUPERSEDED (five times that scatter) from the synthetic V. Beyond
RETIRED the compiled V is wrong and stays in catalog-work/reviewed-data-retirements.json only; between the two limits
it is kept in catalog provenance as a superseded source value.

  python3 catalog-work/gaia-dr4/white-dwarf-v.py --fetch    query ESA and freeze the rows
  python3 catalog-work/gaia-dr4/white-dwarf-v.py            write adopted-white-dwarf-v-20261213.json from the frozen rows
"""

import argparse
import csv
import importlib.util
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("system_orbits", HERE / "system-orbits.py")
orbits = importlib.util.module_from_spec(spec)
spec.loader.exec_module(orbits)
pilot = orbits.pilot
from catalog_sources.enrichment import gaia_visual_magnitude  # noqa: E402  (scripts/ is on the path through system-orbits)

DAY = "20261213"
ROWS = HERE / f"white-dwarf-v-{DAY}"
ADOPTED = HERE / f"adopted-white-dwarf-v-{DAY}.json"
SIMBAD = [orbits.ROOT / f"catalog-work/{catalog}/simbad.csv" for catalog in ("nearest-1000", "nearest-5000")]
QUERY = ("SELECT source_id, v_jkc_mag, v_jkc_flux_over_error, v_jkc_flag FROM gaiadr4.synthetic_photometry_gspc "
         "WHERE source_id IN ({ids})")
AGREEMENT, SUPERSEDED, RETIRED = 0.05, 0.15, 0.3


def targets():
    """Catalog white dwarfs with one Gaia DR3 ID, and their DR4 sources under the approved policy."""
    stars, gaia, _ = orbits.catalog_stars()
    white_dwarfs = {identifier: source for identifier, source in gaia.items() if stars[identifier]["type"] == "white_dwarf"}
    found, held = orbits.dr4_sources(white_dwarfs)
    return white_dwarfs, found, held


def compiled_v():
    """Compiled SIMBAD V of each Gaia DR3 ID in the frozen CNS5 snapshots."""
    result = {}
    for path in SIMBAD:
        for row in csv.DictReader(path.open()):
            ids = [name.removeprefix("Gaia DR3 ") for name in row["ids"].split("|") if name.startswith("Gaia DR3 ")]
            if row["otype"] == "WD*" and row["V"] and len(ids) == 1:
                result.setdefault(ids[0], float(row["V"]))
    return result


def fetch():
    _, found, _ = targets()
    rows = orbits.rows_of(QUERY, set(found.values()))
    orbits.freeze(ROWS, [QUERY], rows, "Gaia DR4 synthetic Johnson V of the catalog white dwarfs.")
    # orbits.freeze dates its header by its own retrieval.
    adql = ROWS.with_suffix(".adql")
    adql.write_text(adql.read_text().replace("Retrieved 2026-12-10", "Retrieved 2026-12-13", 1))
    print(f"{len(found)} DR4 sources, {len(rows)} with synthetic V")


def build():
    white_dwarfs, found, held = targets()
    compiled = compiled_v()
    rows = {row["source_id"]: row for row in pilot.rows(ROWS.with_suffix(".csv"))}
    by_source = {}
    for identifier, source in sorted(white_dwarfs.items()):
        by_source.setdefault(source, []).append(identifier)
    objects, without = [], {}
    for source, identifiers in sorted(by_source.items()):
        dr4 = found.get(source)
        row = rows.get(dr4 or "")
        if not dr4:
            without[source] = held[source]
            continue
        if not row or not row["v_jkc_mag"]:
            without[source] = "no DR4 synthetic V"
            continue
        if row["v_jkc_flag"] != "true":
            without[source] = "synthetic V flagged unreliable"
            continue
        item = {"dr3SourceId": source, "dr4SourceId": dr4, "starIds": identifiers, "johnsonV": round(float(row["v_jkc_mag"]), 4),
                "johnsonVError": round(2.5 / math.log(10) / float(row["v_jkc_flux_over_error"]), 4)}
        if source in compiled:
            relation = gaia_visual_magnitude(source)
            difference = compiled[source] - item["johnsonV"]
            if not relation or abs(relation[0] - item["johnsonV"]) > AGREEMENT or abs(difference) <= SUPERSEDED:
                continue
            item.update({"compiledV": compiled[source], "relationV": round(relation[0], 4),
                         "compiledVStatus": "retired" if abs(difference) > RETIRED else "superseded"})
        objects.append(item)
    ADOPTED.write_text(json.dumps({
        "schemaVersion": 1,
        "decidedOn": "2026-12-13",
        "policy": "Johnson V for catalog white dwarfs: v_jkc_mag of gaiadr4.synthetic_photometry_gspc for the exact DR4 source, where v_jkc_flag "
                  f"marks it reliable. It fills a missing compiled V, and replaces a compiled SIMBAD V more than {SUPERSEDED} mag away when the "
                  f"Gaia DR3 G and BP-RP relation (Riello et al. 2021) agrees with it within {AGREEMENT} mag. A compiled V more than {RETIRED} mag "
                  "away is retired as wrong; a closer one is kept as a superseded source value. The error is photometric only.",
        "reference": {"name": "Gaia DR4 synthetic photometry from XP spectra", "url": "https://arxiv.org/abs/2612.04279"},
        "objects": objects,
        "without": without,
    }, indent=2) + "\n")
    replaced = [item for item in objects if "compiledV" in item]
    print(f"{len(objects)} adopted ({len(replaced)} replace a compiled V: "
          f"{sum(item['compiledVStatus'] == 'retired' for item in replaced)} retired), {len(without)} without")
    for item in replaced:
        print(f"  {item['starIds']} compiled {item['compiledV']} synthetic {item['johnsonV']} relation {item['relationV']} {item['compiledVStatus']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fetch", action="store_true")
    fetch() if parser.parse_args().fetch else build()
