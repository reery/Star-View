<img src="starview_v29.webp" alt="Star View v0.10.17 screenshot: Running Man Nebula and Orion Nebula" width="800">

<img src="starview_v30.webp" alt="Star View v0.10.17 screenshot: Carina Nebula" width="800">

<img src="starview_v31.webp" alt="Star View v0.10.17 screenshot: Gum Nebula" width="800">

<img src="starview_v32.webp" alt="Star View v0.10.17 screenshot: Twin Jet Nebula with modeled extent and top lists" width="800">

<img src="starview_v33.webp" alt="Star View v0.10.17 screenshot: Whirlpool Galaxy with galaxy graphs" width="800">

<img src="starview_v24.webp" alt="Star View v0.10.9 screenshot: Engraved Hourglass Nebula" width="800">

<img src="starview_v25.webp" alt="Star View v0.10.9 screenshot: Homunculus Nebula" width="800">

<img src="starview_v27.webp" alt="Star View v0.10.9 screenshot: Messier 81 and Messier 82" width="800">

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

- **Stars:** the nearest 20 to 5000 objects, plus all naked-eye and constellation stars
- **Deep sky:** nebulae and molecular clouds as simulated 3D gas, star clusters, pulsars, black holes and galaxies
- **Planets:** the Solar System with its moons and small bodies, plus known exoplanets around mapped stars
- **Object cards:** sourced measurements, comparisons and background articles
- **Explore:** search, filters, top lists, graphs, all 88 constellations and a glossary
- **Perspectives:** view the sky from any object, fly a spaceship, or see X-ray to radio wavelengths
- **Tools:** binary orbits, telescope views, a star builder and supernova light fronts
- **Motion:** stellar motion through time, parallax and Earth's orbit
- Works on desktop and mobile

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
