"""Review whether SIMBAD low-mass stars (LM*) from M7 on are stars or brown dwarfs, using UltracoolSheet.

SIMBAD gives LM* to very-low-mass stars and to some young brown dwarfs. At field ages (0.5-7 Gyr) the main sequence
ends near L2 (about 2,100 K), so a field-age M7-M9.5 dwarf is a star and a young one a brown dwarf. UltracoolSheet's
evolutionary masses for field objects (about 70-100 MJup, +/-25) straddle the limit and do not decide.

An LM* row becomes a star when its single UltracoolSheet row (exact identifiers only) shows no youth evidence, has an
M7-M9.5 type and either a field age (field gravity alone floors the age at 300 Myr, so it counts only up to M8.5) or a
system age whose evolutionary mass lies more than 3 sigma above the hydrogen-burning limit. Every other row keeps
the brown-dwarf type. An LM* row without an UltracoolSheet row is a star when its CNS5 Gaia colour is bluer than an
M6.5 dwarf (BP-RP below 4.50) and its absolute G lies within 1 mag of the dwarf sequence at that colour: a brown
dwarf is that warm only while very young, when it lies well above the sequence. LP 623-40, typed dM7 but with the
colour and brightness of an M5.5 dwarf, had 0.15 solar masses from its absolute K. An LM* row that UltracoolSheet types T or Y is listed as a brown dwarf: no star is that cool,
so its SIMBAD low-mass-star class is withheld from its subtypes.

Usage: author-ultracool-types.py [--check] | --refresh <UltracoolSheet - Main.csv> <UltracoolSheet - FundamentalProperties.csv>
"""

import argparse
import csv
import io
import json
import math
import re
from functools import cache
from pathlib import Path

from catalog_sources.classification import late_low_mass
from catalog_sources.snapshots import canonical_json, sha256, verify_sha256

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "catalog-work/shared-enrichment/ultracool-types"
OUTPUT = ROOT / "catalog-work/shared-enrichment/reviewed-ultracool-types.json"
SIMBAD = ["catalog-work/nearest-1000/simbad.csv", "catalog-work/nearest-5000/simbad.csv",
          "catalog-work/star-systems/catalog-companions-simbad.csv", "catalog-work/star-systems/naked-eye-components-simbad-20261120.csv"]
RECORD = "https://zenodo.org/records/15802304"
# Frozen file: (original file in the Zenodo record, its SHA-256, columns kept).
ORIGINALS = {
    "ucs-main.csv": ("UltracoolSheet - Main.csv", "2307303072ebf729be6e7af6ec67c0a9feed6c2ab6f0adb35444bfab5724a184",
                     ["name", "name_simbadable", "name_simbad", "designation_2mass", "identifiers_simbad", "literature_flag",
                      "spt_opt", "ref_spt_opt", "spt_ir", "ref_spt_ir", "age_category", "age_category_justification", "youth_evidence"]),
    "ucs-fundamental.csv": ("UltracoolSheet - FundamentalProperties.csv", "06c0e0940d114395d6c36ac8969c658c2a1a2695862ba5619ee3870d457bfed8",
                            ["name", "age_category", "evo_model_name", "mass_evo", "mass_evo_err"]),
}
FIELD_AGES = {"Field", "FIeld"}  # UltracoolSheet spells one row "FIeld".
HYDROGEN_BURNING_LIMIT_MJUP = 78.5  # 0.075 solar masses
CNS5 = ROOT / "catalog-work/nearest-1000/cns5.dat"
SEQUENCE = ROOT / "catalog-work/component-fill/mean-dwarf-sequence.txt"
WARMEST_BROWN_DWARF_BP_RP = 4.50  # M6.5V
SEQUENCE_WIDTH_MAG = 1.0


def normalized(value):
    return " ".join((value or "").split())


def candidates():
    """SIMBAD LM* rows from M7 on, keyed by main identifier, with all their identifiers."""
    rows = {}
    for path in SIMBAD:
        for row in csv.DictReader((ROOT / path).open()):
            if late_low_mass(row["otype"], row["sp_type"]):
                rows[normalized(row["main_id"])] = (row["sp_type"], {normalized(name) for name in [row["main_id"], *row["ids"].split("|")] if name})
    return rows


def matches(ucs_rows, aliases):
    return [row for row in ucs_rows if aliases & {normalized(name) for name in [row["name"], row["name_simbadable"], row["name_simbad"],
                                                                                 row["designation_2mass"], *row["identifiers_simbad"].split("|")] if name}]


def cns5_photometry():
    """Gaia DR3 id -> (CNS5 id, BP-RP, absolute G) from the frozen CNS5 table (byte ranges from its ReadMe)."""
    rows = {}
    for line in CNS5.read_text().splitlines():
        fields = [line[start - 1:end].strip() for start, end in ((1, 4), (28, 46), (130, 148), (362, 371), (395, 404), (428, 437))]
        if all(fields) and "-" not in fields[2:]:
            cns5_id, gaia_id, parallax, g, bp, rp = fields[0], fields[1], *map(float, fields[2:])
            if parallax > 0:
                rows[gaia_id] = (cns5_id, round(bp - rp, 3), round(g + 5 * math.log10(parallax / 100), 3))
    return rows


@cache
def sequence_points():
    """(BP-RP, absolute G) of the Pecaut-Mamajek K and M dwarf sequence, bluest first."""
    header, points = None, []
    for line in SEQUENCE.read_text().splitlines():
        parts = line.split()
        if line.startswith("#SpT") and header is None:
            header = parts
        elif header and re.match(r"[KM]\d(?:\.\d)?V\s", line) and len(parts) > max(header.index("Bp-Rp"), header.index("M_G")):
            try:
                points.append((float(parts[header.index("Bp-Rp")]), float(parts[header.index("M_G")])))
            except ValueError:
                continue
    return sorted(points)


def sequence_absolute_g(bp_rp):
    """Absolute G of the dwarf sequence at a BP-RP up to M6.5V, interpolated linearly."""
    points = sequence_points()
    for (c0, g0), (c1, g1) in zip(points, points[1:]):
        if c0 <= bp_rp <= c1 <= WARMEST_BROWN_DWARF_BP_RP:
            return g0 + (g1 - g0) * (bp_rp - c0) / (c1 - c0)
    return None


def field_dwarf(aliases, photometry):
    """CMD evidence that an object without an UltracoolSheet row is a field M dwarf bluer than M6.5."""
    gaia = [photometry[name.removeprefix("Gaia DR3 ")] for name in aliases if name.startswith("Gaia DR3 ") and name.removeprefix("Gaia DR3 ") in photometry]
    if len(gaia) != 1:
        return None
    cns5_id, bp_rp, absolute_g = gaia[0]
    expected = sequence_absolute_g(bp_rp) if bp_rp < WARMEST_BROWN_DWARF_BP_RP else None
    if expected is None or abs(absolute_g - expected) > SEQUENCE_WIDTH_MAG:
        return None
    return {"cns5": cns5_id, "bpRp": bp_rp, "absoluteG": absolute_g, "sequenceAbsoluteG": round(expected, 2)}


def refresh(main_path, fundamental_path):
    for path, (name, digest, _) in zip((main_path, fundamental_path), ORIGINALS.values()):
        verify_sha256(path, digest)
    lists = candidates()
    main = list(csv.DictReader(main_path.open()))
    kept = [row for row in main if any(matches([row], aliases) for _, aliases in lists.values())]
    names = {normalized(row["name"]) for row in kept}
    fundamental = [row for row in csv.DictReader(fundamental_path.open()) if normalized(row["name"]) in names]
    SOURCES.mkdir(parents=True, exist_ok=True)
    for filename, rows in (("ucs-main.csv", kept), ("ucs-fundamental.csv", fundamental)):
        columns = ORIGINALS[filename][2]
        text = io.StringIO()
        writer = csv.DictWriter(text, columns, lineterminator="\n", extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
        (SOURCES / filename).write_text(text.getvalue())
    manifest = {"dataset": "UltracoolSheet v2.1.0, Zenodo record 15802304 (2025-07-03)", "record": RECORD,
                "selection": "Rows sharing an exact identifier with a SIMBAD LM* row from M7 on in the frozen nearest-1000, nearest-5000 and companion snapshots; listed columns only.",
                "files": {filename: {"original": name, "originalSha256": digest, "columns": columns, "sha256": sha256(SOURCES / filename)}
                          for filename, (name, digest, columns) in ORIGINALS.items()}}
    (SOURCES / "source-manifest.json").write_text(canonical_json(manifest))


def decide(row, simbad_type, fundamental):
    """A star's evidence, or the reason the row keeps its brown-dwarf type."""
    if row["youth_evidence"] != "N":
        return None, "youth evidence or none recorded"
    spectral = next((value for value in (row["spt_opt"], row["spt_ir"], simbad_type) if value and value != "null"), "")
    evidence = {"ultracoolSheet": row["name"], "spectralType": spectral, "ageCategory": row["age_category"]}
    # A system age gives a mass precise enough to decide whatever the spectral type.
    if row["age_category_justification"] == "system_age":
        if fundamental and fundamental["mass_evo"] not in ("", "NaN"):
            mass, error = float(fundamental["mass_evo"]), float(fundamental["mass_evo_err"])
            if mass - 3 * error > HYDROGEN_BURNING_LIMIT_MJUP:
                return {**evidence, "massMjup": mass, "massErrorMjup": error, "evolutionaryModel": fundamental["evo_model_name"]}, None
        return None, "age does not decide"
    match = re.match(r"\s*(?:d/sd|d)?M(\d(?:\.\d+)?)(?!\d)", spectral)
    if not match or not 7 <= float(match[1]) < 10:
        return None, "not an M7-M9.5 dwarf"
    if row["age_category"] in FIELD_AGES or (row["age_category"] == "FLD-G" and float(match[1]) < 9):
        return evidence, None
    return None, "age does not decide"


def build():
    manifest = json.loads((SOURCES / "source-manifest.json").read_text())
    for filename, entry in manifest["files"].items():
        verify_sha256(SOURCES / filename, entry["sha256"])
    ucs = list(csv.DictReader((SOURCES / "ucs-main.csv").open()))
    fundamental = {normalized(row["name"]): row for row in csv.DictReader((SOURCES / "ucs-fundamental.csv").open())}
    photometry = cns5_photometry()
    stars, brown_dwarfs, kept = {}, {}, {}
    for main_id, (simbad_type, aliases) in sorted(candidates().items()):
        rows = matches(ucs, aliases)
        if not rows and (evidence := field_dwarf(aliases, photometry)):
            stars[main_id] = {**evidence, "spectralType": simbad_type}
            continue
        if len(rows) != 1:
            reason = "no UltracoolSheet row" if not rows else "several UltracoolSheet rows"
        else:
            row = rows[0]
            spectral, reference = next(((row[f"spt_{band}"], row[f"ref_spt_{band}"]) for band in ("opt", "ir") if row[f"spt_{band}"] not in ("", "null")), ("", ""))
            if re.match(r"\s*(?:sd|esd|usd|d)?[TY]", spectral):
                brown_dwarfs[main_id] = {"ultracoolSheet": row["name"], "spectralType": spectral, "reference": reference,
                                         "photometric": "photSpT" in row["literature_flag"]}
            evidence, reason = decide(row, simbad_type, fundamental.get(normalized(row["name"])))
            if evidence:
                stars[main_id] = evidence
                continue
        kept[reason] = kept.get(reason, 0) + 1
    return {"schemaVersion": 1, "source": manifest["dataset"], "sourceUrl": manifest["record"], "policy": __doc__.split("\n\n")[1].replace("\n", " "),
            "keptBrownDwarf": dict(sorted(kept.items())), "stars": stars, "brownDwarfs": brown_dwarfs}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="Compare the reviewed file without writing it")
    parser.add_argument("--refresh", nargs=2, type=Path, metavar=("MAIN", "FUNDAMENTAL"), help="Freeze the matching rows of the two UltracoolSheet files")
    args = parser.parse_args()
    if args.refresh:
        refresh(*args.refresh)
    review = build()
    content = canonical_json(review)
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text() != content:
            raise SystemExit("UltracoolSheet types are stale. Run python3 scripts/author-ultracool-types.py.")
    else:
        OUTPUT.write_text(content)
        print(f"{len(review['stars'])} SIMBAD LM* rows from M7 on reviewed as stars")


if __name__ == "__main__":
    main()
