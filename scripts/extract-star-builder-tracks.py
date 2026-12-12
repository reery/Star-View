"""Extract the metal-rich Star builder grid from two frozen PARSEC v1.2S archives.

Download the two ZIPs listed below from https://stev.oapd.inaf.it/PARSEC/Database/PARSECv1.2/
and run python3 scripts/extract-star-builder-tracks.py /path/to/archives.
References at https://stev.oapd.inaf.it/PARSEC/tracks_v12s.html (Bressan et al. 2012,
Chen et al. 2014, 2015 and Fu et al. 2018). No network requests at build or run time.
"""

import hashlib
import json
import math
from pathlib import Path
import re
import sys
import zipfile

ARCHIVES = {
    "Z0.04Y0.321.zip": "ba6198f280a4124a97df988e4d858530723811699259f86ee2faf9a75955e20b",
    "Z0.06Y0.356.zip": "284229d21edf684ac7cbc0dbaa4c296516d2b3d7b0f2a2614e037879c855122c",
}


def extract(path, checksum):
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError(f"Unexpected PARSEC archive: {path}")
    rows = []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            match = re.search(r"_M(\d+\.\d+)\.DAT$", name)
            if not match or "ADD" in name:
                continue  # Exclude horizontal branch and auxiliary tracks.
            mass = float(match[1])
            if not 0.1 <= mass <= 100:
                continue
            with archive.open(name) as track:
                columns = track.readline().decode().split()
                age, lum, temp, hydrogen, burning, phase = map(columns.index, ("AGE", "LOG_L", "LOG_TE", "H_CEN", "LX", "PHASE"))
                # The last pre-MS landmark before sustained core burning differs
                # between the low/intermediate and massive track sets.
                start = 5 if mass <= 14 else 4
                first = next(r for r in map(bytes.split, track) if float(r[phase]) == start)
                if not 0.9 < float(first[burning]) < 1.1 or float(first[hydrogen]) < 0.5:
                    raise ValueError(f"Check hydrogen burning at onset: {name}")
                for last in map(bytes.split, track):
                    if float(last[hydrogen]) < 1e-4:
                        break
                duration = (float(last[age]) - float(first[age])) / 1e6
                # The lightest tracks stop near 30 Gyr before hydrogen exhaustion.
                complete = float(last[hydrogen]) < 1e-4
                if complete != (mass >= 0.75) or (mass <= 0.75 and duration <= 25000):
                    raise ValueError(f"Check age coverage: {name}")
                rows.append([mass, float(first[lum]), float(first[temp]), round(math.log10(duration), 6) if complete else None])
    if len({r[0] for r in rows}) != len(rows) or len(rows) != 93:
        raise ValueError(f"Unexpected mass grid: {path}")
    return sorted(rows)


if __name__ == "__main__":
    grids = [extract(Path(sys.argv[1]) / name, checksum) for name, checksum in ARCHIVES.items()]
    output = Path(__file__).resolve().parents[1] / "src/data/star-builder-tracks.json"
    output.write_text("[\n" + ",\n".join("  [\n" + ",\n".join("    " + json.dumps(row) for row in grid) + "\n  ]" for grid in grids) + "\n]\n")
