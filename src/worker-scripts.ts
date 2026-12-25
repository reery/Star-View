import armMapUrl from './arm-map.worker.ts?worker&url'
import cloudCellsUrl from './cloud-cells.worker.ts?worker&url'
import nebulaPictureUrl from './nebula-picture.worker.ts?worker&url'
import panoramaUrl from './panorama.worker.ts?worker&url'

const urls = { arms: armMapUrl, clouds: cloudCellsUrl, nebulae: nebulaPictureUrl, panorama: panoramaUrl }

// The security policy (worker/security-headers.ts) lets only this named policy start workers, and it knows just these files.
const { trustedTypes } = globalThis as { trustedTypes?: { createPolicy(name: string, rules: { createScriptURL(key: string): string }): { createScriptURL(key: string): unknown } } }
const policy = trustedTypes?.createPolicy('star-view-worker', { createScriptURL: (key) => urls[key as keyof typeof urls] })

export const startWorker = (key: keyof typeof urls) => new Worker((policy?.createScriptURL(key) ?? urls[key]) as string, { type: 'module' })
