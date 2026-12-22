#!/usr/bin/env python3
"""Prepare the images that the simulated nebulae follow: light and colors without stars, and warm dust.

    python3 scripts/author-nebula-traces.py <image directory> [--only id,id]

Missing images are downloaded into the directory. It writes <id>.trace.png and <id>.warm.png there, centred on the nebula, with
Galactic north up and longitude increasing to the left, and the field and sources into the nebula's JSON. Then
scripts/author-nebula-gas.py simulates the gas. Needs astropy, numpy and Pillow; the app and its build only read the results.
"""
import argparse
import hashlib
import json
import math
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from astropy import units
from astropy.coordinates import SkyCoord
from astropy.io import fits
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OBJECTS = ROOT / "src/data/overlays/nebulae/objects.json"
VOLUMES = ROOT / "src/data/nebula-volumes"
FIELD_PIXELS = 1024
FINE = 256
HIPS = "https://alasky.cds.unistra.fr/hips-image-services/hips2fits"
DSS = {"id": "CDS/P/DSS2/color", "label": "Digitized Sky Survey 2 (STScI/NASA), colored by CDS"}
WISE = {"id": "CDS/P/WISE/WSSA/12um", "label": "WISE 12 µm, Meisner & Finkbeiner (2014)"}
# Field width (arcmin) and position angle of up (east of north) are the publisher's. The centres (ICRS degrees) are measured:
# cross-correlating each star field with DSS2 locks at 50 to 130 sigma, up to 22 arcmin from the published ones.
ESO = {
    "eso0936a": {"ra": 270.952334, "dec": -24.138136, "width": 93.49, "up": 0, "credit": "ESO",
                 "sha256": "f9a2778cbeebee9bc6ae34a3ef18a4db3cd6a92c6b21455d7873e50f5d524918"},
    "eso0930a": {"ra": 270.577963, "dec": -22.942285, "width": 13.89, "up": 0.2, "credit": "ESO",
                 "sha256": "df26652c1db2a57eb769c577415911638ab93acda99b1c5226a487a5eb08faf3"},
    "eso1537a": {"ra": 275.26398, "dec": -16.187941, "width": 35.44, "up": 0, "credit": "ESO",
                 "sha256": "1e3efc207ccab5724023b97b7f41f3c4c8e0c6bcfd1e2bdb28886fbbd66bd9c7"},
    "eso1250a": {"ra": 161.283712, "dec": -59.867711, "width": 61.82, "up": 0, "credit": "ESO. Acknowledgement: VPHAS+ Consortium/Cambridge Astronomical Survey Unit",
                 "sha256": "3991be2737680b090136299eb6da8d52ef9074c206a2df2ef4407d7cfa0d1f57"},
    "eso0650a": {"ra": 84.490463, "dec": -69.370892, "width": 62.4, "up": 0, "credit": "ESO/R. Fosbury (ST-ECF)",
                 "sha256": "a672d004fd67ba23057ad1602aef21dc5e93988b5cc5b5647c86972605179450"},
    "eso0907a": {"ra": 337.410139, "dec": -20.824945, "width": 28.02, "up": 0.1, "credit": "ESO",
                 "sha256": "de60b5aacd20a6a9603729682bed91b2e284b6ccdb1cf6719483aeea34d23a1b"},
}
# The ESA/Hubble centre is the published one; theta1 C and nu Orionis fall within a few arcseconds of their places in it.
ESO["heic0601a"] = {"ra": 83.790542, "dec": -5.413978, "width": 30.03, "up": 0, "credit": "NASA, ESA, M. Robberto (STScI/ESA) and the Hubble Space Telescope Orion Treasury Project Team",
                    "url": "https://cdn.esahubble.org/archives/images/publicationjpg/heic0601a.jpg", "page": "https://esahubble.org/images/heic0601a/",
                    "sha256": "db35758ed21509a16974d0ad36383ee0dd515c88c806f83fd1a4ad5ad5ae1477"}
# These two are fitted to Gaia DR3 stars: 394 of them to 0.6 arcsec in the Rosette, 136 to 4 arcsec in the Heart, whose picture is
# mirrored. fit: column and row, as fractions of the image width, from the tangent plane's east and north (radians) and 1.
ESO["noirlab2424a"] = {"ra": 98.045662, "dec": 4.917672, "width": 94.75, "credit": "CTIO/NOIRLab/DOE/NSF/AURA, T.A. Rector (University of Alaska Anchorage/NSF NOIRLab), D. de Martin & M. Zamani (NSF NOIRLab)",
                       "fit": [[-36.280233, -0.001787, 0.499842], [0.003956, -36.282612, 0.425153]],
                       "url": "https://storage.noirlab.edu/media/archives/images/large/noirlab2424a.jpg", "page": "https://noirlab.edu/public/images/noirlab2424a/",
                       "sha256": "f2c685a43736d5479f3dafc367de9e7c47007b0f232aa369fc30110082484f4b"}
ESO["ic1805-baumelle"] = {"ra": 38.175, "dec": 61.45, "width": 201.44, "credit": "Patrice Baumelle", "license": "CC0",
                          "fit": [[-1.821938, -16.969961, 0.516298], [-16.967297, 1.822666, 0.341405]],
                          "url": "https://upload.wikimedia.org/wikipedia/commons/8/8b/IC1805_12Ha_88OIII_PSP.jpg", "page": "https://commons.wikimedia.org/wiki/File:IC1805_12Ha_88OIII_PSP.jpg",
                          "sha256": "07c34621a07d68e3ca6662dcf4a3af850283775aa054cae6afb56cab8d3f5099"}
ESO["ic1848-castro"] = {"ra": 43.6, "dec": 60.45, "width": 139.33, "credit": "castro.pic", "license": "CC BY 2.0",
                        # Fitted to 295 stars of Gaia DR3, to 1.5 arcsec.
                        "fit": [[-24.661159, 0.813442, 0.536807], [-0.810964, -24.657432, 0.350625]],
                        "url": "https://upload.wikimedia.org/wikipedia/commons/a/a6/IC1848_-_the_soul_nebula_-_Flickr_-_castro.pic.jpg",
                        "page": "https://commons.wikimedia.org/wiki/File:IC1848_-_the_soul_nebula_-_Flickr_-_castro.pic.jpg",
                        "sha256": "9572cf5fa37d00dbe6e2779c5717d49e1c4985c20a3a9f17a92088e0e81d5e72"}
# Fitted to 214 stars of Gaia DR3, to 0.33 arcsec.
ESO["abell35-macon"] = {"ra": 193.386607, "dec": -22.872936, "width": 39.62, "credit": "Jerry Macon",
                        "fit": [[0.812314, 86.761343, 0.48895], [-86.810482, 0.897877, 0.342135]],
                        "url": "https://upload.wikimedia.org/wikipedia/commons/3/31/Abell_35_Planetary_Nebula_-_Sh2-313.png",
                        "page": "https://commons.wikimedia.org/wiki/File:Abell_35_Planetary_Nebula_-_Sh2-313.png",
                        "sha256": "d03795e00ce15cc8c6cb346c1a6b5168fb82a43f82f85a3a6a2d0a2846d88632"}
# Fitted to 103 stars of Gaia DR3 to 0.21 arcsec, and to 63 to 0.5 arcsec.
ESO["noao-m27"] = {"ra": 299.901513, "dec": 22.721198, "width": 8.88, "credit": "REU program/NOIRLab/NSF/AURA",
                   "fit": [[-386.968264, -15.202265, 0.514217], [15.240043, -387.149909, 0.428013]],
                   "url": "https://storage.noirlab.edu/media/archives/images/large/noao-m27.jpg", "page": "https://noirlab.edu/public/images/noao-m27/",
                   "sha256": "7fded1f93264ef669d4ab4b07aa554e6ad3f70ecfeddbe98573e059f9436496f"}
ESO["noao-ngc7023"] = {"ra": 315.40375, "dec": 68.163333, "width": 24.02, "credit": "T.A. Rector (University of Alaska Anchorage), H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                       "fit": [[-123.777445, -71.835182, 0.418081], [71.52932, -122.943458, 0.384087]],
                       "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ngc7023.jpg", "page": "https://noirlab.edu/public/images/noao-ngc7023/",
                       "sha256": "b2b6d881749d26f3e5d1810345a770908d5a2c9a839bb27dbdca1650285c9780"}
# Fitted to 153 stars of Gaia DR3 to 0.6 arcsec, and to 23 to 0.9 arcsec.
ESO["eso1105a"] = {"ra": 86.690833, "dec": 0.079167, "width": 34.43, "credit": "ESO/Igor Chekalin",
                   "fit": [[-99.835547, 0.013097, 0.46974], [0.001009, -99.829847, 0.510733]],
                   "sha256": "3d9820e964ba674765274f916ed487a5f907eea536a95f28e81bc9fadf3ed467"}
ESO["noao-n1977spokes"] = {"ra": 83.815, "dec": -4.818889, "width": 17.75, "credit": "KPNO/NOIRLab/NSF/AURA/Peter Spokes/Adam Block",
                           "fit": [[-191.068386, -31.439127, 0.520588], [32.457726, -190.184762, 0.397422]],
                           "url": "https://storage.noirlab.edu/media/archives/images/large/noao-n1977spokes.jpg", "page": "https://noirlab.edu/public/images/noao-n1977spokes/",
                           "sha256": "6b06096326a69f6cb142c81e3ab3a7d91c2969e513f44ce4e6ea86464e3b2107"}
# Fitted to 167 stars of Gaia DR3, to 1.2 arcsec.
ESO["rubin-horsehead-nebula-pfl2"] = {"ra": 85.2, "dec": -2.15, "width": 114.31, "credit": "Pelayo Fernández Lobón/Rubin Observatory/NSF/AURA",
                                      "fit": [[0.034078, -30.072823, 0.367549], [30.064456, 0.03479, 0.310908]],
                                      "url": "https://storage.noirlab.edu/media/archives/images/large/rubin-horsehead-nebula-pfl2.jpg", "page": "https://noirlab.edu/public/images/rubin-horsehead-nebula-pfl2/",
                                      "sha256": "cd4ac58a61cf70438b5f79246b7338b8103a83a707f66ea2893c179b0c13f0a3"}
# Fitted to 322 stars of Gaia DR3, to 0.4 arcsec.
ESO["noao-04086"] = {"ra": 274.745792, "dec": -13.830383, "width": 38.8, "credit": "T.A. Rector (NRAO/AUI/NSF and NOIRLab/NSF/AURA) and B.A. Wolpa (NOIRLab/NSF/AURA)",
                     "fit": [[-0.397932, -88.599447, 0.500064], [88.73159, -0.270477, 0.512208]],
                     "url": "https://storage.noirlab.edu/media/archives/images/large/noao-04086.jpg", "page": "https://noirlab.edu/public/images/noao-04086/",
                     "sha256": "060c2c730e2f9e784db14db3092d2081ffc039e38d604ac4abcb78fba6f12923"}
# Fitted to 705 stars of Gaia DR3, to 0.4 arcsec.
ESO["noao1301a"] = {"ra": 357.3, "dec": 80.97, "width": 29.24, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                    "fit": [[-117.555665, 0.887641, 0.349766], [-0.866567, -117.569021, 0.482613]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/noao1301a.jpg", "page": "https://noirlab.edu/public/images/noao1301a/",
                    "sha256": "43a5c886ed93a202e7c8c5a28defd38d876a114872c86dac788b586a62a7c551"}
# Fitted to 868 stars of Gaia DR3 to 3 arcsec, and to 947 to 3.5 arcsec, both under a pixel.
ESO["noao-ic63bash"] = {"ra": 14.6, "dec": 61.1, "width": 130.94, "credit": "KPNO/NOIRLab/NSF/AURA/Tom Bash and John Fox/Adam Block",
                        "fit": [[25.215812, 7.313759, 0.478205], [-7.305122, 25.222652, 0.339039]],
                        "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ic63bash.jpg", "page": "https://noirlab.edu/public/images/noao-ic63bash/",
                        "sha256": "e8671382c1a965db1ea9d61a2b2789a553a3ec0e34ac02258ee7e6b0712a3232"}
ESO["noao-ic405block"] = {"ra": 79.2, "dec": 34.2, "width": 151.72, "credit": "KPNO/NOIRLab/NSF/AURA/Adam Block",
                          "fit": [[22.542076, -2.295824, 0.408768], [2.297925, 22.551987, 0.356852]],
                          "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ic405block.jpg", "page": "https://noirlab.edu/public/images/noao-ic405block/",
                          "sha256": "66edf0c0993e7af973e35d10a014f2d5bab010d9315c7e327a17d2dfbe4cd563"}
HALPHA = {"id": "CDS/P/Finkbeiner", "label": "Finkbeiner (2003), full-sky H-alpha map"}
# Free radio light of the ionized gas, which dust cannot dim.
PLANCK = {"id": "CDS/P/PLANCK/R3/LFI70", "label": "Planck 70 GHz map, 2018 release (ESA)"}
# Moonlight spoils WISE's map near the ecliptic; this one shows colder dust.
DUST = {"id": "CDS/P/PLANCK/R3/HFI857", "label": "Planck 857 GHz map, 2018 release (ESA)"}
HERSCHEL = {"id": "ESAVO/P/HERSCHEL/PACS100", "label": "Herschel PACS 100 µm (ESA)"}
# field: arcmin across. black: percentile of the field that is empty sky.
# photo_black: the same for the photograph alone, where the nebula fills it.
# stretch: optical depth of the brightest gas, raised for faint nebulae like a longer exposure. stars: bright foreground
# stars to leave out, as [RA, Dec, radius in arcmin].
NEBULAE = {
    "lagoon-nebula": {"field": 100, "image": "eso0936a", "photo_black": 40, "filaments": True, "stars": []},
    "trifid-nebula": {"field": 27, "image": "eso0930a", "photo_black": 5, "filaments": True, "surroundings": True, "stars": []},
    "omega-nebula": {"field": 46, "image": "eso1537a", "photo_black": 12, "filaments": True, "surroundings": True, "stars": []},
    "eagle-nebula": {"field": 46, "image": "noao-04086", "pixels": 1536, "photo_black": 3, "golden": 1.45, "filaments": True, "surroundings": True,
                     "stars": [[274.7295, -13.5404, 2.6], [274.6146, -13.9887, 0.7], [274.6564, -13.9782, 0.7], [274.6113, -14.0737, 0.7], [274.7443, -13.9917, 0.8], [274.7964, -13.9449, 0.5],
                               [274.7763, -13.9625, 0.5], [274.7342, -13.8089, 0.25], [274.8328, -13.9044, 0.8]]},
    "carina-nebula": {"field": 140, "image": "eso1250a", "photo_black": 3, "filaments": True, "surroundings": True, "stars": []},
    "rosette-nebula": {"field": 130, "image": "noirlab2424a", "pixels": 1536, "photo_black": 2, "filaments": True,
                       "surroundings": True, "stars": []},
    "north-america-nebula": {"field": 270, "black": 30, "stretch": 1.6,
                             "stars": [[316.242, 43.927, 9], [313.315, 44.38, 8], [312.523, 44.061, 4], [313.347, 45.187, 4], [315.287, 46.154, 7], [315.696, 45.859, 7]]},
    "california-nebula": {"field": 240, "black": 50, "gain": 2.6, "stretch": 1.4, "stars": [[59.7413, 35.7910, 14]]},
    "heart-nebula": {"field": 188, "image": "ic1805-baumelle", "pixels": 1536, "photo_black": 25, "grain": 1.1, "warm_black": 5, "gain": 1.7, "filaments": True,
                     "surroundings": True, "stars": []},
    "soul-nebula": {"field": 190, "image": "ic1848-castro", "photo_black": 25, "warm_black": 8, "filaments": True,
                    "surroundings": True, "stars": []},
    "tarantula-nebula": {"field": 36, "image": "eso0650a", "gain": 1.4, "photo_black": 20, "filaments": True, "stars": []},
    # grain: blur in pixels that hides the photograph's noise. gain: lifts a photograph published darker than the others. surroundings: continue the light past the photograph's edge. filaments: threads that star removal must keep.
    "orion-nebula": {"field": 44, "image": "heic0601a", "pixels": 1536, "photo_black": 2, "filaments": True, "gain": 1.5,
                     "warm": "herschel", "seam": [(0.8325, 0.705), (0.5762, 0.2125)], "surroundings": True,
                     "stars": [[83.8186, -5.3897, 0.12], [83.8454, -5.4161, 0.22], [83.86, -5.4165, 0.16], [83.8808, -5.2673, 0.3], [83.696, -5.5707, 1]]},
    # Bright stars whose ghost images are wider than star removal reaches.
    "helix-nebula": {"field": 28, "image": "eso0907a", "gain": 1.25, "photo_black": 12,
                     "stars": [[337.2888, -20.7688, 0.8], [337.2469, -20.8155, 0.55], [337.3042, -20.9639, 0.55], [337.3583, -20.9487, 0.6],
                               [337.5977, -20.8375, 0.6], [337.2553, -20.7298, 0.5], [337.5663, -20.851, 0.5], [337.3733, -20.9806, 0.45]]},
    # tint: optical depth of the brightest hydrogen in red, green and blue. around_only: center (north, longitude) and the radii where the
    # surroundings fade. map: another map of the ionized gas than H-alpha. power: contrast of that map. stars: also other nebulae, which are drawn on their own.
    # median: cells whose median replaces each one, against remains of stars in the map of a very faint nebula.
    # reflected: starlight that dust reflects, from DSS2's blue plate: strength, percentile that is empty sky, and bright stars to leave out.
    # dusty: color of a reflection nebula too faint for the plates, whose light then follows the map of its warm dust.
    "lambda-orionis-nebula": {"field": 600, "black": 12, "tint": [2.2, 0.56, 0.64], "gain": 0.75, "around_only": [[30, 45], 225, 290]},
    # Without the Orion Nebula, IC 434 with the Flame, and Lambda Orionis.
    "barnards-loop": {"field": 1500, "black": 30, "gain": 1.5, "tint": [2.2, 0.38, 0.76], "around_only": [[60, 0], 560, 700],
                      "stars": [[83.82, -5.388, 100], [82.9, -6.6, 75], [85.3, -2.1, 125], [83.8, 9.9, 330]]},
    "sh-2-27": {"field": 900, "black": 45, "tint": [2.6, 0.54, 0.78], "power": 1.6, "around_only": [[5, 5], 330, 420]},
    "spica-nebula": {"field": 1400, "pixels": 256, "median": 3, "black": 55, "tint": [2.0, 0.42, 0.72], "power": 1.8, "warm": "planck", "around_only": [[-10, 0], 430, 560],
                     "stars": [[201.298, -11.161, 40]]},
    # Without Sh 2-1.
    "sh-2-7": {"field": 480, "black": 46, "tint": [2.4, 0.5, 0.72], "power": 1.5, "around_only": [[20, 15], 140, 215], "stars": [[239.71, -26.0, 64]]},
    "sh-2-1": {"field": 300, "black": 45, "tint": [1.9, 0.34, 0.48], "power": 1.4, "around_only": [[5, 3], 62, 95],
               "reflected": [1.5, 55, [[239.713, -26.114, 16], [239.221, -29.214, 9], [241.70, -25.865, 5]]]},
    "abell-35": {"field": 26, "image": "abell35-macon", "photo_black": 25, "gain": 1.3, "blue_lines": [0.16, 0.24], "stars": [[193.3863, -22.873, 0.4]]},
    "dumbbell-nebula": {"field": 11, "image": "noao-m27", "photo_black": 22, "gain": 1.2, "filaments": True, "stars": []},
    "iris-nebula": {"field": 20, "image": "noao-ngc7023", "photo_black": 12, "gain": 0.8, "filaments": True, "surroundings": True, "stars": [[315.4039, 68.1633, 0.35]]},
    "witch-head-nebula": {"field": 380, "dusty": [0.62, 0.98, 1.6], "warm_black": 62},
    # Without NGC 2071.
    "messier-78": {"field": 30, "image": "eso1105a", "photo_black": 25, "filaments": True, "stars": [[86.791, 0.3, 5.5]]},
    "running-man-nebula": {"field": 24, "image": "noao-n1977spokes", "photo_black": 6, "gain": 1.1, "filaments": True, "surroundings": True,
                           "stars": [[83.9145, -4.8559, 0.9], [83.77, -4.732, 0.9], [83.8465, -4.8384, 1.1], [83.889, -4.8375, 0.5]]},
    # glare: the most green and blue the gas has beside its red, against the light that bright blue stars spread over the photograph.
    # Without the glare of Alnitak and Sigma Orionis, and the reflection nebulae NGC 2023, IC 435, IC 432 and vdB 50.
    "sh-2-277": {"field": 170, "image": "rubin-horsehead-nebula-pfl2", "photo_black": 12, "gain": 2, "filaments": True, "surroundings": True, "glare": [0.78, 0.6],
                 "stars": [[85.1897, -1.9426, 7.5], [84.6865, -2.6001, 13], [85.4079, -2.2645, 7], [85.7525, -2.3124, 6], [85.2357, -1.5068, 6], [85.0564, -1.4626, 5],
                           [85.7887, -1.6116, 1.8], [85.1545, -2.8216, 2], [85.4167, -2.8949, 2], [85.2611, -2.3052, 1.6], [85.0841, -2.4356, 1.8], [84.9857, -1.9267, 1.8], [85.2596, -2.7169, 1.8]]},
    # Without the glare of 52 Cygni.
    "veil-nebula": {"field": 236, "black": 58, "stretch": 1.8, "gain": 2.6, "stars": [[311.4156, 30.7197, 13]]},
    # Without the blue halo of Gamma Cassiopeiae, and each without the other.
    "ic-63": {"field": 26, "image": "noao-ic63bash", "photo_black": 72, "grain": 2.5, "gain": 1.2, "glare": [0.75, 1.1], "filaments": True,
              "stars": [[14.8751, 61.0030, 0.55], [14.7150, 61.0177, 0.7], [14.7308, 61.0044, 0.6], [14.8303, 61.0625, 0.8], [14.9771, 60.9617, 0.6], [15.1140, 60.8071, 0.8], [14.8861, 60.7005, 0.6], [14.7529, 60.7149, 0.5], [14.7072, 60.8004, 0.5]]},
    "ic-59": {"field": 34, "image": "noao-ic63bash", "photo_black": 62, "grain": 2.5, "gain": 3, "glare": [0.9, 1.6], "blue_lines": [0.16, 0.24], "filaments": True,
              "stars": [[14.8145, 60.9448, 4.5], [14.8702, 61.0106, 3], [14.0581, 61.2531, 1.3], [14.2344, 61.2797, 0.8], [14.8290, 61.0634, 0.8], [14.5767, 61.1924, 0.7], [14.6977, 61.2782, 0.8]]},
    "flaming-star-nebula": {"field": 130, "image": "noao-ic405block", "photo_black": 25, "glare": [0.95, 1.1], "filaments": True, "surroundings": True,
                             "stars": [[80.0096, 33.9568, 4.5], [79.7526, 33.7502, 4.5], [79.8451, 33.9830, 3], [79.5766, 33.7626, 3], [79.0779, 34.3108, 1.5], [78.9734, 34.4230, 1.2]]},
    "sh-2-174": {"field": 36, "image": "noao1301a", "photo_black": 25, "filaments": True, "stars": [[356.3863, 81.1784, 2.6], [356.2018, 81.1187, 1.2], [356.7665, 81.0131, 0.6]]},
    # Without Sigma Scorpii and Messier 4.
    "sh-2-9": {"field": 150, "black": 40, "tint": [1.8, 0.4, 0.58], "power": 1.5, "around_only": [[-4, -8], 48, 70],
               "reflected": [0.9, 50, [[245.2971, -25.5928, 9], [245.8968, -26.5258, 16]]]},
    # The Cygnus Rift hides most of its visible light, so radio waves show where the gas glows. Without Sh 2-106.
    "cygnus-x": {"field": 480, "map": PLANCK, "black": 34, "power": 1.5, "gain": 1.4, "tint": [2.9, 0.78, 0.98], "warm_black": 10, "around_only": [[0, 5], 165, 225],
                 "stars": [[306.862, 37.38, 22]]},
    "pleiades-nebula": {"field": 110, "black": 35, "scattered": True, "stretch": 1.1,
                        # The cluster's brightest stars burn out the plates.
                        "stars": [[57.2906, 24.0534, 8], [57.2967, 24.1367, 4], [56.871, 24.105, 8.5], [56.4567, 24.3678, 4.5], [56.2189, 24.1133, 6.5], [56.302, 24.4673, 5],
                                  [56.2009, 24.2895, 3.5], [56.5816, 23.9484, 4], [56.477, 24.554, 3.5]]},
}


def download(path, url):
    if not path.exists():
        path.write_bytes(urllib.request.urlopen(url, timeout=30).read())


def survey(directory, name, hips, nebula, field):
    """A survey cutout as [row toward north, column toward increasing longitude, channel], 0-1."""
    path = directory / f"{name}.{hips['id'].rsplit('/', 1)[1]}.{field}.jpg"
    download(path, HIPS + "?" + urllib.parse.urlencode({
        "hips": hips["id"], "width": FIELD_PIXELS, "height": FIELD_PIXELS, "fov": field / 60, "projection": "TAN",
        "coordsys": "galactic", "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "jpg"}))
    return np.asarray(Image.open(path).convert("RGB"), dtype=float)[::-1, ::-1] / 255


def photograph(directory, name, nebula, field, pixels):
    """An image resampled onto the survey's grid, with its coverage feathered to 0 at the image edge."""
    source = ESO[name]
    path = directory / f"{name}.large.jpg"
    download(path, source.get("url") or f"https://cdn.eso.org/images/large/{name}.jpg")
    if hashlib.sha256(path.read_bytes()).hexdigest() != source["sha256"]:
        raise SystemExit(f"Unexpected {path.name} checksum")
    Image.MAX_IMAGE_PIXELS = None
    picture = Image.open(path).convert("RGB")
    # Averaged down to about the grid's resolution.
    picture = picture.reduce(max(1, int(picture.width * field / source["width"] / pixels)))
    image = np.asarray(picture, dtype=float) / 255
    height, width = image.shape[:2]
    center = SkyCoord(nebula["ra_deg"], nebula["dec_deg"], unit="deg").galactic
    steps = np.tan(np.radians(((np.arange(pixels) + 0.5) / pixels - 0.5) * field / 60))
    x, y = np.meshgrid(steps, steps)
    l0, b0 = center.l.rad, center.b.rad
    rho = np.hypot(x, y)
    c = np.arctan(rho)
    b = np.arcsin(np.cos(c) * np.sin(b0) + y * np.cos(c) * np.cos(b0))
    l = l0 + np.arctan2(x * np.sin(c), np.maximum(rho, 1e-12) * np.cos(b0) * np.cos(c) - y * np.sin(b0) * np.sin(c))
    sky = SkyCoord(l * units.rad, b * units.rad, frame="galactic").icrs
    ra, dec, ra0, dec0 = sky.ra.rad, sky.dec.rad, math.radians(source["ra"]), math.radians(source["dec"])
    depth = np.sin(dec0) * np.sin(dec) + np.cos(dec0) * np.cos(dec) * np.cos(ra - ra0)
    east = np.cos(dec) * np.sin(ra - ra0) / depth
    north = (np.cos(dec0) * np.sin(dec) - np.sin(dec0) * np.cos(dec) * np.cos(ra - ra0)) / depth
    if "fit" in source:
        column, row = (width * (a * east + b * north + c) - 0.5 for a, b, c in source["fit"])
    else:
        up = math.radians(source["up"])
        scale = math.radians(source["width"] / 60) / width
        column = (width - 1) / 2 + (north * math.sin(up) - east * math.cos(up)) / scale
        row = (height - 1) / 2 - (north * math.cos(up) + east * math.sin(up)) / scale
    edge = np.minimum(np.minimum(column, width - 1 - column), np.minimum(row, height - 1 - row))
    index = np.clip(np.round(row), 0, height - 1).astype(int), np.clip(np.round(column), 0, width - 1).astype(int)
    return image[index], smoothstep(0, 0.09 * min(width, height), edge)


def smoothstep(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def cells(image, count, percentile):
    """Each cell takes a low percentile of the pixels in and around it, so stars and their spikes drop out."""
    size = FIELD_PIXELS // count
    window = max(size, 8)
    margin = (window - size) // 2
    padded = np.pad(image, ((margin, margin), (margin, margin), (0, 0)), mode="edge")
    blocks = np.lib.stride_tricks.sliding_window_view(padded, (window, window), axis=(0, 1))[::size, ::size]
    return np.percentile(blocks.reshape(count, count, image.shape[2], -1), percentile, axis=3)


def halved(grid):
    return (grid[::2, ::2] + grid[1::2, ::2] + grid[::2, 1::2] + grid[1::2, 1::2]) / 4


def neighbours(grid, reach):
    padded = np.pad(grid, reach, mode="edge")
    rows, columns = grid.shape
    return np.stack([padded[r:r + rows, c:c + columns] for r in range(2 * reach + 1) for c in range(2 * reach + 1)
                     if math.hypot(r - reach, c - reach) <= reach + 0.3])


def without_stars(grid, excess, reach=2):
    """Clips cells that stand above the median of their surroundings: residual stars and halos."""
    return np.minimum(grid, np.median(neighbours(grid, reach), axis=0) * (1 + excess) + 0.02)


def natural(plates, scattered=False):
    """DSS2's blue and red plates as the eye's colours: hydrogen glows crimson, scattered starlight blue."""
    red, blue = plates[..., 0], plates[..., 2]
    if scattered:
        core = blue ** 3
        return np.stack([0.3 * blue + 0.3 * core, 0.52 * blue + 0.24 * core, 0.95 * blue], axis=-1)
    gas = np.maximum(red - 0.35 * blue, 0)
    return np.stack([gas * 1.15 + 0.3 * blue, gas * 0.17 + 0.5 * blue, gas * 0.24 + 0.85 * blue], axis=-1)


def resized(grid, size):
    """A grid with channels, interpolated between its cells."""
    return np.stack([np.asarray(Image.fromarray(grid[..., channel].astype(np.float32)).resize((size, size), Image.BILINEAR))
                     for channel in range(grid.shape[2])], axis=-1)


def without_sky(grid, percentile, covered=None):
    """Subtracts each channel's empty-sky level and removes the colour cast that remains at the faint end."""
    sky = grid if covered is None else grid[covered]
    black = np.percentile(sky.reshape(-1, 3), percentile, axis=0)
    grid = np.clip((grid - black) / (1 - black), 0, 1)
    return grid * smoothstep(0.004, 0.05, grid.max(axis=2, keepdims=True))


def without_star(grid, nebula, field, ra, dec, radius, level=50):
    """Replaces a bright star's halo by the median, or another percentile, of the ring around it."""
    center = SkyCoord(nebula["ra_deg"], nebula["dec_deg"], unit="deg").galactic
    east, north = center.spherical_offsets_to(SkyCoord(ra, dec, unit="deg").galactic)
    steps = ((np.arange(len(grid)) + 0.5) / len(grid) - 0.5) * field
    x, y = np.meshgrid(steps, steps)
    distance = np.hypot(x - east.arcmin, y - north.arcmin)
    ring = np.percentile(grid[(distance > radius) & (distance < 1.5 * radius)], level, axis=0)
    return grid + (ring - grid) * smoothstep(1.2 * radius, 0.8 * radius, distance)[..., None]


def wide_blur(grid, sigma):
    """A Gaussian blur whose time does not grow with its width. Wraps around, where these grids are dark."""
    rows, columns = (np.fft.fftfreq(grid.shape[0])[:, None], np.fft.rfftfreq(grid.shape[1]))
    return np.fft.irfft2(np.fft.rfft2(grid) * np.exp(-2 * (math.pi * sigma) ** 2 * (rows ** 2 + columns ** 2)), grid.shape)


def inpainted(image, hidden):
    """Fills hidden pixels from the light around them, from the nearest scale that holds enough of it."""
    kept = (~hidden).astype(float)[..., None]
    result, missing = image * kept, 1 - kept
    for sigma in (3, 6, 12, 24, 48):
        light = np.stack([wide_blur(image[..., c] * kept[..., 0], sigma) for c in range(3)], axis=-1)
        weight = wide_blur(kept[..., 0], sigma)[..., None]
        share = missing * (smoothstep(0.15, 0.5, weight) if sigma < 48 else 1)
        result += share * light / np.maximum(weight, 1e-4)
        missing = missing - share
    return np.clip(result, 0, 1)


def pointlike(light, reach):
    """How far each pixel stands above the median along every line through it. A thread is as bright along itself, a star is not."""
    padded = np.pad(light.astype(np.float32), reach, mode="edge")
    steps = np.arange(-reach, reach + 1)

    def rows(start):
        block = np.arange(start, min(start + 192, len(light)))[:, None]
        columns = np.arange(light.shape[1])[None]
        return np.max([np.median(np.stack([padded[block + reach + dr * k, columns + reach + dc * k] for k in steps]), axis=0)
                       for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1))], axis=0)
    with ThreadPoolExecutor(6) as pool:
        return light - np.concatenate(list(pool.map(rows, range(0, len(light), 192))))


def starless(image, nebula, field, stars, filaments=False):
    """The photograph without stars and background galaxies: compact spots that stand above the gas around them."""
    pixels = len(image)
    picture = Image.fromarray((image * 255).astype(np.uint8))
    around = np.asarray(picture.filter(ImageFilter.MedianFilter(23)), dtype=float) / 255
    # The gas has no compact green light, unlike stars and galaxies of any color.
    excess = (image - around)[..., 1]
    spots = excess > np.maximum(0.035, 0.09 * around[..., 1])
    # Brighter stars have wider halos.
    if filaments:
        brightness = image.max(axis=2)
        spots = pointlike(brightness, 11) > np.maximum(0.05, 0.13 * around.max(axis=2))
        # Wide stars fill the lines through them; they show in a coarser picture.
        coarse = pointlike(halved(halved(brightness)), 9) > np.maximum(0.06, 0.2 * halved(halved(around.max(axis=2))))
        spots |= np.kron(coarse, np.ones((4, 4), bool))
        excess = np.where(spots, np.maximum(excess, 0), 0)
    hidden = wide_blur(spots.astype(float), 1.6) > 0.05
    halo = wide_blur(np.where(image.min(axis=2) > 0.75, excess, 0), 5) > 0.012
    center = SkyCoord(nebula["ra_deg"], nebula["dec_deg"], unit="deg").galactic
    steps = ((np.arange(pixels) + 0.5) / pixels - 0.5) * field
    x, y = np.meshgrid(steps, steps)
    for ra, dec, radius in stars:
        east, north = center.spherical_offsets_to(SkyCoord(ra, dec, unit="deg").galactic)
        hidden |= np.hypot(x - east.arcmin, y - north.arcmin) < radius
    return inpainted(image, hidden | halo)


def continued(directory, name, nebula, field, image, coverage):
    """The photograph's light carried past its edge in its own colors, with the fine structure DSS2 shows there."""
    size = len(image)
    weight = smoothstep(0.1, 1, coverage)
    level, held = np.zeros_like(image), np.zeros((size, size))
    # Near the edge the nearest light counts most; farther out only the widest blur reaches.
    for sigma, share in ((size / 60, 1), (size / 25, 0.03), (size / 11, 0.001)):
        level += share * np.stack([wide_blur(image[..., c] * weight, sigma) for c in range(3)], axis=-1)
        held += share * wide_blur(weight, sigma)
    level = np.maximum(level, 0) / np.maximum(held, 1e-7)[..., None]
    plates = cells(survey(directory, name, DSS, nebula, field), FINE, 35).mean(axis=2)
    structure = np.clip((plates + 0.05) / (wide_blur(plates, 9) + 0.05), 0.5, 1.7)
    # Full strength at the edge, where this blur is near one half, so that no step shows there.
    reach = smoothstep(0, 0.5, np.clip(wide_blur(weight, size / 14), 0, 1)) ** 0.8
    around = level * resized(structure[..., None], size) * reach[..., None]
    return np.clip(around + (image - around) * weight[..., None], 0, 1)


def seamless(data, start, end):
    """Levels the two sides of a straight mosaic seam between two points, given as fractions of the field (column, row)."""
    size = len(data)
    y, x = (np.indices(data.shape) + 0.5) / size
    length = math.hypot(end[0] - start[0], end[1] - start[1])
    side = ((x - start[0]) * (end[1] - start[1]) - (y - start[1]) * (end[0] - start[0])) / length
    along = ((x - start[0]) * (end[0] - start[0]) + (y - start[1]) * (end[1] - start[1])) / length ** 2
    near = (along > 0) & (along < 1)
    step = np.median(data[near & (side < -0.004) & (side > -0.02)]) - np.median(data[near & (side > 0.004) & (side < 0.02)])
    data = data + step * (side > 0)
    # Resampling left a dark line along the seam itself.
    mended = np.where(np.abs(side) < 0.008, np.nan, data)
    kept = np.isfinite(mended)
    filled = wide_blur(np.nan_to_num(mended), 0.008 * size) / np.maximum(wide_blur(kept.astype(float), 0.008 * size), 1e-3)
    return np.where(kept, data, filled)


def warm_dust(directory, name, nebula, field, instrument):
    """Relative brightness of warm dust, 0-1, on the FINE grid."""
    if instrument is DUST:
        path = directory / f"{name}.dust.{field}.fits"
        download(path, HIPS + "?" + urllib.parse.urlencode({
            "hips": DUST["id"], "width": FINE, "height": FINE, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
            "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
        data = np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1]
        low, high = np.percentile(data, 25), np.percentile(data, 99.7)
        return np.clip((data - low) / (high - low), 0, 1)
    if instrument is HERSCHEL:
        # WISE is saturated here. Herschel spans a factor of a thousand, so its logarithm is drawn.
        path = directory / f"{name}.herschel.{field}.fits"
        download(path, HIPS + "?" + urllib.parse.urlencode({
            "hips": HERSCHEL["id"], "width": 2 * FINE, "height": 2 * FINE, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
            "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
        data = np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1]
        # A few pixels at the very peak hold no value.
        y, x = np.indices(data.shape) - FINE
        core = np.hypot(x, y) < 0.12 * FINE
        data = np.where(core, np.maximum(data, -neighbours(-neighbours(data, 4).max(axis=0), 4).max(axis=0)), data)
        data = seamless(data, *NEBULAE[name]["seam"])
        low, high = np.percentile(data, 50), np.percentile(data, 99.9)
        warm = halved(np.log1p(60 * np.clip((data - low) / (high - low), 0, 1)) / math.log(61))
        return warm ** 1.5
    warm = without_stars(cells(survey(directory, name, WISE, nebula, field)[..., :1], FINE, 50)[..., 0], 0.35, 4)
    if "tint" in NEBULAE[name]:
        for star in NEBULAE[name].get("stars", []):
            warm = without_star(warm[..., None], nebula, field, *star, level=15)[..., 0]
    low, high = np.percentile(warm, NEBULAE[name].get("warm_black", 25)), np.percentile(warm, 99.7)
    return np.clip((warm - low) / (high - low), 0, 1)


def hydrogen(directory, name, nebula, field, size):
    """The glow of hydrogen alone, from a survey without stars: for nebulae too wide and faint for a photograph."""
    settings = NEBULAE[name]
    path = directory / f"{name}.hydrogen.{field}.fits"
    download(path, HIPS + "?" + urllib.parse.urlencode({
        "hips": settings.get("map", HALPHA)["id"], "width": size, "height": size, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
        "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
    data = np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1]
    for star in settings.get("stars", []):
        data = without_star(data[..., None], nebula, field, *star, level=15)[..., 0]
    if "median" in settings:
        data = np.median(neighbours(data, settings["median"]), axis=0)
    low, high = np.percentile(data, settings["black"]), np.percentile(data, 99.7)
    steps = ((np.arange(size) + 0.5) / size - 0.5) * field
    east, north = np.meshgrid(steps, steps)
    # Only the nebula itself: other glowing gas and Betelgeuse lie around it.
    middle, inner, outer = settings["around_only"]
    glow = np.clip((data - low) / (high - low), 0, 1.2) ** settings.get("power", 1.7) * smoothstep(outer, inner, np.hypot(north - middle[0], east - middle[1]))
    # Hydrogen's red with its fainter blue lines, which show in the brightest gas.
    depth = glow[..., None] * np.array(settings["tint"])
    if "reflected" in settings:
        strength, black, stars = settings["reflected"]
        blue = cells(survey(directory, name, DSS, nebula, field), FINE, 35)[..., 2:]
        for star in stars:
            blue = without_star(blue, nebula, field, *star)
        low, high = np.percentile(blue, black), np.percentile(blue, 99.7)
        blue = without_stars(blue[..., 0], 0.25, 5)[..., None]
        blue = np.clip((blue - low) / (high - low), 0, 1.2) * smoothstep(0.5 * field, 0.35 * field, np.hypot(north, east))[::size // FINE, ::size // FINE, None]
        depth = depth + strength * resized(blue, size) * np.array([0.42, 0.66, 1.0])
    return 1 - np.exp(-depth)


def prepare(directory, name, nebula):
    """Writes the pictures of a nebula's light and warm dust; returns its entry in the app."""
    settings = NEBULAE[name]
    field, size = settings["field"], settings.get("pixels", 1024)
    if "tint" in settings:
        image, coverage = hydrogen(directory, name, nebula, field, size), 1
    elif "dusty" in settings:
        image, coverage = 1 - np.exp(-resized(warm_dust(directory, name, nebula, field, WISE)[..., None], size) * np.array(settings["dusty"])), 1
    elif "image" not in settings:
        # Too wide for a photograph with free terms: the survey's plates, whose stars drop out in coarse cells.
        image, coverage = without_sky(cells(natural(survey(directory, name, DSS, nebula, field), settings.get("scattered")), FINE, 35), settings["black"]), 1
        for star in settings.get("stars", []):
            image = without_star(image, nebula, field, *star)
        image = 1 - (1 - np.clip(resized(image, size), 0, 1)) ** settings["stretch"]
    else:
        image, coverage = photograph(directory, settings["image"], nebula, field, 2 * size)
        image = starless(image, nebula, field, settings["stars"], settings.get("filaments"))
        image, coverage = (np.stack([halved(grid[..., c]) for c in range(grid.shape[2])], axis=-1) for grid in (image, coverage[..., None]))
        image = without_sky(image, settings["photo_black"], coverage[..., 0] > 0.9)
        # H-alpha filters miss hydrogen's fainter blue lines, whose share of the red light this adds.
        image[..., 1:] = np.maximum(image[..., 1:], image[..., :1] * np.array(settings.get("blue_lines", [0, 0])))
    if "glare" in settings:
        image[..., 1:] = np.minimum(image[..., 1:], image[..., :1] * np.array(settings["glare"]))
    if "golden" in settings:
        # The picture shows hydrogen in green; here it is gold, as in the other nebulae.
        image[..., 0] = np.maximum(image[..., 0], settings["golden"] * (image[..., 1] - 0.6 * image[..., 2]))
    if "grain" in settings:
        image = np.stack([wide_blur(image[..., c], settings["grain"]) for c in range(3)], axis=-1).clip(0, 1)
    if settings.get("surroundings"):
        image, coverage = continued(directory, name, nebula, field, image, coverage[..., 0]), 1
    steps = (np.arange(size) + 0.5) / size * 2 - 1
    image = np.clip(image * smoothstep(0.98, 0.72, np.hypot(*np.meshgrid(steps, steps)))[..., None] * coverage, 0, 0.97)
    instrument = {"herschel": HERSCHEL, "planck": DUST}.get(settings.get("warm"), WISE)
    steps = (np.arange(FINE) + 0.5) / FINE * 2 - 1
    warm = warm_dust(directory, name, nebula, field, instrument) * smoothstep(1, 0.8, np.hypot(*np.meshgrid(steps, steps)))
    # Square roots spend the picture's levels on the faint dust.
    Image.fromarray(np.round(np.sqrt(np.repeat(warm[..., None], 3, 2)) * 255).astype(np.uint8)[::-1, ::-1]).save(directory / f"{name}.warm.png")
    Image.fromarray((image * 255).astype(np.uint8)[::-1, ::-1]).save(directory / f"{name}.trace.png")
    if "image" not in settings:
        credit = (settings.get("map", HALPHA) if "tint" in settings else WISE if "dusty" in settings else DSS)["label"] + (f"; {DSS['label']}" if "reflected" in settings else "")
    else:
        source = ESO[settings["image"]]
        credit = f"{source['credit']} ({source.get('license', 'CC BY 4.0')}), {source.get('page') or 'https://www.eso.org/public/images/' + settings['image'] + '/'}"
    gain = {"gain": settings["gain"]} if "gain" in settings else {}
    return {"field_arcmin": field, **gain, "sources": list(dict.fromkeys([credit, instrument["label"]]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--only", help="Comma-separated nebula ids")
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=True)
    nebulae = {row["id"]: row["nebula"] for row in json.loads(OBJECTS.read_text())["objects"]}
    names = args.only.split(",") if args.only else list(NEBULAE)
    if unknown := set(names) - set(NEBULAE):
        sys.exit(f"No settings for {', '.join(sorted(unknown))}")
    VOLUMES.mkdir(exist_ok=True)
    # Downloads and numpy release the interpreter lock.
    with ThreadPoolExecutor(4) as pool:
        for name, result in zip(names, pool.map(lambda name: prepare(args.directory, name, nebulae[name]), names)):
            path = VOLUMES / f"{name}.json"
            # The gas stays until scripts/author-nebula-gas.py replaces it.
            gas = {key: value for key, value in json.loads(path.read_text()).items() if key == "gas"} if path.exists() else {}
            path.write_text(json.dumps({**result, **gas}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
