"""Subtype labels of a split catalog row, carried to the components they describe.

A component takes luminosity classes from its own spectrum only. The row's other labels go to:
- pair labels (spectroscopic, eclipsing, ellipsoidal, RS CVn): both stars of the innermost pair with evidence
  for the label; without such a pair, the catalogued star alone, listed for review;
- spectral-range classes (Beta Cephei, Delta Scuti, Be star...): the one component whose own spectrum fits;
- general classes (variable, pulsating, eruptive...): the component that dominates the row's light.
Anything ambiguous stays in the retained source record and the review queue.
"""
import collections
import json
import math
import re

from .classification import contradicted, prune_subtypes, spectral_labels
from .spectroscopic_binaries import best_orbit, sb9_orbits

ORBITS = "src/data/stellar-orbits.json"
PAIR = {"Spectroscopic binary", "Eclipsing binary", "Ellipsoidal variable", "RS CVn variable"}
INTERACTING = {"Cataclysmic variable", "X-ray binary", "Low-mass X-ray binary", "High-mass X-ray binary", "Symbiotic star", "Nova"}
OWN_SPECTRUM = {"Main-sequence", "Giant", "Subgiant", "Bright giant", "Supergiant", "Subdwarf", "L-type", "T-type", "Y-type", "Wolf–Rayet"}
EVOLVED_CLASSES = {"Giant", "Bright giant", "Supergiant", "Subgiant"}
DWARF_CLASSES = {"Main-sequence", "Subdwarf"}
# Spectral letters, and the evolutionary stage where the class defines one.
FIT = {
    "Beta Cephei variable": ("OB", None), "Delta Scuti variable": ("AF", None), "Gamma Doradus variable": ("AF", None),
    "RR Lyrae variable": ("AF", None), "Alpha² CVn variable": ("BAF", None), "Chemically peculiar": ("BAF", None),
    "Be star": ("OBA", None), "Herbig Ae/Be": ("BAF", None), "Hot subdwarf": ("OB", None),
    "BY Draconis variable": ("GKM", "dwarf"), "Flare star": ("KM", "dwarf"), "Low-mass star": ("KM", "dwarf"),
    "Red giant": ("GKM", "evolved"), "Asymptotic giant branch": ("KMSC", "evolved"), "Long-period variable": ("KMSC", "evolved"),
    "Mira variable": ("KMSC", "evolved"), "Semiregular variable": ("GKMSC", "evolved"), "Classical Cepheid": ("FGK", "evolved"),
    "Cepheid variable": ("FGK", "evolved"), "Type II Cepheid": ("FGK", "evolved"), "RV Tauri variable": ("FGK", "evolved"),
    "Red supergiant": ("KM", "supergiant"), "Yellow supergiant": ("FG", "supergiant"), "Blue supergiant": ("OBA", "supergiant"),
    "Evolved supergiant": ("OBAFGKM", "supergiant"),
}
DOMINANCE_MAG = 2.0
# (source row, label): the one component a publication gives it to, and that evidence.
REVIEWED = {
    ("cns5-0396", "Eclipsing binary"): ("orb6-01350-2955-a-b-b", "HD 9770 B is itself the 0.48 d eclipsing binary BB Scl: 1997A&A...320..586C, arXiv:astro-ph/9902329"),
}


def base(label):
    return label.removesuffix(" candidate")


def has(star, label):
    return label in star["subtypes"] or base(label) in star["subtypes"]


def letter(star):
    match = re.match(r"\s*(?:esd|usd|sd|d)?([OBAFGKMSC])", star.get("spectral_type") or "")
    return match[1] if match else None


def fits(label, star):
    """True when the component's own spectrum fits the class, False when it rules the class out,
    None when it cannot tell (no spectrum, or the right letter without the required stage: X Oph A, M0-8e)."""
    if star["type"] != "star" or contradicted(label, star):
        return False
    letters, stage = FIT[base(label)]
    if letter(star) is None:
        return None
    if letter(star) not in letters:
        return False
    own = {base(own_label) for own_label in spectral_labels(star)}
    if stage == "dwarf":
        faint = (star.get("absolute_mag") or 0) > 5 or (star.get("luminosity_solar") or 1) < 0.1
        return False if own & EVOLVED_CLASSES else True if own & DWARF_CLASSES or faint else None
    if stage == "evolved":
        return True if own & EVOLVED_CLASSES else False if own else None
    if stage == "supergiant":
        return True if "Supergiant" in own else False if own else None
    return True


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def separation_arcsec(subsystem):
    value = number(subsystem[7])
    return None if value is None else value / 1000 if subsystem[8] == "m" else value if subsystem[8] == '"' else None


def unplaced_labels(pool, queue):
    """Labels of a split row that are neither on a component of its system nor in the review queue."""
    stars = {star["id"]: star for star in pool["stars"]}
    queued = {(source_id, entry["label"]) for entry in queue for source_id in entry["sourceStarIds"]}
    errors = []
    for system in pool["systems"]:
        members = [stars[c["starId"]] for c in system["components"] if c["starId"] in stars]
        for star in members:
            for source in star.get("catalog_sources", []):
                for label in source["record"].get("subtypes") or []:
                    if base(label) not in OWN_SPECTRUM and (source["record"]["id"], label) not in queued and not any(
                            has(member, label) or base(label) not in prune_subtypes([*member["subtypes"], base(label)]) for member in members):
                        errors.append(f"{star['id']}: label '{label}' of source {source['record']['id']} is on no component of {system['id']} and not queued for review")
    return sorted(set(errors))


def apply_component_subtypes(root, systems, pool, catalog_sources, identities, audit):
    orbits = [orbit for system in json.loads((root / ORBITS).read_text())["systems"] for orbit in system["orbits"]]
    sb9 = sb9_orbits(root / "catalog-work/star-systems/sb9-20240621") if any(system.get("sb9Id") for system in systems) else {}
    records = audit["componentRecords"]
    subsystems = {identifier: record["membership"]["subsystem"] for identifier, record in records.items()
                  if record.get("membership", {}).get("subsystem")}
    source_labels = collections.defaultdict(list)
    catalog_ids = {source["record"]["id"] for source in catalog_sources}
    # Current catalog rows and every retained earlier record of them.
    for source in [*catalog_sources, *(retained for star in pool.values() for retained in star.get("catalog_sources", []))]:
        for label in source["record"].get("subtypes") or []:
            if label not in source_labels[source["record"]["id"]]:
                source_labels[source["record"]["id"]].append(label)
    containing = collections.defaultdict(list)
    for orbit in sorted(orbits, key=lambda orbit: orbit["periodYears"] or float("inf")):
        for identifier in {*orbit["primaryIds"], *orbit["secondaryIds"]}:
            containing[identifier].append(orbit)
    added = collections.defaultdict(list)
    queue = []

    for system in systems:
        ids = {c["starId"]: [c["starId"], *c.get("alternateStarIds", [])] for c in system["components"] if c["starId"] in pool}
        best = best_orbit(sb9.get(system.get("sb9Id"), []))
        sb9_years = float(best["periodDays"]) / 365.25 if best and best["periodDays"] else None
        labels = {c["starId"]: c["label"] for c in system["components"]}

        def magnitude(identifier):
            """Own V, else MSC's V for this component's side of its innermost subsystem."""
            if pool[identifier]["apparent_mag"] is not None:
                return pool[identifier]["apparent_mag"]
            subsystem = subsystems.get(identifier)
            if subsystem and labels[identifier] in subsystem[1:3]:
                return number(subsystem[10 + 2 * subsystem[1:3].index(labels[identifier])]) or None
            return None

        def unseen(identifier, group):
            """The secondary of a single-lined pair: its light is not in the combined spectrum."""
            subsystem = subsystems.get(identifier)
            codes = set(subsystem[4].split(",")) if subsystem else set()
            if subsystem and subsystem[2] == labels[identifier] and "S1" in codes and "S2" not in codes:
                return True
            return any(orbit["catalog"] == "SB9" and identifier in orbit["secondaryIds"] and set(orbit["primaryIds"]) & group
                       and (k := orbit.get("velocitySemiAmplitudesKms")) and k[0] is not None and k[1] is None
                       for orbit in containing[identifier])

        def fainter(target, other, group):
            """The other member cannot be the source of a combined-light label: 2 mag fainter, or an unseen secondary of unknown V."""
            own, theirs = magnitude(target), magnitude(other)
            if own is not None and theirs is not None:
                return theirs - own >= DOMINANCE_MAG
            return theirs is None and unseen(other, group - {other})

        def assign(identifier, label, source_id, rule, evidence):
            if not has(pool[identifier], label) and label not in (entry["label"] for entry in added[identifier]):
                added[identifier].append({"label": label, "sourceStarId": source_id, "rule": rule, "evidence": evidence})

        for component, row_ids in ids.items():
            for source_id in row_ids:
                row_labels = source_labels.get(source_id)
                if not row_labels:
                    continue
                simbad = identities.get(source_id, {}).get("simbadId")
                # The row's light: this component and every member SIMBAD does not list as a separate object, unless resolved at 1" or more.
                group = {component}
                for other, other_ids in ids.items():
                    own_rows = [i for i in other_ids if i in catalog_ids]
                    if other == component or own_rows and all(identities.get(i, {}).get("simbadId") != simbad for i in own_rows):
                        continue
                    subsystem = subsystems.get(other)
                    # Only an orbit with the two on opposite sides measures their separation: a wide AB-C orbit leaves A and B blended.
                    wide = subsystem and (separation_arcsec(subsystem) or 0) >= 1 or any(
                        component in orbit["secondaryIds" if other in orbit["primaryIds"] else "primaryIds"] and (orbit.get("axisDerivation") or {}).get("angularAxisArcsec", 0) >= 1
                        for orbit in containing[other])
                    if not wide:
                        group.add(other)
                for label in row_labels:
                    kind = base(label)
                    if kind in OWN_SPECTRUM:
                        continue
                    if (source_id, label) in REVIEWED:
                        target, evidence = REVIEWED[source_id, label]
                        assign(target, label, source_id, "reviewed component", evidence)
                        continue
                    review = {"system": system["name"], "componentId": component, "sourceStarIds": [source_id], "label": label}
                    if kind in PAIR:
                        subsystem = subsystems.get(component)
                        codes = set(subsystem[4].split(",")) if subsystem else set()
                        pair, evidence = None, None
                        for orbit in containing[component]:
                            short = (orbit["periodYears"] or float("inf")) < 10
                            # A visual orbit of the system's SB9 pair (same period) outranks the SB9 elements but is the same pair (31 Cyg).
                            spectroscopic = bool(orbit.get("velocitySemiAmplitudesKms")) or orbit["catalog"] in {"SB9", "Gaia DR3 NSS"} or bool(
                                sb9_years and orbit["periodYears"] and math.isclose(orbit["periodYears"], sb9_years, rel_tol=0.05))
                            if short or kind == "Spectroscopic binary" and spectroscopic:
                                pair, evidence = {*orbit["primaryIds"], *orbit["secondaryIds"]}, f"orbit {orbit['id']}"
                                break
                        if pair is None and subsystem and (codes & {"S1", "S2"} if kind == "Spectroscopic binary" else "E" in codes):
                            pair = {other for other in ids if labels[other].startswith((subsystem[1], subsystem[2]))}
                            evidence = f"MSC subsystem {subsystem[1]},{subsystem[2]} code {subsystem[4]}"
                        if pair is None and not containing[component] and not subsystem and len(group) <= 2:
                            pair, evidence = set(group), "the row's only unresolved members"
                        if pair is None:
                            pair, evidence = {component}, None
                            if not has(pool[component], label):
                                queue.append({**review, "status": "assigned to the catalogued star; no pair with evidence for this label"})
                        pair = pair & group | {component}
                        for identifier in pair:
                            if not contradicted(label, pool[identifier]):
                                assign(identifier, label, source_id, "pair label on both stars" if evidence else "pair label on the catalogued star", evidence)
                        continue
                    if any(has(pool[identifier], label) for identifier in group):
                        continue
                    if kind in INTERACTING:
                        queue.append({**review, "status": "unassigned; interacting-binary class"})
                        continue
                    if kind in FIT:
                        verdicts = {identifier: fits(label, pool[identifier]) for identifier in group}
                        candidates = sorted(identifier for identifier, verdict in verdicts.items() if verdict)
                        # Every other member is ruled out by its own spectrum or is fainter.
                        target = next((t for t in candidates if all(
                            verdicts[other] is False or fainter(t, other, group) for other in group - {t})), None)
                        if target is None:
                            reason = (f"{len(candidates)} components fit the class" if len(candidates) != 1
                                      else "another member could be the source")
                            queue.append({**review, "status": f"unassigned; {reason}"})
                            continue
                        assign(target, label, source_id, "the one component whose own spectrum fits the class", pool[target]["spectral_type"])
                        continue
                    target = next((t for t in sorted(group) if all(fainter(t, other, group) for other in group - {t})), None)
                    if target is None or contradicted(label, pool[target]):
                        queue.append({**review, "status": "unassigned; no component dominates the light"})
                        continue
                    assign(target, label, source_id, "the component dominating the row's light",
                           "only member of the row" if group == {target} else f"other members at least {DOMINANCE_MAG:g} mag fainter or unseen")

    # A component with two source rows (an integrated alias) queues the same label once, naming both rows.
    merged = {}
    for entry in queue:
        key = (entry["componentId"], entry["label"], entry["status"])
        if key in merged:
            merged[key]["sourceStarIds"] += [i for i in entry["sourceStarIds"] if i not in merged[key]["sourceStarIds"]]
        else:
            merged[key] = entry
    audit["subtypeReviewQueue"] = list(merged.values())
    for identifier, entries in added.items():
        star = pool[identifier]
        star["subtypes"] = prune_subtypes(list(dict.fromkeys([*star["subtypes"], *(entry["label"] for entry in entries)])))
        records.setdefault(identifier, {})["sourceSubtypes"] = entries
    return [root / ORBITS]
