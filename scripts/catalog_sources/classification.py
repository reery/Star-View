"""Conservative physical labels from a record's own spectral classification."""

import json
import re
from functools import cache
from pathlib import Path

ULTRACOOL_TYPES = Path(__file__).resolve().parents[2] / "catalog-work/shared-enrichment/reviewed-ultracool-types.json"
DWARF_SEQUENCE = Path(__file__).resolve().parents[2] / "catalog-work/component-fill/mean-dwarf-sequence.txt"
# A dwarf this much brighter than the mean dwarf sequence is no dwarf: an unresolved twin adds 0.75 mag, and fast
# rotation, emission and evolution on the main sequence stay well below it. Giants reach absolute V 3.5 at most.
DWARF_EXCESS_MAG = 3.0
GIANT_ABSOLUTE_V = 3.5


@cache
def dwarf_absolute_v():
    """Absolute V of the Pecaut-Mamajek mean dwarf sequence, by spectral class letter: sorted (subtype, M_V)."""
    header, rows = None, {}
    for line in DWARF_SEQUENCE.read_text().splitlines():
        parts = line.split()
        if line.startswith("#SpT") and header is None:
            header = parts
        elif header and (match := re.match(r"([OBAFGKM])(\d(?:\.\d+)?)V\s", line)) and len(parts) > header.index("Mv"):
            try:
                rows.setdefault(match[1], []).append((float(match[2]), float(parts[header.index("Mv")])))
            except ValueError:
                continue
    return {letter: sorted(values) for letter, values in rows.items()}


def contradicted_dwarf_class(spectral_type, absolute_mag):
    """The type without its luminosity class V when the star's absolute V rules out a dwarf, else None.

    Old HD and Michigan classifications label some giants V: HD 148513 (K3V) has absolute V -0.24, 6.7 mag above a
    K3 dwarf. No replacement class is inferred.
    """
    spectrum = re.sub(r"\s+", "", spectral_type or "")
    match = re.match(r"(d?([OBAFGKM])(\d(?:\.\d+)?)(?:/\d(?:\.\d+)?)?)V:?(?![I])", spectrum)
    if not match or absolute_mag is None or absolute_mag > GIANT_ABSOLUTE_V:
        return None
    points = dwarf_absolute_v().get(match[2], [])
    subtype = float(match[3])
    expected = next((low_v + (high_v - low_v) * (subtype - low) / (high - low) for (low, low_v), (high, high_v) in zip(points, points[1:])
                     if low <= subtype <= high and high > low), next((value for number, value in points if number == subtype), None))
    if expected is None or absolute_mag > expected - DWARF_EXCESS_MAG:
        return None
    return match[1] + spectrum[match.end():], expected


def late_low_mass(otype, spectral_type):
    """A SIMBAD low-mass star (LM*) from M7 on, or unclassified: SIMBAD also gives LM* to young brown dwarfs there."""
    return otype == "LM*" and not re.match(r"\s*(?:d/sd|sd|esd|usd|d)?\s*([OBAFGK]|M[0-6](?![0-9]))", spectral_type or "")


@cache
def ultracool_review():
    return json.loads(ULTRACOOL_TYPES.read_text())


def simbad_brown_dwarf(otype, spectral_type, main_id=""):
    """Whether a SIMBAD object type makes a brown dwarf. LM* means a low-mass star, but SIMBAD also gives it to some
    known brown dwarfs near the hydrogen-burning limit (Eta Tel B, LP 944-20): LM* from M7 on is a star only when
    the UltracoolSheet review (author-ultracool-types.py) finds a field age."""
    if otype == "BD*":
        return True
    return late_low_mass(otype, spectral_type) and " ".join(main_id.split()) not in ultracool_review()["stars"]


def spectral_labels(row):
    spectrum = re.sub(r"\s+", "", row.get("spectral_type") or "")
    if row["type"] in {"brown_dwarf", "sub_brown_dwarf"}:
        match = re.match(r"([LTY])\d", spectrum)
        return [f"{match[1]}-type"] if match else []
    if row["type"] != "star":
        return []
    # An aggregate spectrum does not establish one star's evolutionary class.
    unknown_companion = spectrum.endswith("+") and not re.search(r"(?:Ia|f)\+$", spectrum)
    if re.search(r"\+(?:[OBAFGKMLTY]|D[A-Z]|W[NC])", spectrum) or unknown_companion:
        return []
    if re.match(r"W[NCOR]\d", spectrum):
        return ["Wolf–Rayet"]
    classes = {"I": "Supergiant", "Ia": "Supergiant", "Iab": "Supergiant", "Ib": "Supergiant",
               "II": "Bright giant", "III": "Giant", "IV": "Subgiant",
               "V": "Main-sequence", "VI": "Subdwarf"}
    # Temperature ranges can still have an explicit, unambiguous luminosity
    # class. Conversely IV-V / II/III are not exact evolutionary classes.
    luminosity = r"(Iab|Ia|Ib|III|IV|VII|VI|II|V|I)(?:ab|a|b)?"
    pattern = (r"[OBAFGKM]\d(?:\.\d+)?(?:[-/](?:[OBAFGKM])?\d(?:\.\d+)?)?"
               r"[m?:+-]*\(?" + luminosity + r"(?:[-/]" + luminosity + r")?\)?")
    for match in re.finditer(pattern, spectrum):
        tail = spectrum[match.end():]
        if re.match(r"(?:[-/](?:I|V)|[IV])", tail):
            continue
        label = classes.get(match[1])
        if match[2] and classes.get(match[2]) != label:
            continue
        if label:
            return [label + (" candidate" if "?" in spectrum or tail.startswith(":") else "")]
    return []


# SIMBAD secondary types also repeat literature misclassifications. Withhold a
# class the record's own type or spectrum rules out; sourceTypes keeps the code.
EVOLVED = {
    "Red giant", "Asymptotic giant branch", "Horizontal-branch", "Carbon star", "S-type star", "Symbiotic star",
    "Long-period variable", "Mira variable", "Semiregular variable", "Red supergiant", "Yellow supergiant",
    "Blue supergiant", "Evolved supergiant", "Cepheid variable", "Classical Cepheid", "Type II Cepheid",
    "RV Tauri variable", "RR Lyrae variable", "R Coronae Borealis variable", "Hot subdwarf", "Wolf–Rayet",
}
SUPERGIANTS = {"Red supergiant", "Yellow supergiant", "Blue supergiant", "Evolved supergiant"}
PRE_MAIN_SEQUENCE = {"T Tauri", "Herbig Ae/Be", "Orion variable", "FU Orionis variable", "Young stellar object", "Pre-main-sequence"}
# Classes defined for a spectral range: Herbig Ae/Be, Delta Scuti, Beta Cephei, Alpha² CVn.
SPECTRAL_RANGE = {"Herbig Ae/Be": "BAF", "Delta Scuti variable": "AF", "Beta Cephei variable": "OB", "Alpha² CVn variable": "BAF",
                  "Cepheid variable": "FGK", "Classical Cepheid": "FGK", "Type II Cepheid": "FGK", "RR Lyrae variable": "AF", "Mira variable": "KM"}
INTERACTING = {"Cataclysmic variable", "Nova", "Symbiotic star", "X-ray binary", "Low-mass X-ray binary", "High-mass X-ray binary"}


def contradicted(label, row, simbad_id=""):
    """True when the record's own object type or single-star spectrum rules out a SIMBAD class."""
    base = label.removesuffix(" candidate")
    if row["type"] in {"white_dwarf", "brown_dwarf", "sub_brown_dwarf"}:
        # No star is as cool as a T or Y dwarf; UltracoolSheet supplies the type a record lacks.
        cool = re.match(r"(?:esd|usd|sd|d)?[TY]", re.sub(r"\s+", "", row.get("spectral_type") or "")) or " ".join(simbad_id.split()) in ultracool_review()["brownDwarfs"]
        return base in EVOLVED | PRE_MAIN_SEQUENCE | INTERACTING | set(SPECTRAL_RANGE) | {"Chemically peculiar"} or (base == "Low-mass star" and bool(cool))
    if row["type"] != "star":
        # SIMBAD files the stars of NGC 2264 in one record with their nebula.
        return row["type"] == "hii_region" and base == "Spectroscopic binary"
    # A bare trailing "+" only notes an unseen companion; a named second spectrum is composite.
    spectrum = re.sub(r"\s+", "", row.get("spectral_type") or "").removesuffix("+")
    if "+" in spectrum:
        return False
    match = re.match(r"(?:esd|usd|sd|d)?([OBAFGKMLTY])", spectrum)
    letter = match[1] if match else None
    # Sub-classes (IIIb, Iab) and abundance notes (VFe-0.8, IIIFe-0.5, IIIBa0.5) follow the class directly.
    classes = set(re.findall(r"(?<![A-Za-z])(III|II|IV|I|VI|V)(?:ab|a|b)?(?![IVab])", re.sub(r"^[a-z]*[OBAFGKM][\d.]*", "", spectrum)))
    magnitude, luminosity = (float(row[field]) if row.get(field) else None for field in ("absolute_mag", "luminosity_solar"))
    # Giants and subgiants are brighter than M_V = +5 and 0.1 solar luminosities.
    faint = magnitude is not None and magnitude > 5 or luminosity is not None and luminosity < 0.1
    dwarf = faint or bool(re.match(r"(?:esd|usd|sd|d)[OBAFGKM]", spectrum)) or (
        classes <= {"IV", "V", "VI"} and bool(classes & {"V", "VI"})
        # A G-M "dwarf" brighter than M_V = +4 has a doubtful class; do not judge it.
        and not (letter in {"G", "K", "M"} and magnitude is not None and magnitude < 4))
    # Hot subdwarfs are subluminous (M_V of about +3 to +6).
    if base == "Hot subdwarf" and magnitude is not None and magnitude < 2:
        return True
    if base in EVOLVED and dwarf:
        return True
    # A giant, subgiant or dwarf luminosity class rules out a supergiant class.
    if base in SUPERGIANTS and classes and classes <= {"III", "IV", "V", "VI"}:
        return True
    if base in SPECTRAL_RANGE and letter and letter not in SPECTRAL_RANGE[base]:
        return True
    if base == "Chemically peculiar" and dwarf and (letter in {"K", "M"} or faint):
        return True
    # Solar-type main-sequence stars in these catalogs are past the pre-main-sequence stage.
    return base in PRE_MAIN_SEQUENCE and letter in {"F", "G", "K"} and classes == {"V"}


# Labels that add nothing beside a more specific one, following the SIMBAD
# hierarchy and the VSX variability classes.
PULSATING = {
    "Cepheid variable", "Classical Cepheid", "Type II Cepheid", "RR Lyrae variable", "Delta Scuti variable",
    "Beta Cephei variable", "Gamma Doradus variable", "RV Tauri variable", "Long-period variable",
    "Mira variable", "Semiregular variable",
}
IMPLIED_BY = {
    "Supergiant": {"Red supergiant", "Yellow supergiant", "Blue supergiant", "Evolved supergiant"},
    "Giant": {"Red giant", "Asymptotic giant branch"},
    "Horizontal-branch": {"RR Lyrae variable"},
    "Emission-line star": {"Be star", "Herbig Ae/Be", "Wolf–Rayet"},
    "Chemically peculiar": {"Alpha² CVn variable", "R Coronae Borealis variable"},
    "Young stellar object": {"T Tauri", "Herbig Ae/Be", "Orion variable"},
    "X-ray binary": {"Low-mass X-ray binary", "High-mass X-ray binary"},
    "Cataclysmic variable": {"Nova"},
    "Neutron star": {"Pulsar"},
    "Cepheid variable": {"Classical Cepheid", "Type II Cepheid"},
    "Long-period variable": {"Mira variable", "Semiregular variable"},
    "Pulsating variable": PULSATING,
    "Rotating variable": {"Alpha² CVn variable", "BY Draconis variable", "RS CVn variable", "Ellipsoidal variable"},
    "Eruptive variable": {"Flare star", "FU Orionis variable", "Orion variable", "R Coronae Borealis variable"},
}
# Variable classes whose names do not say "variable".
VARIABLE_CLASSES = {"Classical Cepheid", "Type II Cepheid", "Eclipsing binary", "Nova", "Flare star"}


# GCVS variability types (Samus et al. 2017) as card labels; a trailing ":" marks an uncertain type.
GCVS_TYPES = {
    **dict.fromkeys(("DCEP", "DCEPS", "DCEP(B)", "DCEPS(B)"), "Classical Cepheid"), **dict.fromkeys(("CEP", "CEP(B)"), "Cepheid variable"),
    **dict.fromkeys(("CW", "CWA", "CWB"), "Type II Cepheid"), **dict.fromkeys(("RR", "RRAB", "RRC", "RR(B)"), "RR Lyrae variable"),
    "M": "Mira variable", **dict.fromkeys(("SR", "SRA", "SRB", "SRC", "SRD", "SRS"), "Semiregular variable"),
    **dict.fromkeys(("L", "LB", "LC"), "Irregular variable"), **dict.fromkeys(("DSCT", "DSCTC"), "Delta Scuti variable"),
    **dict.fromkeys(("BCEP", "BCEPS"), "Beta Cephei variable"), "GDOR": "Gamma Doradus variable",
    **dict.fromkeys(("ACV", "ACVO"), "Alpha² CVn variable"), "BY": "BY Draconis variable", "RS": "RS CVn variable",
    **dict.fromkeys(("UV", "UVN"), "Flare star"), **dict.fromkeys(("E", "EA", "EB", "EW"), "Eclipsing binary"),
    "ELL": "Ellipsoidal variable", "RCB": "R Coronae Borealis variable", **dict.fromkeys(("RV", "RVA", "RVB"), "RV Tauri variable"),
    "FU": "FU Orionis variable", "GCAS": "Eruptive variable", **dict.fromkeys(("IN", "INA", "INB", "INT", "INS"), "Orion variable"),
    **dict.fromkeys(("N", "NA", "NB", "NC", "NL", "NR"), "Nova"), "ZAND": "Symbiotic star", "ROT": "Rotating variable",
}


def gcvs_labels(kind):
    """Card labels of a GCVS type, and whether GCVS firmly lists the star as constant. Alternatives (A|B) assign nothing."""
    labels, constant = [], False
    for part in kind.split("+"):
        code = part.removesuffix(":")
        # "CST:" is only a suspicion of constancy, too weak against later detections.
        if part == "CST":
            constant = True
        elif code == "CST":
            continue
        elif "|" not in code and code in GCVS_TYPES:
            labels.append(GCVS_TYPES[code] + (" candidate" if part.endswith(":") else ""))
    return labels, constant


def gcvs_contradicted(label, gcvs, constant):
    """A SIMBAD class that the star's GCVS entry rules out: any variability once GCVS lists the star as constant,
    or a pulsation class beside another one from GCVS."""
    base = label.removesuffix(" candidate")
    # Eclipses are often found after a GCVS "constant" entry (Delta Cas by Hipparcos); they stay.
    if constant:
        return base != "Eclipsing binary" and (base in PULSATING | VARIABLE_CLASSES or "variable" in base.lower())
    # A GCVS RS CVn or BY Dra binary is detached and chromospherically active; it has no accreting white dwarf (UX Ari).
    if base == "Cataclysmic variable" and {"RS CVn variable", "BY Draconis variable"} & set(gcvs):
        return True
    definite = {other for other in gcvs if other in PULSATING}
    # A broader GCVS class (CEP) still allows its subclasses (Type II Cepheid), and a broader SIMBAD class its GCVS subclass.
    related = {base} | IMPLIED_BY.get(base, set()) | {other for other in definite if base in IMPLIED_BY.get(other, set())}
    return base in PULSATING and bool(definite) and not related & definite


def implied(label, others):
    if label == "Variable star":
        return any(other in VARIABLE_CLASSES or "variable" in other.lower() and other != label for other in others)
    return bool(IMPLIED_BY.get(label, set()) & others)


def prune_subtypes(labels):
    """Drop a candidate once confirmed, and a broad class beside a more specific one that is at least as certain."""
    confirmed = {label for label in labels if not label.endswith(" candidate")}
    bases = {label.removesuffix(" candidate") for label in labels}
    return [label for label in labels if not (
        implied(label, confirmed) if label in confirmed
        else label.removesuffix(" candidate") in confirmed or implied(label.removesuffix(" candidate"), bases))]
