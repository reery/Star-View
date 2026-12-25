/** A panorama to decode, at most `widest` pixels wide. */
export interface PanoramaToCut { picture: Blob; widest: number }
/** Its strips from the bottom up. */
export type CutPanorama = { width: number; height: number; strips: ImageBitmap[] } | { error: string }

/** Rows that go to the GPU in one frame. The whole panorama at once would hold up the page for 100 ms and more. */
const STRIP_ROWS = 160

// WebGL ignores UNPACK_FLIP_Y for bitmaps, so orient it here as Three.js would.
self.onmessage = async ({ data: { picture, widest } }: MessageEvent<PanoramaToCut>) => {
  try {
    const options: ImageBitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none' }
    let whole = await createImageBitmap(picture, options)
    if (whole.width > widest) whole = await createImageBitmap(picture, { ...options, resizeWidth: widest, resizeHeight: Math.round(whole.height * widest / whole.width), resizeQuality: 'high' })
    const { width, height } = whole
    const strips = await Promise.all(Array.from({ length: Math.ceil(height / STRIP_ROWS) }, (_, strip) =>
      createImageBitmap(whole, 0, strip * STRIP_ROWS, width, Math.min(STRIP_ROWS, height - strip * STRIP_ROWS), { premultiplyAlpha: 'none' })))
    self.postMessage({ width, height, strips } satisfies CutPanorama, { transfer: strips })
  } catch (error) {
    self.postMessage({ error: String(error) } satisfies CutPanorama)
  }
}
