"""Freeze nearby cloud contrasts from CDS HiPS2FITS cutouts in argv[1].

Each pixel triple is reddening, 100 micron intensity and CO J=1-0.
The thresholds are display stretches, never calibrated physical quantities.
Writes catalog-work/molecular-clouds/chamaeleon.json and nearby.json.
"""
import hashlib
import json
from pathlib import Path
import sys

from astropy.coordinates import SkyCoord
from astropy.io import fits
from astropy.units import arcmin
from astropy.wcs import WCS
import numpy as np

root = Path(__file__).resolve().parents[1]
objects = json.loads((root / 'src/data/overlays/molecular-clouds/objects.json').read_text())['objects']
SURVEYS = ['ov-gso/P/EBV/SFD98', 'ov-gso/P/IRIS/4', 'CDS/P/PlanckRevised/CO10']
sources = {}
lupus = {}
projected = {}


def maps(record, files, size, fov, ra, dec):
    """Stack the three survey cutouts and record each file's URL and digest."""
    images = []
    for (key, name), layer in zip(files, SURVEYS):
        path = Path(sys.argv[1]) / name
        record[key] = dict(
            url=f'https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips={layer}&width={size}&height={size}&fov={fov}&projection=TAN&coordsys=galactic&ra={ra}&dec={dec}&format=fits',
            sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        data, header = fits.getdata(path, header=True)
        images.append(data)
    return np.stack(images, axis=-1), WCS(header)


def field(prefix, fov, ra, dec):
    names = [f"{prefix}-{layer.split('/')[-1]}.fits" for layer in SURVEYS]
    return maps(sources, zip(names, names), 320, fov, ra, dec)


def weights(samples, floor, span):
    levels = np.rint(15 * np.sqrt(np.clip((samples - floor) / span, 0, 1)))
    return ''.join(format(int(value), 'x') for value in levels.flat)


def digest(points):
    return hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()


def sightlines(wcs, points):
    """Nearest pixel along each Galactic sample direction."""
    x, y, z = np.reshape(points, (-1, 3)).T
    i, j = wcs.world_to_pixel_values(np.degrees(np.arctan2(y, x)), np.degrees(np.arctan2(z, np.hypot(x, y))))
    assert min(i.min(), j.min()) >= -.5 and max(i.max(), j.max()) < wcs.pixel_shape[0] - .5
    return np.rint(j).astype(int), np.rint(i).astype(int)


# Chamaeleon: region outlines from the CO map, then weights along the
# existing Cahlon 20 display sample.
chamaeleon = {}
cha, cha_wcs = maps(chamaeleon, [(name, name + '.fits') for name in ['dust', 'fir', 'co']], 240, 16, 180.50310245, -76.58958078)
y, x = np.where(cha[..., 2] >= 5)  # K km/s, display contour, not a physical cloud edge
# The window edge at l = 300 deg runs along the central pixel column. Use the
# requested center there, not the header's float noise around it.
nominal = cha_wcs.deepcopy()
nominal.wcs.crval = [300, -14]
l, b = nominal.pixel_to_world_values(x, y)
# TAN pixel solid angle shrinks as cos^3 of the distance from the tangent point.
l0, b0 = np.radians(nominal.wcs.crval)
cos = np.sin(np.radians(b)) * np.sin(b0) + np.cos(np.radians(b)) * np.cos(b0) * np.cos(np.radians(l) - l0)
area = abs(np.prod(cha_wcs.wcs.cdelt)) * cos ** 3
# Split the adjoining II/III lobes at the waist in the CO map (Bonne et al. 2020, Fig. 1).
outlines = []
for window in [(l > 295) & (l < 299) & (b > -17.5) & (b < -14),
               (l > 300) & (l < 305) & (b >= -16) & (b < -13),
               (l > 300) & (l < 305) & (b > -19.8) & (b < -16)]:
    total = area[window].sum()
    outlines.append(dict(l=round(float((l * area)[window].sum() / total), 3), b=round(float((b * area)[window].sum() / total), 3),
                         angular_diameter_arcmin=round(float(120 * np.sqrt(total / np.pi)), 1)))
points = next(row for row in objects if row['id'] == 'cahlon-cloud-20')['molecular_cloud']['sample_points_pc']
(root / 'catalog-work/molecular-clouds/chamaeleon.json').write_text(json.dumps(dict(
    sources=chamaeleon, outlines=outlines, sample_sha256=digest(points),
    weights=weights(cha[sightlines(cha_wcs, points)], [.2, 8, 1], [1.4, 30, 21])), indent=2) + '\n')

image, wcs = field('lup', 32, 240.24912544, -38.25557294)
for row in objects:
    cloud = row.get('molecular_cloud', {})
    if (cloud.get('complex_name') or cloud.get('association', {}).get('name')) != 'Lupus':
        continue
    points = cloud['sample_points_pc']
    lupus[row['id']] = dict(sample_sha256=digest(points), weights=weights(image[sightlines(wcs, points)], [.25, 16, 1], [1.6, 55, 24]))

# The sky maps do not measure depth. Draw a shallow layer with deterministic
# scatter, in randomized order so any mobile LOD prefix covers the field.
rng = np.random.default_rng(483)
for key, source, distance, depth, width, floor, span in [
    ('eos-cloud', ('eos', 31, 236.6023994, 21.712423), 112, 4, 2.4, [.036, 2.6, .7], [.097, 5, 4]),
    ('ldn-483', ('l483', 1.4, 274.37458963, -4.66082665), 241, .045, .052, [1.49, 51, 15], [.48, 65, 12]),
]:
    image, wcs = field(*source)
    u, v = rng.uniform(-1, 1, (2, 3600))
    if key == 'eos-cloud':
        # Roughly 20 degrees across. Exclude the bright foreground below the field.
        i, j = 159 + u * 105, 159 + v * 109
        keep = (u*u + v*v < 1) & (image[j.astype(int), i.astype(int), 0] > .047)
    else:
        # SIMBAD optical ellipse, PA 90 degrees east of equatorial north.
        center = SkyCoord(24.8922, 5.3641, unit='deg', frame='galactic').icrs
        sky = center.spherical_offsets_by(u * 5.1 * arcmin, v * 3 * arcmin).galactic
        i, j = wcs.world_to_pixel_values(sky.l.deg, sky.b.deg)
        keep = u*u + v*v < 1
    idx = np.flatnonzero(keep)[:800 if key == 'eos-cloud' else 420]
    i, j = i[idx], j[idx]
    l, b = np.radians(wcs.pixel_to_world_values(i, j))
    r = distance + depth * np.clip(rng.normal(size=len(i)), -2, 2)
    points = np.column_stack((r*np.cos(b)*np.cos(l), r*np.cos(b)*np.sin(l), r*np.sin(b)))
    samples = image[np.rint(j).astype(int), np.rint(i).astype(int)]
    projected[key] = dict(radius_pc=width, points=np.round(points, 4).flatten().tolist(),
                          weights=weights(samples, floor, span))

# A schematic bipolar cavity around IRAS 18148-0440. Axis from Oya et al.
# (2018), PA 105 degrees. The broad walls are unresolved by IRIS.
east, north = SkyCoord(274.37458963, -4.66082665, unit='deg').spherical_offsets_to(sky[idx].icrs)
angle = np.radians(105)
along = np.abs(east.arcmin * np.sin(angle) + north.arcmin * np.cos(angle))
across = np.abs(east.arcmin * np.cos(angle) - north.arcmin * np.sin(angle))
walls = np.exp(-((across - .42 * along) / .4)**2 - (along / 2.4)**2) * np.minimum(1, along / .6)
projected['ldn-483']['near_ir'] = ''.join(format(round(15 * w), 'x') for w in walls)

# A sub-parsec spine within the much coarser Chamaeleon/Musca envelope,
# from the Chamaeleon cutouts and CO display contour.
y, x = np.where(cha[..., 2] > 5)
l, b = cha_wcs.pixel_to_world_values(x, y)
idx = rng.permutation(np.flatnonzero((l > 299) & (l < 303) & (b > -12)))
l, b = np.radians([l[idx], b[idx]])
r = rng.uniform(171, 173, len(idx))
points = np.column_stack((r*np.cos(b)*np.cos(l), r*np.cos(b)*np.sin(l), r*np.sin(b)))
samples = cha[y[idx], x[idx]]
projected['musca-cloud'] = dict(radius_pc=.44, points=np.round(points, 4).flatten().tolist(),
                                weights=weights(samples, [.2, 8, 1], [1.4, 30, 21]))

out = root / 'catalog-work/molecular-clouds/nearby.json'
out.write_text(json.dumps(dict(sources=sources, lupus=lupus, projected=projected), separators=(',', ':')) + '\n')
