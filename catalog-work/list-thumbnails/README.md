# Top list pictures

Star View's own renderings, shown beside the names in a top list. A file is named after the object's catalog ID. `python3 scripts/author-list-thumbnails.py` combines them into one sheet per list in `src/assets/list-thumbnails/`; run it after adding or replacing a picture.

- 120 × 120 px AVIF, quality 60 (nebulae 55), shown at 40 × 40 px. A sheet loads when its list opens.
- Each shows its object alone: no grid, labels, lines, stars or neighboring galaxies.
- Galaxies are seen from the direction of Earth, with galactic north up as in the app. The Milky Way is seen from above its disk at an angle, and the Andromeda Galaxy from the app's default view.
- Nebulae are the opening view of their Modeled extent card, as seen from Earth, in all wavelengths and normal detail.
- Faint galaxies and nebulae are brightened, up to 5 times, so that they stay visible at this size. The pictures do not compare brightness or size.
