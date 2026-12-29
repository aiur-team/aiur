import { axisView } from './build-axis.ts'
import { layout } from './build-layout.ts'
import type { RunReads } from './build-readings.ts'

/** Add the lane-based Timeline to one or more authorized Build mounts. State expires with each mount. */
export function buildTimeline(runs?: RunReads) {
  return axisView(({ board,root },{ span,minimized }) =>
    layout(board,root.clientWidth,root.clientHeight,span,minimized),runs)
}
