import { drawArmMap } from './arm-map'

const texels = drawArmMap()
self.postMessage(texels, { transfer: [texels.buffer] })
