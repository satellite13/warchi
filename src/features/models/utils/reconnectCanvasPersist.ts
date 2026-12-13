/**
 * Finish a reconnect gesture with one renderer snapshot.
 * Follow-up label/port detects clone props that still hold the previous port
 * and must not run after this persist.
 */
export function persistReconnectGesture(actions: {
  remakeEndpoint: () => void
  persistAtomic: () => void
  detectLabelChanges?: () => void
  detectEdgePortChanges?: () => void
}): void {
  actions.remakeEndpoint()
  actions.persistAtomic()
}
