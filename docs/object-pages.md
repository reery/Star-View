# Object pages, Explore pages and the sitemap

Every catalog and overlay object (compact remnants, nebulae, galaxies, star clusters, bubbles and molecular clouds) has a page at `/objects/<id>`, named by its stable catalog ID. The app reads the path at startup and selects that object. An object outside the start catalog loads its catalog the way Explore top lists do. Afterwards the URL and the title follow the selection, without adding browser history entries. The start page stays at `/` until a visitor selects an object.

## Explore pages

Every top list has a page at `/lists/<id>` and every constellation at `/constellations/<slug>` (the lowercase name with hyphens, as in `canis-major`). The app opens that Explore card at startup. While a Top lists or Constellations card is open, the URL and the title name the list or constellation it shows; when the card closes they return to the selection, or to `/` when no object has been linked or selected.

`npm run catalog:generate` writes `src/data/generated/explore-pages.json` (`explorePages` in `scripts/catalogs.ts`) from `src/data/top-lists.json`, the constellation charts and their Info articles. Each page has a description, its text, its tables with values in light-years and links to the object pages, and related pages: the other top lists, or the neighboring constellations. A top list's description is the `description` field in `scripts/author-top-lists.py`; a constellation's is the leading sentences of its Info introduction. The build emits the file for the Worker; the app never loads it. The build also fills the start page's screen-reader summary with a short description of Star View and links to every Explore page (`homeSummary` in `src/explore-page.ts`).

## Worker

`wrangler.jsonc` routes only `/objects/*`, `/lists/*` and `/constellations/*` to `worker/index.ts`; all other requests stay static assets, which cost no Worker requests. An Explore page is filled from `explore-pages.json` (`renderExplorePage` in `src/explore-page.ts`), with its text, tables and related pages as the summary and, for top lists, the ranking as schema.org `ItemList` data. For each object page the Worker:

1. reads the object's entry from the object-page shards (their hashes are listed in `object-page-shards.json`),
2. fills `index.html` with the object's title, description, canonical URL and Open Graph tags (`renderObjectPage` in `src/object-page.ts`),
3. adds a screen-reader summary with the object's measured values, main designations, planet names, Info article and links to related objects. The article links the objects, constellations and top lists it mentions, as the Info card does. An object in one of the 88 constellations gets breadcrumbs, Star View › constellation › object, both in the summary and as schema.org `BreadcrumbList` data. It replaces the start page's summary in `index.html`, and the app removes it once the URL names another page. Summary links stay out of the tab order.

Unknown IDs, on object and Explore pages alike, return the start page with status 404. A record that the map merges into another catalog's record of the same object (for example the constellation catalog's `hip-32349` into `sirius-a`) redirects with 301, so each object has one URL. Pages not listed in the sitemap, and every page on `*.workers.dev`, are sent with `X-Robots-Tag: noindex`. The Worker sets the security headers from `worker/security-headers.ts` itself, the same values that `vite.config.ts` writes to `_headers`.

## Interface text

Every page serves the app's interface, so Google can take pages for duplicates when their own text is short beside it. Long explanations in `.mass-method` and `.radius-method` sections and the legal notice therefore sit in `<template>` elements in `index.html`. `main.ts` puts them in place when the section first opens. Put new long explanations in a template too. Elements that scripts fill stay outside the templates.

## Page data

`npm run catalog:generate` writes `src/data/generated/object-pages.json`. Each object belongs to the smallest catalog that holds it, so that a link loads as little as possible. An Info article that covers several objects, such as the six stars of Castor, appears on one page only: the article's own object, or the first component of its system. The other pages link to that page. The description is the start of the article on that page. Elsewhere it is a sentence built from the object's type, distance, constellation and spectral type. Facts hold only the object's own measured values, rounded as on the card; model and whole-system values stay on the card, which explains them. The build shards these entries like the other per-object payloads (see [deferred-star-data.md](deferred-star-data.md)) and marks the sitemap's objects `indexable`.

## Sitemap

`python3 scripts/author-sitemap.py` (`npm run catalog:sitemap`) writes `public/sitemap.xml`, and `catalog:validate` checks that it is current. Run it after `catalog:generate` whenever objects, articles or top lists change. Every Explore page is listed. An object is listed when its card offers more than catalog specs:

- an Info article on its page,
- known planets,
- membership in the nearest neighbors or nearest 100,
- a curated catalog: Western constellation stars or notable distant stars,
- an entry in an Explore top list, which covers every nebula, galaxy and star cluster,
- a star cluster or bubble.

Molecular clouds have pages but are never listed: most are numbered segments of a survey.

Change these rules in the script. The build adds `robots.txt`, which points to the sitemap. A sitemap holds at most 50,000 URLs; the script fails before that limit.
