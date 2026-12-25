import { fillClouds, type CloudToFill } from './cloud-cells'

self.onmessage = ({ data }: MessageEvent<CloudToFill[]>) => {
  const filled = fillClouds(data)
  self.postMessage(filled, { transfer: [filled.cells.buffer] })
}
