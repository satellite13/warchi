export function applyPanelDrag(
  origin: { x: number; y: number },
  delta: { x: number; y: number }
): { x: number; y: number } {
  return { x: origin.x + delta.x, y: origin.y + delta.y }
}
