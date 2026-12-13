import { temperatureToColor } from './astronomy'
import { clamp } from './math'
import { seededRandom } from './nebula-layer'

const SIZE = 660
const RADIUS = 162
const HALO_RADIUS = 2.02

/** Cache surface detail and the soft halo together so slider changes only recolor the map. */
function photosphere(seed: number, rotation: number) {
  const random = seededRandom(seed)
  const field = Float32Array.from({ length: 256 ** 2 }, () => random() * 2 - 1)
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y)
    const a = x - i, b = y - j
    const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b)
    const p = i & 255, q = (i + 1) & 255, r = (j & 255) << 8, s = ((j + 1) & 255) << 8
    return (field[r + p]! * (1 - u) + field[r + q]! * u) * (1 - v)
      + (field[s + p]! * (1 - u) + field[s + q]! * u) * v
  }

  function turbulence(x: number, y: number, octaves: number) {
    let value = 0, weight = 0.54
    for (let i = 0; i < octaves; i++) {
      value += noise(x, y) * weight
      // Rotate each finer layer to break up the noise grid.
      const nextX = 1.72 * x + 1.14 * y
      y = -1.14 * x + 1.72 * y
      x = nextX
      weight *= 0.6
    }
    return value
  }

  const light = new Uint8ClampedArray(SIZE * SIZE)
  for (let i = 0; i < light.length; i++) {
    const x = (i % SIZE - SIZE / 2 + 0.5) / RADIUS
    const y = (Math.floor(i / SIZE) - SIZE / 2 + 0.5) / RADIUS
    const r = Math.sqrt(x * x + y * y)
    if (r > HALO_RADIUS) continue
    const grain = random() - 0.5
    if (r <= 1) {
      const depth = Math.sqrt(1 - r * r)
      const scale = 1.42 / (0.42 + depth)
      const u = x * scale, v = y * scale
      const patches = turbulence(4 * u, 4 * v, 4)
      const filaments = turbulence(15 * u, 15 * v, 4)
      const cells = noise(116 * u + 1.6 * filaments, 116 * v + 2 * patches) * 0.7 + grain * 0.8
      light[i] = 188 + 57 * depth + 6 * patches + 7 * cells + 10 * filaments
    } else {
      const h = r - 1
      const fade = clamp((HALO_RADIUS - r) * 2.5, 0, 1)
      const angle = Math.atan2(y, x) + rotation + 0.15 * h * noise(4 * x, 4 * y)
      const rays = turbulence(13 * angle, h * 2, 5)
      const wisps = noise(150 * angle, h * 3) + 0.43 * noise(320 * angle, h * 7)
      const glow = 115 * Math.exp(-h * 4.5) + 63 * Math.exp(-h * 24) + 16 * Math.exp(-h * 2)
      light[i] = glow * fade * (1 + 0.04 * wisps + 0.09 * rays)
    }
  }

  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.createImageData(SIZE, SIZE)
  const packed = new Uint32Array(pixels.data.buffer)
  const palette = new Uint32Array(256)
  let previous = -1
  return (kelvin: number) => {
    const rgb = temperatureToColor(kelvin).getHex()
    if (rgb === previous) return canvas
    previous = rgb
    // Keep the bright granules near white and saturate the cooler, darker limb.
    const [red, green, blue] = [16, 8, 0].map((shift) => ((rgb >> shift) & 255) / 255) as [number, number, number]
    for (let k = 0; k < 256; k++) {
      const intensity = k / 255
      const power = 3.2 - 2.75 * intensity
      const tone = (channel: number) => Math.round(Math.min(1, intensity * 1.15 * (0.97 * channel + 0.03) ** power) * 255)
      // ImageData holds RGBA bytes, so a little-endian word reads ABGR.
      palette[k] = 0xff000000 | (tone(blue) << 16) | (tone(green) << 8) | tone(red)
    }
    for (let i = 0; i < light.length; i++) packed[i] = palette[light[i]!]!
    ctx.putImageData(pixels, 0, 0)
    return canvas
  }
}

export function starPreview(host: HTMLElement) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 480 })
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  const middle = height / 2
  const built = photosphere(42, -0.25), reference = photosphere(91, 1.55)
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
  ctx.imageSmoothingQuality = 'high'
  const fade = ctx.createLinearGradient(0, 0, 0, height)
  fade.addColorStop(0, '#060910')
  fade.addColorStop(0.14, '#06091000')
  fade.addColorStop(0.86, '#06091000')
  fade.addColorStop(1, '#060910')

  type Disk = { radius: number; temperature: number }
  return (star: Disk, other?: Disk) => {
    ctx.drawImage(sky, 0, 0)
    const scale = (other ? 149 : 159) / Math.max(star.radius, other?.radius ?? 0)
    function disk(body: Disk, x: number, texture: HTMLCanvasElement) {
      const radius = scale * body.radius
      const size = radius * SIZE / RADIUS
      // Hide background stars behind the disk, keeping them visible through the halo.
      ctx.beginPath()
      ctx.arc(x, middle, radius, 0, 2 * Math.PI)
      ctx.fillStyle = 'black'
      ctx.fill()
      ctx.globalCompositeOperation = 'lighter'
      ctx.drawImage(texture, x - size / 2, middle - size / 2, size, size)
      ctx.globalCompositeOperation = 'source-over'
    }
    disk(star, other ? width / 4 : width / 2, built(star.temperature))
    if (other) disk(other, width * 3 / 4, reference(other.temperature))
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, width, height)
  }
}
