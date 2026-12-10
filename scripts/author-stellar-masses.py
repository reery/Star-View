"""Separate masses read from stellar-evolution models from measured masses, and fill missing ones.

Every shipped stellar mass is traced to the observation that recorded the same
value, then classified by the reviewed sources in
catalog-work/stellar-masses/mass-methods.json. Model masses are written to
src/data/mass-models.json; catalog generation moves them from mass_solar to
stellar_observations.mass_model, so source rows keep their original values.

A mass whose source is unknown, or classified both ways, stops the script: a
model value must never ship as a measurement by accident.

Single stars without a mass, and giants with only a model mass, then take the
best published value that passes the rules in catalog_sources/mass_candidates.py.
Asteroseismic values count as measured; the model mass they replace stays in
the entry as `superseded`.

Run with --check to compare the checked-in files without writing them.
"""

import argparse
import csv
import json
import math
import re
from collections import Counter
from pathlib import Path

from catalog_sources import mass_candidates

ROOT = Path(__file__).resolve().parents[1]
FROZEN = ROOT / "catalog-work/stellar-masses"
METHODS = FROZEN / "mass-methods.json"
AUDIT = FROZEN / "selection-audit.json"
OUTPUT = ROOT / "src/data/mass-models.json"
SOURCES_OUTPUT = ROOT / "src/data/mass-model-sources.json"
CATALOGS = [ROOT / "src/data/stars.csv", *sorted((ROOT / "src/data/catalogs").glob("*/stars.csv"))]
COMPANIONS = ROOT / "src/data/stellar-companions.json"
COMPANION_AUDIT = ROOT / "catalog-work/star-systems/catalog-companions-audit.json"
COMPANION_REVIEWS = ROOT / "catalog-work/star-systems/reviewed-companion-literature.json"
SYSTEM_IDENTITIES = ROOT / "src/data/stellar-system-identities.json"
DESIGNATIONS = ROOT / "src/data/object-designations.json"
OBJECT_STATS = ROOT / "src/data/object-stats.json"
OBSERVATIONS = ROOT / "src/data/stellar-observations.json"
RETIREMENTS = ROOT / "catalog-work/reviewed-data-retirements.json"
# Exact-Hipparcos model tables whose values older rows adopted without recording a per-field source.
TABLES = {"1999A&A...352..555A": [("catalog-work/bright-stars/fundamental.csv", "hip", "mass_solar"),
                                  ("catalog-work/landmark-stars/fundamental.csv", "HIP", "Mass"),
                                  ("catalog-work/shared-enrichment/literature/fundamental.csv", "HIP", "Mass")],
          "2010AN....331..349H": [("catalog-work/bright-stars/massive.csv", "hip", "mass_solar")]}
NOT_ADOPTED = re.compile(r"withheld|supersed|previous|replaced|alternative|unknown|inherited", re.I)
MASS_TYPES = {"star", "brown_dwarf", "sub_brown_dwarf"}


def rows(path):
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle))


def same(first, second):
    return abs(first - second) <= 6e-4 * max(abs(second), .01)


def numeric(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def observations(node):
    """(value, status, reference) of each adopted mass below a provenance node; withheld and superseded branches are skipped."""
    if isinstance(node, list):
        for item in node:
            yield from observations(item)
    if not isinstance(node, dict):
        return
    candidates = [node] if node.get("field") == "mass_solar" else []
    if isinstance(node.get("mass_solar"), dict):
        candidates.append(node["mass_solar"])
    for item in candidates:
        status = str(item.get("status") or "")
        references = item.get("sourceRefs") or [item.get("reference") or item.get("source") or item.get("source_id") or ""]
        if not NOT_ADOPTED.search(status) and not str(references[0]).startswith(("shared-object:", "shared:")):
            yield numeric(item.get("value")), status, str(references[0])
    if isinstance(node.get("mass_source"), dict):
        yield numeric(node.get("mass_solar")), "measured", node["mass_source"].get("label", "")
    for key, value in node.items():
        # A later review of other fields keeps the earlier one, whose mass may still be the adopted value.
        if key == "previousReview" or key != "mass_solar" and not NOT_ADOPTED.search(key):
            yield from observations(value)


def shipped_records():
    """Adopted mass of every object, its record and the pooled IDs; component records replace catalog rows."""
    masses, identifiers = {}, {}
    for star in json.loads(COMPANIONS.read_text())["stars"]:
        identifiers[star["id"]] = star
        if star.get("mass_solar") is not None and star["type"] in MASS_TYPES:
            masses[star["id"]] = float(star["mass_solar"])
    # Other catalog IDs of a component ship its record, not their own row.
    aliases = {alias for system in json.loads(SYSTEM_IDENTITIES.read_text())["systems"] for component in system["components"]
               if component["starId"] in identifiers for alias in component.get("alternateStarIds", [])}
    pooled = identifiers.keys() | aliases
    for path in CATALOGS:
        for row in rows(path):
            if row["id"] in identifiers or row["id"] in aliases:
                continue
            identifiers[row["id"]] = row
            if row["type"] in MASS_TYPES and (mass := numeric(row["mass_solar"])) is not None:
                masses[row["id"]] = mass
    return masses, identifiers, pooled


def evidence_index():
    index = {}

    def add(identifier, node):
        index.setdefault(identifier, []).extend(observations(node))

    for path in sorted((ROOT / "src/data/catalogs").glob("*/provenance.json")):
        entries = json.loads(path.read_text()).get("objects", [])
        for identifier, node in entries.items() if isinstance(entries, dict) else ((item["id"], item) for item in entries):
            add(identifier, node)
    for identifier, node in json.loads(COMPANION_AUDIT.read_text())["componentRecords"].items():
        add(identifier, node)
    for identifier, node in json.loads(COMPANION_REVIEWS.read_text())["objects"].items():
        add(identifier, node)
    return index


def identity_groups():
    """Star View IDs of the same star, by exact Hipparcos or Gaia DR3 identifier, and each ID's only Hipparcos number."""
    groups, hipparcos = {}, {}
    for identifier, entry in json.loads(DESIGNATIONS.read_text())["objects"].items():
        names = {name for name in entry.get("designations", []) if re.fullmatch(r"HIP \d+|Gaia DR3 \d+", name)}
        for name in names:
            groups.setdefault(name, set()).add(identifier)
        numbers = {name[4:] for name in names if name.startswith("HIP ")}
        if len(numbers) == 1:
            hipparcos[identifier] = numbers.pop()
    related = {}
    for members in groups.values():
        for identifier in members:
            related.setdefault(identifier, set()).update(members)
    return related, hipparcos


def classify(identifier, mass, evidence, methods, matches):
    """Model source key, None for a measured mass, or an explanation of why neither is certain."""
    review = methods["reviewed"].get(identifier)
    if review:
        return review.get("source"), None
    models, measured, unknown = set(), set(), set()
    for value, status, reference in evidence:
        # Some provenance names the source of the adopted row value without repeating the number.
        if value is not None and not same(value, mass):
            continue
        # Nearest-100 references append the source row after the bibcode.
        key = matches.get(reference) or next((key for match, key in matches.items() if reference.startswith(f"{match}:")), None)
        if key:
            models.add(key)
        elif status in methods["measuredStatuses"] or any(reference.startswith(item) for item in methods["measuredReferences"]):
            measured.add(reference)
        elif status or reference:
            unknown.add(f"{status} {reference}".strip())
    if models and not measured and len(models) == 1:
        return models.pop(), None
    if measured and not models:
        return None, None
    return None, f"models {sorted(models)}, measured {sorted(measured)}, unknown {sorted(unknown)}"


def new_masses(masses, records, pooled, models, related):
    """Published masses for single stars: {id: (source, mass, uncertainty)}, with the count of each reason for leaving a star out."""
    tables = mass_candidates.load(FROZEN)
    designations = json.loads(DESIGNATIONS.read_text())["objects"]
    stats = json.loads(OBJECT_STATS.read_text())["objects"]
    reviewed = {identifier for identifier, entry in json.loads(OBSERVATIONS.read_text())["objects"].items()
                if {"mass_model", "mass_range"} & entry["observations"].keys()}
    retired = {}
    for entry in json.loads(RETIREMENTS.read_text())["retirements"]:
        if entry["field"] == "mass_solar" and (value := numeric(entry["expectedPrevious"])):
            retired.setdefault(entry["id"], []).append(value)
    adopted, reasons = {}, {}
    for identifier, record in sorted(records.items()):
        if record["type"] != "star" or identifier in pooled or identifier in reviewed or identifier in masses and identifier not in models:
            continue
        names = set(designations.get(identifier, {}).get("designations", []))
        star = {"distance_pc": math.hypot(*(float(record[axis]) for axis in ("x_pc", "y_pc", "z_pc"))),
                "spectral_type": record.get("spectral_type") or "", "type": "star", "subtypes": stats.get(identifier, {}).get("subtypes", []),
                **{field: numeric(record.get(field)) for field in ("temperature_k", "luminosity_solar")}}
        # Reviewed masses of the same star under another ID, or in a system, are never bypassed.
        if any(other in pooled or other in masses and other not in models for other in related.get(identifier, ())):
            result = "same star has a reviewed mass or belongs to a system"
        else:
            result = mass_candidates.select(star, names, tables)
        if isinstance(result, tuple) and identifier in models and result[0] != "hon-2021":
            continue
        if isinstance(result, tuple) and any(same(value, result[1]) for value in retired.get(identifier, [])):
            result = "value was retired by a review"
        if isinstance(result, tuple):
            adopted[identifier] = result
        elif identifier not in models:
            reasons[identifier] = result
    return adopted, reasons


def build():
    methods = json.loads(METHODS.read_text())
    sources = methods["modelSources"]
    matches = {match: key for key, source in sources.items() for match in source["matches"]}
    (masses, records, pooled), evidence = shipped_records(), evidence_index()
    related, hipparcos = identity_groups()
    tables = [(reference, {(row[key], numeric(row[column])) for path, key, column in paths for row in rows(ROOT / path)})
              for reference, paths in TABLES.items()]
    models, problems = {}, []
    for identifier, mass in sorted(masses.items()):
        own = evidence.get(identifier, [])
        source, problem = classify(identifier, mass, own, methods, matches)
        if problem:
            # Another record of the same star, or the exact Hipparcos row of a model table, with the same value.
            wider = [item for other in sorted(related.get(identifier, ())) for item in evidence.get(other, []) if item[0] is not None]
            hip = hipparcos.get(identifier)
            wider += [(value, "model-derived", reference) for reference, values in tables for number, value in values if number == hip and value is not None]
            source, problem = classify(identifier, mass, [*own, *wider], methods, matches)
        if problem:
            problems.append(f"{identifier} ({mass:g}): {problem}")
        elif source:
            models[identifier] = {"value_solar": mass, "source": source}
    unused = methods["reviewed"].keys() - masses.keys()
    if unused:
        problems.append(f"reviewed objects without a shipped mass: {sorted(unused)}")
    if problems:
        raise SystemExit(f"{len(problems)} masses have no certain method; review them in {METHODS.relative_to(ROOT)}:\n" + "\n".join(problems))
    adopted, reasons = new_masses(masses, records, pooled, models, related)
    measured = {}
    for identifier, (source, mass, uncertainty) in adopted.items():
        entry = {"value_solar": float(f"{mass:.3g}"), "source": source}
        if source == "hon-2021":
            measured[identifier] = {**entry, "error_solar": float(f"{uncertainty:.2g}"), **({"superseded": models.pop(identifier)} if identifier in models else {})}
        else:
            models[identifier] = {**entry, "fills_blank": True}
    models = dict(sorted(models.items()))
    used = {entry["source"] for entry in models.values()}
    shared = {key: {name: source[name] for name in ("reference", "source_url", "scope")} for key, source in sources.items() if key in used}
    dump = lambda data: json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    audit = {"adopted": dict(sorted(Counter(source for source, _, _ in adopted.values()).items())),
             "replacedModelMasses": sum("superseded" in entry for entry in measured.values()),
             "withheld": dict(sorted(Counter(reasons.values()).items())),
             "disagreements": sorted(identifier for identifier, reason in reasons.items() if reason.startswith("sources disagree"))}
    return {OUTPUT: dump({"schemaVersion": 2, "policy": methods["policy"], "measuredSources": methods["measuredSources"], "measured": measured, "objects": models}),
            SOURCES_OUTPUT: dump(shared), AUDIT: dump(audit)}, audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    outputs, audit = build()
    for path, text in outputs.items():
        if args.check:
            if not path.exists() or path.read_text() != text:
                raise SystemExit(f"{path.relative_to(ROOT)} is stale. Run python3 scripts/author-stellar-masses.py.")
        else:
            path.write_text(text)
    if not args.check:
        print(f"{len(json.loads(outputs[OUTPUT])['objects'])} model masses; {json.dumps(audit['adopted'])} new, replacing {audit['replacedModelMasses']} model masses; withheld {json.dumps(audit['withheld'])}")


if __name__ == "__main__":
    main()
