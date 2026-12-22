"""Apply frozen, component-scoped adopted details to every containing catalog.

Catalog membership, stable IDs and display names remain catalog-specific. Source
measurements are retained in provenance; the shared review controls adopted data.
"""

import json
from functools import cache
from pathlib import Path

from . import gaia_dr4
from .snapshots import sha256, verify_sha256

ROOT = Path(__file__).resolve().parents[2]
REVIEW = ROOT / "catalog-work/shared-enrichment/reviewed-objects.json"


@cache
def reviewed_objects():
    manifest = json.loads((REVIEW.parent / "source-manifest.json").read_text())
    verify_sha256(REVIEW, manifest["checksumsSha256"][str(REVIEW.relative_to(ROOT))])
    payload = json.loads(REVIEW.read_text())
    index = {}
    for key, review in payload["objects"].items():
        for identifier in review["starIds"]:
            if identifier in index:
                raise ValueError(f"Ambiguous shared object identity: {identifier}")
            index[identifier] = (key, review)
    return index


def adopt_shared_object(row, provenance=None):
    match = reviewed_objects().get(row["id"])
    if match is not None:
        adopt_review(row, provenance, *match)
    # A reviewed Gaia DR4 parallax follows the bundle, whose astrometry it may replace.
    if row.get("parallax_mas"):
        gaia_dr4.adopt_parallax(row, provenance, match[1]["values"] if match else {})
        if provenance is not None:
            if gaia_dr4.withhold_hipparcos_models(row, provenance):
                derive(row, provenance)
    if row.get("radial_velocity_kms"):
        gaia_dr4.adopt_radial_velocity(row, provenance)
    if row.get("ra_deg"):
        gaia_dr4.adopt_bulk(row, provenance)
    if gaia_dr4.fill_physical(row, provenance):
        derive(row, provenance)


def derive(row, provenance):
    """The third value of luminosity, radius and temperature, where the other two are known."""
    from .enrichment import derive_physical  # enrichment reads gaia_dr4, so it loads late
    derived = derive_physical(row)
    if derived and provenance is not None:
        gaia_dr4.record_physical(provenance, list(derived.values()))


def adopt_review(row, provenance, key, review):
    row.update(review["values"])
    row["notes"] = review["notes"]
    if provenance is None:
        return
    provenance["sharedObjectAdoption"] = {
        "recordId": key,
        "reviewSha256": sha256(REVIEW),
        "scope": review["scope"],
        "fields": list(review["values"]),
        "sourceSelections": review["sourceSelections"],
        "sourceEvidence": "Original measurements and catalog-specific provenance are retained; the shared adopted record supersedes them for these fields.",
    }
    for field in review["values"]:
        if "fields" in provenance:
            original = provenance["fields"].get(field)
            if original and original.get("sourceRefs") != [f"shared-object:{key}:{field}"]:
                provenance.setdefault("sourceFieldProvenance", {})[field] = original
            provenance["fields"][field] = {
                "status": "adopted" if review["values"][field] else "unknown",
                "sourceRefs": [f"shared-object:{key}:{field}"],
            }
        if "fieldStatus" in provenance:
            provenance["fieldStatus"][field] = "adopted" if review["values"][field] else "unknown"


def adopt_shared_objects(rows, provenance):
    entries = ({item["id"]: item for item in provenance}
               if isinstance(provenance, list) else provenance)
    for row in rows:
        adopt_shared_object(row, entries.get(row["id"]))
