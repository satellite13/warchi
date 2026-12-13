export type IntegrityRepairKind =
  'remove-node' | 'remove-edge' | 'realign-edge' | 'dedupe-instance' | 'none'

const REPAIR_BY_CODE: Record<string, IntegrityRepairKind> = {
  diagramNodeDanglingRef: 'remove-node',
  diagramLinkDanglingRef: 'remove-edge',
  diagramEdgeMissingEndpointInstance: 'remove-edge',
  diagramLinkEndpointMismatch: 'realign-edge',
  duplicateDiagramInstanceId: 'dedupe-instance',
  diagramNodeInvalidModelRef: 'none',
  diagramLinkInvalidModelRef: 'none',
}

const KNOWN_CODES = new Set(Object.keys(REPAIR_BY_CODE))

export function integrityCopy(
  code: string,
  t: (key: string) => string,
  fallback: string
): { title: string; hint: string } {
  if (!KNOWN_CODES.has(code)) return { title: fallback, hint: '' }
  return {
    title: t(`models.validationIntegrity.${code}.title`),
    hint: t(`models.validationIntegrity.${code}.hint`),
  }
}

export function integrityRepairKind(code: string): IntegrityRepairKind {
  return REPAIR_BY_CODE[code] ?? 'none'
}

export function canOfferIntegrityRepair(flags: {
  readOnly: boolean
  navigationOnly: boolean
}): boolean {
  return !flags.readOnly && !flags.navigationOnly
}
