import { AdditiveBlending, CanvasTexture, CustomBlending, Color, LessDepth, NoBlending, OneFactor, OneMinusSrcAlphaFactor, PointsMaterial, ShaderChunk, SRGBColorSpace, Vector4, type Texture } from 'three'
import {
  STAR_CORE_FULL_STRENGTH_DISTANCE_PC, STAR_CORE_MIN_DIAMETER_PX, STAR_CORE_MIN_VIEW_SCALE,
  STAR_CORE_VIEW_DISTANCE_FALLOFF_POWER,
  STAR_HALO_FULL_STRENGTH_DISTANCE_PC, STAR_HALO_MIN_OPACITY_SCALE, STAR_HALO_MIN_VIEW_SCALE, STAR_REMNANT_MIN_DIAMETER_PX,
  starCoreShape,
} from './viewer-primitives'
import type { Star } from './catalog-model'
import { GAS_DEPTH_SCALE, OFFSCREEN_DEPTH_RANGE } from './nebula-layer'

export type StarStyle = 'exaggerated' | 'realistic'
export const STAR_STYLES: readonly StarStyle[] = ['exaggerated', 'realistic']
export type StarBrightness = 'normal' | 'high'
export const STAR_BRIGHTNESSES: readonly StarBrightness[] = ['normal', 'high']
/** Lifted faint stars stay visible on the realistic map once it is zoomed in. */
export type FaintStars = 'natural' | 'lifted'

/** Stars show one magnitude brighter at normal brightness and two at high; pulsar, neutron star and black hole icons are symbols and stay. */
export function displayMagnitude(magnitude: number | null, star: Pick<Star, 'type'>, brightness: StarBrightness): number | null {
  return magnitude !== null && starCoreShape(star) === 0 ? magnitude - (brightness === 'high' ? 2 : 1) : magnitude
}

/** How far overlapping realistic stars cover each other: 1 levels a crowd off at a glow, 0 adds all its light. */
export function starCrowdCoverage(brightness: StarBrightness): number {
  return brightness === 'high' ? 0.3 : 1
}

/** The least flux of a selected star, in units of a 0 mag star. */
export const STAR_SELECTED_FLUX = 10 ** 0.8

// Realistic stars are drawn like a photograph: a Moffat point spread function
// (with a faint scattered-light wing and diffraction spikes) scaled by flux,
// then saturated, so bright cores clip to white and only the wings keep color.
// Lengths are in CSS pixels; the peak is the central intensity of a 0 mag star.
const PSF_EXPOSURE = 160
const PSF_CORE_WIDTH = 1
const PSF_CORE_POWER = 2.4
const PSF = {
  coreWidth: PSF_CORE_WIDTH, corePower: PSF_CORE_POWER, wingWidth: 3, wingPower: 1.5, wingWeight: 0.005,
  // A normalized Moffat profile's central value, so the exposure applies to total flux.
  peakPerFlux: PSF_EXPOSURE * (PSF_CORE_POWER - 1) / (Math.PI * PSF_CORE_WIDTH ** 2), minPeak: 0.2,
  // A selected star glows at least like a −2 mag star, slightly brighter than Sirius from Earth, at any zoom.
  selectedFlux: STAR_SELECTED_FLUX,
  // Light beyond −1.5 mag compresses smoothly towards −3 mag, so a companion's glare seen
  // from its neighbor (Rigel A from Rigel Ba is about −22 mag) stays a star, not a clipped disc.
  brightFlux: 10 ** 0.6, brightRangeMagnitudes: 1.5,
  // Once stars fade into the Galaxy model, none outshines Sirius from Earth (V −1.46, display −2.46) in any band,
  // so the near infrared's −4 mag giants do not flare over the Galaxy; the cap is in full a quarter into the fade.
  farFlux: 10 ** 0.984, farCapRate: 4,
  // Lifted faint stars: magnitudes fainter than 4 compress to a fifth of their distance from it (11 mag shows as 5.4).
  faintKneeFlux: 10 ** -1.6, faintSqueeze: 0.2,
  // Zoomed out from a base inside a cluster, its rated light keeps a quarter of its magnitudes above 1 mag, so the
  // cluster, dazzling from inside, does not pile up into a white blob.
  heldKneeFlux: 10 ** -0.4, heldSqueeze: 0.25,
  // Overlapping stars converge to 1 / crowdOpacity of full brightness, a glow rather than white.
  crowdOpacity: 1.35,
  spikeWeight: 0.0009, spikeWidth: 0.45, spikeLength: 7, cutoff: 0.004, maxRadius: 64,
}
/** Bright stars within this distance of the visibility base can crowd it. */
const CLUSTER_RADIUS_PC = 10
/** A star's part in a crowd is bounded, so a single dazzling companion is none. */
const CLUSTER_STAR_FLUX = 10 ** 1.2

/** What a star, by its flux at the visibility base, adds to the crowd around it. */
export function starClusterLight(flux: number, baseDistancePc: number): number {
  return baseDistancePc > 0 && baseDistancePc <= CLUSTER_RADIUS_PC ? Math.min(flux, CLUSTER_STAR_FLUX) : 0
}

/** How much of a crowd that light makes: 0 around the Sun with its bright neighbors, 1 inside the Hyades or Pleiades. */
export function starClusterCrowd(light: number): number {
  const progress = Math.min(1, Math.max(0, (light - 100) / 100))
  return progress * progress * (3 - 2 * progress)
}

/** Sprite radius in CSS pixels for uncapped stars, whose scattered light reaches much further. */
export const STAR_GLARE_MAX_RADIUS_PX = 320
/** The eye stays dark-adapted up to a −4 mag star (display magnitude), about Venus at its brightest. */
export const STAR_ADAPTATION_FLUX = 10 ** 1.6

/**
 * Exposure for uncapped stars, given the flux of the brightest star in view: beyond the adaptation
 * threshold the eye adapts with the square root of the light, so that star still brightens while fainter ones fade.
 */
export function starEyeExposure(brightestFlux: number): number {
  return brightestFlux > STAR_ADAPTATION_FLUX ? Math.sqrt(STAR_ADAPTATION_FLUX / brightestFlux) : 1
}
/** The illustrative halo's round glow, without the diffraction spikes drawn over it for stars. */
export function haloGlowCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, '#ffffffff')
  gradient.addColorStop(0.08, '#ffffffff')
  gradient.addColorStop(0.20, '#ffffffc7')
  gradient.addColorStop(0.40, '#ffffff69')
  gradient.addColorStop(0.68, '#ffffff26')
  gradient.addColorStop(1, '#ffffff00')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  return canvas
}
const glsl = (value: number) => Number.isInteger(value) ? `${value}.0` : String(value)
// The sprite textures are white, so only their alpha is sampled: Safari's color-managed upload
// garbles the color of nearly transparent texels into colored speckles.
export const alphaOnlyMap = ShaderChunk.map_particle_fragment.replace('diffuseColor *= texture2D( map, uv );', 'diffuseColor.a *= texture2D( map, uv ).a;')
// Realistic stars replace the whole color with their PSF, so only illustrative cores sample the dot texture.
const illustrativeOnlyMap = alphaOnlyMap.replace('diffuseColor.a *=', 'if (vPsfRadius <= 0.0) diffuseColor.a *=')
// The wing's falloff, with the default power taken without pow.
const wingFalloff = PSF.wingPower === 1.5 ? 'inversesqrt(wingBase) / wingBase' : `pow(wingBase, -${glsl(PSF.wingPower)})`

// While a light front is shown, stars it has reached turn orange and the others blue; w is its radius, 0 without one.
const LIGHT_REACHED = new Color('#ff9a3c'), LIGHT_WAITING = new Color('#5f8fe0')
const lightFrontTint = `if (lightFront.w > 0.0) vColor.rgb = mix(vColor.rgb, distance(position, lightFront.xyz) <= lightFront.w
        ? vec3(${LIGHT_REACHED.toArray().join(', ')}) : vec3(${LIGHT_WAITING.toArray().join(', ')}), 0.85);`

// Shared by the map and distance card: identical textures, colors and shaders.
export function createStarAppearance(starViewDistance: { value: number }, selectionEnabled = false) {
  const selectionAttribute = selectionEnabled ? 'attribute float selectionEmphasis;' : ''
  const selection = selectionEnabled ? 'selectionEmphasis' : '0.0'
  // The map rates each star's flux from the visibility base, this many parsecs away (0 when not rated from a distance).
  const ratedDistanceAttribute = selectionEnabled ? 'attribute float ratedDistance;' : ''
  const ratedDistance = selectionEnabled ? 'ratedDistance' : '0.0'
  // Only the map switches to realistic stars; the distance card keeps the defaults.
  // A magnifying view gathers light like an aperture: zoom² more flux per star, while the sky's surface brightness stays.
  // Uncapped, very bright stars keep their full flux; the exposure then stands in for the eye adapting to them.
  const gasMap = { value: null as Texture | null }
  const laneMap = { value: null as Texture | null }
  const gasEnabled = { value: false }
  const realism = {
    starRealism: { value: 0 }, starCrowdCoverage: { value: 1 }, starPixelRatio: { value: 1 }, starZoomGain: { value: 1 }, starFaintLift: { value: 0 },
    // 1 when the visibility base sits in a cluster of bright stars, whose held light then dims as the map zooms out.
    starClusterCrowd: { value: 0 },
    starBrightCap: { value: 1 }, starExposure: { value: 1 }, starMaxRadius: { value: PSF.maxRadius },
    // Far beyond the Galaxy every star but the selected one shrinks and dims away into the Galaxy model.
    starFade: { value: 1 },
  }
  // A new Vector4 has w = 1, which would show a front.
  const lightFront = { value: new Vector4(0, 0, 0, 0) }
  // Magnitude already includes the source's distance. Only zooming out of the
  // map adds display restraint; point depth must not attenuate the light again.
  const textureCanvas = document.createElement('canvas')
  textureCanvas.width = textureCanvas.height = 64
  const context = textureCanvas.getContext('2d')!
  const coreGradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
  coreGradient.addColorStop(0, '#ffffffff')
  coreGradient.addColorStop(0.30, '#ffffffff')
  coreGradient.addColorStop(0.52, '#fffffff2')
  coreGradient.addColorStop(0.72, '#ffffff66')
  coreGradient.addColorStop(0.90, '#ffffff00')
  context.fillStyle = coreGradient
  context.fillRect(0, 0, 64, 64)
  const dotTexture = new CanvasTexture(textureCanvas)
  dotTexture.colorSpace = SRGBColorSpace
  const starMaterial = new PointsMaterial({
    size: 1, sizeAttenuation: false, map: dotTexture,
    vertexColors: true, alphaTest: 0.2, depthTest: true, depthWrite: true, toneMapped: false,
    transparent: true, blending: NoBlending,
  })
  starMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.starViewDistance = starViewDistance
    Object.assign(shader.uniforms, realism, { lightFront })
    const psfVaryings = 'uniform float starRealism;\nuniform float starCrowdCoverage;\nuniform float starPixelRatio;\nuniform float starZoomGain;\nuniform float starFaintLift;\nuniform float starClusterCrowd;\nuniform float starBrightCap;\nuniform float starExposure;\nuniform float starMaxRadius;\nuniform float starFade;\nvarying float vPsfPeak;\nvarying float vPsfSpike;\nvarying float vPsfRadius;\nvarying float vGlareClipped;'
    shader.vertexShader = `${selectionAttribute}\n${ratedDistanceAttribute}\n${psfVaryings}\nuniform float starViewDistance;\nuniform vec4 lightFront;\nattribute float starFlux;\nattribute float coreDiameter;\nattribute float coreEmphasis;\nattribute float coreWhiteStrength;\nattribute float coreShape;\nvarying float vCoreDiameter;\nvarying float vCoreEmphasis;\nvarying float vCoreWhiteStrength;\nvarying float vCoreShape;\n${shader.vertexShader}`
      .replaceAll('gl_PointSize = size;', `float coreOverviewRatio = pow(min(1.0, ${glsl(STAR_CORE_FULL_STRENGTH_DISTANCE_PC)} / max(starViewDistance, ${glsl(STAR_CORE_FULL_STRENGTH_DISTANCE_PC)})), ${glsl(STAR_CORE_VIEW_DISTANCE_FALLOFF_POWER)});
      float coreViewScale = max(${glsl(STAR_CORE_MIN_VIEW_SCALE)}, sqrt(coreOverviewRatio));
      float displayDiameter = max(max(coreDiameter * coreViewScale, 10.0 * ${selection}), coreShape > 0.5 ? ${glsl(STAR_REMNANT_MIN_DIAMETER_PX)} : 0.0);
      float lodFade = max(starFade, ${selection});
      gl_PointSize = size * max(${glsl(STAR_CORE_MIN_DIAMETER_PX)}, displayDiameter) * lodFade;
      // Points never draw below a pixel, so fading stars also thin out, each at its own fixed threshold.
      if (fract(float(gl_VertexID) * 0.618034) >= lodFade) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vCoreDiameter = displayDiameter;
      vCoreEmphasis = coreEmphasis;
      // Planets have no place of their own on the map.
      if (coreShape > -0.5) { ${lightFrontTint} }
      vCoreWhiteStrength = coreWhiteStrength * (lightFront.w > 0.0 ? 0.3 : 1.0);
      vCoreShape = coreShape;
      vPsfRadius = 0.0;
      if (starRealism > 0.5 && coreShape < 0.5) {
        // Light as at the camera: a star brightens as the camera comes closer to it than the visibility base, every frame.
        float distanceGain = ${ratedDistance} / max(length(mvPosition.xyz), 1e-12);
        distanceGain *= distanceGain;
        float litFlux = starFlux * max(1.0, distanceGain);
        // Zooming the map out dims stars the way the illustrative cores shrink, but never more than the distance itself
        // would, so stars about as far from the camera as from the base keep their brightness at any zoom.
        float heldFlux = ${ratedDistance} > 0.0 && litFlux > ${glsl(PSF.heldKneeFlux)}
          ? ${glsl(PSF.heldKneeFlux)} * pow(litFlux / ${glsl(PSF.heldKneeFlux)}, mix(1.0, ${glsl(PSF.heldSqueeze)}, starClusterCrowd)) : litFlux;
        // Nor does it hold more than Sirius from Earth: beyond that, a hot neighbor fades with its distance from the camera.
        if (${ratedDistance} > 0.0) heldFlux = min(heldFlux, ${glsl(PSF.farFlux)});
        float farCap = min(1.0, ${glsl(PSF.farCapRate)} * (1.0 - starFade));
        float psfFlux = max(heldFlux * coreViewScale * coreViewScale, litFlux * min(1.0, distanceGain))
          * pow(min(1.0, ${glsl(PSF.farFlux)} / max(litFlux, 1e-30)), farCap) * starZoomGain * starExposure;
        // A partial cap, while approaching a star, eases between both in magnitudes.
        if (starBrightCap > 0.0 && psfFlux > ${glsl(PSF.brightFlux)}) {
          float excessMagnitudes = 1.0857362 * log(psfFlux / ${glsl(PSF.brightFlux)});
          float cappedFlux = ${glsl(PSF.brightFlux)} * pow(10.0, 0.4 * ${glsl(PSF.brightRangeMagnitudes)} * (1.0 - exp(-excessMagnitudes / ${glsl(PSF.brightRangeMagnitudes)})));
          psfFlux *= pow(cappedFlux / psfFlux, starBrightCap);
        }
        // The lift fades in as the map zooms in, so the overview keeps natural brightness; faint stars keep their order.
        if (starFaintLift > 0.5 && psfFlux < ${glsl(PSF.faintKneeFlux)}) {
          psfFlux = ${glsl(PSF.faintKneeFlux)} * pow(psfFlux / ${glsl(PSF.faintKneeFlux)}, mix(1.0, ${glsl(PSF.faintSqueeze)}, coreOverviewRatio));
        }
        psfFlux = max(psfFlux, ${glsl(PSF.selectedFlux)} * ${selection});
        // The faintest stars fade too while the eye adapts to a bright one.
        vPsfPeak = max(psfFlux * ${glsl(PSF.peakPerFlux)}, ${glsl(PSF.minPeak)} * starExposure) * lodFade;
        // A negative shape marks a planet, whose disc scatters no diffraction spikes.
        vPsfSpike = coreShape < -0.5 ? 0.0 : vPsfPeak * ${glsl(PSF.spikeWeight)};
        // Extent where each term falls below the cutoff, so the sprite holds all visible light.
        float coreReach = ${glsl(PSF.coreWidth)} * sqrt(max(pow(vPsfPeak / ${glsl(PSF.cutoff)}, ${glsl(1 / PSF.corePower)}) - 1.0, 0.0));
        float wingReach = ${glsl(PSF.wingWidth)} * sqrt(max(pow(vPsfPeak * ${glsl(PSF.wingWeight)} / ${glsl(PSF.cutoff)}, ${glsl(1 / PSF.wingPower)}) - 1.0, 0.0));
        float spikeReach = ${glsl(PSF.spikeLength)} * max(sqrt(vPsfSpike / ${glsl(PSF.cutoff)}) - 1.0, 0.0);
        float reach = max(max(coreReach, wingReach), spikeReach) + 1.0;
        // Uncapped glare that outgrows the sprite fades across all of it, so it ends without a rim.
        vGlareClipped = starBrightCap < 1.0 && reach > starMaxRadius ? 1.0 : 0.0;
        vPsfRadius = clamp(reach, 1.5, starMaxRadius);
        gl_PointSize = 2.0 * starPixelRatio * vPsfRadius;
      }`)
    shader.fragmentShader = `${psfVaryings}\nvarying float vCoreDiameter;\nvarying float vCoreEmphasis;\nvarying float vCoreWhiteStrength;\nvarying float vCoreShape;\n${shader.fragmentShader}`.replaceAll('#include <map_particle_fragment>', illustrativeOnlyMap).replaceAll(
      '#include <color_fragment>',
      `#include <color_fragment>
      if (vPsfRadius > 0.0) {
        // Radius within the sprite, 1 at its edge, where the fade below has already reached zero.
        vec2 spriteOffset = (gl_PointCoord - vec2(0.5)) * 2.0;
        float spriteRadius = length(spriteOffset);
        if (spriteRadius >= 1.0) discard;
        vec2 offset = spriteOffset * vPsfRadius;
        float distanceSquared = dot(offset, offset);
        float wingBase = 1.0 + distanceSquared / ${glsl(PSF.wingWidth ** 2)};
        float light = vPsfPeak * (pow(1.0 + distanceSquared / ${glsl(PSF.coreWidth ** 2)}, -${glsl(PSF.corePower)})
          + ${glsl(PSF.wingWeight)} * ${wingFalloff});
        vec2 diagonal = vec2(offset.x + offset.y, offset.x - offset.y) * 0.70710678;
        vec2 spikeBase = 1.0 + abs(diagonal) / ${glsl(PSF.spikeLength)};
        vec2 spikeFalloff = 1.0 / (spikeBase * spikeBase);
        light += vPsfSpike * (exp(-diagonal.y * diagonal.y / ${glsl(PSF.spikeWidth ** 2)}) * spikeFalloff.x
          + exp(-diagonal.x * diagonal.x / ${glsl(PSF.spikeWidth ** 2)}) * spikeFalloff.y);
        float fadeStart = 0.6 * (1.0 - vGlareClipped);
        float edge = clamp((spriteRadius - fadeStart) / (1.0 - fadeStart), 0.0, 1.0);
        float fade = 1.0 - edge * edge;
        light *= vGlareClipped > 0.5 ? fade * fade * fade : fade;
        // The PSF shapes the light itself, so only the star's color counts, not the dot texture's alpha.
        vec3 starLight = vec3(1.0) - exp(-light * vColor.rgb);
        // Opacity follows the displayed (sRGB) brightness: alone on dark sky a star looks the same,
        // while a crowd seen from far away levels off at a bounded glow instead of clipping to white.
        float shown = pow(max(max(starLight.r, starLight.g), starLight.b), 1.0 / 2.2);
        diffuseColor = vec4(starLight, min(1.0, shown * ${glsl(PSF.crowdOpacity)}) * starCrowdCoverage);
      } else {
      float coreRadius = length(gl_PointCoord - vec2(0.5)) * 2.0;
      float compactCore = 1.0 - smoothstep(3.0, 4.0, vCoreDiameter);
      float compactEmphasis = compactCore * vCoreEmphasis;
      float hotCenterInner = mix(vCoreDiameter > 3.0 ? 0.28 : 0.06, 0.20, compactEmphasis);
      float hotCenterOuter = mix(vCoreDiameter > 3.0 ? 0.74 : 0.42, 0.68, compactEmphasis);
      float hotCenter = 1.0 - smoothstep(hotCenterInner, hotCenterOuter, coreRadius);
      float whiteStrength = mix(vCoreWhiteStrength, 1.0, 0.55 * vCoreEmphasis);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), hotCenter * whiteStrength);
      if (vCoreShape > 0.5) {
        vec2 corePoint = abs(gl_PointCoord - vec2(0.5)) * 2.0;
        diffuseColor.a = vCoreShape < 1.5 ? step(min(corePoint.x, corePoint.y), 0.24) * step(max(corePoint.x, corePoint.y), 0.95)
          : vCoreShape < 2.5 ? step(corePoint.x + corePoint.y, 0.95)
          : step(0.52, coreRadius) * step(coreRadius, 0.95);
      }
      }`,
    )
    if (selectionEnabled) {
      // The PSF's transparent wings cannot write depth. Compare each surviving
      // fragment against the resolved gas in the same camera-space units.
      Object.assign(shader.uniforms, { gasMap, laneMap, gasEnabled })
      shader.fragmentShader = `uniform sampler2D gasMap;
        uniform sampler2D laneMap;
        uniform bool gasEnabled;
        ${shader.fragmentShader}`.replaceAll('#include <premultiplied_alpha_fragment>', `
          #include <premultiplied_alpha_fragment>
          if (gasEnabled) {
            ivec2 size = textureSize(gasMap, 0);
            float depth = texelFetch(gasMap, ivec2(gl_FragCoord.xy * .5), 0).a;
            if (depth < 1. && depth * ${OFFSCREEN_DEPTH_RANGE}.0 < 1. / gl_FragCoord.w) {
              vec2 gasUv = gl_FragCoord.xy * .5 / vec2(size);
              vec3 gas = texture2D(gasMap, gasUv).rgb;
              // Glowing gas is nearly transparent, and about half of the dust lies behind a star inside the nebula.
              gl_FragColor *= pow(1. - max(gas.r, max(gas.g, gas.b)), ${GAS_DEPTH_SCALE}.0 * .25) * sqrt(texture2D(laneMap, gasUv).a);
            }
          }
        `)
    }
  }
  const haloCanvas = haloGlowCanvas()
  const haloContext = haloCanvas.getContext('2d')!
  haloContext.globalCompositeOperation = 'lighter'
  const drawSpike = (angle: number, length: number, width: number, alpha: string) => {
    haloContext.save()
    haloContext.translate(64, 64)
    haloContext.rotate(angle)
    const spikeGradient = haloContext.createLinearGradient(-length, 0, length, 0)
    spikeGradient.addColorStop(0, '#ffffff00')
    spikeGradient.addColorStop(0.32, '#ffffff12')
    spikeGradient.addColorStop(0.5, alpha)
    spikeGradient.addColorStop(0.68, '#ffffff12')
    spikeGradient.addColorStop(1, '#ffffff00')
    haloContext.fillStyle = spikeGradient
    haloContext.beginPath()
    haloContext.moveTo(-length, 0)
    haloContext.lineTo(0, -width)
    haloContext.lineTo(length, 0)
    haloContext.lineTo(0, width)
    haloContext.fill()
    haloContext.restore()
  }
  drawSpike(Math.PI / 4, 60, 1.7, '#ffffffa8')
  drawSpike(-Math.PI / 4, 56, 1.55, '#ffffff90')
  drawSpike(0, 40, 0.8, '#ffffff44')
  drawSpike(Math.PI / 2, 44, 0.9, '#ffffff50')
  const haloTexture = new CanvasTexture(haloCanvas)
  haloTexture.colorSpace = SRGBColorSpace
  const haloMaterial = new PointsMaterial({
    size: 1, sizeAttenuation: false, map: haloTexture, vertexColors: true,
    blending: AdditiveBlending, transparent: true, depthTest: true, depthFunc: LessDepth, depthWrite: false, toneMapped: false,
  })
  haloMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.starViewDistance = starViewDistance
    shader.uniforms.starFade = realism.starFade
    shader.uniforms.lightFront = lightFront
    shader.vertexShader = `${selectionAttribute}\nuniform float starViewDistance;\nuniform float starFade;\nuniform vec4 lightFront;\nattribute float haloDiameter;\nattribute float haloOpacity;\nvarying float vHaloOpacity;\n${shader.vertexShader}`
      .replaceAll('gl_PointSize = size;', `float overviewRatio = min(1.0, ${glsl(STAR_HALO_FULL_STRENGTH_DISTANCE_PC)} / max(starViewDistance, ${glsl(STAR_HALO_FULL_STRENGTH_DISTANCE_PC)}));
      float haloViewScale = max(${glsl(STAR_HALO_MIN_VIEW_SCALE)}, sqrt(sqrt(overviewRatio)));
      float haloViewOpacityScale = max(${glsl(STAR_HALO_MIN_OPACITY_SCALE)}, sqrt(overviewRatio));
      gl_PointSize = size * max(haloDiameter * haloViewScale, 68.0 * ${selection});
      vHaloOpacity = max(haloOpacity * haloViewOpacityScale * starFade, 0.75 * ${selection});
      ${lightFrontTint}`)
    shader.fragmentShader = `varying float vHaloOpacity;\n${shader.fragmentShader}`
      .replaceAll('#include <map_particle_fragment>', `${alphaOnlyMap}\ndiffuseColor.a *= vHaloOpacity;`)
  }
  // Realistic stars composite their premultiplied light over what is behind them; their large,
  // mostly dark sprites must neither hide fainter stars through depth nor be cut by the alpha test.
  starMaterial.blendSrc = OneFactor
  starMaterial.blendDst = OneMinusSrcAlphaFactor
  const setStyle = (style: StarStyle) => {
    const realistic = style === 'realistic'
    realism.starRealism.value = realistic ? 1 : 0
    starMaterial.blending = realistic ? CustomBlending : NoBlending
    starMaterial.depthWrite = !realistic
    starMaterial.alphaTest = realistic ? 0.002 : 0.2
  }
  const setResolvedGas = (textures: readonly Texture[] | null) => {
    gasMap.value = textures?.[0] ?? null
    laneMap.value = textures?.[2] ?? null
    gasEnabled.value = !!textures
  }
  return { dotTexture, haloTexture, starMaterial, haloMaterial, setResolvedGas, setStyle, pixelRatio: realism.starPixelRatio, crowdCoverage: realism.starCrowdCoverage, zoomGain: realism.starZoomGain, faintLift: realism.starFaintLift, clusterCrowd: realism.starClusterCrowd, brightCap: realism.starBrightCap, exposure: realism.starExposure, maxRadius: realism.starMaxRadius, fade: realism.starFade, lightFront: lightFront.value }
}
