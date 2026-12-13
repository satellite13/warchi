export function expandStylePanel(state: { rightCollapsed: boolean; composite: boolean }): {
  rightCollapsed: boolean
  tab: 'style' | 'composite-style'
} {
  return {
    rightCollapsed: false,
    tab: state.composite ? 'composite-style' : 'style',
  }
}
