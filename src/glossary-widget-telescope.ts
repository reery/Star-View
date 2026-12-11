import { choices, drawing, note, number, readouts, slider, svgNode, type WidgetMount } from './glossary-widget'
import { telescopeDiagram, type TelescopeKind } from './telescope-diagram'
import { APERTURE_RANGE, EYEPIECE_RANGE, FIELD_RANGE, FOCAL_RANGE, buildable, dawesLimit, limitingMagnitude, opticsOf, type TelescopeSetup } from './telescope-optics'

/** A typical telescope of each build, as aperture and focal length in millimetres. */
const BUILDS: Record<TelescopeKind, readonly [title: string, aperture: number, focalLength: number]> = {
  refractor: ['Refractor', 80, 600],
  reflector: ['Reflector', 150, 750],
  compact: ['Schmidt–Cassegrain', 203, 2032],
}
const MOON_DEGREES = 0.52

const angle = (degrees: number) => degrees >= 1 ? `${number(degrees, 2)}°` : `${number(degrees * 60, 2)}′`

/**
 * The tool's drawing of the light's path, for two lessons: `build` changes the telescope, the default changes the eyepiece
 * and Barlow lens on a 130 mm f/5 reflector, the Telescope and eyepiece tool's starting telescope.
 */
export const mount: WidgetMount = (host, signal, variant) => {
  const building = variant === 'build'
  let kind: TelescopeKind = 'reflector'
  let setup: TelescopeSetup = building
    ? { aperture: BUILDS.reflector[1], focalLength: BUILDS.reflector[2], eyepiece: 25, apparentField: 52, barlow: 1 }
    : { aperture: 130, focalLength: 650, eyepiece: 25, apparentField: 52, barlow: 1 }
  const svg = drawing(host, 160, building ? 'Starlight through the telescope you build, into the eyepiece and the eye' : 'Starlight through the telescope, the Barlow lens and the eyepiece into the eye', 440)
  const layer = svgNode('g')
  svg.append(layer)
  const shown = building ? readouts(host, ['Focal ratio', 'Light gathered', 'Finest detail', 'Faintest star']) : readouts(host, ['Magnification', 'Exit pupil', 'Sky in view'])
  const render = () => {
    const optics = opticsOf(setup)
    const { nodes, names, height } = telescopeDiagram(setup, kind, optics.exitBeam)
    layer.replaceChildren(...nodes, ...Object.values(names).flat())
    svg.setAttribute('viewBox', `0 0 440 ${height.toFixed(1)}`)
    const [first, second, third, fourth] = shown
    if (building) {
      first!(`f/${number(setup.focalLength / setup.aperture, 2)}`)
      second!(`${number(optics.lightGrasp)}× your eye`)
      third!(`${number(dawesLimit(setup.aperture), 2)}″`)
      fourth!(`Magnitude ${limitingMagnitude(setup.aperture, 6).toFixed(1)}`)
      return
    }
    first!(`${number(optics.magnification)}×`)
    second!(`${number(optics.exitBeam, 2)} mm`)
    third!(`${angle(optics.trueField)}, ${number(optics.trueField / MOON_DEGREES, 2)} Moons`)
  }
  const change = (key: keyof TelescopeSetup, value: number) => {
    setup = buildable({ ...setup, [key]: value }, key)
    for (const [name, control] of Object.entries(controls)) if (name !== key) control.set(setup[name as Control])
    render()
  }
  type Control = 'aperture' | 'focalLength' | 'eyepiece' | 'apparentField'
  const setupSlider = (key: Control, label: string, range: readonly [number, number], term?: string) =>
    slider(host, { label, term, min: range[0], max: range[1], log: key !== 'apparentField', value: setup[key], format: (value) => key === 'apparentField' ? `${number(value)}°` : `${number(value)} mm`, signal, onInput: (value) => change(key, value) })
  const controls: Partial<Record<Control, ReturnType<typeof slider>>> = building
    ? { aperture: setupSlider('aperture', 'Aperture', APERTURE_RANGE, 'aperture'), focalLength: setupSlider('focalLength', 'Focal length', FOCAL_RANGE, 'focal-length') }
    : { eyepiece: setupSlider('eyepiece', 'Eyepiece focal length', EYEPIECE_RANGE, 'eyepiece'), apparentField: setupSlider('apparentField', 'Apparent field', FIELD_RANGE, 'field-of-view') }
  if (building) {
    choices(host, 'Telescope type', (Object.keys(BUILDS) as TelescopeKind[]).map((id) => [id, BUILDS[id][0]]), kind, signal, (id) => {
      kind = id
      setup = { ...setup, aperture: BUILDS[id][1], focalLength: BUILDS[id][2] }
      controls.aperture!.set(setup.aperture)
      controls.focalLength!.set(setup.focalLength)
      render()
    })
    note(host, 'Light gathered compares with a dark-adapted pupil 7 mm wide, and the faintest star assumes a dark sky. Tube lengths are not drawn to one scale. A Schmidt–Cassegrain faster than f/6 is drawn as an ordinary reflector, the way such a telescope is built.')
  } else {
    choices(host, 'Barlow lens', [['1', 'No Barlow'], ['2', '2× Barlow'], ['3', '3× Barlow']], '1', signal, (value) => change('barlow', Number(value)))
    note(host, 'A 130 mm reflector with a focal length of 650 mm. The beam and the 7 mm pupil of a dark-adapted eye are drawn at one scale; the red part of a beam wider than the pupil is lost.')
  }
  render()
}
