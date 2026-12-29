"""Reviewed Gaia DR4 parallaxes and radial velocities (temp/gaia-dr4-plan.md, step 4; decisions of 2026-12-03 to 2026-12-10).

Only the parallax changes. The sky direction and proper motion stay; the position moves along the line of
sight, the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is
kept in provenance. SIMBAD-based catalogs take the value before their distance is chosen (landmark
checked_parallax); every other row takes it after any shared astrometry bundle. A reviewed radial velocity changes only the
line-of-sight part of the velocity.

The bulk refresh of 2026-12-22 (step 6) applies its parallaxes, proper motions and radial velocities last, from one table.
"""

import csv
import json
import math
from functools import cache
from pathlib import Path

from .bright_system_motion import ROTATION
from .snapshots import sha256

ROOT = Path(__file__).resolve().parents[2]
# The pilot selection (2026-12-03), the low-S/N distances of naked-eye and Western stars (2026-12-04), the resolved pairs of
# nearby binaries (2026-12-05), the bright queue stars that agree with DR3 (2026-12-10) and the larger distance changes (2026-12-22). A later file may supersede an earlier adoption only by naming its date.
ADOPTED = tuple(ROOT / f"catalog-work/gaia-dr4/adopted-parallaxes-{day}.json" for day in ("20261203", "20261204", "20261205", "20261210", "20261222"))
ADOPTED_VELOCITIES = ROOT / "catalog-work/gaia-dr4/adopted-radial-velocities-20261205.json"
PREFIX = "Gaia DR4 "
# Nearby stars whose shipped parallax DR4 contradicted by more than 10 percent; applied before any distance-dependent value.
NEARBY_DISTANCES = ROOT / "catalog-work/gaia-dr4/adopted-distances-20261216.json"

BULK = ROOT / "catalog-work/gaia-dr4/adopted-bulk-20261222.csv"
PHYSICAL = ROOT / "catalog-work/gaia-dr4/adopted-physical-20261222.json"
GEOMETRIC = "Bailer-Jones EDR3 geometric posterior median distance"
KMS_PER_MASYR_KPC = 4.74047


@cache
def bulk():
    with BULK.open(newline="") as handle:
        return {row["star_id"]: row for row in csv.DictReader(handle)}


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


def larger_change(identifier):
    """The reviewed parallax of a star whose distance changed by more than 5 percent on 2026-12-22."""
    item = adopted()[0].get(identifier)
    return item if item and item["decidedOn"] == "2026-12-22" else None


def withhold_hipparcos_models(row, provenance):
    """Model masses, ages and radii of the literature rest on a Hipparcos distance. Where the new distance differs from it by over
    10 percent, the limit of the model-mass selection, they leave the row and stay in provenance. True if the star was checked and failed."""
    item = larger_change(row["id"])
    if item is None or not item["hipparcosParallaxMas"] or abs(item["hipparcosParallaxMas"] / item["parallaxMas"] - 1) <= 0.1:
        return False
    observations = provenance.get("physicalObservations", {})
    observations = observations if isinstance(observations, dict) else {observation["field"]: observation for observation in observations}
    for field in ("mass_solar", "age_gyr", "radius_solar"):
        reference = observations.get(field, {}).get("reference") or ""
        if row[field] and (field != "radius_solar" or reference == "1999A&A...352..555A"):
            provenance.setdefault("withheldSourceValues", {})[field] = {
                "value": float(row[field]), "reference": reference or None,
                "reason": f"Model value at the Hipparcos distance ({item['hipparcosParallaxMas']} mas), which differs by over 10 percent from the adopted Gaia DR4 parallax"}
            row[field] = ""
    return True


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


def adopted_parallax(identifier):
    """(parallax, error, reference) of a star's adopted DR4 value, reviewed or from the bulk refresh."""
    if item := adopted()[0].get(identifier):
        return item["parallaxMas"], item["parallaxErrorMas"], reference(item)
    item = bulk().get(identifier)
    if item and item["parallax_mas"]:
        return float(item["parallax_mas"]), float(item["parallax_error_mas"]), reference(
            {"dr4SourceId": item["dr4_source_id"], "astrometryOrigin": item["astrometry_origin"], "tentativeParallaxBiasMas": float(item["parallax_bias_mas"])})
    return None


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
            base = item.get("positionParallaxMas", item["replaces"]["parallaxMas"])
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
        scale_transverse_velocity(row, scale, item)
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


@cache
def physical():
    return json.loads(PHYSICAL.read_text())["objects"]


def fill_physical(row, provenance=None):
    """Fill the blank physical fields approved on 2026-12-22. A copied row already has them; any other value is an error. True if it filled any."""
    item = physical().get(row["id"])
    if item is None:
        return False
    values = {field: str(round(value)) if field == "temperature_k" else str(value) for field, value in item["values"].items()}
    if drifted := [field for field, value in values.items() if row[field] not in ("", value)]:
        raise ValueError(f"Gaia DR4 physical value fills a field that is no longer blank: {row['id']} {', '.join(drifted)}")
    values = {field: value for field, value in values.items() if not row[field]}
    if not values:
        return False
    row.update(values)
    if "metallicity_dex" in values:
        row["metallicity_kind"] = "[Fe/H]"
    row["notes"] += f" Shared exact-identity physical supplements ({'; '.join(f'{field}: {PREFIX}{item['dr4SourceId']}' for field in values)})."
    if provenance is not None:
        found = [{"field": field, "value": item["values"][field], "status": "model-derived", "reference": f"{PREFIX}{item['dr4SourceId']}",
                  "table": "ap_rvs" if field == "metallicity_dex" else item["table"]} for field in values]
        record_physical(provenance, found)
    return True


def record_physical(provenance, observations):
    kept = provenance.setdefault("physicalObservations", {})
    if isinstance(kept, list):
        kept += observations
    else:
        kept.update({item["field"]: item for item in observations})
    if "fieldStatus" in provenance:
        provenance["fieldStatus"].update({item["field"]: item["status"] for item in observations})


def equatorial_axes(row):
    """Galactic unit vectors toward the star, east and north."""
    ra, dec = math.radians(float(row["ra_deg"])), math.radians(float(row["dec_deg"]))
    axes = ((math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)), (-math.sin(ra), math.cos(ra), 0),
            (-math.sin(dec) * math.cos(ra), -math.sin(dec) * math.sin(ra), math.cos(dec)))
    return [[sum(a * b for a, b in zip(axis, vector)) for axis in ROTATION] for vector in axes]


def adopt_bulk(row, provenance=None):
    """Apply the bulk refresh to a row that still has the values it was judged against. Luminosity, radius and mass stay: no distance
    moves by more than 5 percent. A row copied from another catalog already has the new values."""
    item = bulk().get(row["id"])
    if item is None:
        return
    fields = [key.removeprefix("replaced_") for key in item if key.startswith("replaced_") and item[key.removeprefix("replaced_")]]
    same = lambda first, second: first == second or bool(first and second) and math.isclose(float(first), float(second), rel_tol=1e-9)
    if all(same(row[key], item[key]) for key in fields):
        return
    if drifted := [key for key in fields if not same(row[key], item[f"replaced_{key}"])]:
        raise ValueError(f"Gaia DR4 bulk refresh replaces values that drifted: {row['id']} {', '.join(drifted)}")
    changed = [*fields, *(["astrometry_ref"] if item["parallax_mas"] or item["pm_dec_masyr"] else []), *(["radial_velocity_ref"] if item["radial_velocity_kms"] else [])]
    previous = {key: row[key] for key in changed}
    radial, east, north = equatorial_axes(row)
    distance = math.hypot(*(float(row[key]) for key in ("x_pc", "y_pc", "z_pc")))
    velocity = [float(row[key]) for key in ("vx_kms", "vy_kms", "vz_kms")] if row["vx_kms"] else None
    segments = [part for part in row["astrometry_ref"].split("; ") if part]
    if item["parallax_mas"]:
        geometric = GEOMETRIC in row["notes"]
        scale = 1000 / float(item["parallax_mas"]) / distance if geometric else float(row["parallax_mas"]) / float(item["parallax_mas"])
        if ((provenance or {}).get("adoptedDistance") or {}).get("note"):
            # A reviewed distance, such as that of the star's cluster, does not rest on the row's parallax (9 Sgr).
            scale = 1
        if abs(scale - 1) > 0.0501 and (row["luminosity_solar"] or row["radius_solar"]):
            raise ValueError(f"Gaia DR4 distance change needs a physical-value review: {row['id']}")
        previous["distance_pc"] = distance
        distance *= scale
        row.update({key: scaled(row[key], float(row[key]) * scale) for key in ("x_pc", "y_pc", "z_pc")})
        if velocity:
            along = sum(v * u for v, u in zip(velocity, radial))
            velocity = [along * u + (v - along * u) * scale for v, u in zip(velocity, radial)]
        if row["absolute_mag"]:
            row["absolute_mag"] = scaled(row["absolute_mag"], float(row["absolute_mag"]) - 5 * math.log10(scale))
        if geometric:
            row["notes"] = row["notes"].replace(GEOMETRIC, "inverse Gaia DR4 parallax distance")
        segments = [part for part in segments if not part.startswith("parallax ")]
        segments.append("parallax " + reference({"dr4SourceId": item["dr4_source_id"], "astrometryOrigin": item["astrometry_origin"],
                                                 "tentativeParallaxBiasMas": float(item["parallax_bias_mas"])}))
    if item["pm_dec_masyr"]:
        if velocity:
            change = [KMS_PER_MASYR_KPC * distance / 1000 * (float(item[key]) - float(row[key])) for key in ("pm_ra_cosdec_masyr", "pm_dec_masyr")]
            velocity = [v + change[0] * e + change[1] * n for v, e, n in zip(velocity, east, north)]
        segments = [part for part in segments if not part.startswith("proper motion ")] + [f"proper motion {PREFIX}{item['dr4_source_id']}"]
    if item["radial_velocity_kms"]:
        if velocity and row["radial_velocity_kms"]:
            change = float(item["radial_velocity_kms"]) - float(row["radial_velocity_kms"])
            velocity = [v + change * u for v, u in zip(velocity, radial)]
        elif not velocity and row["pm_ra_cosdec_masyr"] and row["pm_dec_masyr"]:
            motion = [KMS_PER_MASYR_KPC * distance / 1000 * float(item[key] or row[key]) for key in ("pm_ra_cosdec_masyr", "pm_dec_masyr")]
            velocity = [float(item["radial_velocity_kms"]) * u + motion[0] * e + motion[1] * n for u, e, n in zip(radial, east, north)]
        row["radial_velocity_ref"] = f"{PREFIX}{item['dr4_source_id']} (gaia_source radial_velocity)"
        if not previous["radial_velocity_kms"]:
            row["notes"] = row["notes"].replace("Transverse-only source motion; radial velocity unavailable or withheld.", "Full source space motion using the Gaia DR4 radial velocity.")
    row.update({key: item[key] for key in fields})
    if "astrometry_ref" in changed:
        row["astrometry_ref"] = "; ".join(segments)
    if velocity:
        row.update({key: f"{value:.6f}" for key, value in zip(("vx_kms", "vy_kms", "vz_kms"), velocity)})
    if provenance is not None:
        provenance["gaiaDr4Bulk"] = {"dr4SourceId": item["dr4_source_id"], "decidedOn": "2026-12-22", "previousValues": previous}
