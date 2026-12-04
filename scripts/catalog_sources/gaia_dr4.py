"""Reviewed Gaia DR4 parallaxes (temp/gaia-dr4-plan.md, step 4; decisions of 2026-12-03 and 2026-12-04).

Only the parallax changes. The sky direction and proper motion stay; the position moves along the line of
sight, the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is
kept in provenance. SIMBAD-based catalogs take the value before their distance is chosen (landmark
checked_parallax); every other row takes it after any shared astrometry bundle.
"""

import json
import math
from functools import cache
from pathlib import Path

from .bright_system_motion import ROTATION
from .snapshots import sha256

ROOT = Path(__file__).resolve().parents[2]
# The pilot selection (2026-12-03) and the low-S/N distances of naked-eye and Western stars (2026-12-04).
ADOPTED = (ROOT / "catalog-work/gaia-dr4/adopted-parallaxes-20261203.json", ROOT / "catalog-work/gaia-dr4/adopted-parallaxes-20261204.json")
PREFIX = "Gaia DR4 "


@cache
def adopted():
    objects = [{**item, "decidedOn": payload["decidedOn"], "adoptionFile": path}
               for path in ADOPTED for payload in [json.loads(path.read_text())] for item in payload["objects"]]
    return ({identifier: item for item in objects for identifier in item["starIds"]},
            {item["dr3SourceId"]: item for item in objects})


def reference(item):
    return (f"{PREFIX}{item['dr4SourceId']} ({item['astrometryOrigin']}; corrected by "
            f"tentative_parallax_bias {item['tentativeParallaxBiasMas']:+.4f} mas)")


def scaled(text, value):
    """The value with the decimals of the text it replaces."""
    return f"{value:.{len(text.partition('.')[2])}f}"


def for_gaia_dr3(source_id):
    return adopted()[1].get(source_id)


def review(item, parallax, error, bibcode):
    agreement = item["agreesWithHipparcosSigma"]
    basis = item["set"] + (f"; agrees with Hipparcos 2007 within {abs(agreement)} sigma" if agreement is not None else "")
    return {"replaced": {"parallaxMas": parallax, "errorMas": error, "bibcode": bibcode or None},
            "reason": f"Reviewed Gaia DR4 parallax {item['parallaxMas']} +/- {item['parallaxErrorMas']} mas ({reference(item)}), adopted {item['decidedOn']} ({basis})",
            "adoptionSha256": sha256(item["adoptionFile"])}


def adopt_parallax(row, provenance=None, bundle=()):
    """Replace the row's parallax by its reviewed DR4 value and scale the distance-dependent fields with it."""
    item = adopted()[0].get(row["id"])
    if item is None:
        return
    previous = float(row["parallax_mas"])
    note = f" Parallax: reviewed Gaia DR4 value, replacing {item['replaces']['parallaxMas']} mas; distance-dependent values scaled with it."
    if previous == item["parallaxMas"]:
        # A shared bundle without a parallax of its own derived its absolute magnitude at the replaced distance (GJ 687)
        # and brings its own notes.
        if "absolute_mag" in bundle and "parallax_mas" not in bundle and row["absolute_mag"]:
            row["absolute_mag"] = scaled(row["absolute_mag"], float(row["absolute_mag"]) - 5 * math.log10(item["replaces"]["parallaxMas"] / previous))
        if note not in row["notes"]:
            row["notes"] += note
        return
    if not math.isclose(previous, item["replaces"]["parallaxMas"], rel_tol=1e-9):
        raise ValueError(f"Gaia DR4 adoption replaces a parallax that drifted: {row['id']} has {previous}, expected {item['replaces']['parallaxMas']}")
    scale = previous / item["parallaxMas"]
    if abs(scale - 1) > 0.05 and (row.get("luminosity_solar") or row.get("radius_solar")):
        raise ValueError(f"Gaia DR4 distance change needs a physical-value review: {row['id']}")
    original = {key: row[key] for key in ("parallax_mas", "parallax_error_mas", "astrometry_ref", "x_pc", "y_pc", "z_pc",
                                          "vx_kms", "vy_kms", "vz_kms", "absolute_mag")}
    row.update({key: scaled(row[key], float(row[key]) * scale) for key in ("x_pc", "y_pc", "z_pc")})
    if row["vx_kms"]:
        # Only the transverse part of the velocity depends on distance.
        ra, dec = math.radians(float(row["ra_deg"])), math.radians(float(row["dec_deg"]))
        equatorial = (math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec))
        direction = [sum(a * b for a, b in zip(axis, equatorial)) for axis in ROTATION]
        velocity = [float(row[key]) for key in ("vx_kms", "vy_kms", "vz_kms")]
        radial = sum(v * u for v, u in zip(velocity, direction))
        row.update({key: scaled(row[key], radial * u + (v - radial * u) * scale) for key, v, u in zip(("vx_kms", "vy_kms", "vz_kms"), velocity, direction)})
    if row["absolute_mag"]:
        row["absolute_mag"] = scaled(row["absolute_mag"], float(row["absolute_mag"]) - 5 * math.log10(scale))
    row.update(parallax_mas=str(item["parallaxMas"]), parallax_error_mas=str(item["parallaxErrorMas"]),
               astrometry_ref=f"{row['astrometry_ref']}; parallax {reference(item)}")
    row["notes"] += note
    if provenance is not None:
        provenance["gaiaDr4Parallax"] = {**review(item, previous, original["parallax_error_mas"] or None, original["astrometry_ref"]),
                                         "distanceScale": scale, "previousValues": original}
