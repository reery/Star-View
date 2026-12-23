import { bake, type CloudToFill } from './cloud-cells'

// One reply per cloud, in the order they were asked for.
self.onmessage = ({ data }: MessageEvent<CloudToFill>) => {
  const filled = bake(data)
  self.postMessage(filled, { transfer: [filled.cells.buffer] })
}
