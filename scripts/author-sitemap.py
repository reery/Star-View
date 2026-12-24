"""Write public/sitemap.xml with the Explore pages and the object pages worth indexing.

Every top list and constellation has a page at /lists/<id> and
/constellations/<slug>, and all of them are listed. Every object has a page
at /objects/<id>, but an object's card only earns a
search listing when it offers more than catalog specs: an Info article, known
planets, a place among the nearest 100 objects, a curated catalog (bright
constellation stars, notable distant stars), an Explore top list, or a star
cluster or bubble. Molecular clouds are never listed. The
build marks every other page noindex. Reads the output of
`npm run catalog:generate`.

  --check  compare the checked-in sitemap without writing it
"""

import argparse
import json
import sys
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/sitemap.xml"
GENERATED = ROOT / "src/data/generated"
ORIGIN = "https://starview-app.com"
CURATED_OVERLAYS = ["star-clusters", "bubbles"]
CURATED_CATALOGS = ["nearest-neighbors", "nearest-100", "western-constellation-stars", "notable-distant-stars"]
# A sitemap file holds at most 50,000 URLs; split into a sitemap index before reaching it.
URL_LIMIT = 50000


def catalog_ids(name):
    return {star["id"] for star in json.loads((GENERATED / f"catalogs/{name}.json").read_text())["stars"]}


def top_list_ids():
    lists = json.loads((ROOT / "src/data/top-lists.json").read_text())["lists"]
    entries = [entry for top_list in lists for group in top_list.get("groups", [top_list]) for entry in group["entries"]]
    return {entry["object"]["id"] for entry in entries if entry.get("object")}


def listed_ids():
    pages = json.loads((GENERATED / "object-pages.json").read_text())
    curated = set().union(*(catalog_ids(name) for name in CURATED_CATALOGS), top_list_ids())
    return sorted(
        page_id for page_id, page in pages.items()
        # Records the map merges into another catalog's record redirect to that page.
        if "canonical" not in page and page["catalog"] != "molecular-clouds"
        and ("introduction" in page or page.get("planets") or page_id in curated or page["catalog"] in CURATED_OVERLAYS)
    )


def explore_paths():
    pages = json.loads((GENERATED / "explore-pages.json").read_text())
    return [f"/{kind}/{page_id}" for kind in ("lists", "constellations") for page_id in pages[kind]]


def sitemap(ids):
    urls = [f"{ORIGIN}/"] + [f"{ORIGIN}{path}" for path in explore_paths()] + [f"{ORIGIN}/objects/{page_id}" for page_id in ids]
    if len(urls) > URL_LIMIT:
        sys.exit(f"{len(urls)} URLs exceed the sitemap limit of {URL_LIMIT}.")
    lines = [f"  <url><loc>{escape(url)}</loc></url>" for url in urls]
    return "\n".join(['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', *lines, "</urlset>"]) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    ids = listed_ids()
    content = sitemap(ids)
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text() != content:
            sys.exit(f"{OUTPUT.relative_to(ROOT)} is stale. Run `python3 scripts/author-sitemap.py`.")
        return
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(content)
    print(f"Wrote {len(explore_paths())} Explore pages and {len(ids)} object pages to {OUTPUT.relative_to(ROOT)}.")


if __name__ == "__main__":
    main()
