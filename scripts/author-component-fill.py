"""Fill blank physical fields of multiple-star components from the frozen tables in catalog-work/component-fill.

Every value needs the component's own source: an exact Gaia DR3 ID (through ESA's cross-match) or exact SIMBAD component
name. A Gaia source that also holds an unresolved companion's light gives that component nothing. Limits follow the
comparison of 2026-12-10; see docs/catalog-sourcing.md, "Component values from Gaia DR4, SB9 and SIMBAD".

Writes catalog-work/star-systems/reviewed-component-fill.json, which author-stellar-companions.py applies to blank fields
only. Values of an earlier run count as blank, so a rerun reproduces the file. Run with --check to compare only.
"""

import argparse
import collections
import copy
import csv
import json
import math
import re
from pathlib import Path
from statistics import median

import numpy as np

from catalog_sources.classification import spectral_labels
from catalog_sources.enrichment import G_MINUS_V, GAIA_REPUBLICATIONS, consistent_spectroscopy, contradicts_class, stellar_visual_magnitude
from catalog_sources.mdwarf import DWARF_SEQUENCE, MAX_RUWE, SEQUENCE_OFFSET_RANGE, dwarf_subclass, mann2015_radius, mann2019_mass
from catalog_sources.snapshots import sha256, verify_sha256
from catalog_sources.spectroscopic_binaries import best_orbit, rows as sb9_rows, sb9_systems

ROOT = Path(__file__).resolve().parents[1]
FROZEN = ROOT / "catalog-work/component-fill"
WORK = ROOT / "catalog-work/star-systems"
OUTPUT = WORK / "reviewed-component-fill.json"
CORE = ("spectral_type", "temperature_k", "luminosity_solar", "radius_solar", "mass_solar")
DOCS = "https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel"
PARAMETERS = f"{DOCS}/sec_dm_astrophysical_parameters/ssec_dm_ap_"
SEQUENCE_URL = "https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt"
# A companion closer than this shares the Gaia source; at 2 mag fainter it still leaves temperature and [Fe/H] usable.
BEAM_ARCSEC, DOMINANT_MAG = 1, 2
# Gaia's colour spectra are read in a window about this wide.
WINDOW_ARCSEC, NEIGHBOUR_DELTA_G, TWOMASS_ARCSEC = 3.5, 2.5, 5
# DR4's colour and spectroscopic temperatures agree for good solutions; a quarter of the colour ones of M dwarfs are far off.
AGREEMENT = .05
MAX_MASS_UNCERTAINTY = .10
KEPLER_TOLERANCE, INCLINATION_TOLERANCE = .15, .15
# Dwarf masses further than this factor from the mean mass of their type belong to another star or a bad orbit.
TYPE_MASS_FACTOR = 1.3
DIRECT = {"ASTROSPECTROSB2", "ORBITAL_SB2", "ECLIPSINGSPECTROSB2", "ECLIPSING_SB2"}
# Below M_V 4 companions are often evolved; beyond 16 they may be brown or white dwarfs.
SEQUENCE_RANGE = 4, 16
SEQUENCE_SCOPE = "Estimated from the star’s visual brightness, assuming an ordinary main-sequence star. A white dwarf or a close pair would not fit."
EVOLVED = re.compile(r"(?<![IV])(I{1,3}[ab]*|IV)(?![V])")


def read_json(path):
    return json.loads(path.read_text())


def table(name):
    with (FROZEN / f"{name}.csv").open(newline="") as handle:
        return list(csv.DictReader(handle))


def number(value):
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def significant(value, digits=3):
    return float(f"{value:.{digits}g}")


def distance(star):
    return math.hypot(star["x_pc"], star["y_pc"], star["z_pc"])


def compact(spectrum):
    return re.sub(r"\s+", "", spectrum or "")


def evolved(star):
    text = compact(star["spectral_type"])
    return bool(EVOLVED.search(text)) and not re.search(r"(?<!I)V(?!I)", text)


def mean_sequence():
    """Rows of the mean dwarf sequence with a V magnitude, brightest first: (M_V, type, Teff, radius, mass, BP-RP)."""
    header, found = None, []
    for line in (FROZEN / "mean-dwarf-sequence.txt").read_text().splitlines():
        parts = line.split()
        if line.startswith("#SpT") and header is None:
            header = [parts[0][1:], *parts[1:]]
        elif re.match(r"[OBAFGKM]\d", line) and len(parts) >= len(header) - 1:
            row = {key: number(value.rstrip(":")) for key, value in zip(header[1:], parts[1:])}
            if None not in (row["Mv"], row["Teff"], row["R_Rsun"], row["Msun"]):
                found.append((row["Mv"], parts[0], row["Teff"], row["R_Rsun"], row["Msun"], row["Bp-Rp"]))
    kept = []
    for row in sorted(found, key=lambda row: row[0]):
        if not kept or row[0] > kept[-1][0]:
            kept.append(row)
    return kept


class Components:
    """The companion pool with the values of an earlier run blanked, and the geometry of each system."""

    def __init__(self):
        previous = read_json(OUTPUT)["objects"] if OUTPUT.exists() else {}
        payload = read_json(ROOT / "src/data/stellar-companions.json")
        self.pool = {star["id"]: copy.deepcopy(star) for star in payload["stars"]}
        self.models = read_json(ROOT / "src/data/mass-models.json")["objects"]
        self.published = read_json(WORK / "reviewed-published-masses.json")["objects"]
        # Adopting a value removes its field from the star's "Withheld" note; the audit keeps the original statement.
        audit = read_json(WORK / "catalog-companions-audit.json")["componentRecords"]
        for identifier, record in audit.items():
            if identifier in self.pool:
                self.pool[identifier]["notes"] += "".join(f" {note['text']}" for note in record.get("supersededNotes", []))
        for identifier, entry in previous.items():
            for field, observation in entry["fields"].items() if identifier in self.pool else ():
                star = self.pool[identifier]
                star[field] = None
                if field == "apparent_mag":
                    star["absolute_mag"] = None
                if field == "mass_solar" and observation.get("modelled"):
                    (star.get("stellar_observations") or {}).pop("mass_model", None)
            # Values derived from an adopted one go with it: a luminosity from its radius, a class temperature from its spectral type.
            for field, item in audit.get(identifier, {}).items() if identifier in self.pool else ():
                if isinstance(item, dict) and (entry["fields"].keys() & (item.get("inputs") or {}).keys()
                                               or "spectral_type" in entry["fields"] and item.get("status") == "estimated" and "spectralType" in item):
                    self.pool[identifier][field] = None
        self.system, self.label, self.siblings = {}, {}, {}
        for system in payload["systems"]:
            members = [component["starId"] for component in system["components"]]
            for component in system["components"]:
                identifier = component["starId"]
                self.system[identifier], self.label[identifier] = system, component["label"]
                self.siblings[identifier] = [other for other in members if other != identifier]
        owners = collections.defaultdict(set)
        for identifier, star in self.pool.items():
            names = {name[9:] for name in star["designations"] if re.fullmatch(r"Gaia DR3 \d+", name)}
            if len(names) == 1:
                owners[names.pop()].add(identifier)
        self.gaia = {next(iter(ids)): name for name, ids in owners.items() if len(ids) == 1}
        self.orbits = {entry["systemId"]: entry["orbits"] for entry in read_json(ROOT / "src/data/stellar-orbits.json")["systems"]}
        self.subsystems = collections.defaultdict(list)
        for line in read_json(WORK / "catalog-companions-msc.json")["tables"]["sys.tsv"]:
            row = [value.strip() for value in line.split("|")]
            self.subsystems[row[0]].append(row)
        # A mass read from a paper says nothing about temperature or radius, so those may still be estimated.
        self.blank = {identifier for identifier, star in self.pool.items() if star["type"] == "star"
                      and not any(self.has(identifier, field) for field in CORE if field != "mass_solar" or identifier not in self.published)}

    def has(self, identifier, field):
        star = self.pool[identifier]
        if field == "mass_solar" and (identifier in self.published or identifier in self.models or "mass_model" in (star.get("stellar_observations") or {})):
            return True
        return star.get("absolute_mag" if field == "apparent_mag" else field) is not None

    def wds(self, identifier):
        system = self.system[identifier]
        return system.get("wdsId") or (system["id"][4:] if system["id"].startswith("msc-") else None)

    def branch(self, wds, label):
        labels = {label}
        for row in self.subsystems[wds]:
            if row[3] == label:
                labels |= self.branch(wds, row[1]) | self.branch(wds, row[2])
        return labels

    def pair_orbits(self, first, second):
        """Orbits of exactly these two components: (period in days, first is the primary, orbit)."""
        return [(orbit["periodYears"] * 365.25, orbit["primaryIds"] == [first], orbit) for orbit in self.orbits.get(self.system[first]["id"], [])
                if orbit.get("periodYears") and sorted((orbit["primaryIds"], orbit["secondaryIds"])) == sorted(([first], [second]))]

    def separation(self, first, second, positions):
        """Angular distance in arcsec (None if unknown) and how much fainter the second star is in V (None if unknown)."""
        stars = self.pool[first], self.pool[second]
        contrast = None if None in (stars[0]["apparent_mag"], stars[1]["apparent_mag"]) else stars[1]["apparent_mag"] - stars[0]["apparent_mag"]
        found = None
        if first in positions and second in positions:
            found = angle(positions[first], positions[second])
        wds = self.wds(first)
        for row in self.subsystems.get(wds, []):
            sides = [self.branch(wds, row[1]), self.branch(wds, row[2])]
            swapped = self.label[second] in sides[0] and self.label[first] in sides[1]
            if "X" in row[4] or not (swapped or self.label[first] in sides[0] and self.label[second] in sides[1]):
                continue
            if found is None and number(row[7]):
                found = number(row[7]) * {'"': 1, "m": .001, "'": 60}.get(row[8], math.nan)
            if contrast is None and number(row[10]) and number(row[12]):
                contrast = (number(row[12]) - number(row[10])) * (-1 if swapped else 1)
            break
        if found is None:
            for orbit in self.orbits.get(self.system[first]["id"], []):
                sides = orbit["primaryIds"], orbit["secondaryIds"]
                if first in sides[0] and second in sides[1] or first in sides[1] and second in sides[0]:
                    arcsec = (orbit.get("axisDerivation") or {}).get("angularAxisArcsec")
                    axis = orbit.get("semiMajorAxisAu") or (2 * orbit["periodYears"] ** (2 / 3) if (orbit.get("periodYears") or 1e9) < 100 else None)
                    found = arcsec or (axis / distance(stars[0]) if axis else None)
                    if found:
                        break
        if found is None:
            raw = [star.get("raw_astrometry") for star in stars]
            if all(item and item["ra_deg"] is not None for item in raw):
                # A real pair shares most of its motion, so both positions are moved to 2016 first.
                moved = [(item["ra_deg"] + (item["pm_ra_cosdec_masyr"] or 0) * years / 3.6e6 / math.cos(math.radians(item["dec_deg"])),
                          item["dec_deg"] + (item["pm_dec_masyr"] or 0) * years / 3.6e6)
                         for item in raw for years in [2016 - (item.get("epoch") or 2000)]]
                found = angle(*moved) if raw[0]["ra_deg"] != raw[1]["ra_deg"] else None
        if found is None and self.system[first]["sourceRef"] in ("catalog-companions-sb9", "catalog-companions-gaia-nss", "catalog-companions-simbad"):
            found = .05
        return found, contrast


def angle(first, second):
    """Separation of two nearby (ra, dec) positions in arcsec."""
    return math.hypot((first[0] - second[0]) * math.cos(math.radians((first[1] + second[1]) / 2)), first[1] - second[1]) * 3600


def colour_type(source):
    """(BP-RP, evolved) of a Gaia source, or None for a white dwarf or a source without colour or parallax."""
    magnitude, colour, parallax = (number(source[key]) for key in ("phot_g_mean_mag", "bp_rp", "parallax"))
    if None in (magnitude, colour, parallax) or parallax <= 0:
        return None
    absolute = magnitude + 5 + 5 * math.log10(parallax / 1000)
    if absolute > 8 + 3.5 * colour:
        return None
    # The main sequence in M_G, approximately; giants lie at least 2.2 mag above it.
    sequence = 4.6 + (colour - .8) * 4.6 if colour < 1.9 else 9.7 + (colour - 1.9) * 2.6
    return colour, colour > .85 and absolute < sequence - 2.2


def half_width(row, prefix):
    values = [number(row[f"{prefix}_{end}"]) for end in ("lower", "upper")]
    return (values[1] - values[0]) / 2 if None not in values else None


class Fill:
    def __init__(self):
        manifest = read_json(FROZEN / "source-manifest.json")
        for name, digest in manifest["checksumsSha256"].items():
            verify_sha256(FROZEN / name, digest)
        self.data = Components()
        self.pool = self.data.pool
        self.sequence = mean_sequence()
        self.sources = {row["dr3"]: row for row in table("gaia-dr4")}
        self.positions = {identifier: (float(self.sources[name]["ra"]), float(self.sources[name]["dec"]))
                          for identifier, name in self.data.gaia.items() if name in self.sources}
        self.neighbours = collections.defaultdict(list)
        for row in table("gaia-dr4-neighbours"):
            own = self.sources[row["dr3"]]
            fainter = (number(row["phot_g_mean_mag"]) or 99) - (number(own["phot_g_mean_mag"]) or 99)
            self.neighbours[row["dr3"]].append((float(row["sep"]), fainter, number(row["parallax"])))
        # ORB6 inclination and its error by the orbit's reference, as author-stellar-orbits.py reads them.
        self.inclination_errors = {(line.split()[-2], number(line[125:133])): number(line[133:142])
                                   for line in (WORK / "orb6-20261009.txt").read_text().splitlines()[8:] if len(line) > 250}
        self.gaia_orbits = collections.defaultdict(list)
        for row in table("gaia-dr4-orbits"):
            self.gaia_orbits[row["dr3"]].append(row)
        self.retired = collections.defaultdict(list)
        for entry in read_json(ROOT / "catalog-work/reviewed-data-retirements.json")["retirements"]:
            if number(entry["expectedPrevious"]) is not None:
                self.retired[entry["id"], entry["field"]].append(number(entry["expectedPrevious"]))
        self.adopted, self.held, self.held_pairs = collections.defaultdict(dict), collections.Counter(), []

    def hold(self, identifier, field, source, reason):
        if not self.data.has(identifier, field) and field not in self.adopted[identifier]:
            self.held[source, field, reason] += 1

    def fill(self, identifier, field, source, value, reason=None, **observation):
        """Adopt a value for a blank field; the first source that passes wins."""
        if self.data.has(identifier, field) or field in self.adopted[identifier] or self.pool[identifier]["type"] != "star":
            return
        withheld = re.findall(r"Withheld individual fields: ([a-z_, ]+)\.", self.pool[identifier]["notes"])
        # Reviews withhold a star's brightness under its absolute magnitude.
        names = {field, "absolute_mag"} if field == "apparent_mag" else {field}
        if reason is None and any(names & set(listed.split(", ")) for listed in withheld):
            reason = "withheld by an earlier review"
        if reason is None and isinstance(value, float) and any(old and abs(value / old - 1) < 6e-4 for old in self.retired[identifier, field]):
            reason = "retired by an earlier review"
        if reason:
            self.hold(identifier, field, source, reason)
        else:
            self.adopted[identifier][field] = {"value": value, "source": source, **observation}

    def light(self, identifier):
        """Whether the Gaia source is this star's 'own', 'dominant' in a shared one, or 'shared'."""
        result = "own"
        for other in self.data.siblings[identifier]:
            if other in self.positions and other in self.data.gaia:
                continue
            separation, contrast = self.data.separation(identifier, other, self.positions)
            if separation is not None and separation >= BEAM_ARCSEC:
                continue
            if separation is None or contrast is None or contrast < DOMINANT_MAG:
                return "shared"
            result = "dominant"
        return result

    def misfit(self, identifier, mass):
        """Whether a mass is implausible for a dwarf of this star's own spectral type."""
        match = re.match(r"[a-z]*([OBAFGKM])(\d(?:\.\d)?)?", compact(self.pool[identifier]["spectral_type"]))
        if not match or evolved(self.pool[identifier]):
            return False
        subtype = float(match[2] or 5)
        nearest = min((row for row in self.sequence if row[1][0] == match[1]), key=lambda row: abs(float(re.match(r"[A-Z](\d+\.?\d*)", row[1])[1]) - subtype))
        return not 1 / TYPE_MASS_FACTOR <= mass / nearest[4] <= TYPE_MASS_FACTOR

    def simbad(self):
        atmospheres = collections.defaultdict(list)
        for row in table("simbad-atmospheres"):
            if row["bibcode"] not in GAIA_REPUBLICATIONS:
                atmospheres[row["oidref"]].append(row)
        objects = collections.defaultdict(dict)
        for row in table("simbad"):
            objects[" ".join(row["query_id"].split())][row["oid"]] = row
        for identifier, star in self.pool.items():
            label, wds = self.data.label[identifier], self.data.wds(identifier)
            names = {f"WDS J{wds}{label}"} if wds else set()
            names |= {name for name in star["designations"] if re.fullmatch(r"WDS J\d{5}[+-]\d{4}" + re.escape(label), name)}
            found = {oid: row for name in names for oid, row in objects.get(name, {}).items()}
            if len(found) != 1:
                continue
            row = next(iter(found.values()))
            gaia = row["gaia_dr3"].split("|") if row["gaia_dr3"] else []
            # SIMBAD may resolve "X A" to the whole system X.
            exact = re.search(r"\s" + re.escape(label) + "$", row["main_id"]) or self.data.gaia.get(identifier) in gaia
            reason = None if exact and row["otype"] not in {"**", "SB*", "EB*"} else "SIMBAD object may be the whole system"
            if reason is None and gaia and identifier in self.positions and self.light(identifier) == "shared":
                reason = "light shared with a companion"
            url = f"https://simbad.cds.unistra.fr/simbad/sim-id?Ident=%40{row['oid']}"
            spectrum = compact(row["sp_type"])
            if spectrum:
                unusable = "composite type" if re.search(r"\+[OBAFGKMD]", spectrum) else None if row["sp_bibcode"] else "no reference"
                self.fill(identifier, "spectral_type", "SIMBAD component", spectrum, reason or unusable, status="compiled", reference=row["sp_bibcode"],
                          sourceUrl=url, section=f"SIMBAD {row['main_id']}, spectral type quality {row['sp_qual'] or 'unstated'}")
            for field, column in (("temperature_k", "teff"), ("metallicity_dex", "fe_h")):
                # A paper that contradicts the spectral type measured another star (Izar B's 4,826 K) or failed (TX PsA's 4,266 K).
                known = star["spectral_type"] or spectrum
                rows = consistent_spectroscopy([item for item in atmospheres[row["oid"]] if not contradicts_class(number(item["teff"]), known, .2)], column, known)
                if rows:
                    value = median(number(item[column]) for item in rows)
                    self.fill(identifier, field, "SIMBAD component", float(round(value)) if field == "temperature_k" else round(value, 3), reason,
                              status="compiled", reference="; ".join(sorted({item["bibcode"] for item in rows})), sourceUrl=url,
                              section=f"SIMBAD {row['main_id']}: median of {len(rows)} published spectroscopic measurements",
                              **({"quantity": "[Fe/H]"} if field == "metallicity_dex" else {}))

    def spectroscopic_orbits(self):
        """Both masses from double-lined SB9 velocities and a measured inclination, the earlier rule of reviewed-dynamical-masses.json with DR4 added."""
        directory = WORK / "sb9-20240621"
        names = collections.defaultdict(set)
        for identifier, star in self.pool.items():
            for name in star["designations"]:
                names[" ".join(name.split())].add(identifier)
        raw = {(row[0], row[1]): row for row in sb9_rows(directory / "Orbits.dta")}
        earlier = {entry["systemId"]: entry["reason"] for entry in read_json(WORK / "reviewed-dynamical-masses.json")["held"]}
        identities = read_json(ROOT / "src/data/object-designations.json")["objects"]
        results = {}
        for binary in sb9_systems(directory, names, identities):
            orbit = best_orbit([item for item in binary["orbits"] if (item["k2Kms"] or "").strip()])
            values = [number(orbit[key]) for key in ("periodDays", "k1Kms", "k2Kms")] if orbit else [None]
            if None in values or not all(values) or orbit["grade"] == "0":
                continue
            period, k1, k2 = values
            row = raw[binary["sb9"], orbit["orbit"]]
            errors = number(row[12]), number(row[14])
            for first in binary["catalogIds"]:
                for second in self.data.siblings[first]:
                    matches = [item for days, primary, item in self.data.pair_orbits(first, second) if primary and abs(days / period - 1) <= .02]
                    if not matches or (first, second) in results or all(self.data.has(star, "mass_solar") for star in (first, second)):
                        continue
                    results[first, second] = self.spectroscopic_pair(first, second, binary["sb9"], orbit, (period, k1, k2), errors, matches, earlier)
        return {pair: masses for pair, masses in results.items() if masses}

    def spectroscopic_pair(self, first, second, sb9, orbit, velocities, errors, matches, earlier):
        period, k1, k2 = velocities
        star = self.pool[first]
        unit = 1.0361e-7 * (1 - (number(orbit["eccentricity"]) or 0) ** 2) ** 1.5 * period * (k1 + k2) ** 2
        options, checks = [], []
        for item in matches:
            if not (inclination := item.get("inclinationDeg")):
                continue
            sine = math.sin(math.radians(inclination)) ** 3
            if sine <= .05:
                continue
            axis = (item.get("axisDerivation") or {}).get("angularAxisArcsec")
            ratio = (axis * distance(star)) ** 3 / (period / 365.25) ** 2 / (unit * (k1 + k2) / sine) if axis else None
            checks.append((sine, ratio))
            # A tilt of unknown error can hide a large mass error in a nearly face-on orbit (BD+11 2874: 15 percent).
            error = self.inclination_errors.get((item.get("reference"), inclination))
            if error and ratio and abs(ratio - 1) <= .1:
                spread = 3 / abs(math.tan(math.radians(inclination))) * math.radians(error)
                options.append((max(spread, .03), sine, spread, f"visual orbit {item['reference']}, i = {inclination:g} ± {error:g}°, Kepler total within {abs(ratio - 1):.0%}"))
        for row in self.gaia_orbits.get(self.data.gaia.get(first), []):
            inclination, error = number(row["inclination"]), number(row["inclination_error"])
            if not inclination or not error or "SB1" in row["solution_type"] or abs(number(row["period"]) / period - 1) > .02:
                continue
            angle_ = math.radians(inclination)
            spread = 3 / abs(math.tan(angle_)) * math.radians(error)
            if spread <= .3:
                checks.append((math.sin(angle_) ** 3, None))
            if spread <= MAX_MASS_UNCERTAINTY:
                options.append((max(spread, .03), math.sin(angle_) ** 3, spread, f"Gaia DR4 {row['solution_type']}, i = {inclination:.1f} ± {error:.1f}°"))
        if not options:
            return None
        _, sine, spread, method = min(options)
        masses = unit * k2 / sine, unit * k1 / sine
        source, reason = "SB9 velocities with an inclination", None
        failed = any(ratio and abs(ratio - 1) > KEPLER_TOLERANCE for _, ratio in checks)
        old = earlier.get(self.data.system[first]["id"])
        if None in errors:
            reason, uncertainties = "no published velocity errors", (None, None)
        else:
            total = k1 + k2
            # M1 scales with (K1 + K2)^2 K2, and M2 with (K1 + K2)^2 K1.
            uncertainties = [math.hypot(spread, 2 / total * errors[side], (2 / total + 1 / other) * errors[1 - side]) for side, other in ((0, k2), (1, k1))]
            if max(uncertainties) > MAX_MASS_UNCERTAINTY:
                reason = "uncertainty above 10 percent"
        if reason is None and failed:
            reason = "visual orbit and parallax give another total mass"
        if reason is None and any(abs(math.log(other / sine)) > INCLINATION_TOLERANCE for other, _ in checks):
            reason = "visual and DR4 inclinations disagree"
        # A Kepler failure that the current distance or DR4 resolves no longer holds a pair; other reviewed reasons do.
        if reason is None and old and not old.startswith("Spectroscopic total differs from Kepler"):
            reason = "held by an earlier review"
        if reason is None and "Eclipsing" in method and any(re.match("O", self.pool[star_]["spectral_type"] or "") or
                                                            {"Supergiant", "Bright giant"} & set(spectral_labels(self.pool[star_])) for star_ in (first, second)):
            reason = "DR4 eclipse inclination not validated for O stars and supergiants"
        if reason is None and (self.misfit(first, masses[0]) or self.misfit(second, masses[1])):
            reason = "masses do not fit the spectral types"
        if reason:
            self.held_pairs.append({"pair": star["name"], "source": source, "massesSolar": [significant(mass) for mass in masses], "reason": reason})
        return {"masses": masses, "uncertainties": uncertainties, "reason": reason, "source": source, "reference": f"{orbit['bibcode']} (SB9 system {sb9})",
                "sourceUrl": f"https://sb9.astro.ulb.ac.be/DisplayFull.cgi?{sb9}", "section": f"K1 = {k1:g}, K2 = {k2:g} km/s; {method}"}

    def gaia_binary_masses(self, spectroscopic):
        """DR4 nss_masses where both masses follow from the orbits alone, on the pair with the same period."""
        rows = [row for row in table("gaia-dr4-nss-masses") if row["combination_method"] in DIRECT]
        owners = {name: identifier for identifier, name in self.data.gaia.items()}
        best = {}
        for row in rows:
            first = owners.get(row["dr3"])
            periods = [number(item["period"]) for item in self.gaia_orbits[row["dr3"]] if number(item["period"])]
            for second in self.data.siblings.get(first, []):
                sides = [primary for days, primary, _ in self.data.pair_orbits(first, second) if any(abs(value / days - 1) <= .05 for value in periods)]
                error = max((half_width(row, key) or 9) / number(row[key]) for key in ("m1", "m2"))
                if sides and error < best.get((first, second), (9,))[0]:
                    best[first, second] = error, row
        for (first, second), (error, row) in best.items():
            masses, reason = [number(row[key]) for key in ("m1", "m2")], None
            other = spectroscopic.get((first, second))
            conflict = other and max(abs(math.log(mass / value)) for mass, value in zip(masses, other["masses"])) > .15
            if error > MAX_MASS_UNCERTAINTY:
                reason = "uncertainty above 10 percent"
            elif "S" in row["flag"]:
                reason = "DR4 signal-to-noise warning"
            elif masses[1] > masses[0]:
                reason = "heavier star listed second; the labels may be swapped"
            elif self.misfit(first, masses[0]) or self.misfit(second, masses[1]):
                reason = "masses do not fit the spectral types"
            elif conflict:
                reason = "disagrees with the SB9 velocities"
            # Two precise dynamical solutions that disagree leave the pair open.
            if conflict and error <= MAX_MASS_UNCERTAINTY and not other["reason"]:
                other["reason"] = "disagrees with the DR4 orbit masses"
                self.held_pairs.append({"pair": self.pool[first]["name"], "source": other["source"], "massesSolar": [significant(mass) for mass in other["masses"]], "reason": other["reason"]})
            if reason and not self.data.has(first, "mass_solar"):
                self.held_pairs.append({"pair": self.pool[first]["name"], "source": "Gaia DR4 nss_masses", "massesSolar": [significant(mass) for mass in masses], "reason": reason})
            yield (first, second), {"masses": masses, "uncertainties": [half_width(row, key) / mass for key, mass in zip(("m1", "m2"), masses)], "reason": reason,
                                    "source": "Gaia DR4 nss_masses", "reference": "Gaia DR4 nss_masses",
                                    "sourceUrl": f"{DOCS}/sec_dm_non--single_stars/ssec_dm_nss_masses.html",
                                    "section": f"{row['table']}, {row['combination_method']}: both masses from the orbits, no stellar model"}

    def resolved_pair_masses(self):
        """DR4 resolved_pair_orbit: both stars seen separately, so the orbit gives both masses."""
        owners = {self.sources[name]["source_id"]: identifier for identifier, name in self.data.gaia.items() if name in self.sources}
        for row in table("gaia-dr4-resolved-pairs"):
            first, second = owners.get(row["source_id"]), owners.get(row["source_id_secondary"])
            known, days = first or second, number(row["period"])
            candidates = [other for other in self.data.siblings.get(known, []) if other == (second if first else first) or other not in self.data.gaia
                          and any(abs(period / days - 1) < .2 for period, _, _ in self.data.pair_orbits(known, other))]
            if len(candidates) != 1:
                continue
            pair = (known, candidates[0]) if first else (candidates[0], known)
            errors = [half_width(row, f"mass_{side}") / number(row[f"mass_{side}"]) for side in ("primary", "secondary")]
            reason = f"DR4 flag {row['flag'].strip()}" if row["flag"].strip() else "uncertainty above 10 percent" if max(errors) > MAX_MASS_UNCERTAINTY else None
            masses = [number(row["mass_primary"]), number(row["mass_secondary"])]
            if reason and not self.data.has(pair[0], "mass_solar"):
                self.held_pairs.append({"pair": self.pool[pair[0]]["name"], "source": "Gaia DR4 resolved_pair_orbit", "massesSolar": [significant(mass) for mass in masses], "reason": reason})
            yield pair, {"masses": masses, "uncertainties": errors, "reason": reason, "source": "Gaia DR4 resolved_pair_orbit",
                         "reference": "Gaia Collaboration 2026, Gaia Data Release 4: The mass-luminosity relation (resolved_pair_orbit)",
                         "sourceUrl": f"{DOCS}/sec_dm_performance_verification/ssec_dm_resolved_pair_orbit.html",
                         "section": f"Sources {row['source_id']} and {row['source_id_secondary']}: orbit of both stars, period {days / 365.25:.1f} years"}

    def dynamical_masses(self):
        spectroscopic = self.spectroscopic_orbits()
        gaia = list(self.gaia_binary_masses(spectroscopic))
        for pair, item in [*spectroscopic.items(), *self.resolved_pair_masses(), *gaia]:
            for identifier, mass, error in zip(pair, item["masses"], item["uncertainties"]):
                self.fill(identifier, "mass_solar", item["source"], significant(mass), item["reason"], uncertainty=error and significant(mass * error, 2), status="dynamical",
                          **{key: item[key] for key in ("reference", "sourceUrl", "section")})

    def red_dwarfs(self):
        """Mann relations from the star's own 2MASS Ks, with the limits for single dwarfs in catalog_sources/mdwarf.py."""
        matches = collections.defaultdict(list)
        for row in table("gaia-2mass"):
            matches[row["dr3"]].append(row)
        shared = collections.Counter(row["original_ext_source_id"] for rows in matches.values() for row in rows)
        for identifier, name in self.data.gaia.items():
            star, source, rows = self.pool[identifier], self.sources.get(name), matches[name]
            if star["type"] != "star" or not source or len(rows) != 1 or not number(rows[0]["ks_m"]) or not number(source["phot_g_mean_mag"]):
                continue
            row, parsecs = rows[0], distance(star)
            ks, error = number(row["ks_m"]), number(row["ks_msigcom"])
            absolute, subclass = ks - 5 * math.log10(parsecs / 10), dwarf_subclass(star["spectral_type"])
            if not 4.5 <= absolute <= 10.5 or star["spectral_type"] and (subclass is None or not -5 <= subclass <= 9.5):
                continue
            colour = number(source["phot_g_mean_mag"]) - ks
            offset = absolute - float(np.polyval(DWARF_SEQUENCE, colour)) if 2.3 <= colour <= 6 else math.inf
            blended = any(separation < TWOMASS_ARCSEC and (fainter < NEIGHBOUR_DELTA_G or fainter < 5 and parallax and abs(parallax * parsecs / 1000 - 1) < .1)
                          for separation, fainter, parallax in self.neighbours[name])
            reason = ("light shared with a companion" if self.light(identifier) != "own" else "neighbour blended in 2MASS" if blended
                      else "2MASS source shared by two Gaia stars" if shared[row["original_ext_source_id"]] > 1 or number(row["number_of_mates"])
                      else "poor 2MASS photometry" if row["ph_qual"][2:3] != "A" or not error
                      else "DR4 binary or orbit solution" if self.gaia_orbits.get(name) or name in self.unresolved
                      else "DR4 RUWE above 1.4" if (number(source["ruwe"]) or 99) > MAX_RUWE
                      else "DR4 double image or spectrum" if (number(source["ipd_frac_multi_peak"]) or 0) > 2 or source["rv_assumed_sb2"] == "true"
                      else "brightness does not fit one red dwarf" if not star["spectral_type"] and not SEQUENCE_OFFSET_RANGE[0] <= offset <= SEQUENCE_OFFSET_RANGE[1] else None)
            detail = f"2MASS {row['original_ext_source_id']}, Ks = {ks:.3f}, M_Ks = {absolute:.2f} at the adopted distance"
            for field, relation, bibcode, limits in (("mass_solar", mann2019_mass, "2019ApJ...871...63M", (4.5, 10.5)), ("radius_solar", mann2015_radius, "2015ApJ...804...64M", (4.6, 9.8))):
                if limits[0] <= absolute <= limits[1]:
                    value, uncertainty = relation(absolute, error or 0)
                    self.fill(identifier, field, "Mann relation", significant(value), reason, uncertainty=significant(uncertainty, 2), status="empirical-relation",
                              reference=bibcode, sourceUrl=f"https://ui.adsabs.harvard.edu/abs/{bibcode}/abstract", section=detail)

    def reviewed_gaia_v(self):
        """Johnson V of a component with no other brightness from its own Gaia DR4 source (catalog-work/gaia-dr4/stellar-v.py),
        under the light rules of the DR4 V below."""
        for identifier, name in self.data.gaia.items():
            if not (adopted := stellar_visual_magnitude(name)):
                continue
            light = self.light(identifier)
            near = any(separation < WINDOW_ARCSEC and fainter < NEIGHBOUR_DELTA_G for separation, fainter, _ in self.neighbours[name])
            reason = "light shared with a companion" if light != "own" else "bright neighbour in the spectrum window" if near else None
            self.fill(identifier, "apparent_mag", "Gaia DR4 V", round(adopted[0], 3), reason, uncertainty=adopted[1]["error"], status="derived",
                      reference=adopted[1]["reference"], sourceUrl=adopted[1]["reference"], section=f"Johnson V from {adopted[1]['method']}")

    def gaia_parameters(self):
        colours = sorted({row[5]: row[2] for row in self.sequence if row[5] is not None and row[1][0] in "AFGKM"}.items())
        methods = read_json(ROOT / "catalog-work/stellar-masses/mass-methods.json")["modelSources"]
        for identifier, name in self.data.gaia.items():
            star, row = self.pool[identifier], self.sources.get(name)
            kind = colour_type(row) if row else None
            if star["type"] != "star" or not kind:
                continue
            colour, giant = kind
            giant = giant or evolved(star)
            photometric, spectroscopic = number(row["teff_gspphot"]), number(row["teff_gspspec_calib"])
            flags = (row["flags_gspspec"] or "9" * 13)[:13]
            agreeing = bool(photometric and spectroscopic and abs(photometric / spectroscopic - 1) <= AGREEMENT)
            if agreeing:
                temperature, suffix = (spectroscopic, "_spec") if spectroscopic < 6000 else (photometric, "")
            elif spectroscopic and colour > .95 and sum(int(digit) if digit.isdigit() else 9 for digit in flags) <= 3:
                temperature, suffix = spectroscopic, "_spec"
            elif photometric and -.03 < colour < .95 and 5300 < photometric < 10000:
                temperature, suffix = photometric, ""
            else:
                temperature, suffix = None, None
            if not (photometric or spectroscopic):
                continue
            light = self.light(identifier)
            near = any(separation < WINDOW_ARCSEC and fainter < NEIGHBOUR_DELTA_G for separation, fainter, _ in self.neighbours[name])
            mixed = "light shared with a companion" if light == "shared" else "bright neighbour in the spectrum window" if near else None
            unfit = None
            if temperature is None:
                unfit = "no reliable DR4 temperature"
            elif not giant and abs(temperature / np.interp(colour, *zip(*colours)) - 1) > .12:
                unfit = "temperature does not fit the colour"
            elif contradicts_class(temperature, star["spectral_type"], .15):
                unfit = "temperature contradicts the spectral type"
            # With a bright neighbour the temperature is kept only where both methods agree.
            table_, module = ("rvs", "GSP-Spec, calibrated") if suffix else ("xp", "GSP-Phot")
            citation = {"status": "model-derived", "reference": f"Gaia DR4 {row['source_id']}", "sourceUrl": f"{PARAMETERS}{table_}.html"}
            self.fill(identifier, "temperature_k", "Gaia DR4", temperature and float(round(temperature)), unfit or (None if near and agreeing and light != "shared" else mixed), **citation,
                      section=f"ap_{table_}, {module}" + ("; a neighbour lies in the window, both DR4 methods agree within 5 percent" if near else "") +
                      ("; a companion at least 2 mag fainter shares the source" if light == "dominant" else ""))
            adopted = star["temperature_k"] or self.adopted[identifier].get("temperature_k", {}).get("value")
            differs = temperature and adopted and abs(temperature / adopted - 1) > AGREEMENT
            iron = number(row["feh_gspspec"])
            if iron is not None:
                reason = mixed or ("outside 4,000-7,000 K" if not spectroscopic or not 4000 <= spectroscopic <= 7000 else "DR4 spectrum flags set" if flags != "0" * 13
                                   else "DR4 temperature differs from the adopted one" if differs else None)
                self.fill(identifier, "metallicity_dex", "Gaia DR4", round(iron, 3), reason, quantity="[Fe/H]", **{**citation, "sourceUrl": f"{PARAMETERS}rvs.html"},
                          section="ap_rvs, GSP-Spec feh_gspspec, first 13 quality flags zero")
            parallax = number(row["parallax"])
            size = (mixed or ("light shared with a companion" if light != "own" else None) or unfit
                    or ("the two DR4 temperatures disagree" if not agreeing and (suffix or colour >= .95) else None)
                    or ("DR4 RUWE above 1.4" if (number(row["ruwe"]) or 99) > MAX_RUWE else None)
                    or ("DR4 distance differs from the adopted one" if abs(1000 / parallax / distance(star) - 1) > .05 else None)
                    or ("DR4 temperature differs from the adopted one" if differs else None))
            for field, column in (("luminosity_solar", "lum_flame"), ("radius_solar", "radius_flame")):
                if value := number(row[f"{column}{suffix or ''}"]):
                    self.fill(identifier, field, "Gaia DR4", significant(value, 4), size, **citation, section=f"ap_{table_}, {column}{suffix or ''}")
            # Photometric masses of giants run 22 percent high, and both kinds 10 percent high for K5 and cooler dwarfs.
            kind_, column = ("gaia-dr4-spectroscopic", "mass_flame_spec") if giant else ("gaia-dr4-photometric", "mass_flame")
            if mass := number(row[column]):
                quality = (row["flags_flame_spec" if giant else "flags_flame"] or "9999").zfill(4)
                reason = (size or ("DR4 marks the model inputs as poor" if quality[0] == "3" or quality[1] != "0" else None)
                          or ("no validated model mass for this type" if colour > (1.84 if giant else 1.3) else None)
                          or ("DR4 binary or orbit solution" if self.gaia_orbits.get(name) or name in self.unresolved else None))
                self.fill(identifier, "mass_solar", "Gaia DR4 model mass", significant(mass), reason, uncertainty=significant(half_width(row, column) or 0, 2) or None, modelled=True,
                          status="model-derived", reference=methods[kind_]["reference"], sourceUrl=methods[kind_]["source_url"], scope=methods[kind_]["scope"], section=f"Gaia DR4 {row['source_id']}, {column}")
            # Riello et al. 2021, Table C.2, as in catalog_sources/enrichment.py.
            brightness = mixed or ("light shared with a companion" if light != "own" else "colour outside the calibrated range" if colour >= 3 else
                                   "G photometry flagged" if row["unreliable_g_photometry"] == "true" else None)
            magnitude = number(row["phot_g_mean_mag"]) - sum(factor * colour ** power for power, factor in enumerate(G_MINUS_V))
            combined = (star.get("unresolved_photometry") or {}).get("magnitude_v")
            if brightness is None and combined is not None and magnitude < combined - .05:
                brightness = "brighter than the whole system"
            self.fill(identifier, "apparent_mag", "Gaia DR4 V", round(magnitude, 3), brightness, uncertainty=.05, status="derived", reference="2021A&A...649A...3R",
                      sourceUrl="https://ui.adsabs.harvard.edu/abs/2021A%26A...649A...3R/abstract", section=f"Johnson V from Gaia DR4 {row['source_id']}: G = {number(row['phot_g_mean_mag']):.3f}, BP-RP = {colour:.3f}")

    def sequence_estimates(self):
        """Greyed temperature, radius and mass from M_V, only for stars that every other source leaves without a type or physical value,
        apart from a mass read from a paper."""
        brightness = [row[0] for row in self.sequence]
        for identifier in self.data.blank:
            star, adopted = self.pool[identifier], self.adopted[identifier]
            if any(field in adopted for field in CORE):
                continue
            absolute = star["absolute_mag"]
            if absolute is None and "apparent_mag" in adopted:
                absolute = adopted["apparent_mag"]["value"] - 5 * math.log10(distance(star) / 10)
            if absolute is None:
                continue
            values = [float(np.exp(np.interp(absolute, brightness, [math.log(row[index]) for row in self.sequence]))) for index in (2, 3, 4)]
            name, reason = self.data.gaia.get(identifier), None
            if absolute < SEQUENCE_RANGE[0]:
                reason = "brighter than M_V 4; may be evolved"
            elif absolute >= SEQUENCE_RANGE[1]:
                reason = "too faint for the relation"
            elif name and (self.gaia_orbits.get(name) or name in self.unresolved) and self.light(identifier) == "own":
                reason = "hidden companion shares the light"
            elif (catalogued := self.catalogued_mass(identifier)) and (values[2] < catalogued[0] if catalogued[1] == "m" else abs(math.log(values[2] / catalogued[0])) > .3):
                reason = "contradicts MSC's published or minimum mass"
            for field, value in zip(("temperature_k", "radius_solar", "mass_solar"), values):
                self.fill(identifier, field, "Main-sequence estimate", float(round(value, -1)) if field == "temperature_k" else significant(value, 2), reason, modelled=True,
                          status="model-derived", reference="Pecaut & Mamajek 2013, table of 2022.04.16", sourceUrl=SEQUENCE_URL, scope=SEQUENCE_SCOPE,
                          section=f"Mean dwarf sequence at M_V = {absolute:.2f}")

    def catalogued_mass(self, identifier):
        """MSC's published ("r") or minimum ("m") mass of this component."""
        for row in self.data.subsystems.get(self.data.wds(identifier), []):
            for side in (0, 1):
                if "X" not in row[4] and row[1 + side] == self.data.label[identifier] and row[15 + 2 * side] in "rm" and number(row[14 + 2 * side]):
                    return number(row[14 + 2 * side]), row[15 + 2 * side]
        return None

    def run(self):
        self.unresolved = {row["dr3"] for row in table("gaia-dr4-nss-masses")}
        # Most accurate source first; every later one fills only what is still blank.
        for step in (self.simbad, self.dynamical_masses, self.red_dwarfs, self.reviewed_gaia_v, self.gaia_parameters, self.sequence_estimates):
            step()
        objects = {}
        for identifier, fields in sorted(self.adopted.items()):
            if not fields:
                continue
            sources = sorted({item["source"] for item in fields.values()})
            gaia = self.data.gaia.get(identifier) if any(source.startswith(("Gaia DR4", "Mann")) and "orbit" not in source and "nss" not in source for source in sources) else None
            objects[identifier] = {"expectedName": self.pool[identifier]["name"], "systemId": self.data.system[identifier]["id"], "component": self.data.label[identifier],
                                   **({"gaiaDr3Id": gaia} if gaia else {}), "fields": {field: {key: value for key, value in item.items() if value is not None} for field, item in fields.items()},
                                   "note": f"Blank fields filled from {', '.join(sources)} (2026-12-10)."}
        counts = collections.Counter((item["source"], field) for entry in objects.values() for field, item in entry["fields"].items())
        inputs = [FROZEN / "source-manifest.json", WORK / "orb6-20261009.txt", WORK / "reviewed-dynamical-masses.json", WORK / "catalog-companions-msc.json", *(WORK / "sb9-20240621" / name for name in ("Orbits.dta", "Main.dta", "Alias.dta"))]
        return {"schemaVersion": 1, "reviewedOn": "2026-12-10",
                "policy": "Generated by scripts/author-component-fill.py from catalog-work/component-fill. Only blank fields are filled, from sources of this exact component; light shared with an unresolved companion is never used for luminosity, radius, mass or magnitude.",
                "inputSha256": {str(path.relative_to(ROOT)): sha256(path) for path in inputs}, "objects": objects,
                "adopted": [{"source": source, "field": field, "components": count} for (source, field), count in sorted(counts.items())],
                "withheld": [{"source": source, "field": field, "reason": reason, "components": count} for (source, field, reason), count in sorted(self.held.items())],
                "withheldPairs": sorted(self.held_pairs, key=lambda entry: (entry["pair"], entry["source"]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    plan = Fill().run()
    text = json.dumps(plan, indent=1, ensure_ascii=False) + "\n"
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text() != text:
            raise SystemExit(f"{OUTPUT.relative_to(ROOT)} is stale. Run python3 scripts/author-component-fill.py.")
        return
    OUTPUT.write_text(text)
    print(f"{len(plan['objects'])} components; " + ", ".join(f"{item['source']} {item['field']} {item['components']}" for item in plan["adopted"]))


if __name__ == "__main__":
    main()
