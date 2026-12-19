"""Stage exact-component additions through the existing literature and catalog generators."""

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from .filesystem import atomic_binary_writer
from .snapshots import sha256

WORK = Path("catalog-work/star-systems")
REVIEW = WORK / "reviewed-companion-literature.json"
POOL = Path("src/data/stellar-companions.json")


def add_review(stage, target, entry, evidence):
    path = stage / REVIEW
    plan = json.loads(path.read_text())
    if target in plan["objects"]:
        raise ValueError(f"{target} already has a literature review. Merge the evidence manually.")
    snapshot = WORK / "literature-components" / f"lookup-{target}.json"
    with (stage / snapshot).open("x") as handle:
        json.dump(evidence, handle, indent=2, ensure_ascii=False, allow_nan=False)
        handle.write("\n")
    plan["inputSha256"][str(snapshot)] = sha256(stage / snapshot)
    plan["objects"][target] = entry
    path.write_text(json.dumps(plan, indent=2, ensure_ascii=False, allow_nan=False) + "\n")


def check_records(root, stage, target, fields):
    """Compare the working copy, including uncommitted changes, in addition to the HEAD audit."""
    for path in (root / "src/data").glob("**/stars.csv"):
        if path.read_bytes() != (stage / path.relative_to(root)).read_bytes():
            raise ValueError(f"Unexpected catalog change in {path.name}")
    old, new = (json.loads((base / POOL).read_text()) for base in (root, stage))
    before, after = ({row["id"]: row for row in pool.pop("stars")} for pool in (old, new))
    original, updated = before.pop(target), after.pop(target)
    if old != new or before != after:
        raise ValueError("Regeneration affected another component or system. Review manually.")
    for key, value in original.items():
        if key != "notes" and value is not None and updated.get(key) != value:
            raise ValueError(f"Regeneration changed existing {key}. Review manually.")
    for field, observation in fields.items():
        if original.get(field) is not None or updated.get(field) != observation["value"]:
            raise ValueError(f"Could not fill {field} without replacing data.")


def apply_review(root, target, entry, evidence):
    """Regenerate off to the side. Publish only verified outputs, guarding concurrent edits."""
    with tempfile.TemporaryDirectory(prefix="star-view-lookup-") as directory:
        stage = Path(directory)
        for folder in ("scripts", "src", "catalog-work", "public", "docs"):
            shutil.copytree(root / folder, stage / folder, ignore=shutil.ignore_patterns("__pycache__", "downloads", ".DS_Store"))
        shutil.copy2(root / "package.json", stage)
        (stage / "node_modules").symlink_to(root / "node_modules", target_is_directory=True)

        def hashes():
            return {p.relative_to(stage): sha256(p) for folder in ("src/data", "catalog-work", "public")
                    for p in (stage / folder).rglob("*") if p.is_file()}

        baseline = hashes()
        add_review(stage, target, entry, evidence)
        git = subprocess.check_output(["git", "rev-parse", "--absolute-git-dir"], cwd=root, text=True).strip()
        env = dict(os.environ, GIT_DIR=git, GIT_WORK_TREE=str(stage), PATH=str(root / ".venv/bin") + os.pathsep + os.environ["PATH"])
        print("Checking the proposed update with catalog regeneration and preservation…", flush=True)
        with tempfile.NamedTemporaryFile(prefix="star-view-regenerate-", suffix=".log", delete=False) as log:
            result = subprocess.run(["npm", "run", "catalog:regenerate"], cwd=stage, env=env, stdout=log, stderr=subprocess.STDOUT)
        if result.returncode:
            last = Path(log.name).read_text(errors="replace").strip().splitlines()
            raise ValueError(f"Catalog validation failed. {last[-1][:200] if last else ''} See {log.name}")
        check_records(root, stage, target, entry["fields"])
        current = hashes()
        # A changed detail record gets a new content hash in its filename.
        obsolete = baseline.keys() - current.keys()
        for path in obsolete:
            if path.parent != Path("src/data/generated/catalog-details") or not path.name.startswith(f"catalog-detail-{target}-"):
                raise ValueError(f"Regeneration removed unrelated {path}. Review manually.")
        changes = [path for path, digest in current.items() if baseline.get(path) != digest] + sorted(obsolete)
        for path in changes:
            dest = root / path
            if (sha256(dest) if dest.exists() else None) != baseline.get(path):
                raise ValueError(f"{path} changed during regeneration. Retry the lookup.")

        # Keep backups until the complete set of files has been installed.
        written = []
        try:
            for path in changes:
                if path in baseline:
                    backup = stage / "backup" / path
                    backup.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(root / path, backup)
                if path in obsolete:
                    (root / path).unlink()
                else:
                    with atomic_binary_writer(root / path) as output:
                        output.write((stage / path).read_bytes())
                written.append(path)
        except BaseException:
            for path in reversed(written):
                if path in baseline:
                    shutil.copy2(stage / "backup" / path, root / path)
                else:
                    (root / path).unlink()
            raise
        return log.name
