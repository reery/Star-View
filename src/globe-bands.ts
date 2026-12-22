import { createElement } from 'lucide'
import jupiterUltravioletMap from './assets/planets/jupiter-ultraviolet-map.avif'
import jupiterMethaneMap from './assets/planets/jupiter-methane-map.avif'
import marsThermalMap from './assets/planets/mars-thermal-map.avif'
import saturnUltravioletMap from './assets/planets/saturn-ultraviolet-map.avif'
import saturnMethaneMap from './assets/planets/saturn-methane-map.avif'
import uranusNearInfraredMap from './assets/planets/uranus-near-infrared-map.avif'
import neptuneNearInfraredMap from './assets/planets/neptune-near-infrared-map.avif'
import earthThermalMap from './assets/planets/earth-thermal-map.avif'
import moonThermalMap from './assets/moons/moon-thermal-map.avif'
import titanNearInfraredMap from './assets/moons/titan-near-infrared-map.avif'
import mimasCompositeMap from './assets/moons/mimas-infrared-ultraviolet-map.avif'
import enceladusCompositeMap from './assets/moons/enceladus-infrared-ultraviolet-map.avif'
import tethysCompositeMap from './assets/moons/tethys-infrared-ultraviolet-map.avif'
import dioneCompositeMap from './assets/moons/dione-infrared-ultraviolet-map.avif'
import rheaCompositeMap from './assets/moons/rhea-infrared-ultraviolet-map.avif'
import iapetusCompositeMap from './assets/moons/iapetus-infrared-ultraviolet-map.avif'
import venusUltravioletMap from './assets/planets/venus-ultraviolet-map.avif'
import { wavelengthBand, WavelengthVisionIcon, type WavelengthBandId } from './wavelength-vision'

/** A false-color map of a globe in light outside the visible range. */
export interface GlobeBand {
  readonly label: string
  /** Band of the wavelength card whose icon the button shows; composites of several bands have none. Heat from a cool surface counts as far infrared. */
  readonly wavelength?: WavelengthBandId
  readonly map: string
  readonly description: string
  /** The part before the first · shows below the globe, so it stays short enough for one line. */
  readonly credit: string
}

const opalCredit = (year: number) => `NASA / ESA / OPAL program · A. Simon (GSFC) and M. H. Wong (UC Berkeley), Hubble WFC3 global map, ${year} (CC BY 4.0)`
const icyMoonComposite = (map: string, description: string): readonly GlobeBand[] => [{
  label: 'Infrared, green and ultraviolet', map, description,
  credit: 'NASA / JPL / SSI / LPI · Cassini ISS global color map by Paul Schenk (Lunar and Planetary Institute), 2014. Infrared, green and ultraviolet images are shown as red, green and blue.',
}]

const globeBands: Readonly<Record<string, readonly GlobeBand[] | undefined>> = {
  venus: [{
    label: 'Ultraviolet', wavelength: 'ultraviolet', map: venusUltravioletMap,
    description: 'Ultraviolet light reveals the dark, sideways Y in the clouds, made by a substance that has not been identified.',
    credit: 'JAXA / ISAS / Akatsuki · UVI maps by Murakami et al. (2018), CC BY 4.0, 365 nm, July 22–27, 2017. Assembled for Star View from 19 images by following the clouds around the planet, so it is not a single moment. The polar regions are filled with the average brightness nearby.',
  }],
  mars: [{
    label: 'Thermal infrared', wavelength: 'far-infrared', map: marsThermalMap,
    description: 'Heat given off at night. Bright rock and ice hold the day’s warmth; dark dust cools quickly.',
    credit: 'NASA / JPL / ASU · Mars Global Surveyor TES, Putzig & Mellon (2007): apparent thermal inertia, worked out from nighttime infrared measurements; not a temperature map. Small gaps are filled from their surroundings.',
  }],
  jupiter: [{
    label: 'Ultraviolet', wavelength: 'ultraviolet', map: jupiterUltravioletMap,
    description: 'High haze absorbs ultraviolet light, so the poles and the Great Red Spot look dark.',
    credit: `${opalCredit(2019)}, 275 nm. The unobserved polar caps extend the nearest clouds.`,
  }, {
    label: 'Near infrared', wavelength: 'near-infrared', map: jupiterMethaneMap,
    description: 'Methane absorbs this light deep down, so only high clouds and haze look bright, such as the Great Red Spot and the poles.',
    credit: `${opalCredit(2019)}, 889 nm methane band. The polar haze is smoothed, and the unobserved caps extend it.`,
  }],
  saturn: [{
    label: 'Ultraviolet', wavelength: 'ultraviolet', map: saturnUltravioletMap,
    description: 'High haze absorbs ultraviolet light, so the poles look dark, most of all in the south.',
    credit: `${opalCredit(2025)}, 225 nm. Clouds behind the rings near the equator and at the unobserved poles are filled from their surroundings.`,
  }, {
    label: 'Near infrared', wavelength: 'near-infrared', map: saturnMethaneMap,
    description: 'Methane absorbs this light deep down, so the high clouds and haze around the equator look bright.',
    credit: `${opalCredit(2025)}, 889 nm methane band. Clouds behind the rings near the equator and beyond 66° latitude are filled from their surroundings.`,
  }],
  uranus: [{
    label: 'Near infrared', wavelength: 'near-infrared', map: uranusNearInfraredMap,
    description: 'Bright haze covers the north polar region, which now faces the Sun. The south is in its long winter and was not observed.',
    credit: `${opalCredit(2025)}, 845 nm. The southern hemisphere is filled with the average brightness near the equator.`,
  }],
  neptune: [{
    label: 'Near infrared', wavelength: 'near-infrared', map: neptuneNearInfraredMap,
    description: 'Methane darkens the planet, so high clouds of methane ice stand out.',
    credit: `${opalCredit(2026)}, 845 nm. Latitudes north of 58° were not observed and are filled with the average brightness nearby.`,
  }],
  earth: [{
    label: 'Thermal infrared', wavelength: 'far-infrared', map: earthThermalMap,
    description: 'Heat given off by the ground, sea and clouds. Deserts in daylight are bright; high cloud tops and Antarctica are dark and cold.',
    credit: 'NASA / NOAA · Suomi NPP VIIRS brightness temperature at 11.45 µm from NASA GIBS, March 20, 2019. Daytime passes, with nighttime passes in the far south. The poles are filled from their surroundings.',
  }],
  moon: [{
    label: 'Thermal infrared', wavelength: 'far-infrared', map: moonThermalMap,
    description: 'Heat given off at midnight. Rocky young craters such as Tycho stay warmer than the dust around them.',
    credit: 'NASA / GSFC / UCLA · Lunar Reconnaissance Orbiter Diviner, brightness temperature at 50–100 µm at midnight, 2009–2022, Powell et al. (2023). Latitudes beyond 70° are not part of the map and are filled with the average nearby.',
  }],
  mimas: icyMoonComposite(mimasCompositeMap, 'A bluish band along the equator marks ice altered by fast electrons from Saturn’s magnetic field.'),
  enceladus: icyMoonComposite(enceladusCompositeMap, 'Blue-green fractures cut the ice. The “tiger stripes” near the south pole vent water into space.'),
  tethys: icyMoonComposite(tethysCompositeMap, 'The side facing backward along the orbit is stained dark yellow. A bluish band on the other side marks ice altered by fast electrons.'),
  dione: icyMoonComposite(dioneCompositeMap, 'Bright ice cliffs cross the side facing backward along the orbit, which is stained dark yellow.'),
  rhea: icyMoonComposite(rheaCompositeMap, 'The side facing backward along the orbit is stained dark yellow and crossed by bright fractures.'),
  iapetus: icyMoonComposite(iapetusCompositeMap, 'Dark dust coats the side facing forward along the orbit; the other side is bright ice.'),
  titan: [{
    label: 'Near infrared', wavelength: 'near-infrared', map: titanNearInfraredMap,
    description: 'This light passes through the haze and shows the surface: dark dune fields near the equator, bright highlands and dark northern seas.',
    credit: 'NASA · JPL-Caltech / Space Science Institute, Cassini ISS mosaic at 938 nm, 2004–2017 (PIA22770).',
  }],
}

/** Adds one button per wavelength map of a globe. Clicking the active one returns to visible light; `show` reports whether the change appeared. */
export function renderBandButtons(frame: HTMLElement, globeId: string | undefined, show: (band?: GlobeBand) => Promise<boolean>): void {
  frame.querySelector('.globe-band-buttons')?.remove()
  const bands = globeId && globeBands[globeId]
  if (!bands) return
  let active: GlobeBand | undefined
  const group = document.createElement('div')
  group.className = 'constellation-chart-button globe-band-buttons'
  const buttons = bands.map((band) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'panel-lock quiet-button'
    const icon = band.wavelength ? wavelengthBand(band.wavelength).icon : WavelengthVisionIcon
    button.append(createElement(icon, { width: 20, height: 20, 'stroke-width': 1.7, 'aria-hidden': 'true' }))
    button.setAttribute('aria-label', band.label)
    button.addEventListener('click', async () => {
      const next = active === band ? undefined : band
      if (!await show(next)) return
      active = next
      update()
    })
    return button
  })
  const update = () => bands.forEach((band, index) => {
    buttons[index]!.title = active === band ? 'Back to visible light' : `Show in ${band.label.toLowerCase()}`
    buttons[index]!.setAttribute('aria-pressed', String(active === band))
  })
  update()
  group.append(...buttons)
  frame.append(group)
}
