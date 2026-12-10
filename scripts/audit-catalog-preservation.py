"""Reject record loss and known-to-missing regressions against a git baseline.

Changed, reviewed values may replace previous values. When component scope
prevents adoption, the original source record must remain explicitly retained.
Includes every bundled CSV, component values, nested astrometric errors and
previously retained sources. Does not run the test suite or access the network.
"""

import argparse
import csv
import io
import json
import subprocess
from pathlib import Path

from catalog_sources.preservation import catalog_withheld, lost_fields, pool_losses, reviewed_fields, reviewed_record_removal, unretained
from catalog_sources.component_subtypes import unplaced_labels

ROOT = Path(__file__).resolve().parents[1]
POOL = "src/data/stellar-companions.json"


def audit(base):
    files = subprocess.run(["git", "ls-tree", "-r", "--name-only", base, "src/data"],
        cwd=ROOT, check=True, capture_output=True, text=True).stdout.splitlines()
    paths = [path for path in files if path == "src/data/stars.csv" or
             path.startswith("src/data/catalogs/") and path.endswith("/stars.csv")]
    previous = lambda path: subprocess.run(["git", "show", f"{base}:{path}"],
        cwd=ROOT, check=True, capture_output=True, text=True).stdout
    errors = []
    rows = 0
    retirement_review = json.loads((ROOT / "catalog-work/reviewed-data-retirements.json").read_text())
    retirements = retirement_review["retirements"]
    reviewed = 0
    migrations = json.loads((ROOT / "catalog-work/catalog-migrations.json").read_text())["migrations"]
    withheld = catalog_withheld(ROOT)

    for path in paths:
        old = list(csv.DictReader(io.StringIO(previous(path))))
        new_path = ROOT / path
        migration = next((entry for entry in migrations if entry["sourcePath"] == path), None)
        if migration and not new_path.exists():
            archived = list(csv.DictReader((ROOT / migration["archivePath"]).open()))
            if old != archived or not migration.get("reason"):
                errors.append(f"{path}: migrated source archive differs from baseline or lacks a reason")
            new_path = ROOT / migration["targetPath"]
        # A migration may name the surviving ID of the same object in its target.
        id_map = {**(maps := json.loads((ROOT / migration["idMapPath"]).read_text()))["ids"], **maps["sharedIds"]} if migration and migration.get("idMapPath") else {}
        new = {row["id"]: row for row in csv.DictReader(io.StringIO(new_path.read_text()))} if new_path.exists() else {}
        catalog_retained = withheld.get(new_path.parent.name, {})
        for record in old:
            rows += 1
            identifier = id_map.get(record["id"], record["id"])
            if identifier not in new:
                if reviewed_record_removal(path, record, retirement_review.get("recordRetirements", []),
                                           lambda review_path: json.loads((ROOT / review_path).read_text())):
                    reviewed += 1
                    continue
                errors.append(f"{path}/{identifier}: missing record")
                continue
            missing = lost_fields(record, new[identifier])
            # A valid value superseded by a more accurate one may leave the record while provenance keeps it with its reason.
            missing = unretained(missing, record, catalog_retained.get(identifier, {}))
            remaining = reviewed_fields(path, identifier, record, new[identifier], missing, retirements)
            reviewed += len(missing) - len(remaining)
            missing = remaining
            if missing:
                errors.append(f"{path}/{identifier}: {', '.join(missing)}")
    old_pool = json.loads(previous(POOL))
    new_pool = json.loads((ROOT / POOL).read_text())
    rows += len(old_pool["stars"])
    removed = lambda star: reviewed_record_removal(POOL, star, retirement_review.get("recordRetirements", []), lambda review_path: json.loads((ROOT / review_path).read_text()))
    pool_errors = pool_losses(old_pool, new_pool, retirements, withheld, removed)
    reviewed += len(pool_losses(old_pool, new_pool, [], withheld)) - len(pool_errors)
    errors.extend(f"{POOL}/{error}" for error in pool_errors)
    # A split row's labels must reach a component or the review queue; a retained source record alone hides them from the card.
    queue = json.loads((ROOT / "catalog-work/star-systems/catalog-companions-audit.json").read_text())["subtypeReviewQueue"]
    errors.extend(f"{POOL}/{error}" for error in unplaced_labels(new_pool, queue))
    return rows, errors, reviewed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="HEAD", help="Git revision before the data change (default HEAD)")
    args = parser.parse_args()
    rows, errors, reviewed = audit(args.base)
    if errors:
        raise SystemExit("Catalog preservation failed:\n" + "\n".join(errors))
    print(f"Catalog preservation: {rows} catalog/component records compared with {args.base}; no unexplained record/field loss; {reviewed} explicitly reviewed correction(s).")


if __name__ == "__main__":
    main()
