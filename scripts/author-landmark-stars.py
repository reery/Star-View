"""Rebuild the combined constellation and cluster landmark overlay."""

import argparse
import csv
import io
import json
import math
import re
from functools import cache
from pathlib import Path
from astropy import units
from astropy.coordinates import SkyCoord
from catalog_sources import gaia_dr4
from catalog_sources.classification import contradicted_dwarf_class
from catalog_sources.adapters import flame_age_truncated, gsp_phot_metallicity_rejected
from catalog_sources.enrichment import contradicts_class, enrich_from_frozen, enrichment_sources, flame_withheld, manifest_sha256, normalized_id, retired_gaia_values, reviewed_physical, select_spectroscopy, spectroscopy_index
from catalog_sources.shared_objects import adopt_shared_objects, reviewed_objects
from catalog_sources.overlay_companions import expand_overlay
from catalog_sources.solar import adopt_solar_reference, solar_provenance
from catalog_sources.preservation import lost_fields
from catalog_sources.snapshots import verify_sha256


ROOT = Path(__file__).resolve().parents[1]
WESTERN_SOURCE = ROOT / "catalog-work/western-constellation-stars"
CLUSTER_SOURCE = ROOT / "catalog-work/famous-cluster-stars"
PHYSICAL_SOURCE = ROOT / "catalog-work/landmark-stars"
WESTERN_OUTPUT = ROOT / "src/data/catalogs/western-constellation-stars"
CLUSTER_OUTPUT = CLUSTER_SOURCE / "retired-catalog"
BRIGHT_ARCHIVE = ROOT / "catalog-work/bright-stars/retired-catalog"
# The naked-eye snapshot holds the Hipparcos 2007 parallaxes and SIMBAD cluster memberships of every V <= 6.5 star.
NAKED_EYE_SOURCE = ROOT / "catalog-work/naked-eye-stars"
LEGACY_IDS = ROOT / "src/data/legacy-star-ids.json"
DEFAULT_CATALOG = ROOT / "src/data/stars.csv"
PHYSICAL_FIELDS = ("temperature_k", "mass_solar", "luminosity_solar", "radius_solar", "metallicity_dex", "age_gyr")
SYSTEM_TYPES = {"**", "EB*", "SB*", "bC*", "s*b"}
HEADERS = [
    "type", "id", "name", "designations", "spectral_type", "x_pc", "y_pc", "z_pc",
    "vx_kms", "vy_kms", "vz_kms", "temperature_k", "mass_solar",
    "luminosity_solar", "radius_solar", "metallicity_dex", "metallicity_kind", "age_gyr",
    "absolute_mag", "epoch", "notes", "constellation", "ra_deg", "dec_deg",
    "astrometry_epoch", "parallax_mas", "parallax_error_mas",
    "pm_ra_cosdec_masyr", "pm_ra_error_masyr", "pm_dec_masyr",
    "pm_dec_error_masyr", "radial_velocity_kms", "radial_velocity_error_kms",
    "astrometry_ref", "radial_velocity_ref",
]
ICRS_TO_GALACTIC = (
    (-0.0548755604, -0.8734370902, -0.4838350155),
    (0.4941094279, -0.4448296300, 0.7469822445),
    (-0.8676661490, -0.1980763734, 0.4559837762),
)
GREEK_DESIGNATIONS = {
    "alf": "Alpha", "bet": "Beta", "gam": "Gamma", "del": "Delta", "eps": "Epsilon",
    "zet": "Zeta", "eta": "Eta", "tet": "Theta", "iot": "Iota", "kap": "Kappa",
    "lam": "Lambda", "mu.": "Mu", "nu.": "Nu", "ksi": "Xi", "omi": "Omicron",
    "pi.": "Pi", "rho": "Rho", "sig": "Sigma", "tau": "Tau", "ups": "Upsilon",
    "phi": "Phi", "chi": "Chi", "psi": "Psi", "ome": "Omega",
}
# Below this signal-to-noise a parallax barely constrains the distance; a Bailer-Jones posterior then follows its prior.
MIN_PARALLAX_SNR = 5
HIPPARCOS_2007 = "2007A&A...474..653V"
# Global parallax zero-points of the Gaia releases behind SIMBAD's cluster parallaxes (Lindegren et al. 2018 for DR2, 2021 for DR3);
# clusters from other catalogues are not used.
CLUSTER_PARALLAX_ZERO_POINTS = {
    "2018A&A...616A..10G": -0.029, "2020A&A...633A..99C": -0.029, "2020A&A...640A...1C": -0.029,  # Gaia DR2
    "2023ApJS..265...12Q": -0.017,  # Gaia DR3
}
CLUSTER_MIN_MEMBERSHIP = 50
CLUSTER_AGREEMENT_SIGMA = 3
CLUSTER_ALIASES = {
    "Pleiades": "Melotte 22",
    "Hyades": "Melotte 25",
    "Coma Star Cluster": "Melotte 111",
    "Southern Pleiades": "IC 2602",
    "Omicron Velorum Cluster": "IC 2391",
    "Beehive Cluster": "NGC 2632",
}
CURATED_COMPONENT_IDS = {
    "* alf Cen A": "alpha-centauri-a",
}


def matrix_vector(matrix, vector):
    return tuple(sum(row[index] * vector[index] for index in range(3)) for row in matrix)


def compact_spaces(value):
    return re.sub(r"\s+", " ", value).strip()


def aliases(source):
    return [compact_spaces(alias) for alias in source["ids"].split("|") if alias.strip()]


def display_name(source):
    source_aliases = aliases(source)
    for prefix in ("NAME-IAU ", "NAME "):
        names = [alias.removeprefix(prefix) for alias in source_aliases if alias.startswith(prefix)
                 and alias != "NAME Albereo"]  # SIMBAD also lists this misspelling of the IAU name Albireo.
        if names:
            return min(names, key=lambda name: (len(name), name.casefold()))
    main_id = re.sub(r"^(?:V\*|\*\*|\*)\s+", "", source["main_id"]).strip()
    match = re.match(r"^(alf|bet|gam|del|eps|zet|eta|tet|iot|kap|lam|mu\.|nu\.|ksi|omi|pi\.|rho|sig|tau|ups|phi|chi|psi|ome)(\d{2})?\s+(.+)$", main_id)
    if match:
        greek, component, remainder = match.groups()
        suffix = str(int(component)) if component else ""
        return f"{GREEK_DESIGNATIONS[greek]}{suffix} {compact_spaces(remainder)}"
    return compact_spaces(main_id)


def gaia_dr3_id(source):
    match = re.search(r"(?:^|\|)Gaia DR3\s+(\d+)(?:\||$)", source["ids"])
    return match.group(1) if match else None


def hip_id(source):
    match = re.search(r"(?:^|\|)HIP\s+(\d+)(?:\||$)", source["ids"])
    return match.group(1) if match else None


def landmark_gaia_ids():
    identifiers = set()
    for directory in (WESTERN_SOURCE, CLUSTER_SOURCE):
        with (directory / "simbad.csv").open(newline="") as handle:
            for source in csv.DictReader(handle):
                identifier = gaia_dr3_id(source)
                if identifier:
                    identifiers.add(identifier)
    return sorted(identifiers, key=int)


def landmark_hip_ids():
    identifiers = set()
    for directory in (WESTERN_SOURCE, CLUSTER_SOURCE):
        with (directory / "simbad.csv").open(newline="") as handle:
            for source in csv.DictReader(handle):
                identifier = hip_id(source)
                if identifier:
                    identifiers.add(identifier)
    return sorted(identifiers, key=int)


def gaia_query_text():
    identifiers = landmark_gaia_ids()
    return (
        "SELECT source_id,teff_gspphot,teff_gspphot_lower,teff_gspphot_upper,"
        "mh_gspphot,mh_gspphot_lower,mh_gspphot_upper,mass_flame,mass_flame_lower,"
        "mass_flame_upper,lum_flame,lum_flame_lower,lum_flame_upper,radius_flame,"
        "radius_flame_lower,radius_flame_upper,age_flame,age_flame_lower,age_flame_upper,"
        "flags_flame FROM gaiadr3.astrophysical_parameters WHERE source_id IN ("
        + ",".join(identifiers) + ") ORDER BY source_id\n"
    )


def distance_query_text():
    return (
        "SELECT source_id,r_med_geo,r_lo_geo,r_hi_geo,r_med_photogeo,"
        "r_lo_photogeo,r_hi_photogeo FROM external.gaiaedr3_distance "
        "WHERE source_id IN (" + ",".join(landmark_gaia_ids()) + ") ORDER BY source_id\n"
    )


def sed_query_text():
    return (
        'SELECT HIP,Dist,eDist,Teff,Lum FROM "J/MNRAS/427/343/table2" '
        "WHERE HIP IN (" + ",".join(landmark_hip_ids()) + ") ORDER BY HIP\n"
    )


def fundamental_query_text():
    return (
        'SELECT HIP,Mass,e_Mass,logRad,e_logRad,logTeff,e_logTeff FROM "J/A+A/352/555/table1" '
        "WHERE HIP IN (" + ",".join(landmark_hip_ids()) + ") ORDER BY HIP\n"
    )


def optional_number(value):
    text = (value or "").strip()
    if not text:
        return None
    number = float(text)
    return number if math.isfinite(number) else None


@cache
def gaia_rows():
    expected_ids = set(landmark_gaia_ids())
    with (PHYSICAL_SOURCE / "gaia.csv").open(newline="") as handle:
        rows = {row["source_id"].strip(): row for row in csv.DictReader(handle)}
    if set(rows) != expected_ids:
        missing = sorted(expected_ids - set(rows), key=int)
        extra = sorted(set(rows) - expected_ids, key=int)
        raise ValueError(f"Gaia physical source coverage drifted: {len(missing)} missing, {len(extra)} extra")
    if (PHYSICAL_SOURCE / "gaia.adql").read_text() != gaia_query_text():
        raise ValueError("Gaia physical query is stale")
    return rows


def exact_subset_rows(filename, query_filename, expected_query, identifier_column, expected_ids):
    with (PHYSICAL_SOURCE / filename).open(newline="") as handle:
        source_rows = list(csv.DictReader(handle))
    rows = {row[identifier_column].strip(): row for row in source_rows}
    if len(rows) != len(source_rows) or not set(rows).issubset(set(expected_ids)):
        raise ValueError(f"{filename} source identity coverage drifted")
    if (PHYSICAL_SOURCE / query_filename).read_text() != expected_query:
        raise ValueError(f"{query_filename} is stale")
    return rows


@cache
def distance_rows():
    return exact_subset_rows("distance.csv", "distance.adql", distance_query_text(), "source_id", landmark_gaia_ids())


@cache
def sed_rows():
    return exact_subset_rows("sed.csv", "sed.adql", sed_query_text(), "HIP", landmark_hip_ids())


@cache
def fundamental_rows():
    return exact_subset_rows("fundamental.csv", "fundamental.adql", fundamental_query_text(), "HIP", landmark_hip_ids())


@cache
def distance_overrides():
    with (PHYSICAL_SOURCE / "distance-overrides.csv").open(newline="") as handle:
        return {row["main_id"]: row for row in csv.DictReader(handle)}


@cache
def naked_eye_rows(name):
    manifest = json.loads((NAKED_EYE_SOURCE / "source-manifest.json").read_text())
    verify_sha256(NAKED_EYE_SOURCE / name, manifest["checksumsSha256"][name])
    with (NAKED_EYE_SOURCE / name).open(newline="") as handle:
        return list(csv.DictReader(handle))


@cache
def hipparcos_rows():
    return {row["HIP"]: row for row in naked_eye_rows("hipparcos.csv")}


@cache
def comoving_groups():
    """Inverse-variance mean of the zero-point-corrected Gaia DR3 parallaxes of each yellow super- or hypergiant's
    co-moving neighbours (Kasikov et al. 2026), with its error and the neighbour count, by SIMBAD identity."""
    neighbours = {}
    for row in naked_eye_rows("kasikov.csv"):
        neighbours.setdefault(row["simbad_id"], []).append((float(row["plxcorr"]), float(row["eExtplx"]) ** -2))
    return {star: (sum(parallax * weight for parallax, weight in rows) / sum(weight for _, weight in rows),
                   sum(weight for _, weight in rows) ** -0.5, len(rows)) for star, rows in neighbours.items()}


@cache
def cluster_rows():
    rows = {}
    for row in naked_eye_rows("clusters.csv"):
        rows.setdefault(row["child_id"], []).append(row)
    return rows


def checked_parallax(source):
    """SIMBAD's parallax, unless a reviewed Gaia DR4 parallax replaces it, or it is below MIN_PARALLAX_SNR and the star's
    own Hipparcos 2007 parallax is more precise."""
    parallax, error = optional_number(source["plx_value"]), optional_number(source["plx_err"])
    gaia_ids = re.findall(r"(?:^|\|)Gaia DR3 (\d+)(?=\||$)", source["ids"] or "")
    dr4 = gaia_dr4.for_gaia_dr3(gaia_ids[0]) if len(gaia_ids) == 1 else None
    if dr4:
        return ({**source, "plx_value": str(dr4["parallaxMas"]), "plx_err": str(dr4["parallaxErrorMas"]), "plx_bibcode": gaia_dr4.reference(dr4)},
                gaia_dr4.review(dr4, parallax, error, source.get("plx_bibcode")))
    hips = set(re.findall(r"(?:^|\|)HIP\s+(\d+)(?=\||$)", source["ids"] or ""))
    row = hipparcos_rows().get(next(iter(hips))) if len(hips) == 1 else None
    if not (row and parallax and error) or parallax / error >= MIN_PARALLAX_SNR or source.get("plx_bibcode") == HIPPARCOS_2007:
        return source, None
    if float(row["Plx"]) <= 0 or float(row["Plx"]) / float(row["e_Plx"]) <= parallax / error:
        return source, None
    review = {"replaced": {"parallaxMas": parallax, "errorMas": error, "bibcode": source.get("plx_bibcode") or None},
              "reason": f"Signal-to-noise {parallax / error:.2f} is below {MIN_PARALLAX_SNR}; the Hipparcos 2007 parallax of HIP {row['HIP']} "
                        f"({row['Plx']} +/- {row['e_Plx']} mas, signal-to-noise {float(row['Plx']) / float(row['e_Plx']):.2f}) is more precise"}
    return {**source, "plx_value": row["Plx"], "plx_err": row["e_Plx"], "plx_bibcode": HIPPARCOS_2007}, review


def cluster_distance(source):
    """For a parallax below MIN_PARALLAX_SNR, the parallax of a SIMBAD open cluster the star belongs to and agrees with."""
    parallax, error = optional_number(source["plx_value"]), optional_number(source["plx_err"])
    if not (parallax and error) or parallax / error >= MIN_PARALLAX_SNR:
        return None
    for row in cluster_rows().get(source["main_id"], []):
        zero_point = CLUSTER_PARALLAX_ZERO_POINTS.get(row["plx_bibcode"])
        if zero_point is None or int(row["membership"] or 0) < CLUSTER_MIN_MEMBERSHIP:
            continue
        cluster, cluster_error = float(row["plx_value"]) - zero_point, float(row["plx_err"])
        if abs(parallax - cluster) > CLUSTER_AGREEMENT_SIGMA * math.hypot(error, cluster_error):
            continue
        name = compact_spaces(row["parent_id"])
        return 1000 / cluster, {
            "method": f"open-cluster parallax ({name})", "distancePc": 1000 / cluster,
            "lowerPc": 1000 / (cluster + cluster_error), "upperPc": 1000 / (cluster - cluster_error),
            "source": row["plx_bibcode"], "sourceId": row["parent_id"],
            "note": f"The star's parallax of {parallax} +/- {error} mas has a signal-to-noise below {MIN_PARALLAX_SNR}; SIMBAD lists it as a "
                    f"{row['membership']} percent member of {name} ({row['link_bibcode']}), whose parallax of {row['plx_value']} +/- {row['plx_err']} mas, "
                    f"corrected by the Gaia zero-point of {zero_point} mas, agrees with it within {CLUSTER_AGREEMENT_SIGMA} sigma",
        }
    return None


def reviewed_distance(source):
    """The source with its checked parallax, and a reviewed literature distance, else a co-moving group distance, else a cluster
    distance, else the inverse reviewed Gaia DR4 or Hipparcos parallax that replaced SIMBAD's; None leaves the usual Gaia or SIMBAD distance."""
    source, review = checked_parallax(source)
    review_field = {"parallaxReview": review} if review else {}
    override = distance_overrides().get(source["main_id"])
    if override:
        distance = float(override["distance_pc"])
        return source, (distance, {
            "method": override["method"], "distancePc": distance,
            "lowerPc": optional_number(override.get("distance_lower_pc")),
            "upperPc": optional_number(override.get("distance_upper_pc")),
            "source": override["source"], "sourceId": override["source_id"],
            "note": override["note"], **review_field,
        })
    # Surface convection makes a yellow super- or hypergiant's own parallax unreliable at any signal-to-noise.
    group = comoving_groups().get(compact_spaces(source["main_id"]))
    if group:
        parallax, error, count = group
        return source, (1000 / parallax, {
            "method": "co-moving group distance", "distancePc": 1000 / parallax,
            "lowerPc": 1000 / (parallax + error), "upperPc": 1000 / (parallax - error),
            "source": "Kasikov et al. 2026", "sourceId": "2026A&A...708A..78K",
            "note": f"Inverse-variance mean of the zero-point-corrected Gaia DR3 parallaxes of {count} co-moving neighbours "
                    f"({parallax:.4f} +/- {error:.4f} mas); a yellow super- or hypergiant's own parallax is unreliable",
            **review_field,
        })
    cluster = cluster_distance(source)
    if cluster:
        return source, (cluster[0], {**cluster[1], **review_field})
    if not review:
        return source, None
    parallax = float(source["plx_value"])
    return source, (1000 / parallax, {
        "method": "inverse Gaia DR4 parallax" if source["plx_bibcode"].startswith(gaia_dr4.PREFIX) else "inverse Hipparcos 2007 parallax",
        "distancePc": 1000 / parallax, "parallaxSignalToNoise": parallax / float(source["plx_err"]), "source": source["plx_bibcode"], "sourceId": source["main_id"],
        **review_field,
    })


@cache
def physical_overrides():
    with (PHYSICAL_SOURCE / "physical-overrides.csv").open(newline="") as handle:
        rows = list(csv.DictReader(handle))
    valid_main_ids = set()
    for directory in (WESTERN_SOURCE, CLUSTER_SOURCE):
        with (directory / "simbad.csv").open(newline="") as handle:
            valid_main_ids.update(row["main_id"] for row in csv.DictReader(handle))
    if any(row["main_id"] not in valid_main_ids or row["field"] not in PHYSICAL_FIELDS for row in rows):
        raise ValueError("Physical override identity or field drifted")
    return rows


@cache
def radial_velocity_overrides():
    with (PHYSICAL_SOURCE / "radial-velocity-overrides.csv").open(newline="") as handle:
        rows = list(csv.DictReader(handle))
    valid_main_ids = set()
    for directory in (WESTERN_SOURCE, CLUSTER_SOURCE):
        with (directory / "simbad.csv").open(newline="") as handle:
            valid_main_ids.update(row["main_id"] for row in csv.DictReader(handle))
    if len({row["main_id"] for row in rows}) != len(rows) or any(row["main_id"] not in valid_main_ids for row in rows):
        raise ValueError("Radial-velocity override identity coverage drifted")
    for row in rows:
        if float(row["radial_velocity_error_kms"]) < 0 or not row["reference"] or not row["source"] or not row["url"]:
            raise ValueError(f"Invalid radial-velocity override for {row['main_id']}")
    return {row["main_id"]: row for row in rows}


def angular_separation_arcsec(first_ra, first_dec, second_ra, second_dec):
    first_ra, first_dec, second_ra, second_dec = map(math.radians, (first_ra, first_dec, second_ra, second_dec))
    cosine = math.sin(first_dec) * math.sin(second_dec) + math.cos(first_dec) * math.cos(second_dec) * math.cos(first_ra - second_ra)
    return math.degrees(math.acos(max(-1, min(1, cosine)))) * 3600


@cache
def curated_physical_rows():
    result = []
    for catalog_id, path in (("bright-stars", BRIGHT_ARCHIVE / "stars.csv"), ("nearest-1000", ROOT / "src/data/catalogs/nearest-1000/stars.csv")):
        with path.open(newline="") as handle:
            result.extend((catalog_id, row) for row in csv.DictReader(handle) if row["id"] != "sun")
    return result


@cache
def bright_id_by_simbad_id():
    with (ROOT / "catalog-work/bright-stars/simbad.csv").open(newline="") as handle:
        return {row["main_id"]: row["id"] for row in csv.DictReader(handle)}


def curated_physical_match(source, name):
    bright_id = bright_id_by_simbad_id().get(source["main_id"]) or CURATED_COMPONENT_IDS.get(source["main_id"])
    if bright_id:
        match = next((item for item in curated_physical_rows() if item[0] == "bright-stars" and item[1]["id"] == bright_id), None)
        if match:
            return match
    normalized_name = name.casefold()
    for catalog_id, candidate in curated_physical_rows():
        if candidate["name"].casefold() == normalized_name:
            return catalog_id, candidate
        if candidate.get("ra_deg") and angular_separation_arcsec(
            float(source["ra"]), float(source["dec"]), float(candidate["ra_deg"]), float(candidate["dec_deg"]),
        ) <= 1:
            return catalog_id, candidate
    return None


def eligible_gaia_physical(source):
    identifier = gaia_dr3_id(source)
    if identifier is None:
        return {}, []
    gaia = gaia_rows()[identifier]
    flame_flags = (gaia.get("flags_flame") or "").strip()
    definitions = (
        ("temperature_k", "teff_gspphot", "teff_gspphot_lower", "teff_gspphot_upper", True),
        ("metallicity_dex", "mh_gspphot", "mh_gspphot_lower", "mh_gspphot_upper", True),
        ("mass_solar", "mass_flame", "mass_flame_lower", "mass_flame_upper", len(flame_flags) == 2 and flame_flags[0] == "0"),
        ("luminosity_solar", "lum_flame", "lum_flame_lower", "lum_flame_upper", len(flame_flags) == 2 and flame_flags[1] in {"0", "2"}),
        ("radius_solar", "radius_flame", "radius_flame_lower", "radius_flame_upper", len(flame_flags) == 2 and flame_flags[1] in {"0", "2"}),
        ("age_gyr", "age_flame", "age_flame_lower", "age_flame_upper",
         len(flame_flags) == 2 and flame_flags[0] == "0" and not flame_age_truncated(optional_number(gaia.get("age_flame_upper")))),
    )
    values = {}
    observations = []
    for field, column, lower_column, upper_column, eligible in definitions:
        value = optional_number(gaia.get(column))
        if not eligible or value is None or (field != "metallicity_dex" and value <= 0):
            continue
        lower = optional_number(gaia.get(lower_column))
        upper = optional_number(gaia.get(upper_column))
        uncertainty = max(value - lower, upper - value) if lower is not None and upper is not None else None
        values[field] = str(round(value)) if field == "temperature_k" else str(value)
        observations.append({
            "field": field, "value": value, "uncertainty": uncertainty, "status": "model-derived",
            "source": "Gaia DR3 astrophysical_parameters", "sourceId": identifier, "qualityFlags": flame_flags,
        })
    return values, observations


def failed_hot_star_models(source, measured_temperature):
    """Bibcodes of the Hipparcos-model solutions of an O or B star that are not used.

    Zero-reddening McDonald et al. 2012 fits of O and B stars run cool (the naked-eye catalog drops them all); one is
    kept only where a measured temperature confirms it within 20 percent, as for Alkaid and Peacock. An Allende Prieto
    & Lambert 1999 temperature must lie within 20 percent of the measurement, or within 35 percent of its spectral
    class where none exists, the naked-eye criteria. A failed solution takes its luminosity, radius and mass along.
    """
    if not re.match(r"[OB]\d", re.sub(r"\s+", "", source["sp_type"] or "")):
        return set()
    identifier = hip_id(source)
    fit = optional_number(sed_rows().get(identifier, {}).get("Teff"))
    log_temperature = optional_number(fundamental_rows().get(identifier, {}).get("logTeff"))
    model = 10 ** log_temperature if log_temperature is not None else None
    off = lambda teff: measured_temperature is not None and abs(teff - measured_temperature) > .2 * measured_temperature
    failed = set()
    if fit is not None and (measured_temperature is None or off(fit)):
        failed.add("2012MNRAS.427..343M")
    if model is not None and (off(model) or measured_temperature is None and contradicts_class(model, source["sp_type"], 0.35)):
        failed.add("1999A&A...352..555A")
    return failed


def failed_archive_fields(candidate, source, failed, distance):
    """Retired-archive fields of an O or B star that repeat, or derive from, a failed Hipparcos-model solution."""
    if not failed:
        return set()
    identifier = hip_id(source)
    values = {field: optional_number(candidate[field]) for field in ("temperature_k", "luminosity_solar", "radius_solar", "mass_solar")}
    sed, fundamental = sed_rows().get(identifier, {}), fundamental_rows().get(identifier, {})
    close = lambda value, other, tolerance: value is not None and other is not None and abs(value - other) <= tolerance * abs(other)
    found = set()
    if "2012MNRAS.427..343M" in failed:
        if close(values["temperature_k"], optional_number(sed.get("Teff")), 2e-4):
            found.add("temperature_k")
        source_distance = optional_number(sed.get("Dist"))
        archive_distance = math.hypot(*(float(candidate[field]) for field in ("x_pc", "y_pc", "z_pc"))) if candidate.get("x_pc") else distance
        if source_distance and close(values["luminosity_solar"], optional_number(sed.get("Lum")) * (archive_distance / source_distance) ** 2, .02):
            found.add("luminosity_solar")
    if "1999A&A...352..555A" in failed and fundamental:
        if close(values["temperature_k"], 10 ** optional_number(fundamental.get("logTeff")), 2e-4):
            found.add("temperature_k")
        if fundamental.get("logRad") and close(values["radius_solar"], 10 ** optional_number(fundamental.get("logRad")), .01):
            found.add("radius_solar")
        if close(values["mass_solar"], optional_number(fundamental.get("Mass")), 1e-3):
            found.add("mass_solar")
    temperature, luminosity, radius = values["temperature_k"], values["luminosity_solar"], values["radius_solar"]
    # The archive derived one of temperature, luminosity and radius from the other two; a failed input takes it along.
    if temperature and luminosity and radius and close(radius, math.sqrt(luminosity) / (temperature / 5772) ** 2, .01):
        if found & {"temperature_k", "luminosity_solar"}:
            found.add("radius_solar")
        elif "radius_solar" in found:
            found.add("luminosity_solar")
    return found


def published_hip_physical(source, distance, failed=frozenset()):
    identifier = hip_id(source)
    if identifier is None:
        return {}, []
    fundamental = {} if "1999A&A...352..555A" in failed else fundamental_rows().get(identifier, {})
    sed = {} if "2012MNRAS.427..343M" in failed else sed_rows().get(identifier, {})
    values = {}
    observations = []

    def adopt(field, value, uncertainty, source_name, bibcode, status="model-derived"):
        if value is None or not math.isfinite(value) or value <= 0:
            return
        values[field] = str(round(value)) if field == "temperature_k" else str(value)
        observations.append({
            "field": field, "value": value, "uncertainty": uncertainty, "status": status,
            "source": source_name, "sourceId": f"HIP {identifier}", "bibcode": bibcode,
        })

    if fundamental:
        log_temperature = optional_number(fundamental.get("logTeff"))
        log_temperature_error = optional_number(fundamental.get("e_logTeff"))
        if log_temperature is not None:
            temperature = 10 ** log_temperature
            temperature_error = temperature * math.log(10) * log_temperature_error if log_temperature_error is not None else None
            adopt("temperature_k", temperature, temperature_error, "Allende Prieto & Lambert 1999", "1999A&A...352..555A")
        # As in the shared enrichment, these model masses need near-solar metallicity.
        metallicity = select_spectroscopy(spectroscopy_index().get(normalized_id(source["main_id"]), []), "fe_h", source["sp_type"])
        if source["otype"] not in SYSTEM_TYPES and (metallicity is None or abs(float(metallicity["fe_h"])) <= 0.3):
            adopt(
                "mass_solar", optional_number(fundamental.get("Mass")), optional_number(fundamental.get("e_Mass")),
                "Allende Prieto & Lambert 1999", "1999A&A...352..555A",
            )
            log_radius = optional_number(fundamental.get("logRad"))
            log_radius_error = optional_number(fundamental.get("e_logRad"))
            if log_radius is not None:
                radius = 10 ** log_radius
                radius_error = radius * math.log(10) * log_radius_error if log_radius_error is not None else None
                adopt("radius_solar", radius, radius_error, "Allende Prieto & Lambert 1999", "1999A&A...352..555A")
    if sed:
        source_distance = optional_number(sed.get("Dist"))
        if source_distance is not None and source_distance > 0:
            if "temperature_k" not in values:
                adopt("temperature_k", optional_number(sed.get("Teff")), None, "McDonald et al. 2012", "2012MNRAS.427..343M")
            luminosity = optional_number(sed.get("Lum"))
            if luminosity is not None:
                luminosity *= (distance / source_distance) ** 2
                adopt("luminosity_solar", luminosity, None, "McDonald et al. 2012 SED rescaled to adopted distance", "2012MNRAS.427..343M")
    return values, observations


def enrich_physical(row, source, distance):
    adopted = {}
    observations = []
    spectra = spectroscopy_index().get(normalized_id(source["main_id"]), [])
    measured = {field: float(selected[column]) for field, column in (("temperature_k", "teff"), ("metallicity_dex", "fe_h"))
                if (selected := select_spectroscopy(spectra, column, source["sp_type"]))}
    failed = failed_hot_star_models(source, measured.get("temperature_k"))
    curated = curated_physical_match(source, row["name"])
    if curated:
        catalog_id, candidate = curated
        withheld = failed_archive_fields(candidate, source, failed, distance)
        for field in PHYSICAL_FIELDS:
            if candidate[field] and field in withheld:
                observations.append({"field": field, "value": float(candidate[field]), "status": "withheld-failed-hot-star-model", "source": catalog_id,
                                     "sourceId": candidate["id"], "rejectedModels": sorted(failed)})
            elif candidate[field]:
                row[field] = candidate[field]
                if field == "metallicity_dex":
                    row["metallicity_kind"] = candidate["metallicity_kind"]
                adopted[field] = f"{catalog_id}:{candidate['id']}"
                observations.append({"field": field, "value": float(candidate[field]), "status": "inherited", "source": catalog_id, "sourceId": candidate["id"]})
    for override in physical_overrides():
        if override["main_id"] != source["main_id"] or row[override["field"]]:
            continue
        field = override["field"]
        row[field] = override["value"]
        adopted[field] = f"targeted:{override['source_id']}"
        observations.append({
            "field": field, "value": float(override["value"]),
            "uncertainty": optional_number(override.get("uncertainty")), "status": "literature",
            "source": override["source"], "sourceId": override["source_id"], "note": override["note"],
        })
    # Some reviewed object-specific analyses explicitly supersede unsuitable
    # broadband fits. Apply these before published/Gaia models and derivations,
    # retaining the higher-priority curated and targeted values above.
    review = reviewed_physical().get(source["main_id"], {})
    if review.get("beforeCatalogModels"):
        reviewed = enrich_from_frozen(row, source["main_id"], aliases(source), reviewed_only=True)
        adopted.update({field: f"shared:{item['reference']}" for field, item in reviewed.items()})
        observations.extend(reviewed.values())
    published_values, published_observations = published_hip_physical(source, distance, failed)
    for field, value in published_values.items():
        if not row[field]:
            row[field] = value
            source_id = next(observation["bibcode"] for observation in published_observations if observation["field"] == field)
            adopted[field] = f"published:{source_id}:HIP-{hip_id(source)}"
            observations.extend(observation for observation in published_observations if observation["field"] == field)
    # As in the naked-eye catalog, GSP-Phot and FLAME values are not used for O and B0-B4 stars: against the
    # spectroscopic consensus GSP-Phot misses by over 20 percent for 62% of O and 47% of B0-B4 stars.
    gaia_hot = bool(re.match(r"(?:O|B[0-4])", re.sub(r"\s+", "", source["sp_type"] or "")))
    gaia_values, gaia_observations = ({}, []) if gaia_hot else eligible_gaia_physical(source)
    # A published spectroscopic consensus outranks GSP-Phot temperature and [M/H].
    # FLAME radius, mass and age then inherit an invalid temperature or solar-metallicity assumption.
    gaia_temperature = optional_number(gaia_values.get("temperature_k"))
    replaced = {field for field in measured if field in gaia_values and not row[field]}
    superseded = replaced | flame_withheld(gaia_temperature, measured.get("temperature_k"), measured.get("metallicity_dex"))
    for field in sorted(superseded | flame_withheld(None, gaia_metallicity=optional_number(gaia_values.get("metallicity_dex")))):
        if field in gaia_values and not row[field]:
            del gaia_values[field]
            status = "superseded-by-spectroscopy" if field in superseded else "withheld-gaia-metallicity"
            observations.extend({**observation, "status": status} for observation in gaia_observations if observation["field"] == field)
    if "metallicity_dex" in gaia_values and gsp_phot_metallicity_rejected(source["sp_type"]):
        del gaia_values["metallicity_dex"]
        observations.extend({**observation, "status": "rejected-gsp-phot-metallicity"} for observation in gaia_observations if observation["field"] == "metallicity_dex")
    # A reviewed retirement removes a wrong Gaia value (Lambda Mus's GSP-Phot [M/H] of -2.23).
    for field in [field for field, value in gaia_values.items() if (row["id"], field, float(value)) in retired_gaia_values()]:
        del gaia_values[field]
        observations.extend({**observation, "status": "retired-by-review"} for observation in gaia_observations if observation["field"] == field)
    for field, value in gaia_values.items():
        if not row[field]:
            row[field] = value
            if field == "metallicity_dex":
                row["metallicity_kind"] = "[M/H]"
            adopted[field] = f"gaia-dr3:{gaia_dr3_id(source)}"
            observations.extend(observation for observation in gaia_observations if observation["field"] == field)
    temperature = optional_number(row["temperature_k"])
    radius = optional_number(row["radius_solar"])
    luminosity = optional_number(row["luminosity_solar"])
    if temperature and radius and not luminosity:
        luminosity = radius ** 2 * (temperature / 5772) ** 4
        row["luminosity_solar"] = f"{luminosity:.6f}"
        adopted["luminosity_solar"] = "derived:stefan-boltzmann"
        observations.append({"field": "luminosity_solar", "value": luminosity, "status": "derived", "source": "Stefan-Boltzmann scaling"})
    elif temperature and luminosity and not radius:
        radius = math.sqrt(luminosity) / (temperature / 5772) ** 2
        row["radius_solar"] = f"{radius:.6f}"
        adopted["radius_solar"] = "derived:stefan-boltzmann"
        observations.append({"field": "radius_solar", "value": radius, "status": "derived", "source": "Stefan-Boltzmann scaling"})
    if adopted:
        inherited = [field for field, source_id in adopted.items() if not source_id.startswith("gaia-dr3:")]
        gaia = [field for field, source_id in adopted.items() if source_id.startswith("gaia-dr3:")]
        details = []
        reviewed = [field for field, source_id in adopted.items() if source_id.startswith(("bright-stars:", "nearest-1000:"))]
        targeted = [field for field, source_id in adopted.items() if source_id.startswith("targeted:")]
        published = [field for field, source_id in adopted.items() if source_id.startswith("published:")]
        derived = [field for field, source_id in adopted.items() if source_id.startswith("derived:")]
        if reviewed:
            details.append(f"reviewed Star View values for {', '.join(reviewed)}")
        if targeted:
            details.append(f"targeted literature values for {', '.join(targeted)}")
        if published:
            details.append(f"published Hipparcos-source models for {', '.join(published)}")
        if gaia:
            details.append(f"Gaia DR3 model values for {', '.join(gaia)}")
        if derived:
            details.append(f"Stefan-Boltzmann scaling for {', '.join(derived)}")
        row["notes"] += f" Physical parameters: {'; '.join(details)}."
    shared_enrichment = enrich_from_frozen(row, source["main_id"], aliases(source), rejected_models=failed, **({"gaia_fields": ()} if gaia_hot else {}))
    adopted.update({field: f"shared:{item['reference']}" for field, item in shared_enrichment.items()})
    observations.extend(shared_enrichment.values())
    return {
        "gaiaDr3Id": gaia_dr3_id(source),
        "adoptedPhysicalFields": adopted,
        "physicalObservations": observations,
    }


def adopted_distance(source):
    gaia_identifier = gaia_dr3_id(source)
    posterior = distance_rows().get(gaia_identifier) if gaia_identifier else None
    if posterior:
        distance = float(posterior["r_med_geo"])
        return distance, {
            "method": "Bailer-Jones EDR3 geometric posterior median", "distancePc": distance,
            "lowerPc": optional_number(posterior.get("r_lo_geo")),
            "upperPc": optional_number(posterior.get("r_hi_geo")),
            "source": "Bailer-Jones et al. 2021", "sourceId": gaia_identifier,
        }
    parallax = float(source["plx_value"])
    distance = 1000 / parallax
    error = optional_number(source.get("plx_err"))
    return distance, {
        "method": "inverse SIMBAD compiled parallax", "distancePc": distance,
        "parallaxSignalToNoise": parallax / error if error else None,
        "source": "SIMBAD TAP snapshot 2026-10-01", "sourceId": source["main_id"],
    }


def source_row(source, identifier, name, constellation, context, visual_magnitude, photometry):
    ra = math.radians(float(source["ra"]))
    dec = math.radians(float(source["dec"]))
    source, reviewed = reviewed_distance(source)
    distance, distance_provenance = reviewed or adopted_distance(source)
    radial = (math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec))
    east = (-math.sin(ra), math.cos(ra), 0)
    north = (-math.sin(dec) * math.cos(ra), -math.sin(dec) * math.sin(ra), math.cos(dec))
    position = matrix_vector(ICRS_TO_GALACTIC, tuple(distance * value for value in radial))
    source_radial_velocity = source["rvz_radvel"].strip()
    radial_velocity_override = radial_velocity_overrides().get(source["main_id"])
    radial_velocity = radial_velocity_override["radial_velocity_kms"] if radial_velocity_override else source_radial_velocity
    radial_velocity_error = radial_velocity_override["radial_velocity_error_kms"] if radial_velocity_override else ""
    radial_velocity_reference = radial_velocity_override["reference"] if radial_velocity_override else "SIMBAD TAP snapshot 2026-10-01" if radial_velocity else ""
    velocity = None
    if radial_velocity:
        scale = 4.74047 * distance / 1000
        equatorial_velocity = tuple(
            east[index] * scale * float(source["pmra"]) +
            north[index] * scale * float(source["pmdec"]) +
            radial[index] * float(radial_velocity)
            for index in range(3)
        )
        velocity = matrix_vector(ICRS_TO_GALACTIC, equatorial_velocity)
    absolute_magnitude = visual_magnitude - 5 * math.log10(distance / 10)
    row = {header: "" for header in HEADERS}
    row.update({
        "type": "star", "id": identifier, "name": name,
        "spectral_type": source["sp_type"],
        "x_pc": f"{position[0]:.9f}", "y_pc": f"{position[1]:.9f}", "z_pc": f"{position[2]:.9f}",
        "absolute_mag": f"{absolute_magnitude:.6f}", "epoch": "2000.0",
        "notes": f"{context} SIMBAD identity {source['main_id']}; {photometry}; {distance_provenance['method']} distance; absolute V uses no extinction correction.",
        "constellation": constellation, "ra_deg": source["ra"], "dec_deg": source["dec"],
        "astrometry_epoch": "2000.0", "parallax_mas": source["plx_value"],
        "parallax_error_mas": source["plx_err"], "pm_ra_cosdec_masyr": source["pmra"],
        "pm_dec_masyr": source["pmdec"], "radial_velocity_kms": radial_velocity,
        "radial_velocity_error_kms": radial_velocity_error,
        "astrometry_ref": "SIMBAD TAP snapshot 2026-10-01" + (f"; parallax {source['plx_bibcode']}" if "parallaxReview" in distance_provenance else ""),
        "radial_velocity_ref": radial_velocity_reference,
    })
    if corrected := contradicted_dwarf_class(row["spectral_type"], float(row["absolute_mag"])):
        row["notes"] += (f" SIMBAD's spectral type {row['spectral_type']} is shown without its dwarf class V: absolute V {float(row['absolute_mag']):.2f} lies "
                         f"{corrected[1] - float(row['absolute_mag']):.1f} mag above the Pecaut-Mamajek dwarf sequence for its type. No other class is inferred.")
        row["spectral_type"] = corrected[0]
    radial_velocity_provenance = {
        "status": "reviewed-literature-override" if radial_velocity_override else "simbad-compiled" if radial_velocity else "unknown",
        "frozenSimbadValueKms": optional_number(source_radial_velocity),
        "adoptedValueKms": optional_number(radial_velocity),
        "uncertaintyKms": optional_number(radial_velocity_error),
        "reference": radial_velocity_reference or None,
    }
    if radial_velocity_override:
        radial_velocity_provenance.update({
            "source": radial_velocity_override["source"],
            "url": radial_velocity_override["url"],
            "note": radial_velocity_override["note"],
        })
        row["notes"] += f" Motion RV: {radial_velocity} +/- {radial_velocity_error} km/s from {radial_velocity_override['source']}; reviewed literature override."
    if velocity is not None:
        row.update({"vx_kms": f"{velocity[0]:.6f}", "vy_kms": f"{velocity[1]:.6f}", "vz_kms": f"{velocity[2]:.6f}"})
    return row, distance_provenance, radial_velocity_provenance


def sun_row():
    with DEFAULT_CATALOG.open(newline="") as handle:
        source = next(row for row in csv.DictReader(handle) if row["id"] == "sun")
    return {header: value for header, value in adopt_solar_reference(source).items() if header in HEADERS}


def csv_text(rows):
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=HEADERS, lineterminator="\n")
    writer.writeheader()
    writer.writerows({header: row.get(header, "") for header in HEADERS} for row in rows)
    return output.getvalue()


def western_catalog():
    index = json.loads((WESTERN_SOURCE / "stellarium-western-index.json").read_text())
    # Stellarium writes Triangulum Australe as "Tra", IAU and Astropy as "TrA".
    constellations = {entry["iau"].upper(): entry["common_name"]["native"] for entry in index["constellations"]}
    hips = {}
    for entry in index["constellations"]:
        for line in entry.get("lines", []):
            for hip in line:
                if isinstance(hip, int):
                    hips.setdefault(hip, set()).add(entry["iau"])
    with (WESTERN_SOURCE / "simbad.csv").open(newline="") as handle:
        simbad = {int(row["query_id"].removeprefix("HIP ")): row for row in csv.DictReader(handle)}
    with (WESTERN_SOURCE / "hipparcos-v.csv").open(newline="") as handle:
        hipparcos_v = {int(row["hip"]): row for row in csv.DictReader(handle)}
    if len(hips) != 691 or set(hips) != set(simbad) or set(hips) != set(hipparcos_v):
        raise ValueError("Western figure source identity coverage drifted")
    rows = []
    provenance = {"sun": solar_provenance()}
    for hip in sorted(hips):
        source = simbad[hip]
        memberships = sorted(hips[hip])
        # A figure can borrow a neighbour's star (Monoceros' spur to HD 42111 in Orion); the IAU region decides.
        constellation_code = SkyCoord(float(source["ra"]) * units.deg, float(source["dec"]) * units.deg).get_constellation(short_name=True).upper()
        simbad_v = (source.get("v") or source.get("V") or "").strip()
        fallback = hipparcos_v[hip]["johnson_v"].strip()
        if not simbad_v and not fallback:
            raise ValueError(f"No Johnson V for HIP {hip}")
        visual_magnitude = float(simbad_v or fallback)
        photometry = f"SIMBAD compiled Johnson V={simbad_v}" if simbad_v else f"Hipparcos Johnson V={fallback} (SIMBAD V unavailable)"
        row, distance, radial_velocity = source_row(
            source, f"hip-{hip}", display_name(source), constellations[constellation_code],
            f"Western constellation line-figure star (HIP {hip}; Stellarium {', '.join(memberships)}).",
            visual_magnitude, photometry,
        )
        physical = enrich_physical(row, source, distance["distancePc"])
        rows.append(row)
        provenance[row["id"]] = {
            "hip": hip,
            "figureConstellations": memberships,
            "displayConstellation": constellations[constellation_code],
            "simbadId": source["main_id"],
            "visualMagnitudeSource": "SIMBAD compiled Johnson V" if simbad_v else "Hipparcos main catalogue Johnson V",
            "adoptedDistance": distance,
            "radialVelocity": radial_velocity,
            **physical,
        }
    if len({row["id"] for row in rows}) != 691:
        raise ValueError("Western figure output IDs are not unique")
    rows, expansion, companion_sources = expand_overlay("western-constellation-stars", rows, provenance)
    adopt_shared_objects(rows, provenance)
    # Keep all reviewed cluster landmarks in the single selectable overlay.
    # Their original source package remains an offline preservation baseline.
    cluster = cluster_catalog()
    cluster_manifest = json.loads(cluster["catalog.json"])
    cluster_provenance = json.loads(cluster["provenance.json"])
    by_id = {row["id"]: row for row in rows}
    added_ids = []
    for source in csv.DictReader(io.StringIO(cluster["stars.csv"])):
        identifier = source["id"]
        if identifier == "sun":
            continue
        if identifier in by_id:
            row = by_id[identifier]
            differences = [field for field in HEADERS if field != "notes" and row.get(field, "") != source.get(field, "")]
            if differences:
                raise ValueError(f"Conflicting cluster adoption: {identifier}: {differences}")
            row["notes"] += " " + source["notes"]
            provenance[identifier]["clusterLandmark"] = cluster_provenance["objects"][identifier]
        else:
            rows.append(source)
            by_id[identifier] = source
            added_ids.append(identifier)
            provenance[identifier] = cluster_provenance["objects"][identifier]
    # Retired bright landmarks keep their data on the surviving record of the same object.
    # Only missing known source values are filled; adopted western values are never replaced.
    bright_manifest = json.loads((BRIGHT_ARCHIVE / "catalog.json").read_text())
    bright_provenance = json.loads((BRIGHT_ARCHIVE / "provenance.json").read_text())
    legacy = json.loads(LEGACY_IDS.read_text())
    legacy_ids = {**legacy["ids"], **legacy["sharedIds"]}
    # Reviewed components keep their complete bright source record in the companion pool.
    components = {identifier for system in json.loads((ROOT / "src/data/stellar-companions.json").read_text())["systems"]
                  for component in system["components"] for identifier in [component["starId"], *component.get("alternateStarIds", [])]}
    bright_added, bright_filled = [], {}
    with (BRIGHT_ARCHIVE / "stars.csv").open(newline="") as handle:
        bright_rows = list(csv.DictReader(handle))
    # Nor may the frozen archive bring back a rejected GSP-Phot [M/H] (Capella H).
    for source in bright_rows:
        if source["metallicity_kind"] == "[M/H]" and gsp_phot_metallicity_rejected(source["spectral_type"]):
            source["metallicity_dex"] = source["metallicity_kind"] = ""
    provenance["sun"]["brightStar"] = bright_provenance["objects"]["sun"]
    for source in bright_rows:
        if source["id"] == "sun":
            continue
        identifier = legacy_ids.get(source["id"], source["id"])
        if identifier in by_id:
            row = by_id[identifier]
            # Nor may the archive refill a field the shared review withholds (Alnitak's rejected SED-fit luminosity and radius).
            shared = reviewed_objects().get(identifier, (None, {}))[1]
            withheld = {field for selection in shared.get("sourceSelections", {}).values()
                        for field, decision in selection.get("adoptedFields", {}).items() if decision.get("status") == "withheld"}
            filled = [field for field in lost_fields(source, row) if field not in withheld]
            for field in filled:
                row[field] = source[field]
            if filled:
                bright_filled[identifier] = filled
            # A shared-object review's notes supersede the archive's earlier copy of them (Alnilam).
            if source["notes"] and source["notes"] not in row["notes"] and source["id"] not in components and identifier not in reviewed_objects():
                row["notes"] += " " + source["notes"]
            provenance[identifier]["brightStar"] = bright_provenance["objects"][source["id"]]
        else:
            rows.append(source)
            by_id[identifier] = source
            bright_added.append(identifier)
            provenance[identifier] = bright_provenance["objects"][source["id"]]
    rows.sort(key=lambda row: math.hypot(float(row["x_pc"]), float(row["y_pc"]), float(row["z_pc"])))
    manifest = {
        "schemaVersion": 1,
        "id": "western-constellation-stars",
        "label": "Western constellation stars",
        "description": "All Western constellation figure stars, curated landmarks in seven famous stellar groups, all former bright stellar landmarks, and their reviewed individual companions, plus the Sun.",
        "epoch": 2000,
        "objectCount": len(rows) + 1,
        "sources": [
            {"name": "Stellarium Western sky culture line figures, commit 014fbb5", "url": "https://github.com/Stellarium/stellarium-skycultures/blob/014fbb5e59233d133c22f9811af96b67d05a95c9/western/index.json"},
            {"name": "SIMBAD TAP snapshot; exact Hipparcos identity, astrometry, classification and compiled Johnson V", "url": "https://simbad.cds.unistra.fr/simbad/sim-tap/sync"},
            {"name": "Hipparcos main catalogue; Johnson V fallback", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/I/239"},
            {"name": "Bailer-Jones et al. 2021 Gaia EDR3 geometric distances; exact Gaia source identifiers", "url": "https://bailer-jones.www3.mpia.de/gedr3_distances.html"},
            {"name": "Argyle et al. 2015 binary-orbit solution for Beta Phoenicis", "url": "https://doi.org/10.1002/asna.201412166"},
            {"name": "Kasikov et al. 2026 co-moving group distance for x Carinae", "url": "https://doi.org/10.1051/0004-6361/202558527"},
            {"name": "Maldonado et al. 2010 radial velocity for Tabit", "url": "https://doi.org/10.1051/0004-6361/201014948"},
            {"name": "Cazorla et al. 2017 radial velocities for Tau Scorpii", "url": "https://doi.org/10.1051/0004-6361/201629841"},
            {"name": "Hubrig et al. 2008 orbital systemic velocity for Theta Carinae", "url": "https://doi.org/10.1051/0004-6361:200810124"},
            {"name": "Allende Prieto & Lambert 1999 Hipparcos-star evolutionary models; exact HIP identifiers", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/J/A+A/352/555"},
            {"name": "McDonald et al. 2012 Hipparcos-star SED models; exact HIP identifiers", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/J/MNRAS/427/343"},
            {"name": "Gaia DR3 GSP-Phot and FLAME model parameters; exact Gaia DR3 identifiers", "url": "https://gea.esac.esa.int/tap-server/tap/sync"},
        ],
        "cutoffPolicy": "Every unique numeric Hipparcos vertex in all 88 Stellarium Western constellation line figures, all 42 curated landmarks formerly in Famous cluster stars, all landmarks formerly in Bright stars, and reviewed companions of explicitly matched landmarks. Non-numeric drawing-style tokens are ignored. No apparent-magnitude cutoff is applied; Sun is included only as the map origin. Component-resolved records replace reviewed blended primaries. Cluster landmarks retain their original selection and measurement provenance; this is not a complete cluster membership census.",
        "snapshot": "Stellarium commit 014fbb5e59233d133c22f9811af96b67d05a95c9; SIMBAD, Hipparcos, VizieR and Gaia snapshots frozen 2026-10-01; 691 original figure landmarks, 42 curated cluster landmarks, reviewed companions and Sun. Catalogs consolidated 2026-10-20; bright landmarks consolidated 2026-10-23.",
    }
    manifest["sources"] += enrichment_sources()
    sources_by_url = {source["url"]: source for source in manifest["sources"]}
    for source in [*companion_sources, *cluster_manifest["sources"], *bright_manifest["sources"]]:
        sources_by_url.setdefault(source["url"], source)
    manifest["sources"] = list(sources_by_url.values())
    provenance_payload = {
        "schemaVersion": 1,
        "catalogId": manifest["id"],
        "policy": manifest["cutoffPolicy"],
        "figureConstellations": len(index["constellations"]),
        "uniqueHipparcosStars": len(hips),
        "companionExpansion": expansion,
        "clusterLandmarks": {"sourceCatalogId": "famous-cluster-stars", "landmarkIds": sorted(cluster_provenance["objects"].keys() - {"sun"}), "addedSourceIds": sorted(added_ids), "groups": cluster_provenance["groups"], "policy": cluster_provenance["policy"]},
        "brightLandmarks": {"sourceCatalogId": "bright-stars", "legacyIds": str(LEGACY_IDS.relative_to(ROOT)), "addedSourceIds": sorted(bright_added), "filledSourceFields": bright_filled,
                            **{key: bright_provenance[key] for key in ("policy", "selectionReview", "coverage", "originalLandmarkIds", "companionExpansion")}},
        "physicalCoverage": {field: sum(bool(row[field]) for row in rows) for field in PHYSICAL_FIELDS},
        "sharedEnrichmentManifestSha256": manifest_sha256(),
        "objects": provenance,
    }
    return {"catalog.json": json.dumps(manifest, indent=2) + "\n", "stars.csv": csv_text([sun_row(), *rows]), "provenance.json": json.dumps(provenance_payload, indent=2) + "\n"}


def cluster_catalog():
    selection = json.loads((CLUSTER_SOURCE / "selection.json").read_text())
    with (CLUSTER_SOURCE / "simbad.csv").open(newline="") as handle:
        simbad = {row["query_id"]: row for row in csv.DictReader(handle)}
    selected = [(group, star) for group in selection["groups"] for star in group["stars"]]
    if len(selected) != 42 or {star["queryId"] for _, star in selected} != set(simbad):
        raise ValueError("Famous-cluster source identity coverage drifted")
    rows = []
    provenance = {"sun": solar_provenance()}
    for group, selected_star in selected:
        query_id = selected_star["queryId"]
        source = simbad[query_id]
        expected_alias = CLUSTER_ALIASES.get(group["name"])
        if expected_alias and expected_alias not in compact_spaces(source["ids"]):
            raise ValueError(f"Missing {expected_alias} membership alias for {query_id}")
        visual_text = (source.get("v") or source.get("V") or "").strip()
        if not visual_text:
            raise ValueError(f"No Johnson V for {query_id}")
        identifier = f"hip-{query_id.removeprefix('HIP ')}" if query_id.startswith("HIP ") else "trapezium-" + re.sub(r"[^a-z0-9]+", "-", selected_star["name"].casefold()).strip("-")
        name = selected_star.get("name") or display_name(source)
        row, distance, radial_velocity = source_row(
            source, identifier, name, group["constellation"],
            f"{group['name']} landmark star; {group['selection']}", float(visual_text),
            f"SIMBAD compiled Johnson V={visual_text}",
        )
        physical = enrich_physical(row, source, distance["distancePc"])
        rows.append(row)
        provenance[identifier] = {
            "group": group["name"], "queryId": query_id, "simbadId": source["main_id"],
            "selection": group["selection"], "adoptedDistance": distance,
            "radialVelocity": radial_velocity, **physical,
        }
    if len({row["id"] for row in rows}) != 42:
        raise ValueError("Famous-cluster output IDs are not unique")
    adopt_shared_objects(rows, provenance)
    manifest = {
        "schemaVersion": 1,
        "id": "famous-cluster-stars",
        "label": "Famous cluster stars",
        "description": "A compact landmark set for seven recognizable stellar groups, including the Orion Nebula's Trapezium.",
        "epoch": 2000,
        "objectCount": 43,
        "sources": [
            {"name": "SIMBAD TAP snapshot; exact identities, open-cluster aliases, astrometry, classification and compiled Johnson V", "url": "https://simbad.cds.unistra.fr/simbad/sim-tap/sync"},
            {"name": "Bailer-Jones et al. 2021 Gaia EDR3 geometric distances; exact Gaia source identifiers", "url": "https://bailer-jones.www3.mpia.de/gedr3_distances.html"},
            {"name": "Hubrig et al. 2008 orbital systemic velocity for Theta Carinae", "url": "https://doi.org/10.1051/0004-6361:200810124"},
            {"name": "Allende Prieto & Lambert 1999 Hipparcos-star evolutionary models; exact HIP identifiers", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/J/A+A/352/555"},
            {"name": "McDonald et al. 2012 Hipparcos-star SED models; exact HIP identifiers", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/J/MNRAS/427/343"},
            {"name": "Gaia DR3 GSP-Phot and FLAME model parameters; exact Gaia DR3 identifiers", "url": "https://gea.esac.esa.int/tap-server/tap/sync"},
            {"name": "Component-resolved literature parameters for the four classical Trapezium systems", "url": "https://doi.org/10.1093/mnras/stab1119"}
        ],
        "cutoffPolicy": "Named Pleiades systems (the Seven Sisters, Atlas and Pleione), the classical Theta1 Orionis A-D Trapezium systems, and the brightest distance-consistent SIMBAD catalogued members of the Hyades, Coma Star Cluster, IC 2602, IC 2391 and the Beehive. Foreground Aldebaran and Gamma Comae Berenices are excluded. This is a visual landmark set, not a complete membership census. Sun is included only as the map origin.",
        "snapshot": "SIMBAD, VizieR and Gaia snapshots frozen 2026-10-01; 42 stars in seven landmark groups plus Sun.",
    }
    manifest["sources"] += enrichment_sources()
    provenance_payload = {
        "schemaVersion": 1, "catalogId": manifest["id"], "policy": manifest["cutoffPolicy"],
        "groups": selection["groups"], "physicalCoverage": {field: sum(bool(row[field]) for row in rows) for field in PHYSICAL_FIELDS},
        "sharedEnrichmentManifestSha256": manifest_sha256(),
        "objects": provenance,
    }
    return {"catalog.json": json.dumps(manifest, indent=2) + "\n", "stars.csv": csv_text([sun_row(), *rows]), "provenance.json": json.dumps(provenance_payload, indent=2) + "\n"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--write-source-queries", action="store_true")
    args = parser.parse_args()
    if args.write_source_queries:
        PHYSICAL_SOURCE.mkdir(parents=True, exist_ok=True)
        (PHYSICAL_SOURCE / "gaia.adql").write_text(gaia_query_text())
        (PHYSICAL_SOURCE / "distance.adql").write_text(distance_query_text())
        (PHYSICAL_SOURCE / "sed.adql").write_text(sed_query_text())
        (PHYSICAL_SOURCE / "fundamental.adql").write_text(fundamental_query_text())
        return
    for output, files in ((WESTERN_OUTPUT, western_catalog()), (CLUSTER_OUTPUT, cluster_catalog())):
        if args.write:
            output.mkdir(parents=True, exist_ok=True)
            for name, content in files.items():
                (output / name).write_text(content)
        else:
            for name, content in files.items():
                if not (output / name).exists() or (output / name).read_text() != content:
                    raise SystemExit(f"Landmark catalog is stale: run {Path(__file__).name} --write")


if __name__ == "__main__":
    main()
