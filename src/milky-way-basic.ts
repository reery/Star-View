import type { StarColorMode } from './astronomy'
import { puffBuffer, type MilkyWayModel } from './galaxy-layer'
import { ARMS, armRadius, galactocentricToWorld, R0_PC, SUN_HEIGHT_PC } from './milky-way-arms'
import { createPuffLayer, gaussian, puffSource, seededRandom, type PuffInstances } from './nebula-layer'

const DEG = Math.PI / 180

const ARM_PUFFS = 8000
const KNOT_PUFFS = 180
const DISK_PUFFS = 3000
const BULGE_PUFFS = 560
const BAR_PUFFS = 220
const ARM_DUST_PUFFS = 1500
const DISK_DUST_PUFFS = 900
// Fraction of red, green and blue light each dust puff absorbs: reddening dims blue most.
const DUST_ABSORPTION = '#a0b4cc'
// The long bar's near end points into the first quadrant (Wegg et al. 2015).
const BAR_ANGLE = 27

interface GalaxyPuffs { emission: PuffInstances; dust: PuffInstances }

export function generateGalaxyPuffs(): GalaxyPuffs {
  const random = seededRandom(0x6a1a)
  // Noise features about 1.5 kpc across.
  const emission = puffBuffer(ARM_PUFFS + KNOT_PUFFS + DISK_PUFFS + BULGE_PUFFS + BAR_PUFFS, 1 / 1500)
  const dust = puffBuffer(ARM_DUST_PUFFS + DISK_DUST_PUFFS, 1 / 1500)
  const lengths = ARMS.map((arm) => {
    let length = 0
    for (let beta = arm.drawn[0]; beta < arm.drawn[1]; beta++) length += armRadius(arm, beta + 0.5) * DEG
    return length
  })
  const maxRadii = ARMS.map((arm) => Math.max(armRadius(arm, arm.drawn[0]), armRadius(arm, arm.drawn[1]), arm.radius))
  const totalLength = lengths.reduce((sum, length) => sum + length, 0)
  // Uniform along all arms' length, so faint arms stay as smooth as bright ones.
  const armPoint = () => {
    let pick = random() * totalLength
    let index = 0
    while (pick > lengths[index]! && index < ARMS.length - 1) pick -= lengths[index++]!
    const arm = ARMS[index]!
    for (;;) {
      const beta = arm.drawn[0] + random() * (arm.drawn[1] - arm.drawn[0])
      const radius = armRadius(arm, beta)
      if (random() * maxRadii[index]! > radius) continue
      // Brightness tapers over the last 25° of each end.
      const taper = Math.min(1, (beta - arm.drawn[0]) / 25, (arm.drawn[1] - beta) / 25)
      // Arm width grows outward (Reid et al. 2019: 336 pc at the Sun, +36 pc per kpc).
      const width = Math.max(200, 336 + 36 * (radius - R0_PC / 1000))
      return { beta, radius: radius * 1000, width, weight: arm.strength * taper * taper * (3 - 2 * taper) }
    }
  }
  // Exponential disk: brighter inward, scale length 3.2 kpc.
  const surface = (radiusPc: number) => Math.exp((R0_PC - radiusPc) / 3200)

  for (let i = 0; i < ARM_PUFFS; i++) {
    const { beta, radius, width, weight } = armPoint()
    const r = radius + gaussian(random) * width
    const height = gaussian(random) * (110 + 12 * Math.max(0, r / 1000 - 8))
    emission.add(galactocentricToWorld(r, beta, height), 220 + 120 * random(),
      0.06 * weight * Math.min(3, surface(r)) * (0.4 + 0.6 * random()), '#d4dfff', '#9fb8ff')
  }
  // Star-forming knots: bright bluish clusters, H-alpha pink when exaggerated.
  for (let i = 0; i < KNOT_PUFFS; i++) {
    const { beta, radius, width, weight } = armPoint()
    const r = radius + gaussian(random) * width * 0.4
    emission.add(galactocentricToWorld(r, beta, gaussian(random) * 50), 70 + 60 * random(),
      0.1 * weight * Math.min(2, surface(r)) * (0.5 + 0.5 * random()), '#e6edff', '#ff7aa2')
  }
  // Old disk starlight: evenly spread puffs whose brightness follows the
  // exponential profile, so faint outskirts stay smooth instead of sparse.
  for (let i = 0; i < DISK_PUFFS; i++) {
    const r = 16_000 * Math.sqrt(random())
    emission.add(galactocentricToWorld(r, random() * 360, gaussian(random) * 300), 650 + 250 * random(),
      0.028 * Math.min(5, surface(r)) * (0.8 + 0.2 * random()), '#fff0dc', '#ffe2b8')
  }
  // Boxy bulge and the thinner long bar, both along the bar axis.
  const barPoint = (along: number, across: number, height: number) => {
    const angle = BAR_ANGLE * DEG
    const x = R0_PC - along * Math.cos(angle) - across * Math.sin(angle)
    const y = along * Math.sin(angle) - across * Math.cos(angle)
    return [x, height - SUN_HEIGHT_PC, -y] as [number, number, number]
  }
  for (let i = 0; i < BULGE_PUFFS; i++) {
    const core = i < BULGE_PUFFS / 4
    const scale = core ? 0.35 : 1
    emission.add(barPoint(gaussian(random) * 1500 * scale, gaussian(random) * 650 * scale, gaussian(random) * 620 * scale),
      core ? 280 : 480 + 200 * random(), (core ? 0.16 : 0.1) * (0.6 + 0.4 * random()),
      core ? '#fff1d6' : '#ffdcae', core ? '#ffe7b0' : '#ffc36b')
  }
  for (let i = 0; i < BAR_PUFFS; i++) {
    const along = (random() * 2 - 1) * 4600
    emission.add(barPoint(along, gaussian(random) * 320, gaussian(random) * 160), 380,
      0.07 * (1 - 0.6 * Math.abs(along) / 4600), '#ffe2b8', '#ffcd85')
  }

  // Dust lanes run along the inner, concave edge of the trailing arms. The arms'
  // inner ends converge around the bar, where little dust is left to block it.
  for (let i = 0; i < ARM_DUST_PUFFS; i++) {
    const { beta, radius, width, weight } = armPoint()
    const r = radius - width * (0.7 - 0.45 * gaussian(random))
    const inner = Math.min(1, Math.max(0, (r - 4000) / 1500))
    dust.add(galactocentricToWorld(r, beta, gaussian(random) * 55), 220 + 120 * random(),
      0.05 * Math.sqrt(weight) * inner * inner * (0.5 + 0.5 * random()), DUST_ABSORPTION, DUST_ABSORPTION)
  }
  // A thin diffuse dust disk barely dims the face-on view, but its column is
  // about thirty times deeper edge-on, where it draws the dark mid-plane lane.
  for (let i = 0; i < DISK_DUST_PUFFS; i++) {
    const r = 3500 + 9500 * Math.sqrt(random())
    dust.add(galactocentricToWorld(r, random() * 360, gaussian(random) * 40), 300 + 150 * random(),
      0.05 * (0.5 + 0.5 * random()), DUST_ABSORPTION, DUST_ABSORPTION)
  }
  return { emission: emission.puffs, dust: dust.puffs }
}

/** The Basic Milky Way: glowing puffs for starlight and absorbing puffs for dust, two instanced draws. */
export function createMilkyWay(mode: StarColorMode): MilkyWayModel {
  const { emission, dust } = generateGalaxyPuffs()
  return {
    layers: [
      createPuffLayer([puffSource(emission)], mode, { maxScreenFraction: 0.25 }),
      createPuffLayer([puffSource(dust)], mode, { absorb: true, maxScreenFraction: 0.25 }),
    ],
  }
}
