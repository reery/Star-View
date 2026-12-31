#!/usr/bin/env python3
"""Author the galaxy overlay: the Local Group and selected nearby galaxies.

Model tilts and substructure are illustrative. Positions are derived from the J2000
center and the adopted distance with the same IAU rotation the app uses, so the map, the cards
and the drawn models agree. Apparent sizes trace the optical extent or the half-light ellipse. Nearby galaxies take their centers, distances, structure,
velocities and masses from frozen Local Volume Database rows, each with its cited paper.

Usage: author-galaxies.py --write | --check
"""

import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIRECTORY = ROOT / 'src/data/overlays/galaxies'
LVDB = ROOT / 'catalog-work/local-volume-database/lvdb-v1.1.2-galaxies.csv'

# IAU ICRS-to-Galactic rotation, as ICRS_TO_GALACTIC_ROWS in src/catalog-model.ts.
ICRS_TO_GALACTIC = (
    (-0.0548755604, -0.8734370902, -0.4838350155),
    (0.4941094279, -0.4448296300, 0.7469822445),
    (-0.8676661490, -0.1980763734, 0.4559837762),
)

NED = 'NASA/IPAC Extragalactic Database (NED)'
WIKIPEDIA = 'https://en.wikipedia.org/wiki/'


def source(label: str, url: str) -> dict:
    return {'label': label, 'url': url}


LVDB_SOURCE = source('Pace (2025), Local Volume Database v1.1.2', 'https://doi.org/10.33232/001c.144859')


def lvdb_magnitude(absolute_v: float, error_v: float) -> dict:
    """Integrated absolute V magnitude from the galaxy's Local Volume Database v1.1.2 row (`M_V`, `M_V_em`, `M_V_ep`)."""
    return {'absolute_v': absolute_v, 'error_v': error_v, 'source': LVDB_SOURCE}


GALAXIES = [
    {
        'id': 'milky-way',
        'name': 'Milky Way',
        'designations': ['The Galaxy', 'Galactic Center'],
        'constellation': 'Sagittarius',
        'notes': 'The home galaxy of the Sun. Its map position is the Galactic Center, marked by the black hole Sagittarius A*; the drawn model is the Reid et al. (2019) spiral-arm fit centered 8.15 kpc away. The center distance follows the GRAVITY Collaboration (2022) four-star orbit fit, 8277 ± 9 (stat) ± 30 (sys) pc; it supersedes their S2-only 2019 value of 8178 ± 13 (stat) ± 22 (sys) pc, which predates the 2021 correction of the instrument\'s optical aberrations (https://doi.org/10.1051/0004-6361/201935656). Its integrated absolute magnitude, M_V = −21.51 (−0.39, +0.37), is the Licquia, Newman & Brinchmann (2015) estimate from SDSS galaxies that match its stellar mass and star formation rate, for h = 0.7; van den Bergh (2003) lists M_V = −20.9 without an uncertainty (https://arxiv.org/abs/astro-ph/0305042).',
        'morphology': 'SB(rs)bc',
        'classification': 'Barred spiral galaxy',
        # Sagittarius A*, SIMBAD ICRS position (Petrov et al. 2011 VLBA), shared with its compact-remnant record.
        'ra_deg': 266.416816625, 'dec_deg': -29.007824972,
        # Statistical and systematic errors (9 and 30 pc) combined.
        'distance_pc': 8277, 'distance_error_pc': 31,
        'distance_method': 'Orbits of the stars S2, S29, S38 and S55 around Sagittarius A* (GRAVITY interferometry)',
        'distance_source': source('GRAVITY Collaboration (2022)', 'https://doi.org/10.1051/0004-6361/202142465'),
        'diameter_pc': 26800, 'angular_size_deg': None,
        'size_source': source('Goodwin, Gribbin & Hendry (1998), D25 isophote', 'https://ui.adsabs.harvard.edu/abs/1998Obs...118..201G'),
        'star_count': [1e11, 4e11], 'star_count_source': source('Wikipedia: Milky Way', WIKIPEDIA + 'Milky_Way'),
        'total_mass': {
            'value_solar': 1.28e12, 'lower_error_solar': 0.48e12, 'upper_error_solar': 0.97e12,
            'scope': 'Virial mass, including dark matter, implied by Gaia DR2 motions of 34 halo globular clusters',
            'source': source('Watkins et al. (2019)', 'https://doi.org/10.3847/1538-4357/ab089f'),
        },
        # Section 6.2 at h = 0.7; Table 3 lists M_V − 5 log h = −20.74 (−0.39, +0.37). The error is the mean of the two bars.
        'population': {'absolute_v': -21.51, 'error_v': 0.38,
                       'source': source('Licquia, Newman & Brinchmann (2015), from Milky Way analog galaxies', 'https://doi.org/10.1088/0004-637X/809/1/96')},
        'radial_velocity_kms': None, 'radial_velocity_error_kms': None, 'radial_velocity_source': None,
        'model_radius_pc': 15000,
        'palette': {'real': '#ffe2b8', 'exaggerated': '#ffcd85'},
        'model_note': 'Generated from published spiral-arm fits (Reid et al. 2019) with a bar, bulge and dust lanes; the Sun sits on the inner edge of the Local Arm.',
    },
    {
        'id': 'large-magellanic-cloud',
        'name': 'Large Magellanic Cloud',
        'designations': ['LMC', 'Nubecula Major', 'ESO 56-115', 'PGC 17223'],
        'constellation': 'Dorado',
        'notes': 'The largest satellite galaxy of the Milky Way, straddling Dorado and Mensa.',
        'morphology': 'SB(s)m',
        'classification': 'Barred Magellanic spiral galaxy',
        'ra_deg': 80.89416667, 'dec_deg': -69.75611111,
        'distance_pc': 49590, 'distance_error_pc': 547,
        'distance_method': 'Detached late-type eclipsing binaries',
        'distance_source': source('Pietrzyński et al. (2019)', 'https://doi.org/10.1038/s41586-019-0999-4'),
        'angular_size_deg': [10.75, 9.17],
        'size_source': source('Wikipedia: Large Magellanic Cloud (RC3 isophotal size)', WIKIPEDIA + 'Large_Magellanic_Cloud'),
        'star_count': [2e10, 2e10], 'star_count_source': source('Wikipedia: Large Magellanic Cloud', WIKIPEDIA + 'Large_Magellanic_Cloud'),
        'total_mass': {
            'value_solar': 1.38e11, 'lower_error_solar': 0.24e11, 'upper_error_solar': 0.27e11,
            'scope': 'Total mass, including dark matter, needed to bend the Orphan stream',
            'source': source('Erkal et al. (2019)', 'https://doi.org/10.1093/mnras/stz1371'),
        },
        # LVDB adopts de Vaucouleurs et al. (1991), RC3.
        'population': lvdb_magnitude(-18.08, 0.1),
        'radial_velocity_kms': 278.0, 'radial_velocity_error_kms': 2.0, 'radial_velocity_source': source(NED, 'https://ned.ipac.caltech.edu/byname?objname=LMC'),
        'model_radius_pc': 4700,
        'palette': {'real': '#dfe5ff', 'exaggerated': '#a9c0ff'},
        'model_note': 'An inclined disk with the off-center bar, one dominant spiral arm and the Tarantula Nebula; the northeast side is nearer.',
    },
    {
        'id': 'small-magellanic-cloud',
        'name': 'Small Magellanic Cloud',
        'designations': ['SMC', 'Nubecula Minor', 'NGC 292', 'PGC 3085'],
        'constellation': 'Tucana',
        'notes': 'A dwarf galaxy and satellite of the Milky Way, across Tucana and part of Hydrus.',
        'morphology': 'SB(s)m pec',
        'classification': 'Barred dwarf irregular galaxy',
        'ra_deg': 13.18666667, 'dec_deg': -72.82861111,
        'distance_pc': 62440, 'distance_error_pc': 935,
        'distance_method': 'Detached late-type eclipsing binaries',
        'distance_source': source('Graczyk et al. (2020)', 'https://doi.org/10.3847/1538-4357/abbb2b'),
        'angular_size_deg': [5.333, 3.083],
        'size_source': source('Wikipedia: Small Magellanic Cloud (RC3 isophotal size)', WIKIPEDIA + 'Small_Magellanic_Cloud'),
        'star_count': [3e9, 3e9], 'star_count_source': source('Wikipedia: Small Magellanic Cloud', WIKIPEDIA + 'Small_Magellanic_Cloud'),
        # LVDB adopts de Vaucouleurs et al. (1991), RC3.
        'population': lvdb_magnitude(-16.79, 0.2),
        'radial_velocity_kms': 145.6, 'radial_velocity_error_kms': 0.6, 'radial_velocity_source': source(NED, 'https://ned.ipac.caltech.edu/byname?objname=SMC'),
        'model_radius_pc': 2900,
        'palette': {'real': '#e2e7ff', 'exaggerated': '#b4c8ff'},
        'model_note': 'An elongated body stretched along the line of sight, nearer in the northeast, with a bar of young stars and the Wing toward the Large Magellanic Cloud.',
    },
    {
        'id': 'andromeda-galaxy',
        'name': 'Andromeda Galaxy',
        'designations': ['M31', 'Messier 31', 'NGC 224', 'UGC 454', 'PGC 2557'],
        'constellation': 'Andromeda',
        'notes': 'The nearest large spiral galaxy and the largest member of the Local Group.',
        'morphology': 'SA(s)b',
        'classification': 'Spiral galaxy',
        'ra_deg': 10.68479292, 'dec_deg': 41.269065,
        'distance_pc': 761000, 'distance_error_pc': 11000,
        'distance_method': 'Near-infrared Cepheid period–luminosity relations (HST)',
        'distance_source': source('Li et al. (2021)', 'https://doi.org/10.3847/1538-4357/ac1597'),
        'angular_size_deg': [3.167, 1.0],
        'size_source': source('Wikipedia: Andromeda Galaxy (isophotal size)', WIKIPEDIA + 'Andromeda_Galaxy'),
        'star_count': [1e12, 1e12], 'star_count_source': source('Wikipedia: Andromeda Galaxy', WIKIPEDIA + 'Andromeda_Galaxy'),
        # Table 1, at 760 kpc, as adopted here; published without an uncertainty. The Local Volume Database has no M_V for M31.
        'population': {'absolute_v': -21.2, 'error_v': None,
                       'source': source('van den Bergh (2003), History of the Local Group', 'https://arxiv.org/abs/astro-ph/0305042')},
        'radial_velocity_kms': -297.1, 'radial_velocity_error_kms': 0.9, 'radial_velocity_source': source(NED, 'https://ned.ipac.caltech.edu/byname?objname=M31'),
        'model_radius_pc': 21000,
        'palette': {'real': '#fff0dc', 'exaggerated': '#ffd59a'},
        'model_note': 'A disk tilted 77° to face-on, with its long axis at position angle 38°, a large bulge, the star-forming ring and dust lanes on the nearer northwest side.',
    },
    {
        'id': 'triangulum-galaxy',
        'name': 'Triangulum Galaxy',
        'designations': ['M33', 'Messier 33', 'NGC 598', 'UGC 1117', 'PGC 5818'],
        'constellation': 'Triangulum',
        'notes': 'The third-largest member of the Local Group, after the Andromeda Galaxy and the Milky Way.',
        'morphology': 'SA(s)cd',
        'classification': 'Spiral galaxy',
        'ra_deg': 23.46204167, 'dec_deg': 30.66022222,
        'distance_pc': 840000, 'distance_error_pc': 11000,
        'distance_method': 'Cepheid period–luminosity relation (HST)',
        'distance_source': source('Breuval et al. (2023)', 'https://doi.org/10.3847/1538-4357/acd3f4'),
        'angular_size_deg': [1.18, 0.695],
        'size_source': source('Wikipedia: Triangulum Galaxy (SIMBAD isophotal size)', WIKIPEDIA + 'Triangulum_Galaxy'),
        'star_count': [3e10, 4e10], 'star_count_source': source('Wikipedia: Triangulum Galaxy', WIKIPEDIA + 'Triangulum_Galaxy'),
        # LVDB adopts McConnachie (2012).
        'population': lvdb_magnitude(-18.97, 0.1),
        'radial_velocity_kms': -179.2, 'radial_velocity_error_kms': 0.8, 'radial_velocity_source': source(NED, 'https://ned.ipac.caltech.edu/byname?objname=M33'),
        'model_radius_pc': 8700,
        'palette': {'real': '#e6ebff', 'exaggerated': '#b8caff'},
        'model_note': 'A loosely wound, patchy spiral tilted 54° to face-on, with its long axis at position angle 22°, a small nucleus and NGC 604.',
    },
]

# Papers behind the adopted Local Volume Database values, by ADS bibcode.
REFERENCES = {
    'Higgs2021MNRAS.503..176H': source('Higgs et al. (2021)', 'https://ui.adsabs.harvard.edu/abs/2021MNRAS.503..176H/abstract'),
    'Kirby2014MNRAS.439.1015K': source('Kirby et al. (2014)', 'https://ui.adsabs.harvard.edu/abs/2014MNRAS.439.1015K/abstract'),
    'McQuinn2017ApJ...834...78M': source('McQuinn et al. (2017)', 'https://ui.adsabs.harvard.edu/abs/2017ApJ...834...78M/abstract'),
    'Yan2025ApJ...986...54Y': source('Yan et al. (2025)', 'https://ui.adsabs.harvard.edu/abs/2025ApJ...986...54Y/abstract'),
    'Leaman2012ApJ...750...33L': source('Leaman et al. (2012)', 'https://ui.adsabs.harvard.edu/abs/2012ApJ...750...33L/abstract'),
    'Dolphin2002AJ....123.3154D': source('Dolphin et al. (2002)', 'https://ui.adsabs.harvard.edu/abs/2002AJ....123.3154D/abstract'),
    'Kirby2017ApJ...834....9K': source('Kirby et al. (2017)', 'https://ui.adsabs.harvard.edu/abs/2017ApJ...834....9K/abstract'),
    'Belokurov2007ApJ...654..897B': source('Belokurov et al. (2007)', 'https://ui.adsabs.harvard.edu/abs/2007ApJ...654..897B/abstract'),
    'MutluPakdil2018ApJ...863...25M': source('Mutlu-Pakdil et al. (2018)', 'https://ui.adsabs.harvard.edu/abs/2018ApJ...863...25M/abstract'),
    'Walker2015ApJ...808..108W': source('Walker et al. (2015)', 'https://ui.adsabs.harvard.edu/abs/2015ApJ...808..108W/abstract'),
    'Tully2009AJ....138..323T': source('Tully et al. (2009)', 'https://ui.adsabs.harvard.edu/abs/2009AJ....138..323T/abstract'),
    'Walter2008AJ....136.2563W': source('Walter et al. (2008)', 'https://ui.adsabs.harvard.edu/abs/2008AJ....136.2563W/abstract'),
    'Newman2024ApJ...966..175N': source('Newman et al. (2024)', 'https://ui.adsabs.harvard.edu/abs/2024ApJ...966..175N/abstract'),
    'Makarov2014A&A...570A..13M': source('Makarov et al. (2014)', 'https://ui.adsabs.harvard.edu/abs/2014A&A...570A..13M/abstract'),
    'Karachentsev2013AJ....145..101K': source('Karachentsev et al. (2013)', 'https://ui.adsabs.harvard.edu/abs/2013AJ....145..101K/abstract'),
    'RadburnSmith2011ApJS..195...18R': source('Radburn-Smith et al. (2011)', 'https://ui.adsabs.harvard.edu/abs/2011ApJS..195...18R/abstract'),
    'Westmeier2017MNRAS.472.4832W': source('Westmeier et al. (2017)', 'https://ui.adsabs.harvard.edu/abs/2017MNRAS.472.4832W/abstract'),
    'McConnachie2012AJ....144....4M': source('McConnachie (2012)', 'https://doi.org/10.1088/0004-6256/144/1/4'),
    'Oakes2022ApJ...929..116O': source('Oakes et al. (2022)', 'https://doi.org/10.3847/1538-4357/ac5b07'),
    'MartinezVazquez2015MNRAS.454.1509M': source('Martínez-Vázquez et al. (2015)', 'https://doi.org/10.1093/mnras/stv2014'),
    'Bhardwaj2024AJ....167..247B': source('Bhardwaj et al. (2024)', 'https://doi.org/10.3847/1538-3881/ad38b6'),
    'Garofalo2025A&A...695A..88G': source('Garofalo et al. (2025)', 'https://doi.org/10.1051/0004-6361/202452619'),
    'Karczmarek2015AJ....150...90K': source('Karczmarek et al. (2015)', 'https://doi.org/10.1088/0004-6256/150/3/90'),
    'Lee2009ApJ...703..692L': source('Lee et al. (2009)', 'https://doi.org/10.1088/0004-637X/703/1/692'),
    'Stetson2014PASP..126..616S': source('Stetson et al. (2014)', 'https://doi.org/10.1086/677352'),
    'Monelli2025A&A...700A.201M': source('Monelli et al. (2025)', 'https://doi.org/10.1051/0004-6361/202453567'),
    'Savino2022ApJ...938..101S': source('Savino et al. (2022)', 'https://doi.org/10.3847/1538-4357/ac91cb'),
    'Wang2019ApJ...881..118W': source('Wang et al. (2019)', 'https://doi.org/10.3847/1538-4357/ab31a9'),
    'Munoz2018ApJ...860...66M': source('Muñoz et al. (2018)', 'https://doi.org/10.3847/1538-4357/aac16b'),
    'Sato2026arXiv260916476S': source('Sato et al. (2026)', 'https://doi.org/10.48550/arXiv.2609.16476'),
    'Cicuendez2018A&A...609A..53C': source('Cicuéndez et al. (2018)', 'https://doi.org/10.1051/0004-6361/201731450'),
    'Crnojevic2014MNRAS.445.3862C': source('Crnojević et al. (2014)', 'https://doi.org/10.1093/mnras/stu2003'),
    'Walker2009AJ....137.3100W': source('Walker et al. (2009)', 'https://doi.org/10.1088/0004-6256/137/2/3100'),
    'Geha2026ApJ...999..140G': source('Geha et al. (2026)', 'https://doi.org/10.3847/1538-4357/ae290d'),
    'Anand2018AJ....156..105A': source('Anand et al. (2018)', 'https://ui.adsabs.harvard.edu/abs/2018AJ....156..105A/abstract'),
    'McQuinn2016AJ....152..144M': source('McQuinn et al. (2016)', 'https://ui.adsabs.harvard.edu/abs/2016AJ....152..144M/abstract'),
    'McQuinn2017AJ....154...51M': source('McQuinn et al. (2017)', 'https://ui.adsabs.harvard.edu/abs/2017AJ....154...51M/abstract'),
    'Hoyt2019ApJ...882..150H': source('Hoyt et al. (2019)', 'https://ui.adsabs.harvard.edu/abs/2019ApJ...882..150H/abstract'),
    'Koribalski2004AJ....128...16K': source('Koribalski et al. (2004)', 'https://ui.adsabs.harvard.edu/abs/2004AJ....128...16K/abstract'),
    'Haynes2011AJ....142..170H': source('Haynes et al. (2011)', 'https://ui.adsabs.harvard.edu/abs/2011AJ....142..170H/abstract'),
    'Wegner2003AJ....126.2268W': source('Wegner et al. (2003)', 'https://ui.adsabs.harvard.edu/abs/2003AJ....126.2268W/abstract'),
    'Huchtmeier1985A&A...143..216H': source('Huchtmeier & Seiradakis (1985)', 'https://ui.adsabs.harvard.edu/abs/1985A&A...143..216H/abstract'),
    'Doyle2005MNRAS.361...34D': source('Doyle et al. (2005)', 'https://ui.adsabs.harvard.edu/abs/2005MNRAS.361...34D/abstract'),
    'Jacobs2009AJ....138..332J': source('Jacobs et al. (2009)', 'https://ui.adsabs.harvard.edu/abs/2009AJ....138..332J/abstract'),
    'Kourkchi2020ApJ...902..145K': source('Kourkchi et al. (2020)', 'https://ui.adsabs.harvard.edu/abs/2020ApJ...902..145K/abstract'),
    'Kovac2009MNRAS.400..743K': source('Kovač et al. (2009)', 'https://ui.adsabs.harvard.edu/abs/2009MNRAS.400..743K/abstract'),
    'Dalcanton2009ApJS..183...67D': source('Dalcanton et al. (2009)', 'https://ui.adsabs.harvard.edu/abs/2009ApJS..183...67D/abstract'),
    'Hoffman1996ApJS..105..269H': source('Hoffman et al. (1996)', 'https://ui.adsabs.harvard.edu/abs/1996ApJS..105..269H/abstract'),
    'Battaglia2012MNRAS.424.1113B': source('Battaglia et al. (2012)', 'https://ui.adsabs.harvard.edu/abs/2012MNRAS.424.1113B/abstract'),
    'Kacharov2017MNRAS.466.2006K': source('Kacharov et al. (2017)', 'https://ui.adsabs.harvard.edu/abs/2017MNRAS.466.2006K/abstract'),
    'Ji2021ApJ...921...32J': source('Ji et al. (2021)', 'https://ui.adsabs.harvard.edu/abs/2021ApJ...921...32J/abstract'),
    'Vivas2022ApJ...926...78V': source('Vivas et al. (2022)', 'https://ui.adsabs.harvard.edu/abs/2022ApJ...926...78V/abstract'),
    'Torrealba2016MNRAS.459.2370T': source('Torrealba et al. (2016)', 'https://ui.adsabs.harvard.edu/abs/2016MNRAS.459.2370T/abstract'),
    'Vivas2020MNRAS.492.1061V': source('Vivas et al. (2020)', 'https://ui.adsabs.harvard.edu/abs/2020MNRAS.492.1061V/abstract'),
    'Cappellari2011MNRAS.413..813C': source('Cappellari et al. (2011)', 'https://ui.adsabs.harvard.edu/abs/2011MNRAS.413..813C/abstract'),
    'Kent2008AJ....136..713K': source('Kent et al. (2008)', 'https://ui.adsabs.harvard.edu/abs/2008AJ....136..713K/abstract'),
    'Carr2025AJ....169..150C': source('Carr et al. (2025)', 'https://ui.adsabs.harvard.edu/abs/2025AJ....169..150C/abstract'),
    'Smith2000MNRAS.313..469S': source('Smith et al. (2000)', 'https://ui.adsabs.harvard.edu/abs/2000MNRAS.313..469S/abstract'),
    'Springob2005ApJS..160..149S': source('Springob et al. (2005)', 'https://ui.adsabs.harvard.edu/abs/2005ApJS..160..149S/abstract'),
    'DESI2024AJ....168...58D': source('DESI Collaboration (2024)', 'https://ui.adsabs.harvard.edu/abs/2024AJ....168...58D/abstract'),
    'deVaucouleurs1991': source('de Vaucouleurs et al. (1991), RC3', 'https://ui.adsabs.harvard.edu/abs/1991rc3..book.....D/abstract'),
    'RC3+2MASS': source('de Vaucouleurs et al. (1991), RC3; position angle from the 2MASS Extended Source Catalog (Skrutskie et al. 2006)', 'https://ui.adsabs.harvard.edu/abs/1991rc3..book.....D/abstract'),
}
DISTANCE_METHODS = {
    'Jacobs2009AJ....138..332J': 'Tip of the red giant branch',
    'Dalcanton2009ApJS..183...67D': 'Tip of the red giant branch',
    'Battaglia2012MNRAS.424.1113B': 'Tip of the red giant branch',
    'Vivas2022ApJ...926...78V': 'RR Lyrae stars',
    'Vivas2020MNRAS.492.1061V': 'RR Lyrae stars',
    'Anand2018AJ....156..105A': 'Tip of the red giant branch',
    'McQuinn2016AJ....152..144M': 'Tip of the red giant branch',
    'McQuinn2017AJ....154...51M': 'Tip of the red giant branch',
    'Hoyt2019ApJ...882..150H': 'Tip of the red giant branch',
    'Higgs2021MNRAS.503..176H': 'Tip of the red giant branch',
    'McQuinn2017ApJ...834...78M': 'Tip of the red giant branch',
    'Yan2025ApJ...986...54Y': 'RR Lyrae stars (HST and JWST)',
    'Dolphin2002AJ....123.3154D': 'RR Lyrae stars',
    'Belokurov2007ApJ...654..897B': 'Color–magnitude diagram fit',
    'MutluPakdil2018ApJ...863...25M': 'Color–magnitude diagram fit',
    'Tully2009AJ....138..323T': 'Tip of the red giant branch',
    'McConnachie2012AJ....144....4M': 'Cepheid variables',
    'Newman2024ApJ...966..175N': 'Tip of the red giant branch',
    'RadburnSmith2011ApJS..195...18R': 'Tip of the red giant branch',
    'Oakes2022ApJ...929..116O': 'Average of the red giant branch tip, RR Lyrae stars and the horizontal branch',
    'MartinezVazquez2015MNRAS.454.1509M': 'RR Lyrae period–Wesenheit relations',
    'Bhardwaj2024AJ....167..247B': 'Near-infrared RR Lyrae period–luminosity relations',
    'Garofalo2025A&A...695A..88G': 'RR Lyrae stars (Gaia DR3)',
    'Karczmarek2015AJ....150...90K': 'Near-infrared RR Lyrae period–luminosity relations',
    'Lee2009ApJ...703..692L': 'Synthetic color–magnitude diagram fit',
    'Stetson2014PASP..126..616S': 'RR Lyrae stars',
    'Monelli2025A&A...700A.201M': 'RR Lyrae stars',
    'Savino2022ApJ...938..101S': 'RR Lyrae stars (HST)',
}
# The database adopts McConnachie's (2012) compiled Sagittarius distance, measured by Monaco et al. (2004).
MONACO_2004 = source('Monaco et al. (2004)', 'https://arxiv.org/abs/astro-ph/0406350')
# Old, dust-free stellar populations.
DWARF_PALETTE = {'real': '#fff0e0', 'exaggerated': '#ffd49e'}
# The metal-rich stars of giant ellipticals, as in the ESO and Legacy Survey images.
GIANT_PALETTE = {'real': '#ffebd4', 'exaggerated': '#ffc98a'}

# Curated fields; everything else comes from the Local Volume Database row `lvdb`. `size_arcmin` is the
# Wikipedia apparent size in visible light of Andromeda's bright satellites. Dwarf spheroidals are fainter than
# the isophotes such sizes trace, so theirs is the half-light ellipse, twice the half-light radius. Dynamical masses ship only for the classical dwarf spheroidals,
# where the half-light estimator applies: Sagittarius is being torn apart, and Andromeda's dwarf ellipticals
# rotate, so their estimates fall below their stellar masses.
DWARFS = [
    {'id': 'sagittarius-dwarf-galaxy', 'lvdb': 'sagittarius_1', 'name': 'Sagittarius Dwarf Galaxy',
     'designations': ['Sagittarius Dwarf Spheroidal Galaxy', 'Sgr dSph', 'Sag DEG', 'PGC 4689212'], 'constellation': 'Sagittarius',
     'notes': 'The nearest satellite galaxy known at its discovery in 1994, beyond the Galactic Center and being torn apart by the Milky Way.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': False,
     'distance_method': 'Tip of the red giant branch', 'distance_source': MONACO_2004},
    {'id': 'fornax-dwarf-galaxy', 'lvdb': 'fornax_1', 'name': 'Fornax Dwarf Galaxy',
     'designations': ['Fornax Dwarf Spheroidal', 'ESO 356-4', 'PGC 10074'], 'constellation': 'Fornax',
     'notes': 'A dwarf spheroidal satellite of the Milky Way with six globular clusters.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'sculptor-dwarf-galaxy', 'lvdb': 'sculptor_1', 'name': 'Sculptor Dwarf Galaxy',
     'designations': ['Sculptor Dwarf Spheroidal', 'ESO 351-30', 'PGC 3589'], 'constellation': 'Sculptor',
     'notes': 'A dwarf spheroidal satellite of the Milky Way, home to the most metal-poor star known outside it.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'draco-dwarf-galaxy', 'lvdb': 'draco_1', 'name': 'Draco Dwarf Galaxy',
     'designations': ['Draco Dwarf', 'Draco dSph', 'UGC 10822', 'DDO 208', 'PGC 60095'], 'constellation': 'Draco',
     'notes': 'A faint dwarf spheroidal satellite of the Milky Way, dominated by dark matter.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'ursa-minor-dwarf-galaxy', 'lvdb': 'ursa_minor_1', 'name': 'Ursa Minor Dwarf Galaxy',
     'designations': ['Ursa Minor Dwarf', 'UMi dSph', 'UGC 9749', 'DDO 199', 'PGC 54074'], 'constellation': 'Ursa Minor',
     'notes': 'A dwarf spheroidal satellite of the Milky Way whose stars formed in a single early burst.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'carina-dwarf-galaxy', 'lvdb': 'carina_1', 'name': 'Carina Dwarf Galaxy',
     'designations': ['Carina Dwarf Spheroidal Galaxy', 'ESO 206-220', 'PGC 19441'], 'constellation': 'Carina',
     'notes': 'A dim dwarf spheroidal satellite of the Milky Way, discovered in 1977.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'sextans-dwarf-galaxy', 'lvdb': 'sextans_1', 'name': 'Sextans Dwarf Galaxy',
     'designations': ['Sextans Dwarf Spheroidal', 'Sextans I', 'PGC 88608'], 'constellation': 'Sextans',
     'notes': 'A very diffuse dwarf spheroidal satellite of the Milky Way, discovered in 1990.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'leo-i-dwarf-galaxy', 'lvdb': 'leo_1', 'name': 'Leo I Dwarf Galaxy',
     'designations': ['Leo I', 'Regulus Dwarf', 'UGC 5470', 'DDO 74', 'PGC 29488'], 'constellation': 'Leo',
     'notes': 'One of the most distant satellites of the Milky Way, 12 arcminutes from Regulus.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'leo-ii-dwarf-galaxy', 'lvdb': 'leo_2', 'name': 'Leo II Dwarf Galaxy',
     'designations': ['Leo II', 'Leo B', 'UGC 6253', 'DDO 93', 'PGC 34176'], 'constellation': 'Leo',
     'notes': 'A distant dwarf spheroidal satellite of the Milky Way.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': True},
    {'id': 'messier-32', 'lvdb': 'm_032', 'name': 'Messier 32', 'wikipedia': 'Messier_32',
     'designations': ['M32', 'NGC 221', 'UGC 452', 'PGC 2555', 'Arp 168'], 'constellation': 'Andromeda',
     'notes': 'A compact elliptical satellite of the Andromeda Galaxy, seen against its disk.',
     'morphology': 'cE2', 'classification': 'Compact elliptical galaxy', 'size_arcmin': [8.7, 6.5], 'mass': False},
    {'id': 'messier-110', 'lvdb': 'ngc_0205', 'name': 'Messier 110', 'wikipedia': 'Messier_110',
     'designations': ['M110', 'NGC 205', 'UGC 426', 'PGC 2429'], 'constellation': 'Andromeda',
     'notes': 'A dwarf elliptical satellite of the Andromeda Galaxy and the last entry of the Messier catalog.',
     'morphology': 'dE5 pec', 'classification': 'Dwarf elliptical galaxy', 'size_arcmin': [21.9, 11.0], 'mass': False,
     # The database's 28° comes from Choi et al. (2002), who measure it from the direction to M31, not from north.
     'position_angle': (170.0, source('McConnachie (2012); position angle from de Vaucouleurs et al. (1991), RC3', 'https://doi.org/10.1088/0004-6256/144/1/4'))},
    {'id': 'ngc-185', 'lvdb': 'ngc_0185', 'name': 'NGC 185', 'wikipedia': 'NGC_185',
     'designations': ['Caldwell 18', 'UGC 396', 'PGC 2329'], 'constellation': 'Cassiopeia',
     'notes': 'A dwarf elliptical satellite of the Andromeda Galaxy with young star clusters and an active nucleus.',
     'morphology': 'dE3', 'classification': 'Dwarf elliptical galaxy', 'size_arcmin': [11.7, 10.0], 'mass': False},
    {'id': 'ngc-147', 'lvdb': 'ngc_0147', 'name': 'NGC 147', 'wikipedia': 'NGC_147',
     'designations': ['Caldwell 17', 'UGC 326', 'DDO 3', 'PGC 2004'], 'constellation': 'Cassiopeia',
     'notes': 'A dwarf elliptical satellite of the Andromeda Galaxy, paired with NGC 185.',
     'morphology': 'dE5', 'classification': 'Dwarf elliptical galaxy', 'size_arcmin': [13.2, 7.8], 'mass': False},
    {'id': 'phoenix-dwarf', 'lvdb': 'phoenix_1', 'name': 'Phoenix Dwarf',
     'designations': ['Phoenix Dwarf Galaxy', 'ESO 245-7', 'PGC 6830'], 'constellation': 'Phoenix',
     'notes': 'A small galaxy at the edge of the Local Group, with young stars in its center and gas beside it.',
     'morphology': 'dIrr/dSph', 'classification': 'Transition dwarf galaxy', 'mass': False},
    {'id': 'antlia-ii', 'lvdb': 'antlia_2', 'name': 'Antlia II',
     'designations': ['Antlia 2', 'Ant II'], 'constellation': 'Antlia',
     'notes': 'A ghostly satellite of the Milky Way, nearly as wide as the Large Magellanic Cloud but thousands of times fainter.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': False},
    {'id': 'crater-ii', 'lvdb': 'crater_2', 'name': 'Crater II',
     'designations': ['Crater 2', 'Cra II'], 'constellation': 'Crater',
     'notes': 'A wide, extremely faint satellite of the Milky Way with unusually slow stars.',
     'morphology': 'dSph', 'classification': 'Dwarf spheroidal galaxy', 'mass': False,
     # Torrealba et al. (2016) fit a circular shape.
     'position_angle': (0, REFERENCES['Torrealba2016MNRAS.459.2370T'])},
]


OPEN_NGC = source('OpenNGC (M. Verga, CC BY-SA 4.0), apparent axes', 'https://github.com/mattiaverga/OpenNGC')
NEARBY = [
    {'id': 'barnards-galaxy', 'lvdb': 'ngc_6822', 'name': 'Barnard’s Galaxy',
     'designations': ['NGC 6822', 'IC 4895', 'Caldwell 57'], 'constellation': 'Sagittarius', 'morphology': 'IB', 'classification': 'Barred dwarf irregular galaxy',
     'notes': 'A short bar of blue stars with bright hydrogen bubbles across its northern end.',
     'size_arcmin': [17.38, 16.75], 'angle': 10, 'inclination': 35},
    {'id': 'ic-10', 'lvdb': 'ic_0010', 'name': 'IC 10',
     'designations': ['UGC 192', 'PGC 1305'], 'constellation': 'Cassiopeia', 'morphology': 'IB', 'classification': 'Dwarf starburst galaxy',
     'notes': 'Compact knots of hot stars behind patchy dust in the nearest known starburst.',
     'size_arcmin': [6.76, 6.03], 'angle': 129, 'inclination': 35},
    {'id': 'ic-1613', 'lvdb': 'ic_1613', 'name': 'IC 1613',
     'designations': ['Caldwell 51', 'UGC 668'], 'constellation': 'Cetus', 'morphology': 'Im', 'classification': 'Dwarf irregular galaxy',
     'notes': 'An unusually clear view of young stars and gas shells in a dust-poor dwarf.',
     'size_arcmin': [18.32, 17.14], 'angle': 50, 'inclination': 30},
    {'id': 'wlm', 'lvdb': 'wlm', 'name': 'Wolf–Lundmark–Melotte',
     'designations': ['WLM', 'DDO 221', 'UGCA 444'], 'constellation': 'Cetus', 'morphology': 'IBm', 'classification': 'Dwarf irregular galaxy',
     'notes': 'A long, isolated dwarf with young stars concentrated on one side.',
     'size_arcmin': None, 'angle': 177, 'inclination': 65},
    {'id': 'leo-a', 'lvdb': 'leo_a', 'name': 'Leo A',
     'designations': ['Leo III', 'DDO 69', 'UGC 5364'], 'constellation': 'Leo', 'morphology': 'dIrr', 'classification': 'Dwarf irregular galaxy',
     'notes': 'An isolated dwarf that formed most of its stars late.',
     'size_arcmin': None, 'angle': 116, 'inclination': 52},
    {'id': 'leo-t', 'lvdb': 'leo_t', 'name': 'Leo T',
     'designations': ['Leo Transition Galaxy'], 'constellation': 'Leo', 'morphology': 'dIrr/dSph', 'classification': 'Transition dwarf galaxy',
     'notes': 'A faint galaxy that kept a reservoir of neutral hydrogen.', 'mass': True},
    {'id': 'segue-1', 'lvdb': 'segue_1', 'name': 'Segue 1',
     'designations': ['Segue I'], 'constellation': 'Leo', 'morphology': 'dSph', 'classification': 'Ultra-faint dwarf galaxy',
     'notes': 'Its stars move too fast for their gravity alone to hold the galaxy together.', 'mass': True},
    {'id': 'reticulum-ii', 'lvdb': 'reticulum_2', 'name': 'Reticulum II',
     'designations': ['Reticulum 2', 'Ret II'], 'constellation': 'Reticulum', 'morphology': 'dSph', 'classification': 'Ultra-faint dwarf galaxy',
     'notes': 'An elongated dwarf with a remarkable abundance of heavy elements in its stars.', 'mass': True},
    {'id': 'ngc-300', 'lvdb': 'ngc_0300', 'name': 'NGC 300',
     'designations': ['Caldwell 70', 'PGC 3238'], 'constellation': 'Sculptor', 'morphology': 'Scd', 'classification': 'Spiral galaxy',
     'notes': 'A small nucleus surrounded by loose, patchy arms traced by glowing gas.',
     'size_arcmin': [19.41, 13.06], 'angle': 111, 'inclination': 43},
    {'id': 'ngc-55', 'lvdb': 'ngc_0055', 'name': 'NGC 55',
     'designations': ['Caldwell 72', 'PGC 1014'], 'constellation': 'Sculptor', 'morphology': 'SBm', 'classification': 'Magellanic barred galaxy',
     'notes': 'A nearly edge-on relative in shape to the Large Magellanic Cloud.',
     'size_arcmin': [29.85, 3.05], 'angle': 101, 'inclination': 82},
    {'id': 'ngc-1569', 'lvdb': 'ngc_1569', 'name': 'NGC 1569',
     'designations': ['UGC 3056', 'Arp 210'], 'constellation': 'Camelopardalis', 'morphology': 'IB', 'classification': 'Dwarf starburst galaxy',
     'notes': 'Massive young star clusters drive gas out of this dwarf.',
     'size_arcmin': [3.91, 2.16], 'angle': 119, 'inclination': 58},
    {'id': 'messier-81', 'lvdb': 'm_081', 'name': 'Messier 81',
     'designations': ['M81', 'Bode’s Galaxy', 'NGC 3031', 'UGC 5318', 'PGC 28630'], 'constellation': 'Ursa Major', 'morphology': 'Sab', 'classification': 'Grand-design spiral galaxy',
     'notes': 'Two long spiral arms curl around a bright central bulge near Messier 82.',
     'size_arcmin': [21.63, 11.25], 'angle': 157, 'inclination': 59},
    {'id': 'messier-82', 'lvdb': 'm_082', 'name': 'Messier 82',
     'designations': ['M82', 'Cigar Galaxy', 'NGC 3034', 'Arp 337'], 'constellation': 'Ursa Major', 'morphology': 'I0', 'classification': 'Starburst galaxy',
     'notes': 'A wind of glowing gas escapes above and below the dusty disk.',
     'size_arcmin': [10.99, 5.11], 'angle': 66, 'inclination': 80},
    {'id': 'centaurus-a', 'lvdb': 'ngc_5128', 'name': 'Centaurus A',
     'designations': ['NGC 5128', 'Caldwell 77', 'Cen A'], 'constellation': 'Centaurus', 'morphology': 'E pec', 'classification': 'Active peculiar elliptical galaxy',
     'notes': 'A warped band of dust crosses a bright spheroid with jets from its active nucleus.',
     'size_arcmin': [25.88, 19.77], 'angle': 125, 'inclination': 75},
    {'id': 'sculptor-galaxy', 'lvdb': 'ngc_0253', 'name': 'Sculptor Galaxy',
     'designations': ['NGC 253', 'Silver Coin Galaxy', 'Silver Dollar Galaxy', 'Caldwell 65'], 'constellation': 'Sculptor', 'morphology': 'SABc', 'classification': 'Barred starburst spiral galaxy',
     'notes': 'A steeply tilted spiral with a dusty central starburst and a galactic wind.',
     'size_arcmin': [26.79, 4.58], 'angle': 53, 'inclination': 78},
]

# The showpiece spirals beyond the galaxies above, and the Whirlpool's companion. Sizes and V magnitudes come from RC3;
# the database's own absolute magnitudes for giant galaxies stray from them by up to 1.6 mag, so they are not used.
# `extinction_v` is 3.1 times the Schlafly & Finkbeiner (2011) reddening from the IRSA dust service. The disk geometry
# and the structure maps are in src/data/galaxy-map-geometry.json and scripts/author-galaxy-maps.py.
RC3 = source('de Vaucouleurs et al. (1991), RC3, D25 isophote', 'https://ui.adsabs.harvard.edu/abs/1991rc3..book.....D/abstract')
RC3_MAGNITUDE = source('de Vaucouleurs et al. (1991), RC3, total V magnitude at the adopted distance, corrected for Milky Way dust (Schlafly & Finkbeiner 2011)',
                       'https://ui.adsabs.harvard.edu/abs/1991rc3..book.....D/abstract')
GEOMETRY = json.loads((ROOT / 'src/data/galaxy-map-geometry.json').read_text())
HOYT = REFERENCES['Hoyt2019ApJ...882..150H']
CSORNYEI = source('Csörnyei et al. (2023)', 'https://doi.org/10.1051/0004-6361/202346971')
# RC3 total V magnitudes and errors, as listed by NED or as B minus B−V. None where RC3 has none.
V_TOTAL = {
    'ic-342': None, 'ngc-2403': (8.46, .08), 'black-eye-galaxy': (8.52, .1), 'messier-94': (8.24, .13), 'messier-83': (7.54, .04),
    'pinwheel-galaxy': (7.86, .1), 'whale-galaxy': (9.19, .16), 'whirlpool-galaxy': (8.36, .06), 'ngc-5195': (9.55, .07), 'messier-106': (8.41, .08),
    'fireworks-galaxy': (8.81, .11), 'sunflower-galaxy': (8.59, .1), 'ngc-6744': None, 'sombrero-galaxy': (8, .06), 'messier-74': (9.39, .1),
    # NGC 4945 has no color in RC3. The Milky Way's dust in front of Circinus is too uncertain to correct its own.
    'ngc-4945': None, 'circinus-galaxy': None,
    # RC3 has only its B magnitude, which contradicts the database's M_V; NGC 1427A has no total magnitude there.
    'ngc-3109': 'conflicting', 'ngc-1427a': 'conflicting',
    'ngc-1365': (9.63, .07), 'ngc-1300': (10.43, .1), 'ngc-1532': (9.85, .1), 'ngc-1097': (9.48, .07), 'ngc-1433': (9.91, .04),
    'ngc-1399': (9.59, .1), 'ngc-1404': (10, .13), 'ngc-1380': (9.93, .1), 'ngc-1316': (8.53, .08), 'ngc-1395': (9.59, .06),
    'messier-49': (8.41, .06), 'messier-58': (9.66, .08), 'messier-59': (9.63, .06), 'messier-60': (8.84, .05), 'messier-61': (9.65, .09),
    'messier-84': (9.11, .05), 'messier-85': (9.11, .07), 'messier-86': (8.9, .05), 'messier-87': (8.63, .04), 'messier-88': (9.63, .04), 'messier-89': (9.75, .05), 'messier-90': (9.54, .08), 'messier-91': (10.15, .07),
    'messier-95': (9.73, .1), 'messier-96': (9.25, .13), 'messier-98': (10.14, .08), 'messier-99': (9.87, .08), 'messier-105': (9.28, .03),
    'messier-108': (10.03, .1), 'messier-109': (9.83, .13), 'ngc-1313': (8.71, .2), 'ngc-247': (9.11, .1), 'ngc-7793': (9.09, .05),
    'ngc-4449': (9.58, .13), 'ngc-4214': (9.78, .15), 'ngc-4236': (9.63, .18), 'ngc-4244': (10.38, .16), 'sextans-a': (11.47, .11),
    'sextans-b': (11.33, .14), 'pegasus-dwarf': (12.59, .16),
    # NGC 4038 and NGC 4039 together, from their B magnitudes and the color of NGC 4038; RC3 lists none for NGC 4039.
    'spindle-galaxy': (8.9, .04), 'antennae-galaxies': (9.59, .16),
    'ngc-891': (9.93, .18), 'messier-66': (8.92, .13), 'messier-65': (9.33, .05), 'ngc-3628': (9.48, .07), 'needle-galaxy': (9.58, .09),
}
# RC3 total V magnitudes and errors of the galaxies whose absolute magnitude comes from another source, as B minus B−V.
V_SEEN = {
    'large-magellanic-cloud': (.4, .06), 'small-magellanic-cloud': (2.25, .1), 'andromeda-galaxy': (3.44, .03), 'triangulum-galaxy': (5.72, .04),
    'messier-32': (8.08, .05), 'messier-110': (8.07, .07), 'ngc-185': (9.18, .05), 'ngc-147': (9.52, .07), 'ic-10': (10.38, .13),
    'ic-1613': (9.21, .1), 'wlm': (10.59, .09), 'leo-a': (12.59, .2), 'ngc-300': (8.13, .06), 'ngc-55': (7.87, .06), 'ngc-1569': (11.03, .09),
    'messier-81': (6.94, .03), 'messier-82': (8.41, .09), 'centaurus-a': (6.84, .08), 'sculptor-galaxy': (7.19, .07), 'circinus-galaxy': (10.64, .3),
}
# Milky Way dust in front of galaxies without an RC3 V magnitude, in V (Schlafly & Finkbeiner 2011, IRSA). The database's magnitudes
# are corrected for it, so it is added back. IC 342 and NGC 4945 are left out: their database values would make them far redder than
# RC3's B magnitudes allow.
DUST_V = {
    'sagittarius-dwarf-galaxy': .431, 'fornax-dwarf-galaxy': .060, 'sculptor-dwarf-galaxy': .049, 'draco-dwarf-galaxy': .073, 'ursa-minor-dwarf-galaxy': .086,
    'carina-dwarf-galaxy': .166, 'sextans-dwarf-galaxy': .128, 'leo-i-dwarf-galaxy': .096, 'leo-ii-dwarf-galaxy': .044, 'phoenix-dwarf': .043, 'antlia-ii': .391,
    'crater-ii': .080, 'barnards-galaxy': .618, 'leo-t': .082, 'segue-1': .086, 'reticulum-ii': .048, 'ngc-6744': .114,
}
SBF = 'Surface brightness fluctuations'
TULLY_FISHER = 'Rotation speed (Tully–Fisher relation)'
COSMICFLOWS = source('Tully et al. (2023), Cosmicflows-4', 'https://doi.org/10.3847/1538-4357/ac94d8')
PHANGS = source('Anand et al. (2021), distances to PHANGS galaxies', 'https://doi.org/10.1093/mnras/staa3668')
SHOWPIECES = [
    {'id': 'ic-342', 'lvdb': 'ic_0342', 'name': 'IC 342',
     'designations': ['Hidden Galaxy', 'Caldwell 5', 'UGC 2847', 'PGC 13826'], 'constellation': 'Camelopardalis', 'morphology': 'SAB(rs)cd', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A large face-on spiral behind the dust of the Milky Way.', 'axis_ratio': 10 ** .01, 'extinction_v': 1.489,
     # The database's 2.29 Mpc (Tully et al. 2009) suffers from the heavy dust; red giants in the near infrared see through it.
     'distance': (3_450_000, 130_000, 'Tip of the red giant branch in the near infrared (HST)', source('Wu et al. (2014)', 'https://doi.org/10.1088/0004-6256/148/1/7'))},
    {'id': 'ngc-2403', 'lvdb': 'ngc_2403', 'name': 'NGC 2403',
     'designations': ['Caldwell 7', 'UGC 3918', 'PGC 21396'], 'constellation': 'Camelopardalis', 'morphology': 'SAB(s)cd', 'classification': 'Intermediate spiral galaxy',
     'notes': 'Short, patchy arms full of star-forming regions.', 'axis_ratio': 10 ** .25, 'extinction_v': .107},
    {'id': 'black-eye-galaxy', 'lvdb': 'ngc_4826', 'name': 'Black Eye Galaxy',
     'designations': ['M64', 'Messier 64', 'NGC 4826', 'Evil Eye Galaxy', 'Sleeping Beauty Galaxy', 'UGC 8062', 'PGC 44182'], 'constellation': 'Coma Berenices', 'morphology': '(R)SA(rs)ab', 'classification': 'Spiral galaxy',
     'notes': 'A dark band of dust crosses the near side of its bright center.', 'axis_ratio': 10 ** .27, 'extinction_v': .110},
    {'id': 'messier-94', 'lvdb': 'm_094', 'name': 'Messier 94',
     'designations': ['M94', 'NGC 4736', 'Croc’s Eye Galaxy', 'UGC 7996', 'PGC 43495'], 'constellation': 'Canes Venatici', 'morphology': '(R)SA(r)ab', 'classification': 'Spiral galaxy',
     'notes': 'A ring of newborn stars surrounds its bright center.', 'axis_ratio': 10 ** .09, 'extinction_v': .047},
    {'id': 'messier-83', 'lvdb': 'm_083', 'name': 'Messier 83',
     'designations': ['M83', 'Southern Pinwheel Galaxy', 'NGC 5236', 'PGC 48082'], 'constellation': 'Hydra', 'morphology': 'SAB(s)c', 'classification': 'Barred spiral galaxy',
     'notes': 'A bright bar feeds two main arms lined with star-forming regions.', 'axis_ratio': 10 ** .05, 'extinction_v': .177},
    {'id': 'pinwheel-galaxy', 'lvdb': 'm_101', 'name': 'Pinwheel Galaxy',
     'designations': ['M101', 'Messier 101', 'NGC 5457', 'UGC 8981', 'PGC 50063'], 'constellation': 'Ursa Major', 'morphology': 'SAB(rs)cd', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A large, lopsided spiral seen almost face-on.', 'axis_ratio': 10 ** .03, 'extinction_v': .023},
    {'id': 'whale-galaxy', 'lvdb': 'ngc_4631', 'name': 'Whale Galaxy',
     'designations': ['NGC 4631', 'Caldwell 32', 'UGC 7865', 'PGC 42637'], 'constellation': 'Canes Venatici', 'morphology': 'SB(s)d', 'classification': 'Barred spiral galaxy',
     'notes': 'A distorted starburst galaxy seen from the side.', 'axis_ratio': 10 ** .76, 'extinction_v': .045},
    {'id': 'whirlpool-galaxy', 'lvdb': 'ngc_5194', 'name': 'Whirlpool Galaxy',
     'designations': ['M51', 'Messier 51', 'M51a', 'NGC 5194', 'UGC 8493', 'PGC 47404'], 'constellation': 'Canes Venatici', 'morphology': 'SA(s)bc pec', 'classification': 'Grand-design spiral galaxy',
     'notes': 'Two bold spiral arms, one reaching toward the companion NGC 5195.', 'axis_ratio': 10 ** .21, 'extinction_v': .094,
     'distance_method': 'Expanding photospheres of Supernovae 2005cs and 2011dh', 'distance_source': CSORNYEI},
    {'id': 'ngc-5195', 'lvdb': 'ngc_5195', 'name': 'NGC 5195',
     'designations': ['M51b', 'UGC 8494', 'PGC 47413'], 'constellation': 'Canes Venatici', 'morphology': 'I0 pec', 'classification': 'Peculiar galaxy',
     'notes': 'The Whirlpool Galaxy’s companion, distorted by their encounter.', 'axis_ratio': 10 ** .10, 'extinction_v': .095,
     # Its own distance is uncertain by 0.27 mag, nearly 1 Mpc; the pair is interacting.
     'distance': (7_590_000, 310_000, 'That of the Whirlpool Galaxy, with which it is interacting', CSORNYEI)},
    {'id': 'messier-106', 'lvdb': 'ngc_4258', 'name': 'Messier 106',
     'designations': ['M106', 'NGC 4258', 'UGC 7353', 'PGC 39600'], 'constellation': 'Canes Venatici', 'morphology': 'SAB(s)bc', 'classification': 'Active intermediate spiral galaxy',
     'notes': 'Two extra arms of hot gas cross its normal spiral arms.', 'axis_ratio': 10 ** .41, 'extinction_v': .043,
     # Statistical and systematic errors (0.082 and 0.076 Mpc) combined.
     'distance': (7_576_000, 112_000, 'Orbits of water masers around its central black hole (VLBI)', source('Reid, Pesce & Riess (2019)', 'https://doi.org/10.3847/2041-8213/ab552d'))},
    {'id': 'fireworks-galaxy', 'lvdb': 'ngc_6946', 'name': 'Fireworks Galaxy',
     'designations': ['NGC 6946', 'Caldwell 12', 'UGC 11597', 'PGC 65001'], 'constellation': 'Cepheus', 'morphology': 'SAB(rs)cd', 'classification': 'Intermediate spiral galaxy',
     'notes': 'Ragged arms full of star-forming regions, behind the dust of the Milky Way.', 'axis_ratio': 10 ** .07, 'extinction_v': .913},
    {'id': 'sunflower-galaxy', 'lvdb': 'ngc_5055', 'name': 'Sunflower Galaxy',
     'designations': ['M63', 'Messier 63', 'NGC 5055', 'UGC 8334', 'PGC 46153'], 'constellation': 'Canes Venatici', 'morphology': 'SA(rs)bc', 'classification': 'Flocculent spiral galaxy',
     'notes': 'Many short, patchy arm segments wind around a bright center.', 'axis_ratio': 10 ** .24, 'extinction_v': .047},
    {'id': 'ngc-6744', 'lvdb': 'ngc_6744', 'name': 'NGC 6744',
     'designations': ['Caldwell 101', 'Pavo Galaxy', 'PGC 62836'], 'constellation': 'Pavo', 'morphology': 'SAB(r)bc', 'classification': 'Intermediate spiral galaxy',
     'notes': 'Long, branching arms start from a ring around a short bar.', 'axis_ratio': 10 ** .19, 'extinction_v': .114},
    {'id': 'sombrero-galaxy', 'lvdb': 'ngc_4594', 'name': 'Sombrero Galaxy',
     'designations': ['M104', 'Messier 104', 'NGC 4594', 'PGC 42407'], 'constellation': 'Virgo', 'morphology': 'SA(s)a', 'classification': 'Spiral galaxy',
     'notes': 'A ring of dust circles a huge, bright bulge.', 'axis_ratio': 10 ** .39, 'extinction_v': .136},
    {'id': 'messier-74', 'lvdb': 'ngc_0628', 'name': 'Messier 74',
     'designations': ['M74', 'Phantom Galaxy', 'NGC 628', 'UGC 1149', 'PGC 5974'], 'constellation': 'Pisces', 'morphology': 'SA(s)c', 'classification': 'Grand-design spiral galaxy',
     'notes': 'Two long, regular arms seen almost exactly face-on.', 'axis_ratio': 10 ** .04, 'extinction_v': .188},
    {'id': 'ngc-891', 'lvdb': 'ngc_0891', 'name': 'NGC 891',
     'designations': ['Silver Sliver Galaxy', 'Caldwell 23', 'UGC 1831', 'PGC 9031'], 'constellation': 'Andromeda', 'morphology': 'SA(s)b', 'classification': 'Spiral galaxy',
     'notes': 'A spiral like the Milky Way seen exactly from the side, split by its dust.', 'axis_ratio': 10 ** .73, 'extinction_v': .173},
    {'id': 'messier-66', 'lvdb': 'ngc_3627', 'name': 'Messier 66',
     'designations': ['M66', 'NGC 3627', 'UGC 6346', 'PGC 34695'], 'constellation': 'Leo', 'morphology': 'SAB(s)b', 'classification': 'Barred spiral galaxy',
     'notes': 'A lopsided spiral with bright, dusty arms, distorted by its neighbor NGC 3628.', 'axis_ratio': 10 ** .34, 'extinction_v': .089},
    {'id': 'messier-65', 'lvdb': 'ngc_3623', 'name': 'Messier 65',
     'designations': ['M65', 'NGC 3623', 'UGC 6328', 'PGC 34612'], 'constellation': 'Leo', 'morphology': 'SAB(rs)a', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A calm, steeply tilted spiral of mostly old stars with a dark lane along its near edge.', 'axis_ratio': 10 ** .53, 'extinction_v': .066,
     # No red giants measured: the database's 12.2 ± 1.1 Mpc comes from its rotation speed. It lies 65 kpc from M66 on the sky.
     'distance': (11_120_000, 510_000, 'That of Messier 66, in the same small group', HOYT)},
    {'id': 'ngc-3628', 'lvdb': 'ngc_3628', 'name': 'NGC 3628',
     'designations': ['Hamburger Galaxy', 'UGC 6350', 'PGC 34697'], 'constellation': 'Leo', 'morphology': 'Sb pec', 'classification': 'Peculiar spiral galaxy',
     'notes': 'A thick, distorted disk seen from the side behind a broad band of dust.', 'axis_ratio': 10 ** .70, 'extinction_v': .072,
     # No red giants measured: the database's 11.0 ± 1.7 Mpc is less certain than the distance of the galaxy it has interacted with.
     'distance': (11_120_000, 510_000, 'That of Messier 66, with which it has interacted', HOYT)},
    {'id': 'needle-galaxy', 'lvdb': 'ngc_4565', 'name': 'Needle Galaxy',
     'designations': ['NGC 4565', 'Caldwell 38', 'UGC 7772', 'PGC 42038'], 'constellation': 'Coma Berenices', 'morphology': 'SA(s)b', 'classification': 'Barred spiral galaxy',
     'notes': 'A thin, long disk seen almost exactly from the side, with a small boxy bulge.', 'axis_ratio': 10 ** .87, 'extinction_v': .041},
    {'id': 'messier-58', 'name': 'Messier 58',
     'designations': ['M58', 'NGC 4579', 'UGC 7796', 'PGC 42168'], 'constellation': 'Virgo', 'morphology': 'SAB(rs)b', 'classification': 'Barred spiral galaxy',
     'notes': 'A smooth barred spiral with little gas left for new stars.', 'axis_ratio': 10 ** .10, 'extinction_v': .109,
     'center': (189.431342, 11.818194), 'velocity': (1517, 1, 'Kent2008AJ....136..713K'),
     'distance': (20_100_000, 1_400_000, SBF, COSMICFLOWS)},
    {'id': 'messier-61', 'name': 'Messier 61',
     'designations': ['M61', 'NGC 4303', 'UGC 7420', 'PGC 40001'], 'constellation': 'Virgo', 'morphology': 'SAB(rs)bc', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A bright, nearly face-on spiral whose arms bend at sharp angles.', 'axis_ratio': 10 ** .05, 'extinction_v': .060,
     'center': (185.478836, 4.473786), 'velocity': (1566, 2, 'Carr2025AJ....169..150C'),
     'distance': (16_990_000, 3_040_000, 'That of its group of galaxies', PHANGS)},
    {'id': 'messier-88', 'name': 'Messier 88',
     'designations': ['M88', 'NGC 4501', 'UGC 7675', 'PGC 41517'], 'constellation': 'Coma Berenices', 'morphology': 'SA(rs)b', 'classification': 'Spiral galaxy',
     'notes': 'A regular, tilted spiral with many fine arms, falling into the Virgo Cluster.', 'axis_ratio': 10 ** .27, 'extinction_v': .101,
     'center': (187.996538, 14.420271), 'velocity': (2284, 2, 'Springob2005ApJS..160..149S'),
     # Distances from its rotation speed range from 14 to 19 Mpc. The error joins the cluster's own (1.1 Mpc) and its depth (1.2 Mpc).
     'distance': (16_500_000, 1_600_000, 'That of the Virgo Cluster, to which it belongs', source('Mei et al. (2007)', 'https://doi.org/10.1086/509598'))},
    {'id': 'messier-90', 'name': 'Messier 90',
     'designations': ['M90', 'NGC 4569', 'UGC 7786', 'Arp 76', 'PGC 42089'], 'constellation': 'Virgo', 'morphology': 'SAB(rs)ab', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A tilted spiral that lost most of its gas in the Virgo Cluster.', 'axis_ratio': 10 ** .34, 'extinction_v': .125,
     'center': (189.207533, 13.162943), 'velocity': (-235, 4, 'deVaucouleurs1991'),
     'distance': (15_760_000, 2_360_000, 'That of its group of galaxies', PHANGS)},
    {'id': 'messier-91', 'name': 'Messier 91',
     'designations': ['M91', 'NGC 4548', 'UGC 7753', 'PGC 41934'], 'constellation': 'Coma Berenices', 'morphology': 'SB(rs)b', 'classification': 'Barred spiral galaxy',
     'notes': 'A strong bar with an arm sweeping from each end.', 'axis_ratio': 10 ** .10, 'extinction_v': .101,
     'center': (188.860228, 14.496372), 'velocity': (486, 4, 'deVaucouleurs1991'),
     'distance': (16_220_000, 380_000, 'Cepheid variables (HST)', source('Freedman et al. (2001)', 'https://doi.org/10.1086/320638'))},
    {'id': 'messier-95', 'lvdb': 'ngc_3351', 'name': 'Messier 95',
     'designations': ['M95', 'NGC 3351', 'UGC 5850', 'PGC 32007'], 'constellation': 'Leo', 'morphology': 'SB(r)b', 'classification': 'Barred spiral galaxy',
     'notes': 'A bar inside a nearly closed ring of young stars.', 'axis_ratio': 10 ** .17, 'extinction_v': .074},
    {'id': 'messier-96', 'lvdb': 'm_096', 'name': 'Messier 96',
     'designations': ['M96', 'NGC 3368', 'UGC 5882', 'PGC 32192'], 'constellation': 'Leo', 'morphology': 'SAB(rs)ab', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A bright inner disk inside faint, uneven outer arms.', 'axis_ratio': 10 ** .16, 'extinction_v': .067,
     'distance': (11_430_000, 330_000, 'Tip of the red giant branch', HOYT)},
    {'id': 'messier-98', 'name': 'Messier 98',
     'designations': ['M98', 'NGC 4192', 'UGC 7231', 'PGC 39028'], 'constellation': 'Coma Berenices', 'morphology': 'SAB(s)ab', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A steeply tilted spiral that approaches us.', 'axis_ratio': 10 ** .55, 'extinction_v': .093,
     'center': (183.451242, 14.900526), 'velocity': (-142, 4, 'deVaucouleurs1991'),
     'distance': (14_930_000, 2_680_000, TULLY_FISHER, REFERENCES['Kourkchi2020ApJ...902..145K'])},
    {'id': 'messier-99', 'name': 'Messier 99',
     'designations': ['M99', 'NGC 4254', 'Coma Pinwheel Galaxy', 'UGC 7345', 'PGC 39578'], 'constellation': 'Coma Berenices', 'morphology': 'SA(s)c', 'classification': 'Spiral galaxy',
     'notes': 'A lopsided spiral with one long, unwound arm.', 'axis_ratio': 10 ** .06, 'extinction_v': .104,
     'center': (184.706809, 14.416494), 'velocity': (2406, 1, 'Springob2005ApJS..160..149S'),
     'distance': (13_100_000, 2_800_000, 'Brightness of its Type II supernovae', PHANGS)},
    {'id': 'messier-108', 'lvdb': 'ngc_3556', 'name': 'Messier 108',
     'designations': ['M108', 'NGC 3556', 'Surfboard Galaxy', 'UGC 6225', 'PGC 34030'], 'constellation': 'Ursa Major', 'morphology': 'SB(s)cd', 'classification': 'Barred spiral galaxy',
     'notes': 'A dusty, mottled spiral seen nearly from the side, with hardly any bulge.', 'axis_ratio': 10 ** .59, 'extinction_v': .045,
     'distance': (9_180_000, 1_700_000, TULLY_FISHER, COSMICFLOWS)},
    {'id': 'messier-109', 'name': 'Messier 109',
     'designations': ['M109', 'NGC 3992', 'UGC 6937', 'PGC 37617'], 'constellation': 'Ursa Major', 'morphology': 'SB(rs)bc', 'classification': 'Barred spiral galaxy',
     'notes': 'A straight bar crosses its center and feeds long, thin arms.', 'axis_ratio': 10 ** .21, 'extinction_v': .078,
     'center': (179.399852, 53.374711), 'velocity': (1047, 1, 'DESI2024AJ....168...58D'),
     'distance': (25_200_000, 4_600_000, TULLY_FISHER, COSMICFLOWS)},
    {'id': 'ngc-4945', 'lvdb': 'ngc_4945', 'name': 'NGC 4945',
     'designations': ['Caldwell 83', 'ESO 219-24', 'PGC 45279'], 'constellation': 'Centaurus', 'morphology': 'SB(s)cd', 'classification': 'Barred spiral galaxy',
     'notes': 'A dusty spiral seen nearly from the side, with a hidden active nucleus.', 'axis_ratio': 10 ** .72, 'extinction_v': .471},
    {'id': 'circinus-galaxy', 'lvdb': 'circinus', 'name': 'Circinus Galaxy',
     'designations': ['ESO 97-13', 'PGC 50779'], 'constellation': 'Circinus', 'morphology': 'SA(s)b', 'classification': 'Active spiral galaxy',
     'notes': 'An active spiral hidden behind the plane of the Milky Way.', 'axis_ratio': 10 ** .36, 'extinction_v': 3.962,
     # The error is the usual scatter of the method, 0.4 mag.
     'distance': (4_210_000, 780_000, TULLY_FISHER, REFERENCES['Karachentsev2013AJ....145..101K'])},
    {'id': 'ngc-1313', 'lvdb': 'ngc_1313', 'name': 'NGC 1313',
     'designations': ['Topsy Turvy Galaxy', 'ESO 82-11', 'PGC 12286'], 'constellation': 'Reticulum', 'morphology': 'SB(s)d', 'classification': 'Barred spiral galaxy',
     'notes': 'A ragged barred spiral with scattered patches of newborn stars.', 'axis_ratio': 10 ** .12, 'extinction_v': .291},
    {'id': 'ngc-247', 'lvdb': 'ngc_0247', 'name': 'NGC 247',
     'designations': ['Caldwell 62', 'Claw Galaxy', 'ESO 540-22', 'PGC 2758'], 'constellation': 'Cetus', 'morphology': 'SAB(s)d', 'classification': 'Intermediate spiral galaxy',
     'notes': 'A faint, steeply tilted spiral with a dark gap on one side of its disk.', 'axis_ratio': 10 ** .49, 'extinction_v': .048},
    {'id': 'ngc-7793', 'lvdb': 'ngc_7793', 'name': 'NGC 7793',
     'designations': ['ESO 349-12', 'PGC 73049'], 'constellation': 'Sculptor', 'morphology': 'SA(s)d', 'classification': 'Flocculent spiral galaxy',
     'notes': 'A small disk of countless star-forming patches without clear arms.', 'axis_ratio': 10 ** .17, 'extinction_v': .052},
    {'id': 'ngc-4449', 'lvdb': 'ngc_4449', 'name': 'NGC 4449',
     'designations': ['Caldwell 21', 'UGC 7592', 'PGC 40973'], 'constellation': 'Canes Venatici', 'morphology': 'IBm', 'classification': 'Magellanic irregular galaxy',
     'notes': 'A small galaxy forming stars almost everywhere at once.', 'axis_ratio': 10 ** .15, 'extinction_v': .051},
    {'id': 'ngc-4214', 'lvdb': 'ngc_4214', 'name': 'NGC 4214',
     'designations': ['UGC 7278', 'PGC 39225'], 'constellation': 'Canes Venatici', 'morphology': 'IAB(s)m', 'classification': 'Magellanic irregular galaxy',
     'notes': 'A dwarf with brilliant star-forming regions in its center.', 'axis_ratio': 10 ** .11, 'extinction_v': .058},
    {'id': 'ngc-4236', 'lvdb': 'ngc_4236', 'name': 'NGC 4236',
     'designations': ['Caldwell 3', 'UGC 7306', 'PGC 39346'], 'constellation': 'Draco', 'morphology': 'SB(s)dm', 'classification': 'Barred spiral galaxy',
     'notes': 'A large, faint, steeply tilted spiral with a few bright knots.', 'axis_ratio': 10 ** .48, 'extinction_v': .039},
    {'id': 'ngc-4244', 'lvdb': 'ngc_4244', 'name': 'NGC 4244',
     'designations': ['Silver Needle Galaxy', 'Caldwell 26', 'UGC 7322', 'PGC 39422'], 'constellation': 'Canes Venatici', 'morphology': 'SA(s)cd', 'classification': 'Spiral galaxy',
     'notes': 'A very thin disk seen from the side, without a noticeable bulge.', 'axis_ratio': 10 ** .94, 'extinction_v': .055},
    {'id': 'ngc-3109', 'lvdb': 'ngc_3109', 'name': 'NGC 3109',
     'designations': ['UGCA 194', 'DDO 236', 'ESO 499-36', 'PGC 29128'], 'constellation': 'Hydra', 'morphology': 'SB(s)m', 'classification': 'Magellanic barred galaxy',
     'notes': 'A small, gas-rich disk seen nearly from the side, at the edge of the Local Group.', 'axis_ratio': 10 ** .71, 'extinction_v': .173},
    {'id': 'sextans-a', 'lvdb': 'sextans_a', 'name': 'Sextans A',
     'designations': ['UGCA 205', 'DDO 75', 'PGC 29653'], 'constellation': 'Sextans', 'morphology': 'IBm', 'classification': 'Dwarf irregular galaxy',
     'notes': 'A squarish dwarf with groups of young stars at its rim.', 'axis_ratio': 10 ** .08, 'extinction_v': .120},
    {'id': 'sextans-b', 'lvdb': 'sextans_b', 'name': 'Sextans B',
     'designations': ['UGC 5373', 'DDO 70', 'PGC 28913'], 'constellation': 'Sextans', 'morphology': 'IB(s)m', 'classification': 'Dwarf irregular galaxy',
     'notes': 'A loose dwarf of old stars with scattered young ones.', 'axis_ratio': 10 ** .16, 'extinction_v': .082},
    {'id': 'pegasus-dwarf', 'lvdb': 'pegasus_dirr', 'name': 'Pegasus Dwarf Irregular Galaxy',
     'designations': ['Pegasus Dwarf', 'Peg DIG', 'UGC 12613', 'DDO 216', 'PGC 71538'], 'constellation': 'Pegasus', 'morphology': 'dIrr/dSph', 'classification': 'Transition dwarf galaxy',
     'notes': 'A faint companion of the Andromeda Galaxy with a sprinkling of young stars.', 'axis_ratio': 10 ** .27, 'extinction_v': .182},
    {'id': 'ngc-1365', 'name': 'NGC 1365',
     'designations': ['Great Barred Spiral Galaxy', 'Fornax Propeller Galaxy', 'ESO 358-17', 'PGC 13179'], 'constellation': 'Fornax', 'morphology': 'SB(s)b', 'classification': 'Barred spiral galaxy',
     'notes': 'A huge bar with one bold arm sweeping from each end.', 'axis_ratio': 10 ** .26, 'extinction_v': .054,
     'center': (53.40152, -36.1404), 'velocity': (1638, 3, 'Koribalski2004AJ....128...16K'),
     'distance': (18_860_000, 490_000, 'Cepheid variables', source('Riess et al. (2022)', 'https://doi.org/10.3847/2041-8213/ac5c5b'))},
    {'id': 'ngc-1300', 'name': 'NGC 1300',
     'designations': ['ESO 547-31', 'UGCA 66', 'PGC 12412'], 'constellation': 'Eridanus', 'morphology': 'SB(s)bc', 'classification': 'Barred spiral galaxy',
     'notes': 'A textbook barred spiral with a long, straight bar.', 'axis_ratio': 10 ** .18, 'extinction_v': .081,
     'center': (49.92081, -19.41111), 'velocity': (1577, 4, 'Koribalski2004AJ....128...16K'),
     'distance': (18_990_000, 2_850_000, 'Its speed, in a model of the motions of nearby galaxies', PHANGS)},
    {'id': 'ngc-1532', 'name': 'NGC 1532',
     'designations': ['Haley’s Coronet', 'ESO 359-27', 'PGC 14638'], 'constellation': 'Eridanus', 'morphology': 'SB(s)b pec', 'classification': 'Interacting barred spiral galaxy',
     'notes': 'A steeply tilted spiral, disturbed by its small companion NGC 1531.', 'axis_ratio': 10 ** .58, 'extinction_v': .041,
     'center': (63.01806, -32.8741), 'velocity': (1037, 10, 'Koribalski2004AJ....128...16K'),
     'distance': (19_190_000, 3_530_000, TULLY_FISHER, COSMICFLOWS)},
    {'id': 'ngc-1097', 'name': 'NGC 1097',
     'designations': ['Caldwell 67', 'Arp 77', 'ESO 416-20', 'PGC 10488'], 'constellation': 'Fornax', 'morphology': 'SB(s)b', 'classification': 'Active barred spiral galaxy',
     'notes': 'A barred spiral with a brilliant ring of newborn stars around its center.', 'axis_ratio': 10 ** .17, 'extinction_v': .071,
     'center': (41.57896, -30.27467), 'velocity': (1271, 3, 'Koribalski2004AJ....128...16K'),
     'distance': (13_580_000, 2_040_000, 'Its speed, in a model of the motions of nearby galaxies', PHANGS)},
    {'id': 'ngc-1433', 'name': 'NGC 1433',
     'designations': ['ESO 249-14', 'PGC 13586'], 'constellation': 'Horologium', 'morphology': '(R’)SB(r)ab', 'classification': 'Active barred spiral galaxy',
     'notes': 'A strong bar inside an oval ring of young stars.', 'axis_ratio': 10 ** .04, 'extinction_v': .024,
     'center': (55.50619, -47.22194), 'velocity': (1075, 3, 'Koribalski2004AJ....128...16K'),
     'distance': (18_630_000, 1_860_000, 'Brightness of its planetary nebulae', PHANGS)},
    {'id': 'ngc-1427a', 'name': 'NGC 1427A',
     'designations': ['ESO 358-49', 'PGC 13500'], 'constellation': 'Eridanus', 'morphology': 'IB(s)m', 'classification': 'Barred irregular galaxy',
     'notes': 'A blue, arrow-shaped galaxy speeding through the Fornax Cluster.', 'axis_ratio': 10 ** .20, 'extinction_v': .033,
     'center': (55.03875, -35.62444), 'velocity': (2029, 4, 'Koribalski2004AJ....128...16K'),
     'distance': (19_300_000, 700_000, 'That of the Fornax Cluster, to which it belongs', source('Anand et al. (2024)', 'https://arxiv.org/abs/2405.03743'))},
    {'id': 'antennae-galaxies', 'name': 'Antennae Galaxies',
     'designations': ['NGC 4038', 'NGC 4039', 'Ringtail Galaxy', 'Arp 244', 'Caldwell 60', 'Caldwell 61', 'PGC 37967', 'PGC 37969'], 'constellation': 'Corvus', 'morphology': 'SB(s)m pec + SA(s)m pec', 'classification': 'Merging peculiar galaxies',
     'notes': 'Two spirals in collision, trailing long tails of stars.', 'axis_ratio': 20 / 6, 'extinction_v': .123,
     'center': (180.4725, -18.877), 'center_label': 'Midpoint of the two NED J2000 nuclei', 'velocity': (1624, 5, 'deVaucouleurs1991'),
     'size_source': source('Lahén et al. (2018), extent of the tidal tails; width from the DESI Legacy Imaging Surveys', 'https://arxiv.org/abs/1709.00010'),
     'magnitude_source': source('de Vaucouleurs et al. (1991), RC3, B magnitudes of both galaxies with the color of NGC 4038', 'https://ui.adsabs.harvard.edu/abs/1991rc3..book.....D/abstract'),
     'model_note': 'Two spirals in collision, trailing long tails of stars. The bodies follow a Hubble image and the tails visible-light survey images, as seen from the Sun; the tails are brightened. Their depth is unmeasured and drawn flat.',
     # Red giants and Supernova 2007sr agree (Schweizer et al. 2008); 13.3 Mpc (Saviane et al. 2008) misread the red giant tip.
     'distance': (20_920_000, 1_120_000, 'Cepheid variables', source('Riess et al. (2022)', 'https://doi.org/10.3847/2041-8213/ac5c5b'))},
]
for showpiece in SHOWPIECES:
    shape = GEOMETRY[showpiece['id']]
    major = shape['size_arcmin']
    showpiece.update(size_arcmin=[major, round(major / showpiece.pop('axis_ratio'), 1)], size_source=showpiece.get('size_source', RC3),
                     angle=shape['position_angle_deg'], inclination=shape['inclination_deg'], v_total=V_TOTAL[showpiece['id']])


# Elliptical and lenticular galaxies beyond the database. The half-light radius along the long axis follows from RC3's effective aperture.
ELLIPTICALS = [
    {'id': 'messier-49', 'name': 'Messier 49', 'designations': ['M49', 'NGC 4472', 'Arp 134', 'UGC 7629', 'PGC 41220'], 'constellation': 'Virgo', 'morphology': 'E2', 'classification': 'Giant elliptical galaxy',
     'notes': 'The brightest galaxy of the Virgo Cluster, a smooth swarm of old stars.', 'log_d25': 2.01, 'log_r25': 0.09, 'log_ae': 1.54, 'position_angle_2mass': 163, 'extinction_v': .060,
     'center': (187.444841, 8.000476), 'palette': GIANT_PALETTE, 'velocity': (981, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (16_700_000, 600_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-59', 'name': 'Messier 59', 'designations': ['M59', 'NGC 4621', 'UGC 7858', 'PGC 42628'], 'constellation': 'Virgo', 'morphology': 'E5', 'classification': 'Elliptical galaxy',
     'notes': 'An elongated elliptical whose innermost stars turn against the rest.', 'log_d25': 1.73, 'log_r25': 0.16, 'log_ae': 1.13, 'position_angle_2mass': 165, 'extinction_v': .084,
     'center': (190.509397, 11.646952), 'palette': GIANT_PALETTE, 'velocity': (467, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (14_900_000, 500_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-60', 'name': 'Messier 60', 'designations': ['M60', 'NGC 4649', 'UGC 7898', 'PGC 42831'], 'constellation': 'Virgo', 'morphology': 'E2', 'classification': 'Giant elliptical galaxy',
     'notes': 'A massive elliptical with one of the heaviest black holes measured.', 'log_d25': 1.87, 'log_r25': 0.09, 'log_ae': 1.36, 'position_angle_2mass': 108, 'extinction_v': .070,
     'center': (190.916645, 11.552612), 'palette': GIANT_PALETTE, 'velocity': (1110, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (16_500_000, 600_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-85', 'name': 'Messier 85', 'designations': ['M85', 'NGC 4382', 'UGC 7508', 'PGC 40515'], 'constellation': 'Coma Berenices', 'morphology': 'SA0+(s) pec', 'classification': 'Lenticular galaxy',
     'notes': 'A lenticular galaxy with faint ripples left by a merger.', 'log_d25': 1.85, 'log_r25': 0.11, 'log_ae': 1.26, 'position_angle_2mass': 12, 'extinction_v': .080,
     'center': (186.35022, 18.19108), 'palette': GIANT_PALETTE, 'velocity': (729, 2, 'Smith2000MNRAS.313..469S'), 'distance': (17_900_000, 500_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-84', 'name': 'Messier 84', 'designations': ['M84', 'NGC 4374', '3C 272.1', 'UGC 7494', 'PGC 40455'], 'constellation': 'Virgo', 'morphology': 'E1', 'classification': 'Giant elliptical galaxy',
     'notes': 'A round elliptical with two dark lanes of dust across its bright center.', 'log_d25': 1.81, 'log_r25': 0.06, 'log_ae': 1.23, 'position_angle_2mass': 123, 'extinction_v': .107,
     'center': (186.265747, 12.886960), 'palette': GIANT_PALETTE, 'velocity': (1017, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (18_500_000, 600_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-86', 'name': 'Messier 86', 'designations': ['M86', 'NGC 4406', 'UGC 7532', 'PGC 40653'], 'constellation': 'Virgo', 'morphology': 'E3', 'classification': 'Giant elliptical galaxy',
     'notes': 'An elongated elliptical that races through the Virgo Cluster toward us.', 'log_d25': 1.95, 'log_r25': 0.19, 'log_ae': 1.54, 'position_angle_2mass': 125, 'extinction_v': .078,
     'center': (186.549225, 12.945970), 'palette': GIANT_PALETTE, 'velocity': (-224, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (17_900_000, 600_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-87', 'name': 'Messier 87', 'designations': ['M87', 'NGC 4486', 'Virgo A', '3C 274', 'Arp 152', 'UGC 7654', 'PGC 41361'], 'constellation': 'Virgo', 'morphology': 'E+0-1 pec', 'classification': 'Active giant elliptical galaxy',
     'notes': 'The giant at the heart of the Virgo Cluster, whose black hole drives a bright jet.', 'log_d25': 1.92, 'log_r25': 0.10, 'log_ae': 1.50, 'position_angle_2mass': 153, 'extinction_v': .061,
     'center': (187.705933, 12.391100), 'palette': GIANT_PALETTE, 'velocity': (1284, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (16_700_000, 600_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-89', 'name': 'Messier 89', 'designations': ['M89', 'NGC 4552', 'UGC 7760', 'PGC 41968'], 'constellation': 'Virgo', 'morphology': 'E0', 'classification': 'Elliptical galaxy',
     'notes': 'An almost perfectly round elliptical inside faint shells of stars.', 'log_d25': 1.71, 'log_r25': 0.04, 'log_ae': 0.99, 'position_angle_2mass': 150, 'extinction_v': .109,
     'center': (188.915863, 12.556342), 'palette': GIANT_PALETTE, 'velocity': (340, 4, 'Smith2000MNRAS.313..469S'), 'distance': (16_000_000, 500_000, SBF, source('Blakeslee et al. (2009)', 'https://doi.org/10.1088/0004-637X/694/1/556'))},
    {'id': 'messier-105', 'name': 'Messier 105', 'designations': ['M105', 'NGC 3379', 'UGC 5902', 'PGC 32256'], 'constellation': 'Leo', 'morphology': 'E1', 'classification': 'Elliptical galaxy',
     'notes': 'A round, regular elliptical, the largest in the M96 Group.', 'log_d25': 1.73, 'log_r25': 0.05, 'log_ae': 1.07, 'position_angle_2mass': 67, 'extinction_v': .065,
     'center': (161.956667, 12.581667), 'palette': GIANT_PALETTE, 'velocity': (918, 5, 'Cappellari2011MNRAS.413..813C'), 'distance': (11_070_000, 100_000, 'Tip of the red giant branch', COSMICFLOWS)},
    {'id': 'ngc-1399', 'name': 'NGC 1399', 'designations': ['ESO 358-45', 'PGC 13418'], 'constellation': 'Fornax', 'morphology': 'E1 pec', 'classification': 'Giant elliptical galaxy',
     'notes': 'The giant at the center of the Fornax Cluster.', 'log_d25': 1.84, 'log_r25': 0.03, 'log_ae': 1.13, 'position_angle_2mass': 150, 'extinction_v': 0.034,
     'center': (54.621181, -35.450741), 'palette': GIANT_PALETTE, 'velocity': (1447, 12, 'deVaucouleurs1991'), 'distance': (20_050_000, 630_000, 'Tip of the red giant branch', source('Anand et al. (2024)', 'https://arxiv.org/abs/2405.03743'))},
    {'id': 'ngc-1404', 'name': 'NGC 1404', 'designations': ['ESO 358-46', 'PGC 13433'], 'constellation': 'Eridanus', 'morphology': 'E1', 'classification': 'Elliptical galaxy',
     'notes': 'An elliptical that loses its gas as it falls toward NGC 1399.', 'log_d25': 1.52, 'log_r25': 0.05, 'log_ae': 0.9, 'position_angle_2mass': 163, 'extinction_v': 0.03,
     'center': (54.71632, -35.594391), 'palette': GIANT_PALETTE, 'velocity': (1929, 14, 'deVaucouleurs1991'), 'distance': (18_740_000, 580_000, 'Tip of the red giant branch', source('Anand et al. (2024)', 'https://arxiv.org/abs/2405.03743'))},
    {'id': 'ngc-1380', 'name': 'NGC 1380', 'designations': ['ESO 358-28', 'PGC 13318'], 'constellation': 'Fornax', 'morphology': 'SA0', 'classification': 'Lenticular galaxy',
     'notes': 'A disk of old stars without arms, seen nearly from the side.', 'log_d25': 1.68, 'log_r25': 0.32, 'log_ae': 1.12, 'position_angle_2mass': 7, 'extinction_v': 0.045,
     'center': (54.11496, -34.976299), 'palette': GIANT_PALETTE, 'velocity': (1841, 15, 'deVaucouleurs1991'), 'distance': (19_030_000, 580_000, 'Tip of the red giant branch', source('Anand et al. (2024)', 'https://arxiv.org/abs/2405.03743'))},
    {'id': 'ngc-1316', 'name': 'Fornax A', 'designations': ['NGC 1316', 'Arp 154', 'ESO 357-22', 'PGC 12651'], 'constellation': 'Fornax', 'morphology': '(R’)SAB(s)0', 'classification': 'Active lenticular galaxy',
     'notes': 'A giant built by mergers, with torn lanes of dust and vast radio lobes.', 'log_d25': 2.08, 'log_r25': 0.15, 'log_ae': 1.43, 'position_angle_2mass': 47, 'extinction_v': 0.056,
     'center': (50.674122, -37.208199), 'palette': GIANT_PALETTE, 'velocity': (1793, 12, 'deVaucouleurs1991'), 'distance': (18_620_000, 860_000, 'Tip of the red giant branch', COSMICFLOWS)},
    {'id': 'ngc-1395', 'name': 'NGC 1395', 'designations': ['ESO 482-19', 'PGC 13419'], 'constellation': 'Eridanus', 'morphology': 'E2', 'classification': 'Giant elliptical galaxy',
     'notes': 'The brightest galaxy of its group in Eridanus, inside faint shells of stars.', 'log_d25': 1.77, 'log_r25': 0.12, 'log_ae': 1.21, 'position_angle_2mass': 93, 'extinction_v': 0.062,
     'center': (54.624119, -23.027691), 'palette': GIANT_PALETTE, 'velocity': (1699, 19, 'deVaucouleurs1991'), 'distance': (24_360_000, 1_800_000, SBF, COSMICFLOWS)},
    {'id': 'spindle-galaxy', 'name': 'Spindle Galaxy', 'designations': ['NGC 3115', 'Caldwell 53', 'UGCA 199', 'PGC 29265'], 'constellation': 'Sextans', 'morphology': 'S0−', 'classification': 'Lenticular galaxy',
     'notes': 'A thin disk of old stars inside a bright, flattened halo, seen from the side.', 'log_d25': 1.86, 'log_r25': 0.47, 'log_ae': 1.03, 'position_angle_2mass': 42, 'extinction_v': .125,
     # Statistical and systematic errors (0.2 and 0.5 Mpc) combined. Surface brightness fluctuations give 9.7 ± 0.4 Mpc (Tonry et al. 2001).
     'center': (151.308250, -7.718583), 'velocity': (681, 6, 'Wegner2003AJ....126.2268W'), 'distance': (10_200_000, 540_000, 'Tip of the red giant branch', source('Peacock et al. (2015)', 'https://arxiv.org/abs/1412.2752'))},
]
for elliptical in ELLIPTICALS:
    major, ratio = 10 ** elliptical.pop('log_d25') / 10, 10 ** -elliptical.pop('log_r25')
    half_light = 10 ** elliptical.pop('log_ae') / 20 / math.sqrt(ratio)
    magnitude = V_TOTAL[elliptical['id']]
    elliptical.update(size_arcmin=[round(major, 1), round(major * ratio, 1)], size_source=RC3, v_total=magnitude, mass=False, structure={
        'rhalf': half_light, 'ellipticity': round(1 - ratio, 2), 'position_angle': elliptical.pop('position_angle_2mass'), 'ref_structure': 'RC3+2MASS',
        # Half the light over the ellipse that encloses it.
        'surface_brightness_rhalf': round(magnitude[0] - elliptical['extinction_v'] + 2.5 * math.log10(2 * math.pi * ratio * (60 * half_light) ** 2), 2)})


def reviewed_row(spec: dict) -> dict:
    """Stands in for the database row of a galaxy that the database lacks."""
    velocity, error, reference = spec['velocity']
    return defaultdict(str, ra=spec['center'][0], dec=spec['center'][1], distance_modulus=5 * math.log10(spec['distance'][0] / 10),
                       vlos_systemic=velocity, vlos_systemic_em=error, vlos_systemic_ep=error, ref_vlos=reference, **spec.get('structure', {}))


def nearby_galaxy(spec: dict, row: dict) -> dict:
    """A galaxy from its curated fields and Local Volume Database row."""
    value = lambda key: float(row[key])
    disk = 'inclination' in spec
    error = lambda key: (value(f'{key}_em') + value(f'{key}_ep')) / 2
    modulus = value('distance_modulus')
    ellipticity = value('ellipticity') if row['ellipticity'] != '' else 0
    distance = spec['distance'][0] if 'distance' in spec else 10 ** (modulus / 5 + 1)
    # Half-light radius along the long axis at the adopted distance.
    half_light = distance * math.tan(math.radians(value('rhalf') / 60)) if row['rhalf'] else 0
    if spec.get('size_arcmin'):
        major, minor = spec['size_arcmin']
        size_source = spec.get('size_source') or (OPEN_NGC if disk else source(f'Wikipedia: {spec["name"]} (apparent size in visible light)', WIKIPEDIA + spec['wikipedia']))
    else:
        major, minor = 2 * value('rhalf'), 2 * value('rhalf') * (1 - ellipticity)
        size_source = source(f'{REFERENCES[row["ref_structure"]]["label"]}, twice the half-light radius', REFERENCES[row['ref_structure']]['url'])
    diameter = 2 * distance * math.tan(math.radians(major / 60) / 2)
    galaxy = {
        **{key: spec[key] for key in ('id', 'name', 'designations', 'constellation', 'notes', 'morphology', 'classification')},
        'ra_deg': value('ra'), 'dec_deg': value('dec'),
        'center_label': spec.get('center_label', 'NED J2000 center') if 'center' in spec else 'Local Volume Database J2000 center',
        'distance_pc': round(distance), 'distance_error_pc': None if 'distance' in spec else round(distance * math.log(10) / 5 * error('distance_modulus')),
        'distance_method': spec.get('distance_method') or DISTANCE_METHODS.get(row['ref_distance']),
        'distance_source': spec.get('distance_source') or REFERENCES.get(row['ref_distance']),
        'angular_size_deg': [round(major / 60, 4), round(minor / 60, 4)],
        'size_source': size_source,
        'star_count': None, 'star_count_source': None,
        'radial_velocity_kms': value('vlos_systemic'), 'radial_velocity_error_kms': error('vlos_systemic') if row['vlos_systemic_em'] else None,
        'radial_velocity_source': REFERENCES.get(row['ref_vlos'], LVDB_SOURCE),
    }
    if 'distance' in spec:
        galaxy.update(zip(('distance_pc', 'distance_error_pc', 'distance_method', 'distance_source'), spec['distance']))
    if not spec.get('size_arcmin'):
        galaxy['half_light_diameter'] = True
    if 'v_total' in spec:
        if spec['v_total'] == 'conflicting':
            pass
        elif spec['v_total']:
            magnitude, error_v = spec['v_total']
            absolute = magnitude - spec['extinction_v'] - 5 * math.log10(distance / 10)
            error_v = math.hypot(error_v, 5 / math.log(10) * galaxy['distance_error_pc'] / distance)
            galaxy['population'] = {'absolute_v': round(absolute, 2), 'error_v': round(error_v, 2), 'source': spec.get('magnitude_source', RC3_MAGNITUDE)}
        else:
            # Without a measured total, the database's magnitude moves from its distance to the adopted one.
            galaxy['population'] = {'absolute_v': round(value('M_V') + modulus - 5 * math.log10(distance / 10), 2), 'error_v': None, 'source': LVDB_SOURCE}
    elif row['M_V']:
        # Galaxy-integrated photometry belongs to the galaxy, outside the stellar magnitude filter.
        galaxy['population'] = {
            'absolute_v': value('M_V'), 'error_v': error('M_V') if row['M_V_em'] else None,
            'source': LVDB_SOURCE,
        }
        if disk and half_light:
            galaxy['population'].update(half_light_radius_pc=round(half_light, 1),
                                        surface_brightness_v=value('surface_brightness_rhalf'))
        if row.get('mass_HI'):
            galaxy['population']['hi_mass_solar'] = float(f'{10 ** value("mass_HI"):.3g}')
        if row.get('metallicity_spectroscopic'):
            galaxy['population'].update(feh=value('metallicity_spectroscopic'), feh_error=error('metallicity_spectroscopic'))
    if disk:
        if spec['id'] == 'messier-81':
            galaxy['black_hole_mass'] = {
                'value_solar': 4.78e7, 'lower_error_solar': 1e6, 'upper_error_solar': 7e5,
                'scope': 'Central black hole from stellar motions measured with JWST',
                'source': source('Nguyen et al. (2026)', 'https://arxiv.org/abs/2601.17439'),
            }
        if spec['id'] == 'centaurus-a':
            galaxy['black_hole_mass'] = {
                'value_solar': 5.5e7, 'lower_error_solar': 3e7, 'upper_error_solar': 3e7,
                'scope': 'Central black hole from stellar motions, 3σ uncertainties',
                'source': source('Cappellari et al. (2009)', 'https://arxiv.org/abs/0812.1000'),
            }
        if spec['id'] == 'messier-106':
            galaxy['black_hole_mass'] = {
                'value_solar': 4e7, 'lower_error_solar': 9e5, 'upper_error_solar': 9e5,
                'scope': 'Central black hole from the orbits of water masers',
                'source': source('Humphreys et al. (2013)', 'https://arxiv.org/abs/1307.6031'),
            }
        if spec['id'] == 'sombrero-galaxy':
            galaxy['black_hole_mass'] = {
                'value_solar': 6.6e8, 'lower_error_solar': 4e7, 'upper_error_solar': 4e7,
                'scope': 'Central black hole from stellar motions',
                'source': source('Jardel et al. (2011)', 'https://arxiv.org/abs/1107.1238'),
            }
        if spec['id'] == 'ngc-1300':
            galaxy['black_hole_mass'] = {
                'value_solar': 6.6e7, 'lower_error_solar': 3.2e7, 'upper_error_solar': 6.3e7,
                'scope': 'Central black hole from the gas that orbits it, 95% uncertainties',
                'source': source('Atkinson et al. (2005)', 'https://arxiv.org/abs/astro-ph/0502573'),
            }
        if spec['id'] == 'ngc-1097':
            galaxy['black_hole_mass'] = {
                'value_solar': 1.4e8, 'lower_error_solar': 3.2e7, 'upper_error_solar': 2.7e7,
                'scope': 'Central black hole from the motions of cold gas',
                'source': source('Onishi et al. (2015)', 'https://arxiv.org/abs/1506.05917'),
            }
        if spec['id'] == 'circinus-galaxy':
            galaxy['black_hole_mass'] = {
                'value_solar': 1.7e6, 'lower_error_solar': 3e5, 'upper_error_solar': 3e5,
                'scope': 'Central black hole from the orbits of water masers',
                'source': source('Greenhill et al. (2003)', 'https://arxiv.org/abs/astro-ph/0302533'),
            }
        radius = diameter / 2 if spec['size_arcmin'] else 3 * half_light
        galaxy.update(model_radius_pc=round(radius, -1), palette={'real': '#e5eaff', 'exaggerated': '#a5beff'},
                      disk={'position_angle_deg': spec['angle'], 'inclination_deg': spec['inclination']},
                      model_note=f'{spec["notes"]} Illustrative disk at position angle {spec["angle"]}°, inclined {spec["inclination"]}°.')
        if 'v_total' in spec:
            galaxy['model_note'] = (f'{spec["notes"]} The disk follows {"infrared" if GEOMETRY[spec["id"]].get("young_from_dust") else "ultraviolet and infrared"} survey images, seen from above, at position angle '
                                    f'{spec["angle"]}°, inclined {spec["inclination"]}°. '
                                    + ('Seen from the side, its pattern along the line of sight is illustrative.' if spec['inclination'] > 80 or 'arms' in GEOMETRY[spec['id']]
                                       else 'Its thickness and finest detail are illustrative.'))
        if 'model_note' in spec:
            galaxy['model_note'] = spec['model_note']
        return galaxy
    position_angle, structure_source = spec.get('position_angle') or (value('position_angle') % 180, REFERENCES[row['ref_structure']])
    galaxy.update({
        # The drawn spheroid reaches three half-light radii, or the isophotal size where that is larger.
        'model_radius_pc': round(max(3 * half_light, diameter / 2), -1),
        'palette': spec.get('palette', DWARF_PALETTE),
        'spheroid': {
            'half_light_radius_pc': round(half_light, 1), 'ellipticity': ellipticity,
            'position_angle_deg': position_angle, 'surface_brightness_v': value('surface_brightness_rhalf'),
            'source': structure_source,
        },
        'model_note': f'A smooth spheroid of old stars, {round(half_light):,} pc in half-light radius along its long axis at position angle '
                      f'{position_angle:g}°, with a {1 - ellipticity:.2f} axis ratio.',
    })
    if spec['id'] == 'messier-60':
        galaxy['black_hole_mass'] = {
            'value_solar': 4.5e9, 'lower_error_solar': 1e9, 'upper_error_solar': 1e9,
            'scope': 'Central black hole from stellar motions',
            'source': source('Shen & Gebhardt (2010)', 'https://arxiv.org/abs/0910.4168'),
        }
    if spec['id'] == 'messier-84':
        galaxy['model_note'] += ' The dust lanes follow a Hubble image; their depth is illustrative.'
        galaxy['black_hole_mass'] = {
            'value_solar': 8.5e8, 'lower_error_solar': 8e7, 'upper_error_solar': 9e7,
            'scope': 'Central black hole from the gas that orbits it',
            'source': source('Walsh, Barth & Sarzi (2010)', 'https://arxiv.org/abs/1008.0005'),
        }
    if spec['id'] == 'messier-87':
        galaxy['model_note'] += ' The jet follows its measured knots and points within about 17° of the direction to the Sun, so it is longer than it looks from there.'
        galaxy['black_hole_mass'] = {
            # Statistical and systematic errors (0.2 and 0.7) combined.
            'value_solar': 6.5e9, 'lower_error_solar': 7.3e8, 'upper_error_solar': 7.3e8,
            'scope': 'Central black hole from the size of the ring around its shadow',
            'source': source('Event Horizon Telescope Collaboration (2019)', 'https://arxiv.org/abs/1906.11243'),
        }
    if spec['id'] == 'ngc-1399':
        galaxy['black_hole_mass'] = {
            'value_solar': 5.1e8, 'lower_error_solar': 7e7, 'upper_error_solar': 7e7,
            'scope': 'Central black hole from stellar motions',
            'source': source('Gebhardt et al. (2007)', 'https://arxiv.org/abs/0709.0585'),
        }
    if spec['id'] == 'ngc-1316':
        galaxy['black_hole_mass'] = {
            'value_solar': 1.3e8, 'lower_error_solar': 4e7, 'upper_error_solar': 4e7,
            'scope': 'Central black hole from stellar motions',
            'source': source('Nowak et al. (2008)', 'https://arxiv.org/abs/0809.0696'),
        }
        galaxy['model_note'] += ' The dust follows a Hubble image; its depth is illustrative.'
    if spec['id'] == 'ngc-1380':
        galaxy['black_hole_mass'] = {
            'value_solar': 1.47e8, 'lower_error_solar': 5.9e7, 'upper_error_solar': 5.9e7,
            'scope': 'Central black hole from the motions of cold gas',
            'source': source('Kabasares et al. (2022)', 'https://arxiv.org/abs/2206.09043'),
        }
    if spec['id'] == 'spindle-galaxy':
        galaxy['black_hole_mass'] = {
            'value_solar': 1.5e9, 'lower_error_solar': 5e8, 'upper_error_solar': 5e8,
            'scope': 'Central black hole; range of the results from the motions of stars and hot gas',
            'source': source('Wrobel et al. (2025)', 'https://arxiv.org/abs/2508.07042'),
        }
    if spec['id'] == 'leo-t':
        galaxy['model_note'] += ' A younger population lies inside the old stars, with neutral hydrogen visible in radio.'
    if spec['mass']:
        log_mass = value('mass_dynamical_wolf')
        galaxy['total_mass'] = {
            'value_solar': float(f'{10 ** log_mass:.3g}'),
            'lower_error_solar': float(f'{10 ** log_mass - 10 ** (log_mass - value("mass_dynamical_wolf_em")):.2g}'),
            'upper_error_solar': float(f'{10 ** (log_mass + value("mass_dynamical_wolf_ep")) - 10 ** log_mass:.2g}'),
            'scope': f'Mass within the half-light radius, dark matter included, from the stars’ velocity spread measured by {REFERENCES[row["ref_vlos"]]["label"]}',
            'source': LVDB_SOURCE,
        }
    return galaxy


def nearby_galaxies() -> list[dict]:
    with LVDB.open(newline='') as file:
        rows = {row['key']: row for row in csv.DictReader(file)}
    with LVDB.with_name('lvdb-v1.1.2-nearby.csv').open(newline='') as file:
        rows.update({row['key']: row for row in csv.DictReader(file)})
    return [nearby_galaxy(spec, rows[spec['lvdb']] if 'lvdb' in spec else reviewed_row(spec)) for spec in DWARFS + NEARBY + SHOWPIECES + ELLIPTICALS]


EVCC = source('Kim et al. (2014), Extended Virgo Cluster Catalog', 'https://doi.org/10.1088/0067-0049/215/2/22')
KOURKCHI = source('Kourkchi & Tully (2017), groups of galaxies within 3500 km/s', 'https://doi.org/10.3847/1538-4357/aa76db')
MCCONNACHIE = source('McConnachie (2012), galaxies in and around the Local Group', 'https://doi.org/10.1088/0004-6256/144/1/4')
FERGUSON = source('Ferguson (1989), Fornax Cluster Catalog', 'https://doi.org/10.1086/115152')
messier = lambda *numbers: [f'messier-{number}' for number in numbers]
# The group or cluster of galaxies each one belongs to. Virgo's are the certain members in both the Extended Virgo Cluster Catalog and its
# predecessor, the VCC; both list M61 only as a possible one. Other groups have at least five members in Kourkchi & Tully (2017), who
# name them after their brightest galaxy, and take their usual name where they have one. The rest have no entry. Satellites of the Milky
# Way found after 2012 belong to the Local Group with it. NGC 3109, Sextans A and Sextans B lie just outside it.
GROUPS = {galaxy: {'name': name, 'source': reference} for name, reference, members in (
    ('Local Group', MCCONNACHIE, [
        'milky-way', 'large-magellanic-cloud', 'small-magellanic-cloud', 'andromeda-galaxy', 'triangulum-galaxy', *(dwarf['id'] for dwarf in DWARFS),
        'barnards-galaxy', 'ic-10', 'ic-1613', 'wlm', 'leo-a', 'leo-t', 'segue-1', 'reticulum-ii', 'pegasus-dwarf']),
    ('Virgo Cluster', EVCC, messier(49, 58, 59, 60, 84, 85, 86, 87, 88, 89, 90, 91, 98, 99)),
    ('Fornax Cluster', FERGUSON, ['ngc-1399', 'ngc-1365', 'ngc-1316', 'ngc-1404', 'ngc-1380', 'ngc-1427a']),
    ('Eridanus Group', KOURKCHI, ['ngc-1395']),
    ('M81 Group', KOURKCHI, messier(81, 82)),
    ('Centaurus A Group', KOURKCHI, ['centaurus-a', 'ngc-4945']),
    ('M83 Group', KOURKCHI, messier(83)),
    ('IC 342 Group', KOURKCHI, ['ic-342', 'ngc-1569']),
    ('M96 Group', KOURKCHI, messier(95, 96, 105)),
    ('Leo Triplet', KOURKCHI, [*messier(65, 66), 'ngc-3628']),
    ('M106 Group', KOURKCHI, messier(106)),
    ('M109 Group', KOURKCHI, messier(109)),
    ('M94 Group', KOURKCHI, [*messier(94), 'ngc-4449']),
    ('M51 Group', KOURKCHI, ['whirlpool-galaxy', 'ngc-5195']),
    ('M101 Group', KOURKCHI, ['pinwheel-galaxy']),
    ('M104 Group', KOURKCHI, ['sombrero-galaxy']),
    ('M61 Group', KOURKCHI, messier(61)),
    ('M63 Group', KOURKCHI, ['sunflower-galaxy']),
    ('NGC 1097 Group', KOURKCHI, ['ngc-1097']),
    ('NGC 1532 Group', KOURKCHI, ['ngc-1532']),
    ('NGC 2403 Group', KOURKCHI, ['ngc-2403']),
    ('NGC 3115 Group', KOURKCHI, ['spindle-galaxy']),
    ('NGC 4038 Group', KOURKCHI, ['antennae-galaxies']),
    ('NGC 4565 Group', KOURKCHI, ['needle-galaxy']),
    ('NGC 4631 Group', KOURKCHI, ['whale-galaxy']),
    ('NGC 6744 Group', KOURKCHI, ['ngc-6744']),
    ('NGC 6946 Group', KOURKCHI, ['fireworks-galaxy']),
) for galaxy in members}


SOURCES = [
    {'name': OPEN_NGC['label'], 'url': OPEN_NGC['url']},
    {'name': 'de Vaucouleurs et al. (1991), RC3; sizes and V magnitudes of the showpiece spirals and the Messier galaxies', 'url': RC3['url']},
    {'name': 'WISE, GALEX and Spitzer images through CDS hips2fits; disk structure of the mapped galaxies', 'url': 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits'},
    {'name': 'GRAVITY Collaboration (2022); geometric distance to Sagittarius A*', 'url': 'https://doi.org/10.1051/0004-6361/202142465'},
    {'name': 'Pietrzyński et al. (2019); eclipsing-binary distance to the Large Magellanic Cloud', 'url': 'https://doi.org/10.1038/s41586-019-0999-4'},
    {'name': 'Graczyk et al. (2020); eclipsing-binary distance to the Small Magellanic Cloud', 'url': 'https://doi.org/10.3847/1538-4357/abbb2b'},
    {'name': 'Li et al. (2021); HST Cepheid distance to M31', 'url': 'https://doi.org/10.3847/1538-4357/ac1597'},
    {'name': 'Breuval et al. (2023); HST Cepheid distance to M33', 'url': 'https://doi.org/10.3847/1538-4357/acd3f4'},
    {'name': 'Reid et al. (2019); spiral-arm fits of the Milky Way', 'url': 'https://doi.org/10.3847/1538-4357/ab4a11'},
    {'name': 'NASA/IPAC Extragalactic Database; centers and heliocentric velocities', 'url': 'https://ned.ipac.caltech.edu/'},
    {'name': 'Pace (2025), Local Volume Database v1.1.2; dwarf galaxy centers, distances, structure, velocities and masses', 'url': 'https://doi.org/10.33232/001c.144859'},
    *({'name': f'{reference["label"]}; group membership', 'url': reference['url']} for reference in (MCCONNACHIE, EVCC, FERGUSON, KOURKCHI)),
    {'name': 'Monaco et al. (2004); red giant branch tip distance to the Sagittarius Dwarf Galaxy', 'url': 'https://arxiv.org/abs/astro-ph/0406350'},
]


def nova_rate(scope: str, label: str, url: str, per_year, lower_error=None, upper_error=None) -> dict:
    return {'per_year': per_year, 'lower_error': lower_error, 'upper_error': upper_error, 'scope': scope, 'source': source(label, url)}


# Novae per year in the whole galaxy, corrected by each paper for those its survey missed. A pair is the range of surveys
# that disagree. Left out: M32 and M110, whose rates rest on one nova or candidate each, and upper limits (NGC 147, NGC 185).
NOVA_RATES = {
    'milky-way': nova_rate('All-sky surveys disagree: about 26 in visible light, 48 in the infrared, which dust hardly dims',
                           'Kawash et al. (2022); Zuckerman et al. (2023)', 'https://doi.org/10.1093/mnras/stad1625', [26, 48]),
    'large-magellanic-cloud': nova_rate('From 16 years of the OGLE survey', 'Mróz et al. (2016)', 'https://doi.org/10.3847/0067-0049/222/1/9', 2.4, .8, .8),
    'small-magellanic-cloud': nova_rate('From 16 years of the OGLE survey', 'Mróz et al. (2016)', 'https://doi.org/10.3847/0067-0049/222/1/9', .9, .4, .4),
    'andromeda-galaxy': nova_rate('From 262 novae seen between 1995 and 2016', 'Rector et al. (2022)', 'https://doi.org/10.3847/1538-4357/ac87ad', 40, 4, 5),
    'triangulum-galaxy': nova_rate('From 6 novae found between 1995 and 2002', 'Williams & Shafter (2004)', 'https://doi.org/10.1086/422833', 2.5, .7, 1),
    'messier-81': nova_rate('From 12 novae found in 5 months', 'Neill & Shara (2004)', 'https://doi.org/10.1086/381484', 33, 8, 13),
    'centaurus-a': nova_rate('From 6 novae. An independent survey of 1985–1989 also gave 28', 'Mlangeni et al. (2026)', 'https://arxiv.org/abs/2612.14833', 28, 11, 17),
    'messier-83': nova_rate('From 19 novae found between 2012 and 2019', 'Shafter et al. (2021)', 'https://arxiv.org/abs/2110.00676', 19, 3, 5),
    'whirlpool-galaxy': nova_rate('Surveys disagree: 18 from the ground, 172 from Hubble images, whose novae were not confirmed by spectra',
                                  'Shafter et al. (2000); Mandel et al. (2022)', 'https://doi.org/10.1093/mnras/stac2960', [18, 172]),
    'pinwheel-galaxy': nova_rate('From 13 novae found in 3 years', 'Coelho et al. (2008)', 'https://doi.org/10.1086/591517', 11.7, 1.5, 1.9),
    'messier-94': nova_rate('From 4 likely novae found between 2005 and 2007', 'Güth et al. (2010)', 'https://doi.org/10.1088/0004-637X/720/2/1155', 5, 1.4, 1.8),
    'ngc-2403': nova_rate('From 9 likely novae found between 2001 and 2012', 'Franck et al. (2012)', 'https://doi.org/10.1088/0004-637X/760/1/13', 2, .3, .5),
    'messier-49': nova_rate('From 37 novae found in 14 months', 'Curtin et al. (2015)', 'https://doi.org/10.1088/0004-637X/811/1/34', 189, 22, 26),
    'messier-84': nova_rate('From 19 novae found in 14 months', 'Curtin et al. (2015)', 'https://doi.org/10.1088/0004-637X/811/1/34', 95, 14, 15),
    'messier-87': nova_rate('Surveys disagree: 154 from the ground, 352 from Hubble images, which show fainter and faster novae',
                            'Curtin et al. (2015); Shara et al. (2023)', 'https://arxiv.org/abs/2308.15599', [154, 352]),
}


def galactic_pc(ra_deg: float, dec_deg: float, distance_pc: float) -> list[float]:
    alpha, delta = math.radians(ra_deg), math.radians(dec_deg)
    equatorial = (math.cos(delta) * math.cos(alpha), math.cos(delta) * math.sin(alpha), math.sin(delta))
    return [round(distance_pc * sum(row[i] * equatorial[i] for i in range(3)), 1) for row in ICRS_TO_GALACTIC]


def sagittarius_a_star_pc() -> list[float]:
    """The black hole's plotted position, so the Milky Way's center and Sagittarius A* coincide when drawn up close."""
    objects = json.loads((ROOT / 'src/data/overlays/compact-remnants/objects.json').read_text())['objects']
    star = next(item for item in objects if item['id'] == 'sgr-a-star')
    return [star['x_pc'], star['y_pc'], star['z_pc']]


def galactic_lb(position: list[float]) -> tuple[float, float]:
    x, y, z = position
    return (math.degrees(math.atan2(y, x)) % 360, math.degrees(math.asin(z / math.hypot(x, y, z))))


def apparent_v(galaxy: dict) -> dict | None:
    """Integrated V magnitude as seen in the sky, through the Milky Way's dust; None without a reliable one."""
    name = galaxy['id']
    seen = V_SEEN.get(name) or V_TOTAL.get(name)
    if isinstance(seen, tuple):
        label = 'B magnitudes of both galaxies with the color of NGC 4038' if name == 'antennae-galaxies' else 'total V magnitude'
        return {'value': seen[0], 'error': seen[1], 'source': source(f'de Vaucouleurs et al. (1991), RC3, {label}', RC3['url'])}
    if name not in DUST_V:
        return None
    population = galaxy['population']
    return {'value': round(population['absolute_v'] + 5 * math.log10(galaxy['distance_pc'] / 10) + DUST_V[name], 1), 'error': population['error_v'] and max(.1, round(population['error_v'], 1)),
            'source': source('Pace (2025), Local Volume Database v1.1.2, with the dimming by Milky Way dust (Schlafly & Finkbeiner 2011) added back', LVDB_SOURCE['url'])}


def record(galaxy: dict) -> dict:
    if seen := apparent_v(galaxy):
        galaxy = {**galaxy, 'apparent_v': seen}
    if rate := NOVA_RATES.get(galaxy['id']):
        galaxy = {**galaxy, 'nova_rate': rate}
    if group := GROUPS.get(galaxy['id']):
        galaxy = {**galaxy, 'galaxy_group': group}
    details = {key: galaxy[key] for key in (
        'morphology', 'classification', 'galaxy_group', 'ra_deg', 'dec_deg', 'distance_pc', 'distance_error_pc', 'distance_method',
        'distance_source', 'diameter_pc', 'angular_size_deg', 'size_source', 'star_count', 'star_count_source', 'total_mass',
        'radial_velocity_kms', 'radial_velocity_error_kms', 'radial_velocity_source', 'model_radius_pc', 'palette',
        'half_light_diameter', 'black_hole_mass', 'nova_rate', 'disk', 'population', 'apparent_v', 'spheroid', 'model_note') if key in galaxy}
    if galaxy['angular_size_deg'] is not None:
        # Isophotal major axis at the adopted distance.
        details['diameter_pc'] = round(2 * galaxy['distance_pc'] * math.tan(math.radians(galaxy['angular_size_deg'][0]) / 2), -1)
    details = {key: details[key] for key in [
        'morphology', 'classification', *(['galaxy_group'] if 'galaxy_group' in galaxy else []), 'ra_deg', 'dec_deg', 'distance_pc', 'distance_error_pc', 'distance_method',
        'distance_source', 'diameter_pc', 'angular_size_deg', 'size_source', 'star_count', 'star_count_source',
        *(['total_mass'] if 'total_mass' in galaxy else []),
        'radial_velocity_kms', 'radial_velocity_error_kms', 'radial_velocity_source', 'model_radius_pc', 'palette',
        *(key for key in ('half_light_diameter', 'black_hole_mass', 'nova_rate', 'disk', 'population', 'apparent_v', 'spheroid') if key in galaxy)]}
    x, y, z = sagittarius_a_star_pc() if galaxy['id'] == 'milky-way' else galactic_pc(galaxy['ra_deg'], galaxy['dec_deg'], galaxy['distance_pc'])
    longitude, latitude = galactic_lb([x, y, z])
    details['position_source'] = f'{galaxy.get("center_label", "NED J2000 center")} (l = {longitude:.2f}°, b = {latitude:.2f}°) at the {details["distance_source"]["label"]} distance' \
        if galaxy['id'] != 'milky-way' else f'Sagittarius A* (l = {longitude:.3f}°, b = {latitude:.3f}°) at the GRAVITY Collaboration (2022) distance'
    details['model_note'] = galaxy['model_note']
    return {
        'type': 'galaxy', 'id': galaxy['id'], 'name': galaxy['name'], 'designations': galaxy['designations'],
        'spectral_type': None, 'constellation': galaxy['constellation'],
        'x_pc': x, 'y_pc': y, 'z_pc': z,
        'vx_kms': None, 'vy_kms': None, 'vz_kms': None,
        'temperature_k': None, 'mass_solar': None, 'luminosity_solar': None, 'radius_solar': None,
        'metallicity_dex': None, 'age_gyr': None, 'absolute_mag': None, 'epoch': 2000,
        'notes': galaxy['notes'], 'raw_astrometry': None,
        'galaxy': details,
    }


def files() -> dict[str, str]:
    objects = [record(galaxy) for galaxy in [*GALAXIES, *nearby_galaxies()]]
    manifest = {
        'schemaVersion': 1,
        'id': 'galaxies',
        'label': 'Galaxies',
        'description': 'The Milky Way, Local Group satellites and field galaxies, and nearby spirals, starbursts and active galaxies.',
        'epoch': 2000,
        'objectCount': len(objects),
        'counts': {'galaxy': len(objects)},
        'sources': SOURCES + [{'name': f'{rate["label"]}; nova rates', 'url': rate['url']}
                              for rate in {rate['source']['url']: rate['source'] for rate in NOVA_RATES.values()}.values()],
        'cutoffPolicy': 'Selected galaxies within 85 million light-years: the Local Group, its neighbours in Sculptor, the IC 342 group, the M81 group and Centaurus, the showpiece spirals out to the Needle Galaxy, the Spindle and Antennae Galaxies, the Messier galaxies of Leo, Ursa Major and the Virgo Cluster, and the brightest galaxies of the Fornax Cluster and Eridanus.',
        'snapshot': 'J2000 Galactic frame; values reviewed 2026-12-31.',
    }
    dump = lambda value: json.dumps(value, indent=2, ensure_ascii=False) + '\n'
    return {
        'manifest.json': dump(manifest),
        'objects.json': dump({'schemaVersion': 1, 'overlayId': 'galaxies', 'objects': objects}),
    }


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in ('--write', '--check'):
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    expected = files()
    if sys.argv[1] == '--write':
        DIRECTORY.mkdir(parents=True, exist_ok=True)
        for name, content in expected.items():
            (DIRECTORY / name).write_text(content)
        print(f'Wrote {len(GALAXIES) + len(DWARFS) + len(NEARBY) + len(SHOWPIECES) + len(ELLIPTICALS)} galaxies to {DIRECTORY.relative_to(ROOT)}.')
        return 0
    stale = [name for name, content in expected.items() if not (DIRECTORY / name).exists() or (DIRECTORY / name).read_text() != content]
    if stale:
        print(f'Galaxy overlay is out of date: {", ".join(stale)}. Run scripts/author-galaxies.py --write.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
