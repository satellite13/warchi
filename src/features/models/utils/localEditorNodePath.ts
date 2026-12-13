import { isUuid } from '@/utils/createId'

type PathNode = {
  id: string
  parentNodeId?: string | null
  _isDeleted?: boolean
  _isNew?: boolean
}

/**
 * Путь к узлу, который ещё не лежит на сервере.
 * null — узел сохранён, предков нужно запросить.
 */
export function localEditorNodePath(
  nodes: readonly PathNode[],
  nodeId: string,
  treeRootNodeId: string | null | undefined
): string[] | null {
  const byId = new Map(nodes.filter(node => !node._isDeleted).map(node => [node.id, node]))
  const node = byId.get(nodeId)
  if (!node || (!node._isNew && isUuid(nodeId))) return null

  const path: string[] = []
  const seen = new Set<string>()
  let current: PathNode | undefined = node
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.id !== treeRootNodeId) path.push(current.id)
    const parentId = current.parentNodeId
    if (!parentId || parentId === treeRootNodeId) break
    current = byId.get(parentId)
  }
  path.reverse()
  return path.length > 0 ? path : [nodeId]
}
