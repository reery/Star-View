"""Select a published mass for single stars that have none, from the frozen tables in catalog-work/stellar-masses.

The order and limits follow a comparison with asteroseismic giants and between the tables on 2026-12-10; see
docs/catalog-sourcing.md, "New masses". Matches use exact HIP, HD, TIC or Gaia DR3 identifiers only.
"""

import csv
import json
import math
import re

from .classification import spectral_labels
from .snapshots import verify_sha256

# Unresolved companions blend the light that every source here relies on.
BINARY_SUBTYPES = {"Spectroscopic binary", "Eclipsing binary", "Ellipsoidal variable", "X-ray binary", "High-mass X-ray binary",
                   "Low-mass X-ray binary", "Cataclysmic variable", "Symbiotic star"}
LUMINOUS = {"Bright giant", "Supergiant"}
# Hon et al. 2021, equation 1.
NUMAX_SUN, TEFF_SUN = 3090, 5772
MAX_RUWE = 1.4
# Bright giants with poor infrared photometry have radii too loose for a useful mass.
MAX_SEISMIC_UNCERTAINTY = .35
DISTANCE_TOLERANCE = {"hon-2021": .1, "casagrande-2011": .1, "hohle-2010": .25}
TEMPERATURE_TOLERANCE = .05
LUMINOSITY_TOLERANCE = .25
# BaSTI tracks in FLAME end at the tip of the red giant branch.
GIANT_BRANCH_TIP_SOLAR = 2500
# The two larger Hohle medians (HD 151804 and the binary 9 Sgr) exceed every other estimate of those stars.
MAX_TRACK_MASS = 60
DISAGREEMENT = math.log(1.35)


def number(value):
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def close(first, second, tolerance):
    return abs(first - second) <= tolerance * second


def load(folder):
    """Rows of each frozen table by identifier; an identifier with several rows is ambiguous and dropped."""
    manifest = json.loads((folder / "source-manifest.json").read_text())
    for name, digest in manifest["checksumsSha256"].items():
        verify_sha256(folder / name, digest)
    tables = {}
    for name in manifest["sources"]:
        with (folder / f"{name}.csv").open(newline="") as handle:
            rows = list(csv.DictReader(handle))
        key = next(iter(rows[0]))
        index, repeated = {}, set()
        for row in rows:
            if row[key] in index:
                repeated.add(row[key])
            index[row[key]] = row
        tables[name] = {identifier: row for identifier, row in index.items() if identifier not in repeated}
    # Two DR3 sources that share one DR4 source cannot both own its parameters.
    shared = {}
    for row in tables["gaia-dr4"].values():
        shared.setdefault(row["source_id"], []).append(row["dr3_source_id"])
    for owners in shared.values():
        if len(owners) > 1:
            for identifier in owners:
                del tables["gaia-dr4"][identifier]
    return tables


def spectral_letter(spectrum):
    match = re.search(r"([OBAFGKM])(\d)?", re.sub(r"\s+", "", spectrum or ""))
    return (match[1], int(match[2]) if match[2] else None) if match else (None, None)


def identifier(names, prefix):
    values = {name.removeprefix(prefix) for name in names if name.startswith(prefix) and name.removeprefix(prefix).isdigit()}
    return values.pop() if len(values) == 1 else None


def published(star, names, tables):
    """Every table's mass for this star that passes its own quality limits: {source: (mass, uncertainty)}."""
    distance, temperature, luminosity = star["distance_pc"], star["temperature_k"], star["luminosity_solar"]
    hipparcos, found = identifier(names, "HIP "), {}

    def row(name, key):
        return tables[name].get(key) if key else None

    def same_distance(name, parsecs):
        return parsecs is not None and close(parsecs, distance, DISTANCE_TOLERANCE[name])

    if (item := row("hon-2021", identifier(names, "TIC "))) and item["Flag"] == "1" and float(item["RUWE"] or 99) <= MAX_RUWE:
        numax, radius, teff = (number(item[key]) for key in ("numax", "Rstar", "Teff"))
        if numax and radius and teff and same_distance("hon-2021", (number(item["Dist"]) or 0) * 1000):
            mass = numax / NUMAX_SUN * radius ** 2 * math.sqrt(teff / TEFF_SUN)
            errors = (number(item["e_numax"]) or 0) / numax, 2 * (number(item["e_Rstar"]) or 0) / radius, (number(item["e_Teff"]) or 0) / teff / 2
            if math.hypot(*errors) <= MAX_SEISMIC_UNCERTAINTY:
                found["hon-2021"] = mass, mass * math.hypot(*errors)
    hohle = row("hohle-2010", hipparcos)
    parallax = number(hohle["plx"]) if hohle else None
    if not parallax or parallax > 0 and same_distance("hohle-2010", 1000 / parallax):
        # Both studies place the star by its 2007 Hipparcos parallax, which only Hohle lists.
        for name, column, error in (("tetzlaff-2011", "Mass", "e_Mass"), ("hohle-2010", "Mmed", "e_Mmed")):
            if (item := row(name, hipparcos)) and (mass := number(item[column])) and mass <= MAX_TRACK_MASS:
                found[name] = mass, number(item[error])
    if (item := row("casagrande-2011", hipparcos)) and not item["m_Name"] and (mass := number(item["M.MB"])):
        parallax = number(item["plx"])
        if parallax and parallax > 0 and same_distance("casagrande-2011", 1000 / parallax):
            found["casagrande-2011"] = mass, half_width(item["M.16B"], item["M.84B"])
    # M68t below 68 marks a posterior cut off by the model grid.
    if (item := row("david-2015", hipparcos)) and item["M68t"] == "68" and (mass := number(item["Mmed"])):
        found["david-2015"] = mass, half_width(item["M68lo"], item["M68up"])
    if (item := row("zorec-2012", identifier(names, "HD "))) and (mass := number(item["Mass"])):
        found["zorec-2012"] = mass, number(item["e_Mass"])
    if item := row("gaia-dr4", identifier(names, "Gaia DR3 ")):
        for name, suffix, teff in (("gaia-dr4-spectroscopic", "_spec", "teff_gspspec"), ("gaia-dr4-photometric", "", "teff_gspphot")):
            mass, flags = number(item[f"mass_flame{suffix}"]), item[f"flags_flame{suffix}"].zfill(4)
            source_luminosity = number(item[f"lum_flame{suffix}"])
            # First digit 3: all inputs are poor; second digit 1: an input is known to be wrong (Gaia DR4 documentation 16.3.5.7).
            if (mass and flags[0] != "3" and flags[1] == "0" and temperature and close(number(item[teff]) or 0, temperature, TEMPERATURE_TOLERANCE)
                    and (not luminosity or source_luminosity and close(source_luminosity, luminosity, LUMINOSITY_TOLERANCE))):
                found[name] = mass, half_width(item[f"mass_flame{suffix}_lower"], item[f"mass_flame{suffix}_upper"])
    return found


def half_width(lower, upper):
    lower, upper = number(lower), number(upper)
    return (upper - lower) / 2 if lower is not None and upper is not None else None


def preference(star):
    """Sources validated for this kind of star, most accurate first."""
    letter, subclass = spectral_letter(star["spectral_type"])
    labels = {label.removesuffix(" candidate") for label in spectral_labels(star)}
    evolved = labels & {"Giant"} or letter in {"G", "K"} and not labels and (star["luminosity_solar"] or 0) > 10
    # Ranges such as II-III carry no exact label but still reach the luminous classes.
    luminous = labels & LUMINOUS or not labels and re.search(r"(?<![IV])(?:I[ab]+|II|I)(?![IV])", star["spectral_type"] or "")
    tracks = ["tetzlaff-2011", "hohle-2010"]
    if letter == "O" or luminous:
        return (["hon-2021"] if letter in {"G", "K"} and not labels & {"Supergiant"} else []) + tracks
    if letter == "B":
        # GSP-Phot temperatures are unreliable for earlier B stars.
        return tracks + (["gaia-dr4-photometric", "zorec-2012", "david-2015"] if (subclass or 0) >= 5 else [])
    if letter == "A":
        # GSP-Spec masses run a third low for some A stars.
        return ["gaia-dr4-photometric", "david-2015", "zorec-2012"]
    if evolved and letter in {"F", "G", "K"}:
        # Photometric FLAME masses of giants average 22 percent above asteroseismic ones.
        return (["hon-2021"] if letter != "F" else []) + (["gaia-dr4-spectroscopic"] if (star["luminosity_solar"] or 0) <= GIANT_BRANCH_TIP_SOLAR else [])
    if letter in {"F", "G", "K"}:
        return ["casagrande-2011", "gaia-dr4-photometric", "gaia-dr4-spectroscopic"]
    return []


def select(star, names, tables):
    """(source, mass, uncertainty), or the reason why no mass is adopted."""
    if BINARY_SUBTYPES & set(star["subtypes"]):
        return "unresolved binary"
    order = preference(star)
    if not order:
        return "no validated source for this spectral class"
    found = published(star, names, tables)
    source = next((name for name in order if name in found), None)
    if source is None:
        return "no source passes its quality limits" if found else "not in any source"
    mass, uncertainty = found[source]
    # The seismic mass is measured; the model values must agree among themselves.
    others = [found[name][0] for name in order if name in found and name not in {source, "hon-2021"}]
    if source != "hon-2021" and any(abs(math.log(mass / other)) > DISAGREEMENT for other in others):
        return "sources disagree by over 35 percent"
    return source, mass, uncertainty
