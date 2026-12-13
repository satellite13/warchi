import { describe, expect, it, vi } from 'vitest'
import { persistReconnectGesture } from './reconnectCanvasPersist'

describe('persistReconnectGesture', () => {
  it('remakes the endpoint and persists renderer state once', () => {
    const calls: string[] = []
    persistReconnectGesture({
      remakeEndpoint: () => calls.push('remake'),
      persistAtomic: () => calls.push('atomic'),
    })
    expect(calls).toEqual(['remake', 'atomic'])
  })

  it('does not schedule a follow-up label or port detect', () => {
    const detectLabelChanges = vi.fn()
    const detectEdgePortChanges = vi.fn()
    persistReconnectGesture({
      remakeEndpoint: () => undefined,
      persistAtomic: () => undefined,
      detectLabelChanges,
      detectEdgePortChanges,
    })
    expect(detectLabelChanges).not.toHaveBeenCalled()
    expect(detectEdgePortChanges).not.toHaveBeenCalled()
  })
})
