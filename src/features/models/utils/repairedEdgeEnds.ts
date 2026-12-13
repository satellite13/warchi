import type { RenderedEdgeEndpoint } from './diagramCanvasSync'

export type RepairedEdgeEnds = {
  sourceInstanceId: string
  targetInstanceId: string
}

/**
 * The repair hold forces snapshot ends so a stale renderer cannot undo realign.
 * The held end is a bare shape, with no port and no contour. Any other live end
 * — another shape, a port, a contour, or a junction — means the user moved the line.
 */
export function repairedEndsForSnapshot(
  repaired: RepairedEdgeEnds | undefined,
  liveFrom: RenderedEdgeEndpoint | undefined,
  liveTo: RenderedEdgeEndpoint | undefined
): RepairedEdgeEnds | undefined {
  if (!repaired) return undefined
  if (!endStillHeld(liveFrom, repaired.sourceInstanceId)) return undefined
  if (!endStillHeld(liveTo, repaired.targetInstanceId)) return undefined
  return repaired
}

function endStillHeld(live: RenderedEdgeEndpoint | undefined, instanceId: string): boolean {
  const nodeId = live?.nodeId
  if (!nodeId) return true
  if (nodeId !== `instance-${instanceId}`) return false
  if (live?.portId) return false
  if (live?.outlineParam !== undefined) return false
  return true
}
