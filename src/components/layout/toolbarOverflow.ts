export type OverflowToolbarButton = {
  event: string
  separator?: boolean
  overflowPriority?: number
}

const DEFAULT_PRIORITY = 50

function priorityOf(btn: OverflowToolbarButton): number {
  return btn.overflowPriority ?? DEFAULT_PRIORITY
}

/** Drop separators that would sit at edges or next to another separator. */
export function tidySeparators<T extends OverflowToolbarButton>(buttons: T[]): T[] {
  const result: T[] = []
  for (const btn of buttons) {
    if (btn.separator) {
      if (result.length === 0 || result[result.length - 1]?.separator) continue
      result.push(btn)
      continue
    }
    result.push(btn)
  }
  while (result.length && result[result.length - 1]?.separator) result.pop()
  return result
}

/**
 * Hide lowest-priority actions first until the row fits.
 * Higher `overflowPriority` stays visible longer. Separators are never “kept”
 * on their own — they follow the surviving neighbours.
 */
export function partitionToolbarOverflow<T extends OverflowToolbarButton>(
  buttons: T[],
  availableWidth: number,
  measure: (btn: T) => number,
  moreButtonWidth: number,
  gap = 0
): { visible: T[]; overflow: T[] } {
  // Stable sort: at equal priority the rightmost action leaves first.
  const actions = buttons.filter(b => !b.separator).sort((a, b) => priorityOf(b) - priorityOf(a))
  const overflowIds = new Set<string>()

  const widthOf = (list: T[]) => {
    let total = Math.max(0, list.length - 1) * gap
    for (const btn of list) total += measure(btn)
    if (overflowIds.size) total += moreButtonWidth + (list.length ? gap : 0)
    return total
  }

  const rebuildVisible = () =>
    tidySeparators(buttons.filter(b => b.separator || !overflowIds.has(b.event)))

  let visible = rebuildVisible()
  while (actions.length && widthOf(visible) > availableWidth) {
    overflowIds.add(actions.pop()!.event)
    visible = rebuildVisible()
  }

  const overflow = buttons.filter(b => !b.separator && overflowIds.has(b.event))
  return { visible, overflow }
}
