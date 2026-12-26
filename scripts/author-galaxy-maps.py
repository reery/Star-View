#!/usr/bin/env python3
"""Measure the face-on structure of nearby disk galaxies from sky surveys.

Each galaxy gets a map of three panels side by side, as seen from above its disk: old stars (WISE 3.4 µm), young stars
(GALEX near ultraviolet) and dust (Spitzer 8 µm or WISE 12 µm). Foreground stars and companions are removed. Where a
survey in visible light shows the galaxy well (`sharp` in the geometry file), it adds the detail finer than those
surveys resolve, on a larger map. With `gaia`, stars of the Milky Way are recognized by their Gaia DR3 parallaxes and
proper motions. A disk seen from the side keeps its measured light along the disk; with `arms`, illustrative arms
(pitch, strength, patchiness) fill its depth, or break the streaks of a steeply tilted one. With `healed`, the spots of
removed stars, including those in `mask_arcmin`, take their light from around them and their fine detail from the
opposite side of the disk. `hot_core` is the radius of an active nucleus that shines in the dust's band. Bands in
`smooth` are too faint to resolve and keep only their fall-off from the center. `tails` marks a merging pair without a
disk: its map is the view from the Sun, with a fourth panel for glowing hydrogen, and the paths (arcminutes east and north)
mark where its tidal tails run. The positions of the brightest
star-forming regions go to a JSON file. The survey images are cached outside the repository. The maps are PNG files,
encoded to AVIF with macOS sips.

Usage: author-galaxy-maps.py CACHE_DIRECTORY [galaxy ...]
"""

import json
import math
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
import zlib
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import numpy as np
from astropy.io import fits
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MAPS = ROOT / 'src/assets/galaxy-maps'
REGIONS = ROOT / 'src/data/galaxy-regions.json'
SERVICE = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits'
SURVEYS = {
    'old': 'CDS/P/allWISE/W1', 'young': 'CDS/P/GALEXGR6_7/NUV',
    'dust': 'CDS/P/allWISE/W3', 'fine-dust': 'CDS/P/SPITZER/IRAC4',
}
SHARP_SURVEYS = {'SDSS': 'CDS/P/SDSS9/', 'SkyMapper': 'CDS/P/Skymapper/DR4/', 'Legacy': 'CDS/P/DESI-Legacy-Surveys/DR10/', 'Pan-STARRS': 'CDS/P/PanSTARRS/DR1/'}
GAIA = 'https://gea.esac.esa.int/tap-server/tap/sync'
PIXELS = 768
SIZE = 256
SHARP_SIZE = 1024
# A merging pair's panels, the share of its reach that is drawn out and the share of the map it takes, and the width its photograph is reduced to.
MERGER_SIZE = 1536
MERGER_ZOOM = .15, .66
CLOSE_PIXELS = 860
# The map reaches this many model radii from the center.
REACH = 1.1
# Panel values are (value / CAP) ** (1 / GAMMA); src/nearby-galaxies.ts undoes it.
CAP, GAMMA = 4, 2.5

# position angle, inclination and the side of the long axis on which the disk recedes (+1: position angle + 90°).
# The far side follows from the receding end of the long axis and trailing arms. `clip` limits the light above the
# exponential disk near the center, where the bulge is drawn as a spheroid; bars need more.
GALAXIES = json.loads((ROOT / 'src/data/galaxy-map-geometry.json').read_text())


def image(cache: Path, name: str, band: str, spec: dict) -> np.ndarray:
    path = cache / f'{name}_{band}.fits'
    # Visible light resolves twice as much and more.
    pixels = PIXELS * (2 if band in ('green', 'red') else 1)
    if not path.exists():
        query = urllib.parse.urlencode({
            'hips': SURVEYS.get(band) or SHARP_SURVEYS[spec['sharp']] + {'green': 'g', 'red': 'i'}[band], 'width': pixels, 'height': pixels, 'fov': spec['size_arcmin'] * 1.25 / 60,
            'projection': 'TAN', 'coordsys': 'icrs', 'ra': spec['ra_deg'], 'dec': spec['dec_deg'], 'format': 'fits'})
        with urllib.request.urlopen(f'{SERVICE}?{query}', timeout=60) as response:
            path.write_bytes(response.read())
    return np.nan_to_num(fits.getdata(path).astype(float))


def foreground(cache: Path, name: str, spec: dict) -> np.ndarray:
    """Right ascension, declination and G magnitude of the Gaia sources that move or show a parallax: stars of the Milky Way."""
    path = cache / f'{name}_gaia.csv'
    if not path.exists():
        query = urllib.parse.urlencode({'request': 'doQuery', 'lang': 'adql', 'format': 'csv', 'query': (
            'SELECT ra, dec, phot_g_mean_mag FROM gaiadr3.gaia_source WHERE '
            f"1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', {spec['ra_deg']}, {spec['dec_deg']}, {spec['size_arcmin'] * .75 / 60})) "
            'AND phot_g_mean_mag IS NOT NULL AND (parallax_over_error > 4.5 OR power(pmra / pmra_error, 2) + power(pmdec / pmdec_error, 2) > 25)')})
        with urllib.request.urlopen(f'{GAIA}?{query}', timeout=60) as response:
            path.write_bytes(response.read())
    return np.loadtxt(path, delimiter=',', skiprows=1, ndmin=2)


def blur(data: np.ndarray, sigma: float, axes: tuple = (0, 1)) -> np.ndarray:
    reach = max(1, math.ceil(3 * sigma))
    kernel = np.exp(-.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    for axis in axes:
        padded = np.pad(data, [(reach, reach) if a == axis else (0, 0) for a in (0, 1)], mode='edge')
        data = np.apply_along_axis(np.convolve, axis, padded, kernel, 'valid')
    return data


def median(data: np.ndarray, reach: int) -> np.ndarray:
    windows = np.lib.stride_tricks.sliding_window_view(np.pad(data, reach, mode='edge'), (2 * reach + 1,) * 2)
    return np.stack([np.median(row.reshape(row.shape[0], -1), axis=1) for row in windows])


def without_stars(data: np.ndarray, reach: int, excess: float) -> tuple[np.ndarray, np.ndarray]:
    """Replaces points brighter than their surroundings, with their halos, by the wider surroundings; and where they are."""
    smooth = median(data, reach)
    noise = 1.5 * np.median(np.abs(data - smooth))
    stars = data - smooth > np.maximum(excess * np.abs(smooth), 6 * noise)
    return without(data, stars), stars


def without(data: np.ndarray, spots: np.ndarray, reach: float = 6) -> np.ndarray:
    """Fills the spots and their halos from the light around them."""
    spots = blur(spots.astype(float), 2.5) > .04
    kept = (~spots).astype(float)
    filled, weight = blur(data * kept, reach), blur(kept, reach)
    return np.where(spots, filled / np.maximum(weight, 1e-3), data)


def deproject(data: np.ndarray, spec: dict, size: int = SIZE) -> np.ndarray:
    axis = (np.arange(size) + .5) / size * 2 * REACH - REACH
    u, v = np.meshgrid(axis, axis)
    return sample(data, spec, u, v)


def sample(data: np.ndarray, spec: dict, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    angle = math.radians(spec['position_angle_deg'])
    far = angle + spec['far_side'] * math.pi / 2
    short = v * math.cos(math.radians(spec['inclination_deg']))
    # East is left in the image, north is up; one model radius is half the galaxy's apparent length.
    pixels = data.shape[0]
    scale = pixels / 1.25 / 2
    x = pixels / 2 - .5 - scale * (u * math.sin(angle) + short * math.sin(far))
    y = pixels / 2 - .5 + scale * (u * math.cos(angle) + short * math.cos(far))
    column, row = np.clip(x, 0, pixels - 1.001), np.clip(y, 0, pixels - 1.001)
    i, j = row.astype(int), column.astype(int)
    a, b = row - i, column - j
    return ((1 - a) * ((1 - b) * data[i, j] + b * data[i, j + 1]) + a * ((1 - b) * data[i + 1, j] + b * data[i + 1, j + 1]))


def with_soft_light(data: np.ndarray, old: np.ndarray, spec: dict) -> np.ndarray:
    """Pan-STARRS subtracts a galaxy's soft light as if it were sky; that of its old stars stands in for it."""
    arcsec = spec['size_arcmin'] * 75 / data.shape[0]
    old = median(old - np.percentile(old, 5), 8)
    kept = median(data, 5)
    y, x = np.indices(data.shape) - data.shape[0] / 2
    away = np.hypot(x, y) * arcsec / (30 * spec['size_arcmin'])
    # Near the center most of the light survives, which gives the scale between the two surveys.
    middle = (away > .08) & (away < .2)
    scale = np.median(kept[middle]) / np.median(old[middle])
    wide = 25 / arcsec
    return data - blur(kept, wide) + scale * blur(old, wide)


def sharpening(name: str, spec: dict, cache: Path) -> dict:
    """How much brighter each point is than its surroundings, as wide as the other surveys resolve, for every panel."""
    light, missing = {}, False
    for band in ('green', 'red'):
        data = image(cache, name, band, spec)
        # Saturated points and their trails hold no value.
        missing |= data == 0
        if spec['sharp'] == 'Pan-STARRS':
            data = with_soft_light(data, doubled(image(cache, name, 'old', spec)), spec)
        light[band] = data - np.percentile(data, 5)
    smooth = {band: median(data, 5) for band, data in light.items()}
    excess = {band: light[band] - smooth[band] for band in light}
    noise = {band: 1.5 * np.median(np.abs(excess[band])) for band in light}
    arcsec = spec['size_arcmin'] * 75 / light['red'].shape[0]
    y, x = np.indices(light['red'].shape) - light['red'].shape[0] / 2
    away = np.hypot(x, y) * arcsec
    # Foreground stars are redder than the galaxy's young clusters and glowing gas, which are bluer than its light as a whole.
    inside = (away < 15 * spec['size_arcmin']) & (smooth['red'] > 8 * noise['red'])
    color = np.median(smooth['green'][inside] / smooth['red'][inside])
    stars = (excess['red'] > np.maximum(.25 * smooth['red'], 8 * noise['red'])) & ((excess['green'] < 1.5 * color * excess['red']) | (excess['red'] > 10 * smooth['red'])) & (away > 12)
    # A brighter star's halo reaches farther.
    halo = blur(np.where(stars, excess['red'], 0), 2.2 / arcsec) + .1 * blur(np.where(stars, excess['red'], 0), 5 / arcsec)
    hidden = halo > np.maximum(1.5 * noise['red'], .03 * smooth['red'])
    hidden |= missing
    if spec.get('gaia'):
        # In a crowded field color alone does not tell the Milky Way's stars from clusters.
        for ra, dec, magnitude in foreground(cache, name, spec):
            east = (ra - spec['ra_deg']) * math.cos(math.radians(spec['dec_deg'])) * 3600 / arcsec
            north = (dec - spec['dec_deg']) * 3600 / arcsec
            reach = (1.6 + .75 * max(0, 19.5 - magnitude)) / arcsec
            row, column = (slice(max(0, int(at - reach)), max(0, int(at + reach) + 2)) for at in (north + hidden.shape[0] / 2, hidden.shape[0] / 2 - east))
            hidden[row, column] |= np.hypot(x[row, column] + east, y[row, column] - north) < reach
    if 'streak' in spec:
        # A satellite's trail: its height above the center in arcminutes, and its rise toward the west.
        height, rise = spec['streak']
        hidden |= np.abs(y - height * 60 / arcsec - rise * x) < 5
    kept = (~hidden).astype(float)

    def ratio(data: np.ndarray, floor: float, arcsec_wide: float) -> np.ndarray:
        around = blur(data * kept, arcsec_wide / arcsec) / np.maximum(blur(kept, arcsec_wide / arcsec), 1e-3)
        return (data + floor) / np.maximum(around + floor, 1e-9)
    green, red = (np.maximum(light[band], 0) for band in ('green', 'red'))
    floors = 6 * noise['green'], 6 * noise['red']
    # Where a star was removed there is no detail to add.
    known = np.clip(1 - 2.5 * blur(hidden.astype(float), 1.5), 0, 1)
    # Dust reddens the light behind it.
    redness = (red + floors[1]) / (green + floors[0])
    detail = {
        'old': np.clip(ratio(red, floors[1], 3.5), .5, 1.6),
        'young': np.clip(ratio(green, floors[0], 3) ** 1.5, .2, 5),
        'dust': np.clip(ratio(redness, 0, 5) ** 4, .2, 4),
    }
    # The opposite side of the disk can lend its own.
    lent = known[::-1, ::-1] * (1 - known) if spec.get('healed') else 0
    return {band: 1 + (value - 1) * known + (value[::-1, ::-1] - 1) * lent for band, value in detail.items()}


def doubled(data: np.ndarray) -> np.ndarray:
    at = np.clip((np.arange(2 * data.shape[0]) + .5) / 2 - .5, 0, data.shape[0] - 1.001)
    low = at.astype(int)
    part = at - low
    data = data[low] * (1 - part[:, None]) + data[low + 1] * part[:, None]
    return data[:, low] * (1 - part) + data[:, low + 1] * part


def at(data: np.ndarray, column: np.ndarray, row: np.ndarray) -> np.ndarray:
    """The image between its pixels."""
    height, width = data.shape
    column, row = np.clip(column, 0, width - 1.001), np.clip(row, 0, height - 1.001)
    i, j = row.astype(int), column.astype(int)
    a, b = row - i, column - j
    return (1 - a) * ((1 - b) * data[i, j] + b * data[i, j + 1]) + a * ((1 - b) * data[i + 1, j] + b * data[i + 1, j + 1])


def merger(name: str, spec: dict, cache: Path) -> tuple[np.ndarray, list, str]:
    """A merging pair as seen from the Sun, in four panels: old stars, young stars, dust and glowing hydrogen.

    A color photograph (`close`) gives the bodies' detail, visible surveys their outskirts and the tidal tails. The map is
    drawn out around the bodies: its middle MERGER_ZOOM[0] of the reach takes MERGER_ZOOM[1] of its width, as src/nearby-galaxies.ts undoes.
    """
    inner, wide = MERGER_ZOOM
    axis = (np.arange(MERGER_SIZE) + .5) / MERGER_SIZE * 2 - 1
    axis = np.sign(axis) * np.where(np.abs(axis) < wide, np.abs(axis) * inner / wide, inner + (np.abs(axis) - wide) * (1 - inner) / (1 - wide))
    # In arcminutes; one model radius is half the pair's apparent length.
    north, east = np.meshgrid(axis * REACH * spec['size_arcmin'] / 2, axis * REACH * spec['size_arcmin'] / 2)
    away = np.hypot(east, north)

    close = spec['close']
    path = cache / f'{name}_close.jpg'
    if not path.exists():
        with urllib.request.urlopen(close['url'], timeout=60) as response:
            path.write_bytes(response.read())
    with Image.open(path) as photo:
        arcsec = close['arcsec'] * photo.width / CLOSE_PIXELS
        photo = photo.convert('RGB').resize((CLOSE_PIXELS, round(CLOSE_PIXELS * photo.height / photo.width)), Image.Resampling.LANCZOS)
        red, green, blue = np.moveaxis((np.asarray(photo, float) / 255) ** 2.2, 2, 0)
    light = (red + green + blue) / 3
    lit = np.clip((blur(light, 3) - .004) / .02, 0, 1)
    # Glowing hydrogen is pink: bright in red and blue but not in green, unlike stars behind dust.
    hydrogen = np.maximum(np.minimum(red, 1.15 * blue) - green, 0)
    young = np.maximum(blue - .72 * red, 0) + .5 * np.maximum(light - blur(light, 6), 0)
    # Its own glow is no starlight.
    young = np.maximum(young - .8 * hydrogen, 0)
    # Dust reddens the light behind it, and its lanes are darker than what surrounds them on every side. Compared as
    # logarithms, the even fall-off at the galaxies' edges is no lane.
    reddening = np.log((blur(red, 1) + .004) / (blur(blue, 1) + .004))
    lanes = blur(np.log(light + .004), 13) - np.log(blur(light, 1) + .004)
    dust = lit * np.maximum(1.1 * np.maximum(reddening - .8, 0) + 1.5 * np.maximum(lanes - .06, 0), 0)
    old = blur(np.minimum(red, blur(red, 3.5)) * np.exp(np.minimum(.5 * blur(dust, 3), 1)), 6)
    x = (CLOSE_PIXELS - 1) / 2 - ((east - close['east_arcmin']) * 60) / arcsec
    y = (light.shape[0] - 1) / 2 - ((north - close['north_arcmin']) * 60) / arcsec
    margin = np.minimum(np.minimum(x, CLOSE_PIXELS - 1 - x), np.minimum(y, light.shape[0] - 1 - y)) / CLOSE_PIXELS
    inside = np.clip(margin / .12, 0, 1)
    inside = inside * inside * (3 - 2 * inside)

    trace = np.full(east.shape, np.inf)
    for tail in spec['tails']:
        for (e0, n0), (e1, n1) in zip(tail, tail[1:]):
            along = np.clip(((east - e0) * (e1 - e0) + (north - n0) * (n1 - n0)) / ((e1 - e0) ** 2 + (n1 - n0) ** 2), 0, 1)
            trace = np.minimum(trace, np.hypot(east - e0 - along * (e1 - e0), north - n0 - along * (n1 - n0)))
    tail = np.clip((1.3 - trace) / .6, 0, 1)
    tail = tail * tail * (3 - 2 * tail) * np.clip((away - 1) / 2.6, 0, 1)
    body = np.clip((3.4 - away) / 1.2, 0, 1)
    result = {}
    for band, visible, near, tail_light in (('old', 'red', old, spec['tail_light'][0]), ('young', 'green', young, spec['tail_light'][1])):
        data = image(cache, name, visible, spec)
        scale = data.shape[0] / 1.25 / spec['size_arcmin']
        x_wide, y_wide = data.shape[0] / 2 - .5 - east * scale, data.shape[0] / 2 - .5 + north * scale
        # Foreground stars stand out from the smooth outskirts and tails.
        smooth = data[::2, ::2]
        smooth = blur(median(without(smooth, without_stars(smooth, 5, .25)[1], 9), 4), 2)
        wide_light = at(smooth, x_wide / 2, y_wide / 2)
        wide_light = np.maximum(wide_light - np.median(wide_light[(trace > 1.3) & (trace < 2.2) & (away > 4)]), 0)
        near = at(near, x, y)
        level = np.percentile(near[away < 1.2], 97)
        edge = (inside > .2) & (inside < .8) & (wide_light > 0)
        outskirts = wide_light * near[edge].sum() / wide_light[edge].sum() * (1 if band == 'old' else .5)
        faint = np.minimum(wide_light / np.percentile(wide_light[(tail > .9) & (away > 3)], 80), 2)
        result[band] = np.maximum((near * inside + outskirts * body * (1 - inside)) / level, 0) ** .8
        result[band] = np.maximum(result[band], tail_light * (faint * tail) ** .8)
    for band, near in (('dust', dust), ('hydrogen', hydrogen)):
        near = at(near, x, y) * inside
        result[band] = near / np.percentile(near[away < 1.2], 97)
    # The giant star-forming regions, from the photograph.
    peaks = blur(hydrogen / hydrogen.max() + .5 * young / young.max(), 1.5)
    peaks = peaks / np.percentile(peaks, 99.5)
    rows, columns = np.indices(peaks.shape)
    regions = []
    for _ in range(spec.get('regions', 110)):
        row, column = np.unravel_index(np.argmax(peaks), peaks.shape)
        value = peaks[row, column]
        if value < .12:
            break
        place = (((light.shape[0] - 1) / 2 - row) * arcsec / 60 + close['north_arcmin'], ((CLOSE_PIXELS - 1) / 2 - column) * arcsec / 60 + close['east_arcmin'])
        regions.append([*(round(float(k) / (spec['size_arcmin'] / 2), 4) for k in place), round(min(4, float(value)), 2)])
        peaks[(columns - column) ** 2 + (rows - row) ** 2 < 75] = 0
    encoded = [np.clip(result[band] / CAP, 0, 1) ** (1 / GAMMA) for band in ('old', 'young', 'dust', 'hydrogen')]
    return np.vstack([np.hstack(encoded[:2]), np.hstack(encoded[2:])]), regions, f'{len(regions)} regions'


def radii(size: int = SIZE) -> np.ndarray:
    axis = (np.arange(size) + .5) / size * 2 * REACH - REACH
    return np.hypot(*np.meshgrid(axis, axis))


def edge_on(data: np.ndarray, spec: dict, random: np.random.Generator, band: str, size: int) -> np.ndarray:
    """A face-on pattern whose light along the long axis is the measured one; its depth is illustrative."""
    wound = 'arms' in spec
    axis = (np.arange(SIZE) + .5) / SIZE * 2 * REACH - REACH
    u, w = np.meshgrid(axis, np.linspace(-.14, .14, 41))
    flat = {**spec, 'inclination_deg': 0}
    strip = sample(data, flat, u, w)
    if wound:
        # The bulge reaches far above the disk, whose own light lies near the middle.
        strip = strip - np.minimum(strip[:6].mean(0), strip[-6:].mean(0))
    profile = blur(np.maximum(0, strip.sum(0))[None].repeat(3, 0), 2 if wound else 4)[1]
    if wound:
        profile = np.maximum(0, profile - np.median(profile[np.abs(axis) > 1]))
    r = radii()
    rings = np.linspace(0, REACH, 90 if wound else 45)
    light = np.exp(-3.2 * rings)
    even = (profile + profile[::-1]) / 2
    # The round disk whose light, seen from the side, falls off as measured. Dust and young stars may lie in rings.
    for _ in range(30 if wound else 12):
        ratio = even / np.maximum(np.interp(r, rings, light).sum(0), 1e-9)
        light *= np.clip(np.interp(rings, axis[SIZE // 2:], blur(ratio[None].repeat(3, 0), 5)[1][SIZE // 2:]), .5, 2)
        # The outskirts only fade, or noise there would grow into a rim.
        fading = rings > (spec.get('fades_from', .75) if wound and band != 'old' else -1)
        light[fading] = np.minimum.accumulate(light[fading])
        light[rings > (1 if wound else 1.04)] = 0
    if wound:
        light *= np.clip((1.02 - rings) / .2, 0, 1)
        if band == 'old' or 'fades_from' in spec:
            # Without steps, which would show from the side.
            light = np.exp(blur(np.log(np.maximum(light, light.max() * 1e-4))[None].repeat(3, 0), 4, (1,))[1])
    sides = np.clip(blur((profile / np.maximum(even, even.max() * .02))[None].repeat(3, 0), 6)[1], .4, 1.6)
    if size != SIZE:
        fine = (np.arange(size) + .5) / size * 2 * REACH - REACH
        r, sides = radii(size), np.interp(fine, axis, sides)
    flat = np.interp(r, rings, light) * sides
    if band == 'old':
        return flat
    if wound:
        return flat * wound_pattern(spec, band, r, size)
    clumps = sum(blur(random.normal(size=r.shape), s) * s for s in (3, 7, 15))
    clumps = np.exp(1.1 * clumps / clumps.std())
    return flat * clumps / clumps.mean()


def wound_pattern(spec: dict, band: str, r: np.ndarray, size: int) -> np.ndarray:
    """Illustrative arms and the spurs and clouds between them, stretched along the winding. Dust runs along the arms' inner edges."""
    pitch, strength, patchy = spec['arms']
    axis = (np.arange(size) + .5) / size * 2 * REACH - REACH
    x, y = np.meshgrid(axis, axis)
    log = np.log(np.maximum(r, .02))
    angle = np.arctan2(y, x) * -spec['far_side']
    phase = angle + log / math.tan(math.radians(pitch)) + (.3 if band == 'dust' else 0)
    # Every band shares one pattern, so young stars, gas and dust lie together.
    random = np.random.default_rng(int(spec['ra_deg'] * 1000))
    count = 1536
    grain = 0
    for width, turn in ((2, 50), (5, 38), (13, 26), (30, 1.4 * pitch)):
        # The finer the clouds, the less the disk's rotation has drawn them out.
        noise = random.normal(size=(count, count))
        reach = 3 * width
        noise = blur(np.pad(noise, reach, mode='wrap'), width)[reach:-reach, reach:-reach]
        noise = np.pad(noise / noise.std(), (0, 1), mode='wrap')
        at = (angle + log / math.tan(math.radians(turn))) / (2 * math.pi) % 1 * count, log / (2 * math.pi) % 1 * count
        i, j = (value.astype(int) % count for value in at)
        a, b = at[0] % 1, at[1] % 1
        grain = grain + ((1 - a) * ((1 - b) * noise[i, j] + b * noise[i, j + 1]) + a * ((1 - b) * noise[i + 1, j] + b * noise[i + 1, j + 1])) / 2
    # The arms begin outside the bulge; closer in they would wind up without end.
    share = np.clip((r - .08) / .2, 0, 1)
    pattern = np.exp(share * (strength * np.cos(2 * phase) + patchy * grain))
    # The same amount of light at every radius as without the pattern.
    bins = np.clip((r * 60).astype(int), 0, 119)
    mean = np.bincount(bins.ravel(), pattern.ravel(), 120) / np.maximum(np.bincount(bins.ravel(), minlength=120), 1)
    return pattern / np.interp(r * 60, np.arange(120) + .5, mean)


def unstretched(spec: dict, band: str, r: np.ndarray, size: int) -> np.ndarray:
    """Breaks the streaks of a steeply tilted disk into illustrative arms, which average out along the measured line of sight."""
    pattern = wound_pattern(spec, band, r, size) ** (.3 if band == 'old' else 1)
    # As far as 3 arcseconds on the sky reach across the disk.
    reach = 3 / 60 / (spec['size_arcmin'] / 2) / (2 * REACH) * size / math.cos(math.radians(spec['inclination_deg']))
    return pattern / blur(pattern, max(reach, 6), (0,))


def panels(name: str, spec: dict, cache: Path) -> tuple[np.ndarray, list, str]:
    random = np.random.default_rng(sum(name.encode()))
    size = SHARP_SIZE if spec.get('sharp') or 'arms' in spec else SIZE
    r = radii(size)
    # Fades out gently past the measured edge, as the light of a disk does.
    edge = np.clip((1.08 - r) / .4, 0, 1)
    edge = edge * edge * (3 - 2 * edge)
    fine = spec.get('fine_dust')
    sky, points = {}, None
    old_image = image(cache, name, 'old', spec)
    for band, survey in (('old', 'old'), ('young', 'young'), ('dust', 'fine-dust' if fine else 'dust')):
        data = old_image if band == 'old' else image(cache, name, survey, spec)
        covered = data != 0
        if band == 'dust' and spec.get('saturated'):
            # The nucleus outshines the detector's range; the brightest light around the gap stands in for it.
            y, x = np.indices(data.shape) - PIXELS / 2
            gap = (data == 0) & (np.hypot(x, y) < .1 * PIXELS)
            data = np.where(gap, np.percentile(data[blur(gap.astype(float), 1.5) > .02], 95), data)
            covered |= gap
        # The sky, from an ellipse just outside the disk.
        axis = (np.arange(PIXELS) + .5) / PIXELS * 2.5 - 1.25
        ring = np.hypot(*np.meshgrid(axis, axis))
        around = covered & (ring > 1.08) & (ring < 1.24)
        data = np.where(covered, data - (np.median(data[around]) if around.sum() > 500 else 0), 0)
        if band == 'dust':
            # Starlight in the dust's band, as a share of that at 3.4 µm in the surveys' units.
            data = data - spec.get('stellar_share', 0) * old_image
            if fine and not covered.all():
                # WISE stands in where Spitzer did not look.
                wide = image(cache, name, 'dust', spec)
                wide = wide - np.median(wide[ring > 1.08])
                both = covered & (ring < .6)
                data = np.where(blur(covered.astype(float), 3) > .98, data, wide * data[both].sum() / wide[both].sum())
        if band == 'old':
            center = ring < .06
            # Foreground stars far outshine any cluster of the galaxy at 3.4 µm; they go from every band.
            points = without_stars(data, 6, spec.get('star_excess', 1.2))[1] & ~center
            cleaned = without_stars(data, 6, .3)[0]
            data = np.where(center, data, cleaned)
        else:
            data = without(data, points)
        for east, north, radius in spec.get('mask_arcmin', []):
            # A companion: the light on the opposite side of the disk stands in for it; for a star, that around it.
            scale = PIXELS / 1.25 / spec['size_arcmin']
            y, x = np.mgrid[:PIXELS, :PIXELS]
            distance = np.hypot(x - (PIXELS / 2 - .5 - east * scale), y - (PIXELS / 2 - .5 + north * scale))
            if spec.get('healed'):
                data = without(data, distance < radius * scale, max(6, radius * scale))
                continue
            share = np.clip((radius * scale - distance) / (.25 * radius * scale), 0, 1)
            data = data * (1 - share) + np.minimum(data, data[::-1, ::-1]) * share
        if band == 'dust' and 'hot_core' in spec:
            # An active nucleus heats its dust until it outshines the galaxy's, though there is little of it.
            data = without(data, ring < spec['hot_core'])
        if spec.get('symmetric'):
            data = np.minimum(data, data[::-1, ::-1])
        sky[band] = blur(data, 1.2 if band != 'old' else 2)
    if spec.get('sharp'):
        detail = sharpening(name, spec, cache)
        if spec.get('young_from_dust') == 1:
            # The stand-in takes the finest detail of the clusters, not that of the dust.
            sky['young'] = sky['dust']
        sky = {band: doubled(data) * detail[band] for band, data in sky.items()}
    result, notes = {}, []
    for band, data in sky.items():
        flat = edge_on(data, spec, random, band, size) if spec['inclination_deg'] > 80 else deproject(data, spec, size)
        if band in spec.get('smooth', []):
            # Too faint for this survey to resolve: only its median at every radius is real, not its noise and foreground stars.
            rings = np.linspace(0, REACH, 23)
            middle = (rings[1:] + rings[:-1]) / 2
            profile = np.array([np.median(flat[(r >= a) & (r < b)]) for a, b in zip(rings, rings[1:])])
            profile = np.minimum.accumulate(blur(np.maximum(profile, 0)[None].repeat(3, 0), 1.5)[1])
            flat = np.interp(r, middle, profile)
        flat = np.maximum(flat, 0)
        if 45 < spec['inclination_deg'] <= 80:
            # Deprojection stretches every point along the short axis; widen it as much along the long one.
            stretch = math.tan(math.radians(spec['inclination_deg']))
            flat = blur(flat, .45 * stretch, (1,))
            if 'arms' in spec:
                flat = flat * unstretched(spec, band, r, size)
        if band == 'old':
            rings = np.linspace(0, 1, 41)
            middle = (rings[1:] + rings[:-1]) / 2
            profile = np.array([np.median(flat[(r >= a) & (r < b)]) for a, b in zip(rings, rings[1:])])
            fit = (middle > .25) & (middle < .85) & (profile > 0)
            slope, start = np.polyfit(middle[fit], np.log(profile[fit]), 1)
            disk = np.exp(start + slope * r)
            limit = spec.get('clip', 1.6)
            inside = np.clip((.36 - r) / .12, 0, 1) * (spec['inclination_deg'] <= 80 or 'arms' in spec)
            clipped = np.minimum(flat, limit * disk)
            result[band] = (flat * (1 - inside) + clipped * inside) / math.exp(start)
            excess = [round(float(value / math.exp(start + slope * m)), 2) for value, m in zip(profile, middle)][:14]
            notes.append(f'scale {-1 / slope:.2f} R, light over disk {excess}')
        else:
            level = np.percentile(flat[r < .7], 97)
            result[band] = flat / max(level, 1e-9) * np.clip((spec.get('young_reach', 2) - r) * 8, 0, 1)
    if spec.get('young_from_dust') and not (spec.get('sharp') and spec['young_from_dust'] == 1):
        # Dust in the Milky Way hides its ultraviolet light; the arms in warm dust stand in for it.
        share = spec['young_from_dust']
        result['young'] = share * result['dust'] * np.exp(-.4 * r) + (1 - share) * blur(result['young'], 1.5)
    # Peaks of young stars and warm dust: the giant star-forming regions.
    young = result['young'] * .6 + result['dust'] * .4
    step = size // SIZE
    young = young.reshape(SIZE, step, SIZE, step).mean((1, 3))
    r = radii()
    contrast = young - blur(young, 9)
    contrast[(r > .97) | (r < .03)] = 0
    regions = []
    y, x = np.mgrid[:SIZE, :SIZE]
    for _ in range(spec.get('regions', 110)):
        row, column = np.unravel_index(np.argmax(contrast), contrast.shape)
        value = contrast[row, column]
        if value < .12:
            break
        place = [round(((k + .5) / SIZE * 2 - 1) * REACH, 3) for k in (column, row)]
        regions.append([*place, round(min(4, float(value)), 2)])
        # A streak across a steeply tilted disk is one region.
        long = 1 / math.cos(math.radians(spec['inclination_deg'])) if 'arms' in spec and spec['inclination_deg'] <= 80 else 1
        contrast[(x - column) ** 2 + ((y - row) / long) ** 2 < 9] = 0
    encoded = [np.clip(result[band] * edge / CAP, 0, 1) ** (1 / GAMMA) for band in ('old', 'young', 'dust')]
    notes.append(f'{len(regions)} regions')
    return np.hstack(encoded), regions, '; '.join(notes)


def write_png(path: Path, gray: np.ndarray) -> None:
    data = np.rint(gray * 255).astype(np.uint8)
    height, width = data.shape
    raw = np.hstack([np.zeros((height, 1), np.uint8), np.repeat(data, 3, axis=1)]).tobytes()
    chunk = lambda kind, body: struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
                     + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def author(task: tuple[str, str]) -> tuple[str, list, str]:
    name, directory = task
    cache = Path(directory)
    gray, regions, note = (merger if 'tails' in GALAXIES[name] else panels)(name, GALAXIES[name], cache)
    png, avif = cache / f'{name}.png', MAPS / f'{name}.avif'
    write_png(png, gray)
    subprocess.run(['sips', '-s', 'format', 'avif', '-s', 'formatOptions', '62', str(png), '--out', str(avif)], check=True, capture_output=True)
    return name, regions, f'{note}; {avif.stat().st_size:,} bytes'


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    cache = Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    MAPS.mkdir(parents=True, exist_ok=True)
    names = sys.argv[2:] or list(GALAXIES)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda job: image(cache, *job), [
            (name, band, GALAXIES[name]) for name in names
            for band in (() if 'tails' in GALAXIES[name] else ('old', 'young', 'fine-dust' if GALAXIES[name].get('fine_dust') else 'dust',
                         *(('dust',) if GALAXIES[name].get('fine_dust') else ()))) + ((('green', 'red') if GALAXIES[name].get('sharp') else ()))]))
    regions = json.loads(REGIONS.read_text()) if REGIONS.exists() else {}
    with ProcessPoolExecutor(4) as pool:
        for name, found, note in pool.map(author, [(name, str(cache)) for name in names]):
            regions[name] = found
            print(f'{name}: {note}', flush=True)
    lines = ',\n'.join(f'  {json.dumps(name)}: {json.dumps(regions[name], separators=(",", ":"))}' for name in GALAXIES if name in regions)
    REGIONS.write_text(f'{{\n{lines}\n}}\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
