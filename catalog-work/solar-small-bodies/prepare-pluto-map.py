"""Replace the unobserved south of NASA's Pluto texture with a neutral tone.

Usage: prepare-pluto-map.py <texture extracted from Pluto_1_2374.glb> <output.jpg>
Uses the requirements.txt environment. Always start from the original texture, not the output.
"""
import sys

import numpy as np
from PIL import Image, JpegImagePlugin

# Southern limit of the New Horizons imagery, traced on the 2048 x 1024 texture (x, y).
EDGE = [(0, 706), (50, 692), (100, 676), (150, 657), (200, 632), (250, 599), (280, 586), (330, 596),
        (380, 612), (470, 616), (560, 614), (600, 618), (640, 634), (700, 645), (750, 658), (800, 678),
        (850, 688), (900, 692), (980, 686), (1040, 670), (1100, 650), (1150, 638), (1200, 650), (1300, 674),
        (1400, 692), (1480, 699), (1550, 690), (1620, 671), (1675, 656), (1720, 667), (1800, 687),
        (1870, 708), (1930, 716), (2000, 712), (2048, 706)]
SOFTEN_DEG = 12   # blur starts this far inside the imagery
FADE_DEG = 38     # fully neutral this far beyond its edge
EDGE_BLUR_DEG = 4  # blur width at the edge; it keeps growing beyond
SIGMAS_DEG = [0, 0.25, 0.5, 1, 2, 4, 8, 16]
RADIUS_DEG, SCALE = 115, 6  # south-polar equidistant working plane, pixels per degree


def smoothstep(value):
    value = np.clip(value, 0, 1)
    return value * value * (3 - 2 * value)


def sample(image, y, x):
    """Bilinear lookup, clamped at the borders."""
    y, x = np.clip(y, 0, image.shape[0] - 1.001), np.clip(x, 0, image.shape[1] - 1.001)
    top, left = y.astype(int), x.astype(int)
    dy, dx = (y - top)[..., None], (x - left)[..., None]
    return ((image[top, left] * (1 - dx) + image[top, left + 1] * dx) * (1 - dy)
            + (image[top + 1, left] * (1 - dx) + image[top + 1, left + 1] * dx) * dy)


def gaussian(image, sigma):
    frequency = np.fft.fftfreq(image.shape[0])[:, None] ** 2 + np.fft.rfftfreq(image.shape[1]) ** 2
    kernel = np.exp(-2 * (np.pi * sigma) ** 2 * frequency)
    return np.fft.irfft2(np.fft.rfft2(image) * kernel, image.shape)


def directions(longitude, latitude):
    return np.stack([np.cos(latitude) * np.cos(longitude), np.cos(latitude) * np.sin(longitude), np.sin(latitude)], -1)


source = Image.open(sys.argv[1])
pixels = np.asarray(source.convert('RGB')).astype(np.float32)
height, width = pixels.shape[:2]
assert (width, height) == (2048, 1024)
edge = np.interp(np.arange(width) + 0.5, *zip(*EDGE))
rows = np.arange(height)[:, None] + 0.5
observed = rows < edge
area = np.sin(np.pi * rows / height) * observed
neutral = (pixels * area[..., None]).sum((0, 1)) / area.sum()

# A polar plane keeps the blur continuous across the map seam and the pole.
size = 2 * RADIUS_DEG * SCALE + 1
v, u = np.mgrid[:size, :size] - RADIUS_DEG * SCALE
colatitude = np.hypot(u, v) / SCALE
x = (np.arctan2(v, u) / (2 * np.pi) % 1) * width - 0.5
y = height - colatitude / 180 * height - 0.5
wrapped = np.pad(pixels, ((0, 0), (2, 2), (0, 0)), mode='wrap')
plane = sample(wrapped, y, x + 2)
known = y + 0.5 < np.interp(x + 0.5, np.arange(width) + 0.5, edge, period=width)
# Angular distance from the imagery edge, negative inside the imagery.
edge_points = directions((np.arange(0, width, 4) + 0.5) / width * 2 * np.pi, np.pi / 2 - edge[::4] / height * np.pi)
points = directions(np.arctan2(v, u), np.radians(colatitude - 90))
distance = np.degrees(np.arccos(np.clip(np.stack([(row @ edge_points.T).max(-1) for row in points]), -1, 1)))
distance = np.where(known, -distance, distance)

# Blur only real imagery, so none of the model's own fill leaks in. Where a blur
# runs out of imagery it takes over from the next coarser one, ending in neutral.
levels = [np.full_like(plane, neutral)]
for sigma in reversed(SIGMAS_DEG):
    weight = gaussian(known.astype(float), sigma * SCALE)[..., None]
    blurred = np.stack([gaussian(plane[..., c] * known, sigma * SCALE) for c in range(3)], -1)
    trust = smoothstep(weight * 5)
    levels.insert(0, blurred / np.maximum(weight, 1e-6) * trust + levels[0] * (1 - trust))
blur = EDGE_BLUR_DEG * np.clip((distance + SOFTEN_DEG) / SOFTEN_DEG, 0, None) ** 2
level = np.interp(blur, SIGMAS_DEG, np.arange(len(SIGMAS_DEG)))
result = np.zeros_like(plane)
for index, image in enumerate(levels):
    result += image * np.clip(1 - np.abs(level - index), 0, 1)[..., None]
fade = smoothstep((distance + SOFTEN_DEG) / (FADE_DEG + SOFTEN_DEG))[..., None]
result = result * (1 - fade) + neutral * fade

# Return to the map, leaving every pixel north of the softened strip untouched.
longitude = (np.arange(width) + 0.5) / width * 2 * np.pi
radius = (height - rows) / height * 180 * SCALE
target = [radius * np.sin(longitude) + RADIUS_DEG * SCALE, radius * np.cos(longitude) + RADIUS_DEG * SCALE]
changed = sample(distance[..., None], *target)[..., 0] > -SOFTEN_DEG
changed &= radius < (RADIUS_DEG - 1) * SCALE
filled = sample(result, *target)
output = np.where(changed[..., None], filled, pixels)
Image.fromarray(np.clip(output + 0.5, 0, 255).astype(np.uint8)).save(
    sys.argv[2], qtables=source.quantization, subsampling=JpegImagePlugin.get_sampling(source), optimize=True)
print('Neutral sRGB', neutral.round().astype(int), 'changed', f'{changed.mean():.0%}')
