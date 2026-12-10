"""Author all 88 constellation charts from the existing offline source chain."""

import argparse
import csv
import gzip
import hashlib
import json
import math
import re
from collections import defaultdict
from functools import cache
from pathlib import Path

from catalog_sources.precision import calculated_float

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "catalog-work/western-constellation-stars"
CATALOG = ROOT / "src/data/catalogs/western-constellation-stars/stars.csv"
OUTPUT = ROOT / "src/data/constellations"
MASS_MODELS = ROOT / "src/data/mass-models.json"
BOUNDARIES = ROOT / "catalog-work/constellation-charts"
GREEK = dict(zip(
    ("alf", "bet", "gam", "del", "eps", "zet", "eta", "tet", "iot", "kap", "lam", "mu.",
     "nu.", "ksi", "omi", "pi.", "rho", "sig", "tau", "ups", "phi", "chi", "psi", "ome"),
    "αβγδεζηθικλμνξοπρστυφχψω",
))


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


@cache
def mass_models():
    data = json.loads(MASS_MODELS.read_text())
    return data["objects"], data["measured"]


def catalog_object(row):
    physical = ("x_pc", "y_pc", "z_pc", "vx_kms", "vy_kms", "vz_kms", "temperature_k",
                "mass_solar", "luminosity_solar", "radius_solar", "metallicity_dex", "age_gyr", "absolute_mag", "epoch")
    result = {key: float(row[key]) if row[key] else None for key in physical}
    result.update({key: row.get(key) or None for key in ("type", "id", "name", "constellation", "spectral_type", "metallicity_kind", "notes")})
    result["designations"] = list(filter(None, (row.get("designations") or "").split("|")))
    raw = ("ra_deg", "dec_deg", "parallax_mas", "parallax_error_mas", "pm_ra_cosdec_masyr",
           "pm_ra_error_masyr", "pm_dec_masyr", "pm_dec_error_masyr", "radial_velocity_kms", "radial_velocity_error_kms")
    result["raw_astrometry"] = {key: float(row[key]) if row[key] else None for key in raw}
    result["raw_astrometry"].update(epoch=float(row["astrometry_epoch"]), astrometry_ref=row["astrometry_ref"], radial_velocity_ref=row["radial_velocity_ref"] or None)
    # The same split catalog generation applies; system members take theirs from the companion payload.
    models, measured = mass_models()
    if entry := measured.get(row["id"]):
        result["mass_solar"] = entry["value_solar"]
    elif (model := models.get(row["id"])) and result["mass_solar"] in (None, model["value_solar"]):
        result["mass_solar"] = None
        result["stellar_observations"] = {"mass_model": {key: model[key] for key in ("value_solar", "source")}}
    return result


def boundary_order_position(ra_deg, dec_deg):
    """Undo the source's J2000 precession only to identify B1875 contour edges.

    Drawn coordinates always remain the original, sampled J2000 values.
    """
    t = -1.25
    zeta = math.radians((2306.2181 * t + 0.30188 * t ** 2 + 0.017998 * t ** 3) / 3600)
    z = math.radians((2306.2181 * t + 1.09468 * t ** 2 + 0.018203 * t ** 3) / 3600)
    theta = math.radians((2004.3109 * t - 0.42665 * t ** 2 - 0.041833 * t ** 3) / 3600)
    ra, dec = math.radians(ra_deg), math.radians(dec_deg)
    a = math.cos(dec) * math.sin(ra + zeta)
    b = math.cos(theta) * math.cos(dec) * math.cos(ra + zeta) - math.sin(theta) * math.sin(dec)
    c = math.sin(theta) * math.cos(dec) * math.cos(ra + zeta) + math.cos(theta) * math.sin(dec)
    return math.degrees(math.atan2(a, b) + z) % 360, math.degrees(math.asin(c))


@cache
def boundary_inputs():
    manifest = json.loads((BOUNDARIES / "source-manifest.json").read_text())
    for source in manifest["sources"].values():
        if sha256(BOUNDARIES / source["file"]) != source["sha256"]:
            raise ValueError(f"Frozen boundary checksum mismatch: {source['file']}")
    rows = gzip.decompress((BOUNDARIES / "boundaries-j2000.dat.gz").read_bytes()).decode().splitlines()
    vertices = defaultdict(dict)
    for row in rows:
        point = (float(row[:11]), float(row[12:23]))
        name = row[24:28].strip()
        # Some CDS endpoints occur as both original and interpolated samples.
        original = row[29] == "O" or vertices[name].get(point, {}).get("original", False)
        vertices[name][point] = {"ra_deg": point[0], "dec_deg": point[1], "original": original,
                                 "order": boundary_order_position(*point)}
    contours = defaultdict(list)
    for row in (BOUNDARIES / manifest["sources"]["contours"]["file"]).read_text().splitlines():
        contours[row[19:23].strip().upper()].append((float(row[:8]) * 15, float(row[9:18]), row[24:28].strip().upper()))
    unique_vertices = {}
    for name, points in vertices.items():
        # RA-zero corners can repeat with slightly different decimal rounding.
        # Keep the original coordinate when present, without moving any samples.
        unique = []
        for point in sorted(points.values(), key=lambda p: not p["original"]):
            if not any(abs(point["dec_deg"] - p["dec_deg"]) < 0.0001 and
                       abs((point["ra_deg"] - p["ra_deg"] + 180) % 360 - 180) < 0.0001 for p in unique):
                unique.append(point)
        unique_vertices[name] = unique
    return unique_vertices, contours, manifest


def chart_boundaries(abbreviation, center, culture):
    # Serpens is one constellation with two independently closed regions.
    regions = ["SER1", "SER2"] if abbreviation == "Ser" else [abbreviation.upper()]
    result = []
    for region in regions:
        boundaries, manifest = region_boundaries(region, center, culture)
        result.extend(boundaries)
    return result, manifest


def region_boundaries(region, center, culture):
    vertices_by_name, contours, manifest = boundary_inputs()
    vertices = vertices_by_name[region]
    contour = contours[region]
    if not contour or contour[0][:2] != contour[-1][:2]:
        raise ValueError(f"Missing closed boundary contour: {region}")
    names = {c["iau"].upper(): c["common_name"]["native"] for c in culture["constellations"]}
    names.update(SER1="Serpens", SER2="Serpens")
    result = []
    used = set()
    tolerance = 0.001  # Degrees; much smaller than the source's 1-degree sampling.
    for a, b in zip(contour, contour[1:]):
        delta_ra = (b[0] - a[0] + 180) % 360 - 180
        delta_dec = b[1] - a[1]
        if (abs(delta_ra) < tolerance) == (abs(delta_dec) < tolerance):
            raise ValueError(f"Boundary is not a B1875 meridian or parallel: {a}, {b}")
        samples = []
        for index, vertex in enumerate(vertices):
            ra, dec = vertex["order"]
            relative_ra = (ra - a[0] + 180) % 360 - 180
            if abs(delta_ra) < tolerance:
                along, across = (dec - a[1]) / delta_dec, abs(relative_ra)
            else:
                along, across = relative_ra / delta_ra, abs(dec - a[1])
            if across < tolerance and -tolerance <= along <= 1 + tolerance:
                samples.append((along, vertex))
                used.add(index)
        samples.sort(key=lambda sample: sample[0])
        segment = [vertex for _, vertex in samples]
        # The corrected polar tables and some RA-zero corners are marked I.
        # Verify their coordinates against the contour rather than requiring O.
        edge_length = max(abs(delta_ra), abs(delta_dec))
        if len(segment) < 2 or abs(samples[0][0]) * edge_length > tolerance or abs(samples[-1][0] - 1) * edge_length > tolerance:
            raise ValueError(f"Missing sampled boundary endpoints: {region}, {a}, {b}")
        neighbor = b[2]
        result.append({"neighbor": names[neighbor], "neighbor_abbreviation": neighbor,
                       "points": [{"ra_deg": p["ra_deg"], "dec_deg": p["dec_deg"]} for p in reversed(segment)]})
    if len(used) != len(vertices):
        raise ValueError(f"Unmatched boundary samples: {region}, {len(vertices) - len(used)}")
    # Stable winding and starting edge preserve the first chart's authored layout.
    result.reverse()
    start = min(range(len(result)), key=lambda i: math.atan2(result[i]["points"][0]["dec_deg"] - center["dec_deg"],
        ((result[i]["points"][0]["ra_deg"] - center["ra_deg"] + 180) % 360 - 180) * math.cos(math.radians(center["dec_deg"]))))
    result = result[start:] + result[:start]
    if any(a["points"][-1] != b["points"][0] for a, b in zip(result, result[1:] + result[:1])):
        raise ValueError(f"Disconnected sampled boundary: {region}")
    return result, manifest


@cache
def figure_inputs():
    manifest = json.loads((SOURCE / "source-manifest.json").read_text())
    for source in manifest["sources"].values():
        filename = source.get("file", source.get("resultFile"))
        if filename and sha256(SOURCE / filename) != source["sha256"]:
            raise ValueError(f"Frozen source checksum mismatch: {filename}")
    culture = json.loads((SOURCE / "stellarium-western-index.json").read_text())
    with CATALOG.open(newline="") as handle:
        catalog = {row["id"]: row for row in csv.DictReader(handle)}
    with (SOURCE / "hipparcos-v.csv").open(newline="") as handle:
        magnitudes = {int(row["hip"]): float(row["johnson_v"]) for row in csv.DictReader(handle)}
    with (SOURCE / "simbad.csv").open(newline="") as handle:
        identities = {int(match.group(1)): row for row in csv.DictReader(handle)
                      if (match := re.search(r"(?:^|\|)HIP\s+(\d+)(?:\||$)", row["ids"]))}
    return manifest, culture, catalog, magnitudes, identities, sha256(CATALOG)


def author(abbreviation):
    manifest, culture, catalog, magnitudes, identities, catalog_checksum = figure_inputs()
    figure = next(c for c in culture["constellations"] if c.get("iau") == abbreviation)
    # Stellarium can put a style token (e.g. 'thin') before a star polyline.
    polylines = [[hip for hip in line if isinstance(hip, int)] for line in figure["lines"]]
    # Argo Navis remnants (e.g. Carina's spurs to Pipit and Naos) end at a neighbour's star.
    # Shared vertices that close a figure (Sirrah, Elnath) stay; foreign spur tips are dropped.
    name = figure["common_name"]["native"]
    degree = defaultdict(int)
    for line in polylines:
        for a, b in zip(line, line[1:]):
            degree[a] += 1
            degree[b] += 1
    spur_tips = {hip for hip, count in degree.items() if count == 1 and catalog[f"hip-{hip}"]["constellation"] != name}
    polylines = [line for line in ([hip for hip in line if hip not in spur_tips] for line in polylines) if len(line) > 1]
    identifiers = sorted({hip for line in polylines for hip in line})
    stars = []
    for hip in identifiers:
        row = catalog[f"hip-{hip}"]
        designation = re.match(r"\*\s+([a-z.]+)(\d+)?\s+" + abbreviation + r"(?:\s+[A-Z])?$", identities[hip]["main_id"])
        bayer = (GREEK.get(designation[1], "") + (str(int(designation[2])) if designation[2] else "")) if designation else None
        physical = catalog_object(row)
        physical["designations"] = sorted(set(physical["designations"] + [f"HIP {hip}"]))
        stars.append({
            "hip": hip, "name": row["name"],
            "ra_deg": float(row["ra_deg"]), "dec_deg": float(row["dec_deg"]),
            "magnitude_v": magnitudes[hip],
            "bayer": bayer, "object": physical,
        })
    # A spherical mean also works for figures crossing RA=0.
    vectors = [(math.cos(math.radians(s["dec_deg"])) * math.cos(math.radians(s["ra_deg"])),
                math.cos(math.radians(s["dec_deg"])) * math.sin(math.radians(s["ra_deg"])),
                math.sin(math.radians(s["dec_deg"]))) for s in stars]
    x, y, z = (sum(v[i] for v in vectors) for i in range(3))
    slug = name.lower().replace(" ", "-")
    center = {"ra_deg": math.degrees(math.atan2(y, x)) % 360,
              "dec_deg": math.degrees(math.atan2(z, math.hypot(x, y)))}
    boundaries, boundary_source = chart_boundaries(abbreviation, center, culture)
    center = {key: calculated_float(value) for key, value in center.items()}
    data = {
        "schemaVersion": 1, "abbreviation": abbreviation, "name": name,
        "center": center,
        "stars": stars,
        "lines": [[a, b] for line in polylines for a, b in zip(line, line[1:])],
        "boundaries": boundaries,
        "sources": [
            {"label": "Stellarium Western sky culture", "url": manifest["sources"]["stellarium"]["url"],
             "path": "catalog-work/western-constellation-stars/stellarium-western-index.json",
             "sha256": manifest["sources"]["stellarium"]["sha256"]},
            {"label": "Adopted star positions and names", "url": "https://simbad.cds.unistra.fr/simbad/",
             "path": str(CATALOG.relative_to(ROOT)), "sha256": catalog_checksum},
            {"label": "Hipparcos Johnson V magnitudes", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/I/239",
             "path": "catalog-work/western-constellation-stars/hipparcos-v.csv",
             "sha256": manifest["sources"]["hipparcos"]["sha256"]},
            {"label": "CDS / IAU constellation boundaries (J2000)", "url": "https://cdsarc.cds.unistra.fr/viz-bin/cat/VI/49",
             "path": "catalog-work/constellation-charts/boundaries-j2000.dat.gz", "sha256": boundary_source["sources"]["boundaries"]["sha256"],
             "inputs": [{"path": str((BOUNDARIES / boundary_source["sources"][key]["file"]).relative_to(ROOT)),
                         "sha256": boundary_source["sources"][key]["sha256"]}
                        for key in ("contours", "contourDocumentation")]},
        ],
    }
    return OUTPUT / f"{slug}.json", json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Write chart data and the lazy-loader index")
    args = parser.parse_args()
    _, culture, *_ = figure_inputs()
    figures = sorted(culture["constellations"], key=lambda figure: figure["common_name"]["native"])
    if len(figures) != 88 or len({figure["iau"] for figure in figures}) != 88:
        raise ValueError("Expected exactly 88 distinct constellation figures")
    outputs = []
    for figure in figures:
        abbreviation = figure["iau"]
        path, content = author(abbreviation)
        outputs.append((path, content))
    index = "// Generated by scripts/author-constellations.py. Each chart is a separate lazy chunk.\n"
    index += "// Catalog generation writes these copies with readable source texts.\n"
    index += "import type { ConstellationChart } from '../../constellations'\n\n"
    index += "export const constellationCharts = new Map<string, () => Promise<ConstellationChart>>([\n"
    for path, content in outputs:
        name = json.loads(content)["name"]
        index += f"  ['{name}', () => import('../generated/constellation-charts/{path.name}').then((module) => module.default as ConstellationChart)],\n"
    index += "])\n\n// IAU abbreviations label the collapsed Discover sidebar without loading each chart.\n"
    index += "export const constellationAbbreviations = new Map<string, string>([\n"
    for path, content in outputs:
        chart = json.loads(content)
        index += f"  ['{chart['name']}', '{chart['abbreviation']}'],\n"
    index += "])\n"
    outputs.append((OUTPUT / "index.ts", index))
    for path, content in outputs:
        if args.write:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
        elif not path.exists() or path.read_text() != content:
            raise SystemExit(f"Chart differs: {path.relative_to(ROOT)}; regenerate with --write")
    print(f"88 constellation charts {'written' if args.write else 'verified'} with their lazy-loader index")


if __name__ == "__main__":
    main()
