<img src="starview_v28.webp" alt="Star View v0.10.10 screenshot: Orion Nebula in HD" width="800">

<img src="starview_v23.webp" alt="Star View v0.10.9 screenshot: Helix Nebula" width="800">

<img src="starview_v24.webp" alt="Star View v0.10.9 screenshot: Engraved Hourglass Nebula" width="800">

<img src="starview_v25.webp" alt="Star View v0.10.9 screenshot: Homunculus Nebula" width="800">

<img src="starview_v26.webp" alt="Star View v0.10.9 screenshot: Flame Nebula and IC 434" width="800">

<img src="starview_v27.webp" alt="Star View v0.10.9 screenshot: Messier 81 and Messier 82" width="800">

<img src="starview_v20.webp" alt="Star View v0.10.0 screenshot" width="800">

<img src="starview_v21.webp" alt="Star View v0.10.0 screenshot" width="800">

# Star View

A 3D map of nearby stars, brown dwarfs and compact remnants that runs in the browser. It starts Sun-centered and lets any object become the active origin. Built with TypeScript, Three.js and Vite. All data, fonts and icons are bundled, so it runs without a backend or network access.

Main focus of this app is:
- Exploration
- Evoking questions
- Investigation
- Gaining understanding

Every added feature should answer this question:
Does this feature help the user notice something, formulate a question, investigate it, or understand what they've discovered?

This project is still in active development and there are a lot of features to come.

## Features

- Five bundled stellar catalogs: **Nearest neighbors** (21 objects plus the Sun, default), **Nearest 100**, **Nearest 1000**, **Nearest 5000** plus the optional **Western constellation stars** overlay with all constellation figure stars, cluster landmarks and the former bright-star landmarks and **Naked-eye stars**. Optional, separately loaded compact-remnant overlay within 10,000 light-years: 420 ATNF pulsars, 14 neutron stars and 11 black holes; all three type filters start off
- Optional extended-object overlays for 65 voxel-mapped nearby molecular clouds, nearby nebulae and a translucent Local Bubble shell downsampled from a published 3D dust surface
- Orbit, zoom and pan with mouse or touch; selecting an object centers it
- Type-aware inspector with stellar, compact-object, molecular-cloud, nebula or interstellar-bubble properties and source notes
- Searchable origin-relative list of objects matching the active distance and object-type filters
- Map filters for brightness as seen from the selected star, distance from the active origin (to 3000 light-years), object type, and an optional deduplicated bright-star overlay
- Real or exaggerated temperature colors, magnitude-based glow, motion arrows, a seasonal Earth-orbit reference and an optional Galactic-aligned 360° Milky Way backdrop that gives way to the whole Galaxy when zoomed far out
- Distance and height guides relative to the active origin
- Rotation-only **Observer view** from any selected object, with the observing object hidden and other stars still selectable
- Desktop and mobile layouts

## Getting Started

Requires Node.js 24 LTS, npm and a WebGL2-capable browser.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run dev:manual` | Start development with manual browser refreshes |
| `npm run build` | Validate catalogs, type-check and build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | Type-check without building |
| `npm run typecheck:watch` | Continuously type-check while developing |
| `npm run test` | Run unit tests (Vitest) |
| `npm run test:e2e` | Build, then run desktop and mobile browser tests (Playwright) |
| `npm run catalog:validate` | Validate all bundled catalogs |

Before the first browser test run, install Chromium with `npx playwright install chromium`, or use installed Chrome via `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`.

`dist/` is a static site, deployed as Cloudflare Workers static assets. Builds generate its Cloudflare `_headers` and `.assetsignore`; other hosts need the compression and caching headers described in [Development](docs/development.md#build-and-hosting).

## Controls

| Action | Mouse | Touch |
| --- | --- | --- |
| Orbit | Left-drag | One-finger drag |
| Zoom | Scroll wheel | Pinch |
| Pan | Right-drag | Two-finger drag |
| Select and center | Click an object | Tap an object |
| Clear selection | Click empty sky | Tap empty sky |

The toolbar has reset view, grid toggle, zoom controls, back/forward navigation through the 20 most recent star selections, **Set as origin**, and an eye-shaped **Observer view** toggle. Observer view fixes the camera at the object selected on entry and permits rotation and zooming, both in and out. Its compact **Observing from** card identifies the observing object, selects it when its name is clicked, rolls the view clockwise or counterclockwise, and resets the roll and the zoom. Other stars remain selectable without measurement guides; exiting keeps the latest selection and applies Reset view. The Objects list supports search and keyboard selection; its star marker identifies the current origin.

## Data

The default catalog is [src/data/stars.csv](src/data/stars.csv); the others are in `src/data/catalogs/<id>/`. Separately loaded region and compact-object packages live in `src/data/overlays/`; frozen authoring manifests live under `catalog-work/`. Builds validate them and generate browser-ready JSON automatically, without downloads or Python. The larger catalogs and overlays use reviewed, frozen source releases and make only the source-defined completeness claims documented in the sourcing guide.

Positions are a fixed J2000 snapshot in a Sun-centered, Galactic-aligned frame. Colors and glow are illustrative, not calibrated photometry.

## Documentation

- [User guide](docs/user-guide.md): browsing, filters and what the visuals mean
- [Data reference](docs/data-reference.md): coordinate frame, CSV format, sources and motion conversion (referenced by catalog source notes)
- [Catalog sourcing](docs/catalog-sourcing.md): how catalogs are built, reproduced and extended
- [Development](docs/development.md): build and hosting, rendering performance, tests and project structure

## License

Copyright © 2026 Slavko Stanic.

Star View is free software licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). It is distributed without any warranty.

Third-party software, images and catalog data retain their own terms. See the credits in [src/assets](src/assets) and the [catalog sourcing guide](docs/catalog-sourcing.md) before reusing them. Some images are restricted to noncommercial use.
