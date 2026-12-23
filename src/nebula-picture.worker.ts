/** A picture of slices, `width` by `height` pixels each, of which those from `first` up to `last` are needed. */
export interface PictureToCut { id: number; picture: Blob; width: number; height: number; first: number; last: number }
/** Its rows of slices from the one that holds `first`, with `across` slices each. */
export type CutPicture = { id: number; across: number; rows: ImageBitmap[] } | { id: number; error: string }

// Brightnesses are data, so no color profile may change them.
const EXACT: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }

// Decodes and cuts pictures. Safari would hold up the page for 20 ms and more.
self.onmessage = async ({ data: { id, picture, width, height, first, last } }: MessageEvent<PictureToCut>) => {
  try {
    const whole = await createImageBitmap(picture, EXACT)
    const across = whole.width / width, from = Math.floor(first / across)
    const rows = await Promise.all(Array.from({ length: Math.ceil(last / across) - from }, (_, row) => createImageBitmap(whole, 0, (from + row) * height, whole.width, height, EXACT)))
    self.postMessage({ id, across, rows } satisfies CutPicture, { transfer: rows })
    whole.close()
  } catch (error) {
    self.postMessage({ id, error: String(error) } satisfies CutPicture)
  }
}
