"""Reviewed Gaia DR4 parallaxes and radial velocities (temp/gaia-dr4-plan.md, step 4; decisions of 2026-12-03 to 2026-12-10).

Only the parallax changes. The sky direction and proper motion stay; the position moves along the line of
sight, the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is
kept in provenance. SIMBAD-based catalogs take the value before their distance is chosen (landmark
checked_parallax); every other row takes it after any shared astrometry bundle. A reviewed radial velocity changes only the
line-of-sight part of the velocity.
"""

import json
import math
from functools import cache
from pathlib import Path

from .bright_system_motion import ROTATION
from .snapshots import sha256

ROOT = Path(__file__).resolve().parents[2]
# The pilot selection (2026-12-03), the low-S/N distances of naked-eye and Western stars (2026-12-04), the resolved pairs of
# nearby binaries (2026-12-05) and the bright queue stars that agree with DR3 (2026-12-10). A later file may supersede an earlier adoption only by naming its date.
ADOPTED = tuple(ROOT / f"catalog-work/gaia-dr4/adopted-parallaxes-{day}.json" for day in ("20261203", "20261204", "20261205", "20261210"))
ADOPTED_VELOCITIES = ROOT / "catalog-work/gaia-dr4/adopted-radial-velocities-20261205.json"
PREFIX = "Gaia DR4 "
# Nearby stars whose shipped parallax DR4 contradicted by more than 10 percent; applied before any distance-dependent value.
NEARBY_DISTANCES = ROOT / "catalog-work/gaia-dr4/adopted-distances-20261216.json"


@cache
def adopted():
    objects = [{**item, "decidedOn": payload["decidedOn"], "adoptionFile": path}
               for path in ADOPTED for payload in [json.loads(path.read_text())] for item in payload["objects"]]
    by_star = {}
    for item in objects:
        for identifier in item["starIds"]:
            if identifier in by_star and item.get("supersedes") != by_star[identifier]["decidedOn"]:
                raise ValueError(f"Gaia DR4 parallax adopted twice: {identifier}")
            by_star[identifier] = item
    return by_star, {item["dr3SourceId"]: item for item in objects if item["dr3SourceId"]}


@cache
def nearby_distances():
    return {item["starId"]: item for item in json.loads(NEARBY_DISTANCES.read_text())["objects"]}


@cache
def adopted_velocities():
    payload = json.loads(ADOPTED_VELOCITIES.read_text())
    return {identifier: {**item, "decidedOn": payload["decidedOn"]} for item in payload["objects"] for identifier in item["starIds"]}


def reference(item):
    return (f"{PREFIX}{item['dr4SourceId']} ({item['astrometryOrigin']}; corrected by "
            f"tentative_parallax_bias {item['tentativeParallaxBiasMas']:+.4f} mas)")


def scaled(text, value):
    """The value with the decimals of the text it replaces."""
    return f"{value:.{len(text.partition('.')[2])}f}"


def for_gaia_dr3(source_id):
    return adopted()[1].get(source_id)


def line_of_sight(row):
    """The row's Galactic unit vector toward the star."""
    ra, dec = math.radians(float(row["ra_deg"])), math.radians(float(row["dec_deg"]))
    equatorial = (math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec))
    return [sum(a * b for a, b in zip(axis, equatorial)) for axis in ROTATION]


def scale_transverse_velocity(row, scale, item):
    """Only the transverse part of the velocity depends on distance. Members of one system position share its direction,
    so their shared velocity stays identical."""
    if "positionParallaxMas" in item:
        position = [float(row[key]) for key in ("x_pc", "y_pc", "z_pc")]
        direction = [value / math.hypot(*position) for value in position]
    else:
        direction = line_of_sight(row)
    velocity = [float(row[key]) for key in ("vx_kms", "vy_kms", "vz_kms")]
    radial = sum(v * u for v, u in zip(velocity, direction))
    row.update({key: scaled(row[key], radial * u + (v - radial * u) * scale) for key, v, u in zip(("vx_kms", "vy_kms", "vz_kms"), velocity, direction)})


def review(item, parallax, error, bibcode):
    agreement = item["agreesWithHipparcosSigma"]
    basis = item["set"] + ("" if agreement is None else f"; agrees with Hipparcos 2007 within {abs(agreement)} sigma" if abs(agreement) < 3
                           else f"; differs from Hipparcos 2007 by {abs(agreement)} sigma")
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
    if "positionParallaxMas" in item:
        # The notes above place the system at its reviewed parallax; say what moved to DR4 and what keeps its published scope.
        scaled_values = "position and absolute magnitude" if item.get("keepVelocity") else "position, motion and absolute magnitude"
        note = (f" Parallax: reviewed Gaia DR4 value, replacing {item['replaces']['parallaxMas']} mas. It supersedes the reviewed"
                f" {item['positionParallaxMas']} mas system parallax for the {scaled_values}; the physical values keep their published parallax.")
    if previous == item["parallaxMas"]:
        # A shared bundle without a parallax of its own derived its absolute magnitude at the replaced distance (GJ 687)
        # and brings its own notes.
        if "absolute_mag" in bundle and "parallax_mas" not in bundle and row["absolute_mag"]:
            row["absolute_mag"] = scaled(row["absolute_mag"], float(row["absolute_mag"]) - 5 * math.log10(item["replaces"]["parallaxMas"] / previous))
        # A bundle velocity was likewise computed at the replaced distance (Luyten 726-8 in catalogs that reuse the row).
        if "vx_kms" in bundle and "parallax_mas" not in bundle and row["vx_kms"] and not item.get("keepVelocity"):
            base = item.get("velocityParallaxMas", item.get("positionParallaxMas", item["replaces"]["parallaxMas"]))
            scale_transverse_velocity(row, base / previous, item)
        if note not in row["notes"]:
            row["notes"] += note
        return
    if not math.isclose(previous, item["replaces"]["parallaxMas"], rel_tol=1e-9):
        raise ValueError(f"Gaia DR4 adoption replaces a parallax that drifted: {row['id']} has {previous}, expected {item['replaces']['parallaxMas']}")
    scale = previous / item["parallaxMas"]
    if "positionParallaxMas" in item:
        # The position and velocity rest on a reviewed system parallax, not on the row's own parallax column.
        position = 1000 / math.hypot(*(float(row[key]) for key in ("x_pc", "y_pc", "z_pc")))
        if not math.isclose(position, item["positionParallaxMas"], rel_tol=1e-5):
            raise ValueError(f"Gaia DR4 adoption expects a system position at {item['positionParallaxMas']} mas: {row['id']} is at {position}")
        scale = item["positionParallaxMas"] / item["parallaxMas"]
    if abs(scale - 1) > 0.05 and (row.get("luminosity_solar") or row.get("radius_solar")):
        raise ValueError(f"Gaia DR4 distance change needs a physical-value review: {row['id']}")
    original = {key: row[key] for key in ("parallax_mas", "parallax_error_mas", "astrometry_ref", "x_pc", "y_pc", "z_pc",
                                          "vx_kms", "vy_kms", "vz_kms", "absolute_mag")}
    row.update({key: scaled(row[key], float(row[key]) * scale) for key in ("x_pc", "y_pc", "z_pc")})
    # A reviewed compact-system velocity shared by all members is an approximation that stays as reviewed.
    if row["vx_kms"] and not item.get("keepVelocity"):
        # A shared system velocity may rest on another parallax than the position (Sirius: Hipparcos A, Bond et al. position).
        scale_transverse_velocity(row, item.get("velocityParallaxMas", scale * item["parallaxMas"]) / item["parallaxMas"], item)
    if row["absolute_mag"]:
        row["absolute_mag"] = scaled(row["absolute_mag"], float(row["absolute_mag"]) - 5 * math.log10(scale))
    row.update(parallax_mas=str(item["parallaxMas"]), parallax_error_mas=str(item["parallaxErrorMas"]),
               astrometry_ref=f"{row['astrometry_ref']}; parallax {reference(item)}")
    row["notes"] += note
    if provenance is not None:
        provenance["gaiaDr4Parallax"] = {**review(item, previous, original["parallax_error_mas"] or None, original["astrometry_ref"]),
                                         "distanceScale": scale, "previousValues": original}


def adopt_radial_velocity(row, provenance=None):
    """Replace the row's radial velocity by its reviewed DR4 value; only the line-of-sight velocity changes."""
    item = adopted_velocities().get(row["id"])
    if item is None:
        return
    value = f"{item['radialVelocityKms']}"
    note = f" Radial velocity: reviewed Gaia DR4 value, replacing {item['replaces']['radialVelocityKms']} km/s; the velocity follows."
    if row["radial_velocity_kms"] == value:
        if note not in row["notes"]:
            row["notes"] += note
        return
    previous = float(row["radial_velocity_kms"])
    if not math.isclose(previous, item["replaces"]["radialVelocityKms"], rel_tol=1e-9) or not row["vx_kms"]:
        raise ValueError(f"Gaia DR4 radial velocity replaces a value that drifted: {row['id']} has {previous}, expected {item['replaces']['radialVelocityKms']}")
    original = {key: row[key] for key in ("radial_velocity_kms", "radial_velocity_error_kms", "radial_velocity_ref", "vx_kms", "vy_kms", "vz_kms")}
    change = item["radialVelocityKms"] - previous
    row.update({key: scaled(row[key], float(row[key]) + change * u) for key, u in zip(("vx_kms", "vy_kms", "vz_kms"), line_of_sight(row))})
    row.update(radial_velocity_kms=value, radial_velocity_error_kms=f"{item['radialVelocityErrorKms']}",
               radial_velocity_ref=f"{PREFIX}{item['dr4SourceId']} (gaia_source radial_velocity, {item['transits']} transits)")
    row["notes"] += note
    if provenance is not None:
        provenance["gaiaDr4RadialVelocity"] = {
            "replaced": item["replaces"], "previousValues": original,
            "reason": f"Reviewed Gaia DR4 radial velocity {item['radialVelocityKms']} +/- {item['radialVelocityErrorKms']} km/s, adopted {item['decidedOn']}",
            "adoptionSha256": sha256(ADOPTED_VELOCITIES)}
