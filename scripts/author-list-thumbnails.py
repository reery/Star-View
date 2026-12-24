"""Combine the top-list pictures into one sheet per list, so a list needs a single request.

Reads catalog-work/list-thumbnails/<object ID>.avif and writes
src/assets/list-thumbnails/<list ID>.avif with the IDs in sheet order beside it.
Run it after adding or replacing a picture.
"""

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "catalog-work/list-thumbnails"
OUTPUT = ROOT / "src/assets/list-thumbnails"
# Quality of each list's sheet.
SHEETS = {"galaxies": 60, "nebulae": 55}
SIZE = 120
# Also the column count in `.top-list-thumbnail` (src/style.css) and src/top-lists.ts.
COLUMNS = 13


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    lists = {entry["id"]: entry for entry in json.loads((ROOT / "src/data/top-lists.json").read_text())["lists"]}
    for name, quality in SHEETS.items():
        entries = [entry for group in lists[name].get("groups", [lists[name]]) for entry in group["entries"]]
        ids = [entry["object"]["id"] for entry in entries if entry["object"] and (SOURCE / f"{entry['object']['id']}.avif").exists()]
        sheet = Image.new("RGB", (COLUMNS * SIZE, -(-len(ids) // COLUMNS) * SIZE))
        for index, object_id in enumerate(ids):
            with Image.open(SOURCE / f"{object_id}.avif") as picture:
                sheet.paste(picture.convert("RGB"), (index % COLUMNS * SIZE, index // COLUMNS * SIZE))
        path = OUTPUT / f"{name}.avif"
        sheet.save(path, quality=quality, speed=2)
        (OUTPUT / f"{name}.json").write_text(json.dumps(ids, separators=(",", ":")) + "\n")
        print(f"{name}: {len(ids)} of {len(entries)} objects, {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
