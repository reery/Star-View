"""Gaia DR4 for nearby binaries and planets of the nearest-neighbors and nearest-100 catalogs (decided 2026-12-05).

Three adoptions, each from frozen ESA rows:
  - A resolved pair's common parallax (gaiadr4.nss_resolved_pair) for both members, where our records place the two stars at
    different distances or DR4 cannot fit either star alone. The pair processing applies no parallax-bias correction
    (Gaia DR4 resolved-pairs paper, arXiv:2612.05719, sect. 5.1); the primary's tentative_parallax_bias is subtracted, as for
    every other DR4 parallax. DPAC's own per-star refits (gaiadr4.nearest_stars_dynamics) are frozen as a cross-check.
  - Gaia DR4 radial velocities that replace much less precise values, where the RVS fit is clean (renormalised gof below 4
    when given) and no companion lies inside the RVS window.
  - The Gaia DR4 orbit inclination of a known radial-velocity planet, which turns its minimum mass into a true mass.
  - The nearest-100 refresh from DPAC's per-star refits (gaiadr4.nearest_stars_dynamics, Gaia Collaboration, Kervella et al.
    2026, arXiv:2612.03619), whose parallaxes are already bias-corrected. Each star takes the jerk model when its jerk is
    significant (>= 3 sigma), else the acceleration model when its acceleration is, else the linear model. A reviewed system
    takes its most precise member's value for every member, when all members agree within 3 sigma, Hipparcos agrees within
    3 sigma and the value is at least 20% more precise than every current one; other records are judged alone by the same rule.
    Pairs with a resolved-pair parallax keep it. Radial velocities, proper motions and model physical values are reported, not adopted.
Unconfirmed DR4 planet candidates are recorded as held, not shown (user decision, 2026-12-05).

  python3 catalog-work/gaia-dr4/nearby-systems.py --fetch   query ESA (Gaia) and the VizieR IDIA mirror (Hipparcos); freeze the rows
  python3 catalog-work/gaia-dr4/nearby-systems.py           write the report and the adoption files from the frozen rows
"""

import argparse
import csv
import io
import json
import math
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import pilot  # noqa: E402

DATE = "2026-12-05"
PAIRS = HERE / "nearby-systems-resolved-pair-20261205"
DR4 = HERE / "nearby-systems-gaia-dr4-20261205"
NEAREST = HERE / "nearby-systems-nearest-stars-20261205"
PLANETS = HERE / "nearby-systems-planets-20261205"
HIPPARCOS = HERE / "nearby-systems-hipparcos-20261205"
REPORT = HERE / "nearby-systems-20261205.json"
ADOPTED_PARALLAXES = HERE / "adopted-parallaxes-20261205.json"
ADOPTED_VELOCITIES = HERE / "adopted-radial-velocities-20261205.json"
ADOPTED_PLANETS = HERE / "adopted-planet-orbits-20261205.json"
CATALOG = ROOT / "src/data/catalogs/nearest-100/stars.csv"
EARLIER = (HERE / "adopted-parallaxes-20261203.json", HERE / "adopted-parallaxes-20261204.json")
NASA_PLANETS = ROOT / "catalog-work/nearby-planets/planets.csv"

# Resolved pairs: DR4 primary source -> our records, primary first. Secondaries without a Gaia DR3 ID of their own take their
# identity from the pair; the frozen DR4 row confirms the separation and a magnitude that fits the record.
SYSTEMS = {
    "6412596012147286784": ("eps Ind B", ["10pc-0042"], ["10pc-0043"]),
    "660597997696173440": ("EI Cnc", ["10pc-0113"], ["10pc-0114"]),
    "6439125097427143808": ("SCR J1845-6357", ["10pc-0063"], ["10pc-0064"]),
    "2007876324466455040": ("Kruger 60", ["10pc-0061"], ["10pc-0062"]),
    "5140693571158739840": ("Luyten 726-8", ["luyten-726-8-a"], ["luyten-726-8-b"]),
}
# Reviewed by hand before adoption (2026-12-05).
REVIEWS = {
    "Kruger 60": "DR2 fitted each star alone (A 249.39 +/- 0.17, B 249.97 +/- 0.74 mas) and DR3 published no parallax for either. "
                 "The DR4 pair solution models the 44-year orbit's curvature (jerk). It agrees with Hipparcos 2007 (249.94 +/- 1.87 mas) "
                 "and Hipparcos 1997 (249.52 +/- 3.03 mas) within 1.5 sigma, and with DPAC's own jerk refits of A and B in "
                 "nearest_stars_dynamics. Adopted under the rule approved on 2026-12-03 (DR4 agrees with Hipparcos within 3 sigma).",
    "Sirius": "Sirius A is too bright for Gaia; the DR4 jerk refit of Sirius B gives the system parallax. It agrees with Hipparcos "
              "2007 (379.21 +/- 1.58 mas) within 0.9 sigma and with the replaced system value of Bond et al. 2017 (378.9 +/- 1.4 mas, "
              "a mean of ground-based and Hipparcos parallaxes) within 1.3 sigma. Bond et al.'s dynamical masses keep their scope at "
              "378.9 mas.",
    "Luyten 726-8": "The replaced system distance, 371.92 +/- 0.42 mas (Kervella et al. 2022, adopted by GRAVITY Collaboration 2024), "
                    "is the weighted mean of the EDR3 parallaxes of A (367.71 +/- 0.74) and B (373.84 +/- 0.50), which disagree by "
                    "7 sigma (RUWE above 10). The DR4 pair solution fits the 26-year orbit with a jerk term and agrees with Kervella "
                    "et al. 2016 (373.70 +/- 2.70 mas) within 1.1 sigma and with DPAC's own jerk refits of A and B. The published "
                    "GRAVITY masses keep their scope at 371.92 mas; a 0.3% smaller parallax would raise them by 1%, inside their errors.",
}
# Records whose position and velocity rest on a reviewed system parallax rather than their own parallax column
# (GRAVITY Collaboration 2024 / Kervella et al. 2022), so the DR4 distance scales from it.
SYSTEM_POSITION_PARALLAX = {"Luyten 726-8": 371.92, "Sirius": 378.9}
# The parallax a shared system velocity rests on, where it differs from the position's: Sirius's common motion is computed from
# Sirius A's Hipparcos astrometry (reviewed-constellation-motion.json).
SYSTEM_VELOCITY_PARALLAX = {"Sirius": 379.21}
# Hipparcos parallaxes that describe the system (an unresolved pair, or the primary of a wide one).
SYSTEM_HIP = {"Kruger 60": "110893", "Sirius": "32349", "61 Cyg": "104217", "70 Oph": "88601", "Ross 614": "30920"}
# Reviewed systems for the nearest_stars_dynamics refresh: our records and their DR4 sources. Records without a Gaia DR3 ID of
# their own are matched by DPAC's common name, which the build checks.
NEAREST_SYSTEMS = {
    "Sirius": {"sirius-a": None, "sirius-b": ("2947050466531873024", "Sirius B")},
    "61 Cyg": {"10pc-0029": ("1872046609345556480", "61 Cyg A"), "10pc-0030": ("1872046574983497216", "61 Cyg B")},
    "GJ 1245": {"10pc-0087": ("2079074130463898624", "GJ 1245 A"), "10pc-0088": ("2079073928615525760", "GJ 1245 C"),
                "10pc-0089": ("2079073928612821760", "GJ 1245 B")},
    "70 Oph": {"10pc-0115": ("4468557611984384512", "70 Oph A"), "10pc-0116": ("4468557611977674496", "70 Oph B")},
    "Ross 614": {"10pc-0066": ("3117120863523946368", "V577 Mon A"), "10pc-0067": ("3117120863525952000", "V577 Mon B")},
    "Wolf 424": {"10pc-0074": ("3902874650602495232", "FL Vir A"), "10pc-0075": ("3902874650601954816", "FL Vir B")},
}
NEAREST_PRECISION_GAIN = 0.8
# Records whose motion is a reviewed compact-system velocity shared by all members.
SHARED_VELOCITY = {"10pc-0066", "10pc-0067", "10pc-0074", "10pc-0075", "10pc-0087", "10pc-0088", "10pc-0089"}
VELOCITY_CANDIDATES = {"10pc-0061", "10pc-0063", "10pc-0113", "10pc-0065"}
# A companion inside the RVS window with more than about 6% of the flux (3 mag) blends the spectrum.
RVS_COMPANION_ARCSEC = 1.8
RVS_COMPANION_DELTA_G = 3
GOF_LIMIT = 4
PLANET_HOSTS = {"76868614540049408": "10pc-0077", "2603090003484152064": "10pc-0091", "5140693571158739840": "luyten-726-8-a",
                "2552928187080872832": "10pc-0073", "470826482637310848": "10pc-0129", "6412595290592307840": "10pc-0040"}
# DR4's known_system names for planets the NASA Exoplanet Archive already lists.
KNOWN_PLANETS = {"GJ9066": "GJ 9066 c", "GJ876": "GJ 876 b", "epsIndA": "eps Ind A b"}
CANDIDATE_REVIEW = ("Held: unconfirmed Gaia DR4 exoplanet candidate. Candidates are not shown in the app (user decision, 2026-12-05); "
                    "revisit when a candidate is confirmed and the NASA Exoplanet Archive lists it.")


def freeze(stem, query, text, note):
    stem.with_suffix(".adql").write_text(f"-- {note} Retrieved {DATE} from {pilot.GAIA_TAP}, CSV.\n{query}\n")
    stem.with_suffix(".csv").write_text(text)


def earlier_adoptions():
    """Parallaxes adopted before 2026-12-05, by record: the values the records ship now."""
    return {identifier: {**item, "decidedOn": payload["decidedOn"]} for path in EARLIER for payload in [json.loads(path.read_text())]
            for item in payload["objects"] for identifier in item["starIds"]}


def records():
    pilot_report = json.loads((HERE / "pilot-20261203.json").read_text())["objects"]
    baseline = {item["id"]: item for item in json.loads((HERE / "baseline-20261203.json").read_text())["objects"]}
    rows = {row["id"] for row in csv.DictReader(CATALOG.open())}
    result = {}
    for item in pilot_report:
        if "nearest100" not in item["results"] or item["id"] not in rows:
            continue
        result[item["id"]] = {"name": item["name"], "current": item["current"], "dr4SourceId": item["results"]["nearest100"].get("dr4SourceId"),
                              "gaiaDr3": str(baseline[item["id"]]["identifiers"].get("Gaia DR3", "")) or None}
    return result


def fetch():
    listed = lambda ids: ",".join(sorted(ids))
    query = f"SELECT * FROM gaiadr4.nss_resolved_pair WHERE source_id IN ({listed(SYSTEMS)})"
    text = pilot.tap(query)
    freeze(PAIRS, query, text, "Gaia DR4 resolved-pair solutions of the reviewed nearby systems.")
    pairs = list(csv.DictReader(io.StringIO(text)))
    known = records()
    ids = {row[key] for row in pairs for key in ("source_id", "source_id_secondary")}
    ids |= {known[identifier]["dr4SourceId"] for identifier in VELOCITY_CANDIDATES}
    query = ("SELECT source_id, ref_epoch, ra, dec, parallax, parallax_error, ruwe, astrometry_origin, unreliable_astrometry, "
             "tentative_parallax_bias, phot_g_mean_mag, radial_velocity_origin, radial_velocity, radial_velocity_error, rv_nb_transits, "
             "rv_renormalised_gof, rv_invalid_reason, has_systemic_rv, rv_assumed_sb2, fraction_double_lined, winning_source_id_astro "
             f"FROM gaiadr4.gaia_source WHERE source_id IN ({listed(ids)})")
    freeze(DR4, query, pilot.tap(query), "Gaia DR4 rows of the pair members and the radial-velocity candidates.")
    ids |= {member[0] for system in NEAREST_SYSTEMS.values() for member in system.values() if member}
    dr3 = {item["gaiaDr3"] for item in known.values() if item["gaiaDr3"]}
    query = ("SELECT source_id, dr3_source_id, common_name, model_type, parallax, parallax_error, tentative_parallax_bias, accel_tan_snr, "
             "jerk_tan_snr, rv_spect, rv_spect_tot_error, rv_ref, mass, mass_ref, radius, radius_ref, teff, teff_ref "
             f"FROM gaiadr4.nearest_stars_dynamics WHERE source_id IN ({listed(ids)}) OR dr3_source_id IN ({listed(dr3)})")
    freeze(NEAREST, query, pilot.tap(query), "DPAC's per-star refits (bias-corrected parallaxes) of the nearest-100 stars and the pair members.")
    hosts = listed(PLANET_HOSTS)
    parts = [
        ("gaia_exoplanet_candidates", f"SELECT * FROM gaiadr4.gaia_exoplanet_candidates WHERE source_id IN ({hosts})"),
        ("nss_two_body_orbit", "SELECT source_id, solution_type, significance, period, period_error, eccentricity, eccentricity_error, "
                               "inclination, inclination_error, semi_major_axis, semi_major_axis_error, parallax, flags "
                               f"FROM gaiadr4.nss_two_body_orbit WHERE source_id IN ({hosts})"),
        ("nss_multiple_orbits", "SELECT source_id, solution_type, significance, period, period_error, eccentricity, eccentricity_error, "
                                "inclination, inclination_error, semi_major_axis, semi_major_axis_error, parallax, flags "
                                f"FROM gaiadr4.nss_multiple_orbits WHERE source_id IN ({hosts})"),
        ("nss_masses", f"SELECT source_id, m1, m2, m2_lower, m2_upper, combination_method, flag FROM gaiadr4.nss_masses WHERE source_id IN ({hosts})"),
    ]
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["table", "source_id", "values"])
    for table, query in parts:
        for row in csv.DictReader(io.StringIO(pilot.tap(query))):
            writer.writerow([table, row.pop("source_id"), json.dumps(row, sort_keys=True)])
    freeze(PLANETS, ";\n".join(query for _, query in parts), out.getvalue(),
           "Gaia DR4 exoplanet candidates and orbit solutions of planet hosts in the nearest-100 catalog; values as JSON per row.")
    url = f"{pilot.VIZIER}?-source=I/311/hip2&-out=HIP,Plx,e_Plx,Sn&HIP={','.join(sorted(SYSTEM_HIP.values()))}"
    lines = [line for line in urllib.request.urlopen(url, timeout=300).read().decode().splitlines() if line.split("\t")[0].strip().isdigit()]
    HIPPARCOS.with_suffix(".csv").write_text("\n".join(["HIP,Plx,e_Plx,Sn"] + [",".join(part.strip() for part in line.split("\t")) for line in lines]) + "\n")
    HIPPARCOS.with_suffix(".txt").write_text(f"Hipparcos 2007 (van Leeuwen 2007, I/311/hip2) rows, retrieved {DATE} from the VizieR IDIA mirror (CDS is down):\n{url}\n")
    print(f"{len(pairs)} pairs, {len(ids)} DR4 sources, Hipparcos {len(lines)} rows")


def pair_results(known, dr4, nearest, hipparcos, aliases, earlier):
    report, adopted = {}, []
    for row in pilot.rows(PAIRS.with_suffix(".csv")):
        name, primaries, secondaries = SYSTEMS[row["source_id"]]
        members = primaries + secondaries
        bias = pilot.number(dr4[row["source_id"]]["tentative_parallax_bias"])
        bias_origin = "gaia_source"
        if bias is None:
            # The primary has no astrometry of its own in gaia_source; DPAC's nearby-star table gives its bias.
            bias = pilot.number(nearest[(row["source_id"], "jrk")]["tentative_parallax_bias"])
            bias_origin = "nearest_stars_dynamics"
        published, error = pilot.number(row["parallax"]), pilot.number(row["parallax_error"])
        corrected = published - bias
        problems = []
        if row["solution_type"].startswith("Optical"):
            problems.append(f"{row['solution_type']} is not a bound pair")
        if row["flags"] not in ("", "0"):
            problems.append(f"flags {row['flags']}")
        secondary = dr4[row["source_id_secondary"]]
        hip = hipparcos.get(SYSTEM_HIP.get(name))
        hip_agreement = hip and pilot.agreement(corrected, error, pilot.number(hip["Plx"]), pilot.number(hip["e_Plx"]))
        if hip and abs(hip_agreement) > pilot.AGREE_SIGMA:
            problems.append("disagrees with the system's Hipparcos 2007 parallax")
        comparisons = {}
        for identifier in members:
            item = known[identifier]
            source = row["source_id"] if identifier in primaries else row["source_id_secondary"]
            refit = nearest.get((source, "jrk"))
            comparisons[identifier] = {
                "name": item["name"], "dr4SourceId": source, "current": item["current"]["parallaxMas"], "currentError": item["current"]["parallaxErrorMas"],
                "agreesWithCurrentSigma": pilot.agreement(corrected, error, item["current"]["parallaxMas"], item["current"]["parallaxErrorMas"]),
                "nearestStarsJerk": refit and {"parallaxMas": pilot.number(refit["parallax"]),
                                               "parallaxErrorMas": pilot.number(refit["parallax_error"])}}
            if item["current"]["parallaxErrorMas"] is not None and error >= item["current"]["parallaxErrorMas"]:
                problems.append(f"not more precise than {item['name']}'s current value")
        outcome = "held" if problems else "adopted"
        report[name] = {"outcome": outcome, "reasons": problems, "solutionType": row["solution_type"], "separationArcsec": round(pilot.number(row["separation"]) / 1000, 3),
                        "secondaryG": pilot.number(secondary["phot_g_mean_mag"]), "publishedParallaxMas": published, "parallaxErrorMas": error,
                        "tentativeParallaxBiasMas": bias, "biasFrom": bias_origin, "correctedParallaxMas": round(corrected, 4),
                        "hipparcos2007": hip and {"hip": hip["HIP"], "parallaxMas": pilot.number(hip["Plx"]), "parallaxErrorMas": pilot.number(hip["e_Plx"]),
                                                  "solution": hip["Sn"], "agreesSigma": hip_agreement},
                        "review": REVIEWS.get(name), "members": comparisons}
        if problems:
            continue
        for identifier in members:
            item, comparison = known[identifier], comparisons[identifier]
            entry = {
                "starIds": sorted({identifier, *aliases.get(identifier, [])}), "name": item["name"], "set": f"resolved pair {name}",
                "dr3SourceId": item["gaiaDr3"], "dr4SourceId": comparison["dr4SourceId"],
                "identityRule": "rule 2 (primary); pair member" if identifier in primaries else "pair member of the rule 2 primary",
                "astrometryOrigin": f"nss_resolved_pair {row['solution_type']} with {row['source_id_secondary'] if identifier in primaries else row['source_id']}",
                "parallaxMas": round(corrected, 4), "parallaxErrorMas": round(error, 4), "publishedParallaxMas": round(published, 4),
                "tentativeParallaxBiasMas": round(bias, 4), "ruwe": None,
                "agreesWithHipparcosSigma": hip_agreement or None,
                "agreesWithReplacedSigma": comparison["agreesWithCurrentSigma"],
                "replaces": {"parallaxMas": item["current"]["parallaxMas"], "parallaxErrorMas": item["current"]["parallaxErrorMas"], "astrometryRef": item["current"]["ref"]}}
            if name in SYSTEM_POSITION_PARALLAX:
                entry["positionParallaxMas"] = SYSTEM_POSITION_PARALLAX[name]
            if name in REVIEWS:
                entry["review"] = REVIEWS[name]
            if identifier in earlier:
                entry["supersedes"] = earlier[identifier]["decidedOn"]
            adopted.append(entry)
    return report, adopted


def velocity_results(known, dr4, pairs):
    companions = {source: (float(row["separation"]) / 1000, abs(float(dr4[row["source_id"]]["phot_g_mean_mag"]) - float(dr4[row["source_id_secondary"]]["phot_g_mean_mag"])))
                  for row in pairs for source in (row["source_id"], row["source_id_secondary"])}
    report, adopted = {}, []
    for identifier in sorted(VELOCITY_CANDIDATES):
        item = known[identifier]
        row = dr4[item["dr4SourceId"]]
        value, error, gof = pilot.number(row["radial_velocity"]), pilot.number(row["radial_velocity_error"]), pilot.number(row["rv_renormalised_gof"])
        problems = []
        if gof is not None and gof >= GOF_LIMIT:
            problems.append(f"rv_renormalised_gof {gof:.1f}: the spectra do not fit one constant velocity")
        separation, contrast = companions.get(item["dr4SourceId"], (math.inf, math.inf))
        if separation < RVS_COMPANION_ARCSEC and contrast < RVS_COMPANION_DELTA_G:
            problems.append(f"companion {separation:.2f} arcsec away and {contrast:.1f} mag fainter in G, inside the RVS window")
        if row["rv_assumed_sb2"] == "true" or row["rv_invalid_reason"] not in ("", "0"):
            problems.append("flagged RVS solution")
        if error * 2 > item["current"]["rvErrorKms"]:
            problems.append("not clearly more precise than the current value")
        report[identifier] = {"name": item["name"], "outcome": "held" if problems else "adopted", "reasons": problems,
                              "current": {key: item["current"][key] for key in ("rvKms", "rvErrorKms", "rvRef")},
                              "dr4": {"radialVelocityKms": value, "errorKms": error, "transits": int(row["rv_nb_transits"]), "renormalisedGof": gof},
                              "agreesWithCurrentSigma": pilot.agreement(value, error, item["current"]["rvKms"], item["current"]["rvErrorKms"])}
        if not problems:
            adopted.append({"starIds": [identifier], "name": item["name"], "dr4SourceId": item["dr4SourceId"],
                            "radialVelocityKms": round(value, 3), "radialVelocityErrorKms": round(error, 3), "transits": int(row["rv_nb_transits"]),
                            "renormalisedGof": gof, "replaces": {"radialVelocityKms": item["current"]["rvKms"],
                                                                 "radialVelocityErrorKms": item["current"]["rvErrorKms"], "radialVelocityRef": item["current"]["rvRef"]}})
    return report, adopted


def planet_results(known):
    rows = {}
    for row in pilot.rows(PLANETS.with_suffix(".csv")):
        rows.setdefault((row["table"], row["source_id"]), []).append(json.loads(row["values"]))
    nasa = {row["pl_name"]: row for row in csv.DictReader(NASA_PLANETS.open())}
    report, adopted, held = {}, [], []
    for (table, source), candidates in sorted(rows.items()):
        if table != "gaia_exoplanet_candidates":
            continue
        host = PLANET_HOSTS[source]
        for candidate in candidates:
            orbit = next((solution for kind in ("nss_two_body_orbit", "nss_multiple_orbits") for solution in rows.get((kind, source), [])
                          if solution["solution_type"] in candidate["solution_type"].split(";")), None)
            entry = {"host": known[host]["name"], "hostStarId": host, "dr4SourceId": source, **candidate,
                     "orbit": orbit and {key: orbit[key] for key in ("period", "period_error", "eccentricity", "inclination", "inclination_error", "significance")},
                     "masses": rows.get(("nss_masses", source))}
            report[candidate["gaia_candidate_id"]] = entry
            # A known planet: the DR4 orbit must recover the archive period (within 3 sigma) before its inclination is used.
            planet = KNOWN_PLANETS.get(candidate["known_system"])
            if planet and not orbit:
                entry["outcome"] = "known planet; DR4 has no orbit for it, archive values kept"
            elif planet:
                archive = nasa[planet]
                period, period_error = float(orbit["period"]), float(orbit["period_error"])
                archive_period = float(archive["pl_orbper"])
                archive_error = max(abs(float(archive["pl_orbpererr1"] or 0)), abs(float(archive["pl_orbpererr2"] or 0)))
                entry["periodAgreesSigma"] = pilot.agreement(period, period_error, archive_period, archive_error)
                if archive["pl_orbincl"]:
                    entry["outcome"] = f"known planet; the archive already lists inclination {archive['pl_orbincl']} deg, kept"
                    continue
                if abs(entry["periodAgreesSigma"]) > pilot.AGREE_SIGMA or archive["pl_bmassprov"] != "Msini":
                    entry["outcome"] = "known planet; held for review"
                    continue
                inclination, inclination_error = float(orbit["inclination"]), float(orbit["inclination_error"])
                sine = math.sin(math.radians(inclination))
                minimum = float(archive["pl_bmasse"])
                minimum_error = max(abs(float(archive["pl_bmasseerr1"])), abs(float(archive["pl_bmasseerr2"])))
                mass = minimum / sine
                mass_error = mass * math.hypot(minimum_error / minimum, abs(math.cos(math.radians(inclination)) / sine) * math.radians(inclination_error))
                entry["outcome"] = "adopted: inclination and inclination-corrected mass"
                adopted.append({"planet": planet, "hostStarId": host, "gaiaCandidateId": candidate["gaia_candidate_id"], "dr4SourceId": source,
                                "solutionType": orbit["solution_type"], "significance": float(orbit["significance"]),
                                "periodDays": round(period, 2), "periodErrorDays": round(period_error, 2), "archivePeriodDays": archive_period,
                                "inclinationDeg": round(inclination, 2), "inclinationErrorDeg": round(inclination_error, 2),
                                "massEarth": round(mass, 2), "massErrorEarth": round(mass_error, 2),
                                "replaces": {"pl_bmasse": minimum, "pl_bmasseerr1": float(archive["pl_bmasseerr1"]), "pl_bmasseerr2": float(archive["pl_bmasseerr2"]),
                                             "pl_bmassprov": archive["pl_bmassprov"], "pl_bmasse_reflink": archive["pl_bmasse_reflink"]}})
            else:
                entry["outcome"] = CANDIDATE_REVIEW
                held.append({"gaiaCandidateId": candidate["gaia_candidate_id"], "hostStarId": host, "host": known[host]["name"],
                             "solutionType": candidate["solution_type"], "knownSystem": candidate["known_system"] or None, "reason": CANDIDATE_REVIEW})
    return report, adopted, held


def preferred_model(models):
    """Jerk when the jerk is significant, else acceleration when the acceleration is, else the linear model."""
    if (pilot.number(models["jrk"]["jerk_tan_snr"]) or 0) >= 3:
        return models["jrk"]
    if (pilot.number(models["acc"]["accel_tan_snr"]) or 0) >= 3:
        return models["acc"]
    return models["lin"]


def nearest_star_results(known, nearest, hipparcos, aliases, paired, earlier):
    rows = {}
    for (source, model), row in nearest.items():
        rows.setdefault(source, {})[model] = row
    by_dr3 = {models["lin"]["dr3_source_id"]: source for source, models in rows.items() if models["lin"]["dr3_source_id"]}
    systems = {name: {identifier: member and member[0] for identifier, member in members.items()} for name, members in NEAREST_SYSTEMS.items()}
    grouped = {identifier for members in systems.values() for identifier in members}
    for identifier, item in sorted(known.items()):
        if identifier not in grouped and item["gaiaDr3"] in by_dr3:
            systems[item["name"]] = {identifier: by_dr3[item["gaiaDr3"]]}
    report, adopted = {}, []
    for name, members in systems.items():
        values, problems = {}, []
        for identifier, source in members.items():
            if source is None:
                continue
            models = rows[source]
            expected = NEAREST_SYSTEMS.get(name, {}).get(identifier)
            if expected and models["lin"]["common_name"] != expected[1]:
                raise ValueError(f"nearest_stars_dynamics identity drifted: {identifier} is {models['lin']['common_name']}")
            if known[identifier]["gaiaDr3"] and models["lin"]["dr3_source_id"] not in ("", known[identifier]["gaiaDr3"]):
                raise ValueError(f"nearest_stars_dynamics Gaia DR3 ID differs for {identifier}")
            chosen = preferred_model(models)
            values[identifier] = {"source": source, "model": chosen["model_type"], "parallaxMas": pilot.number(chosen["parallax"]),
                                  "parallaxErrorMas": pilot.number(chosen["parallax_error"])}
        best_id = min(values, key=lambda identifier: values[identifier]["parallaxErrorMas"])
        best = values[best_id]
        for identifier, value in values.items():
            if abs(agreement := pilot.agreement(value["parallaxMas"], value["parallaxErrorMas"], best["parallaxMas"], best["parallaxErrorMas"])) > pilot.AGREE_SIGMA:
                problems.append(f"{known[identifier]['name']} disagrees with the system value ({agreement} sigma)")
        hip = hipparcos.get(SYSTEM_HIP.get(name))
        hip_agreement = hip and pilot.agreement(best["parallaxMas"], best["parallaxErrorMas"], pilot.number(hip["Plx"]), pilot.number(hip["e_Plx"]))
        if hip and abs(hip_agreement) > pilot.AGREE_SIGMA:
            problems.append(f"disagrees with Hipparcos 2007 ({hip_agreement} sigma)")
        current = {identifier: earlier.get(identifier, {"parallaxMas": known[identifier]["current"]["parallaxMas"],
                                                       "parallaxErrorMas": known[identifier]["current"]["parallaxErrorMas"]}) for identifier in members}
        current_errors = [value["parallaxErrorMas"] for value in current.values()]
        if any(error is not None and best["parallaxErrorMas"] > NEAREST_PRECISION_GAIN * error for error in current_errors):
            problems.append("not at least 20% more precise than a current value")
        if paired & set(members):
            problems = ["keeps its resolved-pair parallax"]
        report[name] = {"outcome": "held" if problems else "adopted", "reasons": problems, "systemValue": {**best, "from": best_id},
                        "hipparcos2007": hip and {"hip": hip["HIP"], "parallaxMas": pilot.number(hip["Plx"]), "agreesSigma": hip_agreement},
                        "members": {identifier: {"name": known[identifier]["name"], "current": current[identifier]["parallaxMas"],
                                                 "currentError": current[identifier]["parallaxErrorMas"], "dr4": values.get(identifier)}
                                    for identifier in members}}
        if problems:
            continue
        lin = rows[best["source"]]["lin"]
        for identifier in members:
            item = known[identifier]
            entry = {
                "starIds": sorted({identifier, *aliases.get(identifier, [])}), "name": item["name"], "set": f"nearest_stars_dynamics {name}",
                "dr3SourceId": item["gaiaDr3"], "dr4SourceId": best["source"],
                "identityRule": "nearest_stars_dynamics dr3_source_id" if values.get(identifier) and item["gaiaDr3"] else "reviewed system member",
                "astrometryOrigin": f"nearest_stars_dynamics {best['model']} model" + ("" if identifier == best_id else f" of {lin['common_name']}"),
                "parallaxMas": best["parallaxMas"], "parallaxErrorMas": best["parallaxErrorMas"], "publishedParallaxMas": best["parallaxMas"],
                "tentativeParallaxBiasMas": pilot.number(lin["tentative_parallax_bias"]), "ruwe": None,
                "agreesWithHipparcosSigma": hip_agreement or None,
                "agreesWithReplacedSigma": pilot.agreement(best["parallaxMas"], best["parallaxErrorMas"], item["current"]["parallaxMas"], item["current"]["parallaxErrorMas"]),
                "replaces": {"parallaxMas": item["current"]["parallaxMas"], "parallaxErrorMas": item["current"]["parallaxErrorMas"], "astrometryRef": item["current"]["ref"]}}
            if name in SYSTEM_POSITION_PARALLAX:
                entry["positionParallaxMas"] = SYSTEM_POSITION_PARALLAX[name]
            if name in SYSTEM_VELOCITY_PARALLAX:
                entry["velocityParallaxMas"] = SYSTEM_VELOCITY_PARALLAX[name]
            if name in REVIEWS:
                entry["review"] = REVIEWS[name]
            if len(members) > 1 and SHARED_VELOCITY.intersection(members):
                # A reviewed compact-system velocity is shared by all members and approximate; it stays as reviewed.
                entry["keepVelocity"] = True
            if identifier in earlier:
                entry["supersedes"] = earlier[identifier]["decidedOn"]
            adopted.append(entry)
    return report, adopted


def build():
    known = records()
    dr4 = {row["source_id"]: row for row in pilot.rows(DR4.with_suffix(".csv"))}
    nearest = {(row["source_id"], row["model_type"]): row for row in pilot.rows(NEAREST.with_suffix(".csv"))}
    hipparcos = {row["HIP"]: row for row in pilot.rows(HIPPARCOS.with_suffix(".csv"))}
    bundles = json.loads(pilot.SHARED_REVIEW.read_text())["objects"].values()
    aliases = {identifier: bundle["starIds"] for bundle in bundles if "parallax_mas" in bundle["values"] for identifier in bundle["starIds"]}
    pairs = pilot.rows(PAIRS.with_suffix(".csv"))
    earlier = earlier_adoptions()
    pair_report, parallaxes = pair_results(known, dr4, nearest, hipparcos, aliases, earlier)
    velocity_report, velocities = velocity_results(known, dr4, pairs)
    planet_report, planets, held = planet_results(known)
    paired = {identifier for item in parallaxes for identifier in item["starIds"]}
    nearest_report, refreshed = nearest_star_results(known, nearest, hipparcos, aliases, paired, earlier)
    parallaxes += refreshed
    REPORT.write_text(json.dumps({"schemaVersion": 1, "recordedOn": DATE, "pairs": pair_report, "radialVelocities": velocity_report, "nearestStars": nearest_report,
                                  "planetCandidates": planet_report}, indent=1, ensure_ascii=False) + "\n")
    scope = ("Parallax only. The sky direction and proper motion stay; the position is moved along the line of sight to 1000 / parallax, "
             "the transverse velocity and absolute magnitude follow the new distance, and the replaced parallax is kept in provenance.")
    ADOPTED_PARALLAXES.write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": DATE, "pilotReport": REPORT.name,
        "decision": "Adopt the Gaia DR4 resolved-pair parallax, corrected by the primary's tentative_parallax_bias, for both members of eps Ind B, "
                    "EI Cnc and SCR J1845-6357, and after review for Kruger 60 and Luyten 726-8. EI Cnc B's single-star DR4 parallax "
                    "of 2026-12-03 is superseded by the pair value. Refresh the nearest-100 catalog from nearest_stars_dynamics where it is at "
                    "least 20% more precise (user decision, 2026-12-05); 61 Cyg A's DR4 parallax of 2026-12-03 is superseded by the system value.",
        "scope": scope, "objects": sorted(parallaxes, key=lambda item: item["starIds"][0]), "held": []}, indent=1, ensure_ascii=False) + "\n")
    ADOPTED_VELOCITIES.write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": DATE, "pilotReport": REPORT.name,
        "decision": "Adopt clean Gaia DR4 radial velocities that are at least twice as precise as the current values. Kruger 60 A is held.",
        "scope": "Radial velocity only. The velocity changes along the line of sight; the transverse velocity and the position stay, "
                 "and the replaced value is kept in provenance.",
        "objects": velocities, "held": [{"starIds": [identifier], **item} for identifier, item in velocity_report.items() if item["outcome"] == "held"]},
        indent=1, ensure_ascii=False) + "\n")
    ADOPTED_PLANETS.write_text(json.dumps({
        "schemaVersion": 1, "decidedOn": DATE, "pilotReport": REPORT.name,
        "decision": "For a known radial-velocity planet that the Gaia DR4 orbit recovers and the archive lists without an inclination, adopt the "
                    "DR4 inclination and the archive minimum mass divided by sin i. Unconfirmed DR4 candidates are held.",
        "objects": planets, "held": held}, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({"nearestStars": {name: item["outcome"] for name, item in nearest_report.items() if item["outcome"] == "adopted"}}))
    print(json.dumps({"pairs": {name: item["outcome"] for name, item in pair_report.items()}, "parallaxRecords": len(parallaxes),
                      "radialVelocities": {item["name"]: item["outcome"] for item in velocity_report.values()},
                      "planets": len(planets), "heldCandidates": len(held)}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    if parser.parse_args().fetch:
        fetch()
    build()


if __name__ == "__main__":
    main()
