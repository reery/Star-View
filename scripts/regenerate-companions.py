"""Rebuild everything derived from the companion pool, in order, until the outputs stop changing.

These files hash each other, so a single pass can leave one of them stale.
"""
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The component fill reads the pool's shown distances (main-sequence and Mann estimates), so it settles with it.
# Object stats read the designations and feed the pool's subtypes.
STEPS = (["author-stellar-companions.py", "--write"], ["author-component-fill.py"], ["author-object-designations.py"], ["author-object-stats.py"], ["author-stellar-orbits.py"],
         ["author-surface-gravity.py"], ["author-stellar-masses.py"], ["author-top-lists.py"], ["author-constellations.py", "--write"])
OUTPUTS = ("src/data/stellar-companions.json", "src/data/stellar-system-identities.json", "src/data/object-designations.json", "src/data/object-stats.json", "src/data/stellar-orbits.json",
           "src/data/surface-gravity.json", "src/data/mass-models.json", "src/data/top-lists.json", "catalog-work/star-systems/catalog-companions-audit.json",
           "catalog-work/star-systems/stellar-orbits-audit.json", "catalog-work/star-systems/reviewed-component-fill.json")
MAX_PASSES = 6


def fingerprint():
    return [hashlib.sha256((ROOT / path).read_bytes()).hexdigest() for path in OUTPUTS]


def main():
    for attempt in range(1, MAX_PASSES + 1):
        before = fingerprint()
        for script, *arguments in STEPS:
            subprocess.run([sys.executable, str(ROOT / "scripts" / script), *arguments], cwd=ROOT, check=True)
        if fingerprint() == before:
            print(f"Companion outputs settled after {attempt} passes.")
            return
    raise SystemExit(f"Companion outputs did not settle after {MAX_PASSES} passes.")


if __name__ == "__main__":
    main()
