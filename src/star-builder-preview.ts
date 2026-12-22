import { temperatureToColor } from './astronomy'
import { clamp } from './math'
import { seededRandom } from './nebula-layer'

/** The glow's reach in star radii. */
const GLOW_RADIUS = 2
const STEPS = 24

type Disk = { radius: number; temperature: number }

/** A star as the eye would see it through a filter: a smooth disk that dims and deepens in color toward its edge, in a soft glow. */
function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, kelvin: number): void {
  const rgb = temperatureToColor(kelvin).getHex()
  const channels = [16, 8, 0].map((shift) => ((rgb >> shift) & 255) / 255)
  // Cool stars darken more toward the edge than hot ones; about 0.6 for the Sun in visible light.
  const darkening = clamp(0.6 - 0.55 * Math.log10(kelvin / 5772), 0.25, 0.8)
  // The bright middle is nearly white; dimmer light shows more of the star's color.
  const color = (light: number) => `rgb(${channels.map((channel) => Math.round(255 * light ** 0.16 * channel ** (2.7 - 2.45 * light))).join(' ')})`

  const glow = ctx.createRadialGradient(x, y, radius, x, y, radius * GLOW_RADIUS)
  const surface = ctx.createRadialGradient(x, y, 0, x, y, radius)
  const tint = channels.map((channel) => Math.round(255 * channel ** 1.4)).join(' ')
  for (let step = 0; step <= STEPS; step++) {
    const at = step / STEPS
    glow.addColorStop(at, `rgb(${tint} / ${((0.35 * Math.exp(-16 * at) + 0.35 * Math.exp(-4 * at)) * (1 - at)).toFixed(4)})`)
    // Steps crowd toward the edge, where the light falls off fastest.
    const depth = 1 - at
    surface.addColorStop(Math.sqrt(1 - depth * depth), color(1 - darkening * at))
  }
  ctx.beginPath()
  ctx.arc(x, y, radius * GLOW_RADIUS, 0, 2 * Math.PI)
  ctx.fillStyle = glow
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fillStyle = surface
  ctx.fill()
}

export function starPreview(host: HTMLElement) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 480 })
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  const middle = height / 2
  const sky = Object.assign(document.createElement('canvas'), { width, height })
  const background = sky.getContext('2d')!
  background.fillStyle = '#060910'
  background.fillRect(0, 0, width, height)
  const random = seededRandom(17)
  for (let i = 0; i < width * height / 2300; i++) {
    const x = random() * width, y = random() * height
    background.fillStyle = `rgba(200,218,255,${0.08 + random() * 0.4})`
    background.beginPath()
    background.arc(x, y, 0.4 + random() ** 4 * 1.25, 0, 2 * Math.PI)
    background.fill()
  }
  const fade = ctx.createLinearGradient(0, 0, 0, height)
  fade.addColorStop(0, '#060910')
  fade.addColorStop(0.14, '#06091000')
  fade.addColorStop(0.86, '#06091000')
  fade.addColorStop(1, '#060910')

  return (star: Disk, other?: Disk) => {
    ctx.drawImage(sky, 0, 0)
    const scale = (other ? 149 : 159) / Math.max(star.radius, other?.radius ?? 0)
    drawStar(ctx, other ? width / 4 : width / 2, middle, scale * star.radius, star.temperature)
    if (other) drawStar(ctx, width * 3 / 4, middle, scale * other.radius, other.temperature)
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, width, height)
  }
}
