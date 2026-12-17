"""Reviewed nearby objects the CNS5 import skipped or never listed (catalog-work/nearby-admissions)."""

import json
from dataclasses import replace
from pathlib import Path

from .adapters import read_cns5, read_gaia_tap, read_simbad_tap
from .component_enrichment import enrich_component
from .mdwarf import load_supplements
from .models import AstrometryObservation, IdentityRecord, NormalizedSourceRecord
from .shared_objects import adopt_shared_object
from .snapshots import verify_sha256

ROOT = Path(__file__).resolve().parents[2]
FROZEN = ROOT / "catalog-work/nearby-admissions"
REVIEW = FROZEN / "admissions.json"


def reviewed_admissions():
    manifest = json.loads((FROZEN / "source-manifest.json").read_text())
    for name, digest in manifest["checksumsSha256"].items():
        verify_sha256(FROZEN / name, digest)
    return json.loads(REVIEW.read_text())["objects"]


def source_records(item, cns5, simbad, own_simbad):
    """The exact CNS5 and SIMBAD records, or one built from the reviewed astrometry of an object outside CNS5."""
    parallax = item.get("parallax")
    if cns5_id := item.get("cns5Id"):
        record, source = cns5[cns5_id], simbad[cns5_id]
        if parallax:
            record = replace(record, astrometry=replace(record.astrometry, parallax_mas=parallax["mas"], parallax_error_mas=parallax["error"],
                                                        astrometry_ref=f"{record.astrometry.astrometry_ref}; parallax {parallax['reference']}"))
        return record, source
    source = own_simbad.get(item.get("simbadId")) or NormalizedSourceRecord(IdentityRecord("simbad", item["name"]), raw={"main_id": item["name"]})
    values = item["astrometry"]
    moving = values.get("rv") is not None
    astrometry = AstrometryObservation(
        "nearby-admissions", item["id"], values["ra"], values["dec"], values["epoch"], parallax["mas"], values["pmra"], values["pmdec"],
        parallax["error"], values["pmraError"], values["pmdecError"], values["rv"] if moving else None, values["rvError"] if moving else None,
        f"{values['reference']}; parallax {parallax['reference']}", values["rvRef"] if moving else None)
    return NormalizedSourceRecord(IdentityRecord("nearby-admissions", item["id"], star_view_id=item["id"], gaia_dr3_id=source.identity.gaia_dr3_id), astrometry), source


def admitted_candidates(normalize, apply_component_physical):
    """Catalog candidates (id, distance, row, provenance) built with the same normalisation as every CNS5 row."""
    folders = (ROOT / "catalog-work/nearest-1000", ROOT / "catalog-work/nearest-5000")
    cns5 = {record.identity.source_record_id: record for record in read_cns5(folders[0] / "cns5.dat")}
    simbad = {(record.raw or {})["query_id"].removeprefix("CNS5 "): record for folder in folders for record in read_simbad_tap(folder / "simbad.csv")}
    own_simbad = {record.identity.simbad_id: record for record in read_simbad_tap(FROZEN / "simbad.csv")}
    gaia = {record.identity.gaia_dr3_id: record for folder in (*folders, FROZEN) for record in read_gaia_tap(folder / "gaia.csv")}
    supplements = load_supplements(ROOT / "catalog-work/physical-supplements", folders[0] / "cns5.dat", folders[1])
    for item in reviewed_admissions():
        record, source = source_records(item, cns5, simbad, own_simbad)
        raw = dict(source.raw or {})
        if item.get("type"):
            raw["otype"] = {"brown_dwarf": "BD*", "white_dwarf": "WD*"}[item["type"]]
        if "spectralType" in item:
            raw["sp_type"] = item["spectralType"]
        row, provenance, distance = normalize(record, replace(source, raw=raw), gaia.get(record.identity.gaia_dr3_id), supplements, extended=True)
        if not item.get("cns5Id"):
            row["notes"] = row["notes"].replace(f"Corrected CNS5 {item['id']}; J2000 Sun-relative Galactic position. SIMBAD exact CNS5 identity.",
                                                "J2000 Sun-relative Galactic position. Exact SIMBAD identity." if item.get("simbadId") else "J2000 Sun-relative Galactic position.")
            provenance.pop("cns5Id")
            provenance["identityMethod"] = "exact SIMBAD identifier" if item.get("simbadId") else "Gaia DR4 source identifier"
        # Values measured on the light of an unresolved pair describe neither star.
        if withheld := {field: row[field] for field in item["withheldFields"] if row[field]}:
            row.update(dict.fromkeys(withheld, ""))
            if "metallicity_dex" in withheld:
                row["metallicity_kind"] = ""
            provenance["withheldIntegratedFields"] = withheld
            enrichment = provenance.get("sharedPhysicalEnrichment", {})
            provenance["withheldSharedEnrichment"] = {field: enrichment.pop(field) for field in withheld if field in enrichment}
            provenance["fieldStatus"].update(dict.fromkeys(withheld, "withheld-unresolved-pair"))
            row["notes"] += f" Measured on the combined light of an unresolved pair and withheld: {', '.join(withheld)}."
        if (temperature := item.get("temperature")) and not row["temperature_k"]:
            provenance["physicalObservations"].extend(apply_component_physical(row, {"temperature_k": temperature}))
            provenance["fieldStatus"]["temperature_k"] = temperature["status"]
            row["notes"] += " Estimated temperature from the absolute magnitude or spectral type (Kirkpatrick et al. 2024); not an object-specific measurement."
        if note := item.get("spectralTypeNote"):
            row["notes"] += f" Spectral type: {note}"
        provenance["nearbyAdmission"] = {key: item[key] for key in ("basis", "parallax", "parallaxNote", "parallaxAlternatives", "spectralTypeReference") if key in item}
        enrich_component(row, provenance)
        adopt_shared_object(row, provenance)
        yield {"id": item["id"], "cns5Id": item.get("cns5Id"), "distance": distance, "row": row, "provenance": provenance}
