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
from astropy.wcs import WCS
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OBJECTS = ROOT / "src/data/overlays/nebulae/objects.json"
ADDITIONS = ROOT / "catalog-work/nebulae/additions.json"
VOLUMES = ROOT / "src/data/nebula-volumes"
FIELD_PIXELS = 1024
FINE = 256
HIPS = "https://alasky.cds.unistra.fr/hips-image-services/hips2fits"
DSS = {"id": "CDS/P/DSS2/color", "label": "Digitized Sky Survey 2 (STScI/NASA), colored by CDS"}
PLATES = {**DSS, "label": "Digitized Sky Survey 2, red and blue plates (STScI/NASA), served by CDS"}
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
# Fitted to 298 stars of Gaia DR3 to 1 arcsec (the picture is mirrored), to 213 to 0.2 arcsec, and to 139 to 3 arcsec.
ESO["noao-04494"] = {"ra": 303.0273, "dec": 38.3549, "width": 60.73, "credit": "T.A. Rector (NRAO/AUI/NSF and NOIRLab/NSF/AURA)",
                   "fit": [[0.05225, -56.57805, 0.562701], [-56.644751, -0.127638, 0.551929]],
                   "url": "https://storage.noirlab.edu/media/archives/images/large/noao-04494.jpg", "page": "https://noirlab.edu/public/images/noao-04494/",
                   "sha256": "28d1d557913b1a69a7c9cb1b5c64687921daadcdc09077494d43a4d398aa067d"}
ESO["noao-ic468"] = {"ra": 109.62, "dec": -13.217, "width": 16.64, "credit": "T.A. Rector (University of Alaska Anchorage) and NOIRLab/NSF/AURA",
                   "fit": [[-1.166923, -206.502641, 0.469372], [206.804081, -0.970884, 0.425831]],
                   "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ic468.jpg", "page": "https://noirlab.edu/public/images/noao-ic468/",
                   "sha256": "87acc2dbd3d39a3f88847e16309b7716e47699acc3af2efd594d64caf27fe156"}
ESO["noao-ic443block2"] = {"ra": 94.6, "dec": 22.6, "width": 121.22, "credit": "KPNO/NOIRLab/NSF/AURA/Tom Bash and John Fox/Adam Block",
                         "fit": [[10.287007, 26.439837, 0.389828], [-26.417514, 10.279884, 0.17939]],
                         "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ic443block2.jpg", "page": "https://noirlab.edu/public/images/noao-ic443block2/",
                         "sha256": "ea213b16789f28f632e3f37708b1dc55e704d233dce3921a9570dbb772d5f429"}
# Fitted to 181 stars of Gaia DR3 to 7 arcsec, and around Antares to 94 to 18 arcsec, both under two pixels.
ESO["simeis147-donatiello"] = {"ra": 84.75, "dec": 27.83, "width": 312.9, "credit": "Giuseppe Donatiello", "license": "CC0",
                             "fit": [[-10.957584, 0.129967, 0.58494], [-0.172094, -11.014065, 0.373695]],
                             "url": "https://upload.wikimedia.org/wikipedia/commons/1/10/Simeis_147_-_Sh2-240_%28Giuseppe_Donatiello%29.jpg", "page": "https://commons.wikimedia.org/wiki/File:Simeis_147_-_Sh2-240_(Giuseppe_Donatiello).jpg",
                             "sha256": "158d8ac09ea2bfe731ab13c795287baa2ed6fac1c76fe017171bd3fcd4bda434"}
ESO["eso0934a"] = {"ra": 246.9, "dec": -25.0, "width": 1951.27, "credit": "ESO/S. Guisard",
                 "fit": [[-1.755781, 0.154565, 0.808382], [-0.15355, -1.754315, 0.201187]],
                 "sha256": "479925c063381aa28c7bbc36177071d6927d6e0f2cbd698816203237af4ecc8c"}
# Fitted to 43 stars of Gaia DR3 to 0.03 arcsec. The Cat's Eye shows no stars but its own; it is matched to the wider picture heic0414b, which 37 stars place.
ESO["heic1310a"] = {"ra": 283.3962, "dec": 33.0291, "width": 2.1, "credit": "NASA, ESA, and C. Robert O’Dell (Vanderbilt University)",
                  "fit": [[-1603.942368, -333.029137, 0.509777], [332.54086, -1603.424292, 0.493482]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic1310a.jpg", "page": "https://esahubble.org/images/heic1310a/",
                  "sha256": "9ff71b3d9cc02a609e60fa8dec55e1803358a033011fbc4a0c8b9f586a46b7b6"}
ESO["heic0414a"] = {"ra": 269.639, "dec": 66.633, "width": 1.18, "credit": "ESA, NASA, HEIC and The Hubble Heritage Team (STScI/AURA)",
                  "fit": [[2426.770857, -1596.349733, 0.492301], [1595.599857, 2426.493989, 0.506492]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic0414a.jpg", "page": "https://esahubble.org/images/heic0414a/",
                  "sha256": "7c1b9a71f3cfcdfb49bce71ed03cc989e977158e4f28ea9efbd6612d21f272c0"}
# Fitted to Gaia DR3 stars: 24 to 0.05 arcsec, 58 to 0.01, 300 to 0.06 and 211 to 0.7.
ESO["heic1118a"] = {"ra": 306.8618, "dec": 37.3802, "width": 2.865, "credit": "NASA & ESA",
                  "fit": [[-363.932039, -1143.097369, 0.43003], [1143.856742, -363.852308, 0.401905]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic1118a.jpg", "page": "https://esahubble.org/images/heic1118a/",
                  "sha256": "67a3318669a987bc021f6e8397c51db2c3e7bc27ddcd6e3c44fbfba150acf00a"}
ESO["heic1907a"] = {"ra": 212.96691848, "dec": -51.44005198, "width": 1.385, "credit": "NASA, ESA, and STScI",
                  "fit": [[-2381.774569, -698.954533, 0.498787], [699.198899, -2381.684596, 0.52653]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic1907a.jpg", "page": "https://esahubble.org/images/heic1907a/",
                  "sha256": "c0e1a691d17e825d6f95df39706cb64d0041a7c620adfc5a329693633e793f01"}
ESO["opo9920a"] = {"ra": 168.78, "dec": -61.26, "width": 2.46, "credit": "Wolfgang Brandner (JPL/IPAC), Eva K. Grebel (Univ. Washington), You-Hua Chu (Univ. Illinois Urbana-Champaign), and NASA/ESA",
                 "fit": [[-877.438506, -1087.770318, 0.521346], [1086.934832, -878.568969, 0.468359]],
                 "url": "https://cdn.esahubble.org/archives/images/large/opo9920a.jpg", "page": "https://esahubble.org/images/opo9920a/",
                 "sha256": "2487c0b76cd3d5b84322fe0e2c70811d685cb1e5bb21e3150d86cc0d97287a7e"}
ESO["eso0837a"] = {"ra": 156.06, "dec": -57.78, "width": 32.64, "credit": "ESO",
                 "fit": [[-105.321235, -0.010444, 0.494152], [0.019277, -105.324768, 0.526864]],
                 "sha256": "2d898331fb45ab0990d674029470cfb7c0d9aacbc7fab2d0abfb60d8bb4a1fab"}
# Fitted to Gaia DR3 stars: 11 to 0.005 arcsec, 50 to 0.07, 72 to 0.4 and 124 to 0.3. The Pistol Star itself and 9 others place the Pistol Nebula to 0.09, as dust hides most stars there.
ESO["heic1912a"] = {"ra": 161.2648, "dec": -59.6844, "width": 0.674, "credit": "NASA, ESA, N. Smith (University of Arizona, Tucson), and J. Morse (BoldlyGo Institute, New York)",
                  "fit": [[-5099.299784, -10.434645, 0.505772], [15.502213, -5095.612562, 0.539769]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic1912a.jpg", "page": "https://esahubble.org/images/heic1912a/",
                  "sha256": "fd40239a7861f3fd19c95fcf6873cfaa851c38b0060fb4a0d96172844e85b629"}
ESO["potw1533a"] = {"ra": 287.8786, "dec": 16.8606, "width": 2.18, "credit": "ESA/Hubble & NASA. Acknowledgement: Judy Schmidt",
                  "fit": [[-1056.888426, 1169.926818, 0.505443], [-1170.614935, -1056.70633, 0.510309]],
                  "url": "https://cdn.esahubble.org/archives/images/large/potw1533a.jpg", "page": "https://esahubble.org/images/potw1533a/",
                  "sha256": "3da01683da2fc0c0cf4823a6c86c2c5eb927802133d2314011e011a81e0ff92f"}
ESO["noao-ttau"] = {"ra": 65.38, "dec": 19.475, "width": 34.07, "credit": "T. A. Rector/University of Alaska Anchorage, H. Schweiker/WIYN and NOIRLab/NSF/AURA",
                  "fit": [[0.081562, -100.909406, 0.606337], [101.289865, 0.548534, 0.303661]],
                  "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ttau.jpg", "page": "https://noirlab.edu/public/images/noao-ttau/",
                  "sha256": "fc41bd342f71dadf23164daab4beef3d83ee45af8987614645019e5a0240471b"}
ESO["eso1027a"] = {"ra": 285.474, "dec": -36.953, "width": 34.88, "credit": "ESO",
                 "fit": [[-98.546307, 0.015315, 0.518256], [0.003764, -98.546668, 0.450862]],
                 "sha256": "d3fdbf4e0d372b01c4f56919d0117543cbf97d642d6f9b5196ae807b79890dcc"}
ESO["opo9733a"] = {"ra": 266.5635, "dec": -28.834328, "width": 0.64, "credit": "Don F. Figer (UCLA), and NASA/ESA",
                 "fit": [[-3780.228952, 3820.338521, 0.510261], [-3820.338521, -3780.228952, 0.59857]],
                 "url": "https://cdn.esahubble.org/archives/images/large/opo9733a.jpg", "page": "https://esahubble.org/images/opo9733a/",
                 "sha256": "810e7c163ff9f99c60f338640ee5923ff69f479d316ed7180d8f0869b684ebff"}
# Fitted to 52 stars of Gaia DR3 to 0.1 arcsec, and to 89 stars of DSS2 to 4.3 arcsec, under a pixel.
ESO["gemini0505a"] = {"ra": 65.489, "dec": 28.443, "width": 4.86, "credit": "International Gemini Observatory/Club d’astronomie",
                    "fit": [[-708.157107, -1.601702, 0.582581], [1.47371, -707.824654, 0.611178]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/gemini0505a.jpg", "page": "https://noirlab.edu/public/images/gemini0505a/",
                    "sha256": "b2f5b02086060eed73ac913cc21478852ca644bf854ddf9d762875b2e6b528a5"}
ESO["vdb105-bok"] = {"ra": 246.4, "dec": -24.0, "width": 130.19, "credit": "Ivan Bok",
                   "fit": [[-0.048789, 26.404523, 0.500895], [-26.408198, -0.045856, 0.402675]],
                   "url": "https://upload.wikimedia.org/wikipedia/commons/b/b5/VdB_105_and_106.jpg", "page": "https://commons.wikimedia.org/wiki/File:VdB_105_and_106.jpg",
                   "sha256": "b567d5f30342911aa7a013ddb55ff4d4b46c08e3a1d0b25d662cc2d97410493b"}
# Fitted to Gaia DR3 stars: 421 to 0.3 arcsec, 155 to 0.11, 228 to 0.07, 15 to 0.09, 86 to 0.08, 162 to 0.4 and 28 to 0.3.
ESO["noaoann09008a"] = {"ra": 112.2644, "dec": 13.2545, "width": 36.17, "credit": "T.A. Rector (University of Alaska Anchorage), H. Schweiker and NOIRLab/NSF/AURA",
                      "fit": [[-0.033651, -95.053965, 0.499956], [95.418721, 0.425812, 0.498146]],
                      "url": "https://storage.noirlab.edu/media/archives/images/large/noaoann09008a.jpg", "page": "https://noirlab.edu/public/images/noaoann09008a/",
                      "sha256": "d80d766b9bc9d856ba55dbd0eab4981ac183a93d4344609d6230309e10cf7a5f"}
ESO["noirlab2530a"] = {"ra": 258.416, "dec": -37.1016, "width": 5.82, "credit": "International Gemini Observatory/NOIRLab/NSF/AURA. Image Processing: J. Miller & M. Rodriguez (International Gemini Observatory/NSF NOIRLab), T.A. Rector (University of Alaska Anchorage/NSF NOIRLab), M. Zamani (NSF NOIRLab)",
                     "fit": [[-590.569189, 0.897335, 0.498237], [-0.955634, -590.871033, 0.348071]],
                     "url": "https://storage.noirlab.edu/media/archives/images/large/noirlab2530a.jpg", "page": "https://noirlab.edu/public/images/noirlab2530a/",
                     "sha256": "015460ef1d306ee4a2ef437161d2fc595c6068a0d7059a76661e5dacc2e0d708"}
ESO["heic0101a"] = {"ra": 244.3057, "dec": -51.9861, "width": 1.778, "credit": "NASA, ESA and the Hubble Heritage Team (STScI/AURA)",
                  "fit": [[329.973586, 1905.100547, 0.501774], [-1903.759921, 328.739076, 0.332596]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic0101a.jpg", "page": "https://esahubble.org/images/heic0101a/",
                  "sha256": "51e2bbc9e2cf827cc10bf33e692b8ca06bdac4a78bd6b854d2b43d3b4ec6ebe7"}
ESO["heic9910a"] = {"ra": 112.2953, "dec": 20.912, "width": 1.254, "credit": "NASA, ESA, Andrew Fruchter (STScI), and the ERO team (STScI + ST-ECF)",
                  "fit": [[2686.012854, -548.633088, 0.500563], [562.66029, 2682.864839, 0.506261]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic9910a.jpg", "page": "https://esahubble.org/images/heic9910a/",
                  "sha256": "d801ee0d77bf259342e69ce1183ae4be601e537129d940c87eb1de15af2e655c"}
ESO["heic0515a"] = {"ra": 83.633, "dec": 22.0145, "width": 6.407, "credit": "NASA, ESA and Allison Loll/Jeff Hester (Arizona State University). Acknowledgement: Davide De Martin (ESA/Hubble)",
                  "fit": [[-536.82892, 0.600019, 0.522151], [-0.764454, -536.239372, 0.506675]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic0515a.jpg", "page": "https://esahubble.org/images/heic0515a/",
                  "sha256": "43b4ea82bbb50686697634e7cc212e06b0f501d26a9ce2ec5619504840ea4345"}
ESO["heic0609a"] = {"ra": 350.8588, "dec": 58.8149, "width": 8.544, "credit": "NASA, ESA, and the Hubble Heritage (STScI/AURA)-ESA/Hubble Collaboration. Acknowledgement: Robert A. Fesen (Dartmouth College, USA) and James Long (ESA/Hubble)",
                  "fit": [[-402.334759, -3.363939, 0.499359], [3.319328, -402.391516, 0.359609]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic0609a.jpg", "page": "https://esahubble.org/images/heic0609a/",
                  "sha256": "4601a43e82138bcb1f739118267980973348d345bfd177f42fb26988e8f07af9"}
ESO["noao0706b"] = {"ra": 52.2659, "dec": 31.2842, "width": 34.83, "credit": "T.A. Rector/University of Alaska Anchorage, H. Schweiker/WIYN and NOIRLab/NSF/AURA",
                  "fit": [[-98.699582, -0.357077, 0.541239], [-0.106427, -98.318771, 0.653572]],
                  "url": "https://storage.noirlab.edu/media/archives/images/large/noao0706b.jpg", "page": "https://noirlab.edu/public/images/noao0706b/",
                  "sha256": "ed9a745764a168475274877849bb82cd4ea8b9d2be50c881fa2b7818ff796250"}
ESO["noao-n2023block"] = {"ra": 85.4262, "dec": -2.2495, "width": 14.29, "credit": "KPNO/NOIRLab/NSF/AURA/Adam Block",
                        "fit": [[-235.771029, -47.496386, 0.38224], [47.065505, -235.605853, 0.224583]],
                        "url": "https://storage.noirlab.edu/media/archives/images/large/noao-n2023block.jpg", "page": "https://noirlab.edu/public/images/noao-n2023block/",
                        "sha256": "97bc2158d7d7b81c64b3fb088021414a61c30cc2fde99f912acd643cbb45e332"}
# Fitted to Gaia DR3 stars: 5 to 0.05 arcsec, 8 to 0.03 and 14 to 0.05. The last three show hardly any other stars: rotation and scale are the publisher's, pinned to the central star.
ESO["opo9738a"] = {"ra": 256.40796, "dec": -10.14255, "width": 0.9685, "credit": "Bruce Balick (University of Washington), Vincent Icke (Leiden University, The Netherlands), Garrelt Mellema (Stockholm University), and NASA/ESA",
                 "fit": [[1427.749624, -3249.723317, 0.494388], [3249.723317, 1427.749624, 0.279164]],
                 "url": "https://cdn.esahubble.org/archives/images/large/opo9738a.jpg", "page": "https://esahubble.org/images/opo9738a/",
                 "sha256": "ae5be42538c84abdf23b64a4da77a7cc64ada855ea0db36108b600905f6680a7"}
ESO["opo0309a"] = {"ra": 315.5778, "dec": 36.6941, "width": 1.4345, "credit": "NASA/ESA and The Hubble Heritage Team (STScI/AURA)",
                 "fit": [[336.163685, 2372.782221, 0.485966], [-2372.782221, 336.163685, 0.2903]],
                 "url": "https://cdn.esahubble.org/archives/images/large/opo0309a.jpg", "page": "https://esahubble.org/images/opo0309a/",
                 "sha256": "c9ee03568b2d7017d04fa3a58f0351c74d03f19b7c8dd67d5bfd00e642c51756"}
ESO["potw1705a"] = {"ra": 115.5692, "dec": -14.7163, "width": 1.1728, "credit": "ESA/Hubble & NASA. Acknowledgement: Judy Schmidt",
                  "fit": [[-2038.798649, -2106.091984, 0.500979], [2106.091984, -2038.798649, 0.458533]],
                  "url": "https://cdn.esahubble.org/archives/images/large/potw1705a.jpg", "page": "https://esahubble.org/images/potw1705a/",
                  "sha256": "d0924330647354988b011d33a79bc590aecd957ceb384d0bef926642fba5b61e"}
ESO["opo9607a"] = {"ra": 204.8963, "dec": -67.3812, "width": 0.41, "credit": "Raghvendra Sahai and John Trauger (JPL), the WFPC2 science team, and NASA/ESA",
                 "fit": [[7623.715848, 3490.409633, 0.502531], [-3490.409633, 7623.715848, 0.476869]],
                 "url": "https://cdn.esahubble.org/archives/images/large/opo9607a.jpg", "page": "https://esahubble.org/images/opo9607a/",
                 "sha256": "7f50edca85f5c24bb7dfc5dec0c5f7b81afbb30a60e8ed9676639a4213310a3f"}
ESO["heic0408a"] = {"ra": 94.9927, "dec": -10.6374, "width": 0.52, "credit": "NASA/ESA, Hans Van Winckel (Catholic University of Leuven, Belgium) and Martin Cohen (University of California, USA)",
                  "fit": [[3305.525741, 5725.338529, 0.501773], [-5725.338529, 3305.525741, 0.369959]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic0408a.jpg", "page": "https://esahubble.org/images/heic0408a/",
                  "sha256": "bf922e3303ebb7c6279f83038afdb57a914a7cb52c0bad1ca90096cdc69dae85"}
ESO["opo9815a"] = {"ra": 259.0878, "dec": -59.4898, "width": 0.1, "credit": "Matt Bobrowsky, Orbital Sciences Corporation and NASA/ESA",
                 "fit": [[-34377.467708, -0.0, 0.478551], [0.0, -34377.467708, 0.4816]],
                 "url": "https://cdn.esahubble.org/archives/images/large/opo9815a.jpg", "page": "https://esahubble.org/images/opo9815a/",
                 "sha256": "40d8241be63f3fd9354a57b45ec5ca971460ab8ad0455f7df99c5b2644231995"}
# Fitted to 75 stars of Gaia DR3, to 0.06 arcsec.
ESO["eso1343a"] = {"ra": 119.2139, "dec": -59.1254, "width": 7.073, "credit": "ESO",
                 "fit": [[-486.035201, -0.004666, 0.451091], [-0.131371, -486.044649, 0.524052]],
                 "sha256": "23ff8bcfb25ddae5b3803bb53e17a04bbdd51d4432d88607551f3ea8ebc596bf"}
# The publisher's rotation and scale, pinned to the supernova.
ESO["heic0704a"] = {"ra": 83.866625, "dec": -69.269778, "width": 0.14, "up": 6, "credit": "NASA, ESA, and R. Kirshner (Harvard-Smithsonian Center for Astrophysics)",
                    "url": "https://cdn.esahubble.org/archives/images/large/heic0704a.jpg", "page": "https://esahubble.org/images/heic0704a/",
                    "sha256": "1ad029641101d271d87e6ee3c041c970c3f45d2ab60f5a39300840bb4f5c7ea8"}
# Fitted to Gaia DR3 stars: 170 to 0.11 arcsec, 48 to 0.06, 129 to 0.44 and 31 to 0.26.
ESO["noirlab2624a"] = {"ra": 13.29683, "dec": 67.50121, "width": 4.3563, "credit": "International Gemini Observatory/NOIRLab/NSF/AURA. Acknowledgment: PI: T. Cunningham (Center for Astrophysics | Harvard & Smithsonian). Image Processing: J. Miller & M. Rodriguez (International Gemini Observatory/NSF NOIRLab), T.A. Rector (University of Alaska Anchorage/NSF NOIRLab), D. de Martin & M. Zamani (NSF NOIRLab)",
                     "fit": [[777.064544, -137.268366, 0.500837], [137.064105, 777.002231, 0.535851]],
                     "url": "https://storage.noirlab.edu/media/archives/images/large/noirlab2624a.jpg", "page": "https://noirlab.edu/public/images/noirlab2624a/",
                     "sha256": "3035ae2d037396fca2251b4f480e94c8cb5184aeed0285fc8181016f1a968685"}
ESO["heic0405a"] = {"ra": 106.02009, "dec": -3.8474, "width": 2.4049, "credit": "NASA, the Hubble Heritage Team (AURA/STScI) and ESA",
                  "fit": [[-940.274956, -1076.509727, 0.540968], [1076.037698, -940.4462, 0.535756]],
                  "url": "https://cdn.esahubble.org/archives/images/large/heic0405a.jpg", "page": "https://esahubble.org/images/heic0405a/",
                  "sha256": "36c89d1d31863c44be64d1644974e9fa2a0548b6be1a3fdb0c91e96967d632c0"}
ESO["noao-vdb152"] = {"ra": 333.19138, "dec": 70.19457, "width": 23.4996, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                    "fit": [[146.316895, 0.688804, 0.231417], [-0.642643, 146.26302, 0.334718]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/noao-vdb152.jpg", "page": "https://noirlab.edu/public/images/noao-vdb152/",
                    "sha256": "f5b365e11b3e71796ce55edca82b1a6c6f16d76585699172ca1a8c9d7928edac"}
ESO["noao-vdb141"] = {"ra": 319.27175, "dec": 68.24987, "width": 17.7218, "credit": "KPNO/NOIRLab/NSF/AURA/T.A. Rector (University of Alaska Anchorage) & H. Schweiker (WIYN)",
                    "fit": [[194.157023, 0.515766, 0.673466], [0.392489, 193.349839, 0.211283]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/noao-vdb141.jpg", "page": "https://noirlab.edu/public/images/noao-vdb141/",
                    "sha256": "ae4de3e2bf65ea8b6ebd57615cda6aa5a50756920fc7d07779e71730404e4432"}
# Fitted to Gaia DR3 stars: 142 to 0.59 arcsec, 68 to 0.3 and 53 to 0.35.
ESO["noao-ic426"] = {"ra": 84.10083, "dec": -0.36169, "width": 35.882, "credit": "T. A. Rector/University of Alaska Anchorage, H. Schweiker/WIYN and NOIRLab/NSF/AURA",
                   "fit": [[-95.838246, -0.377444, 0.587632], [-0.07818, -95.434333, 0.234498]],
                   "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ic426.jpg", "page": "https://noirlab.edu/public/images/noao-ic426/",
                   "sha256": "3406e9b1e63dec5d76499d997732ee7993f3840fbb2adf182e719870f40ed47d"}
# Fitted to 60 stars of Gaia DR3, to 0.5 arcsec.
ESO["noao-vdb24"] = {"ra": 57.265, "dec": 38.886, "width": 17.66, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                     "fit": [[194.630529, 0.793985, 0.179353], [-0.72014, 194.648108, 0.051319]],
                     "url": "https://storage.noirlab.edu/media/archives/images/large/noao-vdb24.jpg", "page": "https://noirlab.edu/public/images/noao-vdb24/",
                     "sha256": "4ecd5652c2855ec7e7085df33ac4e1cd0a73afdc1b03fa818f0362ec15215c86"}
ESO["noao-mwp1"] = {"ra": 319.32438, "dec": 34.15754, "width": 16.5346, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                  "fit": [[-207.900142, 0.326976, 0.410744], [-0.39543, -207.902708, 0.541524]],
                  "url": "https://storage.noirlab.edu/media/archives/images/large/noao-mwp1.jpg", "page": "https://noirlab.edu/public/images/noao-mwp1/",
                  "sha256": "fd7a1a0d3f01cd6ad6d5faea7e331f0522309817bd1588c159236d3a4bb31d8e"}
# Fitted to 172 to 238 stars of Gaia DR3, to 0.3 to 2.3 arcsec; the Owl to 22.
ESO["noao-04493"] = {"ra": 100.267, "dec": 9.727, "width": 55.7363, "credit": "T.A. Rector (NRAO/AUI/NSF and NOIRLab/NSF/AURA) and B.A. Wolpa (NOIRLab/NSF/AURA)",
                     "fit": [[-61.714593, 0.215395, 0.500488], [-0.286277, -61.633941, 0.513103]],
                     "url": "https://storage.noirlab.edu/media/archives/images/large/noao-04493.jpg", "page": "https://noirlab.edu/public/images/noao-04493/",
                     "sha256": "6fc711433089f973472855211515258786d6fc4ac99be5b034c05bfc571431b6"}
ESO["noao0702a"] = {"ra": 350.175, "dec": 61.28, "width": 35.7738, "credit": "T.A. Rector (University of Alaska Anchorage), H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                    "fit": [[96.254666, 0.514264, 0.53833], [-0.055619, 95.933766, 0.557932]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/noao0702a.jpg", "page": "https://noirlab.edu/public/images/noao0702a/",
                    "sha256": "b5bbfd9c7c181ca3954a6e5e7234e6653e5afce79012113f39ecdd30b84d3f5f"}
ESO["eso1003a"] = {"ra": 259.992, "dec": -35.963, "width": 30.7044, "credit": "ESO",
                   "fit": [[-111.966089, 0.026157, 0.572273], [-0.019562, -111.96763, 0.54803]],
                   "sha256": "83fd969c3073501f1eb81b29cac5e2166d7ee4cd1f2b296012609bb4d7740da6"}
ESO["noirlab2221a"] = {"ra": 261.252, "dec": -34.208, "width": 95.0904, "credit": "CTIO/NOIRLab/DOE/NSF/AURA, T.A. Rector (University of Alaska Anchorage/NSF NOIRLab), J. Miller (Gemini Observatory/NSF NOIRLab), M. Zamani & D. de Martin (NSF NOIRLab)",
                       "fit": [[-36.151131, -0.012003, 0.500217], [0.009749, -36.150817, 0.414626]],
                       "url": "https://storage.noirlab.edu/media/archives/images/large/noirlab2221a.jpg", "page": "https://noirlab.edu/public/images/noirlab2221a/",
                       "sha256": "5f8bc9f130e2ed5528dd2f8effbb2005e91e729c15abebde14229c226bf788c0"}
ESO["eso1425a"] = {"ra": 168.462, "dec": -61.219, "width": 60.8145, "credit": "ESO/G. Beccari",
                   "fit": [[-56.531858, 0.398226, 0.50036], [-0.399541, -56.512728, 0.266625]],
                   "sha256": "b9ac00c392f778cc59589e38b47cd7778418afd37e345b9642f7760314fb7d8c"}
ESO["noao0310a"] = {"ra": 168.567, "dec": 55.013, "width": 17.0233, "credit": "Karen Kwitter (Williams College), Ron Downes (STScI), You-Hua Chu (University of Illinois) and NOIRLab/NSF/AURA",
                    "fit": [[-201.692207, -10.423032, 0.773526], [10.34995, -201.717876, 0.320622]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/noao0310a.jpg", "page": "https://noirlab.edu/public/images/noao0310a/",
                    "sha256": "9da3dee5deb814c573d4ead6bfc36eb0027e3954f6a2fa458ea2d4b3aa421d2f"}
ESO["noao-m76block"] = {"ra": 25.455, "dec": 51.615, "width": 12.3342, "credit": "KPNO/NOIRLab/NSF/AURA/Adam Block",
                        "fit": [[-277.800069, 22.953325, 0.869195], [-23.260831, -277.664709, 0.154018]],
                        "url": "https://storage.noirlab.edu/media/archives/images/large/noao-m76block.jpg", "page": "https://noirlab.edu/public/images/noao-m76block/",
                        "sha256": "126e578f4f6f11c7d38257a71bb00b9eef3a2bdc6b15306f01a1bdf2e2746983"}
# Placed by the three stars that a picture by the Webb telescope (weic2207b) shows as well, itself fitted to 18 stars of Gaia DR3; to 0.1 arcsec.
ESO["opo9839a"] = {"ra": 151.75704, "dec": -40.43643, "width": 1.5455, "credit": "The Hubble Heritage Team (STScI/AURA/NASA/ESA)",
                   "fit": [[722.80866, -2103.58927, 0.55008], [2103.58927, 722.80866, 0.346135]],
                   "url": "https://cdn.esahubble.org/archives/images/large/opo9839a.jpg", "page": "https://esahubble.org/images/opo9839a/",
                   "sha256": "06dec9b5cb5d458d7f7de6579294107b5aedee4bf1bd5ca41b4577f731e6076a"}
# The published center agrees with the central star to 0.1 arcsec.
ESO["eso1731a"] = {"ra": 316.045042, "dec": -11.3635, "width": 1.21, "up": 0, "credit": "ESO/J. Walsh",
                   "sha256": "76cf72080bde7093b3da3af3a7ddfeccbd8f09fb43905b3aaf62376a1ae4caf0"}
# Fitted to 43 stars of Gaia DR3, to 0.12 arcsec, and to 255, to 0.9 arcsec.
ESO["eso1902a"] = {"ra": 205.172, "dec": -19.882, "width": 6.7598, "credit": "ESO",
                   "fit": [[-508.672308, 0.102035, 0.502255], [0.043114, -508.631685, 0.516518]],
                   "sha256": "d683c42fb62110fc9efe95ba3eb1ae3ba6fa113eaa8f604f98e5d30f0b3c601f"}
ESO["noao-puwe1"] = {"ra": 94.891, "dec": 55.612, "width": 36.5036, "credit": "T.A. Rector (University of Alaska Anchorage/NSF NOIRLab) and H. Schweiker (NOIRLab/NSF/AURA)",
                     "fit": [[0.280735, -94.16836, 0.518089], [94.178554, 0.311729, 0.406653]],
                     "url": "https://storage.noirlab.edu/media/archives/images/large/noao-puwe1.jpg", "page": "https://noirlab.edu/public/images/noao-puwe1/",
                     "sha256": "a7f76cc823960812fd9f233c3acd7e7258735f4c25b38eb0c7cc9e07349766b0"}
ESO["noao-sh2-68"] = {"ra": 276.28263, "dec": 0.8176, "width": 21.5585, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                    "fit": [[0.599925, 159.455476, 0.340539], [-159.466255, 0.588522, 0.293644]],
                    "url": "https://storage.noirlab.edu/media/archives/images/large/noao-sh2-68.jpg", "page": "https://noirlab.edu/public/images/noao-sh2-68/",
                    "sha256": "19e8b0a01fcd22424c05f33fe8efdd99c43ee9d6f8f66f68cc4d2a5d61592599"}
# Fitted to 136, 68 and 275 stars of Gaia DR3, to 0.4, 0.4 and 1 arcsec. The full-size Running Chicken has 1.5 billion pixels; this copy has 4000 across.
ESO["noao-ngc281"] = {"ra": 13.271195, "dec": 56.52557, "width": 38.91, "credit": "T.A. Rector (University of Alaska Anchorage) and WIYN/AURA/NSF",
                      "fit": [[-88.335697, 1.252339, 0.415879], [-1.368015, -88.20345, 0.785062]],
                      "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ngc281.jpg", "page": "https://noirlab.edu/public/images/noao-ngc281/",
                      "sha256": "fa03fdbd1d1a82a231b93f5112bebd9ec37cdcc36407dc666851157a7d5399e7"}
ESO["noao-sh2-155"] = {"ra": 344.403701, "dec": 62.410333, "width": 36.48, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                       "fit": [[0.153167, -94.245633, 0.6831], [94.597185, 0.594991, 0.430381]],
                       "url": "https://storage.noirlab.edu/media/archives/images/large/noao-sh2-155.jpg", "page": "https://noirlab.edu/public/images/noao-sh2-155/",
                       "sha256": "d04581ae78ca3a22cf72b6a83bb6c95bdda8cb97325c43af4ab32c2ba29cd595"}
ESO["eso2320a"] = {"ra": 173.800094, "dec": -63.175168, "width": 150.0, "credit": "ESO/VPHAS+ team. Acknowledgement: CASU",
                   "fit": [[-22.917903, -0.000279, 0.499976], [0.00054, -22.918336, 0.439979]],
                   "url": "https://cdn.eso.org/images/publicationjpg/eso2320a.jpg", "page": "https://www.eso.org/public/images/eso2320a/",
                   "sha256": "1f4ce7be6841a3c73a0b4940f9952a0636ab0c85b4b3958daa997665d71bf371"}
# The publisher's astrometry, checked against DSS2 in 16 tiles: 2.5, 4.5 and 1 arcsec, about a pixel.
ESO["noao-ngc7380"] = {"ra": 342.098892, "dec": 58.226075, "width": 38.07, "credit": "T.A. Rector (University of Alaska Anchorage) and H. Schweiker (WIYN and NOIRLab/NSF/AURA)",
                       "fit": [[-0.088695, -90.297218, 0.218226], [90.297218, -0.088695, 0.650682]],
                       "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ngc7380.jpg", "page": "https://noirlab.edu/public/images/noao-ngc7380/",
                       "sha256": "d1cc6d1101801e8825b93c3b8984fed35a882505d88f253b223fba7d931003cf"}
ESO["noao-ic5146wideblock"] = {"ra": 328.285349, "dec": 47.231135, "width": 96.44, "credit": "KPNO/NOIRLab/NSF/AURA/Adam Block",
                               "fit": [[-35.39954, 4.176087, 0.296825], [-4.176087, -35.39954, 0.38206]],
                               "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ic5146wideblock.jpg", "page": "https://noirlab.edu/public/images/noao-ic5146wideblock/",
                               "sha256": "652f0542a95ed1a41911b08b6b36efd398eb90cc76f8a0fa83125ef252566cab"}
ESO["eso2019a"] = {"ra": 11.766237, "dec": -11.871898, "width": 7.0, "credit": "ESO",
                   "fit": [[492.454199, -0.391171, 0.501109], [0.065638, 491.764338, 0.504585]],
                   "sha256": "70c48858fcbc06ec2fa340306e0ae0c3541a945765fec92740902b104914ae70"}
# The publisher's astrometry, moved by 0.3 arcsec onto 34 stars of Gaia DR4.
ESO["noao-ngc1491"] = {"ra": 60.891885, "dec": 51.423469, "width": 26.85, "credit": "T.A. Rector (University of Alaska Anchorage), H. Schweiker & S. Pakzad (NOIRLab/NSF/AURA)",
                       "fit": [[-0.232397, 127.959376, 0.737674], [-128.017625, -0.232503, 0.402829]],
                       "url": "https://storage.noirlab.edu/media/archives/images/large/noao-ngc1491.jpg", "page": "https://noirlab.edu/public/images/noao-ngc1491/",
                       "sha256": "af3e90c67e4a452ac0e233176c15db2fb0dac125527e6797f264a0a23f052fc7"}
# Fitted to 308 stars of Gaia DR3, to 0.35 arcsec.
ESO["eso1207a"] = {"ra": 159.3, "dec": -58.63, "width": 26.43, "credit": "ESO",
                   "fit": [[-130.061627, 0.207809, 0.725574], [-0.224325, -130.059903, 0.423347]],
                   "sha256": "4771f06e286a16bf619ae3a5809a3fdf9729db2fc852fbf2341fedf7782ec922"}
# Fitted to 380 stars of Gaia DR3, to 0.35 arcsec. Only its colors are used, for the card's invented ones.
ESO["roman-ngc3324"] = {"ra": 159.3, "dec": -58.63, "width": 30.04, "credit": "NASA, STScI, Caltech/IPAC; J. DePasquale, A. Pagan (STScI), R. Hurt (Caltech/IPAC), D. Fadda (STScI), M. Rizzo (NASA-GSFC)", "license": "public domain",
                        "fit": [[-112.690311, -20.004846, 0.615306], [20.001292, -112.68984, 0.479792]],
                        "url": "https://commons.wikimedia.org/wiki/Special:FilePath/Gabriela_Mistral_Nebula_(NGC_3324)_close-up_(Nancy_Grace_Roman_Space_Telescope).jpg?width=2048",
                        "page": "https://science.nasa.gov/asset/roman/carina-nebula-complex/",
                        "sha256": "3933570657580f15cb5e95f779018c4eba85753a86a89f29158c5bf0ac8f5d16"}
# Matched to the Chandra Data Archive's color map of the sky; seven point sources agree to about an arcsecond.
ESO["chandra-g292"] = {"ra": 171.1, "dec": -59.265, "width": 11.444, "credit": "NASA/CXC/Penn State/S. Park et al.", "license": "public domain",
                       "fit": [[-300.399134, 0.097868, 0.62343], [-0.097868, -300.399134, 0.493511]],
                       "url": "https://chandra.harvard.edu/photo/2007/g292/g292_xray.tif", "page": "https://chandra.harvard.edu/photo/2007/g292/more.html",
                       "sha256": "40338917860868380bed9324e2cfa9d5516ed3ed9d5f72a0c89b7f43abab79cc"}
# Fitted to 184 stars of Gaia DR3, to 1.5 arcsec.
ESO["sh2-308-delillo"] = {"ra": 103.5543, "dec": -23.9283, "width": 62.46, "credit": "Jim DeLillo", "license": "CC BY-SA 4.0",
                          "fit": [[0.306253, -55.018666, 0.4856], [55.019346, 0.298066, 0.499181]],
                          "url": "https://upload.wikimedia.org/wikipedia/commons/d/df/SH2-308.jpg", "page": "https://commons.wikimedia.org/wiki/File:SH2-308.jpg",
                          "sha256": "d5c755ad1e0ea7058d469ff411d56c2d90efa626be05efa9098ee031131a8ab3"}
# Through an oxygen filter, its stars already removed. Fitted to 481 stars of Tycho-2 that left specks, to 1 arcsec.
ESO["cta1-jackson"] = {"ra": 2.176, "dec": 72.886, "width": 200.08, "credit": "Sean Jackson, data provided by Hunting Horn",
                       "fit": [[11.470165, 12.797008, 0.500079], [-12.797979, 11.471078, 0.418801]],
                       "url": "https://cdn.astrobin.com/thumbs/BkU9kqbEPhX2_2560x0_esdlMP5Y.jpg", "page": "https://app.astrobin.com/i/wfszad",
                       "sha256": "111402feb02f8df97ddda4b5439963d826a7e537b756ecda8231acdea7e2d3f4"}
# Fitted to 171 stars of Gaia DR3 within some three degrees of Sadr, to 9 arcsec, two pixels. Only good there: the lens bends the edges.
ESO["cygnus-donatiello"] = {"ra": 305.3, "dec": 40.0, "width": 834.1, "credit": "Giuseppe Donatiello", "license": "CC0",
                            "fit": [[-4.132625, -0.024276, 0.681337], [0.023374, -4.111133, 0.549274]],
                            "url": "https://upload.wikimedia.org/wikipedia/commons/9/9a/Inside_Cygnus_%28Giuseppe_Donatiello%29.jpg", "page": "https://commons.wikimedia.org/wiki/File:Inside_Cygnus_(Giuseppe_Donatiello).jpg",
                            "sha256": "c139180a8feaab92c4fe3389cee8d833552d6fa7522d90df45554afaa8e16915"}
# Visible light in gray, radio waves in orange and X-rays in blue. Fitted to 63 stars of Gaia DR3, to 1.4 arcsec, under a pixel.
ESO["w28-keohane"] = {"ra": 270.1, "dec": -23.4, "width": 54.03, "credit": "ROSAT X-ray: NASA/ROSAT; Optical: NOAO/CTIO/P.F. Winkler et al.; Radio: NSF/NRAO/VLA/G. Dubner et al.", "license": "public domain",
                      "fit": [[-63.668981, 0.315772, 0.582315], [-0.066023, -63.566765, 0.45459]],
                      "url": "https://chandra.si.edu/photo/2008/w28/w28_rosat_optical_radio.jpg", "page": "https://chandra.si.edu/photo/2008/w28/more.html",
                      "sha256": "8fd5a1ffdb430534b81de302b65146c6c2a66692259c8b18e3d28226589cc9ea"}
# Fitted to 278 stars of Gaia DR3 in the visible-light picture of the same frame, to 0.33 arcsec, then moved by 3 arcsec so that the neutron star lies on its measured place.
ESO["chandra-rcw103"] = {"ra": 244.37, "dec": -51.03, "width": 23.87, "credit": "NASA/CXC/University of Amsterdam/N. Rea et al.", "license": "public domain",
                         "fit": [[-143.992239, 0.229203, 0.553749], [-0.253786, -144.302691, 0.472442]],
                         "url": "https://chandra.si.edu/photo/2016/rcw103/rcw103_xray.tif", "page": "https://chandra.si.edu/photo/2016/rcw103/more.html",
                         "sha256": "43a56fd71d0ee569947c9396651221bec5bbf32e108cdb681df086de859f1b29"}
# Fitted to 601 stars of Gaia DR3, to 2.5 arcsec, one pixel.
ESO["perez-ngc6188"] = {"ra": 249.98, "dec": -48.52, "width": 85.46, "credit": "ESO/J. Pérez",
                        "fit": [[-40.166952, 2.034701, 0.499618], [-2.044734, -40.179603, 0.748923]],
                        "url": "https://cdn.eso.org/images/large/perez-ngc6188.jpg",
                        "sha256": "453bca42c0a33b6d91eb5484223f352be78eb00a9e8b250ecf8b7c49c9234b9a"}
# Sulfur in red, hydrogen in green and oxygen in blue. Fitted to 372 stars of Gaia DR3, to 1.7 arcsec. Only its colors are used, for the card's invented ones.
ESO["ngc6188-barba"] = {"ra": 249.98, "dec": -48.52, "width": 73.86, "credit": "R. Barbá", "license": "CC BY 3.0",
                        "fit": [[-46.539187, -0.248882, 0.478055], [0.255969, -46.550703, 0.468153]],
                        "url": "https://upload.wikimedia.org/wikipedia/commons/3/3b/Rgb-ngc6193.jpg", "page": "https://commons.wikimedia.org/wiki/File:Rgb-ngc6193.jpg",
                        "sha256": "eded4a49b62dd0b3bea77d296ec6a3d7623d98a2ae68ed6b0dcc3ab397fef0a2"}
# The whole nebula in natural colors. Fitted to 72 stars of Gaia DR3, to 1.9 arcsec, under a pixel.
ESO["ngc7822-frenzl"] = {"ra": 0.76, "dec": 66.68, "width": 221.02, "credit": "Carsten Frenzl", "license": "CC BY 2.0",
                         "fit": [[-15.542381, 0.595786, 0.48888], [-0.595905, -15.543087, 0.776824]],
                         "url": "https://upload.wikimedia.org/wikipedia/commons/2/29/NGC_7822_%2851650665542%29.jpg", "page": "https://commons.wikimedia.org/wiki/File:NGC_7822_(51650665542).jpg",
                         "sha256": "01af0e37c2c3b2a6cb92f007dffeff9a971e09938ce5500653a534594e2f0a74"}
# Sulfur in red, hydrogen in green and oxygen in blue. Fitted to 223 stars of Gaia DR3, to 2.7 arcsec, under a pixel. Only its colors are used, for the card's invented ones.
ESO["ngc7822-darko"] = {"ra": 0.62, "dec": 66.607, "width": 218.44, "credit": "Darko7411", "license": "CC BY-SA 4.0",
                        "fit": [[-15.728233, 0.554258, 0.493593], [-0.556921, -15.734854, 0.694261]],
                        "url": "https://upload.wikimedia.org/wikipedia/commons/2/21/NGC_7822_Cosmic_Question_Mark_in_SHO.jpg", "page": "https://commons.wikimedia.org/wiki/File:NGC_7822_Cosmic_Question_Mark_in_SHO.jpg",
                        "sha256": "6e9bfff30b8e90d8091050e6c78d50cc5313bbfd99dfcd3e73e5735363e32549"}
# Fitted to 211 stars of Gaia DR3, to 0.8 arcsec.
ESO["eso1113a"] = {"ra": 168.05, "dec": -61.273, "width": 33.36, "credit": "ESO, Digitized Sky Survey 2 and Joe DePasquale",
                   "fit": [[-103.047706, -0.171499, 0.438958], [0.163974, -103.044641, 0.595277]],
                   "sha256": "ab4b54e80a3f6838392bc482d5c6fa3212b00c911950632ace2edd704a404fce"}
# Sulfur in red, hydrogen in green and oxygen in blue. Fitted to 105 stars of Gaia DR3, to 1.2 arcsec, 1.4 pixels. Only its colors are used, for the card's invented ones.
ESO["ngc3576-cappelletti"] = {"ra": 168.26, "dec": -61.24, "width": 54.63, "credit": "Cappellettiariel", "license": "CC BY-SA 4.0",
                              "fit": [[-62.847067, 2.997996, 0.499254], [-2.980959, -62.865443, 0.349876]],
                              "url": "https://upload.wikimedia.org/wikipedia/commons/a/a3/NGC_3576_en_banda_estrecha.jpg", "page": "https://commons.wikimedia.org/wiki/File:NGC_3576_en_banda_estrecha.jpg",
                              "sha256": "a96382379f770115b43e6bbfa2601df16d88fe51ea0ba0b1d3a692cb45c23867"}
HALPHA = {"id": "CDS/P/Finkbeiner", "label": "Finkbeiner (2003), full-sky H-alpha map"}
# Free radio light of the ionized gas, which dust cannot dim.
PLANCK = {"id": "CDS/P/PLANCK/R3/LFI70", "label": "Planck 70 GHz map, 2018 release (ESA)"}
# Moonlight spoils WISE's map near the ecliptic; this one shows colder dust.
DUST = {"id": "CDS/P/PLANCK/R3/HFI857", "label": "Planck 857 GHz map, 2018 release (ESA)"}
IRAS = {"id": "ov-gso/P/IRIS/3", "label": "IRAS 60 µm, IRIS maps, Miville-Deschênes & Lagache (2005)"}
HERSCHEL = {"id": "ESAVO/P/HERSCHEL/PACS100", "label": "Herschel PACS 100 µm (ESA)"}
SPITZER = {"id": "CDS/P/SPITZER/IRAC4", "label": "Spitzer IRAC 8 µm (NASA/JPL-Caltech)"}
HERSCHEL_70 = {"id": "ESAVO/P/HERSCHEL/PACS70", "label": "Herschel PACS 70 µm (ESA)"}
# X-rays in three colors, and maps of remnants that dust hides or that hardly shine in visible light.
CHANDRA = {"id": "cxc.harvard.edu/P/cda/hips/allsky/rgb", "label": "Chandra Data Archive sky in color (NASA/CXC/SAO)"}
EROSITA = {"id": "erosita/dr1/rate/024", "label": "eROSITA all-sky survey, data release 1 (MPE), Merloni et al. (2024)"}
# Its softest X-rays, from 0.2 to 0.6 keV.
EROSITA_SOFT = {**EROSITA, "id": "erosita/dr1/rate/021"}
THOR = {"id": "CDS/P/THOR/continuum/1440", "label": "THOR 1.4 GHz map, Wang et al. (2020)"}
# Two radio maps, from the Canadian Astronomy Data Centre. Fast electrons shine ever brighter toward long waves, hot gas does not, so what the
# short waves predict for hot gas (a spectral index of -2.1 in brightness temperature) is taken off the long ones: the remnant stays, the H II region goes.
CGPS = {"files": ["CGPS_MO2_408_MHz_image", "CGPS_MO2_1420_MHz_I_image"], "label": "Canadian Galactic Plane Survey at 408 and 1420 MHz, Taylor et al. (2003)"}
LOFAR = {"id": "astron.nl/P/lotss_dr3_high", "label": "LOFAR Two-metre Sky Survey at 144 MHz, data release 3 (ASTRON)"}
# field: arcmin across. black: percentile of the field that is empty sky.
# photo_black: the same for the photograph alone, where the nebula fills it.
# stretch: optical depth of the brightest gas, raised for faint nebulae like a longer exposure. stars: bright foreground
# stars to leave out, as [RA, Dec, radius in arcmin].
NEBULAE = {
    "lagoon-nebula": {"field": 100, "image": "eso0936a", "photo_black": 40, "filaments": True, "stars": []},
    "trifid-nebula": {"field": 27, "image": "eso0930a", "photo_black": 5, "filaments": True, "surroundings": True, "stars": []},
    "omega-nebula": {"field": 46, "image": "eso1537a", "photo_black": 12, "filaments": True, "surroundings": True, "stars": []},
    "eagle-nebula": {"field": 46, "image": "noao-04086", "pixels": 1536, "photo_black": 3, "lines": [[0.35, 0.8, 0.06], [0.02, 0.15, 0.42], [0.02, 0.24, 0.5]], "filaments": True, "surroundings": True,
                     "stars": [[274.7295, -13.5404, 2.6], [274.6146, -13.9887, 0.7], [274.6564, -13.9782, 0.7], [274.6113, -14.0737, 0.7], [274.7443, -13.9917, 0.8], [274.7964, -13.9449, 0.5],
                               [274.7763, -13.9625, 0.5], [274.7342, -13.8089, 0.25], [274.8328, -13.9044, 0.8]]},
    "carina-nebula": {"field": 140, "image": "eso1250a", "photo_black": 3, "filaments": True, "surroundings": True, "stars": []},
    "rosette-nebula": {"field": 130, "image": "noirlab2424a", "pixels": 1536, "photo_black": 2, "filaments": True,
                       "lines": [[0.68, 0.04, 0], [0.08, 0.14, 0.14], [0.16, 0.10, 0.30]], "surroundings": True, "stars": []},
    "north-america-nebula": {"field": 270, "black": 30, "stretch": 1.6,
                             "stars": [[316.242, 43.927, 9], [313.315, 44.38, 8], [312.523, 44.061, 4], [313.347, 45.187, 4], [315.287, 46.154, 7], [315.696, 45.859, 7]]},
    "california-nebula": {"field": 240, "black": 50, "gain": 2.6, "stretch": 1.4, "stars": [[59.7413, 35.7910, 14]]},
    "heart-nebula": {"field": 188, "image": "ic1805-baumelle", "pixels": 1536, "photo_black": 25, "grain": 1.1, "warm_black": 5, "gain": 1.7, "filaments": True,
                     "surroundings": True, "stars": []},
    "soul-nebula": {"field": 190, "lines": [[0.65, 0.35, 0.08], [0.05, 0.12, 0.2], [0.1, 0.14, 0.3]], "image": "ic1848-castro", "photo_black": 25, "warm_black": 8, "filaments": True,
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
    # surroundings fade. map: another map of the ionized gas than H-alpha. picture: a survey in color instead of a photograph. power: contrast of that map, or of a photograph. stars: also other nebulae, which are drawn on their own.
    # median: cells whose median replaces each one, against remains of stars in the map of a very faint nebula.
    # reflected: starlight that dust reflects, from DSS2's blue plate: strength, percentile that is empty sky, and bright stars to leave out.
    # dusty: color of a reflection nebula too faint for the plates, whose light then follows the map of its warm dust.
    "lambda-orionis-nebula": {"field": 600, "black": 12, "tint": [2.2, 0.56, 0.64], "gain": 0.75, "around_only": [[30, 45], 225, 290]},
    # Without the Orion Nebula, IC 434 with the Flame, and Lambda Orionis.
    "barnards-loop": {"field": 1500, "black": 30, "gain": 1.5, "tint": [2.2, 0.38, 0.76], "around_only": [[60, 0], 560, 700],
                      "stars": [[83.82, -5.388, 100], [82.9, -6.6, 75], [85.3, -2.1, 125], [83.8, 9.9, 330]]},
    # Without the H II regions behind it along the Milky Way. Planck's dust there lies mostly behind it too, so its own follows the light.
    "gum-nebula": {"field": 2700, "pixels": 512, "black": 35, "gain": 0.85, "tint": [2.2, 0.38, 0.76], "power": 1.15, "around_only": [[0, 0], 1020, 1220], "warm": "light", "fill": 40,
                   "stars": [[118.146, -26.449, 40], [124.256, -35.81, 60], [129.836, -40.289, 80], [133.043, -42.268, 80], [132.79, -43.848, 50], [133.992, -48.039, 130], [107.955, -25.103, 230]]},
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
    "sh-2-277": {"field": 170, "image": "rubin-horsehead-nebula-pfl2", "photo_black": 12, "gain": 2, "filaments": True, "surroundings": True, "glare": [0.8, 0.64],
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
    # Without Sadr, which stands far in front. glare keeps the light of countless faint stars from graying the hydrogen's red.
    "sadr-region": {"field": 250, "image": "cygnus-donatiello", "photo_black": 42, "glare": [0.3, 0.38], "grain": 2.5, "gain": 1.5, "around_only": [[-14, -2], 58, 114], "stars": [[305.5571, 40.2567, 9]]},
    "crescent-nebula": {"field": 34, "image": "noao-04494", "photo_black": 76, "filaments": True, "around_only": [[-0.3, -0.4], 8.6, 11], "stars": []},
    "thors-helmet": {"field": 22, "image": "noao-ic468", "photo_black": 25, "filaments": True, "surroundings": True, "around_only": [[0, 0], 8, 10.5], "stars": [[109.7725, -13.2598, 1]]},
    # around_only also cuts other gas out of a photograph. Without the glare of Eta Geminorum.
    "ic-443": {"field": 84, "image": "noao-ic443block2", "photo_black": 45, "gain": 1.6, "filaments": True, "around_only": [[-2, 3], 29, 38], "stars": [[93.7194, 22.5068, 6.5]]},
    "simeis-147": {"field": 250, "image": "simeis147-donatiello", "photo_black": 45, "gain": 1.8, "filaments": True, "stars": []},
    # Each without the nebulae and bright stars around it, which are drawn on their own.
    "ic-4604": {"field": 170, "image": "eso0934a", "pixels": 256, "gain": 1.4, "photo_black": 50, "around_only": [[4, 2], 46, 68], "stars": [[246.3553, -24.4660, 14]]},
    "ic-4606": {"field": 210, "image": "eso0934a", "pixels": 256, "photo_black": 78, "gain": 1.8, "glare": [0.67, 0.3], "around_only": [[24, 26], 40, 84], "warm_holes": [[247.3519, -26.432, 17], [247.237, -27.119, 6.5]], "stars": [[247.3519, -26.4320, 9], [245.8968, -26.5258, 16], [246.8077, -26.0235, 5], [247.5520, -25.1152, 14]]},
    "sh-2-126": {"field": 420, "black": 40, "tint": [2.4, 0.5, 0.72], "power": 1.3, "around_only": [[10, 10], 150, 200]},
    # Dust hides both in visible light: the rims of W40's lobes and the walls of W51 glow in the WISE map, which does not show the supernova remnant W51C.
    "sh-2-64": {"field": 70, "map": WISE, "black": 45, "power": 0.75, "tint": [2.6, 0.7, 0.9], "around_only": [[-3, 0], 17, 27]},
    "w51": {"field": 110, "map": WISE, "black": 45, "power": 0.7, "tint": [2.9, 0.78, 0.98], "around_only": [[1, -3], 30, 44], "stars": []},
    "rcw-49": {"field": 44, "warm": "herschel-70", "image": "eso0837a", "photo_black": 20, "gain": 1.7, "filaments": True, "surroundings": True, "glare": [0.72, 0.58], "around_only": [[2, 0], 11, 18], "stars": [[155.9664, -57.956, 6.5]]},
    "sh-2-106": {"field": 4.6, "lines": [[0.35, 0.15, 0.6], [0.14, 0.1, 0.1], [0.05, 0.07, 0.22]], "warm": "herschel-70", "image": "heic1118a", "photo_black": 8, "filaments": True, "surroundings": True, "around_only": [[0, 0], 1.5, 2.1], "stars": []},
    "southern-crab-nebula": {"field": 2, "lines": [[0.6, 0.5, 0.05], [0.05, 0.1, 0.5], [0.07, 0.18, 0.5]], "warm": "light", "image": "heic1907a", "photo_black": 45, "power": 0.7, "gain": 2, "filaments": True, "stars": []},
    "sher-25-nebula": {"field": 1.3, "warm": "light", "image": "opo9920a", "photo_black": 45, "power": 0.42, "gain": 1.7, "filaments": True, "around_only": [[0.02, 0], 0.33, 0.42], "stars": [[168.7819, -61.2549, 0.035], [168.78, -61.2606, 0.12], [168.7853, -61.2607, 0.05], [168.7911, -61.2584, 0.05]]},
    "ring-nebula": {"field": 2.8, "image": "heic1310a", "photo_black": 8, "filaments": True, "stars": []},
    "cats-eye-nebula": {"field": 1.3, "image": "heic0414a", "photo_black": 8, "filaments": True, "stars": []},
    "homunculus-nebula": {"field": 0.6, "warm": "light", "image": "heic1912a", "photo_black": 20, "power": 3, "filaments": True, "stars": []},
    "m1-67": {"field": 2.9, "warm": "herschel-70", "warm_black": 78, "image": "potw1533a", "photo_black": 25, "filaments": True, "stars": [[287.8786, 16.8606, 0.07]]},
    "pistol-nebula": {"field": 1.2, "warm": "light", "image": "opo9733a", "invented": True, "photo_black": 30, "grain": 5, "glare": [0.3, 0.42], "filaments": True, "stars": [[266.5635, -28.8343, 0.05]]},
    # Dust hides it in visible light.
    "w49a": {"field": 13, "warm": "herschel-70", "map": SPITZER, "black": 45, "power": 0.75, "median": 2, "tint": [2.8, 0.78, 0.98], "around_only": [[0, 0], 3.4, 5.4], "stars": []},
    # T Tauri itself burns out the WISE map. Without the glare of the bright star south of it.
    "hinds-variable-nebula": {"field": 22, "warm": "light", "image": "noao-ttau", "photo_black": 25, "gain": 1.6, "filaments": True, "stars": [[65.4279, 19.4685, 2.1], [65.4976, 19.5351, 0.12], [np.float64(65.5212), np.float64(19.5795), 0.6], [np.float64(65.4303), np.float64(19.5712), 0.6], [np.float64(65.4315), np.float64(19.5197), 0.6], [np.float64(65.3631), np.float64(19.5569), 0.6], [np.float64(65.597), np.float64(19.6078), 0.6], [np.float64(65.5904), np.float64(19.4138), 0.6], [np.float64(65.4968), np.float64(19.6787), 0.6]]},
    "ic-4592": {"field": 200, "image": "eso0934a", "pixels": 512, "feather": 0.02, "photo_black": 45, "gain": 2, "surroundings": True, "stars": [[242.9989, -19.4607, 5]]},
    "ic-4591": {"field": 40, "image": "eso0934a", "pixels": 256, "photo_black": 60, "warm_black": 60, "grain": 9, "gain": 1.6, "around_only": [[0, 0], 6, 12], "stars": [[243.0759, -27.9264, 2.2]]},
    # Without NGC 6726 and NGC 6729.
    "ic-4812": {"field": 40, "image": "eso1027a", "photo_black": 25, "filaments": True, "surroundings": True, "around_only": [[1, -1], 6, 10.5], "warm_holes": [[285.4236, -36.881, 3.5], [285.4736, -36.9522, 5], [285.2861, -36.9555, 1.5]], "stars": [[285.27, -37.061, 0.5], [285.41, -36.89, 5.5]]},
    # Without the Coronet cluster's R and T Coronae Australis, and IC 4812.
    "ngc-6726": {"field": 24, "image": "eso1027a", "photo_black": 30, "filaments": True, "surroundings": True, "warm": "light", "around_only": [[0.8, 1.2], 4, 7.6],
                 "stars": [[285.4122, -36.8908, 0.4], [285.4201, -36.8762, 0.4], [285.4736, -36.9522, 1.8]]},
    # WISE shows other clouds of the Milky Way at IC 1287. The burnt-out images of the stars hide the plates' innermost light. IC 4601 lies beside HD 146834's own patch, vdB 101.
    "ic-4605": {"field": 80, "black": 62, "warm_black": 8, "scattered": True, "stretch": 2.4, "gain": 1.3, "around_only": [[4, -10], 5, 19], "stars": [[247.552, -25.1152, 1.6]]},
    "ic-4601": {"field": 60, "black": 55, "scattered": True, "stretch": 2.4, "gain": 1.3, "around_only": [[4, 2], 10, 19],
                "stars": [[245.0228, -20.0565, 1.3], [245.0165, -20.0450, 1.3], [245.1266, -20.1162, 1.3], [244.7823, -20.2181, 5]]},
    "vdb-111": {"field": 40, "black": 60, "scattered": True, "stretch": 2.6, "gain": 1.4, "around_only": [[0, 0], 5, 10], "stars": [[259.72, 6.0855, 0.8], [259.6779, 6.0932, 0.8]]},
    "ic-1287": {"field": 80, "black": 60, "warm": "light", "scattered": True, "stretch": 2.4, "gain": 1.4, "around_only": [[7, -4], 10, 20], "stars": [[277.8571, -10.7959, 1.4], [277.6344, -10.8639, 1.5]]},
    # Without the Rho Ophiuchi Nebula, whose picture it shares.
    "ic-4603": {"field": 64, "image": "vdb105-bok", "pixels": 512, "photo_black": 45, "gain": 1.3, "filaments": True, "around_only": [[4, -7], 12, 22], "stars": [[246.3513, -24.4658, 0.7], [246.3301, -24.4481, 0.4]]},
    # WISE is empty here, as RY Tauri saturates it.
    "vdb-27": {"field": 10, "image": "gemini0505a", "photo_black": 32, "gain": 1.3, "filaments": True, "surroundings": True, "warm": "light", "around_only": [[0.8, -0.8], 1.9, 3.4],
               "stars": [[65.4892, 28.4431, 0.12], [65.4793, 28.4334, 0.12], [65.5132, 28.4274, 0.25]]},
    # Too faint for the plates among the stars of the Milky Way. The giant Delta Sagittae lights this dust in its own orange.
    "vdb-127": {"field": 180, "dusty": [1.5, 0.95, 0.5], "warm_black": 42, "around_only": [[-4, 2], 26, 46]},
    "medusa-nebula": {"field": 24, "image": "noaoann09008a", "photo_black": 45, "gain": 1.4, "filaments": True, "around_only": [[0, -1.2], 7.2, 10], "stars": []},
    "butterfly-nebula": {"field": 9, "warm": "light", "image": "noirlab2530a", "photo_black": 74, "power": 1.2, "gain": 1.3, "filaments": True, "stars": []},
    "ant-nebula": {"field": 2.2, "lines": [[0.36, 0.4, 0.3], [0.07, 0.11, 0.2], [0.08, 0.13, 0.3]], "warm": "light", "image": "heic0101a", "photo_black": 45, "gain": 1.3, "filaments": True,
                   "stars": [[244.3119, -51.9984, 0.13], [244.2945, -52.0008, 0.09], [244.2851, -51.9962, 0.09], [244.3094, -51.9821, 0.05], [244.3170, -51.9781, 0.07], [244.2956, -51.9742, 0.05], [244.2903, -51.9768, 0.05], [244.2963, -51.9795, 0.06]]},
    "ngc-2392": {"field": 1.3, "warm": "light", "image": "heic9910a", "photo_black": 8, "filaments": True, "stars": []},
    "crab-nebula": {"field": 9, "image": "heic0515a", "invented": True, "pixels": 512, "photo_black": 10, "filaments": True, "warm": "light", "stars": []},
    "cassiopeia-a": {"field": 8.4, "image": "heic0609a", "photo_black": 78, "power": 0.75, "gain": 2.6, "filaments": True, "around_only": [[0, 0], 2.6, 3.6], "warm_black": 40,
                     "stars": [[350.7940, 58.8126, 0.35], [350.8478, 58.7543, 0.3], [350.8455, 58.7803, 0.25], [350.8244, 58.8485, 0.2], [350.8411, 58.7636, 0.25], [350.7668, 58.7849, 0.2], [350.8160, 58.8152, 0.22], [350.8433, 58.8065, 0.25], [350.8365, 58.7698, 0.15], [350.8841, 58.8122, 0.12], [350.9079, 58.8087, 0.12], [350.8802, 58.7770, 0.12], [350.9106, 58.8461, 0.12], [350.9008, 58.8172, 0.1], [350.8919, 58.7807, 0.1]]},
    "ngc-1333": {"field": 36, "image": "noao0706b", "photo_black": 35, "gain": 1.3, "filaments": True, "surroundings": True, "around_only": [[4, -1.5], 6, 12],
                 "stars": [[52.3324, 31.4158, 0.35], [52.2384, 31.2386, 1.5], [52.4614, 31.3033, 1.2], [52.5028, 31.4912, 1], [52.4265, 31.4875, 0.7], [52.5233, 31.3726, 0.8], [52.2317, 31.5089, 0.8]]},
    "ngc-2023": {"field": 18, "image": "noao-n2023block", "photo_black": 55, "gain": 1.2, "filaments": True, "surroundings": True, "around_only": [[0.2, 0], 2.8, 6], "stars": []},
    "ngc-2071": {"field": 24, "image": "eso1105a", "photo_black": 40, "gain": 0.85, "filaments": True, "surroundings": True, "around_only": [[0.4, -0.6], 4, 7.6], "stars": []},
    "twin-jet-nebula": {"field": 1.35, "lines": [[0.35, 0.65, 0.1], [0.08, 0.08, 0.45], [0.03, 0.1, 0.5]], "warm": "light", "image": "opo9738a", "photo_black": 40, "gain": 1.3, "filaments": True, "stars": []},
    "hourglass-nebula": {"field": 0.44, "lines": [[0.7, 0.4, 0.04], [0.07, 0.08, 0.5], [0.06, 0.16, 0.5]], "warm": "light", "image": "opo9607a", "photo_black": 30, "gain": 1.3, "filaments": True, "stars": []},
    "egg-nebula": {"field": 1.5, "warm": "light", "image": "opo0309a", "photo_black": 40, "gain": 1.7, "filaments": True, "stars": [[315.56967, 36.69158, 0.05], [315.57015, 36.69712, 0.03]]},
    "red-rectangle-nebula": {"field": 0.56, "warm": "light", "image": "heic0408a", "photo_black": 35, "gain": 1.3, "filaments": True, "stars": []},
    "calabash-nebula": {"field": 1.6, "lines": [[0.5, 0.3, 0.5], [0.3, 0.27, 0.08], [0.13, 0.12, 0.18]], "warm": "light", "image": "potw1705a", "photo_black": 45, "gain": 1.2, "filaments": True, "stars": [[115.57637, -14.71449, 0.06], [115.56008, -14.71421, 0.06], [115.56628, -14.71702, 0.05], [115.57211, -14.71973, 0.05]]},
    "stingray-nebula": {"field": 0.1, "warm": "light", "image": "opo9815a", "photo_black": 25, "filaments": True, "stars": []},
    "toby-jug-nebula": {"field": 9, "warm": "light", "image": "eso1343a", "photo_black": 40, "gain": 1.2, "filaments": True, "around_only": [[0, 0], 2.4, 3.3], "stars": [[119.1712, -59.09195, 0.6], [119.10166, -59.115, 0.5], [119.15078, -59.17311, 0.3], [119.27507, -59.1396, 0.25]]},
    "ic-348": {"field": 50, "black": 60, "scattered": True, "stretch": 2.4, "gain": 1.3, "around_only": [[-1, 1.5], 3, 12], "stars": [[56.0798, 32.2882, 6.2]]},
    # Remnants that shine in X-rays and radio waves; hardly any of their light is visible.
    "tychos-supernova-remnant": {"field": 13, "picture": CHANDRA, "black": 30, "power": 2.2, "around_only": [[0, 0], 4.8, 6], "stars": []},
    "keplers-supernova-remnant": {"field": 7, "picture": CHANDRA, "black": 40, "power": 1.9, "around_only": [[0, 0], 2.4, 3.1], "stars": []},
    "sn-1006": {"field": 50, "map": EROSITA, "black": 72, "power": 0.8, "grain": 6, "tint": [1.6, 1.7, 2.2], "around_only": [[0, 0], 17.5, 21], "warm": "light"},
    "puppis-a": {"field": 90, "map": EROSITA, "black": 74, "power": 0.75, "grain": 3, "tint": [1.6, 1.7, 2.2], "around_only": [[0, 0], 32, 40], "warm": "light"},
    # Soft X-rays leave out the Vela Junior remnant behind it. Without Puppis A, which is drawn on its own.
    "vela-supernova-remnant": {"field": 800, "map": EROSITA_SOFT, "black": 66, "power": 0.92, "gain": 1.35, "grain": 4, "tint": [1.6, 1.7, 2.2], "around_only": [[10, -35], 300, 350], "warm": "light", "stars": [[125.54, -43.0, 34]], "fill": 40},
    "w44": {"field": 56, "map": THOR, "black": 72, "power": 0.7, "gain": 1.4, "tint": [1.6, 1.7, 2.2], "around_only": [[0, 0], 17, 21], "warm": "light"},
    # Radio waves show its shell and visible light its middle, so a picture of both sets where it is bright. Without the Trifid's corner.
    "w28": {"field": 64, "image": "w28-keohane", "photo_black": 40, "power": 1.5, "gain": 1.7, "filaments": True, "around_only": [[1, 1], 20, 25], "warm": "light", "stars": []},
    # An X-ray picture without stars, whose only spot is the neutron star.
    "rcw-103": {"field": 16, "lines": [[0.8, 0.05, 0.03], [0.1, 0.5, 0.35], [0.1, 0.42, 0.62]], "image": "chandra-rcw103", "pixels": 512, "photo_black": 45, "feather": 0.02, "warm": "light", "around_only": [[-0.5, 0.1], 5.6, 6.6], "stars": None},
    "gamma-cygni-remnant": {"field": 96, "map": CGPS, "black": 45, "power": 1, "gain": 1.4, "tint": [1.6, 1.7, 2.2], "around_only": [[-2, 0], 33, 40], "warm": "light"},
    "w50": {"field": 220, "map": LOFAR, "black": 78, "power": 0.7, "gain": 1.8, "tint": [1.6, 1.7, 2.2], "around_only": [[-2, 3], 60, 74], "warm": "light"},
    "3c-58": {"field": 14, "map": LOFAR, "black": 60, "power": 0.8, "tint": [1.6, 1.7, 2.2], "around_only": [[0, 0], 5, 6.5], "warm": "light"},
    "sn-1987a": {"field": 0.15, "warm": "light", "image": "heic0704a", "photo_black": 60, "power": 0.6, "glare": [0.6, 0.72], "filaments": True,
                 "stars": [[83.867626, -69.270111, 0.0165], [83.865462, -69.269087, 0.0195], [83.864974, -69.269964, 0.004]]},
    "rcw-86": {"field": 64, "map": EROSITA, "black": 74, "power": 0.7, "grain": 3, "tint": [1.6, 1.7, 2.2], "around_only": [[0, 0], 25, 31], "warm": "light"},
    "rx-j1713-3946": {"field": 88, "map": EROSITA, "black": 62, "power": 0.6, "gain": 2, "grain": 7, "tint": [1.6, 1.7, 2.2], "around_only": [[0, 0], 34, 42], "warm": "light"},
    # Soft X-rays only: hotter sources outshine these two old remnants. The stars are pulsars, galaxies and stars, among them the Monogem Pulsar, which is drawn on its own.
    "hoinga": {"field": 420, "map": EROSITA_SOFT, "counts": 13, "black": 58, "power": 1.1, "gain": 1.5, "grain": 6, "tint": [1.6, 1.7, 2.2], "around_only": [[20, 4], 128, 165], "warm": "light", "fill": 50,
               "stars": [[143.623, -17.354, 11], [143.325, -17.241, 10], [145.403, -17.887, 9], [141.875, -18.096, 8], [144.997, -17.481, 8], [142.603, -14.582, 8], [145.864, -17.355, 8], [145.003, -17.162, 8]]},
    "monogem-ring": {"field": 2160, "map": EROSITA_SOFT, "counts": 8, "black": 63, "power": 1.1, "gain": 1.5, "grain": 3, "tint": [1.6, 1.7, 2.2], "around_only": [[-140, 60], 740, 900], "warm": "light", "fill": 50,
                     "stars": [[114.821, 5.221, 45], [104.976, 14.266, 45], [117.831, 14.744, 42], [102.715, 25.029, 40], [99.445, 16.372, 40], [116.2, 3.545, 40], [100.248, 9.907, 40], [119.711, 16.294, 35], [105.59, 25.882, 35]]},
    "g1-9p0-3": {"field": 3, "warm": "light", "picture": CHANDRA, "black": 40, "power": 1.2, "around_only": [[-0.12, -0.03], 1.08, 1.3], "stars": []},
    # The circle leaves out the gaps between Chandra's fields, which are white.
    "msh-15-52": {"field": 24, "lines": [[0.95, 0.08, 0.06], [0.08, 0.3, 0.32], [0.08, 0.22, 0.65]], "warm": "light", "picture": CHANDRA, "black": 45, "power": 0.8, "gain": 1.6, "grain": 2.2, "around_only": [[1.6, 0.4], 8.4, 9.8], "stars": []},
    "pa-30": {"field": 4.6, "gain": 1.4, "warm": "light", "image": "noirlab2624a", "pixels": 512, "photo_black": 45, "power": 0.8, "filaments": True, "around_only": [[0, 0], 1.55, 1.9], "glare": [0.5, 0.3], "stars": [[13.28076, 67.50018, 0.2], [13.30967, 67.51498, 0.12]]},
    "v838-monocerotis-light-echo": {"field": 3, "warm": "light", "image": "heic0405a", "pixels": 512, "photo_black": 40, "power": 0.8, "filaments": True, "around_only": [[0, 0], 1.05, 1.25],
                                    "stars": [[106.02009, -3.8474, 0.24], [106.02527, -3.85112, 0.08], [106.02733, -3.83932, 0.08], [106.02426, -3.84404, 0.09], [106.03114, -3.85168, 0.09], [106.02284, -3.84703, 0.06], [106.00701, -3.85667, 0.05]]},
    "ngc-1360": {"field": 14, "black": 50, "stretch": 1.6, "around_only": [[0, 0], 4.4, 6], "stars": [[53.311, -25.8717, 0.35]]},
    "vdb-152": {"field": 34, "image": "noao-vdb152", "pixels": 512, "photo_black": 40, "filaments": True, "warm": "light", "around_only": [[3, 3], 8, 13], "stars": []},
    "vdb-141": {"field": 24, "image": "noao-vdb141", "pixels": 512, "photo_black": 35, "filaments": True, "surroundings": True, "warm": "light", "around_only": [[0, 1], 5, 9], "stars": []},
    "abell-31": {"field": 34, "plates": [1.3, 0.9], "warm": "light", "around_only": [[-0.2, -0.2], 7.3, 8.8], "stars": [[133.4416, 8.8759, 0.9]]},
    "abell-7": {"field": 28, "plates": [1.1, 1.1], "warm": "light", "around_only": [[0.3, 0], 6.6, 8]},
    # The blue plates show their edges here.
    "sh-2-216": {"field": 210, "plates": [1.5, 0], "warm": "light", "around_only": [[-17, -5], 58, 70]},
    "mwp-1": {"field": 22, "gain": 1.5, "image": "noao-mwp1", "pixels": 512, "photo_black": 45, "filaments": True, "warm": "light", "around_only": [[0, 0], 7.5, 9.5], "stars": []},
    "abell-36": {"field": 12, "image": "eso1902a", "pixels": 512, "photo_black": 12, "feather": 0.03, "filaments": True, "warm": "light", "around_only": [[0, 0], 3.8, 4.7], "stars": [[205.17236, -19.88201, 0.38]]},
    "puwe-1": {"field": 40, "image": "noao-puwe1", "pixels": 512, "photo_black": 40, "filaments": True, "warm": "light", "around_only": [[0, 0], 11, 14], "stars": []},
    "wede-1": {"field": 34, "gain": 1.3, "plates": [1.5, 0], "warm": "light", "power": 1.3, "grain": 7, "around_only": [[-1.4, 0.3], 9, 11.5], "stars": [[89.9366, 10.6103, 0.7], [89.8849, 10.8034, 0.7], [89.858, 10.8097, 0.7], [89.7247, 10.607, 0.8], [89.7397, 10.6352, 0.6], [89.7987, 10.6032, 0.6]]},
    "pfp-1": {"field": 36, "gain": 2.3, "plates": [1.5, 0], "warm": "light", "power": 1.2, "grain": 11, "around_only": [[0, 0], 9.6, 11], "stars": [[110.5361, -6.44, 1], [110.4312, -6.3679, 1.2], [110.5825, -6.3233, 0.8]]},
    "iswe-1": {"field": 26, "gain": 1.6, "plates": [1.5, 0], "warm": "light", "power": 1.3, "grain": 9, "around_only": [[1.8, -2.6], 5.6, 8], "stars": [[57.3043, 49.996, 0.7], [57.3401, 49.9733, 0.6], [57.3306, 49.9512, 0.6], [57.2598, 49.9834, 0.6], [57.134, 50.0478, 1], [57.1136, 49.9311, 1], [57.3872, 50.0146, 0.6]]},
    "lotr-5": {"field": 24, "plates": [0, 1.3], "warm": "light", "around_only": [[0, 0], 4.7, 6], "grain": 8, "stars": [[193.8905, 25.8918, 1], [193.8262, 25.8468, 0.5], [193.8972, 25.8286, 0.7], [193.9124, 25.927, 0.4]]},
    "cone-nebula": {"field": 64, "image": "noao-04493", "photo_black": 30, "filaments": True, "surroundings": True, "around_only": [[0, 0], 22, 31], "stars": [[100.2477, 9.8942, 3], [100.3661, 9.8526, 1], [99.8967, 9.7534, 1], [100.5715, 9.5415, 1], [100.297, 9.458, 0.7], [100.1744, 9.7834, 1]]},
    "elephants-trunk-nebula": {"field": 230, "black": 40, "stretch": 2, "glare": [0.26, 0.24], "around_only": [[0, 14], 72, 90], "stars": [[325.878, 58.7854, 9], [324.737, 57.5025, 6]]},
    "bubble-nebula": {"field": 18, "lines": [[0.55, 0.15, 0.5], [0.06, 0.12, 0.1], [0.12, 0.1, 0.22]], "image": "noao0702a", "photo_black": 50, "power": 1.5, "gain": 2, "filaments": True, "around_only": [[-0.5, -0.5], 4.4, 6.6], "stars": [[350.0032, 61.1515, 1.8], [350.3759, 61.112, 1.2], [350.1443, 61.0713, 1], [350.145, 61.0281, 0.9], [350.1034, 61.0408, 0.9], [349.958, 61.3448, 1.2], [350.5236, 61.3431, 1.4]]},
    "cats-paw-nebula": {"field": 50, "image": "eso1003a", "photo_black": 35, "filaments": True, "glare": [0.6, 0.45], "warm": "herschel-70", "around_only": [[-2, -4], 14, 20], "stars": []},
    "lobster-nebula": {"field": 100, "image": "noirlab2221a", "photo_black": 35, "filaments": True, "glare": [0.8, 0.6], "warm": "herschel-70", "around_only": [[0, 0], 34, 46], "stars": [[261.2533, -34.6906, 7], [261.2863, -34.5593, 4], [261.0302, -34.7778, 5], [261.6714, -34.0882, 4.5], [261.3236, -34.2549, 4], [261.6969, -33.8193, 4], [260.867, -34.4895, 3], [261.5338, -34.563, 2.5]]},
    "ngc-3603-nebula": {"field": 44, "image": "eso1425a", "photo_black": 45, "filaments": True, "warm": "herschel-70", "around_only": [[1.5, 1.5], 8, 11], "stars": [[168.7555, -61.0693, 1.6], [168.5992, -61.1589, 0.8], [169.0047, -61.1906, 0.7], [168.3747, -61.2638, 0.9], [168.7417, -61.4482, 1]]},
    "southern-ring-nebula": {"field": 2.2, "image": "opo9839a", "pixels": 512, "photo_black": 10, "feather": 0.02, "filaments": True, "warm": "light", "around_only": [[0, 0], 0.72, 0.95], "stars": [[151.757307, -40.436426, 0.05]]},
    "owl-nebula": {"field": 8, "plates": [0.9, 1], "power": 2.8, "warm": "light", "around_only": [[0, 0], 1.6, 1.9], "stars": [[168.698802, 55.019029, 0.08]]},
    "little-dumbbell-nebula": {"field": 9, "gain": 1.4, "image": "noao-m76block", "pixels": 512, "photo_black": 40, "filaments": True, "warm": "light", "around_only": [[0, 0], 2.4, 3.6], "stars": [[25.5602, 51.6095, 0.42], [25.5301, 51.5753, 0.42]]},
    "saturn-nebula": {"field": 1.3, "image": "eso1731a", "pixels": 512, "photo_black": 12, "filaments": True, "warm": "light", "around_only": [[0, 0], 0.5, 0.62], "stars": []},
    "pacman-nebula": {"field": 62, "image": "noao-ngc281", "photo_black": 25, "filaments": True, "surroundings": True, "around_only": [[0, 0], 20, 29], "stars": [[13.6349, 56.3211, 1.6], [13.0725, 56.2651, 1.4], [12.7293, 56.6269, 1.2], [12.8686, 56.5019, 0.9]]},
    "wizard-nebula": {"field": 52, "image": "noao-ngc7380", "photo_black": 25, "filaments": True, "surroundings": True, "around_only": [[2, -3], 14, 20], "stars": []},
    "monkey-head-nebula": {"field": 72, "black": 40, "stretch": 1.8, "around_only": [[0, 0], 22, 32], "stars": [[92.1361, 20.6513, 1], [92.8111, 20.5622, 1.1], [92.3445, 20.8773, 2.4, 20]]},
    "tadpole-nebula": {"field": 70, "black": 40, "stretch": 1.8, "around_only": [[0, 0], 20, 30], "stars": [[80.2059, 33.4754, 1.2], [80.3408, 33.3831, 0.9], [80.5846, 33.7903, 1.4], [80.5173, 33.6952, 0.8]]},
    "running-chicken-nebula": {"field": 130, "image": "eso2320a", "photo_black": 25, "filaments": True, "gain": 1.2, "glare": [0.58, 0.74], "around_only": [[-3, 4], 36, 53], "stars": [[173.9556, -63.0216, 7], [175.1797, -62.5595, 5], [175.9571, -62.8991, 5], [174.8364, -62.9307, 3], [175.607, -63.167, 3]]},
    "seagull-nebula": {"field": 250, "black": 45, "stretch": 2, "gain": 1.7, "glare": [0.3, 0.36], "around_only": [[0, 0], 80, 115], "stars": [[106.7006, -11.3182, 5, 30], [107.3659, -10.3695, 4, 30], [106.0069, -10.1413, 4, 20], [105.4689, -10.8995, 3], [106.3446, -12.3513, 8], [106.666, -12.4144, 4, 20]]},
    "cocoon-nebula": {"field": 24, "image": "noao-ic5146wideblock", "pixels": 512, "photo_black": 45, "filaments": True, "around_only": [[0.8, 0.8], 5.2, 7.6], "stars": [[328.3712, 47.268, 0.5], [328.3771, 47.2018, 0.5], [328.395, 47.2318, 0.3], [328.4325, 47.2747, 0.3], [328.3618, 47.3025, 0.25], [328.4291, 47.259, 0.3], [328.2899, 47.2568, 0.3], [328.4445, 47.2406, 0.25], [328.3529, 47.2356, 0.25], [328.3511, 47.2849, 0.2], [328.3767, 47.2208, 0.2], [328.4197, 47.3148, 0.2], [328.3734, 47.2329, 0.2], [328.4218, 47.2678, 0.2]]},
    "cave-nebula": {"field": 66, "image": "noao-sh2-155", "photo_black": 15, "filaments": True, "surroundings": True, "around_only": [[0, 0], 18, 30], "stars": [[343.9954, 62.4329, 2.2], [344.1751, 62.6235, 0.8], [344.2029, 62.7291, 0.9], [344.9699, 62.7804, 1.3], [344.7423, 62.6682, 0.9], [343.9341, 62.3067, 0.9]]},
    "ngc-1491": {"field": 44, "image": "noao-ngc1491", "photo_black": 45, "filaments": True, "surroundings": True, "blue_lines": [0, 0.25], "glare": [0.44, 0.42], "around_only": [[2, 1.5], 10.5, 15],
                 "stars": [[60.7968, 51.4714, 1.2], [61.103, 51.4825, 1], [60.7208, 51.5448, 1.2]]},
    "ngc-3576": {"field": 44, "image": "eso1113a", "invented": "ngc3576-cappelletti", "photo_black": 40, "blue_lines": [0, 0.27], "glare": [0.33, 0.44], "filaments": True, "surroundings": True, "around_only": [[1.5, -3], 10.5, 15.5],
                 "stars": [[168.0188, -61.0953, 0.4], [167.7756, -61.1179, 0.4], [168.0414, -61.3123, 0.3]]},
    "ngc-6188": {"field": 100, "image": "perez-ngc6188", "invented": "ngc6188-barba", "photo_black": 34, "glare": [0.5, 0.68], "filaments": True, "surroundings": True, "around_only": [[-3, 0], 32, 46],
                 "stars": [[250.3351, -48.7629, 2.2], [250.1858, -48.7562, 1.2]]},
    # Without HD 223274, HD 223128, HD 225216 and V398 Cephei, which stand in front.
    "ngc-7822": {"field": 250, "image": "ngc7822-frenzl", "invented": "ngc7822-darko", "invented_power": 0.45, "photo_black": 35, "glare": [0.46, 0.5], "warm_black": 45, "filaments": True, "surroundings": True, "around_only": [[14, 8], 88, 116],
                 "stars": [[356.9782, 67.8068, 15], [356.6531, 66.7822, 9], [1.1749, 67.1664, 4], [0.9652, 66.7122, 3.5]]},
    "ngc-3324": {"field": 40, "image": "eso1207a", "invented": "roman-ngc3324", "photo_black": 30, "filaments": True, "surroundings": True, "glare": [0.86, 0.72], "around_only": [[0, 2], 6.5, 14.5],
                 "stars": [[159.3627, -58.7333, 1.5], [159.3428, -58.623, 0.3], [159.3276, -58.6283, 0.25], [159.3089, -58.612, 0.15]]},
    "g292-0p1-8": {"field": 13, "lines": [[0.75, 0.04, 0], [0.08, 0.52, 0.36], [0.08, 0.42, 0.5]], "image": "chandra-g292", "pixels": 512, "photo_black": 45, "feather": 0.02, "warm": "light", "around_only": [[-0.3, 0], 5.5, 6.3], "stars": None},
    # Hydrogen and oxygen filters, with oxygen in blue. Its dust shines at 60 µm; at 12 µm, clouds in front hide it. Without the glare of Omicron1 Canis Majoris.
    "cta-1": {"field": 190, "image": "cta1-jackson", "photo_black": 50, "gain": 2.6, "filaments": True, "around_only": [[12, 10], 68, 84], "stars": []},
    "dolphin-head-nebula": {"field": 62, "image": "sh2-308-delillo", "lines": [[0.9, 0, -0.25], [0.06, 0.2, 0.5], [0.08, 0.15, 0.62]], "photo_black": 45, "filaments": True, "warm": "iras",
                            "warm_holes": [[103.5331, -24.1842, 6]], "around_only": [[0, 0], 24, 29], "stars": [[103.5543, -23.9283, 1.8], [103.5331, -24.1842, 5.2]]},
    "skull-nebula": {"field": 7, "image": "eso2019a", "pixels": 512, "photo_black": 15, "feather": 0.02, "filaments": True, "warm": "light", "around_only": [[0, 0], 2.5, 3.2], "stars": [[11.7416, -11.8433, 0.17], [11.7504, -11.8798, 0.14], [11.7639, -11.8719, 0.12]]},
    "sh-2-68": {"field": 22, "image": "noao-sh2-68", "pixels": 512, "photo_black": 45, "filaments": True, "warm": "light", "around_only": [[0, 1], 5.5, 9], "stars": []},
    "ic-432": {"field": 30, "black": 60, "scattered": True, "stretch": 1.8, "around_only": [[0, 0], 4, 7], "stars": [[85.2375, -1.50833, 0.7]]},
    "ic-435": {"field": 20, "black": 60, "scattered": True, "stretch": 1.6, "around_only": [[0, 0], 3, 6], "stars": [[85.75208, -2.3125, 0.6]]},
    "ic-426": {"field": 24, "image": "noao-ic426", "pixels": 512, "photo_black": 45, "filaments": True, "gain": 1.3, "around_only": [[0.5, 0.5], 4, 8], 
               "stars": [[84.16074, -0.4176, 0.25], [84.16039, -0.41766, 0.34], [84.06356, -0.41283, 0.58], [84.06463, -0.39654, 0.45], [84.07042, -0.35994, 0.42], [84.02447, -0.32821, 0.76], [84.18761, -0.39449, 0.67], [84.15082, -0.36659, 0.32], [84.16728, -0.35934, 0.25], [84.2337, -0.32428, 0.25], [84.14158, -0.33478, 0.45], [84.12698, -0.32965, 0.25], [84.18497, -0.30202, 0.48], [84.12785, -0.31222, 0.25], [84.07817, -0.30366, 0.81], [84.08801, -0.28756, 0.56], [84.2302, -0.18358, 0.25], [83.99016, -0.31567, 0.52], [83.9968, -0.31212, 0.42], [84.09847, -0.19863, 0.25]]},
    # WISE is spoiled by bright young stars beside vdB 1, by the saturated images of AB Aurigae, XY Persei and vdB 37's giant, and shows nothing at vdB 16.
    "vdb-1": {"field": 16, "plates": [0.3, 1.1], "warm": "light", "power": 1.7, "around_only": [[-0.6, -0.4], 2.4, 4.8], "stars": [[2.69325, 58.76951, 0.4], [2.6553, 58.74824, 0.4], [2.67588, 58.74627, 0.4], [2.63519, 58.83949, 0.3]]},
    "vdb-16": {"field": 28, "plates": [0.6, 1], "warm": "light", "power": 1.4, "around_only": [[-0.8, -1.2], 5.5, 8.5], "stars": [[52.08711, 29.79922, 0.9], [52.0725, 29.86859, 0.8], [51.99174, 29.70214, 0.5]]},
    "vdb-24": {"field": 18, "image": "noao-vdb24", "pixels": 512, "photo_black": 60, "filaments": True, "gain": 1.3, "warm": "light", "around_only": [[-1, -0.4], 3.6, 5.6], "stars": [[57.40145, 38.98206, 0.4]]},
    "vdb-31": {"field": 24, "plates": [0.3, 1.1], "warm": "light", "power": 1.3, "around_only": [[0.3, 0.2], 3.4, 7], "stars": [[73.94105, 30.55109, 0.62], [73.99747, 30.56698, 0.6], [73.89762, 30.57776, 0.3]]},
    "vdb-37": {"field": 36, "plates": [1.1, 0.7], "warm": "light", "power": 1.4, "around_only": [[0.8, -0.8], 6, 10.5], "stars": [[79.51695, 13.41768, 0.9]]},
    "vdb-149": {"field": 20, "plates": [0.2, 1.2], "warm_black": 94, "power": 1.4, "around_only": [[0, -0.2], 2.6, 5.5], "stars": [[332.28544, 72.88473, 0.5], [332.36756, 72.90092, 0.3]]},
    # The red plates show an edge here.
    "vdb-150": {"field": 40, "plates": [0, 1.4], "warm_black": 93, "power": 1.6, "around_only": [[-1.6, -0.4], 6, 11], "stars": [[332.41727, 73.3909, 0.8], [332.32386, 73.41544, 0.6], [332.71316, 73.33665, 0.5]]},
    # The glare of 6 Cephei covers the plates.
    "lbn-472": {"field": 80, "dusty": [0.55, 0.85, 1.35], "warm_black": 50, "around_only": [[8, -3], 7, 18]},
    "vdb-50": {"field": 20, "plates": [0.3, 1.1], "warm": "light", "power": 1.4, "around_only": [[0.2, 0.6], 2.6, 5], "stars": [[85.05642, -1.46257, 0.42], [85.01661, -1.42547, 1], [85.06749, -1.51358, 0.4], [85.1424, -1.36498, 0.4]]},
    # The red plates show the hydrogen that HD 34989 makes glow, the blue ones the dust that reflects it.
    "vdb-38": {"field": 60, "plates": [1.2, 1], "blue_plate": [0.32, 0.66, 1], "warm_black": 75, "power": 1.6, "around_only": [[-1, 1], 8, 20], "stars": [[80.43151, 8.42856, 1.9], [80.50922, 8.39283, 0.6], [80.5708, 8.42111, 0.6]]},
    # The red plates show hydrogen of Barnard's Loop here.
    "vdb-49": {"field": 70, "plates": [0, 1.4], "warm_black": 62, "power": 1.25, "around_only": [[0, -4], 14, 22], "stars": [[84.79644, 4.12147, 2.3], [84.74906, 4.13863, 0.8], [84.78829, 4.33562, 0.9], [84.62659, 4.07759, 0.8]]},
    "vdb-26": {"field": 26, "plates": [0.3, 1.2], "warm_black": 80, "power": 1.35, "around_only": [[0.3, -0.2], 5, 8.5], "stars": [[63.39412, 10.21236, 0.8]]},
    # WISE shows an edge of its own here.
    "vdb-29": {"field": 30, "plates": [0.3, 1.2], "warm": "light", "power": 1.5, "around_only": [[-2.4, -1], 6, 10.5], "stars": [[72.09479, 29.77289, 0.9], [72.14358, 29.77139, 0.4]]},
    "vdb-42": {"field": 18, "plates": [0.8, 0.9], "warm": "light", "power": 1.5, "around_only": [[-1, -0.8], 4, 6.5], "stars": [[82.82669, -5.70377, 0.5], [82.75959, -5.62455, 0.4]]},
    # The red plates show hydrogen around the Orion Nebula here.
    "ic-420": {"field": 26, "plates": [0, 1.4], "warm": "light", "power": 2.2, "around_only": [[-1.2, -2], 3.4, 7], "stars": [[83.06178, -4.51839, 0.55], [83.11252, -4.57555, 0.75], [83.08486, -4.448, 0.4]]},
    "ced-184": {"field": 30, "plates": [0.2, 1.3], "warm": "light", "power": 1.6, "around_only": [[1, 0.3], 4.5, 8.5], "stars": [[312.57608, 56.79846, 0.85]]},
    "vdb-4": {"field": 24, "plates": [0.3, 1.2], "blue_plate": [0.32, 0.66, 1], "warm": "light", "power": 1.4, "around_only": [[-1, 0], 4.5, 8], "stars": [[10.82607, 61.91115, 0.4], [10.63033, 61.90811, 0.4]]},
    # The glare of RZ Cassiopeiae and of the bright stars below hides these faint clouds.
    "vdb-7": {"field": 20, "plates": [0.7, 1], "warm": "light", "power": 1.4, "around_only": [[-0.4, 0.4], 2.1, 4.4], "halos": [[42.2313, 69.6345, 6]], "stars": [[42.2313, 69.6345, 1.4, 15], [42.1735, 69.5919, 0.4]]},
    "vdb-9": {"field": 30, "plates": [0.4, 1.1], "warm_black": 60, "power": 1.4, "around_only": [[-1.6, 0.6], 3.6, 7.8], "halos": [[42.9948, 68.8885, 7]], "stars": [[42.9948, 68.8885, 1.1], [42.8102, 68.8312, 0.9]]},
    "vdb-18": {"field": 40, "plates": [0.3, 1.2], "warm_black": 65, "power": 1.4, "around_only": [[-1.5, 0.5], 8, 15], "halos": [[53.7995, 38.0151, 4.5]], "stars": [[53.7995, 38.0151, 1.5]]},
    "vdb-25": {"field": 30, "plates": [0.6, 1], "warm": "light", "power": 1.4, "around_only": [[0, -0.8], 3.8, 7.6], "halos": [[63.1041, 23.5745, 6], [63.1949, 23.5207, 4]], "stars": [[63.1041, 23.5745, 1.1], [63.1949, 23.5207, 1.2], [63.0938, 23.5912, 0.5]]},
    "vdb-101": {"field": 36, "plates": [0.5, 1.1], "warm_black": 55, "power": 1.4, "around_only": [[0, 0], 5, 9.5], "halos": [[244.7823, -20.2181, 5]], "stars": [[244.7823, -20.2181, 1.1]]},
    # The red plates end beside this one.
    "vdb-109": {"field": 90, "plates": [0, 1.4], "warm_black": 55, "power": 1.4, "around_only": [[3, 1], 11, 25], "halos": [[250.39332, -17.74216, 12], [250.32772, -18.05938, 6]], "stars": [[250.39332, -17.74216, 2.6], [250.32772, -18.05938, 1.4, 70]]},
    # Too faint and too wide for the plates, beside the glare of their stars.
    "vdb-129": {"field": 180, "dusty": [0.55, 0.85, 1.35], "warm_black": 60, "around_only": [[-30, 12], 38, 72]},
    "vdb-134": {"field": 60, "dusty": [0.55, 0.85, 1.35], "warm_black": 66, "around_only": [[0.5, 0], 5, 18]},
    "vdb-156": {"field": 280, "dusty": [0.85, 0.9, 1.05], "warm_black": 70, "around_only": [[10, 0], 35, 95]},
    "vdb-138": {"field": 24, "plates": [0.2, 1.2], "warm_black": 80, "power": 1.4, "around_only": [[0, -1], 3, 6.5], "stars": [[314.3191, 48.2958, 0.6], [314.112, 48.288, 0.4]]},
    "vdb-151": {"field": 36, "plates": [0.8, 1], "warm": "light", "power": 1.4, "around_only": [[4.2, 0], 2.6, 5.6], "halos": [[333.4699, 39.715, 8]], "stars": [[333.4699, 39.715, 1.7, 35]]},
    "vdbh-7": {"field": 30, "plates": [0.2, 1.3], "warm": "light", "power": 1.5, "around_only": [[-0.6, -0.4], 5.5, 11], "stars": [[123.3429, -38.4383, 0.7]]},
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


def photograph(directory, name, nebula, field, pixels, feather=0.09):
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
    return image[index], smoothstep(0, feather * min(width, height), edge)


def smoothstep(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def plates(directory, name, nebula, field, shares):
    """The glow on DSS2's red and blue plates in their full depth, for shells too faint for its color version: hydrogen crimson, doubly ionized oxygen teal."""
    glow = 0
    for plate, share, color in zip(("red", "blue"), shares, ((1, 0.2, 0.24), NEBULAE[name].get("blue_plate", (0.1, 0.8, 0.85)))):
        if not share:
            continue
        path = directory / f"{name}.{plate}.{field}.fits"
        download(path, HIPS + "?" + urllib.parse.urlencode({
            "hips": f"CDS/P/DSS2/{plate}", "width": FIELD_PIXELS, "height": FIELD_PIXELS, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
            "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
        grid = without_stars(cells(np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1, None], FINE, 35)[..., 0], 0.03, 4)
        for star in NEBULAE[name].get("halos", []):
            grid = without_halo(grid, nebula, field, *star)
        for star in NEBULAE[name].get("stars", []):
            grid = without_star(grid[..., None], nebula, field, *star)[..., 0]
        steps = ((np.arange(FINE) + 0.5) / FINE - 0.5) * field
        (north, east), inner, outer = NEBULAE[name]["around_only"]
        away = np.hypot(steps[:, None] - north, steps[None] - east)
        # The sky just outside the shell, and the shell's brightest parts.
        low, high = np.median(grid[(away > outer) & (away < 1.2 * outer)]), np.percentile(grid[away < inner], 99)
        glow = glow + share * np.clip((grid - low) / (high - low), 0, 1.2)[..., None] * np.array(color)
    return glow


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


def without_halo(grid, nebula, field, ra, dec, radius):
    """Takes the round glare of a bright star off a plate: what every direction shares, down to its level at the radius."""
    center = SkyCoord(nebula["ra_deg"], nebula["dec_deg"], unit="deg").galactic
    east, north = center.spherical_offsets_to(SkyCoord(ra, dec, unit="deg").galactic)
    steps = ((np.arange(len(grid)) + 0.5) / len(grid) - 0.5) * field
    cell = field / len(grid)
    distance = np.hypot(steps[None] - east.arcmin, steps[:, None] - north.arcmin) / cell
    rings = np.arange(int(radius / cell) + 1)
    # A low percentile, or the nebula itself would count as glare.
    glare = np.array([np.percentile(grid[np.abs(distance - ring) <= 1], 30) for ring in rings])
    return grid - np.interp(distance, rings, glare - glare[-1])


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
        level += share * np.stack([wide_blur(image[..., c] * weight, sigma) for c in range(image.shape[2])], axis=-1)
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
    if instrument in (DUST, IRAS):
        path = directory / f"{name}.dust.{field}.fits"
        download(path, HIPS + "?" + urllib.parse.urlencode({
            "hips": instrument["id"], "width": FINE, "height": FINE, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
            "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
        data = np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1]
        for star in NEBULAE[name].get("warm_holes", []):
            data = without_star(data[..., None], nebula, field, *star)[..., 0]
        low, high = np.percentile(data, NEBULAE[name].get("warm_black", 25)), np.percentile(data, 99.7)
        return np.clip((data - low) / (high - low), 0, 1)
    if instrument in (HERSCHEL, HERSCHEL_70):
        # WISE is saturated here. Herschel spans a factor of a thousand, so its logarithm is drawn.
        path = directory / f"{name}.herschel.{field}.fits"
        download(path, HIPS + "?" + urllib.parse.urlencode({
            "hips": instrument["id"], "width": 2 * FINE, "height": 2 * FINE, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
            "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
        data = np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1]
        # A few pixels at the very peak hold no value.
        y, x = np.indices(data.shape) - FINE
        core = np.hypot(x, y) < 0.12 * FINE
        data = np.where(core, np.maximum(data, -neighbours(-neighbours(data, 4).max(axis=0), 4).max(axis=0)), data)
        if "seam" in NEBULAE[name]:
            data = seamless(data, *NEBULAE[name]["seam"])
        low, high = np.percentile(data, NEBULAE[name].get("warm_black", 50)), np.percentile(data, 99.9)
        warm = halved(np.log1p(60 * np.clip((data - low) / (high - low), 0, 1)) / math.log(61))
        return warm ** 1.5
    warm = without_stars(cells(survey(directory, name, WISE, nebula, field)[..., :1], FINE, 50)[..., 0], 0.35, 4)
    if "tint" in NEBULAE[name]:
        for star in NEBULAE[name].get("stars", []):
            warm = without_star(warm[..., None], nebula, field, *star, level=15)[..., 0]
    # The map is empty at stars that saturate it, with a glare around them.
    for star in NEBULAE[name].get("warm_holes", []):
        warm = without_star(warm[..., None], nebula, field, *star)[..., 0]
    low, high = np.percentile(warm, NEBULAE[name].get("warm_black", 25)), np.percentile(warm, 99.7)
    return np.clip((warm - low) / (high - low), 0, 1)


def without_hot_gas(directory, nebula, field, size):
    """The radio light of fast electrons alone, as [row toward north, column toward increasing longitude]."""
    center = SkyCoord(nebula["ra_deg"], nebula["dec_deg"], unit="deg").galactic
    steps = ((np.arange(size) + 0.5) / size - 0.5) * field / 60
    longitude, latitude = np.meshgrid(center.l.deg + steps / math.cos(center.b.rad), center.b.deg + steps)
    maps = []
    for file in CGPS["files"]:
        path = directory / f"{file}.fits"
        download(path, f"https://ws.cadc-ccda.hia-iha.nrc-cnrc.gc.ca/data/pub/CGPS/{file}.fits")
        with fits.open(path) as images:
            data = np.nan_to_num(np.squeeze(images[0].data).astype(float))
            column, row = (np.round(axis).astype(int) for axis in WCS(images[0].header).celestial.wcs_world2pix(longitude, latitude, 0))
        maps.append(data[row.clip(0, data.shape[0] - 1), column.clip(0, data.shape[1] - 1)])
    long, short = maps
    # The short waves are three times as sharp.
    return wide_blur(long, size / field) - (1420 / 408) ** 2.1 * wide_blur(short, 1.6 * size / field)


def hydrogen(directory, name, nebula, field, size):
    """The glow of hydrogen alone, from a survey without stars: for nebulae too wide and faint for a photograph."""
    settings = NEBULAE[name]
    if settings.get("map") is CGPS:
        data = without_hot_gas(directory, nebula, field, size)
    else:
        path = directory / f"{name}.hydrogen.{field}.fits"
        download(path, HIPS + "?" + urllib.parse.urlencode({
            "hips": settings.get("map", HALPHA)["id"], "width": size, "height": size, "fov": field / 60, "projection": "TAN", "coordsys": "galactic",
            "ra": nebula["ra_deg"], "dec": nebula["dec_deg"], "format": "fits"}))
        data = np.nan_to_num(np.squeeze(fits.getdata(path)).astype(float))[:, ::-1]
    if "counts" in settings:
        # Single X-ray photons instead of a glow, or they set the scale.
        data = wide_blur(data, settings["counts"])
    for star in settings.get("stars", []):
        data = without_star(data[..., None], nebula, field, *star, level=settings.get("fill", 15))[..., 0]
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


def developed(directory, name, nebula, picture, black):
    """A photograph without its stars and sky, and its coverage."""
    settings = NEBULAE[name]
    field, size = settings["field"], settings.get("pixels", 1024)
    image, coverage = photograph(directory, picture, nebula, field, 2 * size, settings.get("feather", 0.09))
    # An X-ray picture shows none, only bright knots that would go with them.
    if settings["stars"] is not None:
        image = starless(image, nebula, field, settings["stars"], settings.get("filaments"))
    image, coverage = (np.stack([halved(grid[..., c]) for c in range(grid.shape[2])], axis=-1) for grid in (image, coverage[..., None]))
    return without_sky(image, black, coverage[..., 0] > 0.9), coverage


def prepare(directory, name, nebula):
    """Writes the pictures of a nebula's light and warm dust; returns its entry in the app."""
    settings = NEBULAE[name]
    field, size = settings["field"], settings.get("pixels", 1024)
    if "tint" in settings:
        image, coverage = hydrogen(directory, name, nebula, field, size), 1
    elif "dusty" in settings:
        image, coverage = 1 - np.exp(-resized(warm_dust(directory, name, nebula, field, WISE)[..., None], size) * np.array(settings["dusty"])), 1
    elif "picture" in settings:
        # A survey that comes in color.
        image, coverage = without_sky(survey(directory, name, settings["picture"], nebula, field), settings["black"]) ** settings.get("power", 1), 1
    elif "plates" in settings:
        image, coverage = 1 - np.exp(-resized(plates(directory, name, nebula, field, settings["plates"]), size) ** settings.get("power", 1)), 1
    elif "image" not in settings:
        # Too wide for a photograph with free terms: the survey's plates, whose stars drop out in coarse cells.
        image, coverage = without_sky(cells(natural(survey(directory, name, DSS, nebula, field), settings.get("scattered")), FINE, 35), settings["black"]), 1
        for star in settings.get("stars", []):
            image = without_star(image, nebula, field, *star)
        image = 1 - (1 - np.clip(resized(image, size), 0, 1)) ** settings["stretch"]
    else:
        image, coverage = developed(directory, name, nebula, settings["image"], settings["photo_black"])
        # H-alpha filters miss hydrogen's fainter blue lines, whose share of the red light this adds.
        image[..., 1:] = np.maximum(image[..., 1:], image[..., :1] * np.array(settings.get("blue_lines", [0, 0])))
    if "power" in settings and "image" in settings:
        image = image ** settings["power"]
    if invented := settings.get("invented"):
        # The gas has colors of its own. Those of the picture, or of another one, follow as three more channels, as for `lines` below.
        colors = image if invented is True else developed(directory, name, nebula, invented, settings["photo_black"])[0]
        # A darker picture than the one the gas follows: this lifts its faint light and keeps its hues.
        colors = colors * np.maximum(colors.max(axis=2, keepdims=True), 1e-3) ** (settings.get("invented_power", 1) - 1)
        image = np.concatenate([image, colors], axis=2)
    if "glare" in settings:
        image[..., 1:3] = np.minimum(image[..., 1:3], image[..., :1] * np.array(settings["glare"]))
    if "around_only" in settings and "tint" not in settings:
        (north, east), inner, outer = settings["around_only"]
        steps = ((np.arange(size) + 0.5) / size - 0.5) * field
        x, y = np.meshgrid(steps, steps)
        image = image * smoothstep(outer, inner, np.hypot(y - north, x - east))[..., None]
    if "lines" in settings:
        # A picture through narrow filters in invented colors: red, green and blue as shares of its own, for hydrogen's red and faint blue-green oxygen.
        # The picture itself follows as three more channels, for the card's invented colors.
        image = np.concatenate([image @ np.array(settings["lines"]).T, image], axis=2)
    if "grain" in settings:
        image = np.stack([wide_blur(image[..., c], settings["grain"]) for c in range(image.shape[2])], axis=-1).clip(0, 1)
    if settings.get("surroundings"):
        image, coverage = continued(directory, name, nebula, field, image, coverage[..., 0]), 1
    steps = (np.arange(size) + 0.5) / size * 2 - 1
    image = np.clip(image * smoothstep(0.98, 0.72, np.hypot(*np.meshgrid(steps, steps)))[..., None] * coverage, 0, 0.97)
    instrument = {"herschel": HERSCHEL, "herschel-70": HERSCHEL_70, "planck": DUST, "iras": IRAS, "light": None}.get(settings.get("warm"), WISE)
    steps = (np.arange(FINE) + 0.5) / FINE * 2 - 1
    # Too small for any dust map: the dust follows the light.
    warm = (warm_dust(directory, name, nebula, field, instrument) if instrument else resized(image[..., -3:].max(axis=2, keepdims=True), FINE)[..., 0]) * smoothstep(1, 0.8, np.hypot(*np.meshgrid(steps, steps)))
    if "around_only" in settings and "tint" not in settings and "image" not in settings:
        # The clouds around these small nebulae would end in a hard edge.
        (north, east), inner, outer = settings["around_only"]
        x, y = np.meshgrid(steps * field / 2, steps * field / 2)
        warm = warm * smoothstep(outer, 0.5 * inner, np.hypot(y - north, x - east))
    # Square roots spend the picture's levels on the faint dust.
    Image.fromarray(np.round(np.sqrt(np.repeat(warm[..., None], 3, 2)) * 255).astype(np.uint8)[::-1, ::-1]).save(directory / f"{name}.warm.png")
    for kind, channels in (("trace", image[..., :3]), ("invented", image[..., 3:])):
        if channels.size:
            Image.fromarray((channels * 255).astype(np.uint8)[::-1, ::-1]).save(directory / f"{name}.{kind}.png")
    if "image" not in settings:
        credit = (settings.get("map", HALPHA) if "tint" in settings else WISE if "dusty" in settings else PLATES if "plates" in settings else settings.get("picture", DSS))["label"] + (f"; {DSS['label']}" if "reflected" in settings else "")
    else:
        source = ESO[settings["image"]]
        credit = f"{source['credit']} ({source.get('license', 'CC BY 4.0')}), {source.get('page') or 'https://www.eso.org/public/images/' + settings['image'] + '/'}"
    gain = {"gain": settings["gain"]} if "gain" in settings else {}
    return {"field_arcmin": field, **gain, "sources": list(dict.fromkeys([credit, *([instrument["label"]] if instrument else [])]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--only", help="Comma-separated nebula ids")
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=True)
    nebulae = {row["id"]: row["nebula"] for row in json.loads(OBJECTS.read_text())["objects"]}
    # Offsets of a nebula whose catalogued position was corrected later still count from the old one.
    for entry in json.loads(ADDITIONS.read_text())["objects"]:
        if origin := entry.get("model_origin_deg"):
            nebulae[entry["id"]] = {**nebulae[entry["id"]], "ra_deg": origin[0], "dec_deg": origin[1]}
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
