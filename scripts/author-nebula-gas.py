#!/usr/bin/env python3
"""Simulate the gas of a round nebula as one fixed volume that src/nebula-volume.ts looks into from any side.

    python3 scripts/author-nebula-gas.py <image directory> [--only id,id]
    python3 scripts/author-nebula-gas.py <image directory> --hd full|touch [--only id,id]
    python3 scripts/author-nebula-gas.py --pack

Turbulent gas fills the nebula's measured shell. Light from the central stars is used up along every direction by the gas it keeps
glowing, which leaves bright fronts on dense clumps and shadows behind them. Then the broad light and color seen from the Sun are scaled
to the photograph's. Its detail stays out: forced onto the gas, it looks like a flat picture that dissolves as soon as the view turns.
All threads and clumps are simulated, and look alike from every side. Run
scripts/author-nebula-traces.py first: it writes <id>.trace.png and <id>.warm.png into the image directory. Needs numpy and Pillow.
Every run ends by packing: it notes the box that holds each nebula's gas, and gathers all nebulae in one coarse volume for the distant view.
"""
import argparse
import importlib.util
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

OUTPUT = Path(__file__).resolve().parent.parent / "src/data/nebula-volumes"
FAR = OUTPUT.parent / "nebula-far"
FINE = OUTPUT.parent / "nebula-hd"
SIZE = 192
# Cells along each nebula in the distant view, and nebulae side by side there.
FAR_CELLS = 24
FAR_COLUMNS = 7
# Optical depths of light and dust in one cell that are too faint to see.
FAINTEST = 2e-4, 3e-4
# Slices of the depth lie side by side in the pictures.
COLUMNS = 12
# Pixels along each side of the picture that turns natural colors into invented ones.
INVENTED = 96
QUALITY = {"gas": 80, "smoke": 65}
# Dust reddens what lies behind it; src/nebula-volume.ts repeats this.
DUST_COLOR = np.array([0.62, 0.85, 1.15], np.float32)
# Light of doubly ionized oxygen, of hydrogen, and of sulfur and nitrogen at the edge of the ionized gas.
OXYGEN, HYDROGEN, SULFUR = (0.10, 1.0, 1.9), (1.9, 1.05, 0.18), (2.3, 0.22, 0.45)
# Lengths in arcmin. field: width of the trace. center: of the volume, toward north and increasing longitude. half: half its width.
# bubbles: center toward north and longitude, radius of the cavity, radius where the shell fades, and the half angle (degrees) of an
# opening toward the Sun, 0 for none. raise: how much the photograph may brighten the gas.
# back: density of the shell's far side. flat: depth of the bubbles relative to their width. depth: of the volume's center behind the catalogued
# position; a fifth number of a star or a sixth of a bubble is its own. colors: other colors than those three.
# veil: density left in the opening. clouds: cold clouds along lines
# of points (north, longitude, depth, radius); fray: how ragged they are, and the longest
# wave of that; opaque: how dense, for all or for each; torn: how far they fray into shreds. bare: optical depth
# of the glow beyond which loose dust is left out. swept: below 1, structure is drawn out away from the first star. flare: how much brighter
# gas glows beside the first star, and the distance where that halves. contrast: of the clumps. dull: how little cold dust
# glows on its skin. steps: samples along a ray,
# fewer for soft gas. cage: of measured filaments: strength of the measured points, how far they join along their filament and how much of the haze around them is
# left out, strength of the simulated threads, their clumps, the oxygen around them and the glow inside. thin: share of the usual dust. round: fades toward a sphere, for gas
# that fills the volume; the radius of the opening view in src/nebula-volume.ts. top: percentile of the strongest light kept, higher for a small bright core; densest: the same for the dust, for a few small dark clouds. streaks: a direction (north, longitude) along which structure is drawn out to a
# multiple of 1 / the third number. warp: how far layers bend in depth. calm: radii inside and outside
# which the gas is smoother, and how much of its structure remains there. rings: radius, width, height, tilt from the line of sight, side it leans to
# (degrees from north toward increasing longitude), density. scattered: stars whose light dust reflects (north, longitude, strength, depth), and
# its reach. detail: the finest light that follows the
# photograph, as a share of the volume. hues: the same for the invented colors. fine: size of the clumps, smaller for more,
# for bubbles that fill little of the volume. carved: whether hollows also clear the cold threads of the walls they cut into. stars: where the light comes from, the reach of its bubbles (None: everywhere), and the share of
# directions in which it breaks out of the gas. reflect: clouds that also reflect starlight: how strongly, the distance from the first star where
# that halves, and its color. bow: a shock around the moving first star: its lead, width of the arc, thickness, length, density, and the direction
# (north, longitude) the star moves in. husks: thin ellipsoidal shells around the first star: polar and equatorial radius, thickness, then tilt, side and
# density as for rings, whose seventh number makes them flare outward (0: not), and a place (north, longitude, depth) if it is not the star; rings take one after that number. oval: how much
# longer rings and husks are along a direction on the sky (degrees from north toward increasing longitude). hot: radius of the hottest gas, instead of the first cavity's.
# lobes: two hollow lobes around the first star after Solf & Ulrich (1985): reach at the poles and at the equator, a power that narrows them, the latitude
# where they end open (100: closed; negative: only the lobe that the axis points along), thickness, then as for husks from tilt on. Larger ones first. profile: their measured reach at each latitude, as a share
# of the reach at the poles, instead of that formula. rough: how far single clumps dent husks, lobes and rings.
# focus: a place (north, longitude, depth) around which the cells are packed more tightly, and the radius where they widen. pillars: eroded columns
# along lines of points like the clouds', each after how dense it is; solid: how much light they absorb; steam: how strongly the gas that light boils off
# them glows, and its color.
# plain: the photograph steers only how bright the gas is, which keeps its own colors.
# shocks: spheres (north, longitude, depth, radius) whose joined surface is a blast wave; layers: its crumpled sheets, each with a scale and how
# deep its ripples are; sheet: their thickness in cells. Threads appear where a sheet is seen edge on.
# struck: a cold cloud before such a wave, its density and lumps along a line (north, longitude, depth, radius).
# size: cells along each side, where fine shapes need more. firm: how many of the first clouds keep their shape instead of fraying.
# slab: how far the gas reaches in depth to either side, for a nebula much flatter than its cube. Stray specks beyond would keep the box open and cost memory.
# wall: the edge of a cloud that a star outside lights, as points along it (north, longitude), its depth, how far it reaches in depth, how thick
# the cloud behind it is, how far gas streams off it toward the first star, and the density of the cloud and of that gas.
# shade: how strongly dust shades the dust behind it from the first star it reflects. sheets: thin glowing sheets seen edge on: two ends (north, longitude), depth, thickness, extent in depth, density.
NEBULAE = {
    # Radio observations give a shell from 17 to 46 arcmin (7 to 19 pc) with a hole toward us (Celnik 1985; Planck XXXIV).
    "rosette-nebula": {"field": 130, "center": [-1.2, -12.5], "half": 62, "seed": 7, "ragged": 0.2, "threads": 1.6, "back": 1,
                       "raise": 2.5, "colors": [[1.3, 1.0, 1.2], [1.9, 0.75, 0.9], [2.2, 0.5, 0.55]],
                       "bubbles": [[-1.2, -12.5, 18, 42, 54]], "stars": [[-2.9, -11.4, None, 0.35]]},
    # The lower loop is a shell of 30 arcmin (19 pc) around a cavity, about 10 thick (Costa & Spangler 2018); the upper lobe is estimated.
    # The Fish Head, IC 1795, has stars of its own.
    "heart-nebula": {"field": 188, "center": [-9, -3], "half": 78, "seed": 11, "ragged": 0.13, "threads": 0.6, "back": 0.3, "raise": 6,
                     "bubbles": [[-28, 17, 30, 41, 62], [19, 9, 18, 31, 60], [20, -50, 4, 13, 45]],
                     "stars": [[0, 0, [0, 1], 0.4], [20, -51, [2], 0.3]]},
    # W5: the round eastern bubble around HD 18326 and the western one of two merged hollows around HD 17505. Little neutral gas surrounds
    # them, so they formed in a sheet or filament instead of a round cloud (Deharveng et al. 2012, A&A 546, A74). The tiny Sh 2-198 beside
    # them is too small for the cells.
    "soul-nebula": {"field": 190, "center": [8, 18], "half": 66, "seed": 5, "colors": [[0.9, 0.9, 1.1], [1.9, 0.75, 0.9], [2.2, 0.5, 0.5]], "ragged": 0.24, "threads": 1.8, "back": 0.8, "raise": 3.5, "flat": 0.78,
                    "fine": 1.6, "carved": True, "bubbles": [[30, 47, 14, 27, 42], [-4, 8, 20, 35, 46], [18, 12, 13, 26, 44]],
                    "stars": [[-1, -2, [1, 2], 0.35], [34.8, 48.3, [0], 0.3]]},
    # A cavity in the face of the molecular cloud. Theta1 Orionis C stands only 0.15 to 0.2 pc (about 1.5 arcmin) before its bright back wall,
    # and the thin Veil closes it some 2 pc in front (O'Dell et al. 2009, 2020; Abel et al. 2019). M43 is a bubble of its own around
    # NU Orionis. The clouds are the dark bay and the lane before M43; the Bright Bar is too narrow for the cells.
    "orion-nebula": {"field": 44, "center": [-2.5, 0], "half": 22, "depth": -6, "seed": 29, "ragged": 0.18, "threads": 0.8, "back": 1, "raise": 6, "veil": 0.12,
                     "carved": True, "detail": 68, "swept": 0.75, "contrast": 0.8, "flare": [12, 3], "round": 15.5, "top": 99.99,
                     "bubbles": [[-5.5, 4, 9.5, 14.5, 62, -7], [-7.5, -5, 7, 11.5, 62, -5.5], [6.3, -4.6, 0.4, 3.8, 0, 0]],
                     "clouds": [[[10, 2, 0, 1.7], [6, 0.8, -2.5, 1.2], [3.2, 0.6, -3.5, 0.9], [1.3, 0.4, -3.5, 0.45]],
                                [[7.5, 0.8, -2, 1.1], [7.3, -2.5, -3.5, 0.7], [8.8, -5.2, -3.5, 0.45]]],
                     "stars": [[-0.1, 0.1, [0, 1, 2], 0.35, 0], [6.5, -4.8, [2], 0.3, -0.3]]},
    # A bubble some 30 pc in radius around the O8 star Lambda Orionis (Sahan & Haffner 2016), in a cloud that is both a ring and a shell (Lee et al.
    # 2015). Its lobes follow the H-alpha map, their cavities are estimated. The clouds are B35, whose head points at the star, and B30 on the rim.
    "lambda-orionis-nebula": {"field": 600, "center": [30, 40], "half": 300, "seed": 21, "ragged": 0.22, "threads": 0.8, "back": 0.6, "raise": 2.5,
                              "carved": True, "steps": 48, "contrast": 0.65, "detail": 64, "swept": 0.85, "round": 225,
                              "colors": [[1.6, 0.9, 1.1], [2.1, 0.5, 0.55], [2.1, 0.4, 0.32]],
                              "bubbles": [[-25, 10, 110, 190, 50], [75, 120, 75, 145, 50], [125, 10, 80, 150, 45]],
                              "clouds": [[[175, 185, 20, 24], [92, 114, 20, 10]], [[85, -150, -20, 14], [15, -160, 0, 20], [-45, -160, 20, 16]]],
                              "stars": [[-2, -1, None, 0.3]]},
    # A bubble about 40 pc in radius around the older stars of Orion OB1 (Foley et al. 2023) with a shell about a degree thick (Ochsendorf et al. 2015).
    # It holds little dust. The stars of the Belt light it; its depth equals its width.
    "barnards-loop": {"field": 1500, "center": [65, 0], "half": 660, "seed": 21, "ragged": 0.1, "threads": 0, "back": 1, "raise": 3, "veil": 0.35, "thin": 0.25,
                      "steps": 64, "contrast": 0.9, "detail": 64, "fine": 1.5, "round": 460, "colors": [[1.95, 0.41, 0.82], [2.1, 0.38, 0.76], [2.2, 0.32, 0.64]],
                      "bubbles": [[65, 0, 340, 430, 50]], "stars": [[190, -70, None, 0.35]]},
    # A thin shell some 115 pc in radius (Chanot & Sivan 1983) and, in its lower half, the smaller one around Gamma Velorum: 70 pc in radius and
    # 353 pc away in 3D dust maps (Gao et al. 2025). Naos and Gamma Velorum light it. So large and soft that few cells are enough.
    "gum-nebula": {"field": 2700, "size": 96, "quality": 92, "center": [0, 0], "half": 1350, "seed": 5, "ragged": 0.12, "threads": 0, "back": 0.9, "raise": 4, "veil": 0.35, "thin": 0.2,
                   "steps": 64, "contrast": 0.95, "detail": 48, "fine": 1.3, "round": 1050, "colors": [[1.95, 0.41, 0.82], [2.1, 0.38, 0.76], [2.2, 0.32, 0.64]],
                   "bubbles": [[0, 0, 850, 1080, 50, 0], [-370, 120, 430, 660, 50, 0]], "stars": [[-342, 288, None, 0.4, -100], [-162, -118, None, 0.4, -175]]},
    # The gas that the runaway star Zeta Ophiuchi lights, about 12 pc in radius (McCallum et al. 2025). The L156 complex lies across its near side and
    # L204 toward its eastern edge (Tachihara et al. 2000), where the H-alpha map shows their lanes. The hollows and all depths are estimated.
    "sh-2-27": {"field": 900, "center": [5, 5], "half": 400, "seed": 21, "ragged": 0.16, "threads": 0.5, "dull": 0.85, "back": 0.8, "raise": 2.5, "veil": 0.06,
                "carved": True, "steps": 64, "contrast": 1.1, "detail": 68, "swept": 0.85, "round": 330, "top": 99.99,
                "fray": [0.6, 5], "opaque": 3.2, "torn": 0.35, "colors": [[1.7, 0.7, 0.95], [2.1, 0.45, 0.65], [2.2, 0.34, 0.42]],
                "bubbles": [[5, 5, 135, 285, 55, 0], [110, 110, 65, 170, 0, 60], [-130, -90, 70, 170, 55, -40]],
                "clouds": [[[-75, 140, -225, 9], [-110, 118, -235, 11], [-144, 96, -240, 12], [-168, 49, -240, 13], [-180, 14, -235, 13], [-205, -10, -220, 12], [-222, -28, -205, 9]],
                           [[-235, -80, -180, 8], [-255, -72, -170, 11], [-275, -66, -160, 9]], [[30, -40, -255, 8], [-20, -70, -255, 14], [-50, -95, -250, 20], [-70, -115, -240, 12]]],
                "stars": [[-1, -1, None, 0.3, 0]]},
    # Thin gas around Spica, 12 pc in radius. In the south it ends in the denser wall where the Local Bubble meets Loop I; in the north it
    # thins out (Park et al. 2010; Choi et al. 2013). The hollows and all depths are estimated.
    "spica-nebula": {"field": 1400, "center": [-10, 0], "half": 640, "seed": 31, "ragged": 0.2, "threads": 0, "back": 1, "raise": 2.5, "veil": 0.3, "thin": 0.1,
                     "steps": 40, "contrast": 0.95, "detail": 48, "fine": 1.3, "round": 480, "colors": [[1.8, 0.55, 0.95], [2.0, 0.42, 0.78], [2.2, 0.32, 0.6]],
                     "bubbles": [[40, 0, 150, 420, 50, 0], [-110, 30, 120, 330, 50, -40]], "stars": [[0, 0, None, 0.35, 0]]},
    # Gas around Delta Scorpii. A fainter shell surrounds its bright core in the west. The hollows and all depths are estimated.
    "sh-2-7": {"field": 480, "center": [5, 25], "half": 205, "seed": 21, "ragged": 0.22, "threads": 0.4, "dull": 0.85, "back": 0.9, "raise": 3, "veil": 0.1, "thin": 0.5,
               "carved": True, "steps": 56, "contrast": 1.1, "detail": 60, "swept": 0.85, "round": 165, "top": 99.99, "colors": [[1.7, 0.7, 0.95], [2.1, 0.45, 0.65], [2.2, 0.34, 0.42]],
               "bubbles": [[8, 25, 62, 150, 50, 0], [-30, 75, 34, 90, 0, 25], [30, -50, 32, 95, 50, -15]], "stars": [[15.8, 10.6, None, 0.35, 0]]},
    # A bubble around Pi Scorpii that eats into the dusty wall beside it, which reflects the star's blue light. The wall follows the WISE map; its
    # depth and the hollow are estimated.
    "sh-2-1": {"field": 300, "center": [18, -12], "half": 118, "seed": 21, "ragged": 0.16, "threads": 0.4, "dull": 0.9, "back": 1, "raise": 4, "veil": 0.12, "thin": 0.6,
               "carved": True, "steps": 72, "contrast": 1.1, "detail": 60, "round": 95, "top": 99.95, "fray": [0.8, 5], "opaque": 0.25, "torn": 0.3,
               "colors": [[1.7, 0.7, 0.95], [2.1, 0.42, 0.55], [2.2, 0.32, 0.4]], "reflect": [2.5, 60, [0.42, 0.68, 1.05]],
               "bubbles": [[2, 6, 18, 52, 50, 0]],
               "clouds": [[[66, -6, 0, 7], [39, -26, 0, 11], [21, -36, 2, 12], [0, -47, 4, 11], [-34, -64, 8, 8]], [[30, -34, 2, 9], [43, -51, 8, 9], [73, -60, 14, 9], [103, -77, 18, 7]],
                          [[73, -60, 14, 7], [94, -30, 20, 8], [107, 4, 22, 9], [94, 60, 22, 8]], [[-10, -36, -8, 5], [-15, -18, -14, 6], [-30, 9, -18, 7], [-47, 45, -16, 5]]],
               "stars": [[-0.4, 0.6, None, 0.3, 0]]},
    # Interstellar gas that a fast hot white dwarf lights on its way through (Ziegler et al. 2012), with the shock it drives and a bright ridge beside
    # it. Their shapes follow the photograph; all depths are estimated.
    "abell-35": {"field": 26, "center": [0, 1], "half": 11.5, "seed": 31, "ragged": 0.1, "threads": 0, "back": 1, "raise": 4, "veil": 0.35, "thin": 0.25,
                 "steps": 72, "contrast": 0.8, "detail": 80, "round": 9, "top": 99.99, "colors": [[0.35, 1.25, 1.3], [2.0, 0.55, 0.65], [2.2, 0.32, 0.42]],
                 "bubbles": [[0, 1.2, 2.2, 7.4, 45, 0]], "bow": [0.3, 0.85, 0.28, 3.2, 3, -0.2, -1],
                 "sheets": [[[-1.4, 5.4], [-3.3, -5.4], 0, 0.5, 3, 2.2], [[-2.8, 2.2], [-3.9, -1.9], -1, 0.3, 2, 1.3]],
                 "stars": [[0, 0, None, 0.35, 0]]},
    # A dense waist seen almost edge on inside a longer ellipsoid whose axis leans some 15 degrees from the plane of the sky. The gas inside is
    # hotter and thinner; the thickness of the shells is estimated.
    "dumbbell-nebula": {"field": 11, "center": [0, 0], "half": 5.3, "seed": 21, "ragged": 0.07, "threads": 0, "back": 1, "raise": 6, "detail": 120, "contrast": 0.9, "swept": 0.7,
                        "round": 4.5, "top": 99.99, "thin": 0.5, "hot": 1.75, "colors": [[0.3, 1.25, 1.0], [1.5, 0.95, 0.9], [2.2, 0.5, 0.7]], "bubbles": [[0, 0, 0.2, 1.6, 0]],
                        "husks": [[3.95, 2.95, 0.05, 75, -4, 0.42], [3.2, 2.7, 0.05, 75, 6, 0.3]],
                        "rings": [[1.6, 1.0, 1.5, 75, -4, 0.8, 1], [2.55, 0.35, 1.7, 75, -4, 1.1, 1]], "stars": [[0, 0, None, 0.4]]},
    # A cloud that the young star HD 200775 lit up and hollowed out: its outflow carved a cavity with two lobes (Fuente et al. 1998). The cavities
    # follow the photograph; their depths are estimated.
    "iris-nebula": {"field": 20, "center": [0, 0], "half": 10, "seed": 31, "ragged": 0.14, "threads": 0, "back": 1, "raise": 6, "detail": 100, "contrast": 1.9, "fine": 1.5, "flat": 0.8, "veil": 0.12,
                    "top": 99.99, "colors": [[0.3, 0.68, 1.7], [1.35, 1.5, 1.7]], "stars": [], "scattered": [[0, 0, 3]], "reach": 2.2, "shade": 6, "thin": 2,
                    "bubbles": [[0, 0, 0.3, 6.4, 0, 0], [2.2, -1.7, 1.2, 3, 50, 0], [5.4, -4.7, 1.7, 3.6, 50, -0.5], [-1.7, 2, 1, 2.6, 50, 0]]},
    # A chain of comet-shaped clouds at the edge of the Orion-Eridanus superbubble, whose heads point at Orion. It follows the WISE map. For the light,
    # Rigel is assumed to be as far away as the clouds; their depths are estimated.
    "witch-head-nebula": {"field": 380, "center": [10, 25], "half": 155, "steps": 64, "seed": 21, "ragged": 0.2, "threads": 0, "back": 1, "raise": 4, "detail": 100, "contrast": 1.2, "fine": 1.6,
                          "top": 99.95, "colors": [[0.5, 0.85, 1.6], [0.85, 1.15, 1.6]], "stars": [], "scattered": [[158, 100, 3.5]], "reach": 130, "shade": 5, "thin": 1.5,
                          "fray": [0.5, 6], "torn": 0.4, "bubbles": [],
                          "clouds": [[[121, -49, -14, 8], [94, -60, -12, 13], [69, -54, -6, 12], [47, -44, 0, 9], [28, -39, 4, 6]], [[80, -9, -10, 4], [69, -26, -6, 11], [47, -15, 0, 15], [32, 4, 4, 15], [6, 21, 8, 14], [-13, 39, 12, 9]],
                                     [[29, 36, -2, 4], [12, 38, 4, 5], [-4, 41, 8, 6]], [[-4, 21, 8, 10], [-21, 6, 14, 9], [-34, -4, 20, 5]],
                                     [[-26, 54, 12, 9], [-43, 56, 14, 11], [-62, 73, 18, 10], [-79, 94, 24, 9], [-103, 111, 30, 8]]]},
    # The brightest part of Orion B: dust around HD 38563 A and B, with a dark band before it and smaller clouds behind that. The band and the
    # clouds follow the photograph; all depths are estimated.
    "messier-78": {"field": 30, "center": [0, 0], "half": 12, "seed": 21, "ragged": 0.18, "threads": 0, "back": 1, "raise": 3, "detail": 100, "contrast": 1.6, "fine": 1.4, "flat": 0.8, "veil": 0.12,
                   "top": 99.99, "colors": [[0.28, 0.65, 1.3], [1.3, 1.45, 1.55]], "stars": [], "scattered": [[0.4, 0.4, 2.4], [-1.3, -5, 0.9, 1], [-8.1, 0.2, 0.8, 0.5]], "reach": 2.4, "shade": 4, "thin": 1.4,
                   "fray": [0.6, 5], "opaque": 3, "torn": 0.5, "bubbles": [[0.5, 2.5, 0.3, 6.2, 0, 0.5], [-1.5, 3, 1.4, 3.4, 55, -0.5], [-2, -5.5, 0.3, 4.2, 0, 1.5], [-8.2, 0.5, 0.2, 2.4, 0, 1]],
                   "clouds": [[[4.6, -0.6, -2.6, 0.7], [2.6, -2, -3, 1], [0.6, -2.7, -3.1, 0.7], [-3, -2.6, -3, 0.8], [-5.6, -0.9, -2.8, 0.8], [-9, 1.7, -2, 1]],
                              [[-2.6, -3.8, -2.6, 0.35], [-3.9, -5.2, -2.6, 0.6], [-2.4, -8, -2, 0.4]]]},
    # A bubble of thin gas around 42 Orionis (Pabst et al. 2020) in the dust that its stars light. The dark lanes before it draw the running man; they
    # follow the photograph, and all depths are estimated.
    "running-man-nebula": {"field": 24, "center": [0, 0], "half": 12, "seed": 7, "ragged": 0.18, "threads": 0, "back": 1, "raise": 6, "detail": 70, "contrast": 1.6, "fine": 1.4, "flat": 0.85, "veil": 0.15,
                           "top": 99.99, "colors": [[0.4, 0.7, 1.35], [1.1, 1.2, 1.5]], "stars": [], "scattered": [[1.3, 1.7, 2.6], [0, -5.9, 0.9, 0.5], [4.3, 4.7, 0.9, 0.5]], "reach": 3, "shade": 3, "thin": 1.2,
                           "fray": [0.7, 5], "opaque": 2, "torn": 0.3, "bubbles": [[0.5, 0, 0.3, 8.4, 0, 0.5], [1.2, 1.5, 2, 5, 55, 0], [0.2, -5.6, 1, 3, 50, 0]],
                           "clouds": [[[9.6, 0, -3, 0.5], [6.7, -0.4, -3.6, 0.9], [4.1, -1.9, -4, 0.8], [1.9, -2.6, -4, 0.6], [-1.1, -3.3, -3.6, 0.4]], [[4.1, -1.9, -4, 0.4], [5, -4, -3.6, 0.6], [6.4, -5.6, -3, 0.4]],
                                      [[-1, 8, -3, 0.8], [-3.3, 5.6, -3.6, 1.7], [-6, 4, -3.4, 1.6]]]},
    # The blast wave of the Cygnus Loop, with its extension in the south (Fesen et al. 2018). Where its sheets are bright follows the photograph; their
    # folds are simulated.
    "veil-nebula": {"field": 236, "center": [5, 12], "half": 104, "seed": 14, "raise": 12, "detail": 30, "fine": 1.5, "sheet": 0.75, "top": 99.98, "thin": 0.35, "plain": True, "colors": [[0.12, 1.15, 1.2], [2.2, 0.5, 0.42]],
                    "shocks": [[8, 18, 0, 76], [-38, -26, 0, 52]], "layers": [[1.02, 0.03], [0.98, 0.035], [0.95, 0.04], [0.91, 0.045], [0.86, 0.05]]},
    # One cavity about as deep as it is wide around NGC 6611 (Karim et al. 2025), whose brightest star is HD 168076. The Pillars of Creation and the
    # Spire follow the photograph; along the line of sight Pillar 1 leans behind the cluster and Pillar 3 stands nearest (McLeod et al. 2015).
    # The other hollows and all exact depths are estimated.
    "eagle-nebula": {"field": 46, "center": [-1, -1], "half": 19, "seed": 31, "ragged": 0.12, "threads": 0.3, "dull": 0.85, "back": 1, "raise": 3, "veil": 0.03,
                     "carved": True, "bare": 0.16, "detail": 80, "swept": 0.85, "contrast": 0.9, "fine": 1.4, "flare": [2, 4], "round": 16, "top": 99.99,
                     "fray": [0.7, 6], "opaque": 0.8, "torn": 0.5, "focus": [-3.4, -1.5, -0.6, 2.2], "steam": [16, [2.3, 1.35, 0.4]], "solid": 170, "calm": [8, 24, 0.45], "colors": [[0.5, 0.95, 1.15], [1.9, 0.75, 0.9], [2.2, 0.45, 0.42]],
                     "bubbles": [[-1, -2, 1, 15.5, 0, 6], [-1, -3.5, 7.5, 13, 62, 0], [-6.5, 2.5, 4, 9, 55, 0], [9.5, 7.7, 1.6, 4.5, 50, 0]],
                     "clouds": [[[-0.6, 1.4, -5, 0.4], [1.5, 2.3, -6.5, 1], [4, 4, -7.5, 1.8], [5, 9, -6, 2.4], [3, 14, -4, 2.4]], [[10.5, 7.4, -3, 0.5], [8.6, 7, -3.4, 1.1]],
                                [[-12, 1, 3, 2.4], [-10.5, -2, 2.6, 2]]],
                     "pillars": [[1.0, [-1.7, -0.8, 0.3, 0.13], [-1.85, -0.52, 0.42, 0.24], [-2.3, -0.54, 0.55, 0.2], [-2.8, -0.75, 0.5, 0.19], [-3.2, -0.95, 0.2, 0.22], [-3.6, -1.08, -0.4, 0.3], [-4, -1.05, -0.8, 0.18], [-4.4, -1.2, -1, 0.08]],
                                 [1.0, [-2.9, -1.26, 0.1, 0.05], [-3.2, -1.1, 0.1, 0.15]], [1.0, [-3.6, -1.1, -0.5, 0.26], [-3.72, -1.6, -0.9, 0.24], [-3.7, -1.95, -1.1, 0.26]],
                                 [1.3, [-1.85, -1.62, -0.5, 0.09], [-2.15, -1.67, -0.55, 0.17], [-2.6, -1.8, -0.7, 0.19], [-3.1, -1.95, -0.85, 0.22], [-3.6, -2.05, -1.05, 0.26], [-4, -2.05, -1.15, 0.16], [-4.4, -2.1, -1.15, 0.08]],
                                 [1.3, [-2.28, -2.3, -1.8, 0.09], [-2.5, -2.36, -1.75, 0.09], [-2.75, -2.48, -1.7, 0.08], [-3.05, -2.74, -1.65, 0.08], [-3.3, -2.72, -1.6, 0.04]], [1.0, [-2.76, -2.42, -1.7, 0.06], [-2.88, -2.2, -1.6, 0.06], [-2.86, -1.98, -1.2, 0.07]],
                                 [0.3, [-2.9, -2.5, -1.6, 0.1], [-3.5, -2.55, -1.4, 0.28], [-4.1, -2.75, -1.2, 0.34], [-4.7, -3.1, -1, 0.26]], [0.35, [-3.9, -1.5, -0.9, 0.3], [-4.4, -1.8, -0.9, 0.34], [-4.8, -2.1, -0.8, 0.4]],
                                 [0.3, [-3.9, -2.2, -1, 0.35], [-4.5, -2.3, -0.9, 0.5], [-5.2, -2.4, -0.7, 0.6], [-6, -2.4, -0.4, 0.7], [-7, -2.3, 0.2, 1], [-8.4, -2, 1, 1.4]], [0.6, [-4.55, -1.4, -0.8, 0.05], [-4.9, -1.7, -0.8, 0.16]],
                                 [0.8, [-4.75, -3.5, -1, 0.07], [-4.63, -4.2, -1, 0.1], [-5.05, -4.65, -0.9, 0.12], [-5.6, -5.15, -0.8, 0.07]], [0.8, [-5.4, -3.05, -0.6, 0.07], [-5.9, -3.35, -0.4, 0.24], [-6.5, -3.6, -0.2, 0.4], [-7.6, -3.9, 0.4, 0.9]],
                                 [0.35, [-6.7, -5.6, 0.6, 0.4], [-7.4, -3.6, 0.6, 0.7], [-7.7, -0.8, 1, 0.7], [-8.9, 0.6, 1.6, 0.6], [-9.6, 3, 1.8, 0.5]],
                                 [1.0, [-3.18, 3.78, -0.4, 0.11], [-3.6, 3.85, -0.4, 0.1], [-3.95, 4.12, -0.42, 0.15], [-4.6, 4.14, -0.45, 0.06]],
                                 [0.6, [-3.3, 4.4, -0.35, 0.1], [-3.7, 4.85, -0.4, 0.3], [-4.6, 5.1, -0.4, 0.36], [-5.4, 5.4, -0.45, 0.26], [-6.2, 5.85, -0.5, 0.15], [-7.2, 6.1, -0.55, 0.14], [-8, 6.8, -0.6, 0.2], [-9, 7.6, -0.6, 0.25]]],
                     "stars": [[1.6, -1.5, None, 0.4, 0]]},
    # A bubble some 40 pc in radius around Cygnus OB2 (Schneider et al. 2016) in a flat slab of gas, with hollows beside it where the radio map shows
    # rings. The clouds are the ridge of DR21 and W75N, the southern complex and the lane LDN 889 before Gamma Cygni's nebula. All depths are estimated.
    "cygnus-x": {"field": 480, "center": [0, 5], "half": 215, "seed": 12, "ragged": 0.2, "threads": 1.2, "dull": 0.85, "back": 0.7, "raise": 3, "veil": 0.06,
                 "carved": True, "detail": 44, "contrast": 1.4, "round": 165, "top": 99.99, "flat": 0.7,
                 "fray": [0.9, 5], "opaque": 2.5, "torn": 0.5, "colors": [[1.6, 0.95, 1.15], [2.1, 0.55, 0.68], [2.2, 0.36, 0.4]],
                 "bubbles": [[8, 5, 1, 150, 0, 14], [-4, 38, 62, 100, 60, -4], [88, 82, 32, 60, 55, 2], [5, -56, 20, 46, 52, 0], [92, -40, 28, 62, 50, 4], [-65, -65, 22, 48, 50, 5]],
                 "clouds": [[[34, 156, -25, 6], [0, 148, -42, 11], [-28, 140, -48, 12], [-62, 124, -40, 6]],
                            [[-25, -8, -56, 6], [-58, -24, -62, 14], [-100, -34, -52, 17], [-138, -50, -30, 7]],
                            [[-14, -10, -50, 4], [2, -50, -62, 9], [19, -90, -52, 5]], [[-22, 98, -58, 4], [-34, 66, -62, 10], [-26, 30, -58, 5]],
                            [[-50, 60, 50, 10], [-85, 0, 55, 22], [-95, -70, 45, 16]], [[48, 30, -56, 5], [82, 28, -60, 11], [122, 46, -40, 7]]],
                 "stars": [[-12, 43, [0, 1, 2, 4], 0.4, 0], [5, -56, [3], 0.3, 0], [-65, -65, [5], 0.3, 5]]},
    # The near side of Cygnus X, in its colors, so that the two look like one cloud: a hollow around ALS 19666, a smaller one in the southern wing and one in
    # the west. The largest of the clouds is LDN 889 before the two wings of the butterfly. The clouds follow the photograph; all depths are estimated.
    "sadr-region": {"field": 250, "center": [-14, -2], "half": 116, "seed": 23, "plain": True, "ragged": 0.3, "threads": 0.8, "dull": 0.85, "back": 0.9, "raise": 3, "veil": 0.1,
                    "carved": True, "detail": 80, "contrast": 1.3, "round": 88, "top": 99.99, "flat": 0.8, "bare": 0.12,
                    "fray": [0.8, 5], "opaque": 2.5, "torn": 0.5, "colors": [[1.6, 0.95, 1.15], [2.1, 0.66, 0.82], [2.15, 0.56, 0.68]],
                    "bubbles": [[-14, -2, 1, 88, 0, 14], [-6, 6, 18, 48, 55, 0], [-66, 20, 11, 32, 50, 2], [-10, -66, 17, 42, 55, 4], [46, 4, 14, 38, 50, 6]],
                    "clouds": [[[-10, -26, -44, 4], [-30, -8, -52, 7], [-46, 14, -54, 8], [-48, 42, -50, 9], [-62, 68, -40, 7]], [[-30, -8, -52, 5], [-52, -24, -48, 7], [-78, -36, -40, 9]],
                               [[18, 16, -46, 4], [30, 34, -46, 7], [44, 44, -40, 7]]],
                    "stars": [[0, 0, [0, 1, 3, 4], 0.4, 0], [-66, 20, [2], 0.3, 2]]},
    # The Flame is a bubble inside the Orion B cloud, around stars that its dark lanes hide. IC 434 is the edge of that cloud, which Sigma Orionis
    # lights from outside; gas streams off it toward the star (Bally et al. 2018), and the Horsehead stands before that glow. The edge, the lanes and the
    # Horsehead follow the photograph; all depths are estimated.
    "sh-2-277": {"field": 170, "size": 240, "steps": 128, "center": [-24, 9], "half": 44, "seed": 21, "ragged": 0.16, "threads": 0.2, "dull": 0.85, "back": 1, "raise": 4, "veil": 0.1,
                 "detail": 80, "contrast": 1.3, "wisps": 0.4, "round": 33, "top": 99.99, "densest": 99.995, "fray": [0.28, 8], "opaque": [2.4, 2.2, 2.2, 0.6, 0.6, 0.6, 3.55, 3.23, 2.5, 1.14, 2.33, 2.05, 1.31, 1.23, 0.7, 1.02, 1.36, 1.02], "torn": 0.5, "firm": 3,
                 "colors": [[1.6, 1.1, 1.0], [2.1, 0.55, 0.68], [2.2, 0.4, 0.45]],
                 "bubbles": [[-5, -8.5, 1, 14, 0, 3]],
                 "wall": {"points": [[-20, -3.8], [-24.1, -2.6], [-26.7, -0.5], [-28.3, 4.7], [-30.1, 10.6], [-32.6, 17.1], [-34.7, 22.9], [-37.1, 27.6], [-40.1, 32.9], [-41.9, 37.2], [-43, 45]],
                          "depth": 11, "deep": 25, "thick": 12, "reach": 13, "cloud": 1.2, "stream": 0.5},
                 "clouds": [[[-25.5, 19.7, -7, 2.2], [-28.5, 19.7, -11, 1.55], [-30.5, 20, -13.5, 1.25], [-32.3, 19.8, -15, 1.35], [-33.5, 19.25, -15, 1.35], [-33.8, 18.6, -15, 0.9]],
                            [[-33.9, 18.6, -15, 0.7], [-34.1, 17.7, -15, 0.55], [-34.2, 17.2, -15, 0.42]],
                            [[-33.9, 17.7, -15, 0.55], [-33.1, 17.4, -15, 0.55], [-32.6, 16.95, -15, 0.5], [-32.3, 16.6, -15, 0.35]],
                            [[-18, 23, 6, 4.5], [-21, 22, 0, 4], [-24.5, 21, -4.5, 3], [-27, 20, -9, 1.8]], [[-20, 16, 8, 3], [-24, 19, 0, 2.6], [-26.5, 20, -7, 1.6]],
                            [[-22, 31, 8, 3.5], [-25, 26, 0, 2.8], [-27, 21.5, -7, 1.5]],
                            [[-9.3, -2.5, -11.6, 0.84], [-8.3, -3.8, -13.1, 1.14], [-7.7, -5.3, -14.1, 1.5], [-7.4, -6.8, -14.1, 1.44], [-7.5, -7.6, -14.1, 1.25], [-7.9, -8.2, -14.1, 1.05], [-8.7, -9.4, -13.6, 0.48]],
                            [[-7.2, -6.2, -14.1, 1.2], [-6.5, -7.6, -14.1, 0.72], [-6.4, -8.4, -14.1, 0.48]],
                            [[-7, -9.3, -14.1, 0.6], [-7.4, -11, -13.6, 0.9], [-8, -12.5, -13.1, 0.9], [-8.5, -14, -12.6, 0.6]],
                            [[-8.2, -14, -11.6, 0.84], [-7.7, -17, -10.1, 1.56], [-7, -21, -8.6, 2.16]],
                            [[-7, -4, -14.1, 0.96], [-5.2, -4.1, -13.9, 0.66], [-3.5, -4.3, -13.6, 0.6], [-2.5, -4.9, -13.1, 0.5], [-1.2, -5.5, -12.6, 0.42]],
                            [[-6, -5.4, -14.1, 0.65], [-4, -5.1, -13.6, 0.55], [-2.8, -4.7, -13.2, 0.51]],
                            [[-6.3, -6.8, -14.1, 0.87], [-5, -8, -13.8, 0.58], [-3.7, -8.8, -13.4, 0.51]],
                            [[-6.8, -9.2, -14.1, 0.58], [-5.3, -10.2, -13.6, 0.58], [-4.4, -11.4, -13.2, 0.51]],
                            [[-9.5, -3.6, -12.6, 0.65], [-11.2, -4.6, -13.1, 0.49], [-12.7, -5.6, -12.6, 0.54], [-14.3, -6.8, -11.6, 0.43], [-15, -8.6, -10.6, 0.38]],
                            [[-8.9, -1.5, -11.1, 1.2], [-9, 2, -8.6, 1.92], [-8.5, 6, -5.6, 2.64]], [[-4.7, 2, -10.6, 0.65], [-4.4, -0.8, -12.1, 0.55]],
                            [[-2.6, -12.8, -11.6, 0.58], [-1.3, -12, -12.1, 0.61], [-1.1, -9.5, -12.6, 0.55], [-0.3, -7, -12.6, 0.58], [2, -7.2, -12.1, 0.51]]],
                 "stars": [[-67, 10.7, None, 0.1, 0], [-8.3, -5.9, [0], 0.4, 1]]},
    # Two cavities above and below the galactic plane: the northern one shaped by Trumpler 14, the southern one by Eta Carinae and Trumpler 16
    # (Rebolledo et al. 2021). Smaller hollows around Bochum 11 and in the west, whose sizes and all depths are estimated. The clouds are the
    # dark V before the core, the long southern pillar and the western lanes.
    "carina-nebula": {"field": 140, "center": [-6, 2], "half": 50, "seed": 53, "ragged": 0.2, "threads": 1.3, "dull": 0.9, "back": 1, "raise": 5, "veil": 0.08,
                      "carved": True, "detail": 80, "swept": 0.85, "contrast": 1.1, "flare": [4, 8], "round": 38, "top": 99.99, "flat": 0.75,
                      "bubbles": [[-7, 3, 1, 33, 0, 9], [5, -5, 8, 17, 65, 0], [21, -2, 7, 16, 0, 5], [-22, 3, 9, 20, 58, -2], [-11, 25, 6, 16, 0, 5], [-11, -20, 5, 14, 0, 3]],
                      "clouds": [[[19, 17, -10, 5], [9, 12, -17, 4.2], [0, 8.5, -19, 3.6], [-7, 3.5, -19, 3.2]],
                                 [[8, -31, -12, 2.8], [2.5, -18, -17, 3.4], [-3, -9, -19, 3], [-7, 0, -19, 3.2]],
                                 [[-9, 8, -18, 2.2], [-19, 13, -18, 1.8], [-26, 16, -17, 2], [-35, 19, -12, 2.8]],
                                 [[-5, -13, -16, 1.8], [-6, -21, -16, 1.8], [-8, -29, -12, 2]], [[-9, -18, -15, 2], [-17, -13, -14, 2]]],
                      "stars": [[0.5, 0, [0, 1, 2, 3, 4, 5], 0.4], [3.9, -11.5, [1], 0.3], [-22, 3, [3], 0.3, -2], [-12.5, 25, [4], 0.3, 5], [-12, -21, [5], 0.3, 3]]},
    # A blister in the face of its cloud. Herschel 36 lights the bright Hourglass close to the back wall, 9 Sagittarii stands some 1.5 pc in front
    # of it, and HD 165052 lights the south (Damiani et al. 2017). The sizes of the cavities are estimated.
    "lagoon-nebula": {"field": 100, "center": [1, 6], "half": 46, "seed": 8, "ragged": 0.18, "threads": 0.9, "fray": [0.6, 3], "opaque": 1.3, "dull": 0.85, "back": 1, "raise": 5, "veil": 0.1,
                      "carved": True, "bare": 0.16, "detail": 76, "swept": 0.85, "contrast": 0.9, "flare": [6, 4], "round": 31, "top": 99.99, "flat": 0.8,
                      "colors": [[1.5, 0.95, 1.25], [1.9, 0.8, 0.85], [2.3, 0.4, 0.4]],
                      "bubbles": [[-3, 7, 1, 27, 0, 7], [24, 4, 6, 15, 0, 6], [-7, 7, 9, 21, 58, 0], [0, 1.5, 4, 12, 60, 1], [-19, 10, 5, 13, 55, 3]],
                      "clouds": [[[10, 9, -14, 1.6], [0, 11, -17, 1.2], [-4.6, 7.5, -17, 1], [-6.4, 4, -17, 0.9], [-7, 0, -15, 0.5]],
                                 [[20, 20, -4, 2.4], [18, 13, -7, 2.4], [16.5, 7, -7, 1.8]], [[-23, 15, -6, 1.6], [-26, 11, -7, 2], [-29, 6, -4, 2.4]]],
                      "stars": [[-2.3, 3.1, [0, 1, 2, 3, 4], 0.4, -2], [-0.4, 0.8, [3], 0.3, 3], [-19, 10, [4], 0.3, 2]]},
    # A round bubble of hydrogen around HD 164492 A with most of its dust on the near side: the three dark lanes. The blue cloud beside it only
    # reflects the light of its own star. Its depth and that of the lanes are estimated.
    "trifid-nebula": {"field": 27, "center": [2.5, -1.5], "half": 12.5, "seed": 60, "ragged": 0.08, "threads": 0.9, "fray": [0.6, 6], "opaque": 2.2, "torn": 0.5, "dull": 0.8, "back": 1, "raise": 2, "veil": 0.1,
                      "carved": True, "bare": 0.16, "detail": 76, "swept": 0.85, "contrast": 0.95, "flare": [3, 2], "round": 9, "top": 99.99,
                      "colors": [[1.3, 1.0, 1.2], [1.9, 0.75, 0.9], [2.2, 0.5, 0.55]],
                      "bubbles": [[1.7, -4.9, 2.5, 5.6, 0, 0.5], [5.6, 3.4, 0.5, 5.4, 0, 1.5]],
                      "clouds": [[[3, -5.4, -6.2, 0.38], [2.4, -4.5, -6.4, 0.46], [1.5, -3.2, -6, 0.5], [1, -2.4, -5.6, 0.46], [0.7, -1.5, -5, 0.13]],
                                 [[2.4, -5, -6.3, 0.25], [4, -5.5, -6.2, 0.46], [5, -5.9, -5.8, 0.63], [6.3, -6.3, -4.8, 0.55], [7.6, -6.6, -3.6, 0.17]],
                                 [[5.4, -2.6, -5.2, 0.13], [4.9, -3.6, -5.6, 0.38], [4.1, -5.2, -6.2, 0.42]], [[4, -5.8, -6.2, 0.38], [2.4, -6.1, -6.3, 0.5], [1.2, -6.8, -5.9, 0.42], [0.5, -7.4, -5.4, 0.13]],
                                 [[9, 0.2, -3.6, 0.25], [7.4, -0.3, -4.2, 0.67], [5.6, -0.7, -4.6, 0.63], [3.6, -0.8, -4.6, 0.67], [2.4, 0.3, -4, 0.59], [1, 1.8, -3, 0.25]], [[4.4, 1.6, -4, 0.42], [3.6, 0.2, -4.4, 0.5], [3.2, -1, -4.6, 0.34]],
                                 [[0.3, -3, -5.6, 0.17], [-0.8, -2.4, -5, 0.59], [-1.6, -1.6, -4.6, 0.5], [-1.6, -0.6, -4, 0.17]], [[-1, -2.4, -4.9, 0.34], [-2.6, -2.8, -4.4, 0.67], [-4, -3, -3.6, 0.25]], [[-2, -8, -4, 0.25], [-3.2, -7.6, -4, 0.59], [-3.8, -7, -3.6, 0.25]]],
                      "stars": [[2, -5.2, [0], 0.35, 0], [4.1, 2.4, [1], 0.4, 1]]},
    # A bowl around the young cluster NGC 6618 that eats into the dark cloud beside it and opens into thinner gas, like Orion seen from the
    # side (Townsley et al. 2003). The hollows in that gas and all depths are estimated.
    "omega-nebula": {"field": 46, "center": [-5, 7], "half": 18.5, "seed": 14, "ragged": 0.1, "threads": 0.8, "dull": 0.8, "back": 1, "raise": 3, "veil": 0.1,
                     "carved": True, "bare": 0.3, "detail": 80, "swept": 0.85, "contrast": 1.2, "flare": [5, 3], "round": 14, "top": 99.99, "flat": 0.85,
                     "fray": [0.7, 6], "opaque": 2.2, "torn": 0.5, "colors": [[1.4, 1.0, 1.25], [1.9, 0.8, 0.85], [2.3, 0.4, 0.32]],
                     "bubbles": [[-6, 6.5, 1, 13.5, 0, 3], [-2.5, 5, 2.4, 7.5, 50, 0], [-10, 7.5, 3.6, 10, 55, 1], [-5.5, 14, 2.4, 7, 0, 2]],
                     "clouds": [[[1.6, 1.8, -4, 0.7], [0, 3.2, -6.5, 0.9], [-1.2, 3.7, -7, 0.6], [-2, 4, -7, 0.15]], [[5, 13.5, -3, 1], [2.6, 10.2, -5.5, 1.2], [0.8, 8.8, -6.5, 0.9], [-0.4, 10, -6, 0.3]],
                                [[-4, 9.8, -7, 0.2], [-6, 9.6, -7.5, 0.8], [-8, 9, -7.5, 0.6], [-9.5, 9, -7, 0.2]], [[-12.6, 4.6, -7, 0.2], [-13.2, 6.4, -7.5, 0.7], [-12.5, 8.2, -7, 0.2]],
                                [[-6, 0.5, -5, 0.3], [-9, -0.6, -4.5, 1.1], [-13, -0.8, -3, 1.3]]],
                     "stars": [[-0.7, 3.6, [0, 1, 2, 3], 0.4, 0]]},
    # The bright arcs are walls of cavities seen edge on around R136, whose gas is lit like Orion's on a larger scale (Pellegrini et al. 2011). The
    # loops are placed where the photograph shows them; their depths are estimated.
    "tarantula-nebula": {"field": 36, "center": [-1, 1], "half": 16, "seed": 60, "ragged": 0.07, "threads": 0.7, "dull": 0.75, "back": 1, "raise": 3, "veil": 0.12,
                         "carved": True, "bare": 0.6, "detail": 80, "swept": 0.85, "contrast": 1.5, "flare": [5, 2], "round": 12.5, "top": 99.99, "flat": 0.85,
                         "fray": [0.8, 6], "opaque": 2, "torn": 0.5, "colors": [[0.7, 1.15, 1.1], [1.9, 1.35, 0.85], [2.2, 0.55, 0.5]],
                         "bubbles": [[-1, 1.5, 1, 11.5, 0, 1.5], [0.6, 0.2, 1.7, 5, 50, 0], [5, 1, 2, 4.6, 0, 1], [0.5, 7.4, 1.8, 3.8, 55, 0], [1.2, -6, 1.8, 4, 50, 1],
                                     [-3.6, -1.5, 2, 4.6, 50, 0], [-4, 6.4, 1.7, 4, 0, -1], [-8.2, 3.4, 2.2, 5, 0, 1]],
                         "clouds": [[[2, 6.2, -4, 0.2], [1.2, 4.6, -4.8, 0.7], [0.6, 3, -5, 0.5], [0.4, 1.6, -4.8, 0.12]], [[4.2, 3.6, -4, 0.2], [3.3, 2, -5, 0.7], [2.5, 1.2, -4.8, 0.2]],
                                    [[8, 8, -2, 0.4], [6, 5.6, -3.5, 0.9], [4.4, 4, -4.5, 0.3]], [[-1.8, 5.8, -4, 0.2], [-3.8, 4.6, -5, 0.6], [-6, 4.4, -4.5, 0.2]]],
                         "stars": [[0.7, 0.8, [0, 1, 2, 3, 4, 5, 6, 7], 0.45, 0], [-4.4, 6.2, [6], 0.3, -1]]},
    # One bubble around the Bajamar Star. The dark clouds on its near side, the largest of them LDN 935, split it into the North America and the
    # Pelican Nebula (Kong et al. 2021; Kuhn et al. 2020). The hollows and all depths are estimated.
    "north-america-nebula": {"field": 270, "center": [2, -4], "half": 128, "seed": 31, "ragged": 0.16, "threads": 0.5, "dull": 0.8, "back": 1, "raise": 3, "veil": 0.12,
                             "carved": True, "detail": 80, "swept": 0.85, "contrast": 1.1, "round": 102, "top": 99.99, "flat": 0.8,
                             "fray": [0.8, 5], "opaque": 2.5, "torn": 0.5, "colors": [[1.6, 0.95, 1.15], [2.1, 0.55, 0.68], [2.2, 0.36, 0.4]],
                             "bubbles": [[3, -2, 1, 98, 0, 14], [8, -38, 22, 56, 55, 0], [25, 20, 17, 48, 55, 6], [55, -68, 13, 36, 0, 4], [-60, 0, 14, 42, 0, 6]],
                             "clouds": [[[112, -22, -30, 6], [88, -24, -48, 13], [62, -28, -58, 12], [36, -36, -62, 18], [10, -42, -64, 23], [-8, -46, -60, 14]],
                                        [[8, -48, -62, 20], [2, -66, -58, 21], [14, -86, -46, 19], [22, -110, -28, 7]], [[-50, 16, -52, 3], [-64, -4, -56, 11], [-66, -24, -50, 7]],
                                        [[-74, -36, -48, 5], [-90, -30, -40, 11], [-104, -34, -30, 5]], [[70, 58, -48, 6], [88, 62, -40, 11], [108, 60, -28, 5]]],
                             "stars": [[7, -41.3, [0, 1, 2, 3, 4], 0.4, 0]]},
    # The lit edge of a cloud. Its star, Xi Persei, stands outside it, about a degree toward the south; the depth of the wall is estimated.
    "california-nebula": {"field": 240, "center": [-14, -4], "half": 108, "seed": 31, "ragged": 0.1, "threads": 0.7, "dull": 0.8, "back": 1, "raise": 4,
                          "detail": 60, "contrast": 1.2, "round": 95, "top": 99.99, "flat": 1.8, "colors": [[1.6, 0.95, 1.15], [2.1, 0.55, 0.68], [2.2, 0.36, 0.4]],
                          "bubbles": [[-7, 82, 0.3, 17, 0], [-7, 68, 0.3, 20, 0], [-7, 54, 0.3, 21, 0], [-7, 40, 0.3, 22, 0], [-7, 26, 0.3, 23, 0], [-8, 12, 0.3, 24, 0], [-10, -2, 0.3, 25, 0],
                                      [-13, -16, 0.3, 26, 0], [-16, -30, 0.3, 26, 0], [-20, -44, 0.3, 26, 0], [-25, -57, 0.3, 25, 0], [-31, -69, 0.3, 22, 0], [-36, -79, 0.3, 16, 0]],
                          "stars": [[-63.3, -13.5, None, 0.08]]},
    # Dust that the cluster passes through, in two thin layers before and just behind its stars (Gibson & Nordsieck 2003). The stars stand at
    # their mean distance here; how the layers bend is estimated.
    "pleiades-nebula": {"field": 110, "center": [-2, -3], "half": 52, "seed": 31, "ragged": 0.08, "threads": 0, "back": 1, "raise": 6,
                        "detail": 60, "contrast": 1.8, "fine": 1.7, "flat": 0.14, "warp": 4, "streaks": [0.71, 0.71, 0.24], "top": 99.99, "colors": [[0.45, 0.85, 1.7], [0.9, 1.2, 1.7]],
                        "bubbles": [[0, -2, 0.3, 40, 0, -11], [-6, -4, 0.3, 32, 0, 5]], "stars": [], "reach": 9,
                        "scattered": [[4.6, 11.6, 1.4], [-13, 6.1, 1], [1, -15.8, 1], [-19, -15.2, 1], [-0.2, -26.1, 0.7], [17.8, 30.6, 0.8], [21.7, 27.5, 0.3], [-11.8, -23, 0.4]]},
    # A thick disk tilted by 28 degrees and an outer ring at a steep angle to it, with thin hot gas inside (O'Dell 2005).
    "helix-nebula": {"field": 28, "center": [0, 0.3], "half": 12.5, "seed": 5, "ragged": 0.06, "threads": 0, "back": 1, "raise": 9, "detail": 160, "swept": 0.5, "contrast": 0.65, "calm": [5.6, 7, 0],
                     "round": 7, "top": 99.99, "colors": [[0.1, 0.92, 1.75], [1.7, 1.2, 0.85], [2.3, 0.7, 0.28]], "bubbles": [[0, 0, 3.2, 4, 0]],
                     "rings": [[4.4, 1.1, 1.8, 28, 60, 1], [0, 3.8, 2.6, 28, 60, 0.35], [0, 5.8, 2.8, 36, 150, 0.45], [6.4, 1, 1.3, 40, -90, 0.9],
                               [10.2, 1.6, 1.6, 30, 45, 0.25], [0, 11, 3, 30, 45, 0.28]],
                     "stars": [[0, 0, None, 0.4]]},
    # The head of a dense cloud that Gamma Cassiopeiae boils away, with two tails that stream off it. The cloud lies 2.3 pc from the star and behind it
    # (Eiermann et al. 2024), so its tails point away from us as well (Caputo et al. 2023). Its light follows the photograph.
    "ic-63": {"field": 26, "center": [3, 3.8], "half": 9.4, "depth": 5.2, "seed": 21, "ragged": 0.2, "threads": 0, "back": 1, "raise": 6, "detail": 100, "contrast": 1.5, "fine": 1.8,
              "top": 99.99, "colors": [[0.5, 0.6, 1.3], [2.2, 0.55, 0.75]], "stars": [], "scattered": [[-10.7, -16.7, 3, -42]], "reach": 40, "shade": 7, "thin": 1.5,
              "streaks": [0.54, 0.84, 0.4], "fray": [0.6, 6], "torn": 0.55, "bubbles": [],
              "clouds": [[[0, -0.3, 0, 0.6], [0.6, 0.6, 1, 0.9], [2.2, 1.6, 3, 0.9], [4, 2.7, 5.5, 0.8], [6.2, 3, 8, 0.7], [8, 3.8, 10.5, 0.5]],
                         [[0.2, 0.6, 1, 0.8], [0, 2.4, 3, 0.8], [-0.2, 4, 5, 1], [-0.9, 5.5, 7, 1.1], [-2, 6.8, 9, 0.6]], [[0.8, 3.4, 5, 0.9], [1.2, 5.4, 7.5, 1.2], [0.6, 8, 10.5, 0.9]],
                         [[1.4, 1.6, 2.5, 0.8], [2.6, 4, 6, 1], [3, 7, 9.5, 1]]]},
    # The fainter twin of IC 63 lies 4.2 pc from the same star, but before it, so its tails point toward us.
    "ic-59": {"field": 34, "center": [3, 1], "half": 17, "depth": -6, "seed": 21, "ragged": 0.2, "threads": 0, "back": 1, "raise": 9, "detail": 90, "contrast": 1.5, "fine": 1.8,
              "top": 99.99, "colors": [[0.5, 0.7, 1.4], [2, 0.55, 0.75]], "stars": [], "scattered": [[-22.2, -6.8, 3, 83]], "reach": 75, "shade": 4, "thin": 0.9, "streaks": [0.95, 0.3, 0.5],
              "fray": [0.6, 6], "torn": 0.5, "bubbles": [],
              "clouds": [[[0.3, -0.8, 0, 0.7], [2, 0.2, -4, 1.3], [4.6, 0.6, -9, 1.5], [7, -0.4, -13, 1.1]], [[1, -1.6, -2, 0.9], [1.8, -4.2, -4, 1.3], [2.8, -7, -6.5, 1.3], [5.2, -10.4, -11, 0.7]],
                         [[3.4, -2.6, -7, 1.3], [5, -5.4, -10, 1.6], [6.4, -8.6, -13, 1]], [[3, 1.5, -5, 1.5], [6, 5, -8, 2], [6, 9.5, -8, 2.2], [2, 13, -5, 1.8]]]},
    # Gas that the hot white dwarf GD 561 lights in passing. The oxygen glows around the star and most brightly ahead of it; the hoof behind it glows in
    # nitrogen and hydrogen. Their shapes follow the photograph; all depths are estimated.
    "sh-2-174": {"field": 36, "center": [-1, 4], "half": 15, "seed": 31, "ragged": 0.16, "threads": 0, "back": 1, "raise": 4, "veil": 0.3, "thin": 0.35,
                 "steps": 72, "contrast": 0.85, "detail": 80, "round": 12, "top": 99.99, "hot": 3.4, "colors": [[0.4, 0.8, 1.9], [2.2, 0.42, 0.3], [2.3, 0.34, 0.24]],
                 "bubbles": [[-0.5, 5, 2.4, 10, 45, 0]], "bow": [2.4, 3.2, 0.45, 5, 2.4, 0, -1],
                 "sheets": [[[-1.5, 12.5], [-6.5, 0], 0, 1.4, 5, 1.6], [[6.5, 8], [5, 0.5], 1, 1.1, 4, 1]],
                 "stars": [[0, 0, None, 0.35, 0]]},
    # A runaway star lights the cloud it is crossing. The hollows are placed where the photograph is dark, and dust around the star reflects its blue
    # light; all depths are estimated.
    "flaming-star-nebula": {"field": 130, "center": [-13, -8], "half": 62, "seed": 21, "ragged": 0.2, "threads": 1.5, "dull": 0.8, "back": 1, "raise": 4, "veil": 0.1,
                            "carved": True, "detail": 76, "swept": 0.85, "contrast": 1.2, "flare": [4, 6], "round": 50, "top": 99.99, "flat": 0.8, "fray": [0.8, 6], "opaque": 0.8, "torn": 0.5,
                            "colors": [[1.6, 0.95, 1.15], [2.1, 0.55, 0.62], [2.2, 0.36, 0.36]], "reflect": [2.5, 8, [0.42, 0.68, 1.1]],
                            "bubbles": [[-14, -8, 1, 44, 0, 4], [-14, -3, 5, 18, 50, 0], [-29, 12, 14, 36, 55, 0], [6, 0, 7, 20, 0, 4], [-24, -22, 6, 20, 50, 2]],
                            "clouds": [[[-10, 8, 2, 2], [-8.5, 2, 5, 3], [-9, -5, 5, 3], [-11, -12, 3, 2.4]], [[-4, -16, -6, 2], [2, -18, -4, 2.2], [6, -14, 0, 1.6]]],
                            "stars": [[-13.6, -4.4, None, 0.35, 0]]},
    # A bubble around WR 136, longer than wide, whose two halves meet at a waist: clumpy hydrogen inside a thin skin of oxygen (Gruendl et al. 2000).
    # Its outline and bright rims follow the photograph; its depth is estimated.
    "crescent-nebula": {"field": 34, "center": [-0.3, -0.4], "half": 11.5, "seed": 14, "raise": 12, "detail": 40, "fine": 1.8, "sheet": 0.8, "top": 99.98, "thin": 0.35, "plain": True, "colors": [[0.12, 1.1, 1.3], [2.2, 0.5, 0.45]],
                        "shocks": [[-0.8, 3.3, 0, 5.3], [-0.8, -4, 0, 5.2], [0.8, -0.4, 0, 5.4]], "layers": [[1.02, 0.03], [0.98, 0.04], [0.92, 0.05], [0.84, 0.06], [0.74, 0.07]]},
    # A thin bubble that the wind of WR 7 blows into the edge of a cloud (Rizzo et al. 2003). The horns are ragged clouds that the star lights (reflect, in
    # hydrogen's color). They follow the photograph; all depths are estimated.
    "thors-helmet": {"field": 22, "center": [-1, 0], "half": 10, "seed": 21, "ragged": 0.1, "threads": 0, "dull": 0.85, "back": 1, "raise": 4, "detail": 100, "contrast": 1.2, "fine": 1.6,
                     "round": 8.5, "top": 99.98, "hot": 3, "thin": 0.6, "colors": [[0.1, 1.25, 1.3], [0.9, 1.1, 1.0], [2.2, 0.6, 0.5]], "reflect": [1.3, 7, [2.0, 0.95, 0.8]],
                     "fray": [0.9, 6], "opaque": 0.12, "torn": 0.6,
                     "husks": [[2.25, 2.15, 0.04, 0, 0, 2.6], [1.7, 2, 0.045, 40, 30, 1.5], [1.2, 1.15, 0.06, 0, 0, 1.6, 0.6, -0.4, -0.6]], "bubbles": [[0.1, 0.2, 2.1, 2.5, 0, 0]],
                     "clouds": [[[2.7, -0.8, 1.6, 0.35], [2.7, 1.4, 1.8, 0.5], [1, 3.2, 1.4, 0.6], [-1.2, 3.6, 0.8, 0.65], [-3.2, 3.2, 0, 0.6], [-4.8, 2.3, -0.6, 0.45], [-6.4, 1, -1.2, 0.35], [-7.8, 0, -1.8, 0.2]],
                                [[1.7, -2.2, 0.8, 0.25], [0.9, -3.4, 1.2, 0.35], [-0.4, -4.7, 1.6, 0.4], [-1.5, -5.7, 2, 0.35]], [[4.2, 0.2, 0.8, 0.2], [6.4, 1.3, 1, 0.3], [8.4, 2.7, 1.2, 0.25]],
                                [[-1.6, 2.7, 0.8, 0.45], [-3.4, 2, 0, 0.3]]],
                     "stars": [[0, 0, None, 0.5, 0]]},
    # Two joined shells of different size and center (Braun & Strom 1986). The smaller one runs into a cloud and shines, the larger one breaks out of it.
    # How they are placed in depth is estimated.
    "ic-443": {"field": 84, "center": [-2, 2], "half": 37, "seed": 14, "raise": 12, "detail": 48, "fine": 1.3, "sheet": 0.6, "top": 99.98, "thin": 0.35, "plain": True, "colors": [[0.6, 0.42, 0.55], [2.3, 0.42, 0.32]],
               "shocks": [[5.5, -0.8, 0, 15.5], [-9, 5, 3, 20]], "layers": [[1.02, 0.05], [0.96, 0.06], [0.89, 0.07], [0.8, 0.08]]},
    # An old blast wave with a smaller shell bulging out of it (Drew et al. 2005 show its filaments in H-alpha). Where its sheets shine follows the photograph.
    "simeis-147": {"field": 250, "size": 240, "center": [4, 4], "half": 120, "seed": 14, "raise": 14, "detail": 48, "fine": 1, "sheet": 0.7, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[0.2, 0.42, 0.75], [2.3, 0.42, 0.3]],
                   "shocks": [[3, 9, 0, 86], [66, -38, 8, 37]], "layers": [[1.01, 0.05], [0.97, 0.06], [0.92, 0.07], [0.86, 0.08]]},
    # Dust around Rho Ophiuchi at the edge of its molecular cloud, whose dark lanes lie before it. They follow the photograph; all depths are estimated.
    "ic-4604": {"field": 170, "center": [4, 2], "half": 64, "seed": 21, "ragged": 0.2, "threads": 0, "back": 1, "raise": 5, "detail": 90, "contrast": 1.6, "fine": 1.5, "flat": 0.8, "veil": 0.12,
                "top": 99.99, "colors": [[0.3, 0.62, 1.35], [0.85, 1.1, 1.5]], "stars": [], "scattered": [[2.4, -5.9, 2.6, 0]], "reach": 16, "shade": 4, "thin": 1.4,
                "fray": [0.8, 6], "opaque": 4, "torn": 0.5, "bubbles": [[0, -4, 0.3, 36, 0, 3], [24, 22, 0.3, 28, 0, 8], [2, -4, 7, 18, 50, 0]],
                "clouds": [[[27, 14, -14, 2], [22, 4, -17, 3.4], [14, -10, -18, 3.4], [7, -24, -15, 2.4]], [[-14, -30, -8, 3], [-24, -42, -4, 6], [-22, -54, 0, 5]]]},
    # Dust that the red supergiant Antares lights in its own yellow. Where the star stands in it is not known; here it is inside the near side.
    "ic-4606": {"field": 210, "center": [20, 22], "half": 84, "seed": 31, "ragged": 0.2, "threads": 0, "back": 1, "raise": 5, "detail": 80, "contrast": 2, "fine": 1.4, "flat": 0.75, "veil": 0.12,
                "top": 99.99, "colors": [[1.9, 0.72, 0.2], [1.9, 1.3, 0.55]], "stars": [], "scattered": [[2.6, 11.2, 2.6, 0]], "reach": 34, "shade": 3, "thin": 1.2,
                "streaks": [0.6, 0.8, 0.5], "fray": [0.8, 6], "opaque": 1.6, "torn": 0.5, "bubbles": [[28, 32, 0.3, 48, 0, 12], [2, 8, 0.3, 32, 0, 4], [4, 11, 8, 22, 55, 0]],
                "clouds": [[[62, 24, -10, 4], [52, 40, -14, 7], [36, 58, -10, 6]], [[30, 4, -14, 2], [24, 22, -20, 3.4], [12, 40, -16, 2.6]]]},
    # An ellipsoid seen almost along its axis: a dense ring around its waist, thinner gas inside it and faint caps toward and away from us (O'Dell et al. 2013;
    # Kastner et al. 2025). The thickness of the shells is estimated.
    "ring-nebula": {"field": 2.8, "center": [0, 0], "half": 1.15, "seed": 5, "ragged": 0.07, "threads": 0, "back": 1, "raise": 6, "detail": 120, "contrast": 0.75, "swept": 0.6, "round": 0.95, "top": 99.99, "thin": 0.7, "hot": 0.36,
                    "oval": [1.3, -52], "colors": [[0.12, 0.85, 1.7], [1.5, 1.2, 0.7], [2.3, 0.75, 0.22]], "bubbles": [[0, 0, 0.3, 0.42, 0]],
                    "rings": [[0.44, 0.1, 0.3, 5, 40, 1.1], [0, 0.4, 0.45, 5, 40, 0.3], [0.6, 0.09, 0.2, 8, 40, 0.8]], "husks": [[0.86, 0.58, 0.06, 12, 40, 0.4]],
                    "stars": [[0, 0, None, 0.4]]},
    # A dense inner bubble inside two larger ones that lean apart, knots and jets at their ends that a precessing outflow left (Clairmont et al. 2022), and round
    # shells that the star shed before (Balick et al. 2001). Their outlines follow the photograph; all depths are estimated.
    "cats-eye-nebula": {"field": 1.3, "center": [0, 0], "half": 0.5, "seed": 21, "ragged": 0.02, "threads": 0, "back": 1, "raise": 7, "detail": 130, "contrast": 0.8, "fine": 1.3, "round": 0.42, "top": 99.99, "thin": 0.5, "hot": 0.1, "calm": [0.03, 0.17, 0.08],
                        "colors": [[0.55, 0.95, 1.7], [1.05, 1.05, 1.3], [1.0, 1.0, 1.15]], "bubbles": [[0, 0, 0.02, 0.05, 0]],
                        "husks": [[0.1, 0.066, 0.09, 60, -50, 1.6], [0.15, 0.115, 0.05, 55, -60, 0.9, -0.02, 0.05, -0.03], [0.15, 0.115, 0.05, 55, -60, 0.9, 0.03, -0.065, 0.03],
                                  [0.21, 0.21, 0.16, 0, 0, 0.12], [0.255, 0.255, 0.05, 0, 0, 0.12], [0.3, 0.3, 0.06, 0, 0, 0.09], [0.35, 0.35, 0.07, 0, 0, 0.06]],
                        "fray": [0.7, 8], "opaque": 0.05, "torn": 0.5, "reflect": [2.5, 0.4, [2.0, 1.0, 0.5]],
                        "clouds": [[[0.1, -0.21, 0.05, 0.022], [0.07, -0.25, 0.055, 0.018], [0.02, -0.31, 0.06, 0.01], [0, -0.385, 0.065, 0.004]], [[-0.085, 0.19, -0.05, 0.022], [-0.055, 0.23, -0.055, 0.016], [-0.01, 0.28, -0.06, 0.009], [0.003, 0.35, -0.065, 0.004]]],
                        "stars": [[0, 0, None, 0.5]]},
    # The gas around 10 Lacertae: a hollow beside the star whose walls, seen edge on, are the bright ridges. They follow the H-alpha map; all depths are
    # estimated.
    "sh-2-126": {"field": 420, "center": [5, 15], "half": 205, "seed": 21, "ragged": 0.2, "threads": 0.4, "dull": 0.85, "back": 0.8, "raise": 4, "veil": 0.1, "thin": 0.4,
                 "carved": True, "steps": 64, "contrast": 1.5, "detail": 90, "swept": 0.85, "round": 175, "top": 99.99, "colors": [[1.7, 0.7, 0.95], [2.1, 0.45, 0.65], [2.2, 0.34, 0.42]],
                 "bubbles": [[0, 20, 80, 145, 60, 10], [-30, 85, 50, 105, 60, 0], [10, 0, 34, 72, 55, -10]],
                 "sheets": [[[85, 145], [20, -65], 0, 15, 45, 2.4], [[70, 120], [-80, 5], -20, 15, 50, 2]],
                 "stars": [[-11.3, 72.5, None, 0.35, 0]]},
    # Two bubbles that meet at a narrow waist beside the young stars, some 4 by 2.5 pc. The dark cloud before the waist is what hides the cluster. The hollows
    # follow the WISE map; all depths are estimated.
    "sh-2-64": {"field": 70, "center": [-2, 0], "half": 27, "seed": 21, "ragged": 0.12, "threads": 0.15, "dull": 0.8, "back": 1, "raise": 4, "veil": 0.45,
                "carved": True, "bare": 0.16, "detail": 80, "swept": 0.85, "contrast": 1.1, "flare": [4, 3], "round": 21, "top": 99.99,
                "fray": [0.7, 6], "opaque": 1.6, "torn": 0.5, "colors": [[1.7, 0.95, 1.05], [2.1, 0.55, 0.65], [2.2, 0.36, 0.4]],
                "bubbles": [[4, 4.5, 4.6, 9.5, 50, 0], [-7.5, -6, 5.4, 11.5, 50, 0], [1.5, -1.5, 0.8, 5, 0, 1]],
                "clouds": [[[6, -6, -4, 0.7], [1.5, -2.5, -6, 1.3], [-3, 2, -6, 1.5], [-7, 5, -4, 0.8]], [[-2, 6, -4, 0.6], [-3, 1, -5.5, 1], [-3, -4, -4.5, 0.6]]],
                "stars": [[-0.7, -1, None, 0.4, 0]]},
    # Two groups of young bubbles in one long cloud, W51A in the east and W51B in the west. They follow the WISE map. How they lie in depth is not known;
    # it is estimated here.
    "w51": {"field": 110, "size": 240, "center": [3, -4], "half": 41, "seed": 12, "ragged": 0.2, "threads": 1.1, "dull": 0.85, "back": 0.9, "raise": 5, "veil": 0.08,
            "carved": True, "bare": 0.2, "detail": 70, "contrast": 1.4, "fine": 1.3, "round": 33, "top": 99.99, "fray": [0.8, 5], "opaque": 2, "torn": 0.5,
            "colors": [[1.6, 0.95, 1.15], [2.1, 0.55, 0.68], [2.2, 0.36, 0.4]],
            "bubbles": [[2.5, 12, 0.5, 12, 0, 3], [5, 0, 0.5, 11, 0, 5], [6, -13, 0.5, 14, 0, 2], [2, 12, 2.6, 7, 52, 0], [6.5, 5.5, 2, 5, 50, 2], [3, -6, 1.8, 5, 50, 1], [6, -16, 4.5, 10, 55, 0], [4, -24, 2, 6, 0, 3]],
            "clouds": [[[-3, 20, -6, 1], [-2.5, 12, -8, 1.8], [-1, 4, -7, 1.6], [0, -3, -6, 0.8]], [[11, -4, -5, 0.9], [9.5, -11, -8, 1.6], [11, -19, -6, 0.9]]],
            "stars": [[1.8, 11.4, [0, 3], 0.35, 0], [6.5, 5.5, [4], 0.3, 2], [3, -6, [1, 5], 0.35, 1], [6, -16, [2, 6, 7], 0.35, 0]]},
    # A shell of 6 pc in radius around Westerlund 2 with a bright eastern arc, broken open toward the west (Tiwari et al. 2021), in a larger cloud.
    # The depths and the outer hollows are estimated.
    "rcw-49": {"field": 44, "center": [0.5, 1], "half": 20, "seed": 31, "ragged": 0.2, "threads": 1, "dull": 0.85, "back": 1, "raise": 4, "veil": 0.08,
               "carved": True, "bare": 0.16, "detail": 80, "swept": 0.85, "contrast": 1.2, "flare": [5, 3], "round": 15.5, "top": 99.99, "flat": 0.85,
               "fray": [0.7, 6], "opaque": 1.6, "torn": 0.5, "colors": [[1.6, 1.0, 1.05], [2.0, 0.75, 0.6], [2.3, 0.4, 0.3]],
               "bubbles": [[0, 0, 1, 13, 0, 3], [-0.2, -2.4, 3, 7, 58, 0], [0.5, -7.5, 2.4, 6, 55, 0], [8, 6, 3.2, 9, 50, 2]],
               "clouds": [[[5, -1, -5, 0.4], [3, 2.5, -6, 0.8], [-0.5, 4, -6, 0.9], [-4, 3, -5, 0.5]], [[-3, -8, -4, 0.5], [-4.5, -4, -5, 0.9], [-7, -1, -4, 0.8]]],
               "stars": [[-0.2, -2.5, None, 0.4, 0]]},
    # Two lobes that S106 IR blows into its cloud, the southern one, on the right in Galactic north, toward us (Solf & Carsenty 1982). A dusty waist pinches them.
    # Their outline follows the photograph; the tilt is estimated.
    "sh-2-106": {"field": 4.6, "center": [0, 0], "half": 2, "seed": 21, "ragged": 0.12, "threads": 0.5, "dull": 0.8, "back": 1, "raise": 5, "detail": 110, "contrast": 1.4, "fine": 1.6,
                 "round": 1.6, "top": 99.98, "hot": 0.9, "colors": [[1.6, 0.75, 0.95], [1.8, 0.8, 0.9], [2.2, 0.55, 0.4]],
                 "fray": [0.7, 6], "opaque": 1.4, "torn": 0.6, "bubbles": [[-0.05, 0, 0.05, 1.05, 0, 0.1]],
                 "lobes": [[1.3, 0.09, 5.5, 90, 0.06, 72, 72, 1.6]],
                 "clouds": [[[0.12, 0.02, -0.05, 0.05], [0.4, 0.08, -0.08, 0.09], [0.8, 0.2, 0, 0.1]], [[-0.12, 0.02, -0.05, 0.06], [-0.4, 0.12, -0.1, 0.1], [-0.7, 0.35, 0, 0.08]], [[-0.15, -0.02, -0.05, 0.05], [-0.5, -0.12, -0.1, 0.09], [-0.85, -0.2, 0, 0.07]]],
                 "stars": [[0, 0, None, 0.4, 0]]},
    # Two nested hourglasses with the measured shape and tilt, the southeastern half toward us (Santander-García et al. 2008); the outer one is torn into
    # knots. The jets lie on the same axis.
    "southern-crab-nebula": {"field": 2, "size": 240, "center": [0, 0], "half": 0.95, "seed": 21, "ragged": 0.04, "threads": 0, "back": 1, "raise": 8, "detail": 110, "contrast": 1.9, "fine": 2, "swept": 0.7,
                             "round": 0.78, "top": 99.98, "thin": 0.4, "hot": 0.1, "focus": [0, 0, 0, 0.16], "colors": [[0.5, 1, 1.1], [1.9, 0.7, 0.8], [2.2, 0.45, 0.4]], "bubbles": [],
                             "lobes": [[1.05, 0.055, 3.2, 52, 0.014, 58, 320.1, 0.8], [0.348, 0.044, 4.5, 39, 0.007, 58, 320.1, 5]],
                             "fray": [0.8, 8], "opaque": 0.1, "torn": 0.7, "reflect": [1.6, 0.8, [1.5, 1.1, 0.6]],
                             "clouds": [[[0.44, -0.37, 0.36, 0.02], [0.5, -0.43, 0.41, 0.035], [0.57, -0.5, 0.47, 0.02]], [[-0.44, 0.37, -0.36, 0.02], [-0.5, 0.42, -0.41, 0.04], [-0.55, 0.45, -0.45, 0.025]]],
                             "stars": [[0, 0, None, 0.5, 0]]},
    # A clumpy ring around the waist of an hourglass, tilted by 64 degrees, whose northeastern lobe comes toward us (Brandner et al. 1997). How far the lobes
    # are closed is estimated.
    "sher-25-nebula": {"field": 1.3, "center": [0, 0], "half": 0.5, "seed": 5, "ragged": 0.06, "threads": 0, "back": 1, "raise": 5, "detail": 90, "contrast": 1.4, "fine": 1.6,
                       "round": 0.42, "top": 99.98, "thin": 0.4, "hot": 0.08, "colors": [[0.7, 0.9, 1.6], [1.1, 0.8, 1.3], [1.4, 0.75, 1.1]], "bubbles": [],
                       "lobes": [[0.4, 0.115, 3, 62, 0.016, 64, 233.7, 0.5]], "rings": [[0.115, 0.013, 0.02, 64, 233.7, 2]],
                       "stars": [[0, 0, None, 0.5, 0]]},
    # The measured outline of the two lobes and their tilt, the southeastern one toward us (Smith 2006, table 1). A thin disk and streamers in the plane between
    # them make the skirt; where each streamer runs is estimated.
    "homunculus-nebula": {"field": 0.6, "size": 240, "center": [0, 0], "half": 0.26, "seed": 7, "ragged": 0.03, "rough": 0.015, "threads": 0, "back": 1, "raise": 3, "detail": 90, "contrast": 1.8, "fine": 5, "round": 0.21, "top": 99.98, "plain": True,
                          "colors": [[1.25, 0.66, 0.56], [1.3, 0.92, 0.82]], "bubbles": [], "stars": [[0, 0, None, 0.5, 0]], "scattered": [[0, 0, 3, 0]], "reach": 0.09, "shade": 2, "thin": 5,
                          "lobes": [[0.182, 0.018, 2.3, 100, 0.006, 41, 284.2, 4]], "rings": [[0, 0.1, 0.005, 41, 284.2, 1]],
                          "profile": [[0, 0.097], [4, 0.138], [8.6, 0.171], [13.9, 0.201], [21.9, 0.259], [28.6, 0.316], [34.2, 0.369], [40.7, 0.458], [45.5, 0.548], [50.5, 0.667], [54.7, 0.779], [59.1, 0.888], [62.9, 0.964], [65.9, 0.998], [69.5, 1.015], [78.3, 1.009], [90, 1]],
                          "fray": [0.35, 8], "opaque": 1.2, "torn": 0.5, "clouds": [[[0.0185, 0.0074, 0.0023, 0.004], [0.0761, 0.0304, 0.0094, 0.0085], [0.1384, 0.0553, 0.0171, 0.004]], [[0.0196, 0.0041, -0.0007, 0.004], [0.0914, 0.0193, -0.0032, 0.0085], [0.1662, 0.0351, -0.0058, 0.004]], [[0.0197, 0.0007, -0.0036, 0.004], [0.0649, 0.0023, -0.0119, 0.0085], [0.1179, 0.0041, -0.0217, 0.004]], [[0.0172, -0.0056, -0.0084, 0.004], [0.0379, -0.0124, -0.0186, 0.0085], [0.0689, -0.0226, -0.0337, 0.004]], [[0.0077, -0.0133, -0.0128, 0.004], [0.0189, -0.0329, -0.0318, 0.0085], [0.0344, -0.0598, -0.0578, 0.004]], [[-0.0065, -0.0151, -0.0114, 0.004], [-0.0143, -0.0333, -0.025, 0.0085], [-0.026, -0.0605, -0.0455, 0.004]], [[-0.0166, -0.01, -0.0049, 0.004], [-0.0502, -0.0303, -0.0149, 0.0085], [-0.0912, -0.0552, -0.027, 0.004]], [[-0.0191, -0.0059, -0.0009, 0.004], [-0.0735, -0.0228, -0.0035, 0.0085], [-0.1336, -0.0414, -0.0064, 0.004]], [[-0.0197, -0.0018, 0.0027, 0.004], [-0.0705, -0.0063, 0.0098, 0.0085], [-0.1283, -0.0114, 0.0177, 0.004]], [[-0.0189, 0.0025, 0.0062, 0.004], [-0.0596, 0.008, 0.0195, 0.0085], [-0.1084, 0.0146, 0.0354, 0.004]], [[-0.0134, 0.0098, 0.0111, 0.004], [-0.0295, 0.0216, 0.0245, 0.0085], [-0.0537, 0.0392, 0.0445, 0.004]], [[0.0038, 0.0154, 0.0122, 0.004], [0.0084, 0.0339, 0.0268, 0.0085], [0.0153, 0.0616, 0.0487, 0.004]], [[0.0149, 0.0116, 0.0066, 0.004], [0.0452, 0.035, 0.0198, 0.0085], [0.0822, 0.0636, 0.0361, 0.004]]]},
    # Hollow ellipsoids and the rings around their waists, seen edge on, whose axis lies in the plane of the sky (Zavala et al. 2022).
    "m1-67": {"field": 2.9, "center": [0, 0], "half": 1.3, "seed": 21, "ragged": 0.14, "threads": 0.4, "dull": 0.8, "back": 1, "raise": 6, "detail": 100, "contrast": 1.7, "fine": 1.7, "swept": 0.65, "round": 1.05, "top": 99.98, "thin": 0.5, "hot": 0.15,
              "colors": [[1.9, 1.25, 0.6], [2.1, 0.85, 0.3], [2.3, 0.45, 0.16]], "flare": [3, 0.15], "bubbles": [[0, 0, 0.12, 0.6, 0]],
              "husks": [[0.84, 0.55, 0.12, 90, 22.6, 1.1], [0.65, 0.36, 0.14, 90, 22.6, 1.1]], "rings": [[0.36, 0.12, 0.13, 90, 22.6, 1.5], [0.62, 0.15, 0.24, 90, 22.6, 1.3]],
              "stars": [[0, 0, None, 0.45, 0]]},
    # A nearly spherical shell that the Pistol Star shed. The hot stars of the Quintuplet cluster beside it light its near edge (Figer et al. 1999).
    "pistol-nebula": {"field": 1.2, "center": [0.02, 0.06], "half": 0.48, "seed": 31, "ragged": 0.2, "bare": 0.12, "threads": 0.6, "dull": 0.8, "back": 1, "raise": 6, "detail": 90, "contrast": 1.4, "fine": 1.7, "round": 0.39, "top": 99.98, "plain": True, "thin": 0.6, "hot": 0.12,
                      "colors": [[1.7, 0.85, 1.05], [2.1, 0.5, 0.62], [2.2, 0.36, 0.38]], "bubbles": [[0.03, 0.06, 0.15, 0.235, 48, 0]], "carved": True,
                      "stars": [[0.36, 0.4, None, 0.4, 0], [0, 0, None, 0.5, 0]]},
    # Two shells 2.9 pc in radius around the central cluster (Peng et al. 2010) in a much larger cloud, and the smaller regions W49 South and Southwest. They follow
    # the Spitzer map; all depths are estimated.
    "w49a": {"field": 13, "center": [0, 0], "half": 5.8, "seed": 21, "ragged": 0.2, "threads": 1, "dull": 0.85, "back": 1, "raise": 5, "veil": 0.08, "carved": True, "bare": 0.16, "detail": 90, "swept": 0.7, "contrast": 1.4, "fine": 1.4, "round": 4.6,
             "top": 99.99, "fray": [0.7, 6], "opaque": 1.6, "torn": 0.5, "colors": [[1.6, 0.95, 1.15], [2.1, 0.55, 0.68], [2.2, 0.36, 0.4]], "flare": [4, 0.8],
             "bubbles": [[0, 0.3, 0.5, 3.4, 0, 0.8], [0.3, 0.2, 0.9, 1.9, 52, 0], [-1.7, -0.7, 0.6, 1.5, 50, 0], [0.7, -1.5, 0.55, 1.3, 50, 0.2], [1.6, 0.9, 0.5, 1.3, 0, 0.4]],
             "clouds": [[[-0.6, 1.6, -1, 0.15], [-0.8, 0.5, -1.4, 0.28], [-0.7, -0.7, -1.4, 0.25], [-0.4, -1.7, -1, 0.15]], [[1.7, -0.2, -1, 0.15], [1.2, -0.8, -1.3, 0.25], [0.2, -1.2, -1.2, 0.18]]],
             "stars": [[0.4, 0.05, [0, 1, 4], 0.35, 0], [-1.6, -0.75, [2], 0.3, 0], [0.65, -1.45, [3], 0.3, 0.2]]},
    # T Tauri inside a small hollow of its dark cloud, whose lit wall beside it is Hind's nebula. It follows the photograph; all depths are estimated.
    "hinds-variable-nebula": {"field": 22, "center": [0, 1], "half": 9.6, "seed": 21, "ragged": 0.2, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1.4, "fine": 1.6, "flat": 0.8, "veil": 0.1, "round": 7.8, "top": 99.99,
                              "colors": [[1.25, 0.72, 0.5], [1.5, 1.2, 0.95]], "stars": [], "scattered": [[0, 0, 3, 0]], "reach": 1.1, "shade": 3, "thin": 1.2, "fray": [0.6, 7], "opaque": 1.4, "torn": 0.5,
                              "bubbles": [[1, 3.5, 0.3, 6.5, 0, 2], [-2, -2.5, 0.3, 5, 0, 2.5], [0.1, 0.9, 1.1, 3, 55, 0]],
                              "clouds": [[[-0.2, -0.25, 0.1, 0.18], [-0.5, -0.55, 0.15, 0.3], [-0.9, -0.8, 0.2, 0.3], [-1.6, -0.6, 0.3, 0.2]], [[0.2, -0.3, 0.2, 0.15], [0.1, -1, 0.3, 0.3], [0.5, -1.6, 0.4, 0.3]]]},
    # A long cloud with a sharp edge beside Nu Scorpii, whose light it reflects. It follows the photograph and the WISE map; all depths are estimated.
    "ic-4592": {"field": 200, "center": [6, 8], "half": 88, "seed": 21, "ragged": 0.18, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 90, "contrast": 1.7, "plain": True, "fine": 1.5, "flat": 0.7, "veil": 0.12, "round": 72, "top": 99.99,
                "colors": [[0.22, 0.58, 1.45], [0.6, 1.0, 1.55]], "stars": [], "scattered": [[4.1, -16.7, 2.6, 0]], "reach": 30, "shade": 3, "thin": 1.2, "streaks": [0.98, -0.2, 0.55], "fray": [0.8, 6], "opaque": 2, "torn": 0.5,
                "bubbles": [[45, -12, 0.3, 30, 0, 6], [10, 0, 0.3, 40, 0, 8], [-32, 12, 0.3, 38, 0, 8]],
                "clouds": [[[38, 22, -8, 2], [22, 26, -12, 4], [4, 24, -12, 4], [-8, 14, -8, 2.5]], [[-22, 0, -8, 2], [-38, 4, -10, 3.5], [-54, 2, -6, 3]]]},
    # A faint veil of dust around c2 Scorpii. It follows the photograph; all depths are estimated.
    "ic-4591": {"field": 40, "center": [0, 0], "half": 16, "seed": 21, "ragged": 0.22, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 1.9, "fine": 1.8, "plain": True, "flat": 0.8, "veil": 0.12, "round": 12.5, "top": 99.99,
                "colors": [[0.25, 0.58, 1.4], [0.6, 0.95, 1.5]], "stars": [], "scattered": [[0, 0, 2.6, 0]], "reach": 4.5, "shade": 3, "thin": 0.9, "streaks": [-0.5, -0.87, 0.7],
                "bubbles": [[0.5, 0.5, 0.3, 8.5, 0, 1.5], [0, 0, 1.6, 5, 55, 0]]},
    # Dust around HD 176269 and HD 176270, with a round hollow north of them in Galactic direction. It follows the photograph; all depths are estimated.
    "ic-4812": {"field": 40, "center": [1, -0.5], "half": 14.5, "seed": 21, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 100, "contrast": 1.8, "fine": 1.4, "flat": 0.8, "veil": 0.12, "round": 11.5, "top": 99.99,
                "colors": [[0.3, 0.62, 1.35], [0.8, 1.08, 1.5]], "stars": [], "scattered": [[-0.2, 0.05, 2.6, 0]], "reach": 4, "shade": 4, "thin": 1.2, "fray": [0.8, 6], "opaque": 1, "torn": 0.5,
                "bubbles": [[0, 1, 0.3, 8, 0, 2], [5, -1, 0.3, 6, 0, 2], [5.4, 0, 1.7, 4, 58, 0], [-0.3, 0, 1.1, 4, 55, 0]],
                "clouds": [[[-4, 6, -2, 0.5], [-5, 2, -2.5, 0.9], [-5.5, -3, -2, 0.7]]]},
    # A pair of stars inside the dust they light: HD 176386 and the young TY Coronae Australis beside it. The dust streams away from them, as in the photograph; all depths are estimated.
    "ngc-6726": {"field": 24, "center": [0, 0], "half": 10, "seed": 53, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1.7, "fine": 1.6, "flat": 0.85, "veil": 0.12, "round": 8, "top": 99.99,
                 "colors": [[0.28, 0.62, 1.4], [0.95, 1.15, 1.45]], "stars": [], "scattered": [[-0.16, 0.11, 2.4, 0], [-0.2, 1.07, 1.4, 0.2]], "reach": 2.2, "shade": 4, "thin": 1.2,
                 "bubbles": [[0, 0.5, 0.3, 6.2, 0, 1], [1.5, -3, 0.3, 4.5, 0, 1.6], [-0.2, 0.5, 0.75, 2.6, 58, 0]]},
    # Dust combed into streaks around 22 Scorpii. It follows the plates; all depths are estimated.
    "ic-4605": {"field": 80, "center": [3, -10], "half": 23, "seed": 12, "ragged": 0.22, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 90, "contrast": 1.8, "fine": 1.6, "plain": True, "flat": 0.8, "veil": 0.12, "round": 18, "top": 99.99,
                "colors": [[0.24, 0.58, 1.42], [0.65, 1.0, 1.5]], "stars": [], "scattered": [[6.5, -10.5, 2.6, 0]], "reach": 5.5, "shade": 3, "thin": 1, "streaks": [0.6, 0.8, 0.5], "fray": [0.8, 6], "opaque": 1.4, "torn": 0.5,
                "bubbles": [[4, -9, 0.3, 14, 0, 2], [6.5, -10.5, 1.8, 6, 55, 0]], "clouds": [[[4, -9, -2, 0.6], [0, -5, -3, 1.1], [-4, 0, -2, 0.8]]]},
    # Dust in long streaks around two pairs of stars, HD 147009 with a companion and HD 147103. It follows the plates; all depths are estimated.
    "ic-4601": {"field": 60, "center": [3, 2], "half": 22, "seed": 21, "ragged": 0.2, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 90, "contrast": 1.8, "fine": 1.6, "plain": True, "flat": 0.75, "veil": 0.12, "round": 17.5, "top": 99.99,
                "colors": [[0.24, 0.58, 1.42], [0.65, 1.0, 1.5]], "stars": [], "scattered": [[7.9, 1.6, 2, 0], [0.95, 2.65, 2, 0.5]], "reach": 5, "shade": 3, "thin": 1, "streaks": [1, 0.1, 0.42], "fray": [0.8, 6], "opaque": 1.4, "torn": 0.5,
                "bubbles": [[8, 1.5, 0.3, 11, 0, 1.5], [0, 2, 0.3, 11, 0, 2], [7.9, 1.6, 1.4, 4.5, 55, 0], [0.95, 2.65, 1.4, 4.5, 55, 0.5]], "carved": True, "clouds": [[[10, 4.5, -2, 0.5], [5, 5, -2.5, 0.8], [0, 5.5, -2, 0.5]]]},
    # A small cloud beside V2112 Ophiuchi, in two streaks that WISE shows. It follows the plates; all depths are estimated.
    "vdb-111": {"field": 40, "center": [0, 0], "half": 11.5, "seed": 7, "ragged": 0.22, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 70, "contrast": 1.9, "fine": 1.6, "plain": True, "flat": 0.8, "veil": 0.12, "round": 9, "top": 99.99,
                "colors": [[0.28, 0.6, 1.4], [0.62, 0.95, 1.5]], "stars": [], "scattered": [[0, 0, 2.6, 0]], "reach": 3, "shade": 3, "thin": 0.9, "streaks": [0.75, -0.66, 0.45],
                "bubbles": [[0.5, -0.5, 0.3, 7, 0, 1.6], [0, 0, 0.75, 3.2, 55, 0]]},
    # Dust around HD 170740 that fades into the wide clouds before the Milky Way. It follows the plates; all depths are estimated.
    "ic-1287": {"field": 80, "center": [7, -4], "half": 24, "seed": 8, "ragged": 0.22, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 1.9, "fine": 1.6, "plain": True, "flat": 0.8, "veil": 0.12, "round": 19, "top": 99.99,
                "colors": [[0.24, 0.58, 1.42], [0.65, 1.0, 1.5]], "stars": [], "scattered": [[7.6, -3.7, 2.6, 0]], "reach": 5.5, "shade": 3, "thin": 1, "streaks": [-0.5, 0.87, 0.6], "fray": [0.8, 6], "opaque": 1.2, "torn": 0.5,
                "bubbles": [[7, -4, 0.3, 14.5, 0, 2], [7.6, -3.7, 1.8, 6, 55, 0]], "clouds": [[[12, -1, -2, 0.6], [8, 3, -3, 1], [2, 5, -2, 0.7]]]},
    # The western edge of the Rho Ophiuchi cloud, which HD 147889 lights from inside a hollow; dark lanes of the cloud lie before it. It follows the photograph; all depths are estimated.
    "ic-4603": {"field": 64, "center": [3.5, -7.5], "half": 24, "seed": 21, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 100, "contrast": 1.7, "fine": 1.5, "flat": 0.8, "veil": 0.12, "plain": True, "round": 19, "top": 99.99,
                "colors": [[0.3, 0.62, 1.35], [0.85, 1.1, 1.5]], "stars": [], "scattered": [[3.5, -8.3, 2.6, 0]], "reach": 5.5, "shade": 4, "thin": 1.3, "fray": [0.8, 6], "opaque": 2.2, "torn": 0.5,
                "bubbles": [[5, -7, 0.3, 14, 0, 2], [12, -10, 0.3, 9, 0, 3], [3.5, -8.3, 1.9, 6, 55, 0]],
                "clouds": [[[12, 2, -4, 0.7], [7, 2.5, -5, 1.2], [6, 6, -4, 1]], [[15, -4, -4, 0.5], [10, -5.5, -5, 0.9], [6, -5.5, -4, 0.5]]]},
    # The remains of the cloud that RY Tauri formed in. Its outflow has opened a hollow in it (Garufi et al. 2019); a separate wisp lies beyond a dark gap. It follows the photograph; all depths are estimated.
    "vdb-27": {"field": 10, "center": [0.8, -0.8], "half": 3.7, "seed": 21, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1.5, "fine": 1.6, "flat": 0.85, "veil": 0.1, "plain": True, "round": 2.9, "top": 99.99,
               "colors": [[1.4, 0.88, 0.58], [1.5, 1.18, 0.85]], "stars": [], "scattered": [[0, 0, 2.8, 0]], "reach": 0.8, "shade": 3, "thin": 1, "fray": [0.6, 7], "opaque": 1.2, "torn": 0.5,
               "bubbles": [[0.8, -1.1, 0.2, 2.3, 0, 0.4], [2, 0.8, 0.2, 1.5, 0, 0.5], [0.9, -1.4, 0.55, 1.5, 50, 0]],
               "clouds": [[[0.4, 0.5, -0.3, 0.1], [1.1, 0.25, -0.4, 0.2], [1.9, -0.2, -0.3, 0.15]]]},
    # Patches of a wide dust cloud that the giant Delta Sagittae lights from their near side. They follow the WISE map; the star's place before them and all depths are estimated.
    "vdb-127": {"field": 180, "center": [-4, 2], "half": 60, "steps": 72, "seed": 21, "ragged": 0.24, "bare": 0.08, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 2.2, "fine": 1.7, "plain": True, "flat": 0.6, "veil": 0.12, "round": 48, "top": 99.99,
                "colors": [[1.7, 0.85, 0.36], [1.9, 1.3, 0.7]], "stars": [], "scattered": [[0, 0, 2.2, 0]], "reach": 26, "shade": 3, "thin": 0.8, "streaks": [0.6, 0.8, 0.7],
                "bubbles": [[-6, 0, 0.3, 40, 0, 14], [14, 8, 0.3, 24, 0, 10], [0, 0, 6, 18, 60, 0]]},
    # An old shell whose filaments curl over its surface, brighter on one side. Its outline and bright rims follow the photograph; its depth is estimated.
    "medusa-nebula": {"field": 24, "center": [-0.3, -1.2], "half": 9.4, "seed": 14, "raise": 12, "detail": 60, "fine": 1, "sheet": 0.8, "top": 99.98, "thin": 0.35, "colors": [[0.3, 0.8, 1.2], [2.1, 0.95, 0.5]],
                      "shocks": [[0.7, 0.8, 0, 4.9], [-1, -2.8, 0, 4.8], [0, -1, 0, 5.3]], "layers": [[1.01, 0.06], [0.94, 0.08], [0.85, 0.1], [0.74, 0.12]]},
    # A long lobe with a round cross-section that leans 12.8 degrees away from us, and shorter, wider ones on other axes (Meaburn et al. 2005). A dense torus
    # pinches them, seen almost edge on (Peretto et al. 2007). Their outlines follow the photograph; the depths of the wide lobes are estimated.
    "butterfly-nebula": {"field": 9, "size": 240, "center": [0.7, -0.2], "half": 2.7, "seed": 31, "ragged": 0.12, "bare": 0.16, "threads": 0, "back": 1, "raise": 12, "detail": 100, "contrast": 1.6, "fine": 1.5, "swept": 0.6,
                         "round": 2.2, "top": 99.98, "thin": 0.5, "hot": 0.45, "focus": [0, 0, 0, 0.6], "colors": [[0.65, 0.95, 1.4], [1.8, 0.8, 0.75], [2.3, 0.42, 0.22]], "bubbles": [],
                         "lobes": [[2.9, 0.05, 15, 86, 0.07, 77.2, -10, 1.5], [1.7, 0.06, 4, 68, 0.055, 77.2, -24, 1.3], [0.9, 0.05, 5, 70, 0.05, 75, -58, 0.9]],
                         "fray": [0.6, 7], "opaque": 1.6, "torn": 0.5,
                         "clouds": [[[0.06, 0.26, 0.02, 0.03], [0.03, 0.12, -0.07, 0.05], [0, 0, -0.1, 0.05], [-0.03, -0.12, -0.07, 0.05], [-0.06, -0.26, 0.02, 0.03]]],
                         "stars": [[0, 0, None, 0.5, 0]]},
    # Three nested pairs of lobes on one axis, whose southern half leans toward us: closed round ones, long columns and open cones (Guerrero et al. 2004;
    # Santander-García et al. 2004; Clyne et al. 2015).
    "ant-nebula": {"field": 2.2, "size": 240, "center": [0, 0], "half": 1, "seed": 21, "bare": 0.12, "ragged": 0.13, "rough": 0.07, "threads": 0, "back": 1, "raise": 10, "detail": 130, "contrast": 2.1, "fine": 2.1, "swept": 0.55, "streaks": [0.62, 0.79, 0.75],
                   "round": 0.82, "top": 99.98, "thin": 0.4, "hot": 0.16, "focus": [0, 0, 0, 0.24], "colors": [[1.5, 0.85, 1.1], [1.8, 0.8, 0.95], [2.1, 0.55, 0.55]], "bubbles": [],
                   "lobes": [[0.75, 0.03, 2, 60, 0.03, 73, 52, 0.25], [0.9, 0.035, 11, 82, 0.025, 73, 52, 0.6], [0.31, 0.02, 3, 100, 0.016, 73, 52, 2]],
                   "stars": [[0, 0, None, 0.5, 0]]},
    # An elongated bubble that points almost at us, 9 degrees off the line of sight, inside a rounder shell with a ring of comet-like knots around its waist
    # (García-Díaz et al. 2012). How long the bubble is is estimated.
    "ngc-2392": {"field": 1.3, "size": 240, "center": [0, 0], "half": 0.5, "seed": 21, "ragged": 0.05, "threads": 0, "back": 1, "raise": 7, "detail": 130, "contrast": 1.5, "fine": 1.6, "swept": 0.5, "round": 0.42, "top": 99.99, "thin": 0.5, "hot": 0.1,
                 "colors": [[1.1, 1.0, 0.95], [1.7, 1.0, 0.42], [1.7, 0.95, 0.4]], "bubbles": [[0, 0, 0.02, 0.05, 0]],
                 "husks": [[0.385, 0.385, 0.1, 0, 0, 0.22], [0.3, 0.145, 0.065, 9, -41.9, 1.6], [0.25, 0.135, 0.065, 16, 70, 0.9]], "rings": [[0.29, 0.06, 0.08, 9, -41.9, 0.9]],
                 "stars": [[0, 0, None, 0.5]]},
    # Knots of the exploded star that the reverse shock has just lit, on a shell around the center of the explosion (Milisavljevic & Fesen 2013, 2015). The larger
    # blast wave shines only in X-rays and radio waves. Where the shell is bright follows the photograph; its folds are simulated.
    "cassiopeia-a": {"field": 8.4, "size": 240, "center": [0.6, 0.35], "half": 2.9, "seed": 14, "raise": 16, "detail": 64, "fine": 1.6, "sheet": 0.65, "top": 99.98, "thin": 0.35, "plain": True, "colors": [[0.45, 1.2, 0.95], [2.2, 0.95, 0.7]],
                     "shocks": [[0.7, 0.45, 0, 1.75]], "layers": [[1.03, 0.05], [0.95, 0.06], [0.87, 0.08]]},
    # The cloud around BD+30 549 and, below it, the young star SVS 3 behind a dark lane. They follow the photograph; all depths are estimated.
    "ngc-1333": {"field": 36, "center": [3.5, -1.8], "half": 11, "seed": 12, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 100, "contrast": 1.6, "fine": 1.5, "flat": 0.85, "veil": 0.12, "round": 8.8, "top": 99.99,
                 "colors": [[0.36, 0.62, 1.3], [1.05, 1.12, 1.4]], "stars": [], "scattered": [[6.15, -2.4, 2.6, 0], [2.58, -2.2, 1.7, 0.3]], "reach": 2.2, "shade": 4, "thin": 1.2, "fray": [0.8, 6], "opaque": 2.4, "torn": 0.5,
                 "bubbles": [[5, -2, 0.3, 7.4, 0, 1.6], [0, -3, 0.3, 4.6, 0, 1.5], [6.15, -2.4, 1, 3.6, 55, 0], [2.6, -2.2, 0.6, 2.2, 50, 0.3]],
                 "clouds": [[[-0.6, 3.4, -1.6, 0.4], [0.4, 1.2, -2.2, 0.8], [1.3, -0.8, -2.2, 0.5], [1.5, -2.6, -1.8, 0.25]], [[9, -5.5, -2, 0.3], [7.6, -4.4, -2.4, 0.45], [6.4, -4.4, -2, 0.3]]]},
    # HD 37903 inside the hollow it made in the edge of the Orion B cloud. It follows the photograph; all depths are estimated.
    "ngc-2023": {"field": 18, "center": [0, 0], "half": 6, "seed": 53, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 1.6, "fine": 1.6, "plain": True, "flat": 0.85, "veil": 0.12, "round": 4.8, "top": 99.99,
                 "colors": [[0.3, 0.62, 1.4], [0.72, 1.05, 1.5]], "stars": [], "scattered": [[0.26, -0.23, 1.8, 0]], "reach": 1.4, "shade": 4, "thin": 1.2, "fray": [0.7, 7], "opaque": 1.6, "torn": 0.5,
                 "bubbles": [[0, 0, 0.3, 3.9, 0, 0.8], [1, 0.8, 0.8, 2.2, 0, 0.3]],
                 "clouds": [[[1.6, 1.4, -1, 0.15], [1.2, 0.8, -1.3, 0.28], [1.3, 0, -1.2, 0.15]]]},
    # The northern neighbor of M78: dust around HD 290861, with dark lanes before it. They follow the photograph; all depths are estimated.
    "ngc-2071": {"field": 24, "center": [0.2, 0.2], "half": 8.2, "seed": 53, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1.6, "fine": 1.5, "flat": 0.85, "veil": 0.12, "round": 6.6, "top": 99.99,
                 "colors": [[0.32, 0.68, 1.25], [1.25, 1.35, 1.45]], "stars": [], "scattered": [[-0.46, -0.17, 2.5, 0], [-1.7, -3.4, 0.9, 0.4]], "reach": 1.8, "shade": 4, "thin": 1.3, "fray": [0.7, 6], "opaque": 2.4, "torn": 0.5,
                 "bubbles": [[0, 0.2, 0.3, 5.6, 0, 1], [-0.6, 0.1, 0.8, 2.8, 55, 0]],
                 "clouds": [[[-1, 3.8, -1.4, 0.2], [-1.6, 3, -1.8, 0.4], [-2.2, 1.8, -2, 0.45], [-2.9, 0.9, -1.6, 0.2]], [[3, -1, -1.6, 0.25], [2.1, -1.9, -2, 0.45], [1.1, -2.8, -1.8, 0.4], [0.3, -3.8, -1.4, 0.25]]]},
    # Closed lobes inside longer open ones on the same axis, whose southern half leans toward us by 18 degrees (Corradi et al. 2011). Their outlines follow
    # the photograph.
    "twin-jet-nebula": {"field": 1.35, "size": 240, "center": [0, 0], "half": 0.56, "seed": 31, "ragged": 0.06, "bare": 0.12, "threads": 0, "back": 1, "raise": 10, "detail": 110, "contrast": 1.9, "fine": 2, "streaks": [0.62, 0.79, 0.85],
                        "round": 0.46, "top": 99.98, "thin": 0.4, "hot": 0.08, "focus": [0, 0, 0, 0.14], "colors": [[0.8, 0.95, 1.15], [1.7, 0.75, 0.85], [2.1, 0.5, 0.5]], "bubbles": [],
                        "lobes": [[0.47, 0.012, 15, 85, 0.011, 72, 52, 0.7], [0.205, 0.01, 4, 100, 0.009, 72, 52, 1.1]],
                        "stars": [[0, 0, None, 0.5, 0]]},
    # Two open cups that meet at a narrow waist, the southeastern one toward us, with the measured length, widths and tilt (Clyne et al. 2014). The rings etched
    # into their walls and the eye inside follow the photograph.
    "hourglass-nebula": {"field": 0.44, "size": 240, "center": [0, 0], "half": 0.19, "seed": 21, "ragged": 0.03, "rough": 0.025, "bare": 0.12, "threads": 0, "back": 1, "raise": 8, "detail": 150, "contrast": 1, "fine": 2.4,
                         "round": 0.155, "top": 99.98, "thin": 0.4, "hot": 0.02, "colors": [[0.4, 1.1, 1.2], [2, 0.6, 0.65], [2.3, 0.42, 0.3]], "bubbles": [],
                         "lobes": [[0.161, 0.015, 2, 64, 0.0045, 38, -14.3, 0.9]], "profile": [[0, 0.093], [18, 0.196], [27.5, 0.335], [39.8, 0.484], [55.4, 0.755], [63.9, 1], [90, 1]],
                         "husks": [[0.03, 0.022, 0.12, 38, -14.3, 0.5]], "rings": [[0.017, 0.004, 0.005, 38, -14.3, 3], [0.06, 0.0026, 0.0026, 38, -14.3, 4.5, 0, 0.0298, -0.0076, 0.0394], [0.06, 0.0026, 0.0026, 38, -14.3, 4.5, 0, -0.0298, 0.0076, -0.0394], [0.0665, 0.0026, 0.0026, 38, -14.3, 4.5, 0, 0.0465, -0.0119, 0.0615], [0.0665, 0.0026, 0.0026, 38, -14.3, 4.5, 0, -0.0465, 0.0119, -0.0615], [0.0695, 0.0026, 0.0026, 38, -14.3, 4.5, 0, 0.0644, -0.0164, 0.0851], [0.0695, 0.0026, 0.0026, 38, -14.3, 4.5, 0, -0.0644, 0.0164, -0.0851]],
                         "stars": [[0, 0, None, 0.5, 0]]},
    # Round shells of dust that the star shed one after the other, and a thick torus that lets its light out only along two hollow beams (Balick et al. 2012). The
    # northern beam leans toward us by some 10 degrees (Ueta et al. 2006, 2013). The spacing of the shells is simplified.
    "egg-nebula": {"field": 1.5, "size": 240, "center": [0, 0], "half": 0.66, "seed": 21, "ragged": 0.02, "rough": 0.02, "bare": 0.08, "threads": 0, "back": 1, "raise": 16, "detail": 110, "contrast": 1.1, "fine": 2, "round": 0.54, "top": 99.98, "plain": True,
                   "colors": [[1.35, 1.12, 0.82], [1.6, 1.42, 1.15]], "bubbles": [], "stars": [[0, 0, None, 0.5, 0]], "scattered": [[0, 0, 3, 0]], "reach": 0.13, "shade": 5, "thin": 1,
                   "husks": [[0.07, 0.07, 0.05, 0, 0, 0.6], [0.095, 0.095, 0.045, 0, 0, 0.55], [0.12, 0.12, 0.04, 0, 0, 0.5], [0.148, 0.148, 0.036, 0, 0, 0.45], [0.178, 0.178, 0.032, 0, 0, 0.4], [0.21, 0.21, 0.03, 0, 0, 0.36], [0.245, 0.245, 0.028, 0, 0, 0.32], [0.285, 0.285, 0.026, 0, 0, 0.28], [0.33, 0.33, 0.024, 0, 0, 0.24]],
                   "lobes": [[0.6, 0.02, 2, 82, 0.012, 80, -116.1, 3.5]], "profile": [[0, 0.03], [72, 0.05], [79, 0.5], [81, 1], [90, 1]],
                   "rings": [[0.04, 0.03, 0.022, 80, -116.1, 9]]},
    # Two hollow cones back to back, seen from the side, with rims of older cones across them like rungs (Cohen et al. 2004). Their opening and the rungs follow
    # the photograph.
    "red-rectangle-nebula": {"field": 0.56, "size": 240, "center": [0, 0], "half": 0.26, "seed": 21, "ragged": 0.02, "rough": 0.02, "bare": 0.1, "threads": 0, "back": 1, "raise": 8, "detail": 110, "contrast": 1, "fine": 2,
                             "round": 0.21, "top": 99.98, "thin": 0.4, "hot": 0.03, "colors": [[1.7, 1.1, 1.05], [2.0, 0.85, 0.55], [2.1, 0.7, 0.42]], "bubbles": [],
                             "lobes": [[0.24, 0.02, 2, 58.5, 0.007, 90, -50.5, 1]], "profile": [[0, 0.03], [46, 0.05], [53, 0.4], [57.5, 1], [90, 1]],
                             "rings": [[0.0166, 0.0045, 0.0036, 90, -50.5, 3.2, 0, 0.0165, -0.0201, 0.0], [0.0166, 0.0045, 0.0036, 90, -50.5, 3.2, 0, -0.0165, 0.0201, -0.0], [0.028, 0.0045, 0.0036, 90, -50.5, 2.9, 0, 0.028, -0.034, 0.0], [0.028, 0.0045, 0.0036, 90, -50.5, 2.9, 0, -0.028, 0.034, -0.0], [0.042, 0.0045, 0.0036, 90, -50.5, 2.5, 0, 0.042, -0.0509, 0.0], [0.042, 0.0045, 0.0036, 90, -50.5, 2.5, 0, -0.042, 0.0509, -0.0], [0.0586, 0.0045, 0.0036, 90, -50.5, 2.2, 0, 0.0585, -0.071, 0.0], [0.0586, 0.0045, 0.0036, 90, -50.5, 2.2, 0, -0.0585, 0.071, -0.0], [0.0777, 0.0045, 0.0036, 90, -50.5, 1.8, 0, 0.0776, -0.0941, 0.0], [0.0777, 0.0045, 0.0036, 90, -50.5, 1.8, 0, -0.0776, 0.0941, -0.0]],
                             "stars": [[0, 0, None, 0.5, 0]]},
    # A short closed lobe toward us and a longer, open one away from us, on an axis 36 degrees out of the plane of the sky (Kastner et al. 1992), inside the wider
    # bubble of a shock. Their outlines follow the photograph.
    "calabash-nebula": {"field": 1.6, "size": 240, "center": [-0.1, 0.08], "half": 0.62, "seed": 21, "ragged": 0.09, "bare": 0.14, "threads": 0, "back": 1, "raise": 9, "detail": 110, "contrast": 1.7, "fine": 2, "streaks": [-0.77, 0.64, 0.6],
                        "round": 0.51, "top": 99.98, "thin": 0.5, "hot": 0.06, "colors": [[1.6, 1.1, 0.7], [1.8, 0.95, 0.5], [2.1, 0.45, 0.5]], "bubbles": [],
                        "lobes": [[0.76, 0.02, 6.5, -100, 0.018, 54, 140.5, 0.35], [0.72, 0.02, 30, -86, 0.018, 54, 141, 1.2], [0.38, 0.015, 12, -100, 0.013, 126, -36, 1.6]],
                        "fray": [0.5, 8], "opaque": 0.25, "torn": 0.5, "reflect": [1.6, 0.35, [1.9, 1.25, 0.6]],
                        "clouds": [[[0, 0, 0, 0.02], [-0.17, 0.14, 0.16, 0.035], [-0.34, 0.28, 0.32, 0.03], [-0.44, 0.35, 0.41, 0.015]]],
                        "stars": [[0, 0, None, 0.5, 0]]},
    # A tilted ring with a bubble on either side of it, inside a thin shell drawn out at both ends (Bobrowsky et al. 1998). They follow the photograph; which side
    # is nearer is not known.
    "stingray-nebula": {"field": 0.1, "center": [0, 0], "half": 0.047, "seed": 5, "ragged": 0.05, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1, "fine": 1.5, "round": 0.0385, "top": 99.98, "thin": 0.4, "hot": 0.012,
                        "colors": [[0.6, 1.2, 0.8], [1.2, 1.2, 0.85], [2.1, 0.7, 0.62]], "bubbles": [],
                        "husks": [[0.04, 0.026, 0.07, 59, -12, 0.8], [0.013, 0.015, 0.09, 59, -12, 1, 0.012, -0.0025, 0.0072], [0.013, 0.015, 0.09, 59, -12, 0.8, -0.012, 0.0025, -0.0072], [0.027, 0.0245, 0.09, 59, -12, 0.2]],
                        "rings": [[0.0158, 0.0028, 0.0032, 59, -12, 3.5]], "stars": [[0, 0, None, 0.5, 0]]},
    # Dust that the red giant V341 Carinae sheds: two lobes on the axis of its disk, which leans 50 degrees from the line of sight (Ohnaka et al. 2021). Which one
    # is nearer is not known.
    "toby-jug-nebula": {"field": 9, "center": [-0.1, 0], "half": 3.5, "seed": 31, "ragged": 0.16, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1.6, "fine": 1.6, "round": 2.8, "top": 99.98,
                        "colors": [[1.9, 0.8, 0.42], [1.8, 1.3, 0.85]], "stars": [[0, 0, None, 0.5, 0]], "scattered": [[0, 0, 2.8, 0]], "reach": 0.7, "shade": 3, "thin": 1.1,
                        "bubbles": [[0, 0, 0.2, 2.3, 0, 0]], "lobes": [[2.7, 0.12, 2, 74, 0.13, 50, 14.7, 1.8]]},
    # Dust around HD 281159 in the middle of its young cluster, at the edge of the Perseus cloud. It follows the plates; all depths are estimated.
    "ic-348": {"field": 50, "center": [-0.5, 1.5], "half": 11.5, "seed": 31, "ragged": 0.36, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 1.8, "fine": 1.5, "plain": True, "flat": 0.8, "veil": 0.12, "round": 9.2, "top": 99.99,
               "colors": [[0.28, 0.62, 1.4], [0.68, 1.02, 1.5]], "stars": [], "scattered": [[0.52, 0.25, 2.6, 0]], "reach": 2.8, "shade": 3, "thin": 1, "fray": [0.8, 6], "opaque": 1.2, "torn": 0.5,
               "bubbles": [[0.8, 0.4, 0.3, 5.2, 0, 1.2], [-3, 4, 0.3, 4.6, 0, 1.8], [-4, -1.5, 0.3, 4, 0, 1], [0.5, 0.3, 0.9, 3, 55, 0]], "clouds": [[[-3, 5, -1.5, 0.4], [-4.5, 2, -2, 0.7], [-5, -1.5, -1.5, 0.4]]]},
    # Clumps of the exploded star that have almost caught up with the thin blast wave around them (Williams et al. 2017). Their light follows Chandra; the folds are
    # simulated.
    "tychos-supernova-remnant": {"field": 13, "center": [-0.5, 0], "half": 5.5, "seed": 14, "raise": 9, "detail": 90, "fine": 2, "sheet": 0.8, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[1.9, 1.1, 0.75], [0.65, 1.0, 1.7]],
                                 "shocks": [[-0.5, -0.1, 0, 4.15]], "layers": [[1.0, 0.012], [0.93, 0.045], [0.86, 0.06], [0.77, 0.07], [0.67, 0.08]]},
    # The same, denser in the north, where the blast meets gas that the star had shed, with an ear on either side. Its depth is estimated.
    "keplers-supernova-remnant": {"field": 7, "center": [-0.1, -0.55], "half": 2.6, "seed": 21, "raise": 9, "detail": 90, "fine": 1.8, "sheet": 0.75, "top": 99.98, "thin": 0.3, "colors": [[2.0, 1.1, 0.75], [0.7, 1.05, 1.7]],
                                  "shocks": [[-0.3, -0.55, 0, 1.72], [1.1, -0.85, 0, 0.9], [-1.3, -0.05, 0, 0.95]], "layers": [[1.0, 0.02], [0.93, 0.05], [0.84, 0.07], [0.72, 0.09], [0.58, 0.1]]},
    # A thin, smooth blast wave whose two bright limbs shine in synchrotron light, around faint ejecta. Which way the limbs lie in depth is not known.
    "sn-1006": {"field": 50, "center": [-1, 0.5], "half": 20, "seed": 31, "raise": 9, "detail": 60, "fine": 1.4, "sheet": 0.8, "top": 99.98, "thin": 0.25, "plain": True, "colors": [[1.45, 0.95, 1.05], [0.62, 0.98, 1.9]],
                "shocks": [[-1.8, 0.5, 0, 14.2], [-0.5, 3.4, 0, 12.8], [-0.5, -2.4, 0, 12.8]], "layers": [[1.02, 0.01], [0.99, 0.015], [0.93, 0.04], [0.84, 0.06]]},
    # The star's three rings: the blast wave lights the knotty inner one, tilted by some 45 degrees; the two outer ones stand before and behind it on the
    # same axis (Crotts & Heathcote 2000), at the ends of a faint hourglass. The debris inside is still spreading.
    "sn-1987a": {"field": 0.15, "size": 240, "center": [0, 0], "half": 0.053, "seed": 21, "ragged": 0.02, "rough": 0.02, "bare": 0.08, "threads": 0, "back": 1, "raise": 5, "detail": 130, "contrast": 2, "fine": 3, "round": 0.0435, "top": 99.99, "thin": 0.4, "hot": 0.006,
                 "colors": [[1.5, 0.7, 1.5], [2.0, 1.05, 1.15], [2.3, 0.5, 0.35]], "bubbles": [],
                 "lobes": [[0.0424, 0.014, 2, 46, 0.0011, 45, -105.4, 0.05]], "profile": [[0, 0.33], [15, 0.4], [30, 0.62], [45, 1], [90, 1]],
                 "rings": [[0.0141, 0.0011, 0.0011, 45, -105.4, 7], [0, 0.0045, 0.006, 45, -105.4, 0.8], [0.03, 0.0008, 0.0008, 45, -105.4, 2.5, 0, -0.00563, -0.02045, 0.02121], [0.03, 0.0008, 0.0008, 45, -105.4, 2.5, 0, 0.00563, 0.02045, -0.02121]],
                 "stars": [[0, 0, None, 0.5, 0]]},
    # A blast wave in uneven gas, bright and flat in the northeast where it runs into clouds (Dubner et al. 2013; Mayer et al. 2022). It follows the eROSITA map; all
    # depths are estimated.
    "puppis-a": {"field": 90, "center": [-1, 1], "half": 32, "seed": 12, "raise": 10, "detail": 90, "fine": 1.5, "sheet": 0.75, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[0.75, 1.0, 1.75], [1.9, 1.0, 0.7]],
                 "shocks": [[4, 0, 0, 20.5], [-6, -7, 3, 18], [6, 9, -2, 15.5], [-8, 6, 0, 15]], "layers": [[1.0, 0.04], [0.93, 0.06], [0.84, 0.08], [0.72, 0.1]]},
    # Two joined shells: gas in the north is denser than in the south, where the star exploded at the edge of a bubble that Gamma Velorum blew, so the southern one
    # reaches farther (Sushch et al. 2011; 18 and 23 pc). The small shells are bow shocks of debris that has run ahead. Outlines follow the eROSITA map; all depths are estimated.
    "vela-supernova-remnant": {"field": 800, "center": [10, -25], "half": 330, "seed": 17, "raise": 18, "detail": 48, "fine": 1.1, "sheet": 0.7, "top": 99.98, "thin": 0.25, "plain": True, "colors": [[0.12, 1.15, 1.2], [2.2, 0.5, 0.42]],
                               "shocks": [[35, 0, 0, 212], [0, -35, 0, 240], [205, 148, -30, 42], [285, 72, 40, 34], [78, 228, 30, 40], [-105, 165, -20, 40], [-232, -228, 0, 44]], "layers": [[1.02, 0.05], [0.95, 0.07], [0.86, 0.09]]},
    # An old shell that breaks up into filaments where it runs into molecular clouds; hotter gas fills it (Shelton et al. 2004). It follows the THOR radio map; all depths are
    # estimated.
    "w44": {"field": 56, "center": [0, 0], "half": 21.5, "seed": 21, "raise": 14, "detail": 56, "fine": 1.1, "sheet": 0.8, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[0.65, 0.95, 1.7], [2.1, 0.85, 0.6]],
            "shocks": [[3, 1, 0, 11.5], [-4.5, -1.5, 0, 11], [7, 4, 0, 8.5], [0, -4, 0, 10]], "layers": [[1.02, 0.05], [0.94, 0.07], [0.84, 0.1], [0.68, 0.12]]},
    # A shell that has run into a molecular cloud on its bright side, around a middle filled with glowing gas (Dubner et al. 2000; Rho & Borkowski 2002). Where it
    # shines follows a picture in visible light, radio waves and X-rays; the folds and all depths are simulated.
    "w28": {"field": 64, "center": [1, 1], "half": 28, "seed": 7, "raise": 14, "detail": 90, "fine": 1.3, "sheet": 0.7, "top": 99.98, "thin": 0.35, "plain": True, "colors": [[0.75, 0.5, 0.8], [2.3, 0.46, 0.38]],
            "shocks": [[6, 0, 0, 16], [-6, 2, 0, 15], [1, 6, 0, 14]], "layers": [[1.02, 0.03], [0.94, 0.05], [0.82, 0.08], [0.55, 0.16]],
            "struck": [0.6, [-3, 20, -2, 3], [-8, 18, -3, 4.2], [-13, 14, -3, 4.6], [-17, 8, -1, 3.8], [-19, 2, 0, 2.6]]},
    # A young, nearly round blast wave, bright and flat where it has hit a cloud in the south (Paron et al. 2006), around the debris of the star (Braun et al. 2019).
    # It follows Chandra; the folds and all depths are simulated. 144 cells are enough for its size and take 40% of the usual memory.
    "rcw-103": {"field": 16, "size": 144, "center": [-0.6, -0.2], "half": 6.6, "seed": 7, "raise": 14, "detail": 72, "hues": 60, "fine": 1.4, "sheet": 0.7, "top": 99.98, "thin": 0.35, "colors": [[0.7, 1.0, 1.7], [2.1, 0.7, 0.45]],
                "shocks": [[-0.5, 0.1, 0, 4.5], [-0.1, 0.8, 0.3, 4.1], [-0.6, -0.7, -0.3, 4.2]], "layers": [[1.02, 0.03], [0.94, 0.05], [0.84, 0.08], [0.66, 0.12], [0.45, 0.16]],
                "struck": [0.6, [-3.6, -4.2, 0, 1.1], [-4.4, -3.2, 0.3, 1.0], [-4.9, -2.0, 0.2, 0.9], [-5.2, -0.8, 0, 0.7]]},
    # A round shell with bright arcs in the southeast and northwest, inside the gas of the Sadr Region. It follows two radio maps, from which that gas is
    # taken off; the folds and all depths are simulated.
    "gamma-cygni-remnant": {"field": 96, "center": [-2, 0], "half": 40, "seed": 21, "raise": 14, "detail": 64, "fine": 1.3, "sheet": 0.7, "top": 99.98, "thin": 0.25, "plain": True, "colors": [[0.65, 0.95, 1.7], [2.1, 0.85, 0.6]],
                            "shocks": [[-2, 1, 0, 29], [6, -10, 0, 21], [-14, 2, 0, 18]], "layers": [[1.02, 0.04], [0.95, 0.05], [0.87, 0.07], [0.74, 0.09]]},
    # A shell that the jets of SS 433 have drawn out into two trunks. The axis of the jets lies almost in the plane of the sky (Blundell & Bowler 2004). It follows the
    # LOFAR map; the folds are simulated.
    "w50": {"field": 220, "size": 240, "center": [-2, 2], "half": 82, "seed": 14, "raise": 14, "detail": 90, "fine": 1.4, "sheet": 0.8, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[0.6, 1.0, 1.7], [1.9, 0.9, 0.9]],
            "shocks": [[9, -1, 0, 28], [18, -4, 0, 25.5], [26, -7, 0, 21.5], [33, -10, 0, 17.5], [39, -12, 0, 14.5], [45, -14, 0, 12], [50, -16, 0, 10], [55, -18, 0, 8], [-3, 3, 0, 25], [-12, 7, 0, 21.5], [-20, 10, 0, 19], [-28, 14, 0, 17], [-35, 16, 0, 15.5], [-42, 18, 0, 14], [-49, 20, 0, 12], [-56, 21, 0, 9]],
            "layers": [[1.0, 0.05], [0.93, 0.07], [0.83, 0.09], [0.72, 0.1]]},
    # Not a blast wave: a cloud of fast particles that its pulsar blows, full of looped filaments (Slane et al. 2004). It follows the LOFAR map; all depths are estimated.
    "3c-58": {"field": 14, "size": 240, "center": [0.4, 0], "half": 6.3, "seed": 31, "raise": 10, "detail": 70, "fine": 1.5, "sheet": 1.1, "top": 99.98, "thin": 0.25, "plain": True, "colors": [[0.7, 1.0, 1.75], [1.8, 0.95, 0.9]],
              "shocks": [[0.4, 0, 0, 2.1], [0.9, 2.4, 0, 1.55], [0.1, -2.4, 0, 1.6], [1.3, 3.9, 0, 0.95], [0, -3.9, 0, 0.9]], "layers": [[1.0, 0.1], [0.82, 0.14], [0.62, 0.18], [0.4, 0.2]]},
    # A cage of filaments around the glow of the fast particles that its pulsar blows. All 416573 points of the 3D map by Martin et al. (2021) place the
    # filaments; only their finest threads, the oxygen around them and the texture of the glow are simulated. The glow fills the cage and follows a photograph.
    "crab-nebula": {"field": 9, "center": [0, 0], "half": 3.7, "seed": 21, "raise": 4, "detail": 24, "fine": 1.4, "plain": True, "top": 99.98, "thin": 1,
                    "colors": [[0.42, 0.78, 1.5], [2.1, 0.95, 0.3], [2.2, 0.4, 0.26], [0.3, 1.05, 0.95]], "cage": {"flux": 1.05, "join": 1, "thin": 0.3, "threads": 8, "clumps": 0.55, "sheath": 0.4, "glow": 0.65}},
    # A shell that has reached the wall of the hollow its star had blown, first in the southwest, where it shines brightest (Broersen et al. 2014). It follows the eROSITA
    # map; all depths are estimated.
    "rcw-86": {"field": 64, "center": [2, -1], "half": 29, "seed": 14, "raise": 12, "detail": 76, "fine": 1.4, "sheet": 0.75, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[0.6, 1.0, 1.75], [2.1, 0.75, 0.55]],
               "shocks": [[3, 1, 0, 17.5], [0, -5.5, 0, 15.5], [2, 4, 0, 15], [-2, -2, 0, 14]], "layers": [[1.02, 0.03], [0.96, 0.045], [0.88, 0.06], [0.78, 0.08]]},
    # A thin blast wave that shines only through its fast electrons, brighter in the northwest where it meets dense clouds (Fukui et al. 2012). It follows the eROSITA map;
    # all depths are estimated.
    "rx-j1713-3946": {"field": 88, "center": [0, 0], "half": 42, "seed": 31, "raise": 14, "detail": 44, "fine": 1.2, "sheet": 0.8, "top": 99.98, "thin": 0.25, "plain": True, "colors": [[0.8, 0.95, 1.85], [1.4, 0.9, 1.6]],
                      "shocks": [[3, 0, 0, 27], [-7, 2, 0, 23], [10, -5, 0, 21]], "layers": [[1.02, 0.04], [0.94, 0.06], [0.84, 0.08], [0.7, 0.1]]},
    # An old shell that hot gas still fills, brightest in the south (Becker et al. 2021). It follows eROSITA's soft X-rays; all depths are estimated. Smooth and
    # faint, so that fewer cells and steps do.
    "hoinga": {"field": 420, "size": 144, "steps": 56, "center": [20, 4], "half": 185, "seed": 14, "raise": 12, "detail": 40, "fine": 1.1, "sheet": 0.9, "top": 99.98, "thin": 0.2, "plain": True, "colors": [[0.7, 0.95, 1.8], [1.5, 0.85, 1.5]],
               "shocks": [[22, 4, 0, 122], [6, 18, 0, 112], [34, -14, 0, 108]], "layers": [[1.02, 0.05], [0.93, 0.07], [0.82, 0.1], [0.67, 0.12]]},
    # The oldest and largest shell here, with filaments of hydrogen and oxygen around most of its X-ray edge (Fesen et al. 2026). It follows eROSITA's soft X-rays; all
    # depths are estimated.
    "monogem-ring": {"field": 2160, "size": 144, "steps": 56, "center": [-140, 60], "half": 1060, "seed": 17, "raise": 12, "detail": 44, "fine": 1.1, "sheet": 0.8, "top": 99.98, "thin": 0.2, "plain": True, "colors": [[0.12, 1.15, 1.2], [2.2, 0.5, 0.42]],
                     "shocks": [[-40, 50, 0, 650], [-330, 110, 0, 520], [40, -130, 0, 520]], "layers": [[1.02, 0.05], [0.95, 0.07], [0.86, 0.09]]},
    # The youngest remnant of the Milky Way: fast electrons light a thin blast wave with an ear on either side, brightest beside the ears. It follows
    # Chandra; all depths are estimated.
    "g1-9p0-3": {"field": 3, "center": [-0.12, -0.03], "half": 1.4, "seed": 21, "raise": 9, "detail": 80, "fine": 1.6, "sheet": 0.75, "top": 99.98, "thin": 0.2, "plain": True, "colors": [[0.6, 1.0, 1.9], [1.3, 0.9, 1.7]],
                 "shocks": [[-0.12, -0.03, 0, 0.72], [0.18, -0.06, 0, 0.62], [-0.42, 0.02, 0, 0.6], [0.55, -0.08, 0, 0.32], [-0.84, 0.05, 0, 0.27]], "layers": [[1.0, 0.03], [0.94, 0.05], [0.85, 0.07], [0.73, 0.09]]},
    # A pulsar's wind in the shape of a hand: jet, wrist, palm, thumb and four fingers, with the torn debris of RCW 89 at their tips (Gaensler et al. 2002; Romani et
    # al. 2023). They follow Chandra; that the jet comes toward us is likely, all depths are estimated.
    "msh-15-52": {"field": 24, "size": 240, "center": [1.4, 0.3], "half": 11, "seed": 31, "ragged": 0.04, "threads": 0, "back": 1, "raise": 16, "detail": 200, "contrast": 1.2, "fine": 2.6, "round": 9.6, "top": 99.99, "thin": 0.04,
                  "colors": [[0.45, 0.85, 1.0], [0.8, 1.2, 1.4]], "stars": [], "bubbles": [], "scattered": [[0, 0, 2.6, 0]], "reach": 4, "streaks": [0.97, 0.24, 0.45], "opaque": 1, "fray": [0.25, 6],
                  "rings": [[0.72, 0.16, 0.3, 60, 0, 1.6, 0, 0, 0, 0]],
                  "clouds": [[[0, 0, 0, 0.35], [-1.3, -0.1, -0.4, 0.42], [-2.9, 0, -1, 0.7], [-4.6, 0.6, -1.6, 1], [-7, 2.7, -2.4, 1.3]],
                             [[-0.3, -1.6, 0.8, 1], [-2.4, -2.3, 0.6, 1.2], [-4.2, -1.4, 0, 1.2]], [[-1, 1.3, 0.9, 1], [-3.8, 2.2, 0.3, 1], [-6.3, 3, -0.6, 1]],
                             [[1.8, -0.3, 0.9, 1.2], [1.7, 1.3, 1, 1.4], [0.4, 2.6, 0.4, 1.2]], [[2.9, 1.8, 0.5, 0.9], [3.1, 0, 0.7, 0.9]],
                             [[1.4, 0.2, -0.6, 0.5], [1.05, -1.6, -0.8, 0.55], [1.8, -2.5, -1.1, 0.55], [2.8, -3.3, -1.3, 0.35]], [[-0.4, -2, -0.4, 0.8], [1, -2.5, -0.9, 0.6], [2.7, -3.3, -1.3, 0.35]],
                             [[2.6, 2.1, 0.6, 0.6], [5.3, 3.2, 1.3, 0.45], [7, 3.3, 1.7, 0.5]], [[2.9, 0.9, 1.4, 0.6], [5.6, 0.9, 2.1, 0.34], [7.1, 1.2, 2.5, 0.5]],
                             [[2.9, 0, 0.4, 0.6], [5.3, -0.4, 1, 0.42], [7, -0.3, 1.5, 0.6]], [[3.2, -1, -0.4, 0.55], [5.2, -1.6, 0, 0.42], [6.9, -1.9, 0.4, 0.5]],
                             [[8.1, 4.5, 0.6, 0.45], [7.4, 3.3, 1.4, 0.6]], [[6.8, 3, 1.6, 0.6], [7, 1.4, 3.2, 0.55], [6.8, 0, 3, 0.6], [6.6, -2.1, 1.4, 0.5]],
                             [[7.9, 3.4, 0, 0.5], [8.2, 0.9, 0.7, 0.6], [7.8, -0.9, 0.3, 0.5], [7.3, -2.3, 0, 0.5]], [[5.8, 2, 3, 0.45], [5.7, 1.1, 2.9, 0.45]]]},
    # A smooth blast wave around clumps of the exploded star, in a shell where the reverse shock lights them (Bhalerao et al. 2015), a belt of gas that the star
    # had shed around its equator (Park et al. 2007) and the glow around the pulsar. The clouds run through oxygen and X-ray knots, whose measured velocities
    # give their depths (Plunkett et al. 2026; Bhalerao et al. 2015). They follow Chandra; the tilt of the belt and all other depths are estimated.
    "g292-0p1-8": {"field": 13, "center": [-0.1, -0.4], "half": 6.5, "seed": 12, "ragged": 0.05, "rough": 0.05, "threads": 0, "back": 1, "raise": 16, "detail": 120, "hues": 100, "contrast": 1.7, "fine": 3.2, "round": 5.5, "top": 99.99, "thin": 0.05,
                   "colors": [[2.1, 0.6, 0.55], [0.9, 1.1, 1.4]], "stars": [], "bubbles": [], "scattered": [[0, -0.2, 1.6, 0]], "reach": 3, "fray": [0.3, 6],
                   "husks": [[4.4, 4.4, 0.02, 0, 0, 0.6, -0.1, -0.4, 0], [4.05, 4.3, 0.025, 60, 40, 0.35, 0.2, -0.3, 0], [2.9, 2.9, 0.24, 0, 0, 0.28, 0, -0.3, 0]],
                   "rings": [[2.3, 0.18, 0.11, 86, -27, 5, 0, -0.1, -0.3, 0]],
                   "opaque": 1,
                   "clouds": [[[-0.25, 0.71, 0, 0.55], [-0.7, 0.45, 0, 0.8]],
                              [[1.9, 2.9, -0.9, 0.2], [1.45, 2.68, -0.84, 0.3], [0.9, 2.3, -0.4, 0.4], [0.25, 2.08, 0.07, 0.35]], [[1.97, 1.67, -0.08, 0.4], [1.3, 1.5, 0, 0.3], [0.66, 1.2, 0.07, 0.35], [-0.5, 1.55, -0.15, 0.3]],
                              [[0.75, 1.67, 0.7, 0.3], [0.2, 1.3, 1.6, 0.35], [-0.7, 1.9, 1.7, 0.4], [-1.44, 1.7, 1.15, 0.4]], [[1.8, 1.7, -1.8, 0.4], [1.36, -0.33, -1.77, 0.35], [0.36, -1.17, -2.3, 0.4], [-0.45, -1.43, -1.75, 0.3]],
                              [[3.2, 0.3, -0.2, 0.3], [3.3, -0.44, -0.3, 0.3], [3.5, -0.7, 0.8, 0.25], [3.1, -1.35, 1.2, 0.35]], [[2.35, -2.44, 0.54, 0.4], [1.74, -2.1, -0.4, 0.35], [1.4, -2.08, -0.9, 0.3], [0.53, -2.24, -0.67, 0.35]],
                              [[1.02, -3.14, -0.46, 0.35], [0.59, -2.81, -0.13, 0.35], [0.03, -2.45, 0.65, 0.4]], [[2.6, -0.73, -1.17, 0.35], [2.15, -1.05, -1, 0.3], [1.04, -0.72, -1.5, 0.35]],
                              [[-2.3, 1.85, 0.58, 0.35], [-2.83, 1.95, 0.12, 0.3], [-3.45, 1.95, 0.3, 0.3], [-3.9, 1.6, 0.3, 0.25]], [[-1.35, 1.97, -2, 0.4], [-2.9, 1.95, -1.1, 0.3]], [[-1.3, 1, -2.15, 0.35], [-1.5, 0.5, -3.2, 0.35], [-1, -1.17, -3.09, 0.4]],
                              [[-2.36, -2.09, 0.37, 0.4], [-2.35, -1.16, 0.83, 0.35], [-3.25, -0.8, 2, 0.4], [-3.2, -0.26, 2.66, 0.35]], [[-4, 0.3, 0.4, 0.4], [-4.5, 0.5, 0.3, 0.3], [-4.8, 0.05, 0.5, 0.3]],
                              [[-4.4, 0.6, 0.2, 0.3], [-4.75, 0.85, 0.1, 0.25]], [[-0.13, 0.9, 2.37, 0.4], [-0.6, 1.05, 1.75, 0.35]]]},
    # Hundreds of straight threads of sulfur that fly out from the star, between 700 and 1300 km/s since 1181, around an empty middle (Cunningham et al. 2024). Slightly
    # more lies on the far side. Each thread is simulated.
    "pa-30": {"field": 4.6, "size": 240, "center": [0, 0], "half": 1.95, "seed": 21, "ragged": 0.05, "threads": 0, "back": 1, "raise": 4, "detail": 30, "contrast": 2.8, "swept": 0.05, "rays": [23, 50], "plain": True, "round": 1.6, "top": 99.998, "thin": 0.2,
              "colors": [[2.3, 0.62, 0.3], [2.3, 0.62, 0.3], [2.3, 0.55, 0.25]], "bubbles": [[0, 0, 0.7, 1.5, 0, 0.05]], "stars": [[0, 0, None, 0.95, 0]]},
    # Dust that the flash of 2002 lit two years later: where light by way of the dust took two years longer, 0.613 parsecs. The surface is exact, its folds are simulated.
    "v838-monocerotis-light-echo": {"field": 3, "size": 240, "center": [0.1, 0], "half": 1.3, "depth": -0.55, "seed": 21, "ragged": 0.02, "threads": 0, "back": 1, "raise": 8, "detail": 64, "contrast": 1.2, "fine": 2, "round": 1.08, "top": 99.98, "thin": 0.35,
                                    "colors": [[1.15, 0.95, 0.8], [1.6, 1.3, 1.05]], "bubbles": [], "stars": [[0, 0, None, 0.5, 0]], "scattered": [[0, 0, 2.5, 0]], "reach": 0.8, "echo": [0.3435, 0.05, 1.2]},
    # Dust from the shock between the winds of two stars that circle each other: a cone 17.5 degrees wide to each side, wound up by 66 milliarcseconds a turn (Soulain et al.
    # 2018), seen within 16 degrees of its pole. Its tilt, phase and clumps are illustrative.
    "wr-104-pinwheel": {"field": 0.02, "size": 240, "center": [0, 0], "half": 0.0072, "seed": 21, "ragged": 0, "threads": 0, "back": 1, "raise": 1, "measured": True, "contrast": 0.7, "fine": 2.5, "round": 0.006, "top": 99.95, "thin": 0.4,
                        "colors": [[12, 6.8, 3.4], [15, 11.5, 7.5]], "bubbles": [], "stars": [[0, 0, None, 0.5, 0]], "scattered": [[0, 0, 2.5, 0]], "reach": 0.0022, "spiral": [0.0011, 0.0055, 0.00022, 17.5, 9, 11, 60.4]},
    # A thick shell without a sharp inner edge, twice as long as wide; its long axis leans 60 degrees from the line of sight, with the northeastern end behind (Goldman et
    # al. 2004). The clumps are simulated.
    "ngc-1360": {"field": 14, "center": [0, 0], "half": 5.2, "seed": 31, "ragged": 0.08, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 50, "contrast": 0.5, "fine": 1.6, "plain": True, "round": 4.2, "top": 99.98, "thin": 0.3, "hot": 3,
                 "colors": [[0.3, 1.15, 1.25], [0.62, 1.02, 1.02], [1.45, 0.62, 0.62]], "bubbles": [], "husks": [[1.9, 0.95, 0.75, 60, -51.8, 1]], "stars": [[0, 0, None, 0.5, 0]]},
    # The tip of a long dark cloud (Barnard 175) that BD+69 1231 lights on its near side in passing. It follows the photograph; all depths are estimated.
    "vdb-152": {"field": 34, "center": [4, 4], "half": 13.5, "seed": 21, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 9, "detail": 90, "plain": True, "contrast": 1.6, "fine": 1.6, "veil": 0.12, "round": 11, "top": 99.99,
                "colors": [[1.15, 0.78, 0.5], [0.95, 1.12, 1.5]], "stars": [], "scattered": [[0, 0, 2.8, 0]], "reach": 2, "shade": 3, "thin": 1.1, "fray": [0.7, 6], "opaque": 1.1, "torn": 0.5, "bubbles": [[0, 0.5, 0.3, 2, 0, 0.7]],
                "clouds": [[[0, 1, 1.4, 2], [2, 3.4, 2, 2.6], [5.7, 6.2, 2.5, 2.7], [9, 8.4, 3, 3]], [[1.2, 2.4, -0.2, 0.35], [0, 2.7, -0.1, 0.5], [-1.2, 2.2, 0, 0.3]], [[-1, 0.8, 0.8, 1.2], [-3, 1.4, 1, 0.9], [-4.6, 0.6, 1, 0.5]], [[9, 8.4, 3, 3], [12.5, 8.2, 3, 2.4]]]},
    # A lit ridge at the edge of a dark cloud, with the cones and arms that gave the Ghost Nebula its name. It follows the photograph; all depths are estimated.
    "vdb-141": {"field": 24, "center": [0.8, 1.6], "half": 10.5, "seed": 21, "ragged": 0.2, "bare": 0.06, "threads": 0, "back": 1, "raise": 9, "detail": 100, "contrast": 1.4, "fine": 1.6, "veil": 0.12, "round": 8.6, "top": 99.99,
                "colors": [[1.15, 0.78, 0.42], [1.35, 1.2, 0.95]], "stars": [], "scattered": [[0, 0, 2.8, 0]], "reach": 1.6, "shade": 3, "thin": 1.1, "fray": [0.6, 7], "opaque": 1.1, "torn": 0.5, "bubbles": [[0.8, 0.4, 0.3, 2.6, 0, 0.8]],
                "clouds": [[[1.2, -0.2, 1, 1.3], [0.9, 2, 1.4, 1.6], [0, 4.4, 1.6, 1.7], [-2.4, 6.2, 1.6, 1.4]], [[3.6, 1.6, 2, 2.2], [1.6, 3.4, 2, 2.2]], [[0.4, -0.4, 0.4, 0.7], [-1, -0.7, 0.2, 0.6], [-2.2, -1.2, 0.2, 0.5]], [[-0.8, -1.2, -0.3, 0.25], [-1, -0.4, -0.3, 0.3]], [[1.6, -0.9, 0.8, 0.6], [3, -1.7, 0.7, 0.4], [3.9, -2, 0.6, 0.35], [3.3, -3.6, 0.6, 0.35], [2.8, -4.4, 0.6, 0.2]]]},
    # An old shell that runs into the gas between the stars: a sharp bright rim ahead, and oxygen glowing only near the star. It follows the red and blue plates; its depth
    # is estimated.
    "abell-31": {"field": 34, "center": [-0.2, 0], "half": 11.5, "seed": 21, "ragged": 0.07, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 70, "contrast": 1.3, "fine": 1.7, "round": 9.2, "top": 99.98, "thin": 0.3, "hot": 3.4,
                 "colors": [[0.35, 1.15, 1.2], [1.9, 0.62, 0.6], [2.2, 0.4, 0.42]], "bubbles": [[-0.2, -0.2, 5, 7.2, 0, 0]], "husks": [[7, 7, 0.05, 0, 0, 2.2, -0.2, -0.2, 0], [3, 3.2, 0.5, 0, 0, 0.7, 0.4, 0.4, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # A thin round shell with a few denser patches. It follows the red and blue plates; its depth is estimated.
    "abell-7": {"field": 28, "center": [0.2, 0], "half": 10, "seed": 31, "ragged": 0.07, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 44, "contrast": 1.2, "fine": 1.7, "round": 8, "top": 99.98, "thin": 0.3, "hot": 4,
                "colors": [[0.4, 1.1, 1.15], [1.6, 0.8, 0.8], [2.1, 0.5, 0.5]], "bubbles": [[0.2, 0, 4.2, 6.5, 0, 0]], "husks": [[6.3, 6.3, 0.06, 0, 0, 1.1, 0.2, 0, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # The nearest planetary nebula, slowed down by the gas between the stars, whose magnetic field combs it into stripes (Ransom et al. 2008). It follows the red plates; its
    # depth is estimated.
    "sh-2-216": {"field": 210, "center": [-10, -5], "half": 82, "seed": 21, "ragged": 0.07, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 1.3, "fine": 1.6, "plain": True, "round": 66, "top": 99.98, "thin": 0.3, "hot": 24,
                 "colors": [[1.3, 0.85, 0.85], [2.0, 0.55, 0.55], [2.25, 0.4, 0.42]], "streaks": [0.91, -0.42, 0.4], "bubbles": [[-10, -5, 36, 53, 0, 0]], "husks": [[52, 52, 0.05, 0, 0, 1.4, -10, -5, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # A wide shell of oxygen, open on one side, around a bar and a bowl of hydrogen. They follow the photograph; all depths are estimated.
    "mwp-1": {"field": 22, "center": [0, 0.3], "half": 10, "seed": 31, "ragged": 0.09, "bare": 0.1, "threads": 0, "back": 0.01, "veil": 0.01, "raise": 4, "detail": 80, "contrast": 1.2, "fine": 1.7, "round": 8, "top": 99.98, "thin": 0.3, "hot": 4.4,
              "colors": [[1.25, 1.05, 0.95], [1.25, 1.05, 0.95], [1.25, 1.05, 0.95]], "bubbles": [[-0.8, -0.3, 5.2, 7.2, 62, 0]], "husks": [[2.5, 2.5, 0.3, 0, 0, 1.8, -1.3, -0.4, 0], [3.4, 1.5, 0.55, 90, 20, 1.5, 1.6, 0.8, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # A spheroid whose axis leans toward position angle 12 degrees, and arcs around its center (Aller et al. 2015). They follow the photograph; the depths are estimated.
    "abell-36": {"field": 12, "center": [0, 0], "half": 5.2, "seed": 21, "ragged": 0.07, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 1.2, "fine": 1.7, "round": 4.3, "top": 99.98, "thin": 0.3, "hot": 1.6,
                 "colors": [[0.35, 0.75, 1.5], [1.5, 0.7, 0.8], [1.7, 0.55, 0.65]], "bubbles": [], "husks": [[3.7, 2.65, 0.1, 65, 15, 1.1], [2.1, 2, 0.16, 60, 27, 1.5, -0.2, 0, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # One of the largest planetary nebulae in the sky: a round shell in many thin layers. It follows the photograph; its depth is estimated.
    "puwe-1": {"field": 40, "center": [0, 0], "half": 14.5, "seed": 31, "ragged": 0.08, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 1.3, "fine": 1.7, "round": 11.8, "top": 99.98, "thin": 0.3, "hot": 5.5,
               "colors": [[0.4, 1.0, 1.25], [1.9, 0.75, 0.45], [2.2, 0.55, 0.25]], "bubbles": [[0, 0, 6, 9.4, 0, 0]], "husks": [[9.8, 9.8, 0.05, 0, 0, 1.8], [8.6, 8.4, 0.04, 70, 40, 1.1]], "stars": [[0, 0, None, 0.6, 0]]},
    # An old shell with a bright western rim, where it runs into the gas around it. It follows the red plates; its depth is estimated.
    "wede-1": {"field": 34, "center": [-1, 0.2], "half": 13, "seed": 21, "ragged": 0.09, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 1.3, "fine": 1.7, "plain": True, "round": 10.6, "top": 99.98, "steps": 64, "thin": 0.08, "hot": 3.5,
               "colors": [[0.9, 0.95, 1.0], [1.9, 0.62, 0.6], [2.2, 0.42, 0.42]], "bubbles": [[-1.5, 0.3, 5, 8.2, 0, 0]], "husks": [[8.5, 8.5, 0.05, 0, 0, 1.8, -1.5, 0.3, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # A hollow shell, almost perfectly round, with one bright rim where it runs into the gas around it (Pierce et al. 2004). It follows the red plates; its depth is estimated.
    "pfp-1": {"field": 36, "center": [0, 0], "half": 13.5, "seed": 31, "ragged": 0.05, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 1.2, "fine": 1.7, "plain": True, "round": 11, "steps": 64, "top": 99.98, "thin": 0.3, "hot": 3,
              "colors": [[0.9, 0.95, 1.0], [1.9, 0.62, 0.6], [2.2, 0.42, 0.42]], "bubbles": [], "husks": [[9, 9, 0.1, 0, 0, 1.3], [8.6, 8.6, 0.04, 0, 0, 1.2]], "stars": [[0, 0, None, 0.6, 0]]},
    # An old shell with a bright rim on one side. It follows the red plates; its depth is estimated.
    "iswe-1": {"field": 26, "center": [1.2, -1.8], "half": 10, "seed": 21, "ragged": 0.1, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 60, "contrast": 1.3, "fine": 1.7, "plain": True, "round": 8.2, "top": 99.98, "steps": 64, "thin": 0.08, "hot": 2.6,
               "colors": [[0.9, 0.95, 1.0], [1.9, 0.62, 0.6], [2.2, 0.42, 0.42]], "bubbles": [[1.6, -2.4, 3.4, 6, 0, 0]], "husks": [[6.2, 6.2, 0.06, 0, 0, 1.6, 1.6, -2.4, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # Two lobes whose axis leans 17 degrees from the line of sight (Graham et al. 2004), so that they look round from here. They follow the blue plates, which show oxygen.
    "lotr-5": {"field": 24, "center": [0, 0], "half": 10.5, "seed": 21, "ragged": 0.06, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 40, "contrast": 0.8, "fine": 1.7, "plain": True, "round": 8.6, "top": 99.98, "thin": 0.25, "hot": 4,
               "colors": [[0.3, 1.1, 1.2], [0.55, 1.0, 1.02], [1.3, 0.7, 0.7]], "bubbles": [], "lobes": [[7.6, 3, 1.4, 84, 0.7, 17, 36, 1.1]], "stars": [[0, 0, None, 0.6, 0]]},
    # Too faint for every free picture. Tweedy & Kwitter's (1994) shows threads on the southeastern side only, where it runs into the gas between the stars, and Ton 320 off its
    # center toward them. Size and side are measured, all else is illustrative.
    "tk-1": {"field": 60, "center": [-1.4, -2.3], "half": 27, "seed": 21, "ragged": 0.06, "threads": 0, "back": 1, "raise": 1, "measured": True, "contrast": 1.2, "fine": 1.7, "round": 22, "steps": 64, "top": 99.98, "thin": 0.012, "hot": 8,
             "colors": [[0.1, 0.3, 0.33], [0.5, 0.13, 0.13], [0.7, 0.12, 0.12]], "bubbles": [], "husks": [[17.6, 17.6, 0.09, 0, 0, 0.85, -1.4, -2.3, 0]], "stars": [[0, 0, None, 0.6, 0]],
             "reflect": [1.5, 40, [1.5, 0.3, 0.3]], "opaque": 0.06, "fray": [0.6, 6],
             "clouds": [[[16.9, -0.7, 0, 0.32], [15.1, 5.9, 0, 0.66], [11.0, 11.3, 0, 0.87], [5.1, 14.9, 0, 0.87], [-1.6, 16.1, 0, 0.66], [-8.3, 14.8, 0, 0.31]], [[14.2, 1.9, -7, 0.24], [12.4, 6.0, -7, 0.51], [9.6, 9.5, -7, 0.68], [5.9, 12.1, -7, 0.68], [1.7, 13.6, -7, 0.51], [-2.8, 13.8, -7, 0.24]], [[13.0, 4.4, 8, 0.26], [10.1, 8.7, 8, 0.55], [6.0, 11.8, 8, 0.73], [1.1, 13.4, 8, 0.73], [-4.0, 13.4, 8, 0.55], [-8.9, 11.7, 8, 0.26]], [[12.4, 5.7, 3, 0.17], [10.4, 8.4, 3, 0.37], [8.0, 10.6, 3, 0.48], [5.1, 12.2, 3, 0.48], [1.9, 13.3, 3, 0.37], [-1.4, 13.6, 3, 0.17]]]},
    # A lit wall behind the cluster NGC 2264, and the Cone as a cold pillar before it whose tip points at the star HD 47887. It follows the photograph; all depths are estimated.
    "cone-nebula": {"field": 64, "center": [-1, 0], "half": 30, "seed": 31, "ragged": 0.2, "threads": 0.8, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                    "carved": True, "bare": 0.16, "detail": 90, "swept": 0.85, "contrast": 1.2, "fine": 1.4, "flare": [3, 4], "round": 24.5, "top": 99.99, "flat": 0.7,
                    "fray": [0.6, 6], "opaque": 1.3, "torn": 0.5, "colors": [[1.5, 1.25, 1.1], [1.9, 1.05, 0.42], [2.1, 0.8, 0.25]],
                    "bubbles": [[0, 2, 1, 21, 0, 7], [1, -3, 7, 17, 62, 0], [-6.7, 18, 2.6, 8, 58, 0], [8, -14, 4, 11, 55, 3]],
                    "steam": [10, [2.2, 1.3, 0.6]], "solid": 170,
                    "pillars": [[1.0, [-6.75, 20.6, -1.5, 0.3], [-6.85, 21.4, -1.5, 0.45], [-7.05, 22.5, -1.45, 0.58], [-7.2, 24, -1.3, 0.72], [-7.4, 26, -1, 1.0], [-7.7, 29, -0.4, 1.5]]],
                    "clouds": [[[3, -17, -4, 1.4], [1, -20, -3, 1.6], [4, -23, -2, 1.4]], [[-2, -9, -5, 0.9], [-4, -14, -4, 1.4], [-6, -20, -2, 1.6]]],
                    "stars": [[2.66, -5.09, [0, 1, 3], 0.4, -2], [-6.65, 19.41, [2], 0.35, -1.5]]},
    # A hollow shell around HD 206267 with dark globules before its far wall; the Elephant's Trunk (IC 1396A) is the bright one of the WISE map. All depths are estimated.
    "elephants-trunk-nebula": {"field": 230, "center": [0, 10], "half": 103, "seed": 21, "ragged": 0.13, "threads": 0.8, "dull": 0.88, "back": 1, "raise": 4, "veil": 0.12,
                               "carved": True, "detail": 60, "contrast": 1.5, "fine": 1.5, "round": 86, "top": 99.98, "bare": 0.12, "fray": [0.9, 6], "opaque": 1.6, "torn": 0.5,
                               "colors": [[1.5, 0.7, 0.8], [2.0, 0.5, 0.58], [2.2, 0.36, 0.4]], "bubbles": [[0, 10, 34, 78, 48, 0]],
                               "steam": [8, [2.2, 0.8, 0.7]], "solid": 150,
                               "pillars": [[1.0, [11.5, -10.5, -23, 1.5], [12.5, -14, -24, 4.2], [14, -19, -25, 3.4], [19, -24.5, -27, 2.4], [25, -28, -27, 3.2], [32, -31, -27, 2.4], [40, -38, -26, 3.8], [50, -43, -23, 2.4]]],
                               "clouds": [[[4, 20, -30, 2], [11, 24, -32, 3], [20, 21, -32, 3.4]],
                                          [[-26, 4, -26, 7], [-34, 7, -26, 4]], [[-54, -11, -20, 2.6], [-54, -20, -20, 1.8]], [[34, 56, -20, 4], [22, 40, -28, 2.4]], [[-14, -54, -14, 3.4], [-26, -56, -10, 3]]],
                               "stars": [[0, 0, None, 0.45, 0]]},
    # A thin round shell that the wind of BD+60 2522 blows, with the star near the side it moves to (Green et al. 2019), in the hollow of a larger cloud. The cells are
    # packed around it. Hollows leave 2% of what lies in them, hence the shell's weight. It follows the photograph; all depths are estimated.
    "bubble-nebula": {"field": 18, "center": [-0.5, -0.5], "half": 7.6, "seed": 31, "ragged": 0.09, "rough": 0.03, "thin": 0.4, "calm": [3.2, 9, 0.2], "threads": 0.3, "dull": 0.88, "back": 1, "raise": 7, "veil": 0.12,
                      "bare": 0.16, "detail": 110, "contrast": 1.2, "fine": 1.4, "round": 6.3, "top": 99.99, "fray": [0.6, 6], "opaque": 1.2, "torn": 0.5, "focus": [-0.7, -0.7, 0, 2],
                      "colors": [[1.5, 0.9, 1.1], [1.9, 0.75, 0.9], [2.2, 0.5, 0.55]], "bubbles": [[-0.7, -0.7, 2.7, 5.4, 80, 1.2]],
                      "husks": [[1.62, 1.62, 0.05, 0, 0, 80, -0.7, -0.7, 0], [1.5, 1.42, 0.05, 50, 200, 30, -0.72, -0.72, 0]], "clouds": [[[0.12, -0.45, 0.2, 0.1], [0.45, -0.5, 0.5, 0.2], [0.9, -0.35, 0.9, 0.3]], [[3.2, 2.4, 0.5, 0.5], [3.8, 0.4, 0, 0.7], [3, -2, 0.6, 0.5]]],
                      "stars": [[0, 0, None, 0.4, 0]]},
    # Separate bubbles, each around a star of its own, and the dusty ridge between them. They follow the photograph; all depths are estimated.
    "cats-paw-nebula": {"field": 50, "center": [-1, -5], "half": 20.5, "seed": 31, "ragged": 0.2, "threads": 1, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.1,
                        "carved": True, "bare": 0.2, "detail": 60, "contrast": 1.3, "fine": 1.6, "round": 17, "top": 99.99, "fray": [0.7, 6], "opaque": 1.8, "torn": 0.5,
                        "colors": [[1.7, 0.85, 0.75], [2.1, 0.55, 0.45], [2.2, 0.38, 0.32]],
                        "bubbles": [[-2, -4, 1, 14, 0, 5], [-13.6, -8.4, 1.6, 4.8, 50, 0], [-2.2, -15.2, 1.4, 4.2, 50, 2], [-4.6, 2, 1.3, 4.2, 50, -2], [4.5, 2.4, 1.6, 6, 52, 1], [12, -3, 1.5, 7.5, 0, 3]],
                        "clouds": [[[6, 6, -4, 1.1], [2.5, 4, -4.5, 1.4], [0, 1.5, -4, 1.3], [-1, -3.5, -3, 1.4], [-3.5, -7, -2, 1.4]], [[8, 0.5, -4, 0.7], [5, -1.5, -4, 0.8], [2, -2, -3.5, 0.8]]],
                        "stars": [[-13, -7.2, [1], 0.4, 0], [-2.5, -14.8, [2], 0.4, 2], [-4.8, 2.4, [3], 0.4, -2], [4.5, 1.8, [4], 0.4, 1], [-1.2, -7.4, [0, 1], 0.4, 1], [12, -4, [5], 0.4, 3]]},
    # Three hollows around young clusters in one large cloud (Townsley et al. 2014). They follow the photograph; all depths are estimated.
    "lobster-nebula": {"field": 100, "center": [-3, 2], "half": 46, "seed": 12, "ragged": 0.2, "threads": 1, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                       "carved": True, "bare": 0.18, "detail": 90, "contrast": 1.4, "fine": 1.5, "flare": [3, 3], "round": 37, "top": 99.99, "flat": 0.85, "fray": [0.7, 6], "opaque": 1.7, "torn": 0.5,
                       "colors": [[1.9, 1.0, 0.6], [2.1, 0.62, 0.36], [2.2, 0.38, 0.24]],
                       "bubbles": [[1, 3, 1, 29, 0, 8], [6, -5, 6, 15, 60, 0], [8, 18, 5.5, 13, 58, 2], [-15, -6, 1.2, 8, 0, 0]],
                       "clouds": [[[12, 6, -8, 1.8], [4, 7, -11, 2], [-4, 6, -11, 1.6]], [[-9, 6, -9, 1.6], [-11, -1, -10, 1.8], [-20, 0, -8, 1.6]], [[22, 2, -5, 2], [18, -6, -7, 1.6]]],
                       "stars": [[1, 1, [0, 1], 0.4, 0], [8, 18, [2], 0.35, 2], [-14, -7, [3], 0.35, 0]]},
    # A hollow around the cluster HD 97950, open toward us, with pillars that point at it (De Pree et al. 2024). They follow the photograph; all depths are estimated.
    "ngc-3603-nebula": {"field": 44, "center": [1.2, 0.8], "half": 13.5, "seed": 31, "ragged": 0.2, "threads": 1, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                        "carved": True, "bare": 0.18, "detail": 80, "swept": 0.8, "contrast": 1.3, "fine": 1.4, "flare": [6, 1.6], "round": 11, "top": 99.99, "flat": 0.85, "fray": [0.7, 6], "opaque": 1.8, "torn": 0.5,
                        "colors": [[1.7, 1.1, 1.0], [2.0, 0.7, 0.62], [2.1, 0.42, 0.38]], "bubbles": [[1.5, 1, 0.8, 9, 0, 3], [-0.6, 1.5, 1.8, 5, 60, 0], [5.5, 2, 1.4, 4.5, 55, 1]],
                        "clouds": [[[-1.6, 0.4, -0.6, 0.18], [-2.6, -0.6, -0.8, 0.45], [-3.6, -1.6, -0.6, 0.8]], [[-2, 2.2, -0.5, 0.16], [-3.4, 2.8, -0.6, 0.45], [-5, 3.4, -0.2, 0.8]], [[1.4, -0.4, -1, 0.4], [3.4, -2, -1.6, 0.8], [6, -3, -1, 0.8]], [[6.5, 6, -2, 0.5], [6, 3.5, -2.4, 0.6]]],
                        "stars": [[-0.62, 1.49, None, 0.4, 0]]},
    # A bright ring around the waist of a wide hourglass that points almost at us, crossed by a second ring (Kastner et al. 2024). They follow the photograph; how far the
    # hourglass reaches is estimated.
    "southern-ring-nebula": {"field": 2.2, "center": [0, 0], "half": 1.05, "seed": 5, "ragged": 0.08, "threads": 0, "back": 1, "raise": 6, "detail": 120, "contrast": 0.8, "swept": 0.7, "round": 0.86, "top": 99.99, "thin": 0.6, "hot": 0.3,
                             "oval": [1.3, -68], "colors": [[0.4, 1.15, 1.2], [1.5, 1.15, 0.6], [2.2, 0.85, 0.2]], "bubbles": [[0, 0, 0.2, 0.3, 0]],
                             "rings": [[0.33, 0.07, 0.2, 20, -66.8, 1.4], [0, 0.3, 0.34, 20, -66.8, 0.3]], "lobes": [[0.85, 0.36, 1.6, 60, 0.07, 20, -66.8, 0.55]], "husks": [[0.7, 0.48, 0.09, 20, -66.8, 0.4]], "stars": [[0, 0, None, 0.4]]},
    # A filled round envelope around a slightly longer inner shell with a hollow on either side of the star, the eyes (Guerrero et al. 2003). The depth of the eyes is estimated.
    "owl-nebula": {"field": 8, "center": [0, 0], "half": 2.2, "seed": 21, "ragged": 0.05, "bare": 0.1, "threads": 0, "back": 1, "raise": 5, "detail": 90, "contrast": 0.7, "fine": 1.6, "carved": True, "plain": True, "round": 1.85, "top": 99.98, "thin": 0.3, "hot": 1.15,
                   "colors": [[0.4, 1.25, 1.15], [0.75, 1.05, 1.0], [1.8, 0.62, 0.55]], "bubbles": [[0, 0, 0.1, 1.35, 0, 0], [0.4, 0.12, 0.36, 0.55, 0, -0.1], [-0.46, 0.1, 0.38, 0.55, 0, 0.1]],
                   "husks": [[1.55, 1.5, 0.06, 0, 0, 0.8], [1.2, 1.05, 0.08, 60, 15, 1]], "stars": [[0, 0, None, 0.6, 0]]},
    # A ring seen almost edge on, and a bubble on either side of it; the northwestern one comes toward us (Bryce et al. 1996). They follow the photograph.
    "little-dumbbell-nebula": {"field": 9, "center": [0, 0], "half": 2.4, "seed": 21, "ragged": 0.07, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1, "fine": 1.4, "round": 1.95, "top": 99.99, "thin": 0.5, "hot": 0.5,
                               "colors": [[0.4, 1.15, 1.05], [1.4, 0.85, 0.75], [2.2, 0.5, 0.42]], "bubbles": [[0, 0, 0.1, 0.35, 0]],
                               "rings": [[0.62, 0.17, 0.32, 75, 123.5, 1.7], [0, 0.55, 0.4, 75, 123.5, 0.4]], "lobes": [[1.55, 0.6, 1.5, 100, 0.07, 75, 123.5, 0.8]], "stars": [[0, 0, None, 0.4]]},
    # A bright inner shell in a rounder one, a handle with knots on either side and faint rings around all of it (Walsh et al. 2018). They follow the photograph; the tilt is
    # estimated.
    "saturn-nebula": {"field": 1.3, "center": [0, 0], "half": 0.55, "seed": 21, "ragged": 0.03, "threads": 0, "back": 1, "raise": 7, "detail": 130, "contrast": 0.8, "fine": 1.3, "round": 0.47, "top": 99.99, "thin": 0.5, "hot": 0.1, "calm": [0.03, 0.3, 0.2],
                      "colors": [[0.6, 1.1, 1.35], [1.1, 1.05, 1.1], [1.7, 0.8, 0.7]], "bubbles": [[0, 0, 0.02, 0.05, 0]],
                      "husks": [[0.215, 0.115, 0.08, 78, -38, 1.7], [0.29, 0.2, 0.09, 78, -38, 0.7], [0.45, 0.075, 0.25, 78, -38, 0.45], [0.41, 0.41, 0.06, 0, 0, 0.12], [0.35, 0.35, 0.06, 0, 0, 0.14]],
                      "fray": [0.6, 9], "opaque": 0.05, "torn": 0.5, "reflect": [2.6, 0.6, [2.0, 0.85, 0.65]],
                      "clouds": [[[0.31, -0.27, -0.08, 0.03], [0.36, -0.28, -0.085, 0.022]], [[-0.31, 0.24, 0.08, 0.026], [-0.34, 0.33, 0.09, 0.016]]], "stars": [[0, 0, None, 0.5]]},
    # A hollow around the cluster IC 1590 near the face of a round cloud, and the dark dust of the mouth before it. It follows the photograph; all depths are estimated.
    "pacman-nebula": {"field": 62, "center": [3, 2], "half": 25, "seed": 31, "ragged": 0.2, "threads": 0.8, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                      "carved": True, "bare": 0.16, "detail": 90, "swept": 0.85, "contrast": 1.3, "fine": 1.4, "flare": [3, 4], "round": 21, "top": 99.99, "flat": 0.8, "fray": [0.6, 6], "opaque": [2.4, 1.8, 1.6], "torn": 0.5,
                      "colors": [[1.9, 1.05, 0.5], [2.0, 0.7, 0.42], [2.1, 0.5, 0.62]], "bubbles": [[3, 3, 1, 18, 0, 5], [5, 2.5, 6, 15, 62, 0]],
                      "clouds": [[[-1, 8, -7, 0.6], [-0.4, 4, -7.5, 1.0], [-0.8, -1, -7.5, 1.5], [-2, -6, -7, 1.9], [-3, -11, -6, 1.9]], [[-3.5, 1, -7, 0.8], [-5, -3, -7, 1.5], [-7.5, -7, -6, 2]], [[5.4, 5.6, -7, 0.5], [5, 6.6, -7, 0.5]]],
                      "stars": [[3.77, 3.3, None, 0.4, 0]]},
    # A hollow around DH Cephei, open toward the north, and the bright, dusty wall south and east of it. It follows the photograph; all depths are estimated.
    "wizard-nebula": {"field": 52, "center": [2, -3.5], "half": 21, "seed": 21, "ragged": 0.2, "threads": 1, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                      "carved": True, "bare": 0.16, "detail": 100, "swept": 0.8, "contrast": 1.3, "fine": 1.4, "round": 17.5, "top": 99.99, "flat": 0.8, "fray": [0.6, 6], "opaque": 1.8, "torn": 0.5,
                      "colors": [[1.1, 1.1, 1.35], [1.9, 1.0, 0.55], [2.1, 0.85, 0.22]], "bubbles": [[1, -4, 1, 15.5, 0, 5], [5, -3, 5.5, 13, 62, 0]],
                      "clouds": [[[13, 9.5, -2, 1], [9, 7.5, -4, 1.1], [5.5, 5.8, -5.5, 1], [2.5, 3.6, -6, 0.8]], [[1, 1.5, -6, 0.5], [0.2, -2, -6.5, 0.7], [0.6, -5.5, -6, 0.7], [2, -9, -5, 0.6]], [[-7, 3, -5, 0.8], [-8.5, -3, -5, 1]]],
                      "stars": [[4.22, -3.46, None, 0.4, 0]]},
    # A round shell around HD 42088, with a dark bay in its rim. It follows the plates; all depths are estimated.
    "monkey-head-nebula": {"field": 72, "center": [3, -2], "half": 27.5, "seed": 7, "ragged": 0.16, "threads": 1.1, "dull": 0.88, "back": 1, "raise": 4, "veil": 0.05,
                           "carved": True, "bare": 0.14, "detail": 44, "swept": 0.85, "contrast": 1.8, "fine": 1.5, "flare": [2, 4], "round": 23, "top": 99.99, "flat": 0.85, "fray": [0.6, 6], "opaque": [2.6, 2.4, 2], "torn": 0.5,
                           "colors": [[1.7, 0.8, 0.85], [2.0, 0.52, 0.58], [2.2, 0.36, 0.38]], "bubbles": [[3, -2, 1, 20.5, 0, 6], [1, -1, 9.5, 18, 64, -2]],
                           "clouds": [[[-9, -3, -6, 0.9], [-10.5, -8, -6.5, 1.8], [-10, -13, -5.5, 1.8], [-8, -18, -4, 1.4]], [[0, -10, -7, 0.8], [-3, -12.5, -7, 1.1], [-6, -15, -6, 1.3]], [[12, 12, -5, 1], [16, 9, -5, 1.4]]],
                           "stars": [[-0.86, 0.37, None, 0.4, 0]]},
    # A hollow shell around the cluster NGC 1893, as wide as in the WISE map, and the two tadpoles, whose tails point away from its stars. All depths are estimated.
    "tadpole-nebula": {"field": 70, "center": [2, -1], "half": 29, "seed": 31, "ragged": 0.17, "threads": 0.9, "dull": 0.88, "back": 1, "raise": 4, "veil": 0.05,
                       "carved": True, "bare": 0.14, "detail": 44, "contrast": 1.8, "fine": 1.5, "round": 24.5, "top": 99.99, "flat": 0.85, "fray": [0.7, 6], "opaque": 1.8, "torn": 0.5,
                       "colors": [[1.6, 0.75, 0.82], [2.0, 0.52, 0.58], [2.2, 0.36, 0.4]], "bubbles": [[1, -1, 9.5, 23, 60, 0]], "steam": [18, [2.3, 1.15, 0.95]], "solid": 150,
                       "pillars": [[1.0, [9.2, -1.4, -4, 0.65], [10.8, -1.1, -4, 0.75], [12.8, -0.7, -4.2, 0.55], [15.5, -1.4, -4.5, 0.4]], [1.0, [9.6, -5.5, -3, 0.6], [11.4, -5.2, -3, 0.65], [13.6, -5.7, -3.2, 0.4]]],
                       "clouds": [[[1.6, -2.4, -9, 1.2], [0.4, -3.6, -9, 1.2]], [[2.2, 12.5, -8, 1], [1.8, 10.6, -8.5, 0.8]], [[-6.5, 4.2, -9, 1], [-7.2, 1.5, -9, 0.7]], [[-3.2, -0.6, -9.5, 0.9]]],
                       "stars": [[3.61, -1.39, None, 0.4, 0], [3.2, -5.2, None, 0.4, 1], [-0.9, 2.83, None, 0.4, -1]]},
    # A hollow around the stars of Collinder 249 and the ring that the WISE map shows beside them, fainter gas toward Lambda Centauri, and Thackeray's Globules. It follows
    # the photograph; all depths are estimated.
    "running-chicken-nebula": {"field": 130, "center": [-4, 6], "half": 46, "seed": 31, "ragged": 0.2, "threads": 1, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                               "carved": True, "bare": 0.18, "detail": 90, "contrast": 1.4, "fine": 1.5, "flare": [2, 5], "round": 39, "top": 99.99, "flat": 0.8, "fray": [0.6, 6], "opaque": [1.6, 1.6, 2.2, 1.6], "torn": 0.5,
                               "colors": [[1.5, 1.0, 1.35], [1.9, 0.95, 0.95], [2.1, 1.0, 0.5]], "bubbles": [[-13, 18, 1, 25, 0, 6], [-11, 15, 6, 17, 60, 0], [-17, 28, 5, 13, 56, 2], [10, -8, 5, 27, 40, 6]],
                               "clouds": [[[-2, 28, -8, 1.4], [-8, 24, -9, 1.2], [-13, 17, -9, 1.2]], [[-22, 12, -8, 1.6], [-27, 22, -7, 1.8]], [[-10.4, 8.6, -8, 0.9], [-11.6, 7.4, -8, 0.8]], [[14, -20, -4, 1.4], [4, -14, -6, 1.2], [-6, -11, -5, 1.4]]],
                               "stars": [[-9.37, 9.8, [0, 1], 0.4, 0], [-12.72, 21.19, [0, 2], 0.4, 1], [4, -8, [3], 0.4, 4]]},
    # The edge of a shell some 60 pc wide around old supernovae (Fernandes et al. 2019) as a chain of bubbles along the wings, lit from inside the shell, and the head as a bubble around HD 53367. It follows the plates; all depths are estimated.
    "seagull-nebula": {"field": 250, "center": [14, -10], "half": 100, "slab": 54, "seed": 31, "ragged": 0.18, "threads": 0.9, "dull": 0.85, "back": 1, "raise": 5, "veil": 0.12,
                       "carved": True, "bare": 0.12, "detail": 70, "contrast": 1.5, "fine": 1.7, "round": 84, "top": 99.98, "fray": [0.6, 6], "opaque": 1.3, "torn": 0.5,
                       "colors": [[1.7, 0.6, 0.68], [2.0, 0.5, 0.56], [2.2, 0.36, 0.4]],
                       "bubbles": [[86, -8, 0.3, 20, 0, 8], [70, -28, 0.3, 24, 0, 5], [48, -36, 0.3, 26, 0, 2], [26, -32, 0.3, 27, 0, 0], [6, -18, 0.3, 26, 0, 0], [-14, -5, 0.3, 24, 0, 0], [-32, 10, 0.3, 20, 0, 2], [-42, 32, 0.3, 18, 0, 4], [-40, 56, 0.3, 17, 0, 6], [2, -51, 2.5, 13, 56, -6]],
                       "clouds": [[[10, -58, -14, 1.8], [2, -53, -16, 2], [-4, -48, -15, 1.6]], [[20, -28, -20, 3], [4, -14, -20, 3], [-14, -4, -18, 2.6]]],
                       "stars": [[36, 40, [0, 1, 2, 3, 4, 5, 6, 7, 8], 0.1, 0], [1.63, -50.6, [9], 0.4, -6]]},
    # A ragged hollow around BD+46 3474 that opens toward us, with dark lanes before it. It follows the photograph; all depths are estimated.
    "cocoon-nebula": {"field": 24, "center": [0.8, 0.8], "half": 8, "seed": 31, "ragged": 0.18, "threads": 1, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.12,
                      "carved": True, "bare": 0.18, "detail": 90, "swept": 0.85, "contrast": 1.4, "fine": 1.4, "flare": [2, 1.2], "round": 6.6, "top": 99.99, "flat": 0.85, "fray": [0.6, 6], "opaque": 2, "torn": 0.5,
                      "colors": [[1.9, 0.62, 0.85], [2.1, 0.42, 0.6], [1.7, 0.5, 0.9]], "bubbles": [[0.8, 0.8, 1.7, 5.4, 60, 0]],
                      "clouds": [[[3.4, -0.9, -2.2, 0.22], [2.6, -1.9, -2.4, 0.32], [1.2, -2.5, -2.3, 0.28], [0, -2.9, -2, 0.24]], [[4.8, 0.5, -1.8, 0.4], [3.6, 0.7, -2.4, 0.24], [2.5, 1.7, -2.6, 0.2]], [[-1.4, 3.8, -2, 0.3], [-1, 1.8, -2.5, 0.22]]],
                      "stars": [[1.01, 0.72, None, 0.4, 0]]},
    # The cloud Cepheus B as one thick trunk whose tip HD 217086 lights from the north, before a wall of thinner gas. Its shape follows the WISE map, its light the photograph; all depths are estimated.
    "cave-nebula": {"field": 66, "center": [-5, 0], "half": 29, "seed": 21, "ragged": 0.2, "threads": 0.7, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.1,
                    "carved": True, "bare": 0.14, "detail": 90, "contrast": 1.4, "fine": 1.4, "round": 24.5, "top": 99.99, "flat": 0.8, "fray": [0.6, 6], "opaque": [2.6, 1.6, 1.6], "torn": 0.35,
                    "colors": [[1.9, 1.05, 0.7], [2.0, 0.75, 0.42], [2.1, 0.5, 0.24]], "bubbles": [[-4, 0, 1, 22, 0, 8], [5, 0, 5, 14, 60, 3]],
                    "clouds": [[[-1.4, 1.2, -4, 1.7], [-4, 3.2, -4.5, 2.6], [-8, 5.4, -4.5, 3.4], [-13, 7.5, -4, 4], [-19, 8.5, -3, 4.2], [-25, 9, -2, 4]], [[-1.5, 8, -4, 1.4], [-2, 14, -3, 1.6], [-1.5, 20, -1, 1.4]], [[-8, -9, -6, 1], [-11, -14, -5, 1.4]]],
                    "stars": [[5.87, 0.39, None, 0.4, -2]]},
    # A cavity around HD 92206, open toward us, whose wall in the west, the Cosmic Cliffs, is steep and near the stars, while thinner gas streams away to the
    # east. It follows the photograph; all depths are estimated.
    "ngc-3324": {"field": 40, "center": [0.5, 3.5], "half": 15.5, "seed": 53, "ragged": 0.18, "threads": 0.9, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                 "carved": True, "bare": 0.16, "detail": 90, "swept": 0.85, "contrast": 1.4, "fine": 1.4, "round": 13, "top": 99.99, "flat": 0.85, "fray": [0.6, 6], "opaque": [2.4, 2.2, 1.6], "torn": 0.6,
                 "colors": [[1.5, 1.05, 0.95], [1.95, 0.7, 0.6], [2.2, 0.42, 0.36]], "bubbles": [[1, 4.5, 1, 11.5, 0, 3.5], [0, 1.3, 4.7, 9, 62, 0], [2, 6.5, 3.4, 8, 58, 0.5]],
                 "clouds": [[[6.5, -2, 0, 0.7], [4, -4.6, 0, 0.9], [0.5, -5.2, 0, 1], [-3, -4.8, 0, 0.8]], [[4.6, 9.5, -5, 1.2], [3.4, 7.6, -5.5, 1], [2, 5.4, -5.5, 0.6]], [[-2, 5, -5, 0.4], [-2.8, 3.6, -5, 0.4]]],
                 "stars": [[0, 0, None, 0.4, 0]]},
    # A bubble some 28 pc in radius that the O stars of Berkeley 59 blew, with its hollows where the photograph and WISE show them. The dark clouds are pieces of its
    # near side, which moves toward us (Gahm et al. 2022); they follow the photograph. All depths are estimated.
    "ngc-7822": {"field": 250, "steps": 128, "center": [8, 6], "half": 108, "seed": 5, "ragged": 0.2, "threads": 0.8, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.1,
                 "carved": True, "bare": 0.16, "detail": 130, "contrast": 1.5, "fine": 1.4, "round": 90, "top": 99.99, "flat": 0.62, "fray": [0.35, 6], "opaque": [5, 5, 5, 5, 4, 4, 4, 4, 1.1, 1.1], "torn": 0.4,
                 "colors": [[1.65, 0.78, 0.95], [2.0, 0.58, 0.64], [2.25, 0.4, 0.38]],
                 "bubbles": [[16, 6, 1, 90, 0, 20], [42, 2, 27, 56, 62, 4], [40, 72, 13, 34, 50, 4], [-14, 13, 10, 34, 62, 2]],
                 "clouds": [[[-1, 13, -46, 1.8], [-6, 12, -48, 2.4], [-11, 11, -46, 2]], [[12, 3, -48, 2], [6, 1, -50, 2.6], [0, -2, -50, 2.6], [-2, -9, -48, 2]],
                            [[2, -13, -48, 1.8], [-1, -19, -50, 2.6], [-4, -25, -48, 2.8]], [[9, -26, -48, 2], [5, -31, -48, 2.2]], [[15, -48, -46, 2.6], [11, -56, -46, 3.4], [13, -63, -44, 2.8]],
                            [[-14, -36, -46, 2], [-19, -42, -44, 2.4]], [[13, 37, -44, 2], [9, 31, -46, 2.4]], [[-5, 38, -44, 2], [-9, 31, -46, 2.2]],
                            [[-47, -12, -40, 3], [-53, -21, -40, 5], [-51, -29, -38, 4]], [[-58, -1, -38, 3], [-66, 8, -36, 3.6], [-74, 20, -34, 3.4]]],
                 "stars": [[-0.7, 5.8, None, 0.4, 0]]},
    # A dusty ridge with a bright hollow around its hidden cluster, and north of it two joined bubbles, whose thin walls seen edge on are the loops. They are one half
    # of a two-sided bubble (Eswaraiah et al. 2017). It follows the photograph; all depths are estimated.
    "ngc-3576": {"field": 44, "steps": 128, "center": [2.5, -1], "half": 16, "seed": 31, "ragged": 0.16, "threads": 0.8, "dull": 0.88, "back": 1, "raise": 4, "veil": 0.12,
                 "carved": True, "bare": 0.4, "thin": 0.8, "detail": 130, "contrast": 1.4, "fine": 1.5, "flare": [4, 1.6], "round": 13, "top": 99.99, "flat": 0.85, "fray": [0.35, 6], "opaque": [4, 4, 0.9, 3, 2.4], "torn": 0.4,
                 "colors": [[1.65, 0.8, 0.95], [2.0, 0.6, 0.6], [2.25, 0.42, 0.38]],
                 "bubbles": [[-2, -1.5, 1, 10, 0, 3], [9.6, -0.2, 5, 6.8, 0, 2], [7.7, -4, 4.4, 6, 0, -2], [-1.2, -0.6, 1.5, 4.2, 60, 0]],
                 "husks": [[6.4, 6, 0.055, 60, 30, 4, 9.6, -0.2, 2], [5, 5.4, 0.055, 50, -60, 4, 7.7, -4, -2]],
                 "clouds": [[[10, -3.4, -4.6, 0.25], [8.6, -2.6, -4.6, 0.4], [7.4, -1.9, -4.4, 0.35]], [[6.6, -3.6, -4.8, 0.55], [6.2, -3.1, -4.8, 0.4]],
                            [[2.4, 2.4, -4, 0.7], [2.6, 5, -3.6, 1], [1.6, 7.6, -3, 1.5], [0.6, 11, -2, 2]], [[1.4, -1.6, -4, 0.35], [0.4, -2.4, -4, 0.45], [-1.4, -3, -4, 0.4]],
                            [[-3.4, 0.4, -4, 0.35], [-4.6, -0.4, -4, 0.5], [-5.8, -2, -4, 0.7], [-6.6, -5, -3.6, 0.9]]],
                 "stars": [[-1, -0.6, None, 0.4, 0], [9.6, -4.9, [1, 2], 0.35, 0]]},
    # A cavity around HD 150136 and HD 150135, open toward us, and the edge of the cold cloud RCW 108 beside it, whose skin glows. The dark clouds are
    # the two dragons; they follow the photograph. All depths are estimated.
    "ngc-6188": {"field": 100, "steps": 128, "center": [-2, 0], "half": 46, "seed": 53, "ragged": 0.2, "threads": 0.9, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                 "carved": True, "bare": 0.16, "detail": 120, "swept": 0.85, "contrast": 1.5, "fine": 1.4, "flare": [4, 5], "round": 38, "top": 99.99, "flat": 0.5, "fray": [0.35, 6], "opaque": [3.4, 3.6, 3.2, 3.4, 3, 3], "torn": 0.45,
                 "colors": [[1.65, 0.78, 1.35], [2.0, 0.62, 0.82], [2.25, 0.42, 0.48]], "bubbles": [[0, -2, 1, 35, 0, 15], [-19, 1, 8, 18, 72, 2], [6, 25, 5, 14, 60, 5], [22, -8, 5, 16, 55, 10]],
                 "wall": {"points": [[14, 14], [9, 10], [4, 8], [-1, 2.5], [-5.5, -4], [-9.5, -6], [-10.5, -8], [-14.5, -11], [-17.5, -14.5], [-18.5, -20], [-23, -23], [-28, -25], [-40, -33]],
                          "depth": 0, "deep": 12, "thick": 4, "reach": 7, "cloud": 2.8, "stream": 0.5},
                 "clouds": [[[-14.5, -13.5, -9, 1.6], [-13.5, -17, -11, 3], [-15, -22, -12, 3.6], [-13, -28, -12, 4], [-5, -29, -12, 3.2], [2, -28, -11, 2.2]],
                            [[-3.5, -0.5, -7, 0.7], [0, 1.5, -9, 1.1], [4, 3, -10, 1.4], [7, 3.8, -10, 0.8]],
                            [[4.5, 8, -8, 0.7], [8.5, 9, -9, 1], [12, 10, -10, 1.5], [16, 9, -11, 2.4], [19, 12, -12, 3.4], [24, 17, -12, 3.8], [31, 19, -11, 3.4]],
                            [[16, 8, -11, 2.2], [18, 3, -11, 1.6], [16.5, -3, -10, 0.9]],
                            [[-11, -8, -6, 1.1], [-9, -9.5, -8, 1.2], [-5, -8, -9, 0.8]],
                            [[22, 24, -10, 1.8], [19, 19, -11, 2.2], [17, 13, -11, 1.8]]],
                 "stars": [[-20.4, -3.1, None, 0.4, 0]]},
    # A blister: BD+50 886 has hollowed out the face of a cloud, whose bright front surrounds it to the south and west (Deharveng et al. 2000), and thinner gas
    # streams away to the east. It follows the photograph; all depths are estimated.
    "ngc-1491": {"field": 44, "center": [2, 1.5], "half": 17, "seed": 21, "ragged": 0.2, "threads": 0.9, "dull": 0.88, "back": 1, "raise": 5, "veil": 0.08,
                 "carved": True, "bare": 0.16, "detail": 70, "swept": 0.85, "contrast": 1.7, "fine": 1.4, "flare": [5, 2], "round": 14, "top": 99.99, "flat": 0.85, "fray": [0.6, 6], "opaque": [2.4, 2, 2, 1.8], "torn": 0.8,
                 "colors": [[1.6, 0.9, 1.0], [1.95, 0.66, 0.68], [2.15, 0.44, 0.44]], "bubbles": [[2.6, 1.8, 1, 12, 0, 3.5], [0.4, 0.2, 2, 5, 62, 0]],
                 "clouds": [[[5.4, 2, -7.5, 0.4], [4, 1.6, -7.5, 0.6], [2.4, 0.9, -7, 0.45]], [[4.6, 6.6, -7, 0.6], [4.9, 9, -6, 1], [4.4, 11, -4.5, 1]], [[7.4, -4.4, -6.5, 0.8], [8.6, -2, -7, 0.7], [7.6, 0.2, -7.5, 0.5]], [[-5.6, 3, -2, 0.8], [-5, -1, -2.5, 0.8], [-4.4, -4.5, -2, 0.9]]],
                 "stars": [[0, 0, None, 0.4, 0]]},
    # A shell open to the north, where the blast wave broke out into thinner gas (Pineault et al. 1997); the second sphere is the bulge in the northeast.
    # It follows the photograph, and the depths are estimated.
    "cta-1": {"field": 190, "center": [9, 3], "half": 86, "seed": 14, "raise": 14, "detail": 40, "fine": 1.4, "sheet": 0.65, "top": 99.98, "thin": 0.3, "plain": True, "colors": [[0.12, 1.15, 1.4], [1.8, 0.42, 0.34]],
              "shocks": [[12, -4, 0, 50], [46, 30, 0, 33]], "layers": [[1.2, 0.06], [1.04, 0.04], [0.98, 0.035], [0.92, 0.05]]},
    # The bubble that the wind of WR 6 blows into gas the star shed before, its hydrogen in clumps inside a skin of oxygen, with a blowout in the
    # northwest (Chu et al. 2003; Toalá et al. 2012). Its outline follows the photograph; the smaller spheres are the blowout.
    "dolphin-head-nebula": {"field": 62, "center": [2, -1], "half": 30, "seed": 14, "raise": 12, "detail": 72, "fine": 1.6, "sheet": 0.75, "top": 99.98, "thin": 0.2, "colors": [[0.12, 1.1, 1.3], [1.5, 0.75, 0.75]],
                            "shocks": [[2.7, 3.1, 0, 20], [1.2, -11.5, 0, 14], [0.6, -17.5, 0, 8.6], [0, -20.8, 0, 5.4], [-0.5, -23, 0, 3]], "layers": [[1.0, 0.02], [0.97, 0.03], [0.93, 0.04], [0.87, 0.05]]},
    # An uneven shell with thin, dark holes around a filled inside. It follows the photograph; how deep the holes reach is estimated.
    "skull-nebula": {"field": 7, "center": [0, 0.25], "half": 2.95, "seed": 21, "ragged": 0.06, "rough": 0.06, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 1.1, "fine": 1.5, "carved": True, "round": 2.5, "top": 99.98, "thin": 0.4, "hot": 1.2, "bare": 0.1,
                     "colors": [[1.5, 0.85, 0.8], [1.35, 1.0, 1.05], [0.95, 1.05, 1.4]], "bubbles": [[0, 0.25, 0.1, 2.05, 0, 0], [-0.6, 1.45, 0.42, 0.7, 0, -0.5], [0.35, 0.35, 0.2, 0.36, 0, -0.5], [0.15, -1.25, 0.2, 0.36, 0, -0.7], [1.1, 1.1, 0.26, 0.44, 0, 0.8], [1.1, -1, 0.24, 0.4, 0, 0.7]],
                     "husks": [[1.98, 2.12, 0.07, 80, 60, 1.3, 0, 0.2, 0], [1.7, 1.86, 0.06, 75, 30, 0.7, 0.05, 0.1, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # A round nebula that has met thin gas in its way, which sweeps its hydrogen into a wide tail (Wareing 2010). It follows the photograph; all depths are estimated.
    "sh-2-68": {"field": 22, "center": [0, 3], "half": 9, "seed": 21, "ragged": 0.12, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 1.4, "fine": 1.6, "round": 7.4, "top": 99.98, "thin": 0.3, "hot": 2.4, "streaks": [-0.2, 0.98, 0.45],
                "colors": [[0.3, 0.95, 1.5], [1.9, 0.9, 0.35], [2.0, 0.8, 0.25]], "bubbles": [[0, 0, 1.4, 3.1, 0, 0]], "husks": [[4.2, 2.9, 0.6, 90, 95, 0.8, -0.3, 5, 0], [2.9, 2.7, 0.12, 90, 90, 1.2, 0, 0, 0]], "stars": [[0, 0, None, 0.6, 0]]},
    # Dust that V901 Orionis lights at the edge of the Orion B cloud, combed into streaks. It follows the plates; all depths are estimated.
    "ic-432": {"field": 30, "center": [-0.8, 1.6], "half": 9.5, "seed": 21, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 1.7, "fine": 1.5, "plain": True, "flat": 0.8, "veil": 0.12, "round": 7.6, "top": 99.99,
               "colors": [[0.28, 0.62, 1.4], [0.68, 1.02, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, 0]], "reach": 2.2, "shade": 3, "thin": 1, "streaks": [-0.92, 0.39, 0.4],
               "bubbles": [[-1, 1.6, 0.3, 5, 0, 1.2], [0, 0, 0.5, 2.6, 55, 0]]},
    # Dust around HD 38087 in the Orion B cloud. It follows the plates; all depths are estimated.
    "ic-435": {"field": 20, "center": [-0.3, 0], "half": 6.6, "seed": 12, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 80, "contrast": 2, "fine": 1.5, "plain": True, "flat": 0.8, "veil": 0.12, "round": 5.3, "top": 99.99,
               "colors": [[0.28, 0.62, 1.4], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, 0]], "reach": 1.4, "shade": 1.2, "thin": 1, "streaks": [0.25, 0.97, 0.6],
               "bubbles": [[-0.4, 0, 0.3, 4.2, 0, 1], [0, 0, 0.4, 1.9, 55, 0]]},
    # A small cloud with a wing of dust in the light of HD 37140. It follows the photograph; all depths are estimated.
    "ic-426": {"field": 24, "center": [0.3, 1.6], "half": 7.5, "seed": 21, "ragged": 0.2, "bare": 0.2, "threads": 0, "back": 1, "raise": 7, "detail": 100, "contrast": 1.5, "fine": 1.6, "flat": 0.85, "veil": 0.12, "round": 6, "top": 99.99,
               "colors": [[0.45, 0.62, 1.2], [1.0, 1.05, 1.25]], "stars": [], "scattered": [[0, 0, 2.7, -0.6]], "reach": 1.8, "shade": 3, "thin": 1.1, "fray": [0.6, 7], "opaque": 0.9, "torn": 0.5,
               "bubbles": [[0.7, 0.7, 0.3, 2.7, 0, 0.9]], "clouds": [[[-1.9, 0.3, 0.4, 0.5], [-0.8, 0.5, 0.6, 1.2], [0.8, 0.8, 0.8, 1.7], [2.2, 1.2, 0.8, 1]], [[1.4, 2.4, 0.8, 0.7], [1.2, 4, 1, 0.7], [0, 5.4, 1.2, 0.45], [-0.8, 6, 1.2, 0.25]]]},
    # Dust around three hot stars, HD 627 and two neighbors as far away. It follows the plates; all depths are estimated.
    "vdb-1": {"field": 16, "center": [-0.5, -0.3], "half": 4.9, "seed": 14, "ragged": 0.34, "bare": 0.1, "threads": 0, "back": 1, "raise": 6, "detail": 100, "contrast": 1.8, "fine": 2, "plain": True, "flat": 0.85, "veil": 0.12, "round": 4.1, "top": 99.99,
              "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 1.2, 0], [-1.07, -1.37, 1, -0.4], [-1.29, -0.75, 0.7, 0.4]], "reach": 1.3, "shade": 2, "thin": 0.55, "streaks": [0.15, 0.98, 0.7],
              "bubbles": [[-0.5, -0.5, 0.3, 3.7, 0, 0.8], [0, 0, 0.45, 1.7, 55, 0], [-1.2, -1.1, 0.5, 1.7, 55, 0]]},
    # Curled wisps beside BD+29 565, which stands outside the cloud (van den Bergh 1966). They follow the plates; all depths are estimated.
    "vdb-16": {"field": 28, "center": [-0.8, -2], "half": 10, "seed": 21, "ragged": 0.2, "bare": 0.1, "threads": 0, "back": 1, "raise": 12, "detail": 120, "contrast": 1.6, "fine": 2, "plain": True, "flat": 0.85, "veil": 0.12, "round": 8.2, "top": 99.99,
               "colors": [[0.42, 0.68, 1.3], [0.82, 1.05, 1.4]], "stars": [], "scattered": [[0, 0, 2.2, -1]], "reach": 7, "shade": 2.5, "thin": 1, "fray": [0.7, 6], "opaque": 1.1, "torn": 0.6, "bubbles": [[0.4, 0.4, 0.3, 2.2, 0, 0.4]],
               "clouds": [[[0.6, 0.9, 0.4, 0.8], [2.6, 0.6, 0.8, 1], [4.6, -0.4, 1, 0.6]], [[-2.8, 0.4, 0, 0.5], [-2, -1.6, 0.1, 0.9], [-2.2, -3.4, 0.3, 1.5], [-3.8, -3.6, 0.5, 1.2]], [[-2.4, -0.6, 0.2, 0.4], [-4.2, -0.2, 0.3, 0.4], [-5.9, -1.4, 0.5, 0.3]], [[-1.6, -4.4, 1.2, 0.5], [0.4, -5.8, 1.4, 0.4], [3, -6, 1.6, 0.25]]]},
    # Three patches at the edge of the dark cloud LDN 1442: one that XY Persei lights beside it, and two farther ones across dark gaps. They follow the photograph; all depths are estimated.
    "vdb-24": {"field": 18, "center": [-1, -0.2], "half": 5.6, "seed": 21, "ragged": 0.2, "bare": 0.12, "threads": 0, "back": 1, "raise": 6, "detail": 110, "contrast": 2, "fine": 1.7, "flat": 0.85, "veil": 0.12, "round": 4.6, "top": 99.99,
               "colors": [[0.7, 0.72, 1.1], [1.1, 1.05, 1.15]], "stars": [], "scattered": [[0, 0, 2.6, -0.5]], "reach": 1.8, "shade": 2.5, "thin": 1.1, "fray": [0.8, 8], "opaque": 0.9, "torn": 0.8, "bubbles": [[-0.3, 0.7, 0.2, 1.2, 0, 0.2]],
               "clouds": [[[1.1, -1.3, 0.3, 0.6], [0, -1.9, 0.5, 0.95], [-0.9, -2.3, 0.6, 0.7]], [[-3.1, 2.6, 0.5, 0.4], [-3.3, 1.3, 0.6, 0.8], [-3, 0.1, 0.6, 0.45]], [[1.2, -0.6, -0.4, 0.2], [0, -0.85, -0.4, 0.25], [-1.2, -1, -0.3, 0.25]]]},
    # Streaks of dust through AB Aurigae and past SU Aurigae, two young stars at the same distance. They follow the plates; all depths are estimated.
    "vdb-31": {"field": 24, "center": [0.3, 0.2], "half": 7.4, "seed": 33, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 10, "detail": 120, "contrast": 1.8, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 6.2, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, 0], [2.88, 1.05, 0.8, 0.3]], "reach": 2, "shade": 2, "thin": 1, "streaks": [0.8, 0.6, 0.35], "fray": [0.7, 6], "opaque": 0.7, "torn": 0.6,
               "bubbles": [[0.3, 0, 0.3, 4.6, 0, 1.2]], "clouds": [[[3.2, 3.2, 0.3, 0.3], [1.5, 1.5, 0.3, 0.6], [-1.4, -0.7, 0.3, 0.6], [-3.1, -1.8, 0.2, 0.25]]]},
    # Dust in the orange light of the red giant V1057 Orionis: a ridge beside the star and threads above it. It follows the plates; all depths are estimated.
    "vdb-37": {"field": 36, "center": [1, -0.7], "half": 13, "seed": 21, "ragged": 0.28, "bare": 0.1, "threads": 0, "back": 1, "raise": 12, "detail": 120, "contrast": 1.8, "fine": 2, "plain": True, "flat": 0.8, "veil": 0.12, "round": 10.6, "top": 99.99,
               "colors": [[1.7, 0.85, 0.36], [1.9, 1.3, 0.7]], "stars": [], "scattered": [[0, 0, 2.7, 0]], "reach": 5.5, "shade": 2.5, "thin": 1, "streaks": [0.97, 0.2, 0.45], "fray": [0.7, 6], "opaque": 1.1, "torn": 0.6,
               "bubbles": [[0.5, 0.5, 0.3, 4.4, 0, 1], [0, 0, 0.5, 2.2, 0, 0]], "clouds": [[[2.8, -1, 0, 0.9], [-0.4, -2.2, 0, 1.4], [-3.8, -2.9, 0.2, 0.8], [-5.4, -3, 0.3, 0.4]], [[2.8, -0.8, 0.6, 0.8], [5, 0, 1, 1], [7.4, 2, 1.2, 0.6]], [[4.4, -1.4, 0.8, 0.8], [7.4, -3, 1, 0.8]]]},
    # Dust around BD+72 1018 that ends at a dark cloud. It follows the plates and the WISE map; all depths are estimated.
    "vdb-149": {"field": 20, "center": [0, 0.2], "half": 6, "seed": 14, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 9, "detail": 100, "contrast": 2.1, "fine": 2.2, "plain": True, "flat": 0.8, "veil": 0.12, "round": 5.4, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, 0]], "reach": 1.4, "shade": 1.6, "thin": 1, "streaks": [0.9, 0.4, 0.6], "fray": [0.8, 6], "opaque": 1.4, "torn": 0.5,
                "bubbles": [[0.1, -0.2, 0.3, 4, 0, 1], [0, 0, 0.2, 1.8, 0, 0.2]], "clouds": [[[1.2, 4.4, -0.6, 0.5], [0, 3.2, -0.8, 0.8], [-1.8, 2, -0.8, 0.6], [-3, 0, -0.6, 0.35]]]},
    # Dust combed into long parallel streaks below HD 210806. It follows the blue plates and the WISE map; all depths are estimated.
    "vdb-150": {"field": 40, "center": [-1.6, -0.3], "half": 13.6, "seed": 21, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 10, "detail": 110, "contrast": 1.9, "fine": 2.4, "plain": True, "flat": 0.75, "veil": 0.12, "round": 11, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -0.8]], "reach": 3.6, "shade": 2, "thin": 1, "streaks": [0.34, -0.94, 0.35],
                "bubbles": [[-2, -0.3, 0.3, 7.6, 0, 1.6], [-0.6, 0, 0.3, 2.6, 0, 0]]},
    # Dust combed upward into streaks from 6 Cephei. It follows the WISE map; all depths are estimated.
    "lbn-472": {"field": 80, "center": [7, -3.5], "half": 24, "seed": 21, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 9, "detail": 120, "contrast": 2.4, "fine": 2.6, "plain": True, "flat": 0.8, "veil": 0.12, "round": 19.5, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -1.5]], "reach": 7.5, "shade": 2.5, "thin": 1, "streaks": [0.97, -0.24, 0.28], "fray": [0.7, 6], "opaque": 0.7, "torn": 0.9,
                "bubbles": [[1, -2, 0.3, 9, 0, 1.5]], "clouds": [[[-1.5, 1.5, 0.5, 2.4], [5, -0.5, 1, 3.2], [11, -1.5, 1.5, 3], [17, -2, 2, 1.8]], [[0, -5.5, 1, 0.9], [6, -8.5, 1.5, 1.4], [13, -12, 2, 1]]]},
    # A small cloud that HD 37674 lights, combed across it. It follows the plates; all depths are estimated.
    "vdb-50": {"field": 20, "center": [0.3, 0.7], "half": 5.6, "seed": 28, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 9, "detail": 110, "contrast": 1.8, "fine": 2.2, "plain": True, "flat": 0.8, "veil": 0.12, "round": 4.6, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -0.4]], "reach": 1.4, "shade": 2, "thin": 1, "streaks": [0.5, -0.87, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
               "bubbles": [[0.2, 0.6, 0.3, 2.8, 0, 0.7]], "clouds": [[[2.4, -0.8, 0.4, 0.4], [1, -0.1, 0.3, 0.8], [-0.7, 1.4, 0.3, 0.8], [-1.6, 2.8, 0.5, 0.45]]]},
    # Hydrogen that HD 34989 makes glow, up to the sharp edge of a cloud in the south, and curls of dust before that edge that reflect its blue light.
    # They follow the plates and the WISE map; the hollow and all depths are estimated.
    "vdb-38": {"field": 60, "center": [-1.5, 0.5], "half": 19, "seed": 33, "ragged": 0.34, "threads": 0.3, "dull": 0.9, "back": 0.8, "raise": 5, "veil": 0.3, "thin": 0.6, "bare": 0.1,
               "carved": True, "contrast": 1.7, "detail": 80, "fine": 1.6, "round": 15.5, "top": 99.98, "fray": [0.6, 6], "opaque": 0.3, "torn": 0.5,
               "colors": [[1.7, 0.7, 0.95], [2.1, 0.42, 0.55], [2.2, 0.32, 0.4]], "reflect": [5, 8, [0.38, 0.66, 1.15]],
               "bubbles": [[0.5, 1, 2, 10.5, 0, 0]], "stars": [[0, 0, None, 0.3, 0]],
               "clouds": [[[-2.6, 1.6, 0.5, 0.8], [-4.6, 3.6, 1, 1.3], [-7.4, 4, 1.5, 1.5], [-10, 2, 2, 1.3]], [[-3, -0.6, 0.5, 0.7], [-5.6, -1.4, 1, 1.2], [-8.6, -0.6, 1.5, 1.5], [-13, -4, 2.5, 1.6]],
                          [[-2.6, -9.4, 1, 0.8], [-5, -6.4, 1.5, 1.3], [-7.6, -3, 2, 1.5]]]},
    # Dust close to Omega Orionis with a spur that reaches away from it, and a filament farther out. They follow the plates and the WISE map; all depths are estimated.
    "vdb-49": {"field": 70, "center": [0.5, -5], "half": 22, "seed": 47, "ragged": 0.2, "bare": 0.1, "threads": 0, "back": 1, "raise": 14, "detail": 110, "contrast": 1.9, "fine": 2.2, "plain": True, "flat": 0.8, "veil": 0.12, "round": 18, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.5, -0.8]], "reach": 6, "shade": 2, "thin": 1, "streaks": [0.7, 0.7, 0.4], "fray": [0.7, 6], "opaque": 0.4, "torn": 0.6,
               "bubbles": [[0, -1, 0.3, 9, 0, 1.5]], "clouds": [[[-0.4, -1.4, 0.4, 0.8], [-2.6, -3.6, 0.6, 1.2], [-5.6, -6.2, 0.8, 0.6]], [[8, -12.5, 1.5, 0.7], [4.4, -16.2, 1.8, 1.1], [1, -20, 2, 0.6]]]},
    # Dust combed past HD 26676, with a streak above it and ragged arms on both sides. It follows the plates and the WISE map; all depths are estimated.
    "vdb-26": {"field": 26, "center": [0.4, 0], "half": 8.4, "seed": 53, "ragged": 0.26, "bare": 0.35, "threads": 0, "back": 1, "raise": 10, "detail": 120, "contrast": 2.3, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 6.9, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -0.4]], "reach": 2.1, "shade": 2, "thin": 0.6, "streaks": [0.4, -0.92, 0.35], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.7,
               "bubbles": [[0.2, 0.2, 0.3, 4.4, 0, 1]], "clouds": [[[1, 0.7, 0.3, 0.5], [3, 1.8, 0.5, 0.6], [5.4, 2.8, 0.7, 0.35]], [[1.2, 3.4, 0.4, 0.6], [-1, 3.2, 0.4, 0.7], [-2.8, 2.6, 0.5, 0.4]], [[0.8, -1.4, 0.3, 0.7], [2.2, -2.8, 0.5, 0.7], [1.3, -5, 0.7, 0.4]]]},
    # A fan of dust below HD 30378, which stands outside it (van den Bergh 1966). It follows the plates; all depths are estimated.
    "vdb-29": {"field": 30, "center": [-2.6, -0.6], "half": 9.4, "seed": 64, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.4, "fine": 2.5, "plain": True, "flat": 0.8, "veil": 0.12, "round": 7.7, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.46, 0.86, 1.55]], "stars": [], "scattered": [[0, 0, 2.2, -0.8]], "reach": 3.4, "shade": 2, "thin": 0.7, "streaks": [0.95, 0.3, 0.28], "fray": [0.7, 6], "opaque": 0.9, "torn": 0.6,
               "bubbles": [[-1.4, -0.4, 0.3, 4, 0, 0.9]], "clouds": [[[-0.9, -0.5, 0.3, 0.6], [-2.4, -1.5, 0.5, 1.2], [-4.6, -0.4, 0.7, 0.9], [-7.4, 0.8, 0.9, 0.5]], [[-2.2, -2.4, 0.6, 0.8], [-1.5, -4.6, 0.8, 0.6], [-0.2, -7, 1, 0.35]], [[-1.4, 1.6, 0.4, 0.5], [-3.6, 3, 0.6, 0.6], [-6.4, 4, 0.8, 0.4]]]},
    # Upright streaks of dust beside HD 36412, in its nearly white light. They follow the plates; all depths are estimated.
    "vdb-42": {"field": 18, "center": [-0.8, -1], "half": 6.6, "seed": 74, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 1.9, "fine": 2.4, "plain": True, "flat": 0.75, "veil": 0.12, "round": 5.4, "top": 99.99,
               "colors": [[0.94, 0.93, 1.02], [1.24, 1.14, 1.04]], "stars": [], "scattered": [[0, 0, 2.7, -0.5]], "reach": 2.4, "shade": 2, "thin": 1, "streaks": [0.98, -0.17, 0.3], "fray": [0.7, 6], "opaque": 0.9, "torn": 0.6,
               "bubbles": [[-0.6, -0.6, 0.3, 2.8, 0, 0.6]], "clouds": [[[2.6, -2.6, 0.4, 0.45], [0.6, -2, 0.4, 0.75], [-1.5, -1.4, 0.4, 0.85], [-3.2, -0.8, 0.5, 0.45]], [[2.6, 0.5, 0.2, 0.4], [0.8, 0.4, 0.3, 0.5], [-1.6, 0.5, 0.3, 0.6]], [[-2, -2.2, 0.6, 0.5], [-4, -2.8, 0.8, 0.6], [-5.8, -2.5, 0.9, 0.35]]]},
    # A fan of dust below HD 36540, which stands outside it (van den Bergh 1966), with a wisp above. It follows the blue plates; all depths are estimated.
    "ic-420": {"field": 26, "center": [-1.3, -1.6], "half": 7.8, "seed": 86, "ragged": 0.24, "bare": 0.1, "threads": 0, "back": 1, "raise": 10, "detail": 120, "contrast": 2.4, "fine": 2.5, "plain": True, "flat": 0.8, "veil": 0.12, "round": 6.4, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.46, 0.86, 1.55]], "stars": [], "scattered": [[0.2, 0, 2.7, -0.6]], "reach": 2.6, "shade": 2, "thin": 0.7, "streaks": [0.93, 0.36, 0.28], "fray": [0.7, 6], "opaque": 0.9, "torn": 0.6,
               "bubbles": [[-1.4, -0.4, 0.3, 3.4, 0, 0.8]], "clouds": [[[-0.5, -0.8, 0.3, 0.6], [-2.2, -1.6, 0.5, 1.2], [-4.4, -0.8, 0.7, 0.8], [-6, 0, 0.9, 0.4]], [[-0.6, -2.2, 0.4, 0.5], [1.6, -3, 0.6, 0.6], [4, -5, 0.8, 0.3]]]},
    # A small round cloud around HD 198793, densest just above it. It follows the plates; all depths are estimated.
    "ced-184": {"field": 30, "center": [0.8, 0.2], "half": 8, "seed": 96, "ragged": 0.34, "bare": 0.1, "threads": 0, "back": 1, "raise": 9, "detail": 110, "contrast": 2, "fine": 2.2, "plain": True, "flat": 0.8, "veil": 0.12, "round": 6.6, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.5, 0.88, 1.52]], "stars": [], "scattered": [[0, 0, 2.4, -0.4]], "reach": 2.2, "shade": 2, "thin": 0.6, "streaks": [0.55, 0.83, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[0.6, 0.2, 0.3, 4.2, 0, 1]], "clouds": [[[0.4, 1.8, 0.3, 0.6], [1.5, 0.2, 0.3, 0.8], [1.2, -1.8, 0.4, 0.6]]]},
    # Dust around the young star BD+61 154 with a tail below it and a curl beside it. It follows the plates; all depths are estimated.
    "vdb-4": {"field": 24, "center": [-1.2, 0.4], "half": 9, "seed": 31, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 7.3, "top": 99.99,
              "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -0.5]], "reach": 2.4, "shade": 2, "thin": 0.8, "streaks": [0.95, 0.3, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
              "bubbles": [[-0.6, 0.4, 0.3, 3.6, 0, 0.8]], "clouds": [[[3.4, 1, 0.3, 0.7], [1.2, 0.8, 0.3, 1], [-1.4, 0.7, 0.4, 0.9], [-3.4, 0.9, 0.5, 0.7], [-6.2, 0.4, 0.7, 0.6]], [[1.1, 1.8, 0.3, 0.45], [0.9, 3.4, 0.5, 0.45], [-0.2, 4.6, 0.6, 0.4]]]},
    # A small faint cloud below RZ Cassiopeiae, which stands outside it (van den Bergh 1966). It follows the plates without the glare of the star; all depths are estimated.
    "vdb-7": {"field": 20, "center": [-0.2, 0.5], "half": 5.6, "seed": 42, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 4.6, "top": 99.99,
              "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[2.8, 0, 2.5, -0.5]], "reach": 2.8, "shade": 2, "thin": 0.8, "streaks": [0.3, 0.95, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
              "bubbles": [[-0.3, 0.4, 0.3, 2.2, 0, 0.5]], "clouds": [[[0.8, 2.8, 0.4, 0.45], [0.2, 0.8, 0.4, 0.8], [-0.6, -0.8, 0.5, 0.6]]]},
    # Dust combed into streaks below SU Cassiopeiae, which stands outside it (van den Bergh 1966). It follows the plates and the WISE map; all depths are estimated.
    "vdb-9": {"field": 30, "center": [-1.6, 0.7], "half": 9, "seed": 57, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 7.4, "top": 99.99,
              "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.5, -0.7]], "reach": 3, "shade": 2, "thin": 0.8, "streaks": [0.4, 0.92, 0.28], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
              "bubbles": [[-2, 0.4, 0.3, 4, 0, 0.9]], "clouds": [[[-0.4, 4.6, 0.4, 0.5], [-1.6, 2.6, 0.4, 0.7], [-2.8, 0, 0.5, 0.7], [-3.8, -2.4, 0.6, 0.5]], [[-3.6, 4.2, 0.6, 0.5], [-5, 1.4, 0.7, 0.8], [-5.6, -1.6, 0.8, 0.7]]]},
    # A fan of dust above V496 Persei and torn arcs below it. It follows the plates and the WISE map; all depths are estimated.
    "vdb-18": {"field": 40, "center": [-1.6, 0.4], "half": 17, "seed": 61, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 13.8, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -1]], "reach": 6.5, "shade": 2, "thin": 0.8, "streaks": [0.75, 0.66, 0.35], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
               "bubbles": [[0.6, 0, 0.3, 6, 0, 1.2]], "clouds": [[[6.4, 4.4, 0.6, 0.7], [4, 1.8, 0.6, 1.2], [0.6, 0.2, 0.6, 1.5]], [[5.6, -1.8, 0.6, 0.8], [2.6, -4, 0.8, 0.8], [-0.4, -6, 1, 0.6]], [[-3.6, 7.6, 1, 0.8], [-5.4, 4.4, 1, 1.2], [-7, 0.6, 1, 1]], [[-1.4, -8.6, 1.2, 0.9], [-5, -8.8, 1.4, 1.4], [-9, -7, 1.4, 1.1]]]},
    # A straight streak of dust past HD 26514, which stands outside it (van den Bergh 1966), in its nearly white light. It follows the plates without the glare of the star; all depths are estimated.
    "vdb-25": {"field": 30, "center": [0, -0.6], "half": 9.2, "seed": 73, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 7.5, "top": 99.99,
               "colors": [[0.94, 0.93, 1.02], [1.24, 1.14, 1.04]], "stars": [], "scattered": [[0, 0, 2.5, -0.6]], "reach": 3.2, "shade": 2, "thin": 0.8, "streaks": [0.69, 0.73, 0.28], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
               "bubbles": [[0, -0.6, 0.3, 3.4, 0, 0.6]], "clouds": [[[5, 3.8, 0.4, 0.5], [2.4, 1.6, 0.4, 0.8], [0, -0.8, 0.4, 0.9], [-2.4, -3.2, 0.5, 0.9], [-4.6, -5.6, 0.6, 0.5]], [[2.4, -1.4, 0.6, 0.5], [4.4, -1.8, 0.8, 0.5]]]},
    # Dust combed past HD 146834, in its yellowish light. It follows the plates without the glare of the star, and the WISE map; all depths are estimated.
    "vdb-101": {"field": 36, "center": [-0.6, 0.6], "half": 11.2, "seed": 83, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 9.2, "top": 99.99,
                "colors": [[1.03, 0.84, 0.66], [1.32, 1.07, 0.8]], "stars": [], "scattered": [[0, 0, 2.7, -0.6]], "reach": 4, "shade": 2, "thin": 0.8, "streaks": [0.5, -0.87, 0.3], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[-0.6, 0.8, 0.3, 4.8, 0, 0.9]], "clouds": [[[-5, 6.4, 0.5, 0.7], [-3, 3.8, 0.5, 1.2], [-1, 1, 0.4, 1], [0.8, -1.8, 0.4, 0.9], [2.6, -5, 0.6, 0.7]], [[-4.6, 1.4, 0.7, 0.9], [-3.2, -2.4, 0.7, 0.8]]]},
    # Long streaks of dust past 24 Scorpii, which stands outside them (van den Bergh 1966), in its yellowish light. They follow the blue plates without the glare of the star, and the WISE map; all depths are estimated.
    "vdb-109": {"field": 90, "center": [2, 0.5], "half": 30, "seed": 97, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 24.5, "top": 99.99,
                "colors": [[0.98, 0.85, 0.7], [1.26, 1.07, 0.84]], "stars": [], "scattered": [[0, 0, 2.5, -1.8]], "reach": 10.5, "shade": 2, "thin": 0.8, "streaks": [0.3, -0.95, 0.25], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[1, 0, 0.8, 12, 0, 2.2]], "clouds": [[[3, 20, 1.2, 1.4], [5.6, 11, 1.2, 2.2], [8.4, 1, 1.2, 2.4], [12, -9, 1.4, 1.8]], [[-4, 15, 1.6, 1.6], [-1.6, 5, 1.4, 2.2], [2, -7, 1.4, 2.4], [5, -17, 1.6, 1.8]], [[-10, 6, 2, 2], [-8, -8, 2, 2.4]]]},
    # A torn cloud below Theta Aquilae, which stands outside it (van den Bergh 1966). It follows the WISE map; all depths are estimated.
    "vdb-129": {"field": 180, "center": [-30, 14], "half": 64, "seed": 103, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 52.5, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.6, -6]], "reach": 36, "shade": 2, "thin": 0.8, "streaks": [0.75, 0.66, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[-34, 16, 1.8, 20, 0, 4]], "clouds": [[[14, 47, 4, 3.5], [-12, 48, 4, 4.5], [-26, 32, 4, 8], [-42, 22, 4, 8], [-60, 14, 5, 5]], [[-14, -6, 3, 4], [-28, -6, 3, 7], [-42, -16, 4, 4.5]], [[24, -12, 3, 3], [4, -20, 3, 3], [-14, -22, 3, 3]]]},
    # Tattered dust around Omega1 Cygni. It follows the WISE map; all depths are estimated.
    "vdb-134": {"field": 60, "center": [0.5, 1], "half": 20, "seed": 113, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.4, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 16.4, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -1.4]], "reach": 6.5, "shade": 2, "thin": 0.8, "streaks": [0.6, -0.8, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[0, 0.6, 0.5, 8, 0, 1.6]], "clouds": [[[10, 4, 1.2, 1.8], [5, 1, 1, 2.2], [0, -1.6, 1, 1.8]], [[6, -7, 1.2, 1.8], [2, -9, 1.2, 1.4]], [[-3, 8, 1.4, 2], [-7, 5, 1.4, 2.4], [-10, -1.6, 1.5, 1.4]]]},
    # A cloud beside Omicron Andromedae with torn wisps that reach away from it. It follows the WISE map; all depths are estimated.
    "vdb-156": {"field": 280, "center": [20, 4], "half": 100, "seed": 121, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 82, "top": 99.99,
                "colors": [[0.62, 0.78, 1.16], [1.0, 1.06, 1.22]], "stars": [], "scattered": [[0, 0, 2.7, -7]], "reach": 36, "shade": 2, "thin": 0.8, "streaks": [0.9, -0.44, 0.42], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[10, 6, 2.4, 28, 0, 6]], "clouds": [[[-8, 8, 4, 7], [8, 6, 4, 12], [32, 20, 5, 10], [52, 40, 7, 8]], [[30, -6, 5, 7], [56, -14, 7, 9], [78, -20, 8, 6]], [[18, 46, 6, 6], [12, -34, 6, 5]]]},
    # A small cloud around HD 199714 with an arm to one side. It follows the plates and the WISE map; all depths are estimated.
    "vdb-138": {"field": 24, "center": [0.2, -0.8], "half": 7.2, "seed": 131, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 5.9, "top": 99.99,
                "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -0.4]], "reach": 2, "shade": 2, "thin": 0.8, "streaks": [0.2, -0.98, 0.35], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[0, -0.2, 0.3, 2.8, 0, 0.7]], "clouds": [[[0.6, 1.8, 0.3, 0.6], [0.2, -0.4, 0.3, 0.9], [0.4, -2.4, 0.4, 0.7], [0.3, -4.6, 0.5, 0.4]], [[1.4, -0.4, 0.4, 0.6], [3.4, -0.8, 0.6, 0.4]]]},
    # A patch of dust above HD 211073, which stands outside it (van den Bergh 1966), in its yellowish light. It follows the plates without the glare of the star; all depths are estimated.
    "vdb-151": {"field": 36, "center": [3.2, 0], "half": 7.8, "seed": 143, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 6.4, "top": 99.99,
                "colors": [[0.94, 0.93, 1.02], [1.24, 1.14, 1.04]], "stars": [], "scattered": [[0, 0, 2.5, -0.6]], "reach": 3.4, "shade": 2, "thin": 0.8, "streaks": [0.5, 0.87, 0.4], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
                "bubbles": [[3.6, 0, 0.3, 2.8, 0, 0.6]], "clouds": [[[4.8, 3, 0.4, 0.6], [4.2, 0.8, 0.4, 1.1], [3.2, -1.6, 0.4, 0.9], [1.6, -3.6, 0.5, 0.6]], [[6.6, 3.6, 0.7, 0.6], [7, -0.6, 0.8, 0.7]]]},
    # A soft cloud around HD 68982 with an arm above it. It follows the plates; all depths are estimated.
    "vdbh-7": {"field": 30, "center": [-0.5, 0], "half": 12, "seed": 151, "ragged": 0.26, "bare": 0.1, "threads": 0, "back": 1, "raise": 11, "detail": 120, "contrast": 2.1, "fine": 2.4, "plain": True, "flat": 0.8, "veil": 0.12, "round": 9.8, "top": 99.99,
               "colors": [[0.26, 0.6, 1.42], [0.66, 1.0, 1.5]], "stars": [], "scattered": [[0, 0, 2.7, -0.7]], "reach": 4, "shade": 2, "thin": 0.8, "streaks": [0.6, -0.8, 0.45], "fray": [0.7, 6], "opaque": 0.8, "torn": 0.6,
               "bubbles": [[-1, -0.4, 0.3, 5, 0, 1.2]], "clouds": [[[6.6, 5, 0.7, 0.8], [3.4, 3.4, 0.6, 1.1], [0.4, 1, 0.5, 1.3]], [[-0.6, -1.6, 0.5, 1.4], [-2.4, -3.4, 0.6, 1.2]], [[-2.4, 1.4, 0.6, 1.3], [-4.8, 2.8, 0.8, 1.1]]]},
    # Gas around Sigma Scorpii, whose light meets a dusty wall in the north: its lit edge and the dust before it follow the photograph and the WISE map.
    # The hollows and all depths are estimated.
    "sh-2-9": {"field": 150, "center": [-4, -8], "half": 70, "seed": 21, "ragged": 0.3, "threads": 0.6, "dull": 0.85, "back": 0.9, "raise": 5, "veil": 0.1, "thin": 0.6,
               "carved": True, "steps": 72, "contrast": 1.1, "detail": 40, "round": 56, "top": 99.99, "fray": [0.8, 5], "opaque": 0.5, "torn": 0.4,
               "colors": [[1.6, 0.8, 1.1], [2.1, 0.45, 0.62], [2.2, 0.34, 0.4]], "reflect": [2, 16, [0.42, 0.66, 1.1]],
               "bubbles": [[-14, -14, 13, 40, 55, 0], [-30, -32, 9, 26, 50, 0]],
               "wall": {"points": [[27, 40], [22, 22], [18, 6], [14, -8], [10, -20], [2, -34], [-10, -50]], "depth": 0, "deep": 26, "thick": 14, "reach": 9, "cloud": 2.6, "stream": 0.8},
               "clouds": [[[26, 24, 4, 4], [22, 8, 4, 5], [18, -8, 4, 5], [10, -24, 4, 4]], [[6, 6, 8, 4], [2, -6, 10, 5], [-8, -4, 9, 4]]],
               "stars": [[0, 0, None, 0.35, 0]]},
}


# The same nebulae in finer cells for the card's HD button, from the same settings. waves: cells along each side of the usual
# volume, whose random structure stays, so that it is the same cloud; finer waves join it. wisps: strength of small clumps that
# only these cells can hold. quality: of the picture of the light, where the faint outskirts would lose their colors.
HD = {
    "crab-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "orion-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "carina-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.6},
    "eagle-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45, "top": 99.9, "quality": 86},
    "lagoon-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "trifid-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "rosette-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "lobster-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "cone-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "sh-2-277": {"size": 384, "waves": 240, "steps": 256, "wisps": 0.5},
    "pacman-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "wizard-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "monkey-head-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "tadpole-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "running-chicken-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "seagull-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "cocoon-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "cave-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "ngc-3324": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "ngc-7822": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "ngc-3576": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "ngc-6188": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "ngc-1491": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "cta-1": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "dolphin-head-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "skull-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.35},
    "helix-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "heart-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "soul-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "omega-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.4},
    "north-america-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "sadr-region": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "cygnus-x": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "w28": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "rcw-103": {"size": 288, "waves": 144, "steps": 192, "wisps": 0.45},
    "tarantula-nebula": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.5},
    "g292-0p1-8": {"size": 384, "waves": SIZE, "steps": 256, "wisps": 0.45},
    "msh-15-52": {"size": 384, "waves": 240, "steps": 256, "wisps": 0.45},
}
# What touch devices take instead, within the 64 MB that src/nebula-volume.ts allows them.
TOUCH = {"size": 240, "steps": 160}


def smoothstep(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def focused(settings, direction):
    """From offsets along one direction (0 depth, 1 north, 2 west), in half widths, to cells across the volume (-1 to 1), and back."""
    if "focus" not in settings:
        return (lambda place: place), (lambda cell: cell)
    north, east, depth, size = settings["focus"]
    half = settings["half"]
    at = (depth - settings.get("depth", 0), north - settings["center"][0], settings["center"][1] - east)[direction] / half
    low, high = (np.arcsinh((end - at) * half / size) for end in (-1, 1))
    return (lambda place: 2 * (np.arcsinh((place - at) * half / size) - low) / (high - low) - 1,
            lambda cell: at + size / half * np.sinh(low + (cell + 1) / 2 * (high - low)))


def places(settings, direction):
    """Offsets of the cells along one direction, in half widths."""
    size = settings.get("size", SIZE)
    return focused(settings, direction)[1]((np.arange(size) + 0.5) / size * 2 - 1)


def regridded(image, rows, columns):
    """A picture's values between its cells, at fractional rows and columns."""
    for at in (rows, columns):
        at = np.clip(at, 0, len(image) - 1.001)
        cell = np.floor(at).astype(int)
        part = (at - cell)[:, None, None]
        image = (image[cell] * (1 - part) + image[cell + 1] * part).swapaxes(0, 1)
    return image


def even(image, settings):
    """A picture on the volume's cells, on evenly spaced ones instead."""
    if "focus" not in settings:
        return image
    size = len(image)
    axis = (np.arange(size) + 0.5) / size * 2 - 1
    return regridded(image, *((focused(settings, direction)[0](axis) + 1) / 2 * size - 0.5 for direction in (1, 2)))


def packed(image, settings):
    """A picture on evenly spaced cells, on the volume's."""
    return image if "focus" not in settings else regridded(image, *((places(settings, direction) + 1) / 2 * len(image) - 0.5 for direction in (1, 2)))


def widths(settings):
    """How deep each slice of the volume is, in half widths."""
    size = settings.get("size", SIZE)
    edges = focused(settings, 0)[1](np.arange(size + 1) / size * 2 - 1)
    return np.diff(edges).astype(np.float32)[:, None, None]


def simulate(settings):
    """Emission in red, green and blue, and dust, by depth, north and west, how both fade, and light of measured shape; optical depths are per half width."""
    n, half = settings.get("size", SIZE), settings["half"]
    random = np.random.default_rng(settings["seed"])
    finer = np.random.default_rng(settings["seed"] + 1)
    k = np.fft.fftfreq(n, 1 / n).astype(np.float32)
    last = np.fft.rfftfreq(n, 1 / n).astype(np.float32)
    wave = np.sqrt(k[:, None, None] ** 2 + k[None, :, None] ** 2 + last[None, None, :] ** 2)
    wave[0, 0, 0] = 1

    def field(slope, low=1.5, high=1e9):
        """Random structure with less and less power on smaller scales."""
        shape = wave ** (-slope / 2) * (wave >= low) * np.exp(-(wave / high) ** 2)
        usual = settings.get("waves", n)
        spectrum = np.fft.rfftn(random.normal(size=(usual,) * 3).astype(np.float32))
        if usual == n:
            grid = np.fft.irfftn(spectrum * shape, s=(n, n, n), axes=(0, 1, 2)).astype(np.float32)
            return grid / grid.std()
        # The usual volume's waves, and new ones where its cells were too wide for them.
        kept = np.r_[:usual // 2, 1 - usual // 2:0]
        if high > usual / 4:
            grown = np.fft.rfftn(finer.standard_normal((n, n, n), np.float32)) * (n / usual) ** 1.5
        else:
            grown = np.zeros(wave.shape, spectrum.dtype)
        inside = np.ix_(kept, kept, kept[:usual // 2])
        grown[inside] = spectrum[inside] * (n / usual) ** 3
        # As strong as in the usual volume, by the power of its waves. All but the first column stand for two.
        power = np.abs(grown[inside] * shape[inside]) ** 2
        return (np.fft.irfftn(grown * shape, s=(n, n, n), axes=(0, 1, 2)) * n ** 3 / np.sqrt(2 * power.sum() - power[..., 0].sum())).astype(np.float32)

    def sample(grid, *at):
        """The grid between its cells. It repeats at its edges."""
        shape = np.broadcast_shapes(*(np.shape(c) for c in at))
        if shape[0] > 32:
            # A few slices at a time, side by side, as the steps between take many times the memory of the result.
            result = np.empty(shape, np.float32)

            def fill(first):
                part = slice(first, first + 16)
                result[part] = sample(grid, *(c if len(c) == 1 else c[part] for c in at))
            with ThreadPoolExecutor(4) as pool:
                list(pool.map(fill, range(0, shape[0], 16)))
            return result
        cells = [np.floor(c).astype(np.int32) for c in at]
        parts = [c - cell for c, cell in zip(at, cells)]
        total = 0
        for corner in np.ndindex(2, 2, 2):
            weight = 1
            for bit, part in zip(corner, parts):
                weight = weight * (part if bit else 1 - part)
            total = total + weight * grid[tuple((cell + bit) % size for cell, bit, size in zip(cells, corner, grid.shape))]
        return total.astype(np.float32)

    index = np.arange(n, dtype=np.float32)

    def stirred(grid):
        """Moved along a smooth random flow, which draws clumps out into wisps."""
        for amount, high in ((n * 0.022, 8), (n * 0.012, 20)):
            flow = [field(3.4, 1.5, high) * amount for _ in range(3)]
            grid = sample(grid, index[:, None, None] + flow[0], index[None, :, None] + flow[1], index[None, None, :] + flow[2])
        return grid

    middle, inward = settings["center"], settings.get("depth", 0)
    # Depth, north and west of every cell.
    x, y, z = ((places(settings, i).astype(np.float32) * half).reshape([n if j == i else 1 for j in range(3)]) for i in range(3))

    def placed(grid, finer=1):
        """Evenly spaced structure at the volume's cells, or a finer copy that repeats."""
        return grid if "focus" not in settings else smooth(grid, *((part * finer / half + 1) * n / 2 - 0.5 for part in (x, y, z)), finer=finer)

    def smooth(grid, *at, finer=1):
        """The grid between its cells, without structure finer than the volume's cells where those are wide."""
        if "focus" not in settings:
            return sample(grid, *at)
        soft = np.fft.irfftn(np.fft.rfftn(grid) * np.exp(-(wave / (n / (12.5 if "wisps" in settings else 10))) ** 2), s=grid.shape, axes=(0, 1, 2)).astype(np.float32)
        cell = np.maximum(np.maximum(np.gradient(x, axis=0), np.gradient(y, axis=1)), np.gradient(z, axis=2)) * n / 2 / half
        share = smoothstep(0.9, 2.2, cell * finer)
        return (sample(grid, *at) * (1 - share) + sample(soft, *at) * share).astype(np.float32)

    fine = settings.get("fine", 1)
    turbulence = stirred(field(3.55, 2.5 * fine))
    if "wisps" in settings:
        # Random numbers of their own leave the rest of the cloud as it is.
        usual, random = random, np.random.default_rng(settings["seed"] + 2)
        turbulence = turbulence + settings["wisps"] * stirred(field(2.7, 18))
        if "focus" in settings:
            # For the packed cells and the skin of the pillars.
            packed_wisps, etching = (stirred(field(2.7, 18)) for _ in range(2))
        random = usual
    broad = placed(field(3.6, fine, 4 * fine))

    def local(north, east, depth=0):
        """Offsets from a place, whose depth counts from the catalogued position."""
        return x - (depth - inward), y - (north - middle[0]), z + (east - middle[1])

    def swept(grid):
        """Structure drawn out away from the main star, and finer near it."""
        north, east, _, _, *depth = settings["stars"][0]
        a, b, c = local(north, east, *depth)
        squeeze = (np.maximum(np.sqrt(a * a + b * b + c * c), 1) / half) ** (settings["swept"] - 1)
        return smooth(grid, *((part * squeeze / half + 1) * n / 2 - 0.5 for part in (a, b, c)))

    if "rays" in settings:
        # Sparse threads that point straight at the star: structure between two wave numbers only.
        turbulence = swept(field(0, *settings["rays"]))
    elif "swept" in settings:
        turbulence = swept(turbulence)
    else:
        turbulence = placed(turbulence)
    if "focus" in settings:
        # The packed cells hold finer wisps.
        turbulence = turbulence + 0.4 * placed(stirred(field(3.4, 3)), 3.3)
        if "wisps" in settings:
            turbulence = turbulence + 0.3 * placed(packed_wisps, 3.3)
    if "calm" in settings:
        # Thin hot gas around the star is smooth, and so is the faint outermost gas.
        a, b, c = local(*settings["stars"][0][:2])
        inner, outer, rest = settings["calm"]
        away = np.sqrt(a * a + b * b + c * c)
        turbulence = turbulence * (rest + (1 - rest) * smoothstep(0.55 * inner, inner, away) * (1 - smoothstep(outer, 1.3 * outer, away)))
    if "streaks" in settings:
        # Drawn out along one direction, as in dust combed by a magnetic field.
        north, east, share = settings["streaks"]
        along = (y * north - z * east) * (share - 1)
        turbulence = sample(turbulence, *((part / half + 1) * n / 2 - 0.5 for part in np.broadcast_arrays(x, y + along * north, z - along * east)))
    if "cage" in settings:
        cage, (flux, *offsets) = settings["cage"], settings["points"]
        at = [(offset / half + 1) * n / 2 - 0.5 for offset in (offsets[0] - inward, offsets[1] - middle[0], middle[1] - offsets[2])]
        # Rare extreme fluxes are what stars left behind.
        flux = np.minimum(flux, np.percentile(flux, 99)) / np.median(flux)
        met = np.zeros((n, n, n), np.float32)
        corners = [np.floor(place).astype(int) for place in at]
        for corner in np.ndindex(2, 2, 2):
            cells = [cell + bit for cell, bit in zip(corners, corner)]
            share = np.prod([place - cell if bit else 1 - place + cell for place, cell, bit in zip(at, corners, corner)], axis=0)
            np.add.at(met, tuple(cells), (flux * share).astype(np.float32))
        # As dense for any size of the cells.
        spectrum = np.fft.rfftn(met) * (n / SIZE) ** 3
        spread = lambda sigma: np.maximum(np.fft.irfftn(spectrum * np.exp(-2 * (np.pi * sigma / n * wave) ** 2), s=met.shape, axes=(0, 1, 2)), 0).astype(np.float32)
        measured, around, wide = spread(0.7), spread(n / 70), spread(n / 34)
        # The map's points lie apart in faint filaments. Smoothed along each filament, they join into threads instead of beads.
        slopes = np.gradient(spread(n / 200))
        tensor = {(i, j): np.fft.irfftn(np.fft.rfftn(slopes[i] * slopes[j]) * np.exp(-2 * (np.pi / 130 * wave) ** 2), s=met.shape, axes=(0, 1, 2)) for i in range(3) for j in range(i, 3)}
        held = np.nonzero(around > 0.01 * around.max())
        # In blocks, which sample() shares out between threads. The last repeats a few cells.
        held = [np.resize(cells, (-(-len(cells) // 65536), 65536)) for cells in held]
        tensor = {pair: part[tuple(held)] for pair, part in tensor.items()}
        # Along a filament the light changes least: the direction that is left after the others have worn off.
        trace, run = tensor[0, 0] + tensor[1, 1] + tensor[2, 2] + 1e-20, [np.full(held[0].shape, value, np.float32) for value in (0.61, 0.53, 0.59)]
        for _ in range(16):
            run = [run[i] - sum(tensor[min(i, j), max(i, j)] * run[j] for j in range(3)) / trace for i in range(3)]
            length = np.sqrt(sum(part * part for part in run)) + 1e-20
            run = [part / length for part in run]
        joined, steps = 0, np.arange(-2.5, 2.6) * n / 100 * cage["join"] / 2.5
        weights = np.exp(-(steps / steps[-1]) ** 2 * 1.5)
        for step, weight in zip(steps, weights / weights.sum()):
            joined = joined + weight * sample(measured, *(np.clip(cell + step * part, 0, n - 1.001).astype(np.float32) for cell, part in zip(held, run)))
        measured = np.zeros_like(measured)
        # Without the haze between them the threads are thinner.
        measured[tuple(held)] = np.maximum(joined - cage["thin"] * around[tuple(held)], 0)
        # A web of finer threads than the map resolves, as dense as the map's filaments, joins them.
        usual = np.percentile(around, 99)
        web = 0
        for low, high, width in ((4, 22, 0.16), (9, 50, 0.2)):
            first, second = (stirred(field(3.7, low, high)) for _ in range(2))
            web = web + np.exp(-(first ** 2 + second ** 2) / width ** 2) + 0.12 * np.exp(-(first / (0.6 * width)) ** 2)
        # Lone points at the rim would be blobs.
        measured = measured * around / (around + 0.25 * usual)
        filament = (cage["flux"] * measured + cage["threads"] * usual * (spread(n / 50) / usual) ** 0.7 * web) * np.exp(cage["clumps"] * turbulence)
        # The cage's reach in every direction bounds the glow.
        away = np.sqrt(x * x + y * y + z * z)
        reach = sum(offset ** 2 for offset in offsets) ** 0.5
        polar = 24
        way = lambda a, b, c, far: (np.arccos(np.clip(a / np.maximum(far, 1e-6), -1, 1)) / np.pi * polar - 0.5, np.arctan2(c, b) % (2 * np.pi) / np.pi * polar - 0.5)
        rows, columns = np.mgrid[:polar, :2 * polar]
        lean, turn = (rows + 0.5) / polar * np.pi, (columns + 0.5) / polar * np.pi
        directions = np.stack([np.cos(lean), np.sin(lean) * np.cos(turn), np.sin(lean) * np.sin(turn)], axis=-1).reshape(-1, 3)
        toward = np.stack([offsets[0], offsets[1], -offsets[2]]) / reach
        shape = np.empty(len(directions))
        order = np.argsort(reach)
        for i, direction in enumerate(directions):
            weight = np.cumsum((flux * np.exp((direction @ toward - 1) / 0.05))[order])
            shape[i] = reach[order][np.searchsorted(weight, 0.62 * weight[-1])]
        lean, turn = way(x, np.broadcast_to(y, away.shape), np.broadcast_to(z, away.shape), away)
        bound = sample(shape.reshape(polar, 2 * polar, 1).astype(np.float32), np.clip(lean, 0, polar - 1.001), turn, np.zeros((1, 1, 1), np.float32))
        inside = away / bound * (1 + 0.1 * np.tanh(broad) + 0.05 * turbulence)
        body = (1 - smoothstep(0.55, 1.25, inside)) * (0.25 + np.exp(-(inside / 0.6) ** 2)) * np.exp(0.35 * turbulence + 0.3 * broad)
        blue, gold, red, teal = (np.array(color, np.float32) for color in settings["colors"])
        warm = smoothstep(-1.6, 1.6, field(3.4, 2, 30) + 1.2 * (away / bound - 1))[..., None]
        sheath = np.maximum(wide - 0.4 * around, 0) * smoothstep(0.5, 1.1, inside) * np.exp(0.8 * turbulence)
        kept = filament[..., None] * (gold * (1 - warm) + red * warm) + (cage["sheath"] * sheath)[..., None] * teal
        fade = 1 - smoothstep(0.9, 1.0, away / half)
        return (body[..., None] * blue).astype(np.float32), (settings["thin"] * filament * fade).astype(np.float32), fade, kept.astype(np.float32)
    if "shocks" in settings:
        hydrogen, oxygen = 0, 0
        for scale, deep in settings["layers"]:
            gap = np.inf
            for north, east, depth, radius in settings["shocks"]:
                gap = np.minimum(gap, np.sqrt(sum(part * part for part in local(north, east, depth))) - scale * radius)
            level = (gap + settings["shocks"][0][3] * (deep * stirred(field(4.2, 4 * fine, 40)) + 0.05 * field(3.6, 1.5, 6))).astype(np.float32)
            # Cells to the sheet, so that it is equally thin however it is crumpled.
            away = level / np.maximum(np.sqrt(sum(part ** 2 for part in np.gradient(level))), 0.45 * 2 * half / n)
            patches = field(3.2, 2, 10)
            bright = np.exp(0.7 * turbulence)
            thin = settings.get("sheet", 0.95)
            hydrogen = hydrogen + smoothstep(-0.5, 1.0, patches) * bright * np.exp(-(away / thin) ** 2)
            # Oxygen glows just behind the shock, before the gas has cooled enough for hydrogen.
            oxygen = oxygen + smoothstep(-0.7, 0.8, -0.6 * patches + 0.7 * field(3.2, 2, 10)) * bright * np.exp(-((away - 2 * thin) / thin) ** 2)
        edge = 1 - smoothstep(0.88, 1.0, np.sqrt(x * x + y * y + z * z) / half)
        light = sum(line[..., None] * np.array(color, np.float32) for line, color in zip((oxygen, hydrogen), settings["colors"]))
        dust = settings["thin"] * hydrogen
        if "struck" in settings:
            # A cold cloud that the blast wave has run into, in lumps along a line and frayed by the same turbulence.
            opaque, *lumps = settings["struck"]
            nearest = np.min([np.sqrt(sum(part * part for part in local(*lump[:3]))) / lump[3] for lump in lumps], axis=0)
            dust = dust + opaque * (1 - smoothstep(0.4, 1.3, nearest * (1 + 0.35 * np.tanh(stirred(field(3.2, 3, 40)))))) * np.exp(0.6 * turbulence)
        return light.astype(np.float32), (dust * edge).astype(np.float32), edge, 0
    shell, hollow, outline, firm = 0, 1, 0, 0
    veil = settings.get("veil", 0.02)
    for north, east, inner, outer, opening, *depth in settings["bubbles"]:
        a, b, c = local(north, east, *depth)
        a = (a + settings.get("warp", 0) * broad) / settings.get("flat", 1)
        distance = np.sqrt(a * a + b * b + c * c)
        # No two directions reach equally far.
        uneven = settings["ragged"] * np.tanh(broad / 1.3) * 1.3 + 0.05 * turbulence
        if inner < 8:
            uneven = uneven * 2.2 + 0.12 * turbulence
        ragged = distance * (1 + uneven)
        wall = smoothstep(0.85 * inner, 1.15 * inner, ragged)
        # Outside, the gas frays into wisps.
        frayed = ragged * (1 + 0.09 * turbulence)
        body = 1 - smoothstep(0.55 * outer + 0.45 * inner, 1.2 * outer, frayed)
        if opening:
            # A ragged mouth toward the Sun; the back stays closed and is what one sees through it.
            angle = np.degrees(np.arctan2(np.sqrt(b * b + c * c), -a)) * (1 + 0.16 * broad + 0.05 * turbulence)
            wall = wall * (veil + (1 - veil) * smoothstep(0.7 * opening, 1.15 * opening, angle)) * (1 - (1 - settings["back"]) * smoothstep(100, 150, angle))
        shell = np.maximum(shell, wall * body)
        # Cold threads need gas around them. Alone in the outskirts they would be bright squiggles.
        firm = np.maximum(firm, smoothstep(0.2, 0.8, wall) * (1 - smoothstep(0.62 * outer + 0.3 * inner, 0.92 * outer + 0.08 * inner, ragged)))
        hollow = hollow * (0.02 + 0.98 * np.maximum(wall, 1 - smoothstep(0.9, 1.0, body) * (ragged < 1.15 * inner)))
        outline = np.maximum(outline, 1 - smoothstep(0.95 * outer, 1.45 * outer, frayed))
    def leaning(tilt, turned, *place):
        """Offsets along an axis through the first star or a place, which leans from the line of sight toward one side, and away from it."""
        lean, side = np.radians(tilt), np.radians(turned)
        a, b, c = local(*(place or settings["stars"][0][:2]))
        if "oval" in settings:
            stretch, toward = settings["oval"][0], np.radians(settings["oval"][1])
            longer = (b * np.cos(toward) - c * np.sin(toward)) * (1 / stretch - 1)
            b, c = b + longer * np.cos(toward), c - longer * np.sin(toward)
        up = a * np.cos(lean) + b * np.sin(lean) * np.cos(side) - c * np.sin(lean) * np.sin(side)
        return up, np.sqrt(np.maximum(a * a + b * b + c * c - up * up, 0)) * (1 + settings["ragged"] * np.tanh(broad / 1.3) + settings.get("rough", 0.05) * turbulence)

    for polar, equatorial, thickness, tilt, turned, weight, *place in settings.get("husks", []):
        up, outward = leaning(tilt, turned, *place)
        husk = np.sqrt((up / polar) ** 2 + (outward / equatorial) ** 2) * (1 + 0.012 * turbulence)
        shell = np.maximum(shell, weight * np.exp(-((husk - 1) / thickness) ** 2))
        outline = np.maximum(outline, 1 - smoothstep(1, 1 + 3 * thickness, husk))
    for polar, equatorial, narrow, last, thickness, tilt, turned, weight, *place in settings.get("lobes", []):
        up, outward = leaning(tilt, turned, *place)
        away, latitude = np.hypot(up, outward), np.arctan2(np.abs(up), outward)
        reach = equatorial + (polar - equatorial) * np.sin(latitude) ** narrow
        slope = (polar - equatorial) * narrow * np.sin(latitude) ** (narrow - 1) * np.cos(latitude)
        if "profile" in settings:
            known, share = np.array(settings["profile"]).T
            reach = polar * np.interp(np.degrees(latitude), known, share)
            slope = polar * np.interp(np.degrees(latitude), known, np.gradient(share, np.radians(known)))
        slope = slope / np.maximum(away, 0.02 * polar)
        gap = (away * (1 + 0.02 * turbulence) - reach) / np.sqrt(1 + slope ** 2)
        if last < 0:
            gap = np.where(up < 0, 9 * polar, gap)
        end = 1 - smoothstep(abs(last) - 4, abs(last) + 4, np.degrees(latitude) * (1 + 0.05 * turbulence))
        # The wind has swept them empty.
        shell = np.maximum(shell * (0.06 + 0.94 * smoothstep(-thickness, 0, gap)), weight * end * np.exp(-(gap / thickness) ** 2))
        outline = np.maximum(outline, end * (1 - smoothstep(0, 3 * thickness, gap)))
    for radius, width, height, tilt, turned, weight, *more in settings.get("rings", []):
        # A thick ring, or a filled disk for radius 0, around the first star or a place.
        up, outward = leaning(tilt, turned, *more[1:])
        if more and more[0]:
            height = height * (0.25 + 0.75 * (outward / radius) ** more[0])
        ring = weight * np.exp(-((outward - radius) / width) ** 2 - np.abs(up * (1 + 0.12 * turbulence) / height) ** 3)
        shell = np.maximum(shell, ring)
        outline = np.maximum(outline, np.minimum(1, 6 * ring))
    if "echo" in settings:
        # The dust that a flash lights at one moment: the way from the star and on to us is equally much longer everywhere, a paraboloid open toward us.
        delay, thickness, weight = settings["echo"]
        a, b, c = local(*settings["stars"][0][:2])
        away = np.sqrt(a * a + b * b + c * c)
        gap = (away + a - delay * (1 + 0.02 * turbulence)) / np.sqrt(np.maximum(2 * (1 + a / np.maximum(away, 1e-3)), 0.02))
        lit = weight * np.exp(-(gap / thickness) ** 2)
        shell, outline = np.maximum(shell, lit), np.maximum(outline, np.minimum(1, 3 * lit))
    if "spiral" in settings:
        # Dust forms on the cone where two winds meet and flies straight out while the stars turn: at each distance it lies at one angle from where the cone pointed.
        step, last, start, opening, wide, tilt, turned = settings["spiral"]
        a, b, c = local(*settings["stars"][0][:2])
        lean = np.radians(tilt)
        b, a = b * np.cos(lean) + a * np.sin(lean), a * np.cos(lean) - b * np.sin(lean)
        away = np.maximum(np.sqrt(a * a + b * b + c * c), 1e-6)
        pointed = np.radians(turned) + 2 * np.pi * away / step
        apart = np.degrees(np.arccos(np.clip((b * np.cos(pointed) - c * np.sin(pointed)) / away, -1, 1))) * (1 + 0.05 * turbulence)
        lit = np.exp(-((apart - opening) / wide) ** 2) + 0.12 * smoothstep(opening, 0.8 * opening, apart)
        lit = lit * smoothstep(0.7 * start, 1.3 * start, away) * smoothstep(1.06 * last, 0.88 * last, away * (1 + 0.04 * turbulence))
        shell, outline = np.maximum(shell, lit), np.maximum(outline, np.minimum(1, 3 * lit))
    shell = shell * hollow
    streaming = 0
    if "wall" in settings:
        wall = settings["wall"]
        points = np.array(wall["points"], np.float32)
        ends = points[-1] - points[0]
        ends = ends / np.hypot(*ends)
        # Along the edge, and across it toward the star.
        side = np.array([-ends[1], ends[0]]) * np.sign(np.dot([-ends[1], ends[0]], np.subtract(settings["stars"][0][:2], points[0])))
        a, b, c = local(0, 0, wall["depth"])
        along, across = b * ends[0] - c * ends[1], b * side[0] - c * side[1]
        crest = np.interp(along, points @ ends, points @ side).astype(np.float32)
        # The cloud is rounded in depth, so its edge is brightest where one looks along it.
        gap = across - crest + 0.35 * wall["deep"] * (a / wall["deep"]) ** 2 + settings["ragged"] * wall["thick"] * (0.55 * np.tanh(broad) * np.minimum(1, np.abs(a) / 6) + 0.16 * turbulence)
        extent, begun = np.exp(-(a / wall["deep"] * (1 + 0.3 * np.tanh(broad))) ** 4), along - (points @ ends)[0]
        # It thins out toward its last point instead of ending in a bright tip.
        extent = extent * smoothstep(0, 24, (points @ ends)[-1] - along + 5 * np.tanh(broad))
        behind = extent * smoothstep(-8, 4, begun) * smoothstep(0.8, -0.8, gap) * np.exp(np.minimum(gap, 0) / wall["thick"])
        streaming = wall["stream"] * extent * smoothstep(-30, 4, begun) * smoothstep(-0.8, 0.8, gap) * np.exp(-np.maximum(gap, 0) / wall["reach"])
        shell = np.maximum(shell, wall["cloud"] * behind)
        outline = np.maximum(outline, np.minimum(1, 3 * (behind + streaming)))
    if settings.get("carved"):
        firm = firm * hollow ** 4 * smoothstep(0.3, 0.75, shell)
    density = (np.exp(settings.get("contrast", 1.1) * turbulence - 0.6) + 0.22 * np.exp(0.35 * broad)) * shell + 0.012 * np.exp(1.2 * turbulence) * outline
    if "wall" in settings:
        # Gas leaves the edge in streams that point at the star.
        north, east, _, _, *depth = settings["stars"][0]
        a, b, c = local(north, east, *depth)
        far = np.sqrt(a * a + b * b + c * c)
        streams = sample(turbulence, *((part / far * (0.75 + 0.25 * far / half) + 1) * n / 2 - 0.5 for part in (a, b, c)))
        density = density + streaming * np.exp(0.55 * streams + 0.3 * turbulence)
    # Cold dense threads, where two folded fields both pass zero, broken up into beads: the dark lanes, trunks and globules.
    first, second = (placed(stirred(field(3.8, 2.5 * fine, 14 * fine))) for _ in range(2))
    beads = smoothstep(-0.7, 0.9, placed(field(3.0, 6)))
    cold = np.exp(-(first ** 2 + second ** 2) / 0.17 ** 2) * beads * firm * settings["threads"]
    sheets = np.exp(-(first / 0.09) ** 2) * smoothstep(0.2, 1.6, broad + 0.6 * turbulence) * firm * settings["threads"]
    # Cold clouds of known place, frayed by the same turbulence.
    if "clouds" in settings:
        amount, longest = settings.get("fray", (1, 3))
        opaque = settings.get("opaque", 1)
        frays = [placed(field(3.2, longest, 40)) * 0.036 * amount * half for _ in range(3)]
        shreds = placed(stirred(field(2.9, 10, 70))) if "torn" in settings else None
        walls = 0
        for number, cloud in enumerate(settings["clouds"]):
            firmly = number < settings.get("firm", 0)
            nearest = np.inf
            for start, end in zip(cloud, cloud[1:]):
                offset = [part + (0.12 if firmly else 1) * fray for part, fray in zip(local(*start[:3]), frays)]
                # Depth, north and west from the segment's start to its end.
                span = end[2] - start[2], end[0] - start[0], start[1] - end[1]
                share = np.clip(sum(o * s for o, s in zip(offset, span)) / sum(s * s for s in span), 0, 1)
                away = np.sqrt(sum((o - share * s) ** 2 for o, s in zip(offset, span)))
                nearest = np.minimum(nearest, away / (start[3] + (end[3] - start[3]) * share))
            if firmly:
                body = 1 - smoothstep(0.7, 1.15, nearest * (1 + 0.1 * np.tanh(turbulence)))
            elif shreds is None:
                body = 1 - smoothstep(0.35, 1.2, nearest * (1 + 0.4 * np.tanh(turbulence)))
            else:
                # A solid spine that frays into shreds.
                body = smoothstep(-0.3, 0.6, 1.1 - 1.4 * nearest + settings["torn"] * shreds)
            cold = cold + 0.5 * (opaque[number] if isinstance(opaque, list) else opaque) * body * np.exp(0.5 * turbulence)
            # The dust that reflects is softer than its cold spine.
            walls = np.maximum(walls, np.exp(-0.9 * (nearest * (1 + 0.25 * broad)) ** 2 + 0.9 * turbulence))
        if "reflect" in settings or "scattered" in settings:
            outline = np.maximum(outline, np.minimum(1, 2 * walls))
    if "bow" in settings:
        lead, curve, thickness, length, weight, north, east = settings["bow"]
        a, b, c = local(*settings["stars"][0][:2])
        ahead = (b * north - c * east) / np.hypot(north, east)
        across = np.maximum(a * a + b * b + c * c - ahead * ahead, 0)
        away = (ahead - lead + across / curve) / np.sqrt(1 + 4 * across / curve ** 2)
        density = density + weight * np.exp(-(away / thickness) ** 2 + 0.4 * turbulence) * smoothstep(-length, -0.4 * length, ahead)
    for start, end, inward_by, thickness, deep, weight in settings.get("sheets", []):
        a, b, c = local(*start, inward_by)
        span = end[0] - start[0], start[1] - end[1]
        share = (b * span[0] + c * span[1]) / (span[0] ** 2 + span[1] ** 2)
        away = np.hypot(b - np.clip(share, 0, 1) * span[0], c - np.clip(share, 0, 1) * span[1]) + thickness * (0.8 * broad + 0.15 * turbulence)
        # It fades toward its ends and with the gas around it.
        ends = smoothstep(-0.1, 0.35, share) * smoothstep(1.1, 0.65, share) * outline ** 2
        density = density + weight * ends * np.exp(-(away / thickness) ** 2 - (a / deep) ** 2 + 0.4 * turbulence)
    pillars = 0
    if "pillars" in settings:
        shifts = [placed(stirred(field(3.2, 4, 60)), 5) * 0.06 for _ in range(3)]
        grain = placed(stirred(field(2.7, 6, 60)), 5)
        if "wisps" in settings and "focus" in settings:
            grain = grain + 0.5 * placed(etching, 3.3)
        total, solid, girth = 1e-30, 0, 0
        for thick, *line in settings["pillars"]:
            nearest = np.inf
            for start, end in zip(line, line[1:]):
                offset = [part + shift for part, shift in zip(local(*start[:3]), shifts)]
                span = end[2] - start[2], end[0] - start[0], start[1] - end[1]
                share = np.clip(sum(o * s for o, s in zip(offset, span)) / sum(s * s for s in span), 0, 1)
                away = np.sqrt(sum((o - share * s) ** 2 for o, s in zip(offset, span)))
                nearest = np.minimum(nearest, away / (1.25 * (start[3] + (end[3] - start[3]) * share)))
            # Neighbors flow into each other instead of crossing like rods.
            weight = np.exp(-nearest / 0.16)
            total, solid, girth = total + weight, solid + weight * thick, girth + weight * line[len(line) // 2][3]
        level = -0.16 * np.log(total) + 0.32 * grain
        body = smoothstep(1.15, 0.8, level)
        pillars = solid / total * body * np.exp(0.6 * grain)
        steam = np.minimum(1, solid / total) * np.exp(-np.maximum(level - 1, 0) * girth / total / 0.035) * (1 - body)
    dense = density + 9 * cold + 2.6 * sheets + 9 * pillars

    if "scattered" in settings:
        # Dust that only reflects its stars: brighter where they are near, and bluer than they are.
        reach, near = settings["reach"], 0
        if "clouds" in settings:
            density = density + 1.6 * settings.get("opaque", 1) * walls
        for north, east, strength, *depth in settings["scattered"]:
            near = near + strength / (1 + sum(part * part for part in local(north, east, *depth)) / reach ** 2)
        if "shade" in settings:
            north, east, _, *depth = settings["scattered"][0]
            toward = [-part for part in local(north, east, *depth)]
            length = np.sqrt(sum(part * part for part in toward))
            met, before = 0, 0
            for cells in (1, 2.5, 5, 9, 14, 20, 28):
                step = np.minimum(cells, length / half * n / 2) / length
                met = met + (cells - before) * sample(density, *(np.clip(at + part * step, 0, n - 1.001).astype(np.float32) for at, part in
                                                                 zip((index[:, None, None], index[None, :, None], index[None, None, :]), toward)))
                before = cells
            near = near * (0.12 + 0.88 * np.exp(-settings["shade"] * met * 2 / n))
        blue, white = (np.array(color, np.float32) for color in settings["colors"])
        share = np.clip(near / 1.5, 0, 1)[..., None]
        light = (density * near)[..., None] * (blue * (1 - share) + white * share)
        edge = 1 - smoothstep(0.8, 1.0, np.sqrt(x * x + y * y + z * z) / half * (1 + 0.05 * np.tanh(turbulence)))
        return light.astype(np.float32), (0.8 * settings.get("thin", 1) * density * edge).astype(np.float32), np.broadcast_to(edge * (0.03 + 0.97 * outline), density.shape), 0

    # Light that the gas has used up on the way out from its stars in every direction.
    polar, around, outward = n, 2 * n, n // 2 + n // 4
    angle = (np.arange(polar) + 0.5) / polar * np.pi
    turn = (np.arange(around) + 0.5) / around * 2 * np.pi
    sin, cos = np.sin(angle).astype(np.float32), np.cos(angle).astype(np.float32)
    ionized, front, hot = 0, 0, 0
    for north, east, own, escape, *depth in settings["stars"]:
        a, b, c = local(north, east, *depth)
        distance = np.sqrt(a * a + b * b + c * c)
        far = 1.5 * half if own is None or len(own) > 1 else 3 * settings["bubbles"][own[0]][3]
        reach = (np.arange(outward) + 0.5) / outward * far
        used = np.empty((polar, around, outward), np.float32)
        to_cell = lambda v, direction: np.clip((focused(settings, direction)[0](v / half) + 1) / 2 * n - 0.5, 0, n - 1.001).astype(np.float32)
        for start in range(0, polar, 16):
            part = slice(start, start + 16)
            up = sin[part, None, None] * np.cos(turn)[None, :, None] * reach + (north - middle[0])
            west = sin[part, None, None] * np.sin(turn)[None, :, None] * reach - (east - middle[1])
            met = sample(dense, to_cell(np.broadcast_to(cos[part, None, None] * reach + (sum(depth) - inward), up.shape), 0), to_cell(up, 1), to_cell(west, 2))
            used[part] = np.cumsum(met * met * reach * reach, axis=2) * (reach[1] - reach[0])
        supply = np.percentile(used[:, :, -1], 100 * (1 - escape))
        theta = np.arccos(np.clip(a / np.maximum(distance, 1e-3), -1, 1))
        phi = np.arctan2(np.broadcast_to(c, distance.shape), np.broadcast_to(b, distance.shape)) % (2 * np.pi)
        spent = sample(used, np.clip(theta / np.pi * polar - 0.5, 0, polar - 1.001), phi / (2 * np.pi) * around - 0.5,
                       np.clip(distance / far * outward - 0.5, 0, outward - 1.001)) / supply
        near = 1 if own is None or len(own) > 1 else 1 - smoothstep(0.45 * far, far, distance * (1 + 0.3 * broad + 0.12 * turbulence))
        # Scattered light reaches into the shadows; without it they get edges as straight as a box.
        ionized = np.maximum(ionized, (1 - 0.88 * smoothstep(0.55, 2.0, spent)) * near)
        front = np.maximum(front, smoothstep(0.3, 0.95, spent) * near)
        size = settings.get("hot") or settings["bubbles"][own[0] if own else 0][2]
        hot = np.maximum(hot, np.exp(-spent * 2.2) * np.exp(-(distance / (1.45 * size)) ** 2) * near)
    # Dense clumps glow only on their skin.
    skin = np.minimum(dense if "dull" not in settings else density + (1 - settings["dull"]) * (dense - density), 3.2)
    glow = skin * skin * ionized / (1 + (dense / 5) ** 2)
    if "flare" in settings:
        # Gas close to the main star is denser and glows brighter.
        north, east, _, _, *depth = settings["stars"][0]
        strength, size = settings["flare"]
        glow = glow * (1 + strength / (1 + sum(part * part for part in local(north, east, *depth)) / size ** 2))
    lines = (2.4 * glow * hot, glow * (1 - hot) * (1 - 0.75 * front), glow * front + 0.04 * density)
    light = np.stack([sum(line * color[c] for line, color in zip(lines, settings.get("colors", (OXYGEN, HYDROGEN, SULFUR)))) for c in range(3)], axis=-1).astype(np.float32)
    if "pillars" in settings:
        # Light boils glowing gas off their skin.
        strength, color = settings["steam"]
        light += (strength * steam * ionized ** 2)[..., None] * np.array(color, np.float32)
    if "reflect" in settings:
        strength, reach, color = settings["reflect"]
        near = sum(part * part for part in local(*settings["stars"][0][:2])) / reach ** 2
        light += (strength * walls / (1 + near))[..., None] * np.array(color, np.float32)
    distance = np.sqrt(x * x + y * y + z * z)
    # Whatever comes near the volume's faces thins out unevenly.
    room = (x ** 6 + y ** 6 + z ** 6) ** (1 / 6) / half * (1 + 0.07 * np.tanh(broad) + 0.05 * turbulence)
    edge = 1 - smoothstep(0.72, 0.97, room)
    edge = edge * (1 - smoothstep(0.94, 1.0, np.maximum(np.maximum(np.abs(x), np.abs(y)), np.abs(z)) / half))
    if "round" in settings:
        # src/nebula-volume.ts looks into a sphere, which would cut gas in the corners. It also widens the gas with depth, from 4.3 radii away.
        widened = np.sqrt(x * x + (y * y + z * z) * (1 + (x + inward) / (4.3 * settings["round"])) ** 2)
        edge = edge * (1 - smoothstep(0.8, 1.02, widened / half * (1 + 0.05 * np.tanh(turbulence))))
    if "slab" in settings:
        edge = edge * (1 - smoothstep(0.7, 1, np.abs(x) / settings["slab"] * (1 + 0.07 * np.tanh(broad))))
    dust = (settings.get("thin", 1) * (density * (2.6 - 2.1 * ionized) + 42 * cold + 15 * sheets + settings.get("solid", 0) * pillars) * edge).astype(np.float32)
    fade = edge * (0.03 + 0.97 * outline)
    return light, dust, np.broadcast_to(fade, distance.shape), 0


def crop(path, settings):
    """The volume's part of a picture of the whole field, with rows toward north and columns toward west."""
    image = Image.open(path).convert("RGB")
    pixel = settings["field"] / image.width
    north, east = settings["center"]
    column, row, reach = image.width / 2 - east / pixel, image.height / 2 - north / pixel, settings["half"] / pixel
    box = tuple(round(value) for value in (column - reach, row - reach, column + reach, row + reach))
    return np.asarray(image.crop(box).resize((settings.get("size", SIZE),) * 2, Image.LANCZOS), np.float32)[::-1] / 255


def blur(image, sigma):
    shape = np.exp(-2 * (np.pi * sigma) ** 2 * (np.fft.fftfreq(len(image))[:, None] ** 2 + np.fft.fftfreq(len(image))[None] ** 2))
    return np.stack([np.fft.ifft2(np.fft.fft2(image[..., c]) * shape).real for c in range(image.shape[-1])], axis=-1)


def slices(volume):
    """Depth slices side by side, each with rows toward north and columns toward west."""
    size = len(volume)
    rows = size // COLUMNS
    tiles = volume.reshape(rows, COLUMNS, size, size, -1).transpose(0, 2, 1, 3, 4)
    return tiles.reshape(rows * size, COLUMNS * size, -1)


def measured_points(directory, name):
    """Flux, depth, north and longitude (arcmin) of the points of a 3D map, whose files scripts/author-nebulae.py names."""
    spec = importlib.util.spec_from_file_location("nebulae", Path(__file__).with_name("author-nebulae.py"))
    nebulae = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(nebulae)
    entry = next(entry for entry in json.loads(nebulae.ADDITIONS.read_text())["objects"] if entry["id"] == name)
    flux, *offsets = nebulae.measured_points(directory, entry)
    return flux, *(offset / nebulae.adopted_distance(entry)[0] * 10800 / np.pi for offset in offsets)


def catalogued(name, center):
    """The volume's center from the catalogued position, where the model still counts from an earlier one."""
    entry = next(entry for entry in json.loads((Path(__file__).resolve().parents[1] / "catalog-work/nebulae/additions.json").read_text())["objects"] if entry["id"] == name)
    if "model_origin_deg" not in entry:
        return center
    from astropy.coordinates import SkyCoord
    origin, position = (SkyCoord(*place, unit="deg").galactic for place in (entry["model_origin_deg"], (entry["ra_deg"], entry["dec_deg"])))
    east, north = origin.spherical_offsets_to(position)
    return round(center[0] - north.arcmin, 3), round(center[1] - east.arcmin, 3)


def steered(directory, name):
    """The simulated light and dust, with the broad light and color seen from the Sun scaled to the photograph's."""
    settings = NEBULAE[name]
    if "cage" in settings:
        settings = {**settings, "points": measured_points(directory, name)}
    light, dust, fade, kept = simulate(settings)
    size = settings.get("size", SIZE)
    if settings.get("measured"):
        # No photograph with free terms: its measured shape stands for itself.
        return light * fade[..., None], dust
    step = widths(settings)
    wanted = photographed(directory, name)
    if "cage" in settings:
        # Only the glow follows the photograph, by the blue light that the filaments hardly add to.
        wanted = settings["cage"]["glow"] * np.repeat(wanted[..., 2:], 3, axis=2)
    clear = np.exp(-np.cumsum(dust * step, axis=0)[..., None] * DUST_COLOR)
    gathered = lambda: even((light * clear * step[..., None]).sum(axis=0), settings)
    for sigma in (size / 14, size / 24, size / settings.get("detail", 24)):
        seen = gathered()
        if settings.get("plain"):
            wanted, seen = (np.repeat(image.max(axis=-1, keepdims=True), 3, axis=2) for image in (wanted, seen))
        ratio = (blur(wanted, sigma) + 0.01) / (blur(seen, sigma) + 0.01)
        # Gas is dimmed freely but hardly raised, or faint outskirts would light up into a disk as round as the photograph's fade.
        light *= packed(np.clip(ratio, 0.05, settings["raise"]), settings)[None].astype(np.float32)
    light = (light + kept) * fade[..., None]
    if "bare" in settings:
        # Loose dust beyond the glow would show as dark flecks against the Milky Way.
        dust = dust * packed(0.06 + 0.94 * smoothstep(settings["bare"] / 8, settings["bare"], blur(wanted.max(axis=-1, keepdims=True), size / 40)), settings)[None, ..., 0].astype(np.float32)
    seen = gathered()
    if (directory / f"{name}.invented.png").exists():
        settings["invented"] = reinvented(directory, name, seen, settings.get("hues", 40))
    print(name, "mean difference from the photograph", round(float(np.abs(np.exp(-seen) - np.exp(-wanted)).mean()), 4))
    return light, dust


def reinvented(directory, name, seen, hues=40):
    """What turns the gas's natural colors into the invented ones of the picture it follows, line of sight by line of sight."""
    wanted = photographed(directory, name, "invented")
    # As broad as the steering, or the picture itself would show on the gas.
    wanted, seen = (blur(image, len(seen) / hues) + 0.004 for image in (wanted, seen))
    return np.clip(wanted / seen, 0, 9).astype(np.float32)


def photographed(directory, name, kind="trace"):
    """Optical depth of the photograph's light."""
    return -np.log(1 - np.clip(crop(directory / f"{name}.{kind}.png", NEBULAE[name]), 0, 0.97))


def unpacked(path, size):
    """The cells of a picture of slices."""
    image = np.asarray(Image.open(path).convert("RGB"))
    return image.reshape(size // COLUMNS, size, COLUMNS, size, 3).transpose(0, 2, 1, 3, 4).reshape(size, size, size, 3)


def coarsened(volume, coarser):
    """Means of the square roots, as the GPU makes its coarser levels."""
    size = len(volume) // coarser
    return np.round(volume.reshape(size, coarser, size, coarser, size, coarser, 3).mean(axis=(1, 3, 5), dtype=np.float32)).astype(np.uint8)


def halve(path, cells):
    """Half as many cells along each side, about a sixth of the bytes, for small views and the first look at a selected nebula."""
    for kind, volume in cells.items():
        Image.fromarray(slices(coarsened(volume, 2))).save(path.with_suffix(f".half-{kind}.webp"), quality=QUALITY[kind], method=6)


def filled(cells, gas):
    """First and last cells that hold gas or dust, along depth, north and west."""
    size = gas["size"]
    seen = np.zeros((size,) * 3, bool)
    for kind, top, faintest in zip(("gas", "smoke"), (gas["light"], gas["dust"]), FAINTEST):
        seen |= top * (cells[kind].max(axis=-1) / 255) ** 2 * 2 / size > faintest
    box = []
    for axis in range(3):
        along = np.flatnonzero(seen.any(axis=tuple({0, 1, 2} - {axis})))
        # Two clear cells around it, on whole cells of the coarser levels.
        box.append([max(0, int(along[0]) - 2) // 4 * 4, min(size, -(-(int(along[-1]) + 3) // 4) * 4)])
    return box


def shine(cells, gas):
    """Mean optical depth of the brighter parts of the gas seen from the Sun, by which the map compares nebulae."""
    light, dust = (top * (cells[kind].astype(np.float32) / 255) ** 2 * 2 / len(cells[kind]) for kind, top in (("gas", gas["light"]), ("smoke", gas["dust"])))
    column = (light * np.exp(-np.cumsum(dust[..., 1:2], axis=0) * np.float32([0.62, 0.85, 1.15]))).sum(axis=0) @ np.float32([0.3, 0.5, 0.2])
    lit = np.sort(column[column > 0.05 * column.max()])
    return round(float(lit[-max(1, len(lit) // 4):].mean()), 3)


def pack():
    """Notes the box that holds each nebula's gas, halves its cells, and gathers all nebulae in one coarse volume."""
    paths = sorted(OUTPUT.glob("*.json"))
    rows = -(-len(paths) // FAR_COLUMNS)
    far = {kind: np.zeros((FAR_CELLS, rows * FAR_CELLS, FAR_COLUMNS * FAR_CELLS, 3), np.uint8) for kind in ("gas", "smoke")}
    far_warm = np.zeros((rows * FAR_CELLS, FAR_COLUMNS * FAR_CELLS, 3), np.uint8)

    def place(index, path):
        file = json.loads(path.read_text())
        gas = file["gas"]
        size, coarser = gas["size"], gas["size"] // FAR_CELLS
        cells = {kind: unpacked(path.with_suffix(f".{kind}.webp"), size) for kind in far}
        gas["box"] = filled(cells, gas)
        gas["shine"] = shine(cells, gas)
        path.write_text(json.dumps(file, ensure_ascii=False) + "\n")
        halve(path, cells)
        row, column = (FAR_CELLS * place for place in divmod(index, FAR_COLUMNS))
        tile = np.s_[row:row + FAR_CELLS, column:column + FAR_CELLS]
        for kind, volume in cells.items():
            far[kind][(slice(None), *tile)] = coarsened(volume, coarser)
        far_warm[tile] = np.asarray(Image.open(path.with_suffix(".warm.webp")).convert("RGB").resize((FAR_CELLS,) * 2, Image.BOX))
    # Each nebula fills its own tile. Reading pictures and numpy release the interpreter lock.
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(place, range(len(paths)), paths))
    FAR.mkdir(exist_ok=True)
    # Pictures keep color at half their size, too coarse for these cells, so each color is a gray picture of its own.
    for kind, volume in {**{color: far["gas"][..., [channel] * 3] for channel, color in enumerate(("red", "green", "blue"))}, "smoke": far["smoke"]}.items():
        depth, height, width, _ = volume.shape
        tiles = volume.reshape(-1, COLUMNS, height, width, 3).transpose(0, 2, 1, 3, 4).reshape(-1, COLUMNS * width, 3)
        Image.fromarray(tiles).save(FAR / f"{kind}.webp", quality=80, method=6)
    Image.fromarray(far_warm).save(FAR / "warm.webp", quality=85, method=6)
    (FAR / "far.json").write_text(json.dumps({"cells": FAR_CELLS, "columns": FAR_COLUMNS, "ids": [path.stem for path in paths]}) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path, nargs="?")
    parser.add_argument("--pack", action="store_true", help="Only pack the volumes that exist")
    parser.add_argument("--only", help="Comma-separated nebula ids")
    parser.add_argument("--hd", choices=("full", "touch"), help="Only write the finer volumes for the card's HD button, or their smaller version for touch devices")
    args = parser.parse_args()
    if not args.pack and not args.directory:
        parser.error("needs the image directory")
    for name in [] if args.pack else args.only.split(",") if args.only else HD if args.hd else NEBULAE:
        if args.hd:
            NEBULAE[name] = {**NEBULAE[name], **HD[name], **(TOUCH if args.hd == "touch" else {})}
        settings, output = NEBULAE[name], FINE if args.hd else OUTPUT
        output.mkdir(exist_ok=True)
        file = f"{name}-touch" if args.hd == "touch" else name
        light, dust = steered(args.directory, name)
        tops = [float(np.percentile(light.max(axis=-1), settings.get("top", 99.95))), float(np.percentile(dust, settings.get("densest", 99.95)))]
        # Square roots spend the pictures' levels on the faint gas.
        encode = lambda volume, top: np.round(255 * np.sqrt(np.clip(volume / top, 0, 1))).astype(np.uint8)
        Image.fromarray(slices(encode(light, tops[0]))).save(output / f"{file}.gas.webp", quality=settings.get("quality", QUALITY["gas"]), method=6)
        Image.fromarray(slices(encode(dust, tops[1]))[..., 0]).convert("RGB").save(output / f"{file}.smoke.webp", quality=QUALITY["smoke"], method=6)
        north, east = catalogued(name, settings["center"])
        gas = {"size": len(light), "half": settings["half"], "north": north, "east": east, **{key: settings[key] for key in ("depth", "steps", "focus") if key in settings}, "light": round(tops[0], 3), "dust": round(tops[1], 3)}
        if args.hd:
            # The app takes the picture of the warm dust from the usual volume.
            gas["box"] = filled({kind: unpacked(output / f"{file}.{kind}.webp", len(light)) for kind in ("gas", "smoke")}, gas)
            (output / f"{file}.json").write_text(json.dumps(gas) + "\n")
            continue
        # What scales the dust's glow to the measured warm dust, line of sight by line of sight.
        # Without a map the dust glows evenly.
        warm = np.full((len(light), len(light), 1), 0.25, np.float32) if settings.get("measured") else crop(args.directory / f"{name}.warm.png", settings)[..., :1] ** 2
        steer = np.clip(blur(warm, 1) / (blur(even((dust * widths(settings)).sum(axis=0)[..., None], settings), 1) + 0.05), 0, 4) / 4
        Image.fromarray(np.repeat(np.round(255 * np.sqrt(steer)).astype(np.uint8)[::-1], 3, axis=2)).save(OUTPUT / f"{name}.warm.webp", quality=85, method=6)
        if "invented" in settings:
            # The card loads it only for the invented colors. Square roots as for the cells.
            gas["invented"] = round(float(settings["invented"].max()), 2)
            small = np.asarray(Image.fromarray(np.round(255 * np.sqrt(settings["invented"] / gas["invented"])).astype(np.uint8)[::-1]).resize((INVENTED,) * 2, Image.BOX))
            Image.fromarray(small).save(OUTPUT / f"{name}.invented.webp", quality=80, method=6)
        path = OUTPUT / f"{name}.json"
        path.write_text(json.dumps({**json.loads(path.read_text()), "gas": gas}, ensure_ascii=False) + "\n")
    if not args.hd:
        pack()


if __name__ == "__main__":
    main()
