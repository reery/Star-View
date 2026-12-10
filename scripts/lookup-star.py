"""Print every quick source for one star in a single run: python3 scripts/lookup-star.py "ome Lup"

Read-only. Shows what the app ships, SIMBAD, Gaia DR3/DR4 for the star and its co-moving neighbours, AMBRE spectroscopy,
Kervella et al. 2022 and measured diameters. A source that does not answer is reported; only Gaia, which often answers 503 for a moment, gets a second try. See docs/update-star.md.
"""
import csv
import io
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GAIA = "https://gea.esac.esa.int/tap-server/tap/sync"
ESO = "https://archive.eso.org/tap_cat/sync"
SIMBAD = ("https://simbad.idia.ac.za/simbad/sim-tap/sync", "https://simbad.cfa.harvard.edu/simbad/sim-tap/sync")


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
    if text.lstrip().startswith("<"):
        raise ValueError("query rejected")
    return [{key: value for key, value in row.items() if value} for row in csv.DictReader(io.StringIO(text))]


def simbad(query):
    for url in SIMBAD:
        try:
            return tap(url, query, 20)
        except (OSError, ValueError) as error:
            failure = error
    raise failure


def shipped(names):
    """Each catalog row and companion-pool record that carries one of the star's identifiers."""
    wanted = {" ".join(name.split()) for name in names}
    identities = json.loads((ROOT / "src/data/object-designations.json").read_text())["objects"]
    ids = {key for key, entry in identities.items() if wanted & {name for name in entry["designations"] if name.startswith(("HIP ", "HD ", "Gaia DR3 "))}}
    pool = json.loads((ROOT / "src/data/stellar-companions.json").read_text())
    systems = [system for system in pool["systems"] if ids & {item["starId"] for item in system["components"]}]
    ids |= {item["starId"] for system in systems for item in system["components"]}
    skip = {"designations", "notes", "catalog_sources"}
    found = [{key: value for key, value in star.items() if key not in skip and value not in (None, [], "")} for star in pool["stars"] if star["id"] in ids]
    for path in sorted((ROOT / "src/data/catalogs").glob("*/stars.csv")):
        with path.open(newline="") as handle:
            keys = ("id", "name", "spectral_type", "temperature_k", "mass_solar", "luminosity_solar", "radius_solar", "metallicity_dex", "age_gyr", "absolute_mag", "parallax_mas")
            found += [{"catalog": path.parent.name, **{key: row[key] for key in keys if row.get(key)}} for row in csv.DictReader(handle) if row["id"] in ids]
    return [{"system": system["id"], "components": {item["label"]: item["starId"] for item in system["components"]}} for system in systems] + found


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


def kervella(ra, dec):
    text = get("https://vizier.idia.ac.za/viz-bin/asu-tsv", 20, **{"-source": "J/A+A/657/A7", "-c": f"{ra:.5f}{dec:+.5f}", "-c.rs": 120, "-out.all": ""})
    rows, header = [], None
    for line in text.splitlines():
        cells = [cell.strip() for cell in line.split("\t")]
        if cells[0] == "_r":
            header = cells
        elif header and len(cells) == len(header) and cells[0].replace(".", "").isdigit():
            row = dict(zip(header, cells))
            rows.append({key: row[key] for key in ("EDR3-Source", "Name", "Sep", "LinSep", "dVtan", "e_dVtan", "Vesc", "TotSc", "Bnd", "snrPMaH2EG3b") if row.get(key)})
    return [row for row in rows if len(row) > 2]


def diameters(names):
    wanted = {name.replace(" ", "").lower() for name in names if name.startswith(("HD ", "HIP ", "HR "))}
    return [row for row in csv.DictReader(io.StringIO(get("https://jmdc.jmmc.fr/export_csv", 40))) if (row["ID1"] or "").replace(" ", "").lower() in wanted]


def main():
    name = " ".join(sys.argv[1:]).replace("'", "''") or sys.exit(__doc__)
    star = simbad("SELECT oid, main_id, otype, ra, dec, sp_type, sp_bibcode, plx_value, plx_err, plx_bibcode, pmra, pmdec, rvz_radvel, rvz_err, rvz_bibcode, ids "
                  f"FROM basic JOIN ident ON ident.oidref = oid JOIN ids ON ids.oidref = oid WHERE id = '{name}'")
    if not star:
        sys.exit(f"SIMBAD does not know {name}")
    star, names = star[0], star[0].pop("ids").split("|")
    oid, ra, dec, parallax, pmra, pmdec = (float(star.get(key, 0)) for key in ("oid", "ra", "dec", "plx_value", "pmra", "pmdec"))
    jobs = {"In the app": (shipped, names),
            "SIMBAD photometry": (simbad, f"SELECT filter, flux, flux_err, bibcode FROM flux WHERE oidref = {oid:.0f}"),
            "SIMBAD spectroscopy": (simbad, f"SELECT TOP 10 teff, log_g, fe_h, bibcode FROM mesFe_h WHERE oidref = {oid:.0f} ORDER BY bibcode DESC"),
            "Gaia DR4 and co-moving neighbours": (gaia, "gaiadr4", ra, dec, parallax, pmra, pmdec),
            "Gaia DR3 and co-moving neighbours": (gaia, "gaiadr3", ra, dec, parallax, pmra, pmdec),
            "AMBRE spectra (check OBJECT)": (ambre, ra, dec), "Kervella et al. 2022 companions": (kervella, ra, dec), "Measured diameters (JMDC)": (diameters, names)}
    print("## SIMBAD\n", star, "\n", " | ".join(" ".join(item.split()) for item in names if item.startswith(("HIP", "HD ", "Gaia DR3", "WDS", "** "))))
    with ThreadPoolExecutor() as pool:
        futures = {title: pool.submit(*job) for title, job in jobs.items()}
        for title, future in futures.items():
            print(f"\n## {title}")
            try:
                print(*(future.result() or ["none"]), sep="\n")
            except (OSError, ValueError, KeyError) as error:
                print(f"no answer ({error}); skip it")


if __name__ == "__main__":
    main()
