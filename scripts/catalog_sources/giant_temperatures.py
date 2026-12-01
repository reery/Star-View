"""Temperatures for evolved components (luminosity class I-IV) that no individual measurement covers.

Measured: the spectroscopic temperature of the unresolved combined star, adopted only for the component
that dominates its light. Otherwise modelled: the median spectroscopic temperature of single stars with
the same MK class, shipped greyed. O and B classes are never modelled from their class.
"""
import collections
import csv
import re
from statistics import median

from .enrichment import GAIA_REPUBLICATIONS, sequence_temperature

FILES = {name: f"catalog-work/star-systems/giant-temperatures-{name}-20261120" for name in ("combined-simbad", "combined-atmospheres", "class-reference")}
SOURCE_URL = "https://simbad.idia.ac.za/simbad/sim-tap/sync"
EVOLVED = re.compile(r"([OBAFGKM])\s?(\d(?:\.\d+)?)?\s*(?:/[\dOBAFGKM.]*)?\s*(Ia\+?|Iab|Ib|II-III|II|III-IV|III|IV-V|IV|I)(?![IV])")
REFERENCE = re.compile(r"([AFGKM]\d(?:\.\d+)?) ?(Ia|Iab|Ib|I|IIa|IIb|II-III|II|IIIa|IIIb|III-IV|III|IVa|IVb|IV-V|IV)")
# Systems whose B, C... members can be separate visual stars; elsewhere the whole system is one unresolved object.
VISUAL_SOURCES = {"catalog-companions-msc", "catalog-companions-orb6", "cns5-2023"}
ORDER = "OBAFGKM"


def group(luminosity_class):
    if luminosity_class.startswith("III"):
        return "III"
    if luminosity_class.startswith("II"):
        return "II"
    return "IV" if luminosity_class.startswith("IV") else "I"


def read_csv(path):
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def calibration(rows):
    """Median of the per-star medians per class; a bin qualifies with 10 stars and a 16-84% half-width within 10%."""
    bins = collections.defaultdict(list)
    for row in rows:
        if match := REFERENCE.fullmatch(row["sp_type"]):
            bins[(match[1], group(match[2]))].append(float(row["teff_median"]))
    table = {}
    for key, values in bins.items():
        values.sort()
        quantile = lambda p: values[min(len(values) - 1, int(p * len(values)))]
        teff = round(median(values))
        table[key] = {"teff": teff, "stars": len(values), "p16": round(quantile(.16)), "p84": round(quantile(.84)),
                      "qualifies": len(values) >= 10 and (quantile(.84) - quantile(.16)) / 2 / teff <= 0.10}
    return table


def class_temperature(table, spectral_type):
    """The class median, or an interpolation between qualifying neighbours at most one subtype apart."""
    match = EVOLVED.match(spectral_type.replace(" ", ""))
    if not match or match[1] in "OB" or not match[2]:
        return None
    letter, subtype, stage = match[1], float(match[2]), group(match[3])
    key = (f"{letter}{subtype:g}", stage)
    if key in table:
        entry = table[key]
        return {**entry, "class": "".join(key), "method": "class median"} if entry["qualifies"] else None
    neighbours = sorted((float(k[0][1:]), k, v) for k, v in table.items() if k[1] == stage and k[0][0] == letter and v["qualifies"])
    lower = [n for n in neighbours if n[0] < subtype]
    upper = [n for n in neighbours if n[0] > subtype]
    if not lower or not upper or upper[0][0] - lower[-1][0] > 1:
        return None
    (low, low_key, low_entry), (high, high_key, high_entry) = lower[-1], upper[0]
    teff = round(low_entry["teff"] + (high_entry["teff"] - low_entry["teff"]) * (subtype - low) / (high - low))
    return {"teff": teff, "class": "".join(key), "method": "interpolated", "between": ["".join(low_key), "".join(high_key)],
            "stars": low_entry["stars"] + high_entry["stars"]}


def apply_giant_temperatures(root, systems, pool, catalog_sources, aliases, audit):
    paths = [root / f"{FILES[name]}.{suffix}" for name in FILES for suffix in ("csv", "adql")]
    identities = {row["query_id"]: row for row in read_csv(paths[0])}
    measurements = collections.defaultdict(list)
    for row in read_csv(paths[2]):
        if float(row["teff"] or 0) > 0 and row["bibcode"] not in GAIA_REPUBLICATIONS:
            measurements[row["oidref"]].append(row)
    table = calibration(read_csv(paths[4]))

    # HIP/HD identities of the catalog rows that each component's unresolved record came from.
    combined = collections.defaultdict(set)
    for source in catalog_sources:
        record = source["record"]
        if record["id"] in aliases:
            combined[aliases[record["id"]]].update(name for name in record["designations"] if re.fullmatch(r"(HIP|HD) \d+", name))
            if re.fullmatch(r"hip-\d+", record["id"]):
                combined[aliases[record["id"]]].add(f"HIP {record['id'][4:]}")

    adopted, review, modelled = {}, [], {}
    for system in systems:
        members = [component for component in system["components"] if component["starId"] in pool]
        for component in members:
            star = pool[component["starId"]]
            match = EVOLVED.match((star["spectral_type"] or "").strip())
            if star["temperature_k"] is not None or star["type"] != "star" or not match:
                continue
            visual = system.get("sourceRef") in VISUAL_SOURCES
            siblings = [other for other in members if other is not component]
            own = bool(combined[star["id"]])
            names = combined[star["id"]] or (set() if visual else set().union(*(combined[other["starId"]] for other in siblings)))
            objects = {identities[name]["oid"] for name in names if name in identities}
            evidence = measured(star, component, system, siblings, pool, names, objects, identities, measurements, table, match, visual, own)
            if evidence and evidence.pop("review"):
                review.append(evidence)
            elif evidence:
                star["temperature_k"] = evidence["temperature_k"]
                star["notes"] += (f" Temperature: median spectroscopic measurement of the unresolved {evidence['simbadId']} "
                                  f"({len(evidence['measurements'])} SIMBAD mesFe_H {'value' if len(evidence['measurements']) == 1 else 'values'}), adopted because this component dominates its light ({evidence['rule']}).")
                adopted[star["id"]] = evidence
    reviewed_ids = {entry["id"] for entry in review}
    for star in pool.values():
        if star["temperature_k"] is not None or star["type"] != "star" or star["id"] in reviewed_ids:
            continue
        reference = class_temperature(table, star["spectral_type"] or "")
        if not reference:
            continue
        if reference["method"] == "class median":
            scope = (f"Median spectroscopic temperature of {reference['stars']:,} single SIMBAD stars classified {reference['class']} "
                     f"(16–84%: {reference['p16']:,}–{reference['p84']:,} K), not a measurement of this star.")
        else:
            scope = (f"Interpolated between the median spectroscopic temperatures of single SIMBAD stars classified "
                     f"{reference['between'][0]} and {reference['between'][1]}, not a measurement of this star.")
        star["temperature_k"] = reference["teff"]
        observations = star.setdefault("stellar_observations", {})
        observations.setdefault("modelled_values", {})["temperature_k"] = {
            "status": "model-derived", "reference": "Star View class calibration from SIMBAD mesFe_H (2026-11-20)",
            "source_url": SOURCE_URL, "scope": scope}
        modelled[star["id"]] = reference
    audit["giantTemperatures"] = {
        "policy": "Evolved components without a temperature. A spectroscopic temperature of the unresolved combined star is adopted for the component that dominates its light: Δm ≥ 2 to every unresolved sibling, the primary carrying the single combined spectrum, or a cool F-M giant with a companion at least two classes hotter. A disagreement with the class calibration over 10% or a measurement spread over 10% goes to review instead. Otherwise the class calibration is shipped as a modelled value; O and B classes are not modelled.",
        "adopted": adopted, "reviewQueue": review, "modelled": modelled}
    return paths


def measured(star, component, system, siblings, pool, names, objects, identities, measurements, table, match, visual, own):
    if len(objects) != 1:
        return None
    oid = objects.pop()
    simbad = next(identities[name] for name in sorted(names) if name in identities)
    letter, subtype = match[1], float(match[2]) if match[2] else 5.0
    expected = sequence_temperature(letter, subtype)
    # A white-dwarf or hot-companion temperature of the same object is another star's.
    rows = [row for row in measurements[oid] if expected is None or abs(float(row["teff"]) - expected) <= 0.25 * expected]
    if not rows:
        return None
    values = [float(row["teff"]) for row in rows]
    teff = median(values)
    label = component["label"]
    group_members = [pool[other["starId"]] for other in siblings
                     if not visual or other["label"][:1] == label[:1]]
    combined_spectrum = simbad["sp_type"] or ""
    magnitude = star["apparent_mag"]
    dm = (min(other["apparent_mag"] - magnitude for other in group_members)
          if magnitude is not None and group_members and all(other["apparent_mag"] is not None for other in group_members) else None)
    spectra = [other["spectral_type"].strip() for other in group_members if other["spectral_type"]]
    hotter = bool(spectra) and all(spectrum[:1] in ORDER + "D" for spectrum in spectra) and all(
        ORDER.index(spectrum[0]) + 2 <= ORDER.index(letter) for spectrum in spectra if spectrum[:1] in ORDER)
    composite = re.search(r"\+\s*[OBAFGKMDW]", combined_spectrum)
    # The combined composite itself can show the hot companion when MSC puts it in another branch (V1334 Cyg: F1II+B7.0V,
    # B7V is B). That evidence only adds a clean measurement; a flagged one leaves the component as it was.
    first, *others = [part.strip() for part in re.split(r"\++(?=\s*(?:[OBAFGKMLTY]|D[A-Z]|W[CN]))", combined_spectrum)]
    parts_only = not hotter and bool(composite and others and first[:1] == letter) and all(
        part[:1] == "D" or part[:1] in ORDER and ORDER.index(part[0]) + 2 <= ORDER.index(letter) for part in others)
    hotter = hotter or parts_only
    if dm is not None:
        rule = "Δm ≥ 2 to every unresolved sibling" if dm >= 2 else None
    elif not composite and re.sub(r"\s", "", star["spectral_type"]) == re.sub(r"\s", "", combined_spectrum) and own:
        rule = "the primary carries the single combined spectrum"
    elif composite and hotter and letter in "FGKM":
        rule = "cool giant with a companion at least two classes hotter"
    else:
        rule = None
    if rule is None:
        return None
    reference = class_temperature(table, star["spectral_type"])
    spread = len(values) > 1 and max(values) - min(values) > 0.10 * teff
    if reference:
        disagrees = abs(teff - reference["teff"]) > 0.10 * reference["teff"]
    else:
        disagrees = expected is not None and abs(teff - expected) > 0.15 * expected
    if parts_only and rule.startswith("cool giant") and (spread or disagrees):
        return None
    return {"id": star["id"], "name": star["name"], "spectralType": star["spectral_type"], "system": system["id"],
            "simbadId": simbad["main_id"], "combinedSpectralType": combined_spectrum, "rule": rule, "deltaMagnitude": dm,
            "temperature_k": round(teff), "classCalibration": reference and reference["teff"],
            "measurements": [{"teff": float(row["teff"]), "bibcode": row["bibcode"]} for row in rows],
            "review": spread or disagrees}
