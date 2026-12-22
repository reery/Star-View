#!/usr/bin/env python3
"""Simulate the gas of a round nebula as one fixed volume that src/nebula-volume.ts looks into from any side.

    python3 scripts/author-nebula-gas.py <image directory> [--only id,id]

Turbulent gas fills the nebula's measured shell. Light from the central stars is used up along every direction by the gas it keeps
glowing, which leaves bright fronts on dense clumps and shadows behind them. Then the broad light and color seen from the Sun are scaled
to the photograph's. Its detail stays out: forced onto the gas, it looks like a flat picture that dissolves as soon as the view turns.
All threads and clumps are simulated, and look alike from every side. Run
scripts/author-nebula-traces.py first: it writes <id>.trace.png and <id>.warm.png into the image directory. Needs numpy and Pillow.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

OUTPUT = Path(__file__).resolve().parent.parent / "src/data/nebula-volumes"
SIZE = 192
# Slices of the depth lie side by side in the pictures.
COLUMNS = 12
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
# fewer for soft gas. thin: share of the usual dust. round: fades toward a sphere, for gas
# that fills the volume; the radius of the opening view in src/nebula-volume.ts. top: percentile of the strongest light kept, higher for a small bright core; densest: the same for the dust, for a few small dark clouds. streaks: a direction (north, longitude) along which structure is drawn out to a
# multiple of 1 / the third number. warp: how far layers bend in depth. calm: radii inside and outside
# which the gas is smoother, and how much of its structure remains there. rings: radius, width, height, tilt from the line of sight, side it leans to
# (degrees from north toward increasing longitude), density. scattered: stars whose light dust reflects (north, longitude, strength, depth), and
# its reach. detail: the finest light that follows the
# photograph, as a share of the volume. fine: size of the clumps, smaller for more,
# for bubbles that fill little of the volume. carved: whether hollows also clear the cold threads of the walls they cut into. stars: where the light comes from, the reach of its bubbles (None: everywhere), and the share of
# directions in which it breaks out of the gas. reflect: clouds that also reflect starlight: how strongly, the distance from the first star where
# that halves, and its color. bow: a shock around the moving first star: its lead, width of the arc, thickness, length, density, and the direction
# (north, longitude) the star moves in. husks: thin ellipsoidal shells around the first star: polar and equatorial radius, thickness, then tilt, side and
# density as for rings, whose seventh number makes them flare outward. hot: radius of the hottest gas, instead of the first cavity's.
# focus: a place (north, longitude, depth) around which the cells are packed more tightly, and the radius where they widen. pillars: eroded columns
# along lines of points like the clouds', each after how dense it is; solid: how much light they absorb; steam: how strongly the gas that light boils off
# them glows, and its color.
# plain: the photograph steers only how bright the gas is, which keeps its own colors.
# shocks: spheres (north, longitude, depth, radius) whose joined surface is a blast wave; layers: its crumpled sheets, each with a scale and how
# deep its ripples are; sheet: their thickness in cells. Threads appear where a sheet is seen edge on.
# size: cells along each side, where fine shapes need more. firm: how many of the first clouds keep their shape instead of fraying.
# wall: the edge of a cloud that a star outside lights, as points along it (north, longitude), its depth, how far it reaches in depth, how thick
# the cloud behind it is, how far gas streams off it toward the first star, and the density of the cloud and of that gas.
# shade: how strongly dust shades the dust behind it from the first star it reflects. sheets: thin glowing sheets seen edge on: two ends (north, longitude), depth, thickness, extent in depth, density.
NEBULAE = {
    # Radio observations give a shell from 17 to 46 arcmin (7 to 19 pc) with a hole toward us (Celnik 1985; Planck XXXIV).
    "rosette-nebula": {"field": 130, "center": [-1.2, -12.5], "half": 62, "seed": 7, "ragged": 0.2, "threads": 1.6, "back": 1,
                       "raise": 2.5,
                       "bubbles": [[-1.2, -12.5, 18, 42, 54]], "stars": [[-2.9, -11.4, None, 0.35]]},
    # The lower loop is a shell of 30 arcmin (19 pc) around a cavity, about 10 thick (Costa & Spangler 2018); the upper lobe is estimated.
    # The Fish Head, IC 1795, has stars of its own.
    "heart-nebula": {"field": 188, "center": [-9, -3], "half": 78, "seed": 11, "ragged": 0.13, "threads": 0.6, "back": 0.3, "raise": 6,
                     "bubbles": [[-28, 17, 30, 41, 62], [19, 9, 18, 31, 60], [20, -50, 4, 13, 45]],
                     "stars": [[0, 0, [0, 1], 0.4], [20, -51, [2], 0.3]]},
    # W5: the round eastern bubble around HD 18326 and the western one of two merged hollows around HD 17505. Little neutral gas surrounds
    # them, so they formed in a sheet or filament instead of a round cloud (Deharveng et al. 2012, A&A 546, A74). The tiny Sh 2-198 beside
    # them is too small for the cells.
    "soul-nebula": {"field": 190, "center": [8, 18], "half": 66, "seed": 5, "ragged": 0.24, "threads": 1.8, "back": 0.8, "raise": 3.5, "flat": 0.78,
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
                     "fray": [0.7, 6], "opaque": 0.8, "torn": 0.5, "focus": [-3.4, -1.5, -0.6, 2.2], "steam": [16, [2.3, 1.35, 0.4]], "solid": 170, "calm": [8, 24, 0.45], "colors": [[0.42, 0.85, 1.5], [1.45, 1.1, 0.55], [1.9, 0.9, 0.3]],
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
    # The Flame is a bubble inside the Orion B cloud, around stars that its dark lanes hide. IC 434 is the edge of that cloud, which Sigma Orionis
    # lights from outside; gas streams off it toward the star (Bally et al. 2018), and the Horsehead stands before that glow. The edge, the lanes and the
    # Horsehead follow the photograph; all depths are estimated.
    "sh-2-277": {"field": 170, "size": 240, "center": [-24, 9], "half": 44, "seed": 21, "ragged": 0.16, "threads": 0.5, "dull": 0.85, "back": 1, "raise": 4, "veil": 0.1,
                 "detail": 80, "contrast": 1.1, "round": 33, "top": 99.99, "densest": 99.995, "fray": [0.6, 5], "opaque": [2.2, 0.6, 0.6, 0.6, 2, 2, 2, 2, 2], "torn": 0.65, "firm": 1,
                 "colors": [[1.6, 1.1, 1.0], [2.1, 0.55, 0.68], [2.2, 0.4, 0.45]],
                 "bubbles": [[-5, -8.5, 1, 14, 0, 3]],
                 "wall": {"points": [[-20, -3.8], [-24.1, -2.6], [-26.7, -0.5], [-28.3, 4.7], [-30.1, 10.6], [-32.6, 17.1], [-34.7, 22.9], [-37.1, 27.6], [-40.1, 32.9], [-41.9, 37.2], [-43, 42.6], [-43.4, 48.4], [-43, 62]],
                          "depth": 11, "deep": 25, "thick": 12, "reach": 13, "cloud": 1.2, "stream": 0.5},
                 "clouds": [[[-27, 21, -7.5, 1.9], [-29.2, 20.6, -9, 1.75], [-31.2, 20.3, -10, 1.35], [-32.9, 19.8, -10.5, 1.15], [-33.8, 18.9, -10.8, 1.1], [-33.7, 17.9, -11, 1.05], [-32.9, 17, -11, 0.8], [-32.3, 16.4, -11, 0.45]],
                            [[-18, 23, 6, 4.5], [-21, 22, 0, 4], [-24.5, 21.5, -4.5, 3], [-28, 20.9, -8, 1.8]], [[-20, 16, 8, 3], [-24, 19, 0, 2.6], [-27, 20.8, -6, 1.6]], [[-22, 31, 8, 3.5], [-25, 26, 0, 2.8], [-27, 21.5, -6, 1.5]],
                            [[-6.7, -18.4, -8, 0.4], [-9, -15.7, -9, 1], [-8.9, -11.8, -10, 1.4], [-8, -8.3, -10.5, 2], [-7.5, -5.5, -10.5, 2.4], [-8.9, -3.2, -10, 1.6], [-10.6, -1.1, -9, 1.2]],
                            [[-7.8, -5.7, -10.5, 1.3], [-11.6, -5, -10, 1], [-14.3, -5.6, -9, 0.5]], [[-7.3, -5, -10.5, 1.3], [-4.8, -4.9, -10, 1], [-2.4, -5.4, -9, 0.4]],
                            [[-8.7, -3.1, -10, 1.1], [-7.1, -0.5, -9, 0.9], [-4.7, 1.6, -7, 0.4]], [[-7.9, -10.4, -10, 1.1], [-11.6, -13.2, -9, 0.9], [-13.1, -15.3, -8, 0.4]]],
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
    """Emission in red, green and blue, and dust, by depth, north and west; optical depths are per half width."""
    n, half = settings.get("size", SIZE), settings["half"]
    random = np.random.default_rng(settings["seed"])
    k = np.fft.fftfreq(n, 1 / n).astype(np.float32)
    last = np.fft.rfftfreq(n, 1 / n).astype(np.float32)
    wave = np.sqrt(k[:, None, None] ** 2 + k[None, :, None] ** 2 + last[None, None, :] ** 2)
    wave[0, 0, 0] = 1

    def field(slope, low=1.5, high=1e9):
        """Random structure with less and less power on smaller scales."""
        spectrum = np.fft.rfftn(random.normal(size=(n, n, n)).astype(np.float32)) * (wave ** (-slope / 2) * (wave >= low) * np.exp(-(wave / high) ** 2))
        grid = np.fft.irfftn(spectrum, s=(n, n, n), axes=(0, 1, 2)).astype(np.float32)
        return grid / grid.std()

    def sample(grid, *at):
        """The grid between its cells. It repeats at its edges."""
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
        soft = np.fft.irfftn(np.fft.rfftn(grid) * np.exp(-(wave / (n / 10)) ** 2), s=grid.shape, axes=(0, 1, 2)).astype(np.float32)
        cell = np.maximum(np.maximum(np.gradient(x, axis=0), np.gradient(y, axis=1)), np.gradient(z, axis=2)) * n / 2 / half
        share = smoothstep(0.9, 2.2, cell * finer)
        return (sample(grid, *at) * (1 - share) + sample(soft, *at) * share).astype(np.float32)

    fine = settings.get("fine", 1)
    turbulence = stirred(field(3.55, 2.5 * fine))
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

    if "swept" in settings:
        turbulence = swept(turbulence)
    else:
        turbulence = placed(turbulence)
    if "focus" in settings:
        # The packed cells hold finer wisps.
        turbulence = turbulence + 0.4 * placed(stirred(field(3.4, 3)), 3.3)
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
        return light.astype(np.float32), (settings["thin"] * hydrogen * edge).astype(np.float32), edge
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
    def leaning(tilt, turned):
        """Offsets along an axis through the first star, which leans from the line of sight toward one side, and away from it."""
        lean, side = np.radians(tilt), np.radians(turned)
        a, b, c = local(*settings["stars"][0][:2])
        up = a * np.cos(lean) + b * np.sin(lean) * np.cos(side) - c * np.sin(lean) * np.sin(side)
        return up, np.sqrt(np.maximum(a * a + b * b + c * c - up * up, 0)) * (1 + settings["ragged"] * np.tanh(broad / 1.3) + 0.05 * turbulence)

    for polar, equatorial, thickness, tilt, turned, weight in settings.get("husks", []):
        up, outward = leaning(tilt, turned)
        husk = np.sqrt((up / polar) ** 2 + (outward / equatorial) ** 2) * (1 + 0.012 * turbulence)
        shell = np.maximum(shell, weight * np.exp(-((husk - 1) / thickness) ** 2))
        outline = np.maximum(outline, 1 - smoothstep(1, 1 + 3 * thickness, husk))
    for radius, width, height, tilt, turned, weight, *flaring in settings.get("rings", []):
        # A thick ring, or a filled disk for radius 0, around the first star.
        up, outward = leaning(tilt, turned)
        if flaring:
            height = height * (0.25 + 0.75 * (outward / radius) ** flaring[0])
        ring = weight * np.exp(-((outward - radius) / width) ** 2 - np.abs(up * (1 + 0.12 * turbulence) / height) ** 3)
        shell = np.maximum(shell, ring)
        outline = np.maximum(outline, np.minimum(1, 6 * ring))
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
        return light.astype(np.float32), (0.8 * settings.get("thin", 1) * density * edge).astype(np.float32), np.broadcast_to(edge * (0.03 + 0.97 * outline), density.shape)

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
    dust = (settings.get("thin", 1) * (density * (2.6 - 2.1 * ionized) + 42 * cold + 15 * sheets + settings.get("solid", 0) * pillars) * edge).astype(np.float32)
    fade = edge * (0.03 + 0.97 * outline)
    return light, dust, np.broadcast_to(fade, distance.shape)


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


def steered(directory, name):
    """The simulated light and dust, with the broad light and color seen from the Sun scaled to the photograph's."""
    settings = NEBULAE[name]
    light, dust, fade = simulate(settings)
    size = settings.get("size", SIZE)
    step = widths(settings)
    wanted = photographed(directory, name)
    clear = np.exp(-np.cumsum(dust * step, axis=0)[..., None] * DUST_COLOR)
    gathered = lambda: even((light * clear * step[..., None]).sum(axis=0), settings)
    for sigma in (size / 14, size / 24, size / settings.get("detail", 24)):
        seen = gathered()
        if settings.get("plain"):
            wanted, seen = (np.repeat(image.max(axis=-1, keepdims=True), 3, axis=2) for image in (wanted, seen))
        ratio = (blur(wanted, sigma) + 0.01) / (blur(seen, sigma) + 0.01)
        # Gas is dimmed freely but hardly raised, or faint outskirts would light up into a disk as round as the photograph's fade.
        light *= packed(np.clip(ratio, 0.05, settings["raise"]), settings)[None].astype(np.float32)
    light *= fade[..., None]
    if "bare" in settings:
        # Loose dust beyond the glow would show as dark flecks against the Milky Way.
        dust = dust * packed(0.06 + 0.94 * smoothstep(settings["bare"] / 8, settings["bare"], blur(wanted.max(axis=-1, keepdims=True), size / 40)), settings)[None, ..., 0].astype(np.float32)
    seen = gathered()
    print(name, "mean difference from the photograph", round(float(np.abs(np.exp(-seen) - np.exp(-wanted)).mean()), 4))
    return light, dust


def photographed(directory, name):
    """Optical depth of the photograph's light."""
    return -np.log(1 - np.clip(crop(directory / f"{name}.trace.png", NEBULAE[name]), 0, 0.97))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--only", help="Comma-separated nebula ids")
    args = parser.parse_args()
    for name in args.only.split(",") if args.only else NEBULAE:
        settings = NEBULAE[name]
        light, dust = steered(args.directory, name)
        tops = [float(np.percentile(light.max(axis=-1), settings.get("top", 99.95))), float(np.percentile(dust, settings.get("densest", 99.95)))]
        # Square roots spend the pictures' levels on the faint gas.
        encode = lambda volume, top: np.round(255 * np.sqrt(np.clip(volume / top, 0, 1))).astype(np.uint8)
        Image.fromarray(slices(encode(light, tops[0]))).save(OUTPUT / f"{name}.gas.webp", quality=80, method=6)
        Image.fromarray(slices(encode(dust, tops[1]))[..., 0]).convert("RGB").save(OUTPUT / f"{name}.smoke.webp", quality=65, method=6)
        # What scales the dust's glow to the measured warm dust, line of sight by line of sight.
        warm = crop(args.directory / f"{name}.warm.png", settings)[..., :1] ** 2
        steer = np.clip(blur(warm, 1) / (blur(even((dust * widths(settings)).sum(axis=0)[..., None], settings), 1) + 0.05), 0, 4) / 4
        Image.fromarray(np.repeat(np.round(255 * np.sqrt(steer)).astype(np.uint8)[::-1], 3, axis=2)).save(OUTPUT / f"{name}.warm.webp", quality=85, method=6)
        path = OUTPUT / f"{name}.json"
        north, east = settings["center"]
        gas = {"size": len(light), "half": settings["half"], "north": north, "east": east, **{key: settings[key] for key in ("depth", "steps", "focus") if key in settings}, "light": round(tops[0], 3), "dust": round(tops[1], 3)}
        path.write_text(json.dumps({**json.loads(path.read_text()), "gas": gas}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
