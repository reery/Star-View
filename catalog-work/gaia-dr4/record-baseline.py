"""Record the "before" side of the Gaia DR4 pilot from the generated catalogs.

Pilot sets (temp/gaia-dr4-plan.md, step 1):
  queue       the stars in gaia-flags-review.json distancesForGaiaDr4
  bright      our records at the positions of the 49 rows of gaiadr4.bright_source_astrometry
  nearest100  every nearest-100 record

For each record, and each catalog that ships it, this saves the effective astrometry,
radial velocity, physical values and the catalog provenance entry. Bright-source rows have
no DR3 counterpart. They are identified here by position only, to choose what to record.
That is not an adopted identity (see the cross-match policy in temp/gaia-dr4-plan.md).

  python3 catalog-work/gaia-dr4/record-baseline.py   writes baseline-20261203.json
Reads local files only.
"""

import csv
import hashlib
import json
import math
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUTPUT = HERE / "baseline-20261203.json"
BRIGHT = HERE / "bright-source-20261203.csv"
QUEUE = ROOT / "catalog-work/star-systems/gaia-flags-review.json"
RECORDS = ROOT / "src/data/generated/catalog-records"
CATALOGS = ["western-constellation-stars", "naked-eye-stars", "nearest-100", "nearest-1000", "nearest-5000", "notable-distant-stars"]
VALUES = ["name", "spectral_type", "x_pc", "y_pc", "z_pc", "vx_kms", "vy_kms", "vz_kms", "epoch", "temperature_k", "mass_solar",
          "luminosity_solar", "radius_solar", "metallicity_dex", "metallicity_kind", "age_gyr", "absolute_mag", "apparent_mag",
          "raw_astrometry", "unresolved_photometry", "stellar_observations", "withheld_source_fields", "catalog_flags"]
# Wide enough for the approximate MSC astrometry of unresolved members (Castor Aa is 2.5" off).
MATCH_ARCSEC = 3.0
DR4_EPOCH = 2017.5


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def designations(star):
    found = {}
    for designation in star.get("designations") or []:
        designation = " ".join(designation.split())
        match = re.fullmatch(r"(Gaia DR3|Gaia EDR3|Gaia DR2|HIP) (\d+)", designation)
        if match:
            found.setdefault(match.group(1), int(match.group(2)))
    return found


def direction(star):
    """ICRS direction at the DR4 epoch: own astrometry moved linearly, else the J2000 Galactic position."""
    astrometry = star.get("raw_astrometry") or {}
    if astrometry.get("ra_deg") is not None:
        years = DR4_EPOCH - (astrometry.get("epoch") or 2000)
        dec = astrometry["dec_deg"] + (astrometry.get("pm_dec_masyr") or 0) * years / 3.6e6
        ra = astrometry["ra_deg"] + (astrometry.get("pm_ra_cosdec_masyr") or 0) * years / 3.6e6 / math.cos(math.radians(astrometry["dec_deg"]))
        return ra, dec, "raw_astrometry"
    from astropy.coordinates import SkyCoord
    import astropy.units as u
    coord = SkyCoord(u=star["x_pc"], v=star["y_pc"], w=star["z_pc"], unit=u.pc, frame="galactic", representation_type="cartesian").icrs
    return coord.ra.deg, coord.dec.deg, "J2000 Galactic position (no raw_astrometry)"


def provenance_entries(ids):
    entries = {}
    for catalog in CATALOGS:
        objects = json.loads((ROOT / f"src/data/catalogs/{catalog}/provenance.json").read_text())["objects"]
        if isinstance(objects, list):
            objects = {entry["id"]: entry for entry in objects}
        for identifier in ids & objects.keys():
            entry = dict(objects[identifier])
            # Per-field sources: keep the fields recorded here, drop names, constellations and the like.
            if isinstance(entry.get("fields"), dict):
                entry["fields"] = {key: value for key, value in entry["fields"].items() if key in VALUES or key.startswith(("parallax", "pm_", "radial_velocity", "ra_", "dec_", "astrometry"))}
            entries[catalog, identifier] = entry
    return entries


def main():
    records = {}
    for catalog in CATALOGS:
        for star in json.loads((RECORDS / f"{catalog}.json").read_text())["stars"]:
            records.setdefault(star["id"], {})[catalog] = star
    queue = {entry["id"]: entry for entry in json.loads(QUEUE.read_text())["distancesForGaiaDr4"]}
    nearest = [star["id"] for star in json.loads((RECORDS / "nearest-100.json").read_text())["stars"] if star["id"] != "sun"]

    # Every record of the brightest stars, by direction at J2017.5.
    candidates = []
    for identifier, by_catalog in records.items():
        star = next(iter(by_catalog.values()))
        light = [star.get("apparent_mag"), (star.get("unresolved_photometry") or {}).get("magnitude_v")]
        if identifier != "sun" and any(value is not None and value < 4.5 for value in light) or star.get("name", "").startswith("Mimosa"):
            candidates.append((identifier, *direction(star)))
    bright = []
    for row in csv.DictReader(BRIGHT.open()):
        ra, dec = float(row["ra"]), float(row["dec"])
        separations = sorted((math.hypot((cra - ra) * math.cos(math.radians(dec)), cdec - dec) * 3600, identifier, how)
                             for identifier, cra, cdec, how in candidates)
        within = [{"id": identifier, "separationArcsec": round(separation, 3), "position": how}
                  for separation, identifier, how in separations if separation <= MATCH_ARCSEC]
        bright.append({"dr4SourceId": row["source_id"], "matchedMainSourceId": row["matched_source_id"] if row["matched_source_id"] != "0" else None,
                       "astrometricParams": int(row["astrometric_params"]), "records": within})

    sets = {}
    for identifier in queue:
        sets.setdefault(identifier, []).append("queue")
    for row in bright:
        for match in row["records"]:
            sets.setdefault(match["id"], []).append("bright")
    for identifier in nearest:
        sets.setdefault(identifier, []).append("nearest100")
    missing = sorted(identifier for identifier in sets if identifier not in records)
    if missing:
        raise SystemExit(f"pilot records missing from the generated catalogs: {missing}")

    provenance = provenance_entries(set(sets))
    objects = []
    for identifier in sorted(sets):
        variants = []
        for catalog, star in records[identifier].items():
            values = {key: star.get(key) for key in VALUES if key in star}
            values["distance_pc"] = math.hypot(star["x_pc"], star["y_pc"], star["z_pc"])
            same = next((variant for variant in variants if variant["values"] == values), None)
            if same:
                same["catalogs"].append(catalog)
            else:
                variants.append({"catalogs": [catalog], "values": values})
        star = next(iter(records[identifier].values()))
        objects.append({"id": identifier, "sets": sorted(set(sets[identifier])), "identifiers": designations(star),
                        **({"queue": queue[identifier]} if identifier in queue else {}),
                        "records": variants,
                        "provenance": {catalog: entry for (catalog, key), entry in provenance.items() if key == identifier}})

    inputs = [RECORDS / f"{catalog}.json" for catalog in CATALOGS] + [ROOT / f"src/data/catalogs/{catalog}/provenance.json" for catalog in CATALOGS]
    output = {
        "schemaVersion": 1,
        "recordedOn": "2026-12-03",
        "purpose": "Before-side of the Gaia DR4 pilot comparisons (temp/gaia-dr4-plan.md, step 1). Values are the generated catalog records as shipped.",
        "git": {"head": git("rev-parse", "HEAD"), "branch": git("rev-parse", "--abbrev-ref", "HEAD"),
                "uncommittedChanges": bool(git("status", "--porcelain", "--", "src/data", "catalog-work"))},
        "inputs": {str(path.relative_to(ROOT)): sha256(path) for path in [*inputs, QUEUE, BRIGHT]},
        "brightSourceIdentification": f"Position only: our records within {MATCH_ARCSEC}\" of each bright_source_astrometry row after moving our astrometry to J{DR4_EPOCH} linearly. For choosing what to record; not an adopted identity.",
        "counts": {"objects": len(objects), "queue": len(queue), "brightRows": len(bright),
                   "brightRowsWithRecord": sum(1 for row in bright if row["records"]), "nearest100": len(nearest)},
        "brightSource": bright,
        "objects": objects,
    }
    OUTPUT.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(json.dumps(output["counts"]), f"{OUTPUT.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
