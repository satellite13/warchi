import { describe, expect, it } from 'vitest'
import { canOfferIntegrityRepair, integrityCopy, integrityRepairKind } from './diagramIntegrityCopy'

const t = (key: string) => key

describe('diagramIntegrityCopy', () => {
  it('maps a dangling node to a title key and a remove-node repair', () => {
    expect(integrityCopy('diagramNodeDanglingRef', t, 'raw').title).toBe(
      'models.validationIntegrity.diagramNodeDanglingRef.title'
    )
    expect(integrityRepairKind('diagramNodeDanglingRef')).toBe('remove-node')
  })

  it('returns the server message for an unknown code and no repair', () => {
    expect(integrityCopy('nope', t, 'server text').title).toBe('server text')
    expect(integrityRepairKind('nope')).toBe('none')
    expect(integrityRepairKind('duplicateDiagramInstanceId')).toBe('dedupe-instance')
    expect(integrityRepairKind('diagramLinkEndpointMismatch')).toBe('realign-edge')
  })

  it('hides repair on a read-only or navigation-only diagram', () => {
    expect(canOfferIntegrityRepair({ readOnly: true, navigationOnly: false })).toBe(false)
    expect(canOfferIntegrityRepair({ readOnly: false, navigationOnly: true })).toBe(false)
    expect(canOfferIntegrityRepair({ readOnly: false, navigationOnly: false })).toBe(true)
  })
})
