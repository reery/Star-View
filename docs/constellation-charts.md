# Constellation charts

Charts cover all 88 constellations. The generated `src/data/constellations/index.ts`
registers charts in a name-keyed map used by `src/constellations.ts`. Figure data
loads only when a card is opened, independently of the Western constellation star
overlay toggle. Objects without a known constellation keep the chart button disabled.

## Source path

`scripts/author-constellations.py` extracts every figure from the pinned
Stellarium Western sky culture already used by the landmark-star overlay:

- `catalog-work/western-constellation-stars/stellarium-western-index.json`
- `catalog-work/western-constellation-stars/source-manifest.json`, including the
  Stellarium commit and SHA-256 checksums of frozen source inputs
- `src/data/catalogs/western-constellation-stars/stars.csv` for adopted ICRS sky
  coordinates and display names, authored from the frozen SIMBAD/Hipparcos chain
- `catalog-work/western-constellation-stars/hipparcos-v.csv` for Johnson V point sizes
- `catalog-work/western-constellation-stars/simbad.csv` for Greek Bayer designations
- `catalog-work/constellation-charts/boundaries-j2000.dat.gz` and its source
  manifest for sampled CDS VI/49 J2000 region boundaries and neighboring names
- `catalog-work/constellation-charts/boundary-contours-b1875.dat` and its
  documentation for ordered contours and the neighbor across each segment

Generate with `python3 scripts/author-constellations.py --write`; run the script
without `--write` to check reproduction. The generated chart records source URLs,
paths, and checksums. Regenerate charts after changing their underlying catalog.
Stellarium polyline style tokens are not star identifiers. Figure lines are a
sky-culture choice, distinct from official IAU regions and physical star systems.

## Coordinates and coverage

Membership currently follows the object's catalogued constellation. A missing
constellation is not inferred from figure stars. The selected position uses raw
astrometry, nebula/compact-object sky coordinates, or the inverse shared
Galactic-to-ICRS rotation. This supports non-star objects without making them
figure members. Extended objects are shown at their catalogued center.

The card is a static catalogue view from Earth (north up, east left), independent
of the map's origin, observer, and motion simulation. The gnomonic projection
handles the RA wrap and keeps angular geometry; point sizes are illustrative.
Canonical component identities prevent Sirius B from replacing Sirius A's label.

The chart uses the map's shared star materials, textures, shaders, and selected
color mode. All markers have a fixed full-strength virtual viewing distance;
the selected star's physical distance does not dim the figure stars. Core size,
glow size, and glow strength follow Earth-view apparent magnitude, using the same
value as the tooltip. Brighter stars appear larger, with bounded sizes that keep
faint stars visible. Line cutouts match each core, leaving lines visible through
the glow. Tooltips use
distance from the Sun in the current distance unit and apparent magnitude.
Only the selected object's name appears on the chart; other figure stars keep
their Greek Bayer designations when available. Tooltips identify each object
with its colored icon and name, show distance with one decimal place below 50 ly
(using the same physical cutoff in parsec mode) and whole numbers at greater distances,
and show apparent magnitude with one decimal place.
The figure fills the chart, with neighboring regions indicated at the corners
and a narrow margin keeping the full IAU outline visible.
The magnifier beside the lock toggles a 3.5× closer view centered on the
selected object, keeping star symbols and label sizes unchanged. It follows
selection while active; switching it off restores the full constellation framing.
Stars outside the close view are omitted from its controls, and neighboring
region labels appear only in the full view.
While zoomed in, dragging moves the chart; the view's center stops at the IAU
outline, and the magnifier, another object or another constellation resets it.
The globe button, in the chart's bottom-right corner in the selected-object card
and beside the magnifier in Explore, toggles an equatorial grid in both the
selected-object card and Explore's constellation browser. Right ascension is
labeled in hours and minutes; declination is labeled in degrees. The grid uses
the same J2000 projection as the stars, with finer coordinate intervals when
magnified and spacing adapted to the chart size and declination. Each card
keeps its own grid toggle state.
Explore's chart also draws the IAU borders of the constellations around the shown
one, from the observer sky's `constellation-figures` data, and puts each name inside
the visible part of its region. A name shows when it fits there; direct neighbors
always show in the full view. Names stay on their spot of sky while the chart is
dragged, and selecting one opens that constellation. On touch screens, swiping
sideways steps through the constellations listed in the sidebar, around its ends;
Info stays open and shows the next article. A magnified chart keeps its drags.

Show all objects, beside Info, plots every object of all catalogs and overlays in
the constellation, also those the filter hides. Galaxies, star clusters, nebulae
and clouds show their icon in the object's color; stars, pulsars and black holes
draw as stars. The catalogs load when it is first switched on. Objects use their
catalog constellation; molecular clouds without one are placed by their center
within the IAU outline. Selecting an object adds it to the map if needed. Each
card keeps its own toggle state. Where marks overlap, a click or tap circles the
whole cluster and lists its objects beside it, nearest first, with their distances
from the Sun; choosing one selects it. Hovering such a mark shows the number of
objects instead of a single name. A cluster reaches at most 18 px from the
clicked mark, so a crowded chart does not become one list. Enter and Space still
select the focused object directly.

Clicks and Enter/Space select exact star components. Stars absent from the active
catalog are retained as explicit selections across refreshes, independently of
overlay switches, so selection history and origin controls keep working.

Spaced dashed lines show IAU regions; solid lines show the Western figure.
Boundary coordinates are already J2000, so B1875 borders are never plotted as
ICRS coordinates. CDS samples are sorted by RA. The authoring script uses the
ordered B1875 contour to identify each meridian/parallel segment, match its
original J2000 samples, and retain the source neighbor labels. The inverse
precession is used only for matching; plotted coordinates remain untouched.
Duplicate samples, including differently rounded RA-zero corners, are merged,
preferring original coordinates. Endpoint checks use the ordered contour's
coordinates: the corrected polar tables and some RA-zero corners mark endpoints
as interpolated samples. Generation rejects unmatched samples, missing endpoints,
and disconnected contours. This preserves Centaurus's inward notch around Crux
and the closed outlines around both poles. Serpens retains two independently
closed contours in one chart, without a connecting boundary across Ophiuchus.
Neighboring charts label both regions as Serpens, retaining SER1/SER2 source IDs.

The authoring script generates all charts and their lazy-loader index together,
checking the frozen source has exactly 88 distinct figures. Chart content, sky
projection, label placement, visibility guide, and card controls are shared. Each chart stays
in its own lazy-loaded chunk; concurrent requests share one cached promise. The
renderer resolves all figure identities in one catalog pass and caches only
those matches per chart/catalog pair, using weak references so replaced catalogs
can be collected. Authoring parses and checksums the shared source files once
per run. A locked card follows selection across all constellations. Catalogue
aliases use the same pipe-separated format as the catalogue reader.

## Visibility guide

The compact world map shades land black wherever the selected object's catalogue
declination permits it to rise above a level geometric horizon. Latitude lines
are spaced every 20°; the orange line tracks the latitude selector in 10° steps, initially
40° N. Latitude bounds are declination ±90°, clipped to Earth's poles. At a
limiting latitude the object only grazes the horizon. This is sky geometry rather
than a naked-eye visibility or weather prediction, and applies to non-stellar
selections at their catalogue centers too.

The 16 px month bar and month summary update for the selected latitude. A month
is highlighted when the object is above the horizon at 10 pm apparent local
solar time on the 15th and the Sun is at least 18° below the horizon. This excludes
astronomical twilight and polar daylight. Local solar time is independent of
civil time zones and daylight saving. The guide uses a representative J2000 year
to match the catalogue coordinate frame; it is an approximate annual season,
independent of the 3D observer and motion simulation. It does not model refraction,
terrain, extinction, limiting magnitude, or weather. A December–April season is
shown as one range across the year boundary. A selected latitude is preserved
when selecting another figure star; latitudes where it never rises show no months.

The calculation reuses the shared low-order solar longitude in `earth-orbit.ts`
and the [USNO altitude relation](https://aa.usno.navy.mil/faq/alt_az),
[solar coordinate formula](https://aa.usno.navy.mil/faq/sun_approx), and
[astronomical twilight definition](https://aa.usno.navy.mil/faq/RST_defs).
`src/data/world-land.json` contains public-domain Natural Earth v5.1.2 1:110m land
outlines, simplified with a 0.65° Douglas–Peucker tolerance and expressed in
equirectangular coordinates (`x = longitude + 180`, `y = 90 − latitude`). The
derived file retains the pinned upstream URL, input SHA-256, and tolerance.
