import { createId } from '@/utils/createId'

// A duplicated tab copies sessionStorage, but always creates a new JS realm.
export const editorSessionId = createId()

let held: { diagramId: string; epoch: string } | null = null

export function setEditorLease(diagramId: string, epoch: string | null): void {
  held = epoch ? { diagramId, epoch } : null
}

export function ownsEditorLease(diagramId: string, epoch?: string | null): boolean {
  return held?.diagramId === diagramId && held.epoch === epoch
}

export function editorHeaders(path: string): Record<string, string> {
  const diagram = /^\/(?:diagram-locks|diagrams)\/([^/?]+)/.exec(path)?.[1]
  const batch = /^\/models\/[^/]+\/batch-save/.test(path)
  if (!batch && !diagram && !path.startsWith('/diagram-locks?')) return {}
  const headers: Record<string, string> = { 'X-Editor-Session-Id': editorSessionId }
  if (held && (batch || diagram === held.diagramId)) headers['X-Lock-Epoch'] = held.epoch
  return headers
}
