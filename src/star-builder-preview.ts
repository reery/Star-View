import { temperatureToColor } from './astronomy'
import { seededRandom } from './nebula-layer'

const SIZE = 512
const RADIUS = 166

/** A reusable light map. Project the texture onto a sphere so the granules get
 * foreshortened towards the limb. The halo and magnetic loops are illustrative. */
function photosphere(seed: number) {
  const random = seededRandom(seed)
  const field = Float32Array.from({ length: 256 ** 2 }, () => random() - 0.5)
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y)
    const a = x - i, b = y - j
    const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b)
    const p = i & 255, q = (i + 1) & 255, r = (j & 255) << 8, s = ((j + 1) & 255) << 8
    return (field[r + p]! * (1 - u) + field[r + q]! * u) * (1 - v)
      + (field[s + p]! * (1 - u) + field[s + q]! * u) * v
  }

  const light = new Uint8ClampedArray(SIZE * SIZE)
  for (let i = 0; i < light.length; i++) {
    const x = (i % SIZE - SIZE / 2 + 0.5) / RADIUS
    const y = (Math.floor(i / SIZE) - SIZE / 2 + 0.5) / RADIUS
    const r = Math.sqrt(x * x + y * y)
    const grain = random() - 0.5
    if (r <= 1) {
      const depth = Math.sqrt(1 - r * r)
      const scale = 2 / (1 + depth)
      const u = x * scale + 0.075 * noise(11 * x, 11 * y)
      const v = y * scale + 0.075 * noise(11 * y, -11 * x)
      const patches = noise(u * 5, v * 5) + 0.55 * noise(u * 15, v * 15)
      const cells = noise(u * 39, v * 39) + 0.65 * noise(u * 85, v * 85)
      const spots = Math.max(0, -patches - 0.53 + cells * 0.11)
      light[i] = (0.39 + 0.61 * depth) * (211 + 49 * patches + 64 * cells + 35 * grain - 770 * spots)
    } else {
      const h = r - 1
      const angle = Math.atan2(y, x) + h * noise(x * 3, y * 3)
      const rays = noise(angle * 27, h * 5) + noise(angle * 150, h * 12) * 0.6
      light[i] = (82 * Math.exp(-h * 39) + 33 * Math.exp(-h * 8)) * (1 + rays + grain * 0.45)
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
      const power = 3.6 - k / 82
      const tone = (channel: number) => Math.min(255, Math.round(1.27 * k * channel ** power))
      // ImageData holds RGBA bytes, so a little-endian word reads ABGR.
      palette[k] = 0xff000000 | (tone(blue) << 16) | (tone(green) << 8) | tone(red)
    }
    for (let i = 0; i < light.length; i++) packed[i] = palette[light[i]!]!
    ctx.putImageData(pixels, 0, 0)
    const loop = seededRandom(seed)
    ctx.save()
    ctx.translate(SIZE / 2, SIZE / 2)
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = temperatureToColor(kelvin, 'exaggerated').getStyle()
    ctx.globalAlpha = 0.1
    for (let j = 0; j < 12; j++) {
      ctx.rotate(loop() * 6.28)
      const width = 4 + loop() * 16, height = width * (0.6 + loop() * 1.8)
      for (let k = 0; k < 16; k++) {
        ctx.beginPath()
        ctx.moveTo(-width * loop(), -RADIUS + 4)
        ctx.bezierCurveTo(-width, -RADIUS - height * loop(), width, -RADIUS - height, width * loop(), -RADIUS + 4)
        ctx.stroke()
      }
    }
    ctx.restore()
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
  const built = photosphere(42), reference = photosphere(91)
  const sky = Object.assign(document.createElement('canvas'), { width, height })
  const background = sky.getContext('2d')!
  background.fillStyle = '#060910'
  background.fillRect(0, 0, width, height)
  const random = seededRandom(12)
  for (let i = 0; i < 420; i++) {
    background.fillStyle = `rgba(200,218,255,${random() * 0.68})`
    background.beginPath()
    background.arc(random() * width, random() * height, random() ** 3 * 1.5 + 0.3, 0, 2 * Math.PI)
    background.fill()
  }

  type Disk = { radius: number; temperature: number }
  return (star: Disk, other?: Disk) => {
    ctx.drawImage(sky, 0, 0)
    ctx.globalCompositeOperation = 'lighter'
    const scale = (other ? 163 : 188) / Math.max(star.radius, other?.radius ?? 0)
    function disk(body: Disk, x: number, texture: HTMLCanvasElement) {
      const radius = scale * body.radius
      const size = radius * SIZE / RADIUS
      const bloom = ctx.createRadialGradient(x, middle, radius, x, middle, radius * 2.4)
      bloom.addColorStop(0, '#' + temperatureToColor(body.temperature, 'exaggerated').getHexString() + '50')
      bloom.addColorStop(1, 'transparent')
      ctx.fillStyle = bloom
      ctx.fillRect(x - radius * 2.4, middle - radius * 2.4, radius * 4.8, radius * 4.8)
      ctx.drawImage(texture, x - size / 2, middle - size / 2, size, size)
    }
    disk(star, other ? width / 4 : width / 2, built(star.temperature))
    if (other) disk(other, width * 3 / 4, reference(other.temperature))
    ctx.globalCompositeOperation = 'source-over'
  }
}
