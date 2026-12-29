"""Author the shared, component-scoped companion pool for every catalog.

Membership comes from explicit reviewed definitions, physical MSC hierarchies,
or the individual-component CARMENES compilation. Never match sky proximity.
Selection limits apply to the landmark, not its companions. Frozen measurements
and the fields withheld from unresolved sources are retained in the audit.
"""

import argparse
import collections
import copy
import csv
import hashlib
import json
import math
import re
from pathlib import Path
from statistics import median
from urllib.parse import urlencode

from catalog_sources import gaia_dr4
from catalog_sources.adapters import eligible_gaia_physical, gsp_phot_metallicity_rejected, read_gaia_tap
from catalog_sources.enrichment import GAIA_REPUBLICATIONS, contradicts_class, estimate_temperature, derive_physical, flame_withheld
from catalog_sources.ordinary_binaries import orbit_pairs, matching_members
from catalog_sources.spectroscopic_binaries import FILES as SB9_FILES, best_orbit, sb9_systems
from catalog_sources.companion_properties import apply_literature, property_coverage
from catalog_sources.classification import ULTRACOOL_TYPES, contradicted, gcvs_labels, prune_subtypes, simbad_brown_dwarf, spectral_labels
from catalog_sources.preservation import catalog_withheld, pool_losses, retain_frozen_source, reviewed_record_removal
from catalog_sources.shared_objects import REVIEW as SHARED_OBJECT_REVIEW, reviewed_objects
from catalog_sources.bright_system_motion import apply_bright_system_motion, placed_vector
from catalog_sources.constellation_motion import VELOCITY, apply_constellation_motion
from catalog_sources.hierarchy_splits import apply_hierarchy_splits
from catalog_sources.cluster_astrometry import apply_cluster_astrometry, apply_related_astrometry
from catalog_sources.precision import calculated_float
from catalog_sources.izar_review import apply_izar_review
from catalog_sources.long_baseline_motion import apply_long_baseline_motion
from catalog_sources.giant_temperatures import apply_giant_temperatures
from catalog_sources.component_subtypes import apply_component_subtypes

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "catalog-work/star-systems"
# Reviewed Gaia DR4 orbits (temp/gaia-dr4-plan.md, step 5).
GAIA_DR4_ORBITS = ROOT / "catalog-work/gaia-dr4/adopted-orbits-20261210.json"
OUTPUT = ROOT / "src/data/stellar-companions.json"
IDENTITIES = ROOT / "src/data/stellar-system-identities.json"
# Systems reviewed with the Notable distant stars catalog, such as Wolf–Rayet binaries, keep their own components.
COMPACT_IDENTITIES = ROOT / "src/data/compact-system-identities.json"
FIELDS = ("temperature_k", "mass_solar", "luminosity_solar", "radius_solar", "metallicity_dex", "age_gyr")
COMPOSITE = re.compile(r"\+\s*(?:[OBAFGKM](?:\d|:|$)|D[A-Z]|W[CN])", re.I)
WDS_LABEL = re.compile(r"WDS J(\d{5}[+-]\d{4})([A-Z][A-Za-z]*)?")
# MSC parallax codes for orbital, dynamical, literature and Gaia DR3 NSS (binary) solutions.
MSC_BINARY_PARALLAX = {"dyn", "orb", "ORB", "bib", "DR3N"}


def read_json(path):
    return json.loads(path.read_text())


def read_csv(path):
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle))


def number(value):
    if value is None or str(value).strip() in {"", "--", "---"}:
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def unique(values):
    return list(dict.fromkeys(value for value in values if value))


def retained_measurement(original, adopted):
    if isinstance(original, (int, float)) and isinstance(adopted, (int, float)):
        return math.isclose(original, adopted, rel_tol=1e-9, abs_tol=1e-9)
    if isinstance(original, dict) and isinstance(adopted, dict):
        return all(value is None or retained_measurement(value, adopted.get(key)) for key, value in original.items())
    if isinstance(original, list) and isinstance(adopted, list):
        return all(value in adopted for value in original)
    return original == adopted


def spectrum(value):
    return re.sub(r"\s+", "", value or "") or None


def mk_class(value):
    """Class letter and luminosity class of an MK type; None without a subtype (a bare "OB")."""
    match = re.match(r"(?:[a-z]{1,2})?([OBAFGKM])\d", value or "")
    stage = re.search(r"(VI|IV|V|III|II|I)(?![IV])", re.sub(r"^[a-z]*[OBAFGKM][\d.]*", "", value or ""))
    return (match[1], stage and stage[1]) if match else None


def class_conflict(own, msc):
    """The class letter or luminosity class differs, or MSC claims I/II for a type without one (HD 158704 A, B9pHgMn).
    A truncated MSC field (K1.5IIIb as "K1.5I") and a bare type ("OB") are no conflict."""
    own_class, msc_class = mk_class(own), mk_class(msc)
    if not own_class or not msc_class or own.startswith(msc):
        return False
    if own_class[0] != msc_class[0]:
        return True
    if own_class[1] and msc_class[1]:
        return own_class[1] != msc_class[1]
    return own_class[1] is None and msc_class[1] in ("I", "II")


def csv_star(row, identities, stats):
    identity = identities.get(row["id"], {})
    star = {field: number(row.get(field)) for field in (*FIELDS, "absolute_mag", "epoch", "x_pc", "y_pc", "z_pc", "vx_kms", "vy_kms", "vz_kms")}
    star.update({field: row.get(field) or None for field in ("type", "id", "name", "spectral_type", "constellation", "metallicity_kind")})
    star["name"] = identity.get("sourceName", identity.get("name", star["name"]))
    preferred_alias = [identity["name"]] if identity.get("sourceName") else []
    star["designations"] = unique([*identity.get("designations", []), *preferred_alias, row["name"], *row.get("designations", "").split("|")])
    star["notes"] = row.get("notes", "")
    star["raw_astrometry"] = None
    if row.get("ra_deg"):
        star["raw_astrometry"] = {field: number(row.get(field)) for field in ("ra_deg", "dec_deg", "parallax_mas", "parallax_error_mas", "pm_ra_cosdec_masyr", "pm_ra_error_masyr", "pm_dec_masyr", "pm_dec_error_masyr", "radial_velocity_kms", "radial_velocity_error_kms")}
        star["raw_astrometry"].update(epoch=number(row["astrometry_epoch"]), astrometry_ref=row["astrometry_ref"], radial_velocity_ref=row.get("radial_velocity_ref") or None)
    adopted_stats = stats.get(row["id"], {})
    star.update(subtypes=unique(row.get("subtypes", "").split("|")) or adopted_stats.get("subtypes", []),
                known_planets=number(row.get("known_planets")) if row.get("known_planets") else adopted_stats.get("known_planets"))
    star["apparent_mag"] = number(row.get("apparent_mag"))
    if star["apparent_mag"] is None:
        star["apparent_mag"] = -26.74 if star["id"] == "sun" else calculated_float(star["absolute_mag"] + 5 * math.log10(math.hypot(star["x_pc"], star["y_pc"], star["z_pc"]) / 10)) if star["absolute_mag"] is not None else None
    return star


def individual_source(source, label):
    """An exact component row; SIMBAD may resolve "X A" to the unresolved system X itself."""
    return bool(source) and bool(re.search(r"\s" + re.escape(label) + r"$", source["main_id"])) and source["otype"] not in {"**", "SB*", "EB*"} \
        and len(re.split(r"\++(?=\s*(?:[OBAFGKMLTY]|D[A-Z]|W[CN]))", source["sp_type"])) == 1


def optical_wds_source(source, root, rows, label):
    """A SIMBAD "WDS J...X" star that cannot be MSC's component X: SIMBAD can keep the letter for an older optical
    companion (Lambda Mus B is MSC's 0.155" M dwarf, SIMBAD's HJ 4471B a background star 32" away at 1.19 mas).
    Both its parallax and its distance from the primary must contradict MSC."""
    parallax, system = number(source["plx_value"]), number(root[3])
    separations = [number(row[7]) / (1000 if row[8] == "m" else 1) for row in rows if label in row[1:3] and row[8] in ("m", '"') and number(row[7])]
    if parallax is None or not system or not separations or abs(parallax - system) <= max(5 * (number(source["plx_err"]) or 0), 0.3 * system):
        return None
    dec = math.radians(float(root[2]))
    distance = math.hypot((float(source["ra"]) - float(root[1])) * math.cos(dec), float(source["dec"]) - float(root[2])) * 3600
    if distance <= 1.5 * max(separations) + 2:
        return None
    return {"simbadId": source["main_id"], "parallaxMas": parallax, "systemParallaxMas": system,
            "distanceArcsec": round(distance, 1), "mscSeparationArcsec": max(separations)}


def precise_parallax(astrometry, limit=0.1):
    astrometry = astrometry or {}
    parallax, error = astrometry.get("parallax_mas"), astrometry.get("parallax_error_mas")
    return bool(parallax and error and parallax > 0 and error / parallax <= limit)


def place(star, ra, dec, parallax, pmra, pmdec, epoch, reference):
    if parallax is None or parallax <= 0 or ra is None or dec is None:
        return
    distance = 1000 / parallax
    alpha, delta = math.radians(ra), math.radians(dec)
    direction = (math.cos(delta) * math.cos(alpha), math.cos(delta) * math.sin(alpha), math.sin(delta))
    east = (-math.sin(alpha), math.cos(alpha), 0)
    north = (-math.sin(delta) * math.cos(alpha), -math.sin(delta) * math.sin(alpha), math.cos(delta))
    # Linear transverse propagation to J2000, with no assumed radial/orbital motion.
    position = [distance * (direction[i] + (2000 - epoch) / 206264806.247 * ((pmra or 0) * east[i] + (pmdec or 0) * north[i])) for i in range(3)]
    rotation = ((-0.0548755604, -0.8734370902, -0.4838350155),
                (0.4941094279, -0.4448296300, 0.7469822445),
                (-0.8676661490, -0.1980763734, 0.4559837762))
    star.update(zip(("x_pc", "y_pc", "z_pc"), (round(sum(a * b for a, b in zip(axis, position)), 9) for axis in rotation)))
    if pmra is not None and pmdec is not None:
        star["raw_astrometry"] = dict(ra_deg=ra, dec_deg=dec, epoch=epoch, parallax_mas=parallax,
            parallax_error_mas=None, pm_ra_cosdec_masyr=pmra, pm_ra_error_masyr=None,
            pm_dec_masyr=pmdec, pm_dec_error_masyr=None, radial_velocity_kms=None,
            radial_velocity_error_kms=None, astrometry_ref=reference, radial_velocity_ref=None)


def blank_component(identifier, name, parent):
    star = {field: None for field in (*FIELDS, "metallicity_kind", "absolute_mag", "apparent_mag", "vx_kms", "vy_kms", "vz_kms", "raw_astrometry", "spectral_type", "known_planets")}
    star.update({field: parent[field] for field in ("x_pc", "y_pc", "z_pc", "epoch", "constellation")})
    star.update(id=identifier, name=name, type="star", designations=[], subtypes=[], notes="")
    return star


def retain_unresolved_photometry(star, parent, identities, evidence):
    """Keep the observed catalog-source flux separate from individual fields.

    The source aperture/companion contribution is not deblended. This value
    must never feed individual absolute magnitude or physical derivations.
    """
    if parent["apparent_mag"] is None:
        return
    main = identities.get(parent["id"], {}).get("simbadId")
    photometry = {"magnitude_v": round(parent["apparent_mag"], 6), "error_mag": None,
                  "scope": f"{parent['name']} catalog source; unresolved component contributions",
                  "source": "Reviewed parent catalog Johnson V; inverse of its adopted distance modulus",
                  "source_url": "https://simbad.cds.unistra.fr/simbad/sim-id?" + urlencode({"Ident": main}) if main else None}
    star["unresolved_photometry"] = photometry
    evidence["unresolvedPhotometry"] = {**photometry, "sourceStarId": parent["id"],
        "sourceAbsoluteMagnitude": parent["absolute_mag"],
        "sourceDistancePc": calculated_float(math.hypot(parent["x_pc"], parent["y_pc"], parent["z_pc"])),
        "sourceNotes": parent["notes"],
        "policy": "Observed catalog-source photometry only; no individual component flux inferred."}


def sb9_system_motion(parent, orbit):
    """A naked-eye parent keeps moving: its astrometry with the orbit's systemic velocity when one was fitted."""
    raw = parent.get("raw_astrometry") or {}
    if any(raw.get(field) is None for field in ("ra_deg", "dec_deg", "parallax_mas", "pm_ra_cosdec_masyr", "pm_dec_masyr")) or raw["parallax_mas"] <= 0:
        return None
    # SB9 marks a velocity that was held fixed instead of fitted with the text "Fixed".
    error = float(orbit["systemicErrorKms"]) if orbit and re.fullmatch(r"[\d.]+", orbit["systemicErrorKms"] or "") else None
    fitted = number(orbit["systemicKms"]) if error is not None else None
    velocity = fitted if fitted is not None else raw.get("radial_velocity_kms")
    if velocity is None:
        return None
    adopted = {**raw, **({"radial_velocity_kms": fitted, "radial_velocity_error_kms": error,
                          "radial_velocity_ref": f"{orbit['bibcode']}; {'orbital' if orbit['bibcode'].startswith('Gaia DR4') else 'SB9'} systemic velocity"} if fitted is not None else {})}
    # The position's distance may be a Bailer-Jones, reviewed or co-moving-group distance.
    return adopted, placed_vector(raw, parent, velocity)


# Members of one physical system share its distance unless their own distances are plausibly resolved.
SYSTEM_DISTANCE_PLAUSIBLE = 3     # line-of-sight offset allowed, in projected separations
SYSTEM_DISTANCE_AUTOMATIC = 0.05  # larger corrections are held for review
SHARED_ASTROMETRY = re.compile(r"shared (?:parent|primary|system)|Shared system snapshot", re.I)
REVIEWED_ASTROMETRY = re.compile(r"reviewed|Gaia DR4|orbit|cluster parallax|photometric distance")
DEFAULT_DISTANCES = {"Bailer-Jones EDR3 geometric posterior median", "inverse SIMBAD compiled parallax"}
SYSTEM_DISTANCE_GAIA = WORK / "system-distance-gaia-dr3-20261218.csv"
SYSTEM_DISTANCE_DR4 = ROOT / "catalog-work/gaia-dr4/adopted-system-distances-20261218.json"
FOLLOWS_DISTANCE = ("M_V =", "at the adopted distance")  # component-fill estimates recomputed from the shown distance
DISTANCE_FREE_MASS = "SB9 velocities"  # masses from velocity amplitudes and an inclination
CLEAN_RUWE = 1.4


def apply_system_light(definitions, pool, audit):
    """Once every position is final, give members without their own V the measured light that includes theirs.

    An inner pair whose MSC magnitude was withheld as blended keeps it as the pair's light on its primary (Regor Ba:
    V 4.27 of Ba+Bb), unless a member at that position has its own V or light. A member at the very position of the
    one member that carries its system's light, as hidden secondaries are, is shown by that light (13 Cet Ab by Aa);
    map_star_id names the carrier, so the light is drawn once."""
    def place(star):
        return tuple(round(star[axis], 6) for axis in ("x_pc", "y_pc", "z_pc"))

    for system in definitions:
        members = [pool[component["starId"]] for component in system["components"] if component["starId"] in pool]
        for star in members:
            record = audit["componentRecords"].get(star["id"], {})
            withheld = record.get("withheldPhotometry", {})
            here = [other for other in members if other is not star and place(other) == place(star)]
            if "V" not in withheld or star["apparent_mag"] is not None or star.get("unresolved_photometry") or any(
                    other["apparent_mag"] is not None or other.get("unresolved_photometry") for other in here):
                continue
            _, primary, secondary, pair, *_ = record["membership"]["subsystem"]
            star["unresolved_photometry"] = {"magnitude_v": withheld["V"], "error_mag": None,
                "scope": f"{system['name']} {pair}: combined light of {primary}+{secondary}; unresolved component contributions",
                "source": "MSC 2026-06-19 subsystem magnitude", "source_url": system.get("sourceUrl")}
            withheld["adoptedAsSystemLight"] = True
        for star in members:
            carriers = [other for other in members if other is not star and place(other) == place(star)
                        and other.get("unresolved_photometry") and "map_star_id" not in other["unresolved_photometry"]]
            if star["apparent_mag"] is None and star["absolute_mag"] is None and not star.get("unresolved_photometry") and len(carriers) == 1:
                star["unresolved_photometry"] = {**carriers[0]["unresolved_photometry"], "map_star_id": carriers[0]["id"]}
                audit["componentRecords"].setdefault(star["id"], {})["systemLight"] = {"mapStarId": carriers[0]["id"],
                    "policy": "Unresolved at the carrier's position; its measured system light includes this member's, so the map draws it once."}


def apply_system_distances(definitions, pool, catalog_ids, audit):
    """Independent parallaxes of bound stars scatter them along the line of sight: 128 Car C sat 341,000 AU behind A,
    19" away. Members are placed best first: own astrometry before shared approximations; a reviewed distance, then a
    clean Gaia parallax (DR4 bulk refresh, or DR3 with RUWE <= CLEAN_RUWE), then another measured one, then a perturbed Gaia DR3 parallax; within
    each, the most precise, in component order. Each later member is judged against the placed member nearest to it on
    the sky; if its own distance puts it more than SYSTEM_DISTANCE_PLAUSIBLE projected separations in front of or behind
    that member, it moves to that member's distance along its own direction (AT Mic C joins AT Mic B, not AU Mic 1.3
    degrees away; Proxima Cen keeps its resolved offset). Its own parallax stays in raw_astrometry; the transverse
    velocity and absolute magnitude follow the position, members that shared one motion keep sharing the vector of the star it
    came from, and a catalog row keeps its own-parallax record as a retained source. Corrections above SYSTEM_DISTANCE_AUTOMATIC mean the parallaxes disagree; those members keep their own
    distance and are held for review, unless SYSTEM_DISTANCE_DR4 settles the system: its anchor star moves first to the
    clean Gaia DR4 distance, and no correction in that system is held. A star moved by more than that limit takes the
    physical values of the 2026-12-16 distance review: luminosity scales with the distance squared and radius with the
    distance, while masses and ages that rest on its own distance are withheld; main-sequence and Mann estimates follow
    the new absolute magnitude in the next component fill (scripts/author-component-fill.py)."""
    gaia = {row["source_id"]: (float(row["parallax"]), float(row["ruwe"])) for row in read_csv(SYSTEM_DISTANCE_GAIA) if row["parallax"] and row["ruwe"]}
    adopted = {item["systemId"]: item for item in read_json(SYSTEM_DISTANCE_DR4)["systems"]}

    def distance(star):
        return math.hypot(star["x_pc"], star["y_pc"], star["z_pc"])

    def rank(star):
        raw = star.get("raw_astrometry") or {}
        methods = set(re.findall(r"; ([^;]+) distance; absolute V", star["notes"]))
        reviewed = bool(REVIEWED_ASTROMETRY.search(raw.get("astrometry_ref") or "") or methods - DEFAULT_DISTANCES or "Parallax: reviewed" in star["notes"])
        parallax, error = raw.get("parallax_mas"), raw.get("parallax_error_mas")
        # The bulk refresh names Gaia DR4 for clean but not individually reviewed values.
        bulk = gaia_dr4.bulk().get(star["id"])
        if bulk and bulk["parallax_mas"] and parallax == float(bulk["parallax_mas"]):
            return (False, 1, error / parallax)
        if bulk and not bulk["parallax_mas"]:
            reviewed = bool(REVIEWED_ASTROMETRY.search(re.sub(r"proper motion Gaia DR4 \d+", "", raw["astrometry_ref"])) or methods - DEFAULT_DISTANCES or "Parallax: reviewed" in star["notes"])
        # RUWE describes the star's parallax only when that parallax is its Gaia DR3 one, possibly zero-point corrected (CNS5).
        ruwe = next((gaia[name[9:]][1] for name in star["designations"] if name.startswith("Gaia DR3 ") and name[9:] in gaia
                     and parallax and abs(parallax - gaia[name[9:]][0]) <= 0.1), None)
        quality = 0 if reviewed else 1 if ruwe is not None and ruwe <= CLEAN_RUWE else 3 if ruwe is not None else 2
        return (bool(SHARED_ASTROMETRY.search(raw.get("astrometry_ref") or "")), quality,
                error / parallax if parallax and error and parallax > 0 else math.inf)

    def separation(star, other):
        cosine = sum(star[key] * other[key] for key in ("x_pc", "y_pc", "z_pc")) / (distance(star) * distance(other))
        return math.acos(max(-1, min(1, cosine)))

    def reviews(star):
        """Reviewed literature and component-fill adoptions of a star, latest first."""
        review = audit["componentRecords"].get(star["id"], {}).get("reviewedLiterature")
        while review:
            yield review
            review = review.get("previousReview")

    def basis(star, field):
        return next((review["adopted"][field] for review in reviews(star) if field in review.get("adopted", {})), {})

    def distance_free(star, field):
        """A value that an observation from velocity amplitudes and an inclination reproduces, adopted or not."""
        return any(item and item.get("source", "").startswith(DISTANCE_FREE_MASS) and math.isclose(item["value"], star[field], rel_tol=0.02)
                   for review in reviews(star) for item in (review.get("adopted", {}).get(field), (review.get("retained", {}).get(field) or {}).get("unusedLiterature")))

    def physical(star, scale):
        follows = {field for field in ("luminosity_solar", "radius_solar", "mass_solar", "age_gyr")
                   if any(text in basis(star, field).get("section", "") for text in FOLLOWS_DISTANCE)}
        rescaled = [field for field, power in (("luminosity_solar", 2), ("radius_solar", 1)) if star[field] is not None and field not in follows]
        star.update({field: float(f"{star[field] * scale ** (2 if field == 'luminosity_solar' else 1):.8g}") for field in rescaled})
        withheld = [field for field in ("mass_solar", "age_gyr") if star[field] is not None and field not in follows
                    and not distance_free(star, field)]
        star.update(dict.fromkeys(withheld, None))
        observations = star.get("stellar_observations") or {}
        if "mass_model" in observations and "mass_solar" not in follows:
            del observations["mass_model"]
            withheld.append("model mass")
        if not rescaled and not withheld:
            return None
        label = lambda fields: [field.split("_")[0] if "_" in field else field for field in fields]
        parts = [*([" and ".join(label(rescaled)) + " rescaled to it"] if rescaled else []),
                 *([", ".join(label(withheld)) + " withheld, as they rest on its own distance"] if withheld else [])]
        star["notes"] += " At the shown distance, " + "; ".join(parts) + "."
        return {"scale": calculated_float(scale), "rescaled": rescaled, "withheld": withheld}

    def move(star, current, target, shown, entry):
        scale = target / current
        original = {key: copy.deepcopy(value) for key, value in star.items() if key not in {"catalog_sources", "unresolved_photometry"}}
        direction = [star[key] / current for key in ("x_pc", "y_pc", "z_pc")]
        star.update({key: round(star[key] * scale, 9) for key in ("x_pc", "y_pc", "z_pc")})
        if star["vx_kms"] is not None:
            velocity = [star[key] for key in ("vx_kms", "vy_kms", "vz_kms")]
            radial = sum(v * u for v, u in zip(velocity, direction))
            star.update({key: round(radial * u + (v - radial * u) * scale, 6) for key, v, u in zip(("vx_kms", "vy_kms", "vz_kms"), velocity, direction)})
        if star["absolute_mag"] is not None:
            star["absolute_mag"] = calculated_float(star["absolute_mag"] - 5 * math.log10(scale))
        star["notes"] += f" Shown at the system distance {shown} ({target:.2f} pc); its own parallax gives {current:.2f} pc."
        if abs(scale - 1) > SYSTEM_DISTANCE_AUTOMATIC and (changed := physical(star, scale)):
            entry["physicalValues"] = changed
        if star["id"] in catalog_ids or "physicalValues" in entry:
            retain_frozen_source(star.setdefault("catalog_sources", []), {"catalog_id": "system-distance-before-20261218", "record": original,
                "scope": "This star at its own parallax, before it was shown at its system's distance. Retained source values, not the shown position."})
        moved[star["id"]] = entry

    moved, held, done = {}, [], set()
    for system in definitions:
        members = [pool[c["starId"]] for c in system["components"] if c["starId"] in pool and c["starId"] not in done and pool[c["starId"]]["x_pc"] is not None]
        done |= {star["id"] for star in members}
        sharing = collections.defaultdict(list)
        for star in members:
            if star["vx_kms"] is not None:
                sharing[tuple(star[key] for key in VELOCITY)].append(star)
        order, limit = sorted(members, key=rank), SYSTEM_DISTANCE_AUTOMATIC
        if adoption := adopted.get(system["id"]):
            anchor = pool.get(adoption["anchorStarId"])
            if anchor not in members:
                raise ValueError(f"Gaia DR4 system distance anchor drifted: {system['id']} {adoption['anchorStarId']}")
            order, limit = [anchor, *(star for star in order if star is not anchor)], math.inf
            current, target = distance(anchor), 1000 / adoption["parallaxMas"]
            move(anchor, current, target, f"from Gaia DR4 {adoption['dr4SourceId']} ({adoption['parallaxMas']} +/- {adoption['parallaxErrorMas']} mas, bias-corrected)",
                 {"systemId": system["id"], "gaiaDr4SourceId": adoption["dr4SourceId"], "ownDistancePc": calculated_float(current), "systemDistancePc": calculated_float(target)})
        placed = []
        for star in order:
            current = distance(star)
            nearest = min(placed, key=lambda other: separation(star, other), default=None)
            placed.append(star)
            if nearest is None:
                continue
            target = distance(nearest)
            projected = separation(star, nearest) * min(current, target)
            if abs(current - target) <= SYSTEM_DISTANCE_PLAUSIBLE * projected:
                continue
            entry = {"systemId": system["id"], "referenceId": nearest["id"], "ownDistancePc": calculated_float(current),
                     "systemDistancePc": calculated_float(target), "projectedSeparationAu": round(projected * 206264.806)}
            if abs(target / current - 1) > limit:
                held.append({"id": star["id"], "name": star["name"], **entry})
                continue
            move(star, current, target, f"of {nearest['name']}", entry)
        # A shared motion is one vector for the whole system; rescaling it per star would pull bound members apart.
        for sharers in sharing.values():
            source = audit["componentRecords"].get(sharers[0]["id"], {}).get("constellationSystemMotion", {}).get("motionSourceStarId")
            donor = next((star for star in sharers if star["id"] == source), sharers[0])
            for star in sharers:
                if star["id"] in catalog_ids and star["id"] not in moved and any(star[key] != donor[key] for key in VELOCITY):
                    retain_frozen_source(star.setdefault("catalog_sources", []), {"catalog_id": "system-distance-before-20261218",
                        "record": {key: copy.deepcopy(value) for key, value in star.items() if key not in {"catalog_sources", "unresolved_photometry"}},
                        "scope": "This star before its shared system motion followed the shown distance of the star it came from. Retained source values, not the shown motion."})
                star.update({key: donor[key] for key in VELOCITY})
    audit["systemDistances"] = {"policy": " ".join(apply_system_distances.__doc__.split()), "moved": moved, "held": held}


EVOLVED_STAGES = {"Giant", "Bright giant", "Supergiant", "Red giant", "Red supergiant", "Yellow supergiant", "Blue supergiant",
                  "Evolved supergiant", "Asymptotic giant branch"}
EVOLVED_PULSATION = {"Cepheid variable", "Classical Cepheid", "Type II Cepheid", "Mira variable", "Semiregular variable", "RV Tauri variable"}


def build():
    inputs = [ROOT / "src/data/star-systems.json", ROOT / "src/data/object-designations.json", ROOT / "src/data/object-stats.json"]
    original = read_json(inputs[0])
    identities, stats = (read_json(path)["objects"] for path in inputs[1:])
    definitions = copy.deepcopy(original["systems"])
    aliases = {identifier: c["starId"] for s in definitions for c in s["components"] for identifier in [c["starId"], *c.get("alternateStarIds", [])]}
    stars = {}
    catalog_sources = []
    # Naked-eye stars copies curated rows and adds unresolved single records; only reviewed SB9 parents are authored here.
    sb9_review = read_json(WORK / "spectroscopic-binaries-review.json")
    naked_eye_parents = set(sb9_review["nakedEyeParents"]) | set(read_json(WORK / "gaia-double-lined-review.json")["adopted"]) | set(read_json(GAIA_DR4_ORBITS)["companions"])
    sources = [*sorted((ROOT / "src/data/catalogs").glob("*/stars.csv")),
               ROOT / "catalog-work/famous-cluster-stars/retired-catalog/stars.csv",
               ROOT / "catalog-work/bright-stars/retired-catalog/stars.csv"]
    catalog_rows = [(path, read_json(path.parent / "catalog.json")["id"] if path.parent != ROOT / "src/data" else "nearest-neighbors", read_csv(path))
                    for path in [*sorted(sources, key=lambda p: read_json(p.parent / "catalog.json")["id"]), ROOT / "src/data/stars.csv"]]
    # Batch admission runs the same exact-identity rules on every other naked-eye row. A row that
    # another catalog also provides stays with that catalog's copy; held rows wait for review.
    batch_naked_eye = set()
    if sb9_review["nakedEyeBatchAdmission"]:
        provided = {row["id"] for _, catalog_id, rows in catalog_rows if catalog_id != "naked-eye-stars" for row in rows}
        batch_naked_eye = {row["id"] for _, catalog_id, rows in catalog_rows if catalog_id == "naked-eye-stars" for row in rows
                           if row["id"] not in provided | naked_eye_parents | set(sb9_review["nakedEyeHeld"])}
        naked_eye_parents |= batch_naked_eye
    for path, catalog_id, rows in catalog_rows:
        inputs.append(path)
        for row in rows:
            if catalog_id == "naked-eye-stars" and row["id"] not in naked_eye_parents:
                continue
            star = csv_star(row, identities, stats)
            catalog_sources.append({"catalog_id": catalog_id, "record": copy.deepcopy(star)})
            canonical = aliases.get(star["id"], star["id"])
            # Reviewed nearby individual records outrank legacy overlay copies.
            if canonical not in stars or star["id"] == canonical:
                star["id"] = canonical
                stars[canonical] = star
    identity_ids = collections.defaultdict(set)
    for identifier, star in stars.items():
        for name in star["designations"]:
            identity_ids[" ".join(name.split())].add(identifier)
    wds_rows = collections.defaultdict(lambda: collections.defaultdict(set))
    for name, ids in identity_ids.items():
        if match := WDS_LABEL.fullmatch(name):
            wds_rows[match[1]][match[2] or ""].update(ids)

    files = [WORK / f"catalog-companions-{name}.{suffix}" for name, suffix in
             [("msc", "json"), ("cifuentes", "json"), ("simbad", "csv"), ("atmospheres", "csv"), ("gaia", "csv"), ("overrides", "json")]]
    inputs += files
    msc, cifuentes = read_json(files[0]), read_json(files[1])
    reselected = set(msc.get("reselectedWds", []))
    hierarchy_path = WORK / "reviewed-regor.json"
    hierarchy_review = read_json(hierarchy_path)
    inputs.append(hierarchy_path)
    # Exact component identities of batch-admitted naked-eye systems, frozen from the SIMBAD IDIA mirror,
    # and Gaia DR3 astrophysical parameters of the components Gaia resolves (ESA archive).
    component_paths = [WORK / f"naked-eye-components-{name}-20261120.{suffix}" for name in ("simbad", "atmospheres", "gaia") for suffix in ("csv", "adql")]
    inputs += component_paths
    component_rows = read_csv(component_paths[0])
    component_sources = {" ".join(r["query_id"].split()): r for r in component_rows}
    simbad_rows, atmosphere_rows = read_csv(files[2]), read_csv(files[3]) + read_csv(component_paths[2])
    gaia = {r.identity.gaia_dr3_id: r for path in (component_paths[4], files[4]) for r in read_gaia_tap(path)}
    simbad = {" ".join(r["query_id"].split()): r for r in simbad_rows}
    atmospheres = collections.defaultdict(list)
    for row in atmosphere_rows:
        atmospheres[row["oidref"]].append(row)
    gaia_oids = collections.defaultdict(set)
    for row in [*simbad_rows, *component_rows]:
        for name in row["ids"].split("|"):
            if name.startswith("Gaia DR3 "):
                gaia_oids[name.split()[-1]].add(row["oid"])
    audit = {"sources": {}, "withheldHierarchies": [], "componentRecords": {}, "remainingCompositeRecords": [], "compositeReviewQueue": [], "mscSpectralConflicts": []}
    pool = {}

    def enrich(star, source, evidence):
        withheld_match = re.search(r"Withheld individual fields: ([a-z_, ]+)\.", star["notes"])
        withheld = set(withheld_match[1].split(", ")) if withheld_match else set()
        if source and not COMPOSITE.search(source["sp_type"]) and not source["sp_type"].endswith("+"):
            star["type"] = "white_dwarf" if source["otype"] == "WD*" or source["sp_type"].startswith("D") else "brown_dwarf" if simbad_brown_dwarf(source["otype"], source["sp_type"], source["main_id"]) else star["type"]
            star["spectral_type"] = spectrum(source["sp_type"]) or star["spectral_type"]
            star["designations"] = unique([*star["designations"], source["main_id"], *source["ids"].split("|")])
            evidence["simbad"] = {"queryId": source["query_id"], "mainId": source["main_id"], "oid": source["oid"], "spectralBibcode": source["sp_bibcode"]}
            observations = atmospheres[source["oid"]]
            for field, source_field in [("temperature_k", "teff"), ("metallicity_dex", "fe_h")]:
                valid = [r for r in observations if number(r[source_field]) is not None and (field != "temperature_k" or number(r[source_field]) > 0)
                         and r["bibcode"] not in GAIA_REPUBLICATIONS]
                if star[field] is None and field not in withheld and valid:
                    star[field] = median(number(r[source_field]) for r in valid)
                    if field == "temperature_k":
                        star[field] = round(star[field])
                    else:
                        star["metallicity_kind"] = "[Fe/H]"
                    evidence[field] = {"method": "median of published individual-object measurements in SIMBAD", "measurements": valid}
            for name in source["ids"].split("|"):
                if not name.startswith("Gaia DR3 ") or len(gaia_oids[name.split()[-1]]) != 1:
                    continue
                physical = eligible_gaia_physical(gaia.get(name.split()[-1]))
                gaia_temperature = physical["temperature_k"].value if "temperature_k" in physical else None
                invalid = flame_withheld(gaia_temperature, star["temperature_k"],
                                         star["metallicity_dex"] if star["metallicity_kind"] == "[Fe/H]" else None,
                                         physical["metallicity_dex"].value if "metallicity_dex" in physical else None)
                if gsp_phot_metallicity_rejected(star["spectral_type"]):
                    invalid = invalid | {"metallicity_dex"}
                for field, observation in physical.items():
                    if star[field] is None and field not in withheld | invalid and star["type"] == "star":
                        star[field] = observation.value
                        if field == "metallicity_dex":
                            star["metallicity_kind"] = "[M/H]"
                        evidence[field] = observation.to_dict()
            # Use an individual V measurement; shared distance is approximate for close binaries.
            if star["absolute_mag"] is None and "absolute_mag" not in withheld and number(source["V"]) is not None:
                star["apparent_mag"] = number(source["V"])
                distance = math.hypot(star["x_pc"], star["y_pc"], star["z_pc"])
                star["absolute_mag"] = calculated_float(star["apparent_mag"] - 5 * math.log10(distance / 10))
                evidence["absolute_mag"] = {"method": "individual SIMBAD Johnson V and adopted component distance; no extinction correction", "V": star["apparent_mag"]}
        row = {"id": star["id"], "type": star["type"], "notes": star["notes"], "spectral_type": star["spectral_type"] or "", **{field: star[field] for field in FIELDS}}
        for method in (estimate_temperature, derive_physical):
            previous_notes = row["notes"]
            adopted = method(row)
            for field, observation in adopted.items():
                if star[field] is None and field not in withheld:
                    star[field] = number(row[field])
                    evidence[field] = observation
                else:
                    # A withheld value is not adopted, so neither is its derivation note nor its use as a later input.
                    row[field] = star[field]
                    row["notes"] = previous_notes
        star["notes"] = row["notes"] + " Component-scoped catalog measurements/estimates; details in catalog-work/star-systems/catalog-companions-audit.json."
        audit["componentRecords"][star["id"]] = evidence
        pool[star["id"]] = star

    # Every already reviewed system is available from any represented member.
    for system in definitions:
        for component in system["components"]:
            if component["starId"] not in stars:
                raise ValueError(f"Missing reviewed component {component['starId']}")
            pool[component["starId"]] = copy.deepcopy(stars[component["starId"]])

    # Explicit source-reviewed pairs also cover ordinary binaries absent from
    # MSC (three or more stars) and single-primary spectral classifications.
    reviewed_path = WORK / "catalog-companions-reviewed.json"
    reviewed = read_json(reviewed_path)
    inputs += [reviewed_path, *(ROOT / path for path in reviewed["frozenInputs"])]
    for review in reviewed["systems"]:
        parent = stars[review["parentStarId"]]
        system = {key: review[key] for key in ("id", "name", "sourceRef", "sourceUrl")}
        system["components"] = []
        # A reviewed hierarchy can complete a catalog-authored system in place,
        # keeping its stable ID while relabelling and adding exact members.
        extended = next((s for s in definitions if s["id"] == review["id"]), None)
        if extended:
            if {c["starId"] for c in extended["components"]} - {m["starId"] for m in review["components"]}:
                raise ValueError(f"Reviewed extension drops a component: {review['id']}")
            definitions.remove(extended)
            system = {**extended, **system, "components": []}
        for member in review["components"]:
            identifier, label = member["starId"], member["label"]
            if identifier in pool and not (extended and any(c["starId"] == identifier for c in extended["components"])):
                raise ValueError(f"Reviewed addition duplicates a component: {identifier}")
            star = pool.get(identifier) or (copy.deepcopy(stars[identifier]) if identifier in stars else blank_component(identifier, f"{review['name']} {label}", parent))
            star["name"] = f"{review['name']} {label}"
            star["type"] = member.get("type", star["type"])
            star["designations"] = unique([*star["designations"], *member["designations"]])
            if astrometry := member.get("astrometry"):
                place(star, astrometry["ra_deg"], astrometry["dec_deg"], astrometry["parallax_mas"],
                      astrometry["pm_ra_cosdec_masyr"], astrometry["pm_dec_masyr"], astrometry["epoch"], astrometry["astrometry_ref"])
                star["raw_astrometry"].update(astrometry)
            star["notes"] += " " + member["note"]
            pool[identifier] = star
            audit["componentRecords"][identifier] = {"membership": review["evidence"],
                "component": label, "astrometryScope": member["note"]}
            previous = next((c for c in extended["components"] if c["starId"] == identifier), {}) if extended else {}
            component = {**previous, **{key: member[key] for key in ("starId", "label", "alternateStarIds") if key in member}}
            system["components"].append(component)
        definitions.append(system)

    reviewed_ids = set(pool) | {alias for s in reviewed["systems"] for c in s["components"] for alias in c.get("alternateStarIds", [])}
    inputs.append(COMPACT_IDENTITIES)
    reviewed_ids |= {c["starId"] for s in read_json(COMPACT_IDENTITIES)["systems"] for c in s["components"]}
    comp = collections.defaultdict(dict)
    for line in msc["tables"]["comp.tsv"]:
        row = list(map(str.strip, line.split("|")))
        comp[row[0]][row[8]] = row
    subsystems = collections.defaultdict(list)
    for line in msc["tables"]["sys.tsv"]:
        row = list(map(str.strip, line.split("|")))
        subsystems[row[0]].append(row)
    # MSC hierarchies that replaced composite/ORB6/SB9 batch systems keep those components' record IDs.
    reconciliation_path = WORK / "msc-batch-reconciliation.json"
    inputs.append(reconciliation_path)
    reconciliation = read_json(reconciliation_path)["systems"]
    # MSC subsystems a review rejected; their companion is not a confirmed star (Wasat Ab).
    withdrawals_path = WORK / "reviewed-companion-withdrawals.json"
    inputs.append(withdrawals_path)
    withdrawals = read_json(withdrawals_path)["objects"]
    withdrawn = {tuple(item["mscSubsystem"]) for item in withdrawals if "mscSubsystem" in item}
    # The published letter of an MSC component whose MSC letter WDS gives to an optical star (Lambda Mus C, MSC B).
    labels_path = WORK / "reviewed-msc-labels.json"
    inputs.append(labels_path)
    published_labels = {wds: {label: review["label"] for label, review in labels.items()} for wds, labels in read_json(labels_path)["systems"].items()}
    # Reviewed parallaxes of unresolved MSC members: a wide companion's clean Gaia DR3, Hipparcos 2007 or an
    # orbit-aware literature value where MSC's compiled parallax and the row's own (often perturbed) one disagree.
    parallax_path = WORK / "reviewed-msc-parallaxes.json"
    parallax_review = read_json(parallax_path)
    inputs += [parallax_path, *(ROOT / path for path in parallax_review["frozenInputs"].values())]
    frozen = {role: read_csv(ROOT / path) for role, path in parallax_review["frozenInputs"].items()}
    reviewed_sources = {"gaiaDr3": {row["source_id"]: (row["parallax"], row["parallax_error"]) for row in frozen["gaiaDr3"]},
                        "gaiaDr3Orbit": {row["source_id"]: (row["parallax"], row["parallax_error"]) for row in frozen["gaiaDr3Orbit"]},
                        "hipparcos2007": {row["HIP"]: (row["Plx"], row["e_Plx"]) for row in frozen["hipparcos2007NakedEye"]},
                        "hipparcos1997": {},
                        "gaiaDr4": {item["dr4SourceId"]: (item["parallaxMas"], item["parallaxErrorMas"]) for item in gaia_dr4.adopted()[1].values()}}
    gaia_dr4_dates = {item["dr4SourceId"]: item["decidedOn"] for item in gaia_dr4.adopted()[1].values()}
    inputs += (*gaia_dr4.ADOPTED, gaia_dr4.BULK)
    for row in frozen["hipparcos"]:
        kind = {"I/239": "hipparcos1997", "I/311": "hipparcos2007"}[row["catalog"]]
        if row["Plx"] and reviewed_sources[kind].setdefault(row["HIP"], (row["Plx"], row["e_Plx"])) != (row["Plx"], row["e_Plx"]):
            raise ValueError(f"Frozen Hipparcos rows disagree: HIP {row['HIP']}")
    source_names = {"gaiaDr3": "Gaia DR3 {}", "gaiaDr3Orbit": "Gaia DR3 orbital solution (nss_two_body_orbit) {}",
                    "hipparcos2007": "Hipparcos 2007 (van Leeuwen 2007) HIP {}", "hipparcos1997": "Hipparcos 1997 (ESA 1997) HIP {}",
                    "gaiaDr4": "Gaia DR4 {} (bias-corrected; adopted {})"}

    def reviewed_parallax(wds, label, record):
        review = parallax_review["systems"].get(wds, {}).get(label)
        if not review:
            return None
        if number(record[3]) != review["mscParallax"]:
            raise ValueError(f"MSC parallax of {wds} {label} drifted from the reviewed {review['mscParallax']}")
        if review["decision"] == "keep":
            return None
        if "literature" in (source := review["source"]):
            return source["literature"]["parallaxMas"], source["literature"]["errorMas"], source["literature"]["reference"]
        (kind, identifier), = source.items()
        parallax, error = reviewed_sources[kind][identifier]
        return float(parallax), float(error), source_names[kind].format(identifier, gaia_dr4_dates.get(identifier))

    def component_position(wds, label, record):
        """MSC's position, or a reviewed measured one (Acrux B: MSC 1.5" from A, measured 4.0"), and its reference suffix."""
        position = parallax_review["systems"].get(wds, {}).get(label, {}).get("position")
        if not position:
            return float(record[1]), float(record[2]), ""
        if [float(record[1]), float(record[2])] != position["msc"] or position["epoch"] != 2000:
            raise ValueError(f"MSC position of {wds} {label} drifted from the reviewed {position['msc']}")
        return position["raDeg"], position["decDeg"], f"; position {position['reference']}"
    # A catalog row matching MSC's leaf while a companion within 1" has no row of its own measured both stars' light.
    # Luminosity and radius always include the companion; temperature, [Fe/H], mass and age are kept only when the
    # leaf outshines it by 2 mag in V. A reviewed component may keep a named pair value (12 Per A's [Fe/H]).
    kept_pair_values = {identifier: set(review.get("keepsPairValues", {}))
                        for identifier, review in read_json(WORK / "reviewed-companion-literature.json")["objects"].items()}
    blended_scopes = {}

    for wds, records in comp.items():
        matches = {}
        for label, row in records.items():
            matches[label] = sorted(set(identifier for key in [f"HIP {int(row[11])}", f"WDS J{wds}{label}"] for identifier in identity_ids.get(key, []) if int(row[11]) or key.startswith("WDS")), key=lambda identifier: (identifier.startswith("hip-"), identifier))
        matches = {label: ids for label, ids in matches.items() if ids}
        if not matches:
            continue
        # Existing literature-reviewed hierarchies have precedence over automatic MSC authoring.
        if any(identifier in reviewed_ids for ids in matches.values() for identifier in ids):
            continue
        trees = {}
        for row in subsystems[wds]:
            status = row[4]
            root = records.get("A", next(iter(records.values())))
            # E* (eclipse-time variation) detects the outer orbit dynamically, like E (V505 Sgr Aab-Ac).
            physical = "X" not in status and "?" not in status and (bool(re.search(r"(?:^|,)(?:V|v|S[123]|E\*?|o)(?:,|$)", status)) or status.startswith("C") and int(root[20]) >= 3)
            if not physical or (wds, row[1], row[2]) in withdrawn:
                audit["withheldHierarchies"].append({"wds": wds, "primary": row[1], "secondary": row[2], "status": status})
                continue
            # A minimum substellar mass without a directly seen spectrum is not a classified star.
            if re.fullmatch(r"(?:S1|A)(?:,(?:S1|A|a))*", status) and not row[13] and not float(row[12]) and row[17] == "m" and float(row[16]) < 0.075:
                continue
            trees[row[3]] = row
        # The hierarchical root (*) outranks a trapezium (t) group that shares its primary (Sigma Ori A-B, not A-C).
        roots = sorted((label for label in trees if label == "*" or not any(label in (r[1], r[2]) for r in trees.values())), key=lambda label: label != "*")
        if not roots:
            continue
        # Select the connected physical hierarchy containing the catalog landmark.
        def leaves(label, inherited=None):
            if label not in trees:
                return [(label, inherited)]
            row = trees[label]
            return [*leaves(row[1], (row, 0)), *leaves(row[2], (row, 1))]
        choices = [leaves(root) for root in roots]
        members = next((values for values in choices if any(label.startswith(matched) for label, _ in values for matched in matches)), [])
        # Regor's uncertain Aab-Ac link disconnects the confirmed Aa-Ab pair,
        # while two outer rows share the same MSC parent label. Reconcile only
        # the exact reviewed branches, without accepting the uncertain Ac star.
        if wds == hierarchy_review["wdsId"]:
            if [label for label, _ in members] != hierarchy_review["expectedAutomaticComponents"]:
                raise ValueError("Reviewed Regor automatic hierarchy drifted")
            members = []
            for member in hierarchy_review["components"]:
                branches = [row for row in subsystems[wds] if row[1:4] == member["branch"]]
                if len(branches) != 1 or member["label"] not in branches[0][1:3]:
                    raise ValueError(f"Reviewed Regor source branch drifted: {member['label']}")
                branch = branches[0]
                members.append((member["label"], (branch, branch[1:3].index(member["label"]))))
        if len(members) < 2:
            continue
        primary_label = next((label for label, _ in members if any(label.startswith(key) for key in matches)), members[0][0])
        original_label = max((key for key in matches if primary_label.startswith(key)), key=len)
        primary_ids = matches[original_label]
        parent = stars[primary_ids[0]]
        name = re.sub(r" [A-Z][a-z]?$", "", parent["name"])
        system = {"id": f"msc-{wds}", "name": name, "sourceRef": "catalog-companions-msc", "sourceUrl": msc["url"], "components": []}
        reconciled = reconciliation.get(wds, {})
        if "sb9Id" in reconciled:
            system["sb9Id"] = reconciled["sb9Id"]
        for label, ancestry in members:
            same_source = matches.get(label, [])
            # A leaf without its own MSC component row can still be an exact catalog row (Eta Ori B).
            exact_rows = not same_source and label not in records and label != primary_label and \
                sorted(identity_ids.get(f"WDS J{wds}{label}", set()) - reviewed_ids)
            same_source = exact_rows or same_source
            ids = primary_ids if label == primary_label else same_source
            identifier = ids[0] if ids else reconciled.get("componentIds", {}).get(label, f"msc-{wds}-{label.lower()}")
            # An unresolved subsystem record (Zubenelgenubi B) is the same catalog
            # object as its first leaf (Ba); alias it rather than leave a duplicate.
            branch = next((key for key in matches if key not in (label, original_label) and label.startswith(key)), None)
            alternates = matches[branch] if not ids and branch and label == next(leaf for leaf, _ in members if leaf.startswith(branch)) else []
            existing = stars.get(identifier)
            source_label = next((key for key in sorted(records, key=len, reverse=True) if label.startswith(key)), original_label)
            record = records[source_label]
            source = simbad.get(f"WDS J{wds}{label}")
            if source is None and label == source_label and int(record[12]):
                source = simbad.get(f"HD {int(record[12])}")
            # The naked-eye component snapshot names the same components, by WDS or SIMBAD name ("* 61 Cet B"); SIMBAD may resolve
            # them to the whole system. It only fills: its V has no reference, and e Gem B's 9.05 is too faint for G4V where MSC's 7.8 fits.
            candidate = None if source else next((row for key in (f"WDS J{wds}{label}", " ".join(f"{identities.get(parent['id'], {}).get('simbadId', '')} {label}".split()))
                                                  if individual_source(row := component_sources.get(key), label)), None)
            fill_only = bool(candidate)
            source = source or candidate
            optical = source and optical_wds_source(source, records.get("A", next(iter(records.values()))), subsystems[wds], label)
            if optical:
                source = None
            unresolved = label != source_label and not exact_rows or existing and COMPOSITE.search(existing["spectral_type"] or "")
            shown = published_labels.get(wds, {}).get(label, label)
            star = blank_component(identifier, f"{name} {shown}", parent) if unresolved or existing is None else copy.deepcopy(existing)
            star["name"] = f"{name} {shown}"
            # WDS's own letter then names the optical star, not this component.
            star["designations"] = unique([*star["designations"], *(existing["designations"] if existing and label == primary_label else []), *([] if optical else [f"WDS J{wds}{label}"]), *(ids if ids else []),
                                           *reconciled.get("designations", {}).get(identifier, [])])
            evidence = {"membership": {"source": "MSC 2026-06-19", "wds": wds, "component": label, "subsystem": ancestry[0] if ancestry else None}, "astrometryScope": "Individual source direction when available; shared system distance/motion for unresolved close members; no orbital phase or individual radial velocity inferred."}
            if optical:
                evidence["rejectedOpticalSimbadSource"] = optical
            if unresolved:
                evidence["withheldIntegratedFields"] = {field: existing[field] for field in (*FIELDS, "absolute_mag") if existing and existing[field] is not None}
                if existing:
                    retain_unresolved_photometry(star, existing, identities, evidence)
            inherited_spectrum = record[10] if label == source_label and "+" not in record[10] else None
            if not existing or unresolved:
                # MSC's orbital, dynamical, literature and Gaia NSS parallaxes are binary-aware; in systems re-selected
                # on 2026-11-20 a plain catalog parallax (DR2, HIP...) yields to the row's own astrometry when that
                # parallax is precise to 10% (Delta Cep: Gaia 3.555 +/- 0.148 mas, not MSC 3.36). A poor bright-star
                # Gaia parallax (16 Sgr: 0.06 +/- 0.32 mas) keeps MSC's. Reviewed older systems keep MSC.
                own_row = next((stars[i] for i in matches.get(source_label, []) if precise_parallax(stars[i]["raw_astrometry"])), None) if wds in reselected else None
                ra, dec, position_ref = component_position(wds, source_label, record)
                if reviewed := reviewed_parallax(wds, source_label, record):
                    place(star, ra, dec, reviewed[0], number(record[5]), number(record[6]), 2000,
                          f"MSC 2026-06-19 position and proper motion; parallax {reviewed[2]}, reviewed {parallax_review['systems'][wds][source_label].get('reviewedOn', parallax_review['reviewedOn'])}{position_ref}; shared parent astrometry for unresolved members (approximate)")
                    star["raw_astrometry"]["parallax_error_mas"] = reviewed[1]
                    evidence["reviewedParallax"] = {"parallaxMas": reviewed[0], "errorMas": reviewed[1], "source": reviewed[2], "mscParallax": number(record[3]), "mscCode": record[4]}
                elif own_row and record[4] not in MSC_BINARY_PARALLAX:
                    star.update({axis: own_row[axis] for axis in ("x_pc", "y_pc", "z_pc")})
                    star["raw_astrometry"] = {**own_row["raw_astrometry"], "radial_velocity_kms": None, "radial_velocity_error_kms": None, "radial_velocity_ref": None,
                                              "astrometry_ref": f"{own_row['raw_astrometry']['astrometry_ref']}; shared parent astrometry for unresolved members (approximate)"}
                else:
                    place(star, ra, dec, number(record[3]) or (parent["raw_astrometry"] or {}).get("parallax_mas"), number(record[5]), number(record[6]), 2000, f"MSC 2026-06-19{position_ref}; shared parent astrometry for unresolved members (approximate)")
            if ancestry:
                branch, side = ancestry
                inherited_spectrum = branch[11 + side * 2] or inherited_spectrum
                visual = number(branch[10 + side * 2])
                # An unresolved parent's unchanged magnitude plus an unknown
                # secondary flux does not establish individual primary photometry.
                photometry_blended = label != source_label and side == 0 and not number(branch[12])
                # L, T and Y dwarfs have no V photometry; MSC lists an infrared magnitude for them (xi UMa D: Ks 18.75).
                if visual and re.match(r"[LTY]", branch[11 + side * 2] or ""):
                    evidence["withheldPhotometry"] = {"magnitude": visual, "reason": "MSC magnitude of an L, T or Y dwarf is from an infrared band, not V"}
                elif visual and not photometry_blended:
                    star["apparent_mag"] = visual
                    distance = math.hypot(star["x_pc"], star["y_pc"], star["z_pc"])
                    star["absolute_mag"] = calculated_float(visual - 5 * math.log10(distance / 10))
                    evidence["photometry"] = {"source": "MSC individual subsystem magnitude", "V": visual,
                        "distancePc": calculated_float(distance), "method": "Individual V and adopted component distance; no extinction correction"}
                elif visual:
                    evidence["withheldPhotometry"] = {"V": visual, "reason": "Unresolved parent flux; secondary brightness unavailable"}
            # MSC spectra fill a five-character field (B9.5III becomes B9.5I); the star's own longer spectrum is the untruncated one.
            own = existing and not COMPOSITE.search(existing["spectral_type"] or "") and existing["spectral_type"]
            # A batch or reconciled composite row's first part is SIMBAD's type for its primary (82 Gem A: K0III of K0III+A0IV).
            simbad_typed = identifier in batch_naked_eye or bool(reconciled)
            if existing and not own and simbad_typed and label == primary_label and label not in reconciled.get("mscSpectralTypes", {}):
                own = spectrum(re.split(r"\++(?=\s*(?:[OBAFGKMLTY]|D[A-Z]|W[CN]))", existing["spectral_type"] or "")[0])
            msc_spectrum = spectrum(inherited_spectrum)
            # So is an own type within one subtype that has the luminosity class MSC's lacks (FF And Aa: M1Ve, MSC M1e; not H Cen B2IV, MSC B7).
            own_class, msc_class = mk_class(own), mk_class(msc_spectrum)
            subtypes = [float(m[1]) for value in (own, msc_spectrum) if (m := re.search(r"[OBAFGKM](\d(?:\.\d)?)", value or ""))]
            fuller = bool(own_class and msc_class and own_class[0] == msc_class[0] and own_class[1] and not msc_class[1]
                          and "+" not in own and len(subtypes) == 2 and abs(subtypes[0] - subtypes[1]) <= 1)
            star["spectral_type"] = own if own and inherited_spectrum and (own.startswith(msc_spectrum) or fuller) else msc_spectrum
            # Batch-admitted naked-eye rows carry SIMBAD's MK type, which MSC's compiled class can contradict
            # (72 Psc A is F4V((Sr)), MSC F4II). A measured temperature picks the class it fits (Bunda A: 7,760 K
            # fits MSC A7V, not SIMBAD K0III); otherwise SIMBAD's type stays. Every conflict is kept for review.
            if simbad_typed and class_conflict(own, msc_spectrum):
                measured = star["temperature_k"] if "Estimated temperature from Pecaut-Mamajek" not in star["notes"] else None
                fitting = [value for value in (own, msc_spectrum) if measured and not contradicts_class(measured, value, 0.15)]
                star["spectral_type"] = fitting[0] if len(fitting) == 1 else own
                conflict = {"id": identifier, "name": f"{name} {label}", "simbad": own, "msc": msc_spectrum, "adopted": star["spectral_type"],
                            "resolvedBy": "measured temperature" if len(fitting) == 1 else "SIMBAD classification"}
                evidence["spectralTypeConflict"] = conflict
                audit["mscSpectralConflicts"].append(conflict)
            # A reviewed earlier component spectrum fills one MSC lacks; a bare "WD" takes its DA type (56 Per Ba).
            if (carried := reconciled.get("spectralTypes", {}).get(label)) and star["spectral_type"] in (None, "WD"):
                star["spectral_type"] = carried["value"]
                evidence["reconciledSpectralType"] = carried
            if re.match(r"(?:WD|D[A-Z])[^?]*$", star["spectral_type"] or ""):
                star["type"] = "white_dwarf"
            star["notes"] += f" MSC physical hierarchy {wds}, component {label}{'' if shown == label else f' (published as {shown})'}. Shared system distance for close components is approximate. Catalog magnitude/spectral-type masses and minimum companion masses are withheld."
            # After the spectral type, which a catalog-row temperature may still choose; before any source fills a withheld field.
            if existing and not unresolved:
                for pair in trees.values():
                    if label not in pair[1:3] or not (separation := number(pair[7])) or pair[8] not in ("m", '"'):
                        continue
                    side = pair[1:3].index(label)
                    other = pair[2 - side]
                    others = [leaf for leaf, _ in members if leaf.startswith(other)]
                    separation /= 1000 if pair[8] == "m" else 1
                    if separation >= 1 or not others or any(leaf in records or identity_ids.get(f"WDS J{wds}{leaf}") for leaf in others):
                        continue
                    magnitudes = [number(pair[10]), number(pair[12])]
                    contrast = magnitudes[1 - side] - magnitudes[side] if None not in magnitudes else None
                    fields = {"luminosity_solar", "radius_solar"} if contrast is not None and contrast >= 2 else set(FIELDS)
                    # A class estimate comes from the leaf's own spectral type, not from the pair's light.
                    if "Estimated temperature from Pecaut-Mamajek" in star["notes"]:
                        fields.discard("temperature_k")
                    fields = sorted(field for field in fields - kept_pair_values.get(identifier, set()) if star[field] is not None)
                    if not fields:
                        break
                    evidence["blendedCatalogRow"] = {"companion": other, "separationArcsec": calculated_float(separation), "deltaV": contrast,
                                                     "withheld": {field: star[field] for field in fields}}
                    for field in fields:
                        star[field] = None
                    if "metallicity_dex" in fields:
                        star["metallicity_kind"] = None
                    withheld = re.search(r"Withheld individual fields: ([a-z_, ]+)\.", star["notes"])
                    listed = unique([*(withheld[1].split(", ") if withheld else []), *fields])
                    note = "Withheld individual fields: " + ", ".join(listed) + "."
                    star["notes"] = star["notes"].replace(withheld[0], note) if withheld else f"{star['notes']} {note}"
                    brightness = "" if contrast is None else f" and {abs(contrast):.2f} mag {'fainter' if contrast > 0 else 'brighter'} in V" if contrast else " and as bright in V"
                    blended_scopes[identifier] = (f"Measured on {name} {label} and {other} together. {other}, {separation:.2g}″ away{brightness}, "
                                                  f"is not separated in this source, so its light is included. Not {name} {label}’s own value.")
                    break
            # Prefer the explicitly named individual measurement to a compiled alternate class.
            if source and not fill_only and not COMPOSITE.search(source["sp_type"]) and number(source["V"]) is not None:
                star["absolute_mag"] = None
            enrich(star, source, evidence)
            if wds == hierarchy_review["wdsId"]:
                evidence["reviewedHierarchy"] = hierarchy_review["membership"]
                if observation := hierarchy_review.get("observations", {}).get(identifier):
                    star["stellar_observations"] = observation
                if label == "Aa":
                    evidence["retainedUnresolvedMscPhotometry"] = hierarchy_review["retainedUnresolvedMscPhotometry"]
            component = {"starId": identifier, "label": shown}
            if len(ids) > 1 or alternates:
                component["alternateStarIds"] = [*ids[1:], *alternates]
            system["components"].append(component)
        definitions.append(system)
        reviewed_ids.update(identifier for c in system["components"] for identifier in [c["starId"], *c.get("alternateStarIds", [])])

    # Component-resolved Gaia IDs in the published M-dwarf multiplicity compilation.
    for group in sorted({r["IDsystem"] for r in cifuentes["rows"]}):
        members = [r for r in cifuentes["rows"] if r["IDsystem"] == group and r["Type"] == "Multiple" and r["Candidate"] != "T" and re.fullmatch(r"[A-Z][a-z]?", r["Comp"]) and not r["SB"] and r["Category"] != "3"]
        matched = [(r, unique(identity_ids.get(f"Gaia DR3 {r['GaiaDR3']}", []))) for r in members]
        if not matched or not any(ids for _, ids in matched):
            continue
        involved = {identifier for _, ids in matched for identifier in ids}
        existing_system = next((s for s in definitions if any(c["starId"] in involved for c in s["components"])), None)
        parent = stars[sorted(involved)[0]]
        name = existing_system["name"] if existing_system else f"GJ {next((r['GJ'].split()[0] for r, ids in matched if r['GJ']), parent['name'])}"
        system = existing_system or {"id": f"cifuentes-{group}", "name": name, "sourceRef": "catalog-companions-cifuentes", "sourceUrl": cifuentes["url"], "components": []}
        for row, ids in matched:
            if len(ids) > 1:
                continue
            identifier = ids[0] if ids else f"cifuentes-{row['IDstar']}"
            if identifier in reviewed_ids and not any(c["starId"] == identifier for c in system["components"]):
                continue
            star = copy.deepcopy(pool.get(identifier, stars.get(identifier))) if identifier in pool or identifier in stars else blank_component(identifier, f"{name} {row['Comp']}", parent)
            if identifier not in stars:
                place(star, number(row["RAGdeg"]), number(row["DEGdeg"]), number(row["plx"]), number(row["pmRA"]), number(row["pmDE"]), 2016, "Cifuentes et al. 2025 Table A.1, individual Gaia DR3 component")
            star["spectral_type"] = star["spectral_type"] or spectrum(row["SpType"])
            star["designations"] = unique([*star["designations"], row["Name"], f"Gaia DR3 {row['GaiaDR3']}", f"GJ {row['GJ']}"])
            withheld = set(re.findall(r"Withheld individual fields: ([a-z_, ]+)\.", star["notes"])[0].split(", ")) if "Withheld individual fields:" in star["notes"] else set()
            evidence = audit["componentRecords"].get(identifier, {})
            for field, key in [("temperature_k", "Teff"), ("mass_solar", "Mass"), ("radius_solar", "Rad"), ("luminosity_solar", "LBol"), ("metallicity_dex", "[Fe/H]")]:
                value = number(row[key])
                if star[field] is None and field not in withheld and value is not None and (field == "metallicity_dex" or value > 0):
                    star[field] = value
                    if field == "metallicity_dex":
                        star["metallicity_kind"] = "[Fe/H]"
                    evidence[field] = {"source": "2025A&A...693A.228C:Table A.1", "recordId": row["IDstar"], "method": "published component measurement/calibration estimate"}
            enrich(star, None, evidence)
            if not any(c["starId"] == identifier for c in system["components"]) and not any(c["label"] == row["Comp"] for c in system["components"]):
                system["components"].append({"starId": identifier, "label": row["Comp"]})
                reviewed_ids.add(identifier)
        if not existing_system and len(system["components"]) >= 2:
            definitions.append(system)

    # Two explicitly classified stellar spectra establish component records even
    # when no luminosity class or physical measurement is published for one member.
    source_aliases = {}
    for directory in ("bright-stars", "western-constellation-stars", "famous-cluster-stars", "nearest-1000"):
        path = ROOT / f"catalog-work/{directory}/simbad.csv"
        inputs.append(path)
        for row in read_csv(path):
            source_aliases[" ".join(row["main_id"].split())] = row
    # An L/T/Y composite may be a template fit to one variable or young dwarf,
    # so it is split only after a reviewed confirmation of the pair.
    ultracool_path = WORK / "ultracool-binaries-review.json"
    inputs.append(ultracool_path)
    inputs.append(ULTRACOOL_TYPES)
    ultracool = read_json(ultracool_path)
    audit["ultracoolCompositeCoverage"] = [{"id": identifier, "decision": "withheld-spectral-binary-candidate", **review}
                                           for identifier, review in ultracool["candidates"].items()]
    for identifier, parent in stars.items():
        confirmed = ultracool["confirmed"].get(identifier)
        if identifier in reviewed_ids or not (confirmed or COMPOSITE.search(parent["spectral_type"] or "")):
            continue
        if confirmed:
            assert parent["spectral_type"] == confirmed["parentSpectralType"], identifier
            audit["ultracoolCompositeCoverage"].append({"id": identifier, "decision": "authored-confirmed-pair", **confirmed})
        parts = [part for part in re.split(r"\++(?=\s*(?:[OBAFGKMLTY]|D[A-Z]|W[CN]))", parent["spectral_type"]) if part]
        if len(parts) < 2:
            continue
        matched_names = [" ".join(name.split()) for name in [identities.get(identifier, {}).get("simbadId", ""), *parent["designations"]] if " ".join(name.split()) in source_aliases]
        main = next(iter(matched_names), None)
        source_row = source_aliases.get(main, {})
        name = re.sub(r" [A-Z][a-z]?$", "", parent["name"])
        # Merge overlay aliases for the same exact SIMBAD unresolved object.
        duplicate = next((s for s in definitions if s.get("compositeSimbadId") == main and main), None)
        if duplicate:
            component = duplicate["components"][0]
            component.setdefault("alternateStarIds", []).append(identifier)
            reviewed_ids.add(identifier)
            continue
        system = {"id": f"spectroscopic-{identifier}", "name": name, "sourceRef": "catalog-companions-simbad", "sourceUrl": "https://simbad.cds.unistra.fr/simbad/", "compositeSimbadId": main, "components": []}
        # A reviewed hierarchy keeps WDS labels where A/B would name the wrong stars (Alniyat B is a 20" visual companion).
        reviewed_labels = sb9_review["compositeLabels"].get(identifier, {})
        labels = reviewed_labels.get("labels") or [chr(65 + index) for index in range(len(parts))]
        if len(labels) != len(parts):
            raise ValueError(f"Reviewed composite labels drifted: {identifier}")
        # A batch-admitted parent whose WDS system has other resolved rows must not get blank
        # A/B duplicates of them: Eta Ori AB is its own A and B rows, while Delta Cep's B7-8
        # part is the WDS C row. Exact rows are joined; any other overlap waits for review.
        own = {match[1]: match[2] or "" for name in parent["designations"] if (match := WDS_LABEL.fullmatch(name))}
        crowded = {root: {label for label, ids in wds_rows[root].items() if label != own_label and ids - {identifier}} for root, own_label in own.items()}
        if identifier in batch_naked_eye and identifier not in sb9_review["compositeLabels"] and any(crowded.values()):
            root, own_label = next(iter(own.items()))
            letters = list(own_label) if len(own) == 1 and len(own_label) == len(parts) else []
            rows = [wds_rows[root].get(letter, set()) - {identifier} for letter in letters]
            joined = [next(iter(ids)) for ids in rows] if letters and all(len(ids) == 1 for ids in rows) else []
            if joined and not reviewed_ids & set(joined) and all(
                    not stars[row]["spectral_type"] or stars[row]["spectral_type"][0] == part.strip()[0] for row, part in zip(joined, parts)):
                for index, (label, component_id) in enumerate(zip(letters, joined)):
                    star = copy.deepcopy(stars[component_id])
                    star["name"] = f"{name} {label}"
                    star["spectral_type"] = star["spectral_type"] or spectrum(parts[index])
                    star["notes"] += f" Resolved WDS {root} {label} row of the composite {parent['spectral_type']} ({parent['name']}, an integrated {own_label} record aliased to A)."
                    enrich(star, None, {"membership": {"source": "exact WDS component rows of an integrated composite parent", "wds": root,
                                                       "integratedStarId": identifier, "originalSpectralType": parent["spectral_type"]}})
                    system["components"].append({"starId": component_id, "label": label, **({"alternateStarIds": [identifier]} if index == 0 else {})})
                definitions.append(system)
                reviewed_ids.update([identifier, *joined])
                continue
            if not letters or any(label[0] in letters for label in crowded[root]):
                audit["compositeReviewQueue"].append({"id": identifier, "name": parent["name"], "spectralType": parent["spectral_type"],
                    "wds": root, "ownLabel": own_label, "otherRows": {label: sorted(wds_rows[root][label] - {identifier}) for label in sorted(crowded[root])},
                    "status": "Withheld: other resolved rows share this WDS system, so automatic A/B labels could name or duplicate another star."})
                continue
            # The parent's own WDS label already names each spectrum (Sigma Ori AB; E is a separate row).
            labels = letters
        for index, part in enumerate(parts):
            label = labels[index]
            # A relabelled reviewed pair keeps its earlier record IDs (HD 112014 Bb stays hip-62561-component-b).
            component_id = identifier if index == 0 else reviewed_labels.get("componentIds", {}).get(label) or f"{identifier}-component-{label.lower()}"
            star = blank_component(component_id, f"{name} {label}", parent)
            star["spectral_type"] = spectrum(part)
            star["type"] = "white_dwarf" if part.startswith("D") else "brown_dwarf" if part.startswith(('L', 'T', 'Y')) else "star"
            star["designations"] = unique([*parent["designations"], parent["name"]]) if index == 0 else [f"{name} {label}"]
            star["notes"] = f"Individual {label} spectrum from catalog composite {parent['spectral_type']}; component spectral ordering retained. Integrated system photometry and physical estimates withheld. Shared system sky position/distance is approximate; no orbital phase or individual space motion inferred."
            evidence = {"membership": {"source": "frozen SIMBAD composite spectral classification", "mainId": main, "originalSpectralType": parent["spectral_type"], "spectralBibcode": source_row.get("sp_bibcode")}, "withheldIntegratedFields": {field: parent[field] for field in (*FIELDS, "absolute_mag") if parent[field] is not None}}
            if confirmed:
                evidence["reviewedUltracoolBinary"] = confirmed
                star.update(confirmed.get("components", {}).get(label, {}))
            if index == 0:
                retain_unresolved_photometry(star, parent, identities, evidence)
            source = simbad.get(f"{main} {label}") if main else component_sources.get(" ".join(f"{identities.get(identifier, {}).get('simbadId', '')} {label}".split()))
            enrich(star, source if main or individual_source(source, label) else None, evidence)
            system["components"].append({"starId": component_id, "label": label})
        definitions.append(system)
        reviewed_ids.add(identifier)

    # Ordinary visual binaries are absent from a catalog of triple hierarchies.
    # ORB6 supplies detected pair membership independently of composite spectra.
    orbit_path = WORK / 'orb6-20261009.txt'
    ordinary_path = WORK / 'ordinary-binaries-simbad.csv'
    exclusions_path = WORK / 'ordinary-binaries-review.json'
    inputs += [orbit_path, ordinary_path, WORK / 'ordinary-binaries-simbad.adql', exclusions_path]
    ordinary_sources = {**component_sources, **{" ".join(r['query_id'].split()): r for r in read_csv(ordinary_path)}}
    ordinary_review = read_json(exclusions_path)
    exclusions = ordinary_review['systems']
    audit['ordinaryBinaryCoverage'] = []
    reviewed_ids.update(identifier for s in definitions for c in s['components'] for identifier in [c['starId'], *c.get('alternateStarIds', [])])

    def pair_source(wds, label, parent_id):
        """The exact WDS component identity, else the parent's SIMBAD name with the component letter."""
        main = identities.get(parent_id, {}).get('simbadId', '')
        return ordinary_sources.get(f"WDS J{wds}{label}") or ordinary_sources.get(" ".join(f'{main} {label}'.split()))

    for pair in orbit_pairs(stars, identity_ids, orbit_path.read_text().splitlines()):
        review = {key: value for key, value in pair.items() if key != 'sourceLine'}
        groups = matching_members(pair, stars)
        review['relevantCatalogIds'] = sorted({identifier for ids in groups.values() for identifier in ids})
        if any(identifier in reviewed_ids for identifier in review['relevantCatalogIds']):
            review['decision'] = 'covered-reviewed-system'
        elif pair['wds'] in exclusions:
            review.update(decision='withheld-reviewed-exclusion', evidence=exclusions[pair['wds']])
        elif pair['decision'] == 'detected-visual-pair' and batch_naked_eye & set(review['relevantCatalogIds']) and pair['wds'] not in ordinary_review['componentClassifications'] and not (groups and all(
                individual_source(pair_source(pair['wds'], label, next(iter(groups.values()))[0]), label) for label in pair['labels'])):
            # Most of these components have no individual SIMBAD object (2026-11-20 snapshot), so a split
            # would mostly blank a bright star's card. Held until every component has an individual source or a reviewed classification.
            review['decision'] = 'held-naked-eye-batch'
        elif pair['decision'] == 'detected-visual-pair':
            if not groups:
                review['decision'] = 'withheld-unrelated-subsystem'
            else:
                parent = stars[next(iter(groups.values()))[0]]
                name = ordinary_review['systemNames'].get(pair['wds'], re.sub(r" [A-Z][a-z]?$", "", parent['name']))
                system = dict(id=f"orb6-{pair['wds']}-{'-'.join(pair['labels']).lower()}", name=name,
                    wdsId=pair['wds'], sourceRef='catalog-companions-orb6',
                    sourceUrl='https://crf.usno.navy.mil/wds-orb6', components=[])
                if parent.get('raw_astrometry'):
                    system['adoptedDistance'] = {'parallaxMas': parent['raw_astrometry']['parallax_mas'],
                        'sourceStarId': parent['id'], 'scope': 'Shared catalog parent distance; approximate for unresolved components'}
                for label in pair['labels']:
                    ids = groups.get(label, [])
                    identifier = ids[0] if ids else f"{system['id']}-{label.lower()}"
                    existing = stars.get(identifier)
                    star = blank_component(identifier, f'{name} {label}', parent)
                    # An unresolved parent's physical values/flux/RV have no
                    # individual scope, even when its spectrum has no plus sign.
                    star['designations'] = unique([*(existing['designations'] if existing else []),
                        f"WDS J{pair['wds']}{label}", *(ids if ids else [])])
                    classified_parts = re.split(r'\++(?=\s*(?:[OBAFGKMLTY]|D[A-Z]|W[CN]))', parent['spectral_type'] or '')
                    if len(classified_parts) == len(pair['labels']) and len(classified_parts) > 1:
                        star['spectral_type'] = spectrum(classified_parts[pair['labels'].index(label)])
                        star['type'] = 'white_dwarf' if star['spectral_type'].startswith('D') else 'brown_dwarf' if star['spectral_type'].startswith(('L', 'T', 'Y')) else 'star'
                    source = pair_source(pair['wds'], label, parent['id'])
                    individual = individual_source(source, label)
                    evidence = {'membership': review.copy(), 'withheldIntegratedFields':
                        {field: existing[field] for field in (*FIELDS, 'absolute_mag', 'vx_kms', 'vy_kms', 'vz_kms') if existing and existing[field] is not None}}
                    if existing:
                        retain_unresolved_photometry(star, existing, identities, evidence)
                    if star['spectral_type']:
                        evidence['spectralClassification'] = {'method': 'Frozen component spectra in a source composite, with independent ORB6 detection', 'parentSpectralType': parent['spectral_type']}
                    classification = ordinary_review['componentClassifications'].get(pair['wds'])
                    if classification and label in classification['components']:
                        star.update(classification['components'][label])
                        evidence['reviewedSpectralClassification'] = classification
                    star['notes'] = f"Detected ORB6 visual pair {pair['wds']} {pair['designation']}, component {label}. Unresolved parent photometry, physical parameters and space motion withheld. Shared parent position/distance is approximate unless individual astrometry is available. ORB6 magnitudes are withheld because their photometric band is not guaranteed to be Johnson V."
                    if individual:
                        # The same star's adopted Gaia DR4 parallax outranks the DR3 value of the frozen SIMBAD row.
                        dr4 = gaia_dr4.adopted_parallax(identifier)
                        parallax, error, reference = dr4 or (number(source['plx_value']), number(source['plx_err']), None)
                        place(star, number(source['ra']), number(source['dec']), parallax,
                            number(source['pmra']), number(source['pmdec']), 2000,
                            'Frozen exact-component SIMBAD astrometry; ICRS J2000' + (f'; parallax {reference}' if reference else ''))
                        if star['raw_astrometry']:
                            star['raw_astrometry']['parallax_error_mas'] = error
                    enrich(star, source if individual else None, evidence)
                    component = {'starId': identifier, 'label': label}
                    if len(ids) > 1:
                        component['alternateStarIds'] = ids[1:]
                    system['components'].append(component)
                definitions.append(system)
                reviewed_ids.update(i for c in system['components'] for i in [c['starId'], *c.get('alternateStarIds', [])])
                review.update(decision='authored-detected-pair', systemId=system['id'])
        audit['ordinaryBinaryCoverage'].append(review)

    # Spectroscopic binaries have neither a visual orbit nor a triple hierarchy.
    # A double-lined SB9 orbit measures both stars. A single-lined companion
    # may be a white dwarf or substellar, so it needs a published SB9 spectrum
    # or a reviewed classification.
    sb9_path = WORK / 'sb9-20240621'
    sb9_review_path = WORK / 'spectroscopic-binaries-review.json'
    inputs += [*(sb9_path / name for name in SB9_FILES), sb9_review_path]
    sb9_review = read_json(sb9_review_path)
    reviewed_motion = {review['systemId'] for review in read_json(WORK / 'reviewed-constellation-motion.json')['systems']}
    audit['spectroscopicBinaryCoverage'] = []
    sb9_binaries = sb9_systems(sb9_path, identity_ids, identities)
    # A reviewed Gaia double-lined orbit proves a stellar companion in the same way.
    gaia_review_path = WORK / 'gaia-double-lined-review.json'
    inputs += [gaia_review_path, GAIA_DR4_ORBITS]
    gaia_companions = [(identifier, {'release': 'Gaia DR3', 'doubleLined': True, **entry}) for identifier, entry in read_json(gaia_review_path)['adopted'].items()]
    gaia_companions += [(identifier, {'release': 'Gaia DR4', **entry}) for identifier, entry in read_json(GAIA_DR4_ORBITS)['companions'].items()]
    gaia_binaries = [{'sb9': None, 'systemId': f"gaia-{entry['sourceId']}", 'sourceRef': 'catalog-companions-gaia-nss', 'sourceUrl': 'https://gea.esac.esa.int/archive/',
                      'component': '', 'spectra': [entry['spectralType'] if '+' not in (entry['spectralType'] or '') else '', ''], 'doubleLined': entry['doubleLined'], 'astrometric': not entry['doubleLined'], 'uniqueIdentity': True, 'catalogIds': [identifier],
                      'orbits': [{'orbit': '1', 'periodDays': entry['periodDays'], 'periodErrorDays': entry['periodErrorDays'], 'grade': None, 'bibcode': entry['release'],
                                  'systemicKms': entry['systemicKms'], 'systemicErrorKms': None if entry['systemicErrorKms'] is None else f"{entry['systemicErrorKms']:.6f}"}]}
                     for identifier, entry in gaia_companions]
    for binary in [*sb9_binaries, *gaia_binaries]:
        review = copy.deepcopy(binary)
        sb9_number = binary['sb9']
        classification = sb9_review['componentClassifications'].get(sb9_number)
        if any(identifier in reviewed_ids for identifier in binary['catalogIds']):
            review['decision'] = 'covered-reviewed-system'
        elif sb9_number in sb9_review['exclusions']:
            review.update(decision='withheld-reviewed-exclusion', evidence=sb9_review['exclusions'][sb9_number])
        elif not binary['uniqueIdentity']:
            review['decision'] = 'withheld-ambiguous-identity'
        elif binary['component'] not in ('', 'A'):
            review['decision'] = 'withheld-component-scope'
        elif not binary['doubleLined'] and not binary.get('astrometric') and not binary['spectra'][1] and not classification:
            review['decision'] = 'pending-companion-classification'
        else:
            parent_id, *alternates = binary['catalogIds']
            parent = stars[parent_id]
            name = sb9_review['systemNames'].get(sb9_number, re.sub(r' [A-Z][a-z]?$', '', parent['name']))
            # Under a WDS root, the spectroscopic pair is the A branch.
            visual = binary['component'] or ('A' if any(n.startswith('WDS J') for n in parent['designations']) else '')
            labels = [visual + 'a', visual + 'b'] if visual else ['A', 'B']
            system = dict(id=f'sb9-{sb9_number}', name=name, sb9Id=sb9_number, sourceRef='catalog-companions-sb9',
                sourceUrl=f'https://sb9.astro.ulb.ac.be/DisplayFull.cgi?{sb9_number}', components=[]) if sb9_number else dict(
                id=binary['systemId'], name=name, sourceRef=binary['sourceRef'], sourceUrl=binary['sourceUrl'], components=[])
            if parent.get('raw_astrometry'):
                system['adoptedDistance'] = {'parallaxMas': parent['raw_astrometry']['parallax_mas'],
                    'sourceStarId': parent['id'], 'scope': 'Shared catalog parent distance; approximate for unresolved components'}
            for index, label in enumerate(labels):
                identifier = parent_id if index == 0 else f"{system['id']}-{label.lower()}"
                star = blank_component(identifier, f'{name} {label}', parent)
                star['designations'] = unique([*parent['designations'], parent['name']]) if index == 0 else []
                star['spectral_type'] = spectrum(binary['spectra'][index])
                if star['spectral_type']:
                    star['type'] = 'white_dwarf' if star['spectral_type'].startswith('D') else 'brown_dwarf' if star['spectral_type'].startswith(('L', 'T', 'Y')) else 'star'
                evidence = {'membership': {key: value for key, value in review.items() if key != 'decision'},
                    'withheldIntegratedFields': {field: parent[field] for field in (*FIELDS, 'absolute_mag', 'vx_kms', 'vy_kms', 'vz_kms')
                        if index == 0 and parent[field] is not None}}
                if index == 0:
                    retain_unresolved_photometry(star, parent, identities, evidence)
                if star['spectral_type']:
                    evidence['spectralClassification'] = {'method': 'SB9 component spectral type', 'parentSpectralType': parent['spectral_type']}
                if classification and label in classification['components']:
                    star.update(classification['components'][label])
                    evidence['reviewedSpectroscopicClassification'] = classification
                kind = 'astrometric' if binary.get('astrometric') else f"{'double' if binary['doubleLined'] else 'single'}-lined spectroscopic"
                star['notes'] = (f"{'SB9' if sb9_number else binary['orbits'][0]['bibcode']} {kind} binary {sb9_number or binary['systemId'][5:]}, component {label}. "
                    "Unresolved parent photometry, physical parameters and space motion withheld. Shared parent position/distance is approximate; "
                    "no orbital phase or individual radial velocity inferred.")
                enrich(star, None, evidence)
                component = {'starId': identifier, 'label': label}
                if index == 0 and alternates:
                    component['alternateStarIds'] = alternates
                system['components'].append(component)
            definitions.append(system)
            reviewed_ids.update(binary['catalogIds'])
            review.update(decision='authored-spectroscopic-pair', systemId=system['id'])
        audit['spectroscopicBinaryCoverage'].append(review)

    # An admitted naked-eye parent must keep moving, whichever rule authored its system. The unresolved
    # parent of a spectroscopic or composite-spectrum pair is the system's photocentre, so it moves the pair too (Mimosa).
    parent_binaries = {identifier: binary for binary in [*sb9_binaries, *gaia_binaries] for identifier in binary['catalogIds']}
    moving_parents = naked_eye_parents | {binary['catalogIds'][0] for binary in gaia_binaries} | {
        system['components'][0]['starId'] for system in definitions
        if system['sourceRef'] in ('catalog-companions-sb9', 'catalog-companions-gaia-nss', 'catalog-companions-simbad')}
    for system in definitions:
        # An integrated alias (Eta Ori AB) holds the measured system motion that its resolved rows lack.
        members = [identifier for c in system['components'] for identifier in [*c.get('alternateStarIds', []), c['starId']]
                   if identifier in moving_parents]
        if not members or system['id'] in reviewed_motion:
            continue
        parent_id = members[0]
        binary = parent_binaries.get(parent_id)
        if binary and binary['sb9'] and binary['sb9'] != reconciliation.get(system['id'][4:], {}).get('withheldSb9', {}).get('id'):
            system.setdefault('sb9Id', binary['sb9'])
        # Another member's measured astrometry and RV move the system when the first lacks them (Lambda Oph A has no RV, B does).
        motion = next((motion for identifier in members
                       if (motion := sb9_system_motion(stars[identifier], best_orbit(binary['orbits']) if binary else None))), None)
        for component in system['components'] if motion else ():
            star = pool[component['starId']]
            if star['vx_kms'] is None:
                star['raw_astrometry'] = star['raw_astrometry'] or copy.deepcopy(motion[0])
                star['vx_kms'], star['vy_kms'], star['vz_kms'] = motion[1]
                star['notes'] = star['notes'].replace('physical parameters and space motion withheld', 'physical parameters withheld') + ' Shared system motion from the parent astrometry; orbital motion of the components is not modeled.'

    # Fill remaining blanks on previously reviewed individuals too, using their
    # own exact source identities; do not borrow a parent's Gaia/atmosphere row.
    for identifier, star in pool.items():
        source_names = {" ".join(name.split()) for name in [identities.get(identifier, {}).get("simbadId", ""), *star["designations"]]}
        candidates = {r["oid"]: r for r in simbad_rows if " ".join(r["main_id"].split()) in source_names and not COMPOSITE.search(r["sp_type"])}
        if len(candidates) == 1:
            enrich(star, next(iter(candidates.values())), audit["componentRecords"].get(identifier, {}))

    inputs += apply_hierarchy_splits(ROOT, definitions, pool, audit)
    inputs += apply_hierarchy_splits(ROOT, definitions, pool, audit, "catalog-work/star-systems/reviewed-component-splits.json")
    # Companions confirmed by the 20 pc census or by imaging surveys of nearby M dwarfs (catalog-work/nearby-admissions).
    inputs += apply_hierarchy_splits(ROOT, definitions, pool, audit, "catalog-work/star-systems/reviewed-nearby-splits.json", stars)

    overrides = read_json(files[5])["objects"]
    if overrides.keys() & hierarchy_review["physicalOverrides"].keys():
        raise ValueError("Duplicate reviewed Regor physical override")
    for identifier, override in {**overrides, **hierarchy_review["physicalOverrides"]}.items():
        if identifier not in pool:
            raise ValueError(f"Component override has no exact member: {identifier}")
        star = pool[identifier]
        star.update(override["values"])
        star["notes"] += " " + override["note"]
        audit["componentRecords"].setdefault(identifier, {})["reviewedPhysicalOverride"] = override

    inputs += apply_literature(ROOT, WORK / "reviewed-companion-literature.json", definitions, pool, audit)
    inputs += apply_literature(ROOT, WORK / "reviewed-constellation-literature.json", definitions, pool, audit)
    inputs += apply_literature(ROOT, WORK / "reviewed-constellation-data.json", definitions, pool, audit)
    inputs += apply_literature(ROOT, WORK / "reviewed-component-split-data.json", definitions, pool, audit)
    inputs += apply_literature(ROOT, WORK / "reviewed-nearby-split-data.json", definitions, pool, audit)
    inputs += apply_literature(ROOT, WORK / "reviewed-white-dwarf-components.json", definitions, pool, audit)
    # Detached eclipsing binaries from DEBCat, mapped by exact identity and orbital period; earlier reviews keep precedence.
    inputs += apply_literature(ROOT, WORK / "reviewed-debcat-components.json", definitions, pool, audit)
    # SB9 double-lined orbits with an ORB6 inclination, checked against Kepler's law with the parallax.
    inputs += apply_literature(ROOT, WORK / "reviewed-dynamical-masses.json", definitions, pool, audit)
    inputs += apply_cluster_astrometry(ROOT, definitions, pool, audit)
    inputs += apply_literature(ROOT, ROOT / "catalog-work/famous-cluster-stars/physical-review.json", definitions, pool, audit)
    inputs += apply_bright_system_motion(ROOT, definitions, pool, audit,
        read_json(WORK / "reviewed-constellation-hierarchies.json")["systems"])
    inputs += apply_constellation_motion(ROOT, definitions, pool, audit)
    inputs += apply_constellation_motion(ROOT, definitions, pool, audit,
        "catalog-work/famous-cluster-stars/motion-review.json", "clusterMotion")
    apply_related_astrometry(read_json(ROOT / "catalog-work/famous-cluster-stars/astrometry-review.json"), definitions, pool, audit)
    inputs += apply_izar_review(ROOT, definitions, pool, audit)
    inputs += apply_long_baseline_motion(ROOT, definitions, pool, audit)
    # Reviewed duplicates retire into the same object's record with full provenance.
    merges_path = WORK / "duplicate-component-merges.json"
    inputs.append(merges_path)
    for merge in read_json(merges_path)["merges"]:
        if merge["retiredId"] in pool:
            raise ValueError(f"Reviewed duplicate is still authored: {merge['retiredId']}")
        # Native catalog rows of an aliased record are retained by the alias pass below.
        previous = merge["retainedPreviousEffective"]
        pool[merge["survivorId"]].setdefault("catalog_sources", []).append({"catalog_id": "duplicate-merge-before-20261025", "scope": merge["scope"],
                         "record": {key: copy.deepcopy(value) for key, value in previous.items() if key != "catalog_sources"}})
        audit["componentRecords"].setdefault(merge["survivorId"], {})["retiredDuplicate"] = {
            "id": merge["retiredId"], "reason": merge["reason"], "evidence": merge["retainedEvidence"]}

    # Earlier batch components whose values MSC does not adopt keep them as a scoped earlier record.
    for wds, entry in reconciliation.items():
        for identifier, record in entry.get("retainedPreviousRecords", {}).items():
            pool[identifier].setdefault("catalog_sources", []).append({"catalog_id": "batch-split-before-20261126", "record": record,
                "scope": f"Earlier automatic {entry['previousRule']} split {entry['previousSystemId']} (2026-11-20), replaced by MSC {wds}: "
                         "shared parent astrometry/motion and values whose component identity MSC does not confirm. Not individual measurements of this component."})

    # Resolved observations retain their own epoch and uncertainty semantics.
    # A spectroscopic component RV must not complete a different-epoch bulk
    # astrometry bundle or create a constant space-motion vector.
    primary_path = ROOT / "catalog-work/nearest-100/physical-overrides.json"
    manifest_path = ROOT / "catalog-work/shared-enrichment/source-manifest.json"
    inputs += [primary_path, manifest_path]
    expected_hash = read_json(manifest_path)["checksumsSha256"][str(primary_path.relative_to(ROOT))]
    if hashlib.sha256(primary_path.read_bytes()).hexdigest() != expected_hash:
        raise ValueError("Reviewed primary observation checksum drifted")
    for review in read_json(primary_path)["records"]:
        photometry = review.get("photometry", {})
        velocity = review.get("radialVelocityObservation")
        if not photometry.get("observed_on") and not velocity:
            continue
        identifier = review["starViewId"]
        star = pool[identifier]
        if star["name"] != review["expectedName"] or review["componentDesignation"] not in star["designations"]:
            raise ValueError(f"Resolved observation component identity drifted: {identifier}")
        if photometry.get("observed_on"):
            if star["apparent_mag"] is None or not math.isclose(star["apparent_mag"], photometry["johnson_v"], abs_tol=1e-6):
                raise ValueError(f"Resolved photometry adoption drifted: {identifier}")
            star["resolved_photometry"] = {
                "magnitude_v": photometry["johnson_v"], "error_mag": photometry["uncertainty"],
                **{key: photometry[key] for key in ("observed_on", "reference", "source_url", "scope")},
            }
        if velocity:
            star["radial_velocity_observation"] = velocity
        audit["componentRecords"].setdefault(identifier, {})["resolvedObservations"] = {
            "photometry": star.get("resolved_photometry"), "radialVelocity": velocity,
            "motionPolicy": "Component spectroscopic RV retained separately; catalog astrometry and transverse motion unchanged.",
        }

    photometry_path = WORK / "reviewed-unresolved-photometry.json"
    inputs.append(photometry_path)
    for identifier, review in read_json(photometry_path)["objects"].items():
        star = pool[identifier]
        observation = star.get("unresolved_photometry")
        if star["name"] != review["expectedName"] or observation is None or abs(
                observation["magnitude_v"] - review["expectedMagnitudeV"]) > 0.001:
            raise ValueError(f"Unresolved photometry identity/source drifted: {identifier}")
        star["unresolved_photometry"] = review["observation"]
        audit["componentRecords"][identifier]["unresolvedPhotometry"]["reviewedObservation"] = review

    # A reviewed nearest-1000 primary whose blended V was withheld keeps that frozen SIMBAD V as its system's light
    # (Chi1 Ori A: V 4.40 of * chi01 Ori), unless another member already carries the system's light.
    overrides_path, simbad_path = ROOT / "catalog-work/nearest-1000/individual-object-overrides.json", ROOT / "catalog-work/nearest-1000/simbad.csv"
    inputs += [overrides_path, simbad_path]
    frozen = {" ".join(row["query_id"].split()): row for row in read_csv(simbad_path)}
    system_members = {component["starId"]: [member["starId"] for member in system["components"]] for system in definitions for component in system["components"]}
    for review in read_json(overrides_path)["objects"]:
        if (review.get("physicalOverrides", {}).get("absolute_mag") or {}).get("status") != "withheld-combined-record":
            continue
        identifier, source = f"cns5-{int(review['cns5Id']):04d}", frozen.get(f"CNS5 {review['cns5Id']}")
        star = pool.get(identifier)
        if star is None or source is None or " ".join(source["main_id"].split()) != " ".join(review["simbadId"].split()):
            raise ValueError(f"Withheld combined photometry identity drifted: {identifier}")
        if number(source["V"]) is None or star["apparent_mag"] is not None or any(
                pool.get(member, {}).get("unresolved_photometry") for member in system_members.get(identifier, [identifier])):
            continue
        star["unresolved_photometry"] = {"magnitude_v": number(source["V"]), "error_mag": None,
            "scope": f"{star['name']} catalog source; unresolved component contributions",
            "source": "Frozen SIMBAD Johnson V of the reviewed combined record (catalog-work/nearest-1000/simbad.csv)",
            "source_url": "https://simbad.cds.unistra.fr/simbad/sim-id?" + urlencode({"Ident": review["simbadId"]})}
        audit["componentRecords"].setdefault(identifier, {})["unresolvedPhotometry"] = {**star["unresolved_photometry"],
            "sourceStarId": identifier, "withheldBy": review["reference"],
            "policy": "Observed combined-record photometry only; no individual component flux inferred."}

    # Orbital masses read from the papers MSC cites, or newer ones; they outrank the computed and estimated masses below.
    inputs += apply_literature(ROOT, WORK / "reviewed-published-masses.json", definitions, pool, audit)
    # Blank fields from each component's own Gaia DR4, SB9, 2MASS or SIMBAD source (scripts/author-component-fill.py);
    # before the labels below, which follow a newly filled spectral type.
    inputs += apply_literature(ROOT, WORK / "reviewed-component-fill.json", definitions, pool, audit)

    # Freshly split records have no inherited stats. Use only their own
    # classification, never the aggregate's variability or planetary labels.
    for identifier, star in pool.items():
        if star["apparent_mag"] is not None:
            # The card should prefer its reviewed individual flux. Retain the
            # older unresolved observation in provenance only.
            star.pop("unresolved_photometry", None)
        labels = spectral_labels(star)
        added_labels = [label for label in labels if label not in star["subtypes"]]
        star["subtypes"] = prune_subtypes(unique([*star["subtypes"], *labels]))
        if added_labels:
            audit["componentRecords"].setdefault(identifier, {})["spectralSubtypes"] = {
                "spectralType": star["spectral_type"], "labels": added_labels,
                "method": "Physical subtype from this component's own adopted spectrum; no aggregate-label inheritance"}

    # A GCVS pulsation class that only an evolved star shows belongs to the system's one evolved component:
    # Polaris Aa (F8Ib) is the Cepheid, not Polaris B (F3V). With several evolved members it stays unassigned.
    for system in definitions:
        members = [component["starId"] for component in system["components"] if component["starId"] in pool]
        entries = {stats.get(identifier, {}).get("gcvs") for identifier in members} - {None}
        primaries = {component["starId"] for component in system["components"] if component["label"] in {"A", "Aa"}}

        def stage_labels(identifier):
            # An unresolved primary without a split spectrum keeps its catalog row's single spectrum (Mira's M5/6IIIe):
            # the system's integrated light is the primary's.
            own = pool[identifier]["subtypes"]
            if not pool[identifier]["spectral_type"] and identifier in primaries:
                own = [*own, *spectral_labels({"type": "star", "spectral_type": stars.get(identifier, {}).get("spectral_type") or ""})]
            return {label.removesuffix(" candidate") for label in own}

        evolved = [identifier for identifier in members if EVOLVED_STAGES & stage_labels(identifier)]
        # Every other member must be a known dwarf or have no spectrum; a mixed class (Rasalgethi A, M5Ib-II) could be the variable.
        # An O or B star cannot be a Cepheid, Mira, semiregular or RV Tauri variable (Delta Cep C is B7IV).
        others_ruled_out = all(pool[identifier]["type"] != "star" or not pool[identifier]["spectral_type"]
                               or {"Main-sequence", "Subdwarf"} & set(pool[identifier]["subtypes"])
                               or pool[identifier]["spectral_type"][0] in "OB" for identifier in members if identifier not in evolved)
        if len(entries) != 1 or len(evolved) != 1 or not others_ruled_out:
            continue
        star, entry = pool[evolved[0]], next(iter(entries))
        labels = [label for label in gcvs_labels(entry.split(": ", 1)[1])[0]
                  if label.removesuffix(" candidate") in EVOLVED_PULSATION and not contradicted(label, star) and label not in star["subtypes"]]
        if labels:
            star["subtypes"] = prune_subtypes(unique([*star["subtypes"], *labels]))
            audit["componentRecords"].setdefault(evolved[0], {})["gcvsSubtypes"] = {
                "gcvs": entry, "labels": labels, "method": "GCVS pulsation class of the system assigned to its only evolved component"}

    # Enrich after the motion/observation reviews so their retained historical
    # source records remain verbatim, rather than acquiring today's new values.
    inputs += apply_literature(ROOT, ROOT / "catalog-work/bright-western-enrichment-20261021/physical-review.json", definitions, pool, audit)

    definitions = [s for s in definitions if len(s["components"]) > 1]
    required_ids = {c["starId"] for s in definitions for c in s["components"]}
    pool = {identifier: star for identifier, star in pool.items() if identifier in required_ids}
    aliases = {}
    for system in definitions:
        for component in system["components"]:
            for identifier in [component["starId"], *component.get("alternateStarIds", [])]:
                if identifier in aliases and aliases[identifier] != component["starId"]:
                    raise ValueError(f"Ambiguous component identity: {identifier}")
                aliases[identifier] = component["starId"]
    # Replacing a catalog source with a reviewed component must be additive.
    # Retain the complete source snapshot, including values, uncertainties,
    # astrometry and notes, instead of discarding non-component-scoped fields.
    # Do not copy these measurements into individual component quantities.
    for source in catalog_sources:
        original = source["record"]
        identifier = aliases.get(original["id"])
        if identifier not in pool:
            continue
        fields = (*FIELDS, "type", "metallicity_kind", "spectral_type", "absolute_mag", "apparent_mag", "constellation",
                  "epoch", "x_pc", "y_pc", "z_pc", "vx_kms", "vy_kms", "vz_kms", "raw_astrometry", "subtypes", "known_planets")
        # Avoid duplicating records whose measurements and notes already survive.
        changed = any(original.get(field) is not None and original.get(field) != []
            and not retained_measurement(original[field], pool[identifier].get(field)) for field in fields)
        if not changed and original["notes"] in pool[identifier]["notes"]:
            continue
        source["scope"] = blended_scopes.get(identifier) or (f"Original {original['name']} catalog source; "
                           "component contributions are not separated here. "
                           "Retained source measurements, not individual component measurements.")
        pool[identifier].setdefault("catalog_sources", []).append(source)
    # A shared adoption can make a current catalog snapshot identical to its
    # effective component. Keep explicitly frozen earlier measurements too;
    # equality with the new snapshot must not discard their errors or scope.
    inputs.append(SHARED_OBJECT_REVIEW)
    shared_reviews = reviewed_objects()
    for identifier, star in pool.items():
        match = shared_reviews.get(identifier)
        if match:
            for source in match[1].get("retainedCatalogSources", []):
                retain_frozen_source(star.setdefault("catalog_sources", []), source)
    # Adoptions superseded when spectroscopy began to outrank Gaia GSP-Phot, FLAME masses and ages withheld for
    # Gaia's own non-solar GSP-Phot metallicity, component-fill values that no longer pass the fill rules, and
    # Cifuentes component values that a star's own catalog record supersedes after the SIMBAD LM* type review.
    for retained_path in (WORK / "retained-gsp-phot-adoptions.json", WORK / "retained-flame-metallicity-adoptions.json", WORK / "retained-component-fill-adoptions.json",
                          WORK / "retained-ultracool-type-adoptions.json"):
        retained = read_json(retained_path)
        inputs.append(retained_path)
        for identifier, record in retained["records"].items():
            if identifier in pool:
                retain_frozen_source(pool[identifier].setdefault("catalog_sources", []),
                                     {"catalog_id": retained["retainedCatalogId"], "scope": retained["scope"], "record": record})
        # Earlier catalog source records keep their catalog ID as an alternative scope.
        for identifier, sources in retained["catalogSources"].items():
            for source in sources if identifier in pool else []:
                retain_frozen_source(pool[identifier].setdefault("catalog_sources", []), {**source, "scope": retained["sourceScope"]})
    for identifier, star in pool.items():
        if star.get("catalog_sources"):
            star["catalog_sources"].sort(key=lambda source: (source["record"]["id"] != identifier, source["catalog_id"]))
    # Last fill: only evolved components that every earlier source left without a temperature.
    inputs += apply_giant_temperatures(ROOT, definitions, pool, catalog_sources, aliases, audit)
    # A label that rests on a rejected orbit leaves the frozen source records too; author-object-stats.py drops it from the rows.
    for identifier, rejected in (entry for item in withdrawals for entry in item.get("rejectedLabels", {}).items()):
        for source in pool[identifier].get("catalog_sources", []):
            source["record"]["subtypes"] = [label for label in source["record"].get("subtypes") or [] if label not in rejected]
    # After every spectral type is final: the split rows' labels go to the components they describe.
    inputs += apply_component_subtypes(ROOT, definitions, pool, catalog_sources, identities, audit)
    # Last: every position and absolute magnitude is final.
    inputs += [SYSTEM_DISTANCE_GAIA, SYSTEM_DISTANCE_DR4]
    apply_system_distances(definitions, pool, stars.keys(), audit)
    apply_system_light(definitions, pool, audit)
    for identifier, star in stars.items():
        if COMPOSITE.search(star["spectral_type"] or "") and identifier not in aliases:
            audit["remainingCompositeRecords"].append({"id": identifier, "name": star["name"], "spectralType": star["spectral_type"]})
    audit['unreviewedMultiplicityRecords'] = []
    for identifier, star in stars.items():
        if identifier in aliases:
            continue
        main = " ".join(identities.get(identifier, {}).get('simbadId', '').split())
        source = source_aliases.get(main, {})
        wds = [name for name in star['designations'] if name.startswith('WDS J')]
        if wds or source.get('otype') in {'SB*', '**', 'EB*'} or re.search(r'\+[LTY]\d', star['spectral_type'] or ''):
            audit['unreviewedMultiplicityRecords'].append({'id': identifier, 'name': star['name'],
                'simbadType': source.get('otype'), 'spectralType': star['spectral_type'], 'wdsIds': wds,
                'status': 'Needs source review; a WDS identifier or spectral/astrometric flag alone does not establish physical component membership.'})
    audit.update(schemaVersion=1, reviewedOn="2026-10-13", systems=len(definitions), components=len(pool),
                 selectedFieldCoverage={
                     "individualApparentMagnitude": sum(s["apparent_mag"] is not None for s in pool.values()),
                     "unresolvedSourcePhotometry": sum(bool(s.get("unresolved_photometry")) for s in pool.values()),
                     "subtypes": sum(bool(s["subtypes"]) for s in pool.values()),
                     "missingSubtypes": [identifier for identifier, s in pool.items() if not s["subtypes"]],
                     "missingVisualPhotometry": [identifier for identifier, s in pool.items()
                                                 if s["apparent_mag"] is None and not s.get("unresolved_photometry")]},
                 propertyCoverage=property_coverage(pool),
                 sourcePreservation={
                     "componentRecordsWithSources": sum(bool(s.get("catalog_sources")) for s in pool.values()),
                     "sourceRecords": sum(len(s.get("catalog_sources", [])) for s in pool.values()),
                     "missingIndividualFieldsWithSourceValues": {
                         field: sum(s.get(field) is None and any(source["record"].get(field) is not None
                             for source in s.get("catalog_sources", [])) for s in pool.values())
                         for field in (*FIELDS, "absolute_mag", "apparent_mag", "spectral_type", "vx_kms", "vy_kms", "vz_kms")}},
                 coverage={field: sum(s[field] is not None for s in pool.values()) for field in FIELDS},
                 inputSha256={str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in inputs})
    payload = {"schemaVersion": 1, "policy": "Load every reviewed stellar component when any exact member is represented, independent of luminosity, brightness, distance and selection cutoff. No positional membership inference; unknown component fields remain null. Integrated system properties never become individual measurements.", "systems": definitions, "stars": list(pool.values())}
    return payload, audit


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check", action="store_true", help="Fail if the shared pool or membership audit is stale")
    args = parser.parse_args()
    payload, audit = build()
    systems = {system['id']: system for system in read_json(ROOT / 'src/data/star-systems.json')['systems']}
    systems.update({system['id']: system for system in payload['systems']})
    # Runtime identity only; the full authored files retain all source metadata.
    identities = {'systems': [
        {'id': system['id'], 'name': system['name'], 'components': [
            {key: component[key] for key in ('starId', 'label', 'alternateStarIds') if key in component}
            for component in system['components']]}
        for system in systems.values()]}
    if args.check and (read_json(OUTPUT) != payload or read_json(WORK / 'catalog-companions-audit.json') != json.loads(json.dumps(audit))
                       or not IDENTITIES.exists() or read_json(IDENTITIES) != identities):
        raise SystemExit('Stale companion coverage; run npm run catalog:companions and review the membership audit.')
    if args.write:
        previous = read_json(OUTPUT)
        ledger = read_json(ROOT / "catalog-work/reviewed-data-retirements.json")
        removed = lambda star: reviewed_record_removal(str(OUTPUT.relative_to(ROOT)), star, ledger["recordRetirements"], lambda path: read_json(ROOT / path))
        errors = pool_losses(previous, payload, ledger["retirements"], catalog_withheld(ROOT), removed)
        if errors:
            raise SystemExit("Refusing companion regeneration that loses existing data:\n" + "\n".join(errors))
        OUTPUT.write_text(json.dumps(payload, indent=2) + "\n")
        IDENTITIES.write_text(json.dumps(identities, indent=2) + "\n")
        (WORK / "catalog-companions-audit.json").write_text(json.dumps(audit, indent=2) + "\n")
    print(f"{audit['systems']} systems, {audit['components']} individual records; coverage {audit['coverage']}; unresolved composite records {len(audit['remainingCompositeRecords'])}")


if __name__ == "__main__":
    main()
