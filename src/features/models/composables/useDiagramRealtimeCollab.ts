import type { DiagramRenderer } from '@ngroznykh/papirus'
import { nextTick, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import { apiDelete, apiGet, apiPost } from '@/composables/useApi'
import type { ModelEditorState } from '../types'
import {
  applyDiagramLiveMessage,
  applyLiveFrame,
  createLiveSnapshotBuffer,
} from '../utils/applyDiagramLiveMessage'
import {
  liveFrames,
  projectLiveScene,
  type LiveScene,
  type LiveSnapshot,
  type LiveFrame,
} from '../utils/diagramLivePayload'

const POINTER_MIN_MS = 100
const LIVE_DEBOUNCE_MS = 220
const SPECTATE_PING_MS = 20_000

export type DiagramSpectatorEntry = {
  userId: string
  displayName: string
}

export type RemoteEditorPointer = {
  worldX: number
  worldY: number
  visible: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseSpectators(raw: unknown): DiagramSpectatorEntry[] {
  if (!Array.isArray(raw)) return []
  const out: DiagramSpectatorEntry[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const userId = item.userId
    const displayName = item.displayName
    if (typeof userId === 'string' && typeof displayName === 'string') {
      out.push({ userId, displayName })
    }
  }
  return out
}

/**
 * Эфир диаграммы (live + pointer) для держателя lock и приём для зрителя;
 * spectate-сессия и список зрителей для редактора.
 */
export function useDiagramRealtimeCollab(options: {
  state: Ref<ModelEditorState>
  selectedDiagramId: Ref<string | null>
  currentUserId: Ref<string | null | undefined>
  getDiagramRenderer: () => DiagramRenderer | null
  /** Держит lock на выбранной диаграмме */
  isLockHolder: Ref<boolean>
  /** Редактирование canvas заблокировано чужим lock */
  isSpectator: Ref<boolean>
  lockEpoch?: Ref<string | null>
  serverRevision?: Ref<number | undefined>
  /** A fresh poll can report zero twice, even if the intervening publication was lost. */
  serverLease?: Ref<unknown>
  ready?: Ref<boolean>
  hasChanges?: Ref<boolean>
  /** После потери своего lock не принимать чужой эфир, пока пользователь не перезагрузит холст */
  preserveLocalCanvasAfterLockLoss?: Ref<boolean>
  /** События комментариев (`type: 'diagram_comment'`) из того же топика модели */
  onDiagramCommentEvent?: (msg: Record<string, unknown>) => void
}) {
  const remoteEditorPointer = ref<RemoteEditorPointer | null>(null)
  const diagramSpectators = ref<DiagramSpectatorEntry[]>([])
  const liveCanvasEpoch = ref(0)
  const gestureDepth = ref(0)

  let liveDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let pointerLastSent = 0
  let spectatePingTimer: ReturnType<typeof setInterval> | null = null
  let spectateRetry: ReturnType<typeof setTimeout> | null = null
  let lastSpectateDiagramId: string | null = null
  const liveScene = shallowRef<LiveScene | null>(null)
  const liveStatus = ref<'' | 'watching' | 'reconnecting' | 'ended' | 'unavailable'>('')
  let lastSent: LiveScene | null = null
  let session = 0
  let posting = false
  let queued = false
  let reading = false
  let wanted = 0
  let disposed = false
  let retry: ReturnType<typeof setTimeout> | null = null
  let endNotice: ReturnType<typeof setTimeout> | null = null
  let liveSeq = 0
  const incomingSnapshotBuffer = createLiveSnapshotBuffer()

  const resetLivePushState = (): void => {
    session++
    clearLiveDebounce()
    if (retry) clearTimeout(retry)
    if (endNotice) clearTimeout(endNotice)
    retry = null
    lastSent = null
    liveScene.value = null
    liveStatus.value = ''
    remoteEditorPointer.value = null
    diagramSpectators.value = []
    posting = queued = reading = false
    gestureDepth.value = 0
    wanted = 0
    liveSeq = 0
    incomingSnapshotBuffer.seq = null
    incomingSnapshotBuffer.chunks.clear()
  }

  const hasSpectators = (): boolean => diagramSpectators.value.length > 0

  const clearLiveDebounce = (): void => {
    if (liveDebounceTimer !== null) {
      clearTimeout(liveDebounceTimer)
      liveDebounceTimer = null
    }
  }

  const clearSpectatePing = (): void => {
    if (spectateRetry) clearTimeout(spectateRetry)
    spectateRetry = null
    if (spectatePingTimer !== null) {
      clearInterval(spectatePingTimer)
      spectatePingTimer = null
    }
  }

  async function spectateLeave(diagramId: string): Promise<void> {
    clearSpectatePing()
    await apiDelete(`/diagram-locks/${diagramId}/spectate`)
  }

  async function spectateStart(diagramId: string): Promise<void> {
    clearSpectatePing()
    const scope = session
    const res = await apiPost(`/diagram-locks/${diagramId}/spectate`, {})
    if (scope !== session || disposed) return
    if (res.success) {
      spectatePingTimer = setInterval(() => {
        void apiPost(`/diagram-locks/${diagramId}/spectate/ping`, {})
      }, SPECTATE_PING_MS)
    } else if (res.error.status !== 403) {
      spectateRetry = setTimeout(() => void spectateStart(diagramId), 3000)
    }
  }

  watch(
    () =>
      [
        options.isSpectator.value,
        options.selectedDiagramId.value,
        options.isLockHolder.value,
        options.preserveLocalCanvasAfterLockLoss?.value,
      ] as const,
    ([spectator, diagramId, holder, preserve], prior) => {
      const sameSeat = prior?.[1] === diagramId && prior?.[2] === holder && prior?.[0] === spectator
      if (!sameSeat) {
        resetLivePushState()
        clearSpectatePing()
      }
      if (lastSpectateDiagramId && (lastSpectateDiagramId !== diagramId || !spectator)) {
        void spectateLeave(lastSpectateDiagramId)
        lastSpectateDiagramId = null
      }
      if (spectator && diagramId && !preserve) {
        lastSpectateDiagramId = diagramId
        if (!sameSeat) void spectateStart(diagramId)
        if (options.lockEpoch?.value) void readSnapshot()
      } else if (prior?.[0] && prior[1] === diagramId && !preserve && !spectator) {
        liveStatus.value = 'ended'
        endNotice = setTimeout(() => {
          if (liveStatus.value === 'ended') liveStatus.value = ''
        }, 3000)
      }
      if (holder) {
        liveSeq = options.serverRevision?.value ?? 0
        if (options.hasChanges?.value) scheduleDebouncedLivePush()
      }
    },
    { immediate: true }
  )

  watch(
    () => options.lockEpoch?.value,
    epoch => {
      if (
        epoch &&
        options.isSpectator.value &&
        !options.preserveLocalCanvasAfterLockLoss?.value
      ) {
        void readSnapshot()
      }
    }
  )
  watch(
    () => [options.serverRevision?.value, options.serverLease?.value] as const,
    ([revision]) => {
      if (revision == null || revision === liveSeq) return
      if (options.isSpectator.value) void readSnapshot(revision)
      else if (options.isLockHolder.value && !posting && lastSent) void readSnapshot()
    }
  )
  watch(
    () => options.ready?.value,
    ready => {
      if (ready && options.hasChanges?.value) scheduleDebouncedLivePush()
    }
  )

  onBeforeUnmount(() => {
    disposed = true
    resetLivePushState()
    clearSpectatePing()
    if (lastSpectateDiagramId) {
      void spectateLeave(lastSpectateDiagramId)
      lastSpectateDiagramId = null
    }
  })

  function getOpenDiagramRow() {
    const id = options.selectedDiagramId.value
    if (!id) return null
    return options.state.value.diagrams.find(d => d.id === id && !d._isDeleted) ?? null
  }

  function onConnection(connected: boolean) {
    if (!connected) {
      if (options.isSpectator.value) liveStatus.value = 'reconnecting'
      remoteEditorPointer.value = null
    } else if (options.isSpectator.value) void readSnapshot()
    else if (options.isLockHolder.value && (lastSent || options.hasChanges?.value))
      void readSnapshot()
  }

  async function readSnapshot(minRevision = 0) {
    const id = options.selectedDiagramId.value
    const epoch = options.lockEpoch?.value
    if (!id || !epoch || disposed || options.preserveLocalCanvasAfterLockLoss?.value) return
    wanted = Math.max(wanted, minRevision)
    if (reading) return
    reading = true
    const scope = session
    const atStart = liveSeq
    const response = await apiGet<LiveSnapshot>(`/diagram-locks/${id}/live`)
    if (scope !== session || disposed) return
    reading = false
    if (!response.success) {
      if ([401, 403, 404].includes(response.error.status)) {
        liveScene.value = null
        remoteEditorPointer.value = null
        liveStatus.value = 'unavailable'
        return
      }
      liveStatus.value = 'reconnecting'
      if (retry) clearTimeout(retry)
      retry = setTimeout(() => void readSnapshot(), 3000)
      return
    }
    const data = response.data
    if (data.lockEpoch !== epoch || options.lockEpoch?.value !== epoch) return
    if (options.isLockHolder.value) {
      if (!posting && atStart === liveSeq && (data.revision !== liveSeq || !lastSent)) {
        liveSeq = data.revision
        lastSent = null
        scheduleDebouncedLivePush()
      }
      return
    }
    if (!options.isSpectator.value) return
    if (
      data.revision >= liveSeq ||
      (atStart === liveSeq && (!data.snapshot || liveStatus.value === 'reconnecting'))
    ) {
      liveScene.value = data.snapshot
      liveSeq = data.revision
      liveCanvasEpoch.value++
      liveStatus.value = data.snapshot ? 'watching' : ''
    }
    if (wanted > liveSeq) {
      if (retry) clearTimeout(retry)
      retry = setTimeout(() => void readSnapshot(), 500)
    }
    wanted = 0
  }

  async function publish() {
    const diagram = getOpenDiagramRow()
    if (!diagram || diagram._isNew || diagram._attrsPending || options.ready?.value === false)
      return
    if (!lastSent && options.hasChanges?.value === false && liveSeq === 0) return
    const scope = session
    posting = true
    try {
      const snapshot = projectLiveScene(options.state.value, diagram)
      const frames = liveFrames(lastSent, snapshot, liveSeq)
      if (!frames.length) return
      for (const frame of frames) {
        const result = await apiPost(`/diagram-locks/${diagram.id}/live`, frame)
        if (scope !== session || !options.isLockHolder.value || disposed) return
        if (!result.success) {
          const code = result.error.status
          if (code === 409) {
            lastSent = null
            posting = false
            void readSnapshot()
          } else if ([400, 401, 403, 413].includes(code)) liveStatus.value = 'unavailable'
          else {
            liveStatus.value = code === 503 ? 'unavailable' : 'reconnecting'
            if (retry) clearTimeout(retry)
            retry = setTimeout(flushLivePushNow, 3000)
          }
          return
        }
      }
      lastSent = snapshot
      liveSeq++
      liveStatus.value = ''
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      liveStatus.value = 'unavailable'
    } finally {
      if (scope === session) {
        posting = false
        if (queued) {
          queued = false
          flushLivePushNow()
        }
      }
    }
  }

  function flushLivePushNow(): void {
    if (disposed || !options.isLockHolder.value || gestureDepth.value > 0) return
    if (posting) {
      queued = true
      return
    }
    void publish()
  }

  function scheduleDebouncedLivePush(): void {
    if (!options.isLockHolder.value) return
    if (gestureDepth.value > 0) return
    if (liveDebounceTimer !== null || disposed) return
    liveDebounceTimer = setTimeout(() => {
      liveDebounceTimer = null
      flushLivePushNow()
    }, LIVE_DEBOUNCE_MS)
  }

  function onLiveCollaborationGesture(phase: 'block' | 'unblock'): void {
    if (phase === 'block') {
      gestureDepth.value += 1
      clearLiveDebounce()
      return
    }
    gestureDepth.value = Math.max(0, gestureDepth.value - 1)
    if (gestureDepth.value === 0) {
      void nextTick(() => {
        flushLivePushNow()
      })
    }
  }

  function handleModelTopicBroadcast(msg: Record<string, unknown>): void {
    const type = msg.type
    const diagramId = typeof msg.diagramId === 'string' ? msg.diagramId : null
    const self = options.currentUserId.value

    if (type === 'diagram_comment') {
      options.onDiagramCommentEvent?.(msg)
      return
    }

    if (type === 'diagram_pointer') {
      if (!options.isSpectator.value) {
        return
      }
      if (!diagramId || diagramId !== options.selectedDiagramId.value) return
      const actor = typeof msg.actorUserId === 'string' ? msg.actorUserId : null
      if (
        options.lockEpoch?.value
          ? msg.lockEpoch !== options.lockEpoch.value
          : self && actor === self
      )
        return
      const visible = msg.visible !== false
      const wx = Number(msg.worldX)
      const wy = Number(msg.worldY)
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) return
      remoteEditorPointer.value = { worldX: wx, worldY: wy, visible }
      return
    }

    if (type === 'diagram_live') {
      if (!options.isSpectator.value) return
      if (!diagramId || diagramId !== options.selectedDiagramId.value) return
      const actor = typeof msg.actorUserId === 'string' ? msg.actorUserId : null
      if (!options.lockEpoch?.value && self && actor === self) return
      if (options.preserveLocalCanvasAfterLockLoss?.value) return
      let inst = msg.instances
      if (typeof inst === 'string') {
        try {
          inst = JSON.parse(inst) as unknown
        } catch {
          return
        }
      }
      const row = getOpenDiagramRow()
      if (!row || row._isNew || !isRecord(inst)) return
      const epoch = options.lockEpoch?.value
      if (epoch && inst.lockEpoch !== epoch) return
      if (inst.v === 2) {
        const frame = inst as LiveFrame
        if (!epoch || frame.seq <= liveSeq) return
        const scene =
          frame.baseRevision === liveSeq && frame.seq === liveSeq + 1
            ? applyLiveFrame(liveScene.value, frame)
            : null
        if (!scene) {
          void readSnapshot(frame.seq)
          return
        }
        liveScene.value = scene
        liveSeq = frame.seq
      } else {
        const base = liveScene.value ?? projectLiveScene(options.state.value, row)
        const instances = applyDiagramLiveMessage(base, inst, incomingSnapshotBuffer)
        if (!instances) return
        liveScene.value = { ...base, ...instances }
      }
      liveCanvasEpoch.value++
      liveStatus.value = 'watching'
      return
    }

    if (type === 'diagram_spectators') {
      if (!options.isLockHolder.value) return
      if (!diagramId || diagramId !== options.selectedDiagramId.value) return
      if (options.lockEpoch?.value && msg.lockEpoch !== options.lockEpoch.value) return
      const previousIds = new Set(diagramSpectators.value.map(viewer => viewer.userId))
      const nextViewers = parseSpectators(msg.viewers)
      const hasNewcomer = nextViewers.some(viewer => !previousIds.has(viewer.userId))
      diagramSpectators.value = nextViewers
      if (hasNewcomer && !lastSent && !posting) flushLivePushNow()
    }
  }

  function onCanvasMouseMoveForPointer(clientX: number, clientY: number): void {
    if (!options.isLockHolder.value) return
    if (!hasSpectators()) return
    const diagram = getOpenDiagramRow()
    if (!diagram) return
    const renderer = options.getDiagramRenderer()
    if (!renderer) return
    const now = Date.now()
    if (now - pointerLastSent < POINTER_MIN_MS) return
    pointerLastSent = now
    const w = renderer.screenToWorld(clientX, clientY)
    void apiPost(`/diagram-locks/${diagram.id}/pointer`, {
      worldX: w.x,
      worldY: w.y,
      visible: true,
    })
  }

  function onCanvasMouseLeaveForPointer(): void {
    if (!options.isLockHolder.value) return
    if (!hasSpectators()) return
    const diagram = getOpenDiagramRow()
    if (!diagram) return
    void apiPost(`/diagram-locks/${diagram.id}/pointer`, {
      worldX: 0,
      worldY: 0,
      visible: false,
    })
  }

  return {
    liveScene,
    liveStatus,
    onConnection,
    remoteEditorPointer,
    diagramSpectators,
    liveCanvasEpoch,
    gestureDepth,
    onLiveCollaborationGesture,
    scheduleDebouncedLivePush,
    flushLivePushNow,
    handleModelTopicBroadcast,
    onCanvasMouseMoveForPointer,
    onCanvasMouseLeaveForPointer,
  }
}
