"""Print every quick source for one star in a single run: python3 scripts/lookup-star.py "ome Lup"

Read-only by default. Try Sesame and then the local catalog if the SIMBAD service is unavailable.
See docs/update-star.md for the source and review rules.
"""
import argparse
import csv
import io
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException
from pathlib import Path
from xml.etree import ElementTree

from catalog_sources.lookup_report import report

ROOT = Path(__file__).resolve().parents[1]
GAIA = "https://gea.esac.esa.int/tap-server/tap/sync"
ESO = "https://archive.eso.org/tap_cat/sync"
MIRRORS = {"Harvard": "cfa.harvard.edu", "IDIA": "idia.ac.za"}


def get(url, timeout, **query):
    with urllib.request.urlopen(url + ("?" + urllib.parse.urlencode(query) if query else ""), timeout=timeout) as reply:
        return reply.read().decode("utf-8", "replace")


def tap(url, query, timeout=45):
    arguments = dict(REQUEST="doQuery", LANG="ADQL", FORMAT="csv", QUERY=query)
    try:
        text = get(url, timeout, **arguments)
    except urllib.error.HTTPError as error:
        if url != GAIA or error.code != 503:
            raise
        time.sleep(5)
        text = get(url, timeout, **arguments)
    if not text.strip() or text.lstrip().startswith("<") or "," not in text.splitlines()[0]:
        raise ValueError("query rejected")
    return [{key: value for key, value in row.items() if value} for row in csv.DictReader(io.StringIO(text))]


def fetch(options):
    """Try another endpoint on failure. A successful empty query is still an answer."""
    attempts = []
    for label, function, *args in options:
        start = time.monotonic()
        try:
            rows = function(*args)
        except (OSError, HTTPException, ValueError, KeyError, ElementTree.ParseError, csv.Error) as error:
            status = "timeout" if "timed out" in str(error).lower() else str(error) or type(error).__name__
            rows = None
        else:
            status = "no match" if not rows else f"{len(rows)} row" + ("s" if len(rows) > 1 else "")
        attempts.append(f"{label} {status} ({time.monotonic() - start:.1f}s)")
        if rows is not None:
            return rows, attempts
    return None, attempts


def sesame(domain, name):
    url = f"https://vizier.{domain}/viz-bin/nph-sesame/-oxI/S?" + urllib.parse.quote(name, safe="")
    root = ElementTree.fromstring(get(url, 7))
    matches = root.findall("./Target/Resolver")
    if len(matches) != 1 or "simbad" not in matches[0].get("name", "").lower():
        raise ValueError("no unique SIMBAD resolution")
    resolver = matches[0]
    fields = {"main_id": "oname", "otype": "otype", "ra": "jradeg", "dec": "jdedeg", "plx_value": "plx/v",
              "plx_err": "plx/e", "plx_bibcode": "plx/r", "pmra": "pm/pmRA", "pmdec": "pm/pmDE",
              "rvz_radvel": "Vel/v", "rvz_err": "Vel/e", "rvz_bibcode": "Vel/r", "sp_type": "spType"}
    row = {key: value.strip() for key, path in fields.items() if (value := resolver.findtext(path))}
    if not row.get("main_id") or not (0 <= float(row["ra"]) < 360 and -90 <= float(row["dec"]) <= 90):
        raise ValueError("missing name or invalid position")
    for key in ("plx_value", "pmra", "pmdec", "rvz_radvel", "rvz_err", "plx_err"):
        if key in row and not math.isfinite(float(row[key])):
            del row[key]
    row["ids"] = "|".join([row["main_id"], *(alias.text.strip() for alias in resolver.findall("alias") if alias.text)])
    row["resolver"] = "Sesame"
    return [row]


def simbad_options(query, name=None):
    options = []
    for mirror, domain in MIRRORS.items():
        url = f"https://simbad.{domain}/simbad/sim-tap/sync"
        options.append((mirror + " TAP", tap, url, query, 5 if name else 15))
    if name:
        options.extend((mirror + " Sesame", sesame, domain, name) for mirror, domain in MIRRORS.items())
    return options


def shipped(ids):
    """Catalog and companion records, including the other members of matching systems."""
    pool = json.loads((ROOT / "src/data/stellar-companions.json").read_text())
    systems = [system for system in pool["systems"] if ids & {item["starId"] for item in system["components"]}]
    ids = ids | {item["starId"] for system in systems for item in system["components"]}
    skip = {"designations", "notes", "catalog_sources"}
    found = [{key: value for key, value in star.items() if key not in skip and value not in (None, [], "")} for star in pool["stars"] if star["id"] in ids]
    for path in sorted((ROOT / "src/data/catalogs").glob("*/stars.csv")) + [ROOT / "src/data/stars.csv"]:
        with path.open(newline="") as handle:
            keys = ("id", "name", "spectral_type", "temperature_k", "mass_solar", "luminosity_solar", "radius_solar", "metallicity_dex", "metallicity_kind", "age_gyr", "absolute_mag", "radial_velocity_kms",
                    "ra_deg", "dec_deg", "parallax_mas", "pm_ra_cosdec_masyr", "pm_dec_masyr")
            found += [{"catalog": path.parent.name, **{key: row[key] for key in keys if row.get(key)}} for row in csv.DictReader(handle) if row["id"] in ids]
    # The app moves track-based masses out of the measured field when loading a catalog.
    masses = json.loads((ROOT / "src/data/mass-models.json").read_text())
    for star in found:
        if measured := masses["measured"].get(star["id"]):
            star["mass_solar"] = measured["value_solar"]
        elif model := masses["objects"].get(star["id"]):
            if model.get("fills_blank") or float(star.get("mass_solar") or 0) == model["value_solar"]:
                star.pop("mass_solar", None)
                star.setdefault("stellar_observations", {})["mass_model"] = model
    return [{"system": system["id"], "wdsId": system.get("wdsId"), "components": {item["label"]: item["starId"] for item in system["components"]}} for system in systems] + found


def gaia(release, ra, dec, parallax, pmra, pmdec):
    """The star and its neighbours within 2 arcmin at a similar distance and motion."""
    extra = {"gaiadr3": ", radial_velocity, radial_velocity_error, non_single_star", "gaiadr4": ", tentative_parallax_bias, astrometry_origin, unreliable_astrometry"}[release]
    rows = tap(GAIA, f"SELECT source_id, ra, dec, parallax, parallax_error, pmra, pmdec, ruwe, phot_g_mean_mag, bp_rp{extra} FROM {release}.gaia_source "
                     f"WHERE 1 = CONTAINS(POINT(ra, dec), CIRCLE({ra}, {dec}, 0.0334)) AND parallax > 0")
    motion = math.hypot(pmra, pmdec)
    rows = [row for row in rows if abs(float(row["parallax"]) - parallax) < max(.15 * parallax, 1) and
            math.hypot(float(row["pmra"]) - pmra, float(row["pmdec"]) - pmdec) < max(.2 * motion, 5)]
    if not rows:
        return []
    ids = ",".join(row["source_id"] for row in rows)
    columns = {"gaiadr3": ("astrophysical_parameters", "teff_gspphot, azero_gspphot, mh_gspphot, radius_flame, lum_flame, mass_flame, flags_flame, teff_gspspec, mh_gspspec, flags_gspspec"),
               "gaiadr4": ("ap_xp", "teff_gspphot, azero_gspphot, mh_gspphot, distance_gspphot, radius_flame, lum_flame, mass_flame, flags_flame")}[release]
    physical = {row["source_id"]: row for row in tap(GAIA, f"SELECT source_id, {columns[1]} FROM {release}.{columns[0]} WHERE source_id IN ({ids})")}
    for row in rows:
        row.update(physical.get(row["source_id"], {}))
        row["separation_arcsec"] = round(math.hypot((float(row["ra"]) - ra) * math.cos(math.radians(dec)), float(row["dec"]) - dec) * 3600, 2)
        if row.get("tentative_parallax_bias"):
            row["parallax_corrected"] = round(float(row["parallax"]) - float(row["tentative_parallax_bias"]), 4)
    return sorted(rows, key=lambda row: float(row["phot_g_mean_mag"]))


def ambre(ra, dec):
    """AMBRE positions are the telescope's, up to a few arcminutes off, so check OBJECT."""
    width = .06 / math.cos(math.radians(dec))
    return [{"table": table, **row} for table in ("AMBRE_V1", "AMBRE_HARPS_V1", "AMBRE_UVES_V1") for row in
            tap(ESO, f"SELECT OBJECT, TEFF, ERR_EXT_TEFF, LOG_G, ERR_EXT_LOG_G, M_H, ERR_EXT_M_H, VRAD, ERR_VRAD, SNR, CHI2_FLAG FROM safcat.{table} "
                     f"WHERE RAJ2000 BETWEEN {ra - width} AND {ra + width} AND DEJ2000 BETWEEN {dec - .06} AND {dec + .06}")][:8]


def vizier(domain, catalog, required, **params):
    """ASU-TSV can return several tables, each with its own header, units and dash rule."""
    text = get(f"https://vizier.{domain}/viz-bin/asu-tsv", 12, **{"-source": catalog, **params})
    if re.search(r"^#(?:INFO\s+)?Error", text, re.I | re.M):
        raise ValueError("catalog query rejected")
    lines = text.splitlines()
    rows, found = [], False
    for index, line in enumerate(lines):
        if index < 2 or "-" not in line or line.strip("-\t "):
            continue
        header = [key.strip() for key in lines[index - 2].split("\t")]
        if required.isdisjoint(header):
            continue
        found = True
        for record in lines[index + 1:]:
            if not record.strip() or record.startswith("#"):
                break
            cells = [cell.strip() for cell in record.split("\t")]
            if len(cells) != len(header):
                raise ValueError("malformed catalog row")
            rows.append({key: value for key, value in zip(header, cells) if value})
    if not found and not re.search(r"^#RESOURCE=[ \t]*$", text, re.M):
        raise ValueError("invalid catalog response")
    return rows


def vizier_options(function, *args):
    return [(mirror + " VizieR", function, domain, *args) for mirror, domain in MIRRORS.items()]


def kervella(domain, ra, dec):
    return vizier(domain, "J/A+A/657/A7", {"EDR3-Source", "GaiaEDR3"},
                  **{"-c": f"{ra:.5f}{dec:+.5f}", "-c.rs": 120, "-out.all": "", "-out.add": "_r"})


def wds(domain, identifier):
    return [row for row in vizier(domain, "B/wds/wds", {"WDS"}, WDS=identifier) if row.get("WDS") == identifier]


def gaia_dr3_fallback(domain, identifier):
    # This is an exact-source astrometry check only. No neighbourhood or physical-parameter search.
    fields = {"Source": "source_id", "Plx": "parallax", "e_Plx": "parallax_error", "pmRA": "pmra",
              "pmDE": "pmdec", "RUWE": "ruwe", "RV": "radial_velocity", "e_RV": "radial_velocity_error"}
    rows = vizier(domain, "I/355/gaiadr3", {"Source"}, Source=identifier, **{"-out": ",".join(fields)})
    return [{"catalog": "I/355/gaiadr3", **{fields[k]: v for k, v in row.items() if k in fields}}
            for row in rows if row.get("Source") == identifier]


def diameters(wanted):
    return [row for row in csv.DictReader(io.StringIO(get("https://jmdc.jmmc.fr/export_csv", 40))) if (row["ID1"] or "").replace(" ", "").lower() in wanted]


def local_lookup(name, identities, attempts):
    matches = [key for key, entry in identities.items()
               if name in (key, entry.get("name"), entry.get("simbadId"), *entry["designations"])]
    if len(matches) != 1:
        reason = "Multiple local matches" if matches else "No local match"
        print(" → ".join(attempts), file=sys.stderr)
        sys.exit(f"{reason} for {name}. Try a unique catalog identifier or retry when SIMBAD is available.")
    target = matches[0]
    entry = identities[target]
    names = [entry.get("name") or name, entry.get("simbadId") or name, *entry["designations"]]
    records = shipped({target})
    # The system may include several components. Only use the matched object's astrometry.
    record = next((row for row in records if row.get("id") == target and (row.get("raw_astrometry") or row.get("ra_deg"))), {})
    print(f"Using local catalog entry {target}. Skipping SIMBAD photometry and spectroscopy.", file=sys.stderr)
    return {target}, records, names, record.get("raw_astrometry") or record


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("name", nargs="+", help="Star name or catalog designation")
    parser.add_argument("--raw", action="store_true", help="Print source records before the comparison")
    parser.add_argument("--apply", action="store_true", help="Fill eligible blank fields of an exact SIMBAD component and validate the catalog")
    args = parser.parse_args()
    name = " ".join(args.name).strip() or sys.exit(__doc__)
    errors = []
    quoted = name.replace("'", "''")
    print(f"Looking up {name} in SIMBAD…", file=sys.stderr)
    query = ("SELECT oid, main_id, otype, ra, dec, sp_type, sp_bibcode, plx_value, plx_err, plx_bibcode, pmra, pmdec, rvz_radvel, rvz_err, rvz_bibcode, ids "
             f"FROM basic JOIN ident ON ident.oidref = oid JOIN ids ON ids.oidref = oid WHERE id = '{quoted}'")
    status = {}
    rows, status["SIMBAD identity"] = fetch(simbad_options(query, name))
    if rows == []:
        sys.exit(f"SIMBAD does not know {name}. " + " → ".join(status["SIMBAD identity"]))
    if rows and (len(rows) != 1 or not (rows[0].get("resolver") or rows[0].get("oid", "").isdigit())):
        sys.exit("SIMBAD did not return one identifiable object. Use a unique catalog identifier.")

    identities = json.loads((ROOT / "src/data/object-designations.json").read_text())["objects"]
    jobs = {}
    if rows is None:
        ids, records, names, source = local_lookup(name, identities, status["SIMBAD identity"])
        fields = ("ra_deg", "dec_deg", "parallax_mas", "pm_ra_cosdec_masyr", "pm_dec_masyr")
    else:
        source = rows[0]
        names = source.pop("ids", source.get("main_id") or name).split("|")
        wanted = {" ".join(alias.split()) for alias in names}
        main_id = " ".join(source.get("main_id", "").split())
        ids = {key for key, entry in identities.items()
               if (main_id and " ".join((entry.get("simbadId") or "").split()) == main_id)
               or any(alias.startswith(("HIP ", "HD ", "Gaia DR3 ")) and alias in wanted for alias in entry["designations"])}
        records = shipped(ids)
        fields = ("ra", "dec", "plx_value", "pmra", "pmdec")
        if args.raw:
            print("## SIMBAD\n", source, "\n", " | ".join(" ".join(item.split()) for item in names if item.startswith(("HIP", "HD ", "Gaia DR3", "WDS", "** "))))
        if source.get("resolver") == "Sesame":
            errors.append("Sesame supplied the identity. SIMBAD photometry and spectroscopy were skipped.")
        else:
            oid = int(source["oid"])
            jobs["SIMBAD photometry"] = simbad_options(f"SELECT filter, flux, flux_err, bibcode FROM flux WHERE oidref = {oid}")
            jobs["SIMBAD spectroscopy"] = simbad_options(f"SELECT TOP 10 teff, log_g, fe_h, bibcode FROM mesFe_h WHERE oidref = {oid} ORDER BY bibcode DESC")

    if args.raw:
        print("\n## In the app")
        print(*(records or ["none"]), sep="\n", flush=True)
    ra, dec, parallax, pmra, pmdec = (float(source[key]) if source.get(key) not in (None, "") else None for key in fields)
    if ra is None or dec is None:
        errors.append("Missing coordinates. Skipping Gaia, AMBRE and Kervella.")
    else:
        if None in (parallax, pmra, pmdec) or parallax <= 0:
            errors.append("Missing parallax or proper motion. Skipping Gaia co-moving searches.")
        else:
            for release in ("DR4", "DR3"):
                jobs[f"Gaia {release} and co-moving neighbours"] = [("ESA", gaia, "gaia" + release.lower(), ra, dec, parallax, pmra, pmdec)]
            dr3 = {match[1] for alias in names if (match := re.fullmatch(r"Gaia DR3\s+(\d+)", alias.strip()))}
            if len(dr3) == 1:
                jobs["Gaia DR3 and co-moving neighbours"] += vizier_options(gaia_dr3_fallback, dr3.pop())
        jobs["AMBRE spectra (check OBJECT)"] = [("ESO", ambre, ra, dec)]
        jobs["Kervella 2022"] = vizier_options(kervella, ra, dec)
    aliases = set(names)
    if len(ids) == 1:
        aliases.update(identities[next(iter(ids))]["designations"])
    wds_ids = {match[1] for alias in aliases if (match := re.fullmatch(r"WDS\s+J?(\d{5}[+-]\d{4})[A-Za-z0-9, -]*", alias.strip()))}
    wds_ids.update(row["wdsId"] for row in records if row.get("wdsId"))
    for identifier in sorted(wds_ids):
        jobs[f"WDS {identifier}"] = vizier_options(wds, identifier)
    wanted = {name.replace(" ", "").lower() for name in names if name.startswith(("HD ", "HIP ", "HR "))}
    if wanted:
        jobs["Measured diameters (JMDC)"] = [("JMDC", diameters, wanted)]
    else:
        errors.append("Skipped JMDC (no HD, HIP or HR identifier).")
    results = {}
    print("Checking other sources…", file=sys.stderr)
    with ThreadPoolExecutor() as pool:
        futures = {title: pool.submit(fetch, options) for title, options in jobs.items()}
        for title, future in futures.items():
            items, status[title] = future.result()
            if items is not None:
                results[title] = items
                if args.raw:
                    print(f"\n## {title}")
                    print(*(items or ["none"]), sep="\n")
    try:
        report(ROOT, name, ids, identities, records, source if rows else {}, names, results, errors, args.apply, status)
    except (ValueError, KeyError) as error:
        sys.exit(f"Could not compare source records ({error}). Use --raw to inspect the lookup.")


if __name__ == "__main__":
    main()
