"""Compare a single source with effective Star View records, keeping system light separate."""

import json
import math
import re
import shlex
import shutil
import subprocess
import sys
import textwrap
from collections import defaultdict
from itertools import zip_longest

from .enrichment import GSP_SPEC_TEFF, SYSTEM_TYPES, normalized_id, select_spectroscopy
from .lookup_apply import REVIEW, apply_review

FIELDS = {
    "spectral_type": ("Spectral type", ""),
    "temperature_k": ("Temperature", "K"),
    "metallicity_dex": ("Metallicity", "dex"),
    "mass_solar": ("Mass", "M☉"),
    "radius_solar": ("Radius", "R☉"),
    "luminosity_solar": ("Luminosity", "L☉"),
    "age_gyr": ("Age", "Gyr"),
    "parallax_mas": ("Parallax", "mas"),
    "radial_velocity_kms": ("Radial velocity", "km/s"),
    "apparent_mag": ("V magnitude", "mag"),
}


def display(field, value, kind=""):
    if value is None:
        return "Unknown"
    if field == "spectral_type":
        return value
    unit = FIELDS[field][1]
    return f"{float(value):,.6g} {unit} {kind}".rstrip()


def app_value(row, field):
    observations = row.get("stellar_observations") or {}
    if field == "mass_solar" and row.get(field) is None and observations.get("mass_model"):
        return display(field, observations["mass_model"]["value_solar"]) + " (model)"
    value = (row.get("raw_astrometry") or {}).get(field, row.get(field))
    suffix = (row.get("metallicity_kind") or "") if field == "metallicity_dex" else ""
    if field in observations.get("modelled_values", {}):
        suffix = "(model)"
    return display(field, value, suffix)


def bullet(text):
    print(textwrap.fill(text, max(40, min(112, shutil.get_terminal_size().columns)),
                        initial_indent="  • ", subsequent_indent="    ", break_on_hyphens=False))


def table(rows):
    width = min(112, shutil.get_terminal_size().columns)
    widths = (16, min(32, max(20, width // 3)))
    widths += (max(23, width - sum(widths) - 4),)
    for index, row in enumerate([("Property", "Currently in app", "Lookup results"), *rows]):
        lines = [[line for part in cell.splitlines() for line in textwrap.wrap(part, size, break_on_hyphens=False)]
                 for cell, size in zip(row, widths)]
        for parts in zip_longest(*lines, fillvalue=""):
            print("  ".join(text.ljust(size) for text, size in zip(parts, widths)).rstrip())
        if not index:
            print("  ".join("─" * size for size in widths))


def report(root, name, targets, identities, records, simbad, names, results, errors, apply, status):
    target = next(iter(targets)) if len(targets) == 1 else None
    system = next((r for r in records if target in r.get("components", {}).values()), {})
    labels = {key: label for label, key in system.get("components", {}).items()}
    # Effective component records precede catalog rows, which can describe a blended parent.
    stars = {}
    for row in records:
        if row.get("id") in labels or row.get("id") == target:
            stars.setdefault(row["id"], row)
    star = stars.get(target, {})
    identity = identities.get(target, {})
    shared = bool(star.get("unresolved_photometry")) or simbad.get("otype") in SYSTEM_TYPES
    conflicts, steps = [], []
    if not star:
        conflicts.append("No unique app record. Check the identifier before assigning any measurements.")
    if shared:
        conflicts.append("Combined light cannot supply individual component measurements.")
        steps.append("Look for published measurements that resolve the individual components.")
    readings = defaultdict(list)

    def add(field, value, source, kind=""):
        if value in ("", None):
            return
        if field != "spectral_type":
            value = float(value)
            if not math.isfinite(value):
                return
        readings[field].append((value, source, kind))

    origin = simbad.get("resolver", "SIMBAD")
    add("spectral_type", simbad.get("sp_type"), origin)
    add("parallax_mas", simbad.get("plx_value"), origin)
    add("radial_velocity_kms", simbad.get("rvz_radvel"), origin)
    for item in results.get("SIMBAD photometry", []):
        if item.get("filter") == "V":
            add("apparent_mag", item.get("flux"), "SIMBAD")
    spectra = results.get("SIMBAD spectroscopy", [])
    for item in spectra:
        source = item.get("bibcode") or "SIMBAD spectrum"
        add("temperature_k", item.get("teff"), source)
        add("metallicity_dex", item.get("fe_h"), source, "[Fe/H]")

    aliases = {normalized_id(alias) for alias in names}
    dr3 = {alias[9:] for alias in aliases if re.fullmatch(r"Gaia DR3 \d+", alias)}
    # The cone also contains companions and unrelated stars. Parent IDs describe
    # relationships, never ownership of the measurements on a source row.
    kervella = results.get("Kervella 2022", [])
    matched_kervella = False
    for row in kervella:
        if len(dr3) == 1 and (row.get("EDR3-Source") or row.get("GaiaEDR3")) in dr3:
            matched_kervella = True
            label = "Kervella, shared" if shared else "Kervella"
            add("mass_solar", row.get("Mass"), label)
            add("radius_solar", row.get("Radius"), label)
        elif row.get("T") == "0" and len(dr3) == 1 and row.get("EDR3-Parent") in dr3:
            steps.append(f"Check Kervella companion candidate {row.get('EDR3-Source') or row.get('Name') or ''} with --raw.")
    if kervella and not matched_kervella:
        steps.append("Check nearby Kervella rows with --raw. No source ID matched the target.")
    wds = [item for title, items in results.items() if title.startswith("WDS ") for item in items]
    matched, poor_positions = {}, []
    for release in ("DR3", "DR4"):
        rows = results.get(f"Gaia {release} and co-moving neighbours", [])
        ids = {alias[9:] for alias in aliases if alias.startswith(f"Gaia {release} ")}
        candidates = [r for r in rows if r["source_id"] in (ids or dr3)]
        if len(candidates) != 1 or len(ids or dr3) != 1:
            if rows:
                conflicts.append(f"Gaia {release} has no unique matching identifier. Nearby rows are excluded.")
            continue
        row = matched[release] = candidates[0]
        if len(rows) > 1:
            steps.append(f"Check {len(rows) - 1} other Gaia {release} co-moving source(s) with --raw.")
        label = f"Gaia {release}"
        if row.get("catalog") == "I/355/gaiadr3":
            label += " via VizieR"
            errors.append("Gaia DR3 fallback covers only the exact source and its astrometry and radial velocity.")
        if release == "DR4" and not ids:
            label += " candidate"
        ruwe = float(row.get("ruwe", "nan"))
        if ruwe >= 1.4 or row.get("unreliable_astrometry") == "true":
            poor_positions.append(f"{release} RUWE {ruwe:.2f}" if ruwe >= 1.4 else f"{release} flagged")
        if row.get("non_single_star", "0") != "0":
            conflicts.append(f"{label} flags a non-single source. Check the component identity.")
        corrected = "parallax_corrected" in row
        add("parallax_mas", row.get("parallax_corrected", row.get("parallax")), label + (" corrected" if corrected else ""))
        add("radial_velocity_kms", row.get("radial_velocity"), label)
        add("temperature_k", row.get("teff_gspspec"), label + " spectrum")
        add("metallicity_dex", row.get("mh_gspspec"), label + " RVS", "[M/H]")
        temp = float(row.get("teff_gspspec", "nan"))
        if row.get("mh_gspspec") and (not row.get("flags_gspspec", "").startswith("0" * 13) or not GSP_SPEC_TEFF[0] <= temp < GSP_SPEC_TEFF[1]):
            conflicts.append(f"{label} [M/H] fails the spectroscopy quality or temperature check.")
        if float(row.get("azero_gspphot", "0")) > .1 and float(row["parallax"]) > 10:
            conflicts.append(f"{label} has high fitted extinction for a nearby source. Check the photometric fit.")
        add("temperature_k", row.get("teff_gspphot"), label + " fit")
        add("metallicity_dex", row.get("mh_gspphot"), label + " fit", "[M/H]")
        for key, field in (("mass_flame", "mass_solar"), ("lum_flame", "luminosity_solar"), ("radius_flame", "radius_solar")):
            add(field, row.get(key), label + " model")
    velocity = matched.get("DR3", {})
    if simbad.get("rvz_radvel") and simbad.get("rvz_err") and velocity.get("radial_velocity") and velocity.get("radial_velocity_error"):
        difference = abs(float(simbad["rvz_radvel"]) - float(velocity["radial_velocity"]))
        uncertainty = math.hypot(float(simbad["rvz_err"]), float(velocity["radial_velocity_error"]))
        if uncertainty > 0 and difference > 3 * uncertainty:
            conflicts.append(f"{origin} and Gaia DR3 radial velocities differ by {difference:.2f} km/s, over three combined standard errors.")
            steps.append("Check observation epochs and possible orbital motion before changing radial velocity.")
    if poor_positions:
        conflicts.append("Gaia astrometry needs review (" + ", ".join(poor_positions) + ").")
        steps.append("Keep the current parallax until a reliable distance is available.")
    for key in ("AMBRE spectra (check OBJECT)", "Measured diameters (JMDC)"):
        items = results.get(key, [])
        if items and isinstance(items[0], dict):
            steps.append(f"Inspect {len(items)} {key} result(s) with --raw before use.")

    print(f"\n{name}  ·  Star View comparison")
    if labels:
        print("   ".join(f"{label} = {stars[key]['name']}" for key, label in labels.items() if key in stars))
    if shared:
        print("Lookup values describe the shared source.")
    elif labels:
        print(f"Lookup target: {star.get('name', name)}")
    print()
    rows = []
    for field, (title, _) in FIELDS.items():
        current = app_value(star, field) if star else "No match"
        if labels:
            values = {label: app_value(stars[key], field) for key, label in labels.items() if key in stars}
            if len(set(values.values())) > 1:
                current = "\n".join(f"{key} {value}" for key, value in values.items())
        if field == "apparent_mag" and star.get("unresolved_photometry"):
            current = display(field, star["unresolved_photometry"].get("magnitude_v")) + " (combined)"
        values = readings[field]
        lookup = list(dict.fromkeys(f"{display(field, val, kind)} ({src})" for val, src, kind in values))
        if len(lookup) > 3:
            lookup = lookup[:3] + [f"+{len(lookup) - 3} more with --raw"]
        rows.append((title, current, "\n".join(lookup) or "—"))
        if shared or not values:
            continue
        numbers = [v for v, _, _ in values]
        if star.get(field) is not None:
            numbers.append(star[field] if field == "spectral_type" else float(star[field]))
        if field == "parallax_mas":
            parallax = (star.get("raw_astrometry") or star).get(field)
            if parallax and any(abs(v - float(parallax)) > .1 * float(parallax) for v in numbers):
                conflicts.append("Parallax differs by more than 10%. Recheck source identity and distance.")
        if field == "spectral_type" and len({v.replace(" ", "") for v in numbers}) > 1:
            conflicts.append("Spectral classifications differ. Check the cited classification.")
        if field == "temperature_k" and max(numbers) - min(numbers) > 0.1 * min(numbers):
            conflicts.append("Temperatures differ by more than 10%. Review the spectra.")
        if field == "metallicity_dex":
            for kind in ("[Fe/H]", "[M/H]"):
                group = [v for v, _, k in values if k == kind]
                if star.get("metallicity_kind") == kind and star.get(field) is not None:
                    group.append(float(star[field]))
                if group and max(group) - min(group) > 0.3:
                    conflicts.append(f"{kind} measurements differ by more than 0.3 dex.")
    table(rows)
    if wds:
        print("\nWashington Double Star Catalog")
        for pair in wds:
            details = [f"WDS {pair['WDS']}", pair.get("Disc"), pair.get("Comp")]
            if pair.get("Obs1"):
                details.append(f"first observed {pair['Obs1']}")
            if pair.get("sep2") and float(pair["sep2"]) > 0:
                details.append(f"last separation {pair['sep2']}″")
            if pair.get("pa2"):
                details.append(f"position angle {pair['pa2']}°")
            bullet(" · ".join(item for item in details if item))
    print("\nSource availability and response times")
    for title, attempts in status.items():
        short = title.split(" and co-moving")[0].split(" (")[0]
        for index, attempt in enumerate(attempts):
            print(f"  {short if not index else '':<22} {attempt}")
    if errors:
        print("\nUnavailable or skipped")
        for reason in errors:
            bullet(reason)
    print("\nConflicts and cautions")
    for issue in conflicts or ["None detected in the comparisons above."]:
        bullet(issue)

    print("\nNext steps")
    entry = None
    if simbad and (simbad.get("resolver") == "Sesame" or "SIMBAD spectroscopy" not in results):
        steps.append("Retry SIMBAD spectroscopy before applying any changes.")
    elif not conflicts:
        entry, reason = proposal(root, star, identity, system, labels.get(target), simbad, spectra, dr3, matched.get("DR3"))
        if reason:
            steps.append(reason)
    if star and not shared:
        manual = [title for field, (title, _) in FIELDS.items() if readings[field] and app_value(star, field) == "Unknown"
                  and (not entry or field not in entry["fields"])]
        if manual:
            steps.append("Check source records with --raw before filling " + ", ".join(manual).lower() + ".")
    if not simbad:
        steps.append("Retry later for SIMBAD photometry and spectroscopy.")
    if entry:
        changes = ", ".join(f"{FIELDS[k][0]} {display(k, item['value'], item.get('quantity', ''))}" for k, item in entry["fields"].items())
        print(f"  Ready to fill for {star['name']} — {changes}")
        if not apply:
            steps.append(f"Run python3 scripts/lookup-star.py {shlex.quote(name)} --apply to add these values.")
    elif conflicts and not steps:
        steps.append("Resolve the conflicts before updating the catalog. See docs/update-star.md.")
    for step in steps:
        bullet(step)
    if not apply:
        print("\nRead-only lookup. No catalog changes.")
    elif not entry:
        sys.exit("Nothing applied. No eligible, conflict-free additions.")
    else:
        evidence = {"simbad": simbad, "ids": names, "spectroscopy": spectra, "gaiaDR3": matched["DR3"]}
        try:
            log = apply_review(root, target, entry, evidence)
        except (ValueError, OSError, KeyError, subprocess.SubprocessError) as error:
            sys.exit(f"Nothing applied. {error}")
        print(f"\nApplied to {target} — {changes}. Reload Star View. Validation log: {log}")


def proposal(root, star, identity, system, label, simbad, spectra, dr3, gaia):
    """Only referenced SIMBAD measurements of an independently identified component."""
    if not simbad or not label or star.get("type") != "star":
        return None, "Automatic updates require a resolved SIMBAD system member. Review other results in docs/update-star.md."
    main_id = normalized_id(simbad.get("main_id"))
    if (not main_id or main_id != normalized_id(identity.get("simbadId")) or not re.search(r"[\s\d]" + re.escape(label) + "$", main_id)
            or not simbad.get("otype") or simbad["otype"] in SYSTEM_TYPES
            or not gaia or dr3 != {gaia["source_id"]} or "Gaia DR3 " + gaia["source_id"] not in identity["designations"]
            or not 0 < float(gaia.get("ruwe", "nan")) < 1.4 or gaia.get("non_single_star") != "0"):
        return None, "Confirm the individual SIMBAD and Gaia DR3 identities before adding measurements."
    fields = {}
    if not star.get("spectral_type") and re.fullmatch(r"[OBAFGKM]\d(?:\.\d)?(?:I{1,3}|IV|V)?", simbad.get("sp_type", "")):
        fields["spectral_type"] = {"value": simbad["sp_type"], "reference": simbad.get("sp_bibcode"), "status": "compiled"}
    for field, column in (("temperature_k", "teff"), ("metallicity_dex", "fe_h")):
        selected = select_spectroscopy(spectra, column, star.get("spectral_type") or simbad.get("sp_type"))
        if selected and star.get(field) is None:
            fields[field] = {"value": float(selected[column]), "reference": selected["bibcode"], "status": "measured"}
            if column == "fe_h":
                fields[field]["quantity"] = "[Fe/H]"
    fields = {k: v for k, v in fields.items() if re.fullmatch(r"(?:19|20)\d{2}\S{15}", v.get("reference") or "")}
    if not fields:
        return None, "No eligible SIMBAD gaps. Keep existing values and review any other candidates manually."
    target = star["id"]
    retired = json.loads((root / "catalog-work/reviewed-data-retirements.json").read_text())["retirements"]
    if any(item["id"] == target and item["field"] in fields for item in retired) or target in json.loads((root / REVIEW).read_text())["objects"]:
        return None, "Check the prior review or retired values for this component before adding data."
    for field, observation in fields.items():
        observation.update(sourceUrl=f"https://simbad.cds.unistra.fr/simbad/sim-id?Ident=%40{simbad['oid']}",
                           section=f"SIMBAD {main_id}, " + ("spectral type" if field == "spectral_type" else "mesFe_h"))
    return {"expectedName": star["name"], "expectedType": "star", "systemId": system["system"], "component": label,
            "gaiaDr3Id": gaia["source_id"], "fields": fields, "note": f"SIMBAD measurements for {main_id}."}, None
