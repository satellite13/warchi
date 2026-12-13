import { computed, ref } from 'vue'
import type { ModelEditorState } from '../types'

/** `false` из undo/redo значит «операцию применить нельзя» (например, папки уже нет). */
export type TreeHistoryCommand = {
  undo: () => void | false
  redo: () => void | false
}

export type CanvasHistoryMark = { depth: number; key: string | null }

type FlaggedRow = { id: string; _isNew?: boolean; _isDirty?: boolean; _isDeleted?: boolean }
type RowKind = 'diagrams' | 'nodes' | 'links'

type RowChange = {
  kind: RowKind
  index: number
  row: FlaggedRow
  isDirty: boolean | undefined
  isDeleted: boolean | undefined
  /** Счётчик правок сразу после операции: отличие при откате значит «правили после». */
  postEditSeq?: number
}

/** Откат строк; `resync` перечитывает счётчики правок после повторного применения (redo). */
export type RestoreFn = (() => RestoredRow[]) & { resync: () => void }

export type RestoredRow = { kind: RowKind; row: FlaggedRow }

const ROW_KINDS: RowKind[] = ['diagrams', 'nodes', 'links']

/**
 * Историю операций над деревом модели (удаление и перенос диаграмм) держим отдельно
 * от papirus: у papirus история привязана к открытой диаграмме и сбрасывается при её
 * закрытии, а удалённая диаграмма как раз закрывается.
 */
export function createModelTreeHistory(
  options: {
    limit?: number
    onApplied?: () => void
    /** Глубина undo-стека холста сейчас: по ней сравниваем порядок правок холста и дерева. */
    getCanvasUndoDepth?: () => number
    /** Какая диаграмма открыта: глубина имеет смысл только для неё. */
    getCanvasKey?: () => string | null
    /** Команда вернула false: запись выброшена. */
    onRejected?: () => void
    getCanvasCanRedo?: () => boolean
  } = {}
) {
  const limit = options.limit ?? 100
  type Entry = TreeHistoryCommand & { canvas: CanvasHistoryMark }
  const undoStack = ref<Entry[]>([])
  const redoStack = ref<Entry[]>([])
  const canvasDepth = (): number => options.getCanvasUndoDepth?.() ?? 0
  const canvasKey = (): string | null => options.getCanvasKey?.() ?? null

  /** Снимок состояния холста: брать ДО операции, она может закрыть диаграмму. */
  const snapshotCanvas = (): CanvasHistoryMark => ({ depth: canvasDepth(), key: canvasKey() })

  // Глубина относится к диаграмме, открытой в момент операции. Если открыта другая,
  // все её правки холста новее записи дерева.
  const effectiveDepth = (entry: Entry): number =>
    entry.canvas.key === canvasKey() ? entry.canvas.depth : 0

  const push = (
    command: TreeHistoryCommand,
    canvas: CanvasHistoryMark = snapshotCanvas()
  ): void => {
    undoStack.value.push({ ...command, canvas })
    if (undoStack.value.length > limit) undoStack.value.shift()
    redoStack.value = []
  }

  const undo = (): boolean => {
    const command = undoStack.value.pop()
    if (!command) return false
    if (command.undo() === false) {
      options.onRejected?.()
      return true
    }
    options.onApplied?.()
    redoStack.value.push(command)
    return true
  }

  const redo = (): boolean => {
    const command = redoStack.value.pop()
    if (!command) return false
    if (command.redo() === false) {
      options.onRejected?.()
      return true
    }
    options.onApplied?.()
    undoStack.value.push(command)
    return true
  }

  const clear = (): void => {
    undoStack.value = []
    redoStack.value = []
  }

  /** Последняя правка дерева новее правок холста: Ctrl+Z должен откатить именно её. */
  const shouldUndoFirst = (): boolean => {
    const top = undoStack.value[undoStack.value.length - 1]
    return !!top && canvasDepth() <= effectiveDepth(top)
  }

  const shouldRedoFirst = (): boolean => {
    const top = redoStack.value[redoStack.value.length - 1]
    if (!top) return false
    return canvasDepth() === effectiveDepth(top) || !(options.getCanvasCanRedo?.() ?? false)
  }

  return {
    push,
    snapshotCanvas,
    undo,
    redo,
    clear,
    shouldUndoFirst,
    shouldRedoFirst,
    canUndo: computed(() => undoStack.value.length > 0),
    canRedo: computed(() => redoStack.value.length > 0),
  }
}

export type ModelTreeHistory = ReturnType<typeof createModelTreeHistory>

/**
 * Снимок флагов строк до операции. `finish()` после операции возвращает функцию отката:
 * строки, убранные из массива (локальные `_isNew`), возвращаются на прежний индекс,
 * флаги `_isDeleted`/`_isDirty` восстанавливаются. Правки, сделанные позже, не трогаются.
 */
export function captureRowsRestorePoint(getState: () => ModelEditorState): {
  finish: () => RestoreFn | null
} {
  const state = getState()
  const before = new Map<string, RowChange>()
  for (const kind of ROW_KINDS) {
    ;(state[kind] as FlaggedRow[]).forEach((row, index) => {
      before.set(`${kind}:${row.id}`, {
        kind,
        index,
        row,
        isDirty: row._isDirty,
        isDeleted: row._isDeleted,
      })
    })
  }

  return {
    finish: () => {
      // state.value могли заменить целиком (publishRows, live sync): берём актуальный.
      const state = getState()
      const changes: RowChange[] = []
      const currentByKey = new Map<string, FlaggedRow>()
      for (const kind of ROW_KINDS) {
        for (const row of state[kind] as FlaggedRow[]) currentByKey.set(`${kind}:${row.id}`, row)
      }
      for (const [key, snap] of before) {
        const current = currentByKey.get(key)
        if (
          !current ||
          current._isDeleted !== snap.isDeleted ||
          current._isDirty !== snap.isDirty
        ) {
          changes.push({ ...snap, postEditSeq: current ? rowEditSeq(current.id) : undefined })
        }
      }
      if (changes.length === 0) return null
      const restore = () => {
        const state = getState()
        const touched: RestoredRow[] = []
        // По возрастанию индекса, чтобы вставки не сдвигали друг друга.
        for (const change of [...changes].sort((a, b) => a.index - b.index)) {
          const rows = state[change.kind] as FlaggedRow[]
          const current = rows.find(row => row.id === change.row.id)
          const target = current ?? change.row
          if (!current) rows.splice(Math.min(change.index, rows.length), 0, target)
          // Строку правили после операции: не сбрасываем dirty, иначе правка потеряется при save.
          const editedSince =
            !!current && change.postEditSeq != null && rowEditSeq(current.id) !== change.postEditSeq
          target._isDirty = editedSince ? true : change.isDirty
          target._isDeleted = change.isDeleted
          touched.push({ kind: change.kind, row: target })
        }
        return touched
      }
      const resync = (): void => {
        for (const change of changes) {
          change.postEditSeq = rowEditSeq(change.row.id)
        }
      }
      return Object.assign(restore, { resync })
    },
  }
}

export function withTreeHistoryCleared<A extends unknown[], R>(
  history: Pick<ModelTreeHistory, 'clear'>,
  fn: (...args: A) => R
): (...args: A) => R {
  return (...args) => {
    // state заменяется целиком: записи истории указывают на строки прежнего состояния.
    history.clear()
    return fn(...args)
  }
}

/**
 * Папку считаем недоступной только если её строка загружена и помечена удалённой.
 * Дерево грузится частично: корень (treeRootNodeId) и нераскрытые папки в `nodes` отсутствуют.
 */
export function isTreeFolderAlive(
  nodes: ReadonlyArray<{ id: string; _isDeleted?: boolean }>,
  nodeId: string | null,
  /** Строка папки была в `nodes` в момент операции: её исчезновение значит удаление (_isNew-узлы). */
  wasLoaded = false
): boolean {
  if (nodeId == null) return true
  const row = nodes.find(node => node.id === nodeId)
  if (!row) return !wasLoaded
  return !row._isDeleted
}

const rowEditSeqs = new Map<string, number>()

/** Счётчик правок строки по id: переживает замену объекта строки (spread в markNodeDirty, setDiagramAttrs). */
export function bumpRowEdit(id: string): void {
  rowEditSeqs.set(id, (rowEditSeqs.get(id) ?? 0) + 1)
}

export function rowEditSeq(id: string): number {
  return rowEditSeqs.get(id) ?? 0
}
