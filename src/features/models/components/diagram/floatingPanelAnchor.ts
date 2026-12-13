export function anchorAbove(
  screen: { x: number; y: number },
  gapPx: number
): { x: number; y: number; bottomY: number } {
  return { x: screen.x, y: screen.y - gapPx, bottomY: screen.y }
}
