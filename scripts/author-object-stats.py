"""Build shared object stats offline from frozen, exact-identity source records."""

import argparse
import csv
import hashlib
import json
import math
import re
from collections import defaultdict
from pathlib import Path

from catalog_sources.classification import contradicted, gcvs_contradicted, gcvs_labels, prune_subtypes, spectral_labels

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "catalog-work/object-stats"
OUTPUT = ROOT / "src/data/object-stats.json"
# Planets of accepted papers that the archive does not list yet; author-nearby-planets.py builds their records.
REVIEWED_PLANETS = ROOT / "catalog-work/nearby-planets/reviewed-planets.json"
STELLAR = {"star", "white_dwarf", "brown_dwarf", "sub_brown_dwarf", "pulsar", "neutron_star", "black_hole"}
# Physical and variability classes only: omit wavelength detections, proper
# motion, catalog membership and the generic object types already on the card.
LABELS = {
    "WR*": "Wolf–Rayet", "Be*": "Be star", "Ae*": "Herbig Ae/Be", "HB*": "Horizontal-branch",
    "RG*": "Red giant", "sg*": "Evolved supergiant", "s*r": "Red supergiant", "s*y": "Yellow supergiant",
    "s*b": "Blue supergiant", "AB*": "Asymptotic giant branch", "C*": "Carbon star", "S*": "S-type star",
    "BS*": "Blue straggler", "pMS*": "Pre-main-sequence", "TT*": "T Tauri", "Y*O": "Young stellar object",
    "Em*": "Emission-line star", "Pe*": "Chemically peculiar", "LM*": "Low-mass star",
    "SB*": "Spectroscopic binary", "EB*": "Eclipsing binary", "El*": "Ellipsoidal variable",
    "Sy*": "Symbiotic star", "CV*": "Cataclysmic variable", "No*": "Nova", "XB*": "X-ray binary",
    "LXB": "Low-mass X-ray binary", "HXB": "High-mass X-ray binary", "Pu*": "Pulsating variable",
    "V*": "Variable star", "Ir*": "Irregular variable", "Er*": "Eruptive variable",
    "Ro*": "Rotating variable", "a2*": "Alpha² CVn variable", "BY*": "BY Draconis variable",
    "RS*": "RS CVn variable", "dS*": "Delta Scuti variable", "RR*": "RR Lyrae variable",
    "Ce*": "Cepheid variable", "cC*": "Classical Cepheid", "CWB": "Type II Cepheid",
    "WV*": "Type II Cepheid", "bC*": "Beta Cephei variable", "gD*": "Gamma Doradus variable",
    "LP*": "Long-period variable", "Mi*": "Mira variable", "sr*": "Semiregular variable",
    "RV*": "RV Tauri variable", "Fl*": "Flare star", "FU*": "FU Orionis variable",
    "RC*": "R Coronae Borealis variable", "N*": "Neutron star", "Psr": "Pulsar",
    "Or*": "Orion variable", "HS*": "Hot subdwarf",
}
# SIMBAD candidate codes that do not follow the usual "X?" -> "X*" pattern.
CANDIDATES = {
    "s?r": "s*r", "s?y": "s*y", "s?b": "s*b", "RB?": "RG*", "S*?": "S*", "C*?": "C*", "V*?": "V*",
    "N*?": "N*", "Y*?": "Y*O", "LX?": "LXB", "HX?": "HXB",
}


# SIMBAD's types often describe a compact object's visible companion, or misfile an X-ray
# transient, so pulsars keep only system classes and reviewed curated rows state theirs.
COMPACT_SYSTEM_SUBTYPES = {"Eclipsing binary", "Spectroscopic binary", "X-ray binary", "Low-mass X-ray binary", "High-mass X-ray binary"}


def key(value):
    return re.sub(r"\s+", "", re.sub(r"^(?:NAME|V\*|\*\*|\*)\s+", "", value)).casefold()


GREEK = {"khi": "chi"}


def gcvs_key(name):
    """GCVS and SIMBAD spell variable names differently: V0399 Car / V399 Car, omi 1 Ori / omi01 Ori, khi Cyg / chi Cyg, pi. PsA.
    Case stays: R Dor is a variable, r Dor a Bayer letter."""
    name = re.sub(r"^V0+(?=\d)", "V", name.replace(".", ""))
    match = re.match(r"^([A-Za-z]+) ?0*(\d+) (\w+)$", name) or re.match(r"^([A-Za-z]+)()() ?(\w+)$", name)
    if match and len(match.groups()) == 3:
        return f"{GREEK.get(match[1], match[1])}{match[2]} {match[3]}"
    letter, rest = name.split(" ", 1) if " " in name else (name, "")
    return f"{GREEK.get(letter, letter)} {rest}".strip()


# Cepheids vary by tenths of a magnitude over days; GCVS lists every known one brighter than V 8.
CEPHEIDS = {"Cepheid variable", "Classical Cepheid", "Type II Cepheid"}
GCVS_COMPLETE_V = 8


def unconfirmed_cepheid(label, row, variable):
    """A SIMBAD Cepheid class on a star bright enough that GCVS would list it as one, but does not."""
    if label.removesuffix(" candidate") not in CEPHEIDS or variable or not row.get("absolute_mag") or not row.get("x_pc"):
        return False
    distance = math.hypot(*(float(row[axis]) for axis in ("x_pc", "y_pc", "z_pc")))
    return distance > 0 and float(row["absolute_mag"]) + 5 * math.log10(distance / 10) <= GCVS_COMPLETE_V


def csv_rows(path):
    with path.open(newline="") as handle:
        return list(csv.DictReader(handle))


def build():
    manifest = json.loads((WORK / "source-manifest.json").read_text())
    for name, expected in manifest["checksumsSha256"].items():
        if hashlib.sha256((WORK / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"Source checksum mismatch: {name}")
    identities = json.loads((ROOT / "src/data/object-designations.json").read_text())["objects"]
    inventory = {}
    for path in [ROOT / "src/data/stars.csv", *sorted((ROOT / "src/data/catalogs").glob("*/stars.csv"))]:
        for row in csv_rows(path):
            inventory.setdefault(row["id"], row)
    # Retired bright rows remain only where their ID is still a reviewed component identity.
    for row in csv_rows(ROOT / "catalog-work/bright-stars/retired-catalog/stars.csv"):
        if row["id"] in identities:
            inventory.setdefault(row["id"], row)
    for path in sorted((ROOT / "src/data/overlays").glob("*/objects.json")):
        for row in json.loads(path.read_text())["objects"]:
            inventory.setdefault(row["id"], row)
    types = defaultdict(set)
    for source in csv_rows(WORK / "simbad.csv"):
        types[key(source["main_id"])].update([source["otype"], source["subtype"]])
    aliases = defaultdict(set)
    for identifier, entry in identities.items():
        main = entry.get("simbadId")
        if main and inventory[identifier]["type"] in STELLAR:
            for alias in [entry["name"], main, *entry["designations"]]:
                aliases[key(alias)].add(key(main))
    hosts = defaultdict(set)
    host_matches = defaultdict(list)
    withheld_hosts = set()
    unmatched = []
    for host in [*csv_rows(WORK / "planet-hosts.csv"), *json.loads(REVIEWED_PLANETS.read_text())["planets"]]:
        matches = set()
        for field in ["hostname", "gaia_dr3_id", "gaia_dr2_id", "hd_name", "hip_name", "tic_id"]:
            candidates = aliases.get(key(host[field]), set()) if host.get(field) else set()
            if len(candidates) == 1:
                matches.update(candidates)
        if len(matches) != 1:
            withheld_hosts.update(matches)
            unmatched.append(host["hostname"])
            continue
        main = next(iter(matches))
        # Circumbinary planets cannot be assigned to either individual star.
        if host.get("cb_flag") == "1":
            withheld_hosts.add(main)
            continue
        hosts[main].add(host["pl_name"])
        host_matches[main].append(host["hostname"])
    gcvs = {gcvs_key(row["name"]): (row["name"], row["type"]) for row in csv_rows(WORK / "gcvs.csv")}
    compact_subtypes = {row["id"]: row["subtypes"] for row in json.loads((ROOT / "catalog-work/compact-remnants/curated.json").read_text())
                        if "subtypes" in row}
    # Labels that rest on an orbit a companion review rejected (Wasat).
    rejected = {identifier: labels for item in json.loads((ROOT / "catalog-work/star-systems/reviewed-companion-withdrawals.json").read_text())["objects"]
                for identifier, labels in item.get("rejectedLabels", {}).items()}
    objects = {}
    for identifier, row in sorted(inventory.items()):
        main = identities[identifier].get("simbadId")
        codes = sorted(types.get(key(main), set())) if main else []
        labels = [LABELS[code] for code in codes if code in LABELS]
        # Candidate classes stay explicitly tentative.
        candidates = (CANDIDATES.get(code, code[:-1] + "*") for code in codes if code.endswith("?"))
        labels.extend(LABELS[code] + " candidate" for code in candidates if code in LABELS)
        # GCVS names are exact (case matters: R Dor is a variable, r Dor a Bayer letter); one entry per object.
        entry = identities.get(identifier, {})
        # Designations are stored without SIMBAD's "V* " and "* " prefixes; the SIMBAD identifier keeps them.
        names = {gcvs_key(re.sub(r"^(?:V\*|\*) ", "", " ".join(name.split()))) for name in [entry.get("simbadId") or "", *entry.get("designations", [])] if name}
        variable = sorted(gcvs[name] for name in names if name in gcvs)
        variable = variable[0] if len(variable) == 1 and row["type"] in STELLAR else None
        variability, constant = gcvs_labels(variable[1]) if variable else ([], False)
        labels = [label for label in labels if label not in rejected.get(identifier, ()) and not contradicted(label, row, main or "") and not gcvs_contradicted(label, variability, constant)
                  and not unconfirmed_cepheid(label, row, variable)]
        labels.extend(label for label in variability if not contradicted(label, row))
        labels.extend(spectral_labels(row))
        labels = prune_subtypes(list(dict.fromkeys(labels)))
        if identifier in compact_subtypes:
            labels = compact_subtypes[identifier]
        elif row["type"] == "pulsar":
            labels = [label for label in labels if label in COMPACT_SYSTEM_SUBTYPES]
        elif row["type"] == "neutron_star":
            labels = [label for label in labels if label.removesuffix(" candidate") != "Neutron star"]
        if "Wolf–Rayet" in labels:
            labels.remove("Wolf–Rayet")
            labels.insert(0, "Wolf–Rayet")
        counts = hosts.get(key(main), set()) if main else set()
        known = len(counts) if counts else None
        if identifier == "sun":
            known = 8
        elif main and key(main) in withheld_hosts:
            known = None
        elif not counts and main and row["type"] in STELLAR and key(main) in types:
            known = 0
        objects[identifier] = {"subtypes": labels, "known_planets": known,
                               "simbadId": main, "sourceTypes": codes, **({"gcvs": f"{variable[0]}: {variable[1]}"} if variable else {}),
                               "planetHosts": sorted(set(host_matches.get(key(main), []))) if main else []}
    return {"schemaVersion": 1, "retrieved": manifest["retrieved"],
            "policy": "Exact reviewed SIMBAD identities and unique exact NASA host identifiers. SIMBAD classes contradicted by the record's own object type, single-star spectrum or luminosity are withheld from subtypes; sourceTypes keeps every SIMBAD code. GCVS 5.1 types of the exact GCVS name add variability classes; a SIMBAD pulsation class is withheld when GCVS lists the star as constant or gives it another pulsation class. Count distinct confirmed pscomppars planet rows per host, plus reviewed planets of accepted papers that the archive does not list yet, never system sy_pnum on stellar companions; circumbinary counts withheld. Zero means no confirmed host match in this archive snapshot, not absence of planets. Unresolved identities remain null. Apparent Johnson V is generated per row from reviewed absolute V and adopted distance; no blended flux substitution. Sun: eight planets and apparent V -26.74 (NASA Sun fact sheet).",
            "sources": manifest["sources"], "sourceChecksumsSha256": manifest["checksumsSha256"],
            "unmatchedArchiveHosts": sorted(set(unmatched)), "objects": objects}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    payload = build()
    content = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    if args.check:
        if OUTPUT.read_text() != content:
            raise SystemExit("Object stats differ; regenerate after reviewing inputs.")
    else:
        OUTPUT.write_text(content)
    objects = payload["objects"]
    print(f"{len(objects)} objects; {sum(bool(row['subtypes']) for row in objects.values())} classified; "
          f"{sum(row['known_planets'] is not None for row in objects.values())} with planet-count coverage; "
          f"{sum(bool(row['known_planets']) for row in objects.values())} planet hosts")
