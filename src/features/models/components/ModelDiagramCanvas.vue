<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  DiagramRenderer,
  RectangleNode,
  CompositeNode,
  CustomShapeNode,
  deserializeCComponent,
  Node as DiagramNode,
  Edge,
  GridOverlay,
  MiniMap,
  RulersOverlay,
  InteractionManager,
  TextLabel,
  CContainer,
  CShape,
  CText,
  normalizeSides,
  type TextStyle,
  type TextLabelOptions,
  type EdgePathType,
  type EdgeStyle,
  type Bounds,
  type ViewportState,
  isNodeEdgeEndpoint,
} from '@ngroznykh/papirus'
import { repairedEndsForSnapshot } from '../utils/repairedEdgeEnds'
import { resolveCanvasTooltipText } from '../utils/canvasHoverTooltip'
import {
  createDiagramNode,
  getDiagramNodeShape,
  hasSpecialRectangleShape,
  resolveCornerCutPx,
  resolveDiagramNodeShape,
} from '@/features/diagram/diagramNodeFactory'
import { buildModelDiagramContextMenu } from './diagram/buildModelDiagramContextMenu'
import NodeFloatingStylePanel from './diagram/NodeFloatingStylePanel.vue'
import { anchorAbove } from './diagram/floatingPanelAnchor'
import {
  resolveFloatingStylePanelTarget,
  type FloatingStylePanelTarget,
} from './diagram/floatingStylePanelTarget'
import { customOutlineToPath2D, customOutlineToSvgPath } from '@/utils/customOutlinePath'
import { diagramShapeFactories } from '@/utils/diagramShapes'
import { applyContentInsetFromStyle } from '@/features/diagram-style/utils/applyContentInsetFromStyle'
import {
  ensureNodeShapeScaleSliceCatalog,
  withResolvedScaleSlice,
} from '@/utils/resolveCustomScaleSlice'
import { useDiagramRenderer } from '@/features/diagram/useDiagramRenderer'
import { installRightButtonPan } from '@/features/diagram/rightButtonPan'
import UiIcon from '@/components/ui/UiIcon.vue'
import type { ComponentResponse, LinkTypeResponse, NodeTypeResponse, RelationResponse, RelationRuleResponse } from '@/types/api'
import { isCustomPropertyValueFilled } from '@/domain/attrs/customPropertyValues'
import { hasSystemBooleanDefault } from '@/domain/attrs/systemBooleanProperty'
import {
  parseEntityAttrs,
  type CustomProperty,
  type DiagramStyle,
  type InteractiveKind,
} from '@/domain/attrs/notationAttrs'
import {
  DEFAULT_INTERACTIVE_BADGE_ICON,
  getInteractiveBadgeIconIds,
} from '@/config/interactiveBadgeIcons'
import type { BoundaryAttach, DiagramAttrs, DiagramNodeInstance, DiagramEdgeInstance } from '../modelAttrs'
import {
  parseBoundaryAttach,
  resolveCompatibleNotationComponents,
  resolveInstanceComponentId,
} from '../modelAttrs'
import { applyMinSizeConstraint } from './minSizeConstraint'
import {
  guestCenter,
  pickNearestOutlineHost,
  placeGuestCenterAt,
  shouldHideBoundaryEdge,
  type OutlineCandidate,
} from '../utils/boundaryAttach'
import type { EditorDiagram, EditorLink, EditorNode } from '../types'
import {
  flushPersistDiagramViewport,
  persistDiagramViewport,
  restoreDiagramViewport,
} from '../utils/diagramViewportPersistence'
import {
  applyEditablePolylineControlPointChangesToDiagram as applyEditablePolylineControlPointChangesToDiagramAttrs,
  applyEdgeLabelLayoutChangesToDiagram as applyEdgeLabelLayoutChangesToDiagramAttrs,
  applyNodeAndEditablePolylineChangesToDiagram as applyNodeAndEditablePolylineChangesToDiagramAttrs,
  applyNodePositionsToDiagram as applyNodePositionsToDiagramAttrs,
  buildPointerUpRendererSnapshot,
  canvasPointerMoved,
  persistHistoryRendererLayout,
  seedEditablePolylineControlPoints,
  areControlPointsEqual,
  readControlPointsFromAttrs,
  readControlPointsFromEdge,
} from '../utils/diagramCanvasSync'
import { persistReconnectGesture } from '../utils/reconnectCanvasPersist'
import { collectNestedGroupFollowers } from '../utils/groupDragFollowers'
import {
  createSelectionSuppressBox,
  findTopEdgeAtPoint,
  useDiagramSelectionBridge,
} from '../composables/useDiagramSelectionBridge'
import { useDiagramHistoryPersist } from '../composables/useDiagramHistoryPersist'
import { useDiagramViewportControls } from '../composables/useDiagramViewportControls'
import {
  getDiagramScopedLinkValues,
  getDiagramScopedNodeValues,
  setDiagramScopedNodeValue,
} from '../utils/diagramScopedProperties'
import {
  findEdgeByLabelHit,
  hasEdgeControlPointHit,
  hasEdgeLabelTemplateText,
  installDiagramDblclickCaptureHandlers,
  parseEdgeLabelTemplatePlaceholders,
  resolveEdgeTemplateEditRoute,
  type EdgeLabelTemplatePlaceholders,
} from '../utils/edgeLabelTemplatePlaceholders'
import { resolveDiagramNodeLabelTemplate } from '../utils/nodeLabelTemplate'
import {
  buildModelEdgeDisplayLabel,
  buildModelEdgeLabelBackground,
  buildModelNodeIcon,
  mergeEffectiveDiagramStyle,
  resolveModelEdgeOptions,
} from '../utils/diagramCanvasBuilders'
import {
  clientPointForDrop,
  worldTopLeftCenteredOnScreenPoint,
} from '../utils/dropCoordinates'
import { modelDiagramGridOptions, snapDiagramCoord } from '../utils/diagramGrid'
import { resolveComponentAnchorPoints, mergeEdgeLabelStyleFromDiagramStyle } from '@/features/diagram/utils/diagramElementBuilders'
import {
  applyStylePropertyBindings,
  BIND_TO_NAME,
  createDefaultCompositeContent,
  injectCompositeNameAndIcon,
} from '@/features/diagram-style/utils/compositeBindings'
import {
  applyContainerInlineLabel,
  getContainerLabel,
  getHostEdgeInstanceId,
  getNoteText,
  isContainerInstance,
  isDiagramOnlyVisualInstance,
  isDirectoryNoteInstance,
  isEdgeAnchorInstance,
  isNoteInstance,
} from '../utils/diagramOnlyInstances'
import {
  applyEdgeTypeFromContextMenu,
  commitEdgeTypeChange,
} from './diagram/setEdgeTypeFromContextMenu'
import {
  applyDiffOverlayToEdgeStyle,
  applyDiffOverlayToNodeStyle,
} from '../utils/diagramDiffOverlay'
import EdgeTemplatePropertiesPopover from './diagram/EdgeTemplatePropertiesPopover.vue'
import ModelDiagramCanvasHud from './diagram/ModelDiagramCanvasHud.vue'
import { syncEdgeAnchorPositions } from '../utils/edgeAnchorSync'
import { buildEdgeAnchorLookup, resolveDiagramEdgeEndpoint } from '../utils/resolveDiagramEdgeEndpoint'
import { pickNearestEdgeForDrop, shouldRemapConnectToExistingEdge } from '../utils/noteEdgeDrop'
import { useLibraryIcons } from '@/composables/useLibraryIcons'

const props = withDefaults(
  defineProps<{
    activeDiagram: EditorDiagram | null
    nodes: EditorNode[]
    links: EditorLink[]
    relations: RelationResponse[]
    components: ComponentResponse[]
    nodeTypes: NodeTypeResponse[]
    linkTypes?: LinkTypeResponse[]
    relationRules?: RelationRuleResponse[]
    selectedModelNodeIds: string[]
    selectedModelLinkId: string | null
    selectedEdgeInstanceId?: string | null
    selectedInstanceIds?: string[]
    connectionValidator?: ((
      sourceModelNodeId: string,
      targetModelNodeId: string,
      sourceInstanceId?: string,
      targetInstanceId?: string
    ) => boolean) | null
    gridVisible?: boolean
    miniMapVisible?: boolean
    snapEnabled?: boolean
    alignEnabled?: boolean
    rulersEnabled?: boolean
    paletteVisible?: boolean
    /** null — палитра без ограничения типа диаграммы */
    paletteAllowedNodeTypeIds?: string[] | null
    lockAnchorsEnabled?: boolean
    attachToOutlineEnabled?: boolean
    /** Точки редактирования ломаных (false — скрыть ручки и выключить жесты изломов) */
    edgeEditPointsEnabled?: boolean
    autoLinkInGroups?: boolean
    readOnly?: boolean
    /** When false, layout undo can clear the unsaved indicator if attrs are restored. */
    diagramDirty?: boolean
    navigationOnlyMode?: boolean
    /** Подсветка diff: красный — удалён, зелёный — добавлен, жёлтый — изменён */
    diffStateByModelNodeId?: Record<string, 'added' | 'removed' | 'modified'>
    diffStateByModelLinkId?: Record<string, 'added' | 'removed' | 'modified'>
    diffStateByEdgeInstanceId?: Record<string, 'added' | 'removed' | 'modified'>
    /** Курсор удалённого редактора (мировые координаты) — только для зрителя */
    remoteEditorPointer?: { worldX: number; worldY: number; visible: boolean } | null
    /** Число тредов комментариев по инстансам диаграммы (instanceId → count) */
    commentCountsByInstance?: Record<string, number>
    commentUnresolvedCountsByInstance?: Record<string, number>
    /** Показывать бейджи комментариев на канвасе (тулбар «Настройки диаграммы») */
    commentsVisible?: boolean
    /** Быстрая панель стиля у выбранной фигуры или связи. */
    floatingStyleEnabled?: boolean
    /** Маркеры целостности. Не участвуют в выделении Papirus. */
    integrityMarkers?: {
      instanceId: string
      targetType: 'node' | 'edge'
      level: 'error' | 'warning'
      title: string
    }[]
    integrityPopover?: {
      instanceId: string
      lines: string[]
      repair: 'remove-node' | 'remove-edge' | 'realign-edge' | 'dedupe-instance' | null
    } | null
    /** Bumped when remote live instances are applied — force canvas resync */
    liveCanvasEpoch?: number
    /** Держатель lock: подавлять live во время жестов и слать pointer */
    diagramLiveBroadcastEnabled?: boolean
    onRemotePointerTrack?: (clientX: number, clientY: number) => void
    onRemotePointerLeave?: () => void
  }>(),
  {
    connectionValidator: null,
    gridVisible: true,
    miniMapVisible: true,
    snapEnabled: false,
    alignEnabled: true,
    rulersEnabled: true,
    paletteVisible: true,
    paletteAllowedNodeTypeIds: null,
    lockAnchorsEnabled: true,
    attachToOutlineEnabled: true,
    edgeEditPointsEnabled: true,
    relationRules: () => [],
    linkTypes: () => [],
    autoLinkInGroups: true,
    readOnly: false,
    diagramDirty: false,
    navigationOnlyMode: false,
    selectedEdgeInstanceId: null,
    selectedInstanceIds: () => [],
    diffStateByModelNodeId: undefined,
    diffStateByModelLinkId: undefined,
    diffStateByEdgeInstanceId: undefined,
    remoteEditorPointer: null,
    commentCountsByInstance: () => ({}),
    commentUnresolvedCountsByInstance: () => ({}),
    commentsVisible: true,
    floatingStyleEnabled: true,
    integrityMarkers: () => [],
    integrityPopover: null,
    liveCanvasEpoch: 0,
    diagramLiveBroadcastEnabled: false,
    onRemotePointerTrack: undefined,
    onRemotePointerLeave: undefined,
  }
)

const emit = defineEmits<{
  updateDiagram: [next: DiagramAttrs, options?: { dirty?: boolean }]
  flushDiagramHistory: []
  selectNodes: [modelNodeIds: string[]]
  selectInstanceIds: [instanceIds: string[]]
  selectLink: [modelLinkId: string | null]
  selectEdgeInstanceId: [edgeInstanceId: string | null]
  selectCanvasElementId: [elementId: string | null]
  canvasContextChange: [
    ctx: { renderer: DiagramRenderer | null; interactionManager: InteractionManager | null },
  ]
  createNodeFromComponent: [componentId: string, x: number, y: number]
  createNote: [x: number, y: number]
  createContainer: [x: number, y: number]
  addExistingNode: [
    modelNodeId: string,
    x: number,
    y: number,
    placement?: { centered: true; snapGridSize?: number | null },
  ]
  placeExistingModelLink: [modelLinkId: string]
  connectNodes: [
    sourceModelNodeId: string,
    targetModelNodeId: string,
    sourceInstanceId: string,
    targetInstanceId: string,
    sourcePortId?: string,
    targetPortId?: string,
    sourceOutlineParam?: number,
    targetOutlineParam?: number,
  ]
  connectNodeToEdge: [
    nodeModelNodeId: string,
    nodeInstanceId: string,
    hostEdgeInstanceId: string,
    pathParam: number,
    nodeIsSource: boolean,
    nodePortId?: string,
    nodeOutlineParam?: number,
  ]
  reconnectEdge: [
    edgeInstanceId: string,
    endpoint: 'start' | 'end',
    newInstanceId: string,
    portId?: string,
    outlineParam?: number,
  ]
  reconnectEdgeToHost: [
    edgeInstanceId: string,
    endpoint: 'start' | 'end',
    hostEdgeInstanceId: string,
    pathParam: number,
  ]
  findInTree: [modelNodeId: string]
  nodeLabelChange: [modelNodeId: string, newLabel: string]
  nodePropertyChange: [modelNodeId: string, key: string, value: unknown]
  edgeTemplatePropsCommit: [modelLinkId: string, edgeInstanceId: string, changes: Record<string, unknown>]
  openDiagram: [diagramId: string]
  openDocument: [fileId: string]
  requestDeleteNodeFromDiagram: [instanceId: string]
  requestEditNote: [instanceId: string]
  requestDeleteLink: [modelLinkId: string, edgeInstanceId?: string]
  paletteVisibleChange: [visible: boolean]
  floatingStyleChange: [style: DiagramStyle]
  floatingRestoreStyle: []
  floatingLabelChange: [modelEntityId: string, label: string]
  floatingBindComponent: [componentId: string]
  floatingExpand: []
  requestAutoLink: [
    sourceModelNodeId: string,
    targetModelNodeId: string,
    sourceInstanceId: string,
    targetInstanceId: string,
    availableRelations: RelationResponse[],
    existingLinksNotOnDiagram: EditorLink[],
  ]
  requestBoundaryAutoLink: [
    sourceModelNodeId: string,
    targetModelNodeId: string,
    sourceInstanceId: string,
    targetInstanceId: string,
    availableRelations: RelationResponse[],
    existingLinksNotOnDiagram: EditorLink[],
  ]
  requestBoundaryDetach: [
    guestModelNodeId: string,
    guestInstanceId: string,
    oldHostModelNodeId?: string | null,
  ]
  requestBoundaryRebind: [
    guestModelNodeId: string,
    guestInstanceId: string,
    newHostModelNodeId: string,
    newHostInstanceId: string,
    oldHostModelNodeId?: string | null,
  ]
  liveCollaborationGesture: [phase: 'block' | 'unblock']
  commentBadgeClick: [payload: { targetType: 'node' | 'edge'; instanceId: string }]
  integrityMarkerClick: [payload: { targetType: 'node' | 'edge'; instanceId: string }]
  integrityRepair: []
  integrityPopoverClose: []
  viewportChange: [viewport: ViewportState]
}>()
const { t } = useI18n()
const { byName: libraryByName, srcFor, ensureLoaded: ensureLibraryIcons } = useLibraryIcons()
void ensureLibraryIcons()

// ── Refs ──
const containerRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const paletteVisible = ref(props.paletteVisible)
const gridVisible = ref(props.gridVisible)
const miniMapVisible = ref(props.miniMapVisible)
const snapEnabled = ref(props.snapEnabled)
const alignEnabled = ref(props.alignEnabled)
const rulersEnabled = ref(props.rulersEnabled)
const lockAnchorsEnabled = ref(props.lockAnchorsEnabled)
const attachToOutlineEnabled = ref(props.attachToOutlineEnabled)
const edgeEditPointsEnabled = ref(props.edgeEditPointsEnabled)

// Toolbar props are synced in the side-effect watches below (grid/snap/outline/…).
// Do not add a second prop→ref watch here: it races those watchers and skips
// setAttachToOutline / setSnapToGrid / etc. via `if (next === local) return`.
const canUndo = ref(false)
const canRedo = ref(false)
/**
 * History undo/redo persist orchestration (suppress flag, dirty stack, canUndo/canRedo).
 * Layout and context-menu edge-type commands must use
 * historyPersist.runWithoutCanvasPersist so papirus persist-from-renderer
 * does not overwrite them with a pre-flush snapshot.
 */
const historyPersist = useDiagramHistoryPersist({
  canUndo,
  canRedo,
  isReadOnly: () => props.readOnly,
  isDiagramDirty: () => Boolean(props.diagramDirty),
  persistHistoryLayoutFromRenderer: opts => persistHistoryLayoutFromRenderer(opts),
  detectLabelChanges: () => detectLabelChanges(),
  detectEdgeLabelChanges: () => detectEdgeLabelChanges(),
  syncEdgeAnchors: opts => syncEdgeAnchors(opts),
})
/** Счётчик для пересчёта экранных координат remote pointer при zoom/pan */
const viewportRev = ref(0)

const floatingStylePanel = ref<FloatingStylePanelTarget | null>(null)
const floatingPanelRev = ref(0)
let floatingPanelClickClient: { x: number; y: number } | null = null

function closeFloatingStylePanel(): void {
  floatingStylePanel.value = null
}

/** Papirus ids of the current single selection, so the toolbar can reopen without a new click. */
function currentFloatingSelectionIds(): string[] {
  const instanceIds = props.selectedInstanceIds ?? []
  if (instanceIds.length > 0) return instanceIds.map(id => `instance-${id}`)
  if (props.selectedEdgeInstanceId) return [`edge-${props.selectedEdgeInstanceId}`]

  const diagram = props.activeDiagram
  if (props.selectedModelNodeIds.length > 0 && diagram) {
    const wanted = new Set(props.selectedModelNodeIds)
    return diagram.parsedAttrs.instances.nodes
      .filter(node => wanted.has(node.modelNodeId))
      .map(node => `instance-${node.id}`)
  }
  if (props.selectedModelLinkId && diagram) {
    return diagram.parsedAttrs.instances.edges
      .filter(edge => edge.modelLinkId === props.selectedModelLinkId)
      .map(edge => `edge-${edge.id}`)
  }
  return []
}

function updateFloatingStylePanel(
  elementIds: string[],
  clientPoint?: { x: number; y: number } | null
): void {
  if (props.readOnly || props.navigationOnlyMode || props.floatingStyleEnabled === false) {
    closeFloatingStylePanel()
    return
  }
  const target = resolveFloatingStylePanelTarget({
    elementIds,
    nodeInstances: props.activeDiagram?.parsedAttrs.instances.nodes ?? [],
    edgeInstances: props.activeDiagram?.parsedAttrs.instances.edges ?? [],
  })
  if (!target) {
    floatingStylePanel.value = null
    return
  }
  const rect = containerRef.value?.getBoundingClientRect()
  target.clickPoint =
    clientPoint && rect
      ? { x: clientPoint.x - rect.left, y: clientPoint.y - rect.top }
      : null
  floatingStylePanel.value = target
}

const floatingStyleData = computed(() => {
  void floatingPanelRev.value
  const target = floatingStylePanel.value
  if (!target) return null
  const diagram = props.activeDiagram

  if (target.kind === 'edge') {
    const edgeInst = diagram?.parsedAttrs.instances.edges.find(item => item.id === target.instanceId)
    if (!edgeInst) return null
    const modelLink = linkById.value.get(edgeInst.modelLinkId)
    const linkTypeName = modelLink
      ? (props.linkTypes?.find(lt => lt.id === modelLink.linkTypeId)?.name ?? '')
      : ''
    return {
      kind: 'edge' as const,
      displayName: linkTypeName,
      modelEntityId: edgeInst.modelLinkId,
      isNote: false,
      isComposite: false,
      style: getEffectiveEdgeStyle(edgeInst),
      componentId: null,
      componentOptions: [] as Array<{ id: string; name: string }>,
      hasOverride: edgeInst.attrs?.isDiagramOnly !== true && Boolean(edgeInst.attrs?.diagramStyle),
    }
  }

  const instance = diagram?.parsedAttrs.instances.nodes.find(item => item.id === target.instanceId)
  if (!instance) return null
  const style = getEffectiveStyle(instance)
  const node = nodeById.value.get(instance.modelNodeId) ?? null
  const notationId = activeNotationId.value
  const componentId = resolveInstanceComponentId({
    instance,
    node,
    notationId,
    components: props.components,
  })
  const componentOptions = node
    ? resolveCompatibleNotationComponents({ node, notationId, components: props.components }).map(
        component => ({ id: component.id, name: component.name })
      )
    : []
  return {
    kind: 'node' as const,
    displayName: getInstanceDisplayName(instance),
    modelEntityId: instance.modelNodeId,
    isNote: isNoteInstance(instance),
    isComposite: resolveDiagramNodeShape(style) === 'composite',
    style,
    componentId,
    componentOptions,
    hasOverride: !isNoteInstance(instance) && Boolean(instance.attrs?.diagramStyle),
  }
})

const floatingContainerSize = computed(() => {
  void viewportRev.value
  const container = containerRef.value
  return {
    width: container?.clientWidth ?? 0,
    height: container?.clientHeight ?? 0,
  }
})

watch(
  () => [
    props.selectedModelNodeIds,
    props.selectedInstanceIds,
    props.selectedModelLinkId,
    props.selectedEdgeInstanceId,
    props.readOnly,
    props.navigationOnlyMode,
    props.floatingStyleEnabled,
  ],
  (next, prev) => {
    const enabled = next[6] !== false
    const wasEnabled = prev ? prev[6] !== false : enabled
    if (props.readOnly || props.navigationOnlyMode || !enabled) {
      closeFloatingStylePanel()
      return
    }
    if (!wasEnabled) {
      updateFloatingStylePanel(currentFloatingSelectionIds())
      return
    }
    const target = floatingStylePanel.value
    if (!target) return
    const matchesSingleSelection =
      target.kind === 'node'
        ? (props.selectedInstanceIds?.length === 1 &&
            props.selectedInstanceIds[0] === target.instanceId) ||
          ((props.selectedInstanceIds?.length ?? 0) === 0 &&
            props.selectedModelNodeIds.length === 1 &&
            props.selectedModelNodeIds[0] === target.modelEntityId)
        : props.selectedEdgeInstanceId === target.instanceId ||
          (!props.selectedEdgeInstanceId && props.selectedModelLinkId === target.modelEntityId)
    if (!matchesSingleSelection) closeFloatingStylePanel()
  },
  { deep: true }
)

watch(floatingStyleData, data => {
  if (floatingStylePanel.value && !data) closeFloatingStylePanel()
})

const floatingPanelAnchor = computed(() => {
  void floatingPanelRev.value
  void viewportRev.value
  const target = floatingStylePanel.value
  const r = renderer
  const container = containerRef.value
  if (!target || !r || !container) return null
  const contRect = container.getBoundingClientRect()

  if (target.kind === 'edge') {
    const edge = r.getEdge(target.papElementId)
    if (!edge) return null
    const onLine = edge.getPointAt?.(0.5)?.point
    const mid =
      edge.path && edge.path.length
        ? edge.path[Math.floor((edge.path.length - 1) / 2)]!
        : null
    const world = onLine ?? mid ?? edge.getLabelPosition()
    if (!world) return null
    const screen = r.worldToScreen(world.x, world.y)
    return anchorAbove({ x: screen.x - contRect.left, y: screen.y - contRect.top }, 16)
  }
  const node = r.getNode(target.papElementId)
  if (!node) return null
  const bounds = node.getBounds()
  const top = r.worldToScreen(bounds.x + bounds.width / 2, bounds.y)
  return anchorAbove({ x: top.x - contRect.left, y: top.y - contRect.top }, 16)
})

const remotePointerScreen = computed((): { left: string; top: string } | null => {
  void viewportRev.value
  const p = props.remoteEditorPointer
  const r = renderer
  const container = containerRef.value
  if (!p?.visible || !r || !container) return null
  const contRect = container.getBoundingClientRect()
  // worldToScreen возвращает координаты уже в системе viewport (включает getBoundingClientRect canvas)
  const pt = r.worldToScreen(p.worldX, p.worldY)
  return {
    left: `${pt.x - contRect.left}px`,
    top: `${pt.y - contRect.top}px`,
  }
})

/** Бейджи комментариев: якорь — правый верхний угол ноды / середина пути связи */
type CommentBadgeVm = {
  key: string
  targetType: 'node' | 'edge'
  instanceId: string
  count: number
  unresolved: number
  left: number
  top: number
}

const commentBadges = computed<CommentBadgeVm[]>(() => {
  void viewportRev.value
  const entries = Object.entries(props.commentCountsByInstance).filter(([, v]) => v > 0)
  const r = renderer
  const container = containerRef.value
  if (!r || !container || !entries.length) return []
  const contRect = container.getBoundingClientRect()
  const badges: CommentBadgeVm[] = []
  for (const [instanceId, rawCount] of entries) {
    const count = Number(rawCount)
    if (!Number.isFinite(count) || count <= 0) continue
    const unresolved = Number(props.commentUnresolvedCountsByInstance[instanceId] ?? 0)
    const papNodeId = `instance-${instanceId}`
    const node = r.getNode(papNodeId)
    if (node) {
      const b = node.getBounds()
      const pt = r.worldToScreen(b.x + b.width, b.y)
      badges.push({
        key: papNodeId,
        targetType: 'node',
        instanceId,
        count,
        unresolved,
        left: pt.x - contRect.left,
        top: pt.y - contRect.top,
      })
      continue
    }
    const path = r.getEdge(`edge-${instanceId}`)?.path
    if (path && path.length) {
      const mid = path[Math.floor((path.length - 1) / 2)]
      const pt = r.worldToScreen(mid.x, mid.y)
      badges.push({
        key: `edge-${instanceId}`,
        targetType: 'edge',
        instanceId,
        count,
        unresolved,
        left: pt.x - contRect.left,
        top: pt.y - contRect.top,
      })
    }
  }
  return badges
})

const INTEGRITY_MARKER_CLEARANCE = 22
const repairedEdgeEnds = new Map<string, { sourceInstanceId: string; targetInstanceId: string }>()

type IntegrityMarkerVm = {
  instanceId: string
  targetType: 'node' | 'edge'
  level: 'error' | 'warning'
  title: string
  left: number
  top: number
}

const integrityMarkerViews = computed<IntegrityMarkerVm[]>(() => {
  void viewportRev.value
  const markers = props.integrityMarkers ?? []
  const r = renderer
  const container = containerRef.value
  if (!r || !container || !markers.length) return []
  const contRect = container.getBoundingClientRect()
  const views: IntegrityMarkerVm[] = []
  for (const marker of markers) {
    if (marker.targetType === 'node') {
      const node = r.getNode(`instance-${marker.instanceId}`)
      if (!node) continue
      const bounds = node.getBounds()
      const pt = r.worldToScreen(bounds.x + bounds.width, bounds.y)
      views.push({
        ...marker,
        left: pt.x - contRect.left,
        top: pt.y - contRect.top - INTEGRITY_MARKER_CLEARANCE,
      })
      continue
    }
    const edge = r.getEdge(`edge-${marker.instanceId}`)
    const onLine = edge?.getPointAt(0.5)?.point
    const path = edge?.path
    const mid = onLine ?? (path?.length ? path[Math.floor((path.length - 1) / 2)] : undefined)
    if (!mid) continue
    const pt = r.worldToScreen(mid.x, mid.y)
    views.push({
      ...marker,
      left: pt.x - contRect.left,
      top: pt.y - contRect.top - INTEGRITY_MARKER_CLEARANCE,
    })
  }
  return views
})

function integrityRepairLabel(
  repair: 'remove-node' | 'remove-edge' | 'realign-edge' | 'dedupe-instance'
): string {
  if (repair === 'realign-edge') return t('models.validationIntegrity.realignEnds')
  if (repair === 'dedupe-instance') return t('models.validationIntegrity.keepOneCopy')
  return t('models.validationIntegrity.removeFromDiagram')
}

const integrityPopoverView = computed(() => {
  const pop = props.integrityPopover
  if (!pop) return null
  const anchor = integrityMarkerViews.value.find(marker => marker.instanceId === pop.instanceId)
  if (!anchor) return null
  return { ...pop, left: anchor.left, top: anchor.top }
})

function dropIntegrityEdge(edgeInstanceId: string): void {
  repairedEdgeEnds.delete(edgeInstanceId)
  renderer?.removeEdge(`edge-${edgeInstanceId}`)
  renderer?.markDirty()
}

function applyIntegrityEdgeEndpoints(
  edgeInstanceId: string,
  sourceInstanceId: string,
  targetInstanceId: string
): void {
  repairedEdgeEnds.set(edgeInstanceId, { sourceInstanceId, targetInstanceId })
  const papEdge = renderer?.getEdge(`edge-${edgeInstanceId}`)
  if (!papEdge) return
  papEdge.from = { nodeId: `instance-${sourceInstanceId}` }
  papEdge.to = { nodeId: `instance-${targetInstanceId}` }
  renderer?.markDirty()
}

const hoverTooltip = ref<{ text: string; x: number; y: number } | null>(null)

function nodeLabelText(node: { label?: unknown }): string {
  const label = node.label
  if (typeof label === 'string') return label
  if (label && typeof label === 'object' && 'text' in label && typeof label.text === 'string') {
    return label.text
  }
  return ''
}

function updateHoverTooltip(clientX: number, clientY: number): void {
  if (!renderer) {
    hoverTooltip.value = null
    return
  }
  const worldPoint = renderer.screenToWorld(clientX, clientY)
  let text: string | undefined
  for (const node of renderer.nodes.values()) {
    if (!node.visible || !node.hitTest(worldPoint)) continue
    text = resolveCanvasTooltipText(
      { label: nodeLabelText(node) },
      node.labelHiddenByOverflow
    )
    break
  }
  hoverTooltip.value = text ? { text, x: clientX, y: clientY } : null
}

function onContainerPointerMove(e: MouseEvent): void {
  props.onRemotePointerTrack?.(e.clientX, e.clientY)
  updateHoverTooltip(e.clientX, e.clientY)
}

function onContainerPointerLeave(): void {
  props.onRemotePointerLeave?.()
  hoverTooltip.value = null
}

const diagramGrid = modelDiagramGridOptions()
const GRID_SIZE = diagramGrid.snapGridSize
const MIN_ZOOM = 0.3
const MAX_ZOOM = 2.5
const DEFAULT_NODE_WIDTH = 160
const DEFAULT_NODE_HEIGHT = 56
const COMPONENT_RADIUS = 8
const EDGE_HIT_TOLERANCE_MIN = 8

let renderer: DiagramRenderer | null = null
let interactionManager: InteractionManager | null = null
let gridOverlay: GridOverlay | null = null
let miniMap: MiniMap | null = null
let rulersOverlay: RulersOverlay | null = null
const selectionSuppress = createSelectionSuppressBox()
let lastActiveDiagramId: string | null = null
/** True after mousedown on the papirus canvas until the matching window mouseup sync. */
let canvasPointerDownForEdgeSync = false
/** Screen point of that mousedown, so a click can be told from a drag. */
let canvasPointerDownPoint: { x: number; y: number } | null = null
/** A gesture already wrote one renderer snapshot; window mouseup must not emit another. */
let rendererSnapshotCommitted = false
/** Removes capture-phase dblclick interceptors registered in initRenderer. */
let removeDiagramDblclickHandlers: (() => void) | null = null
let cleanupRightButtonPan: (() => void) | null = null

function installRightButtonPanFor(
  currentRenderer: DiagramRenderer,
  manager: InteractionManager
): void {
  cleanupRightButtonPan?.()
  cleanupRightButtonPan = null
  const container = containerRef.value
  if (!container) return
  cleanupRightButtonPan = installRightButtonPan(
    container,
    currentRenderer.getCanvas(),
    manager.navigation
  )
}

// While Alt/Option is held during element moves — disable smart align and snap-to-grid;
// releasing Alt restores the previously enabled settings.
let altMoveOverrideActive = false
let altOverrideListenersBound = false

function applyAltMoveOverride(active: boolean): void {
  if (altMoveOverrideActive === active) return
  altMoveOverrideActive = active
  if (!interactionManager) return
  const snap = active ? false : snapEnabled.value
  const align = active ? false : alignEnabled.value
  interactionManager.drag.setSnapToGrid(snap)
  interactionManager.drag.setAlignmentEnabled(align)
  interactionManager.resize.setSnapToGrid(snap)
  interactionManager.connection.setSnapToGrid(snap)
}

const onWindowAltKeyDown = (event: KeyboardEvent): void => {
  if (event.key === 'Alt') applyAltMoveOverride(true)
}

const onWindowAltKeyUp = (event: KeyboardEvent): void => {
  if (event.key === 'Alt') applyAltMoveOverride(false)
}

const onWindowBlur = (): void => applyAltMoveOverride(false)

function bindAltMoveOverrideEvents(): void {
  if (altOverrideListenersBound) return
  altOverrideListenersBound = true
  window.addEventListener('keydown', onWindowAltKeyDown)
  window.addEventListener('keyup', onWindowAltKeyUp)
  window.addEventListener('blur', onWindowBlur)
}

function unbindAltMoveOverrideEvents(): void {
  if (!altOverrideListenersBound) return
  altOverrideListenersBound = false
  window.removeEventListener('keydown', onWindowAltKeyDown)
  window.removeEventListener('keyup', onWindowAltKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  applyAltMoveOverride(false)
}

const viewportControls = useDiagramViewportControls({
  getRenderer: () => renderer,
  getInteraction: () => interactionManager,
  getContainerEl: () => containerRef.value,
  persistViewport: (diagramId, _r) => {
    if (renderer) persistDiagramViewport(diagramId, renderer)
  },
  flushPersistViewport: diagramId => flushPersistDiagramViewport(diagramId),
  restoreViewport: (diagramId, _r) =>
    renderer ? restoreDiagramViewport(diagramId, renderer) : false,
  gridVisible,
  miniMapVisible,
  snapEnabled,
  alignEnabled,
  rulersEnabled,
  lockAnchorsEnabled,
  getGridOverlay: () => gridOverlay,
  getMiniMap: () => miniMap,
  getRulersOverlay: () => rulersOverlay,
  onLockAnchorsToggled: enabled => {
    if (!enabled) clearLockedPortsFromRendererEdges()
  },
})
const {
  safePersistViewport,
  flushViewport,
  safeRestoreViewport,
  getCanvasCenter,
  zoomIn,
  zoomOut,
  resetView,
  fitToView,
  getViewport,
  setViewport,
  toggleGrid,
  getGridVisible,
  toggleMiniMap,
  getMiniMapVisible,
  toggleSnap,
  getSnapEnabled,
  toggleAlign,
  getAlignEnabled,
  toggleRulers,
  getRulersEnabled,
  toggleLockAnchors,
  getLockAnchorsEnabled,
} = viewportControls

// Maps: papirus element ID → model entity
const nodeIdToInstance = new Map<string, { modelNodeId: string; instanceId: string }>()
const edgeIdToInstance = new Map<string, { modelLinkId: string; edgeId: string }>()

const selectionBridge = useDiagramSelectionBridge({
  suppressSelectionEvent: selectionSuppress,
  getSelection: () =>
    interactionManager
      ? {
          selectedIds: interactionManager.selection.selectedIds,
          selectMultiple: ids => interactionManager!.selection.selectMultiple(ids),
          clearSelection: () => interactionManager!.selection.clearSelection(),
          select: id => interactionManager!.selection.select(id),
        }
      : null,
  getElement: id => renderer?.getNode(id) ?? renderer?.getEdge(id) ?? null,
  nodeIdToInstance,
  edgeIdToInstance,
  expandToAllLinkEdges: () => edgeEditPointsEnabled.value,
})

/** Last display-name we pushed onto a papirus node from syncDiagram (editable label / composite name). */
const syncedNodeNameByPapId = new Map<string, string>()
/** Outer composite shape fingerprint last applied (shapeType / outline / slice / radius). */
const compositeOuterShapeKeyByPapId = new Map<string, string>()

// ── Computed ──
const nodeById = computed(() => new Map(props.nodes.map(node => [node.id, node])))
const activeNotationId = computed(() => props.activeDiagram?.notationId ?? null)

const instanceNodes = computed(() => props.activeDiagram?.parsedAttrs.instances.nodes ?? [])
const instanceEdges = computed(() => props.activeDiagram?.parsedAttrs.instances.edges ?? [])

const componentDiagramStyleById = computed(() => {
  const notationId = activeNotationId.value
  const map = new Map<string, DiagramStyle | undefined>()
  if (!notationId) return map
  for (const component of props.components) {
    if (component.notationId !== notationId) continue
    const parsedAttrs = parseEntityAttrs(component.attrs ?? null)
    map.set(component.id, parsedAttrs.diagramStyle)
  }
  return map
})

const linkById = computed(() => new Map(props.links.map(l => [l.id, l])))

const relationDiagramStyleById = computed(() => {
  const notationId = activeNotationId.value
  const map = new Map<string, DiagramStyle | undefined>()
  if (!notationId) return map
  for (const rel of props.relations) {
    if (rel.notationId !== notationId) continue
    const parsed = parseEntityAttrs(rel.attrs ?? null)
    map.set(rel.id, parsed.diagramStyle)
  }
  return map
})

const getBoundRelationStyle = (modelLinkId: string): DiagramStyle | undefined => {
  const link = linkById.value.get(modelLinkId)
  const notationId = activeNotationId.value
  if (!link || !notationId) return undefined
  const relationId = link.parsedAttrs.notationRelations[notationId]?.relationId
  if (!relationId) return undefined
  return relationDiagramStyleById.value.get(relationId)
}

const getBoundRelation = (modelLinkId: string): RelationResponse | undefined => {
  const link = linkById.value.get(modelLinkId)
  const notationId = activeNotationId.value
  if (!link || !notationId) return undefined
  const relationId = link.parsedAttrs.notationRelations[notationId]?.relationId
  if (!relationId) return undefined
  return props.relations.find(r => r.id === relationId)
}

const hasGroupProperty = (relation: RelationResponse | undefined): boolean => {
  if (!relation) return false
  return hasSystemBooleanDefault(parseEntityAttrs(relation.attrs ?? null).customProperties, 'group')
}

const hasBoundaryProperty = (relation: RelationResponse | undefined): boolean => {
  if (!relation) return false
  return hasSystemBooleanDefault(
    parseEntityAttrs(relation.attrs ?? null).customProperties,
    'boundary',
  )
}

const isTargetInsideSource = (
  sourceInstanceId: string,
  targetInstanceId: string
): boolean => {
  const sourceInst = instanceNodes.value.find(i => i.id === sourceInstanceId)
  const targetInst = instanceNodes.value.find(i => i.id === targetInstanceId)
  if (!sourceInst || !targetInst) return false

  const sourceDims = getInstanceDimensions(sourceInst)
  const targetDims = getInstanceDimensions(targetInst)

  const sourceLeft = sourceInst.x
  const sourceRight = sourceInst.x + sourceDims.width
  const sourceTop = sourceInst.y
  const sourceBottom = sourceInst.y + sourceDims.height

  const targetLeft = targetInst.x
  const targetRight = targetInst.x + targetDims.width
  const targetTop = targetInst.y
  const targetBottom = targetInst.y + targetDims.height

  // Check if target is fully inside source
  return (
    targetLeft >= sourceLeft &&
    targetRight <= sourceRight &&
    targetTop >= sourceTop &&
    targetBottom <= sourceBottom
  )
}

const shouldSkipEdgeRendering = (edge: DiagramEdgeInstance): boolean => {
  // Self-loops are never "nested containment" — keep Aggregation/Composition visible
  // even when the relation has group=true (bounds equality would otherwise hide them).
  if (edge.sourceInstanceId === edge.targetInstanceId) return false
  const relation = getBoundRelation(edge.modelLinkId)
  if (hasBoundaryProperty(relation)) {
    const guestInst =
      instanceNodes.value.find(item => item.id === edge.targetInstanceId) ??
      instanceNodes.value.find(item => item.id === edge.sourceInstanceId)
    return shouldHideBoundaryEdge({
      sourceInstanceId: edge.sourceInstanceId,
      targetInstanceId: edge.targetInstanceId,
      attach: parseBoundaryAttach(guestInst?.attrs?.boundaryAttach),
    })
  }
  if (!hasGroupProperty(relation)) return false
  return isTargetInsideSource(edge.sourceInstanceId, edge.targetInstanceId)
}

// ── Group drag state ──
let groupDragData: {
  leaderPapNodeId: string
  followerIds: string[]
  startPositions: Map<string, { x: number; y: number }>
  /** Papirus edge id → control points at drag start (both endpoints inside the group) */
  innerEditablePolylineControlPoints: Map<string, { x: number; y: number }[]>
} | null = null

const isNodeGroupingEnabled = (papNodeId: string): boolean => {
  const entity = nodeIdToInstance.get(papNodeId)
  if (!entity) return false
  const notationId = activeNotationId.value
  if (!notationId) return false
  const node = nodeById.value.get(entity.modelNodeId)
  if (!node) return false
  const instance = instanceNodes.value.find(item => item.id === entity.instanceId)
  const componentId = resolveInstanceComponentId({
    instance: instance ?? null,
    node,
    notationId,
    components: props.components,
  })
  if (!componentId) return false
  const component = props.components.find(c => c.id === componentId)
  if (!component) return false
  return hasSystemBooleanDefault(parseEntityAttrs(component.attrs ?? null).customProperties, 'group')
}

const componentHasSystemBoolean = (papNodeId: string, name: string): boolean => {
  const entity = nodeIdToInstance.get(papNodeId)
  if (!entity) return false
  const componentId = getComponentIdForInstance(entity.modelNodeId, entity.instanceId)
  if (!componentId) return false
  const component = props.components.find(item => item.id === componentId)
  if (!component) return false
  return hasSystemBooleanDefault(parseEntityAttrs(component.attrs ?? null).customProperties, name)
}

const isBoundaryGuest = (papNodeId: string): boolean => componentHasSystemBoolean(papNodeId, 'boundary')
const isBoundaryHost = (papNodeId: string): boolean =>
  componentHasSystemBoolean(papNodeId, 'boundaryAllow')

const getNodeBounds = (papNodeId: string): { x: number; y: number; width: number; height: number } | null => {
  if (!renderer) return null
  const papNode = renderer.getNode(papNodeId)
  if (!papNode) return null
  return {
    x: papNode.x,
    y: papNode.y,
    width: papNode.width,
    height: papNode.height
  }
}

const isNodeFullyInside = (
  innerPapNodeId: string,
  outerPapNodeId: string
): boolean => {
  const inner = getNodeBounds(innerPapNodeId)
  const outer = getNodeBounds(outerPapNodeId)
  if (!inner || !outer) return false

  return (
    inner.x >= outer.x &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y >= outer.y &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

const findBoundaryGuestPapIds = (hostPapNodeId: string): string[] => {
  const hostEntity = nodeIdToInstance.get(hostPapNodeId)
  if (!hostEntity || !renderer) return []
  const guests: string[] = []
  for (const instance of instanceNodes.value) {
    const attach = parseBoundaryAttach(instance.attrs?.boundaryAttach)
    if (attach?.hostInstanceId !== hostEntity.instanceId) continue
    const papId = `instance-${instance.id}`
    if (renderer.getNode(papId)) guests.push(papId)
  }
  return guests
}

const rePinBoundaryGuests = (hostPapNodeId: string): void => {
  if (!renderer) return
  const host = renderer.getNode(hostPapNodeId)
  if (!host) return
  for (const guestPapId of findBoundaryGuestPapIds(hostPapNodeId)) {
    const guest = renderer.getNode(guestPapId)
    const entity = nodeIdToInstance.get(guestPapId)
    if (!guest || !entity) continue
    const instance = instanceNodes.value.find(item => item.id === entity.instanceId)
    const attach = parseBoundaryAttach(instance?.attrs?.boundaryAttach)
    if (!attach) continue
    placeGuestCenterAt(guest, host.getConnectionPointAtOutlineParam(attach.param))
  }
}

const rePinAllBoundaryGuests = (): void => {
  if (!renderer) return
  const hostPapIds = new Set<string>()
  for (const instance of instanceNodes.value) {
    const attach = parseBoundaryAttach(instance.attrs?.boundaryAttach)
    if (attach) hostPapIds.add(`instance-${attach.hostInstanceId}`)
  }
  for (const hostPapId of hostPapIds) {
    rePinBoundaryGuests(hostPapId)
  }
}

const startGroupDrag = (leaderPapNodeId: string) => {
  const contained =
    renderer && isNodeGroupingEnabled(leaderPapNodeId)
      ? collectNestedGroupFollowers({
          leaderId: leaderPapNodeId,
          ids: Array.from(renderer.nodes.keys()),
          boundsOf: getNodeBounds,
          isGroupingEnabled: isNodeGroupingEnabled,
        })
      : []
  const guests = new Set<string>()
  for (const hostId of [leaderPapNodeId, ...contained]) {
    if (hostId === leaderPapNodeId || isNodeGroupingEnabled(hostId)) {
      for (const guestId of findBoundaryGuestPapIds(hostId)) {
        guests.add(guestId)
      }
    }
  }
  const followers = [...new Set([...contained, ...guests])]
  if (followers.length === 0) {
    groupDragData = null
    return
  }
  const startPositions = new Map<string, { x: number; y: number }>()
  for (const id of [leaderPapNodeId, ...followers]) {
    const bounds = getNodeBounds(id)
    if (bounds) {
      startPositions.set(id, { x: bounds.x, y: bounds.y })
    }
  }

  const groupNodeIds = new Set<string>([leaderPapNodeId, ...followers])
  const innerEditablePolylineControlPoints = new Map<string, { x: number; y: number }[]>()
  if (renderer) {
    for (const [, papEdge] of renderer.edges) {
      if (!papEdge.hasEditableControlPoints()) continue
      const fromId = papEdge.from.nodeId
      const toId = papEdge.to.nodeId
      if (!fromId || !toId || !groupNodeIds.has(fromId) || !groupNodeIds.has(toId)) {
        continue
      }
      const cps = papEdge.controlPoints
      if (!cps?.length) continue
      innerEditablePolylineControlPoints.set(
        papEdge.id,
        cps.map(p => ({ x: p.x, y: p.y }))
      )
    }
  }

  groupDragData = {
    leaderPapNodeId,
    followerIds: followers,
    startPositions,
    innerEditablePolylineControlPoints,
  }
}

/**
 * Papirus moves only the group leader; followers and inner editable-polylines must follow
 * the leader’s total offset from drag start (not the per-frame `drag` delta).
 */
const syncGroupDragFromLeader = (): void => {
  if (!groupDragData || !renderer) return
  const leader = renderer.getNode(groupDragData.leaderPapNodeId)
  const leaderStart = groupDragData.startPositions.get(groupDragData.leaderPapNodeId)
  if (!leader || !leaderStart) return

  const dx = leader.x - leaderStart.x
  const dy = leader.y - leaderStart.y

  for (const followerId of groupDragData.followerIds) {
    const papNode = renderer.getNode(followerId)
    const startPos = groupDragData.startPositions.get(followerId)
    if (!papNode || !startPos) continue
    papNode.x = startPos.x + dx
    papNode.y = startPos.y + dy
  }

  for (const [edgeId, initialPoints] of groupDragData.innerEditablePolylineControlPoints) {
    const papEdge = renderer.getEdge(edgeId)
    if (!papEdge || initialPoints.length === 0) continue
    papEdge.controlPoints = initialPoints.map(p => ({ x: p.x + dx, y: p.y + dy }))
  }
}

const endGroupDrag = (): string[] => {
  if (!groupDragData) return []
  const allIds = [groupDragData.leaderPapNodeId, ...groupDragData.followerIds]
  groupDragData = null
  return allIds
}

// ── Auto-link on drop inside container ──
const getNodeArea = (papNodeId: string): number => {
  const bounds = getNodeBounds(papNodeId)
  if (!bounds) return 0
  return bounds.width * bounds.height
}

const findDirectContainer = (innerPapNodeId: string): string | null => {
  if (!renderer) return null
  
  // Находим все контейнеры, внутри которых находится компонент
  const allContainers: string[] = []
  for (const [papNodeId] of renderer.nodes) {
    if (papNodeId === innerPapNodeId) continue
    if (isNodeFullyInside(innerPapNodeId, papNodeId)) {
      allContainers.push(papNodeId)
    }
  }
  
  if (allContainers.length === 0) return null
  
  // Выбираем самый маленький контейнер - это прямой родитель
  // (более маленький контейнер глубже в иерархии)
  return allContainers.reduce((smallest, current) => {
    return getNodeArea(current) < getNodeArea(smallest) ? current : smallest
  }, allContainers[0]!)
}

const getComponentIdForInstance = (
  modelNodeId: string,
  instanceId?: string,
): string | undefined => {
  const notationId = activeNotationId.value
  if (!notationId) return undefined
  const node = nodeById.value.get(modelNodeId)
  if (!node) return undefined
  const instance = instanceId
    ? (instanceNodes.value.find(item => item.id === instanceId) ?? null)
    : null
  return (
    resolveInstanceComponentId({ instance, node, notationId, components: props.components }) ??
    undefined
  )
}

const findRelationsWithSystemBoolean = (
  sourceComponentId: string,
  targetComponentId: string,
  propertyName: string,
): RelationResponse[] => {
  const notationId = activeNotationId.value
  if (!notationId) return []

  const matchingRules = props.relationRules?.filter(rule =>
    rule.fromComponentId === sourceComponentId &&
    rule.toComponentId === targetComponentId
  ) ?? []

  const allowedRelationIds = new Set(matchingRules.map(rule => rule.relationId))

  const result: RelationResponse[] = []
  for (const rel of props.relations) {
    if (rel.notationId !== notationId) continue
    if (!allowedRelationIds.has(rel.id)) continue
    if (hasSystemBooleanDefault(parseEntityAttrs(rel.attrs ?? null).customProperties, propertyName)) {
      result.push(rel)
    }
  }
  return result
}

const findGroupRelations = (
  sourceComponentId: string,
  targetComponentId: string
): RelationResponse[] => findRelationsWithSystemBoolean(sourceComponentId, targetComponentId, 'group')

const findExistingLinksForRelations = (
  sourceModelNodeId: string,
  targetModelNodeId: string,
  relations: RelationResponse[]
): EditorLink[] => {
  const notationId = activeNotationId.value
  if (!notationId) return []
  
  const relationIds = new Set(relations.map(r => r.id))
  return props.links.filter(link => {
    if (link._isDeleted) return false
    if (link.sourceId !== sourceModelNodeId || link.targetId !== targetModelNodeId) {
      return false
    }
    const linkRelationId = link.parsedAttrs.notationRelations[notationId]?.relationId
    return linkRelationId ? relationIds.has(linkRelationId) : false
  })
}

const isLinkOnDiagram = (modelLinkId: string): boolean => {
  return instanceEdges.value.some(edge => edge.modelLinkId === modelLinkId)
}

const tryCreateAutoLink = (draggedPapNodeId: string) => {
  // Проверяем настройку автолинков
  if (!props.autoLinkInGroups) return
  
  const notationId = activeNotationId.value
  if (!notationId || !renderer) return

  const entity = nodeIdToInstance.get(draggedPapNodeId)
  if (!entity) return

  // Находим только прямой контейнер (самый маленький, в который поместили компонент)
  const directContainerPapNodeId = findDirectContainer(draggedPapNodeId)
  if (!directContainerPapNodeId) return

  const targetModelNodeId = entity.modelNodeId
  const targetComponentId = getComponentIdForInstance(targetModelNodeId, entity.instanceId)
  if (!targetComponentId) return

  const containerEntity = nodeIdToInstance.get(directContainerPapNodeId)
  if (!containerEntity) return

  const sourceModelNodeId = containerEntity.modelNodeId
  const sourceComponentId = getComponentIdForInstance(
    sourceModelNodeId,
    containerEntity.instanceId,
  )
  if (!sourceComponentId) return

  // Find all relations with group=true between these component types
  const groupRelations = findGroupRelations(sourceComponentId, targetComponentId)
  if (groupRelations.length === 0) return

  // Find existing links for these relations
  const existingLinks = findExistingLinksForRelations(sourceModelNodeId, targetModelNodeId, groupRelations)

  // Разделяем связи: на диаграмме и не на диаграмме
  const existingLinksOnDiagram = existingLinks.filter(link => isLinkOnDiagram(link.id))
  const existingLinksNotOnDiagram = existingLinks.filter(link => !isLinkOnDiagram(link.id))

  // Если связь уже есть на диаграмме - ничего не делаем
  if (existingLinksOnDiagram.length > 0) {
    return
  }

  // Если связь существует но не на диаграмме - показываем диалог с использованием существующей
  if (existingLinksNotOnDiagram.length > 0) {
    emit('requestAutoLink', 
      sourceModelNodeId,
      targetModelNodeId,
      containerEntity.instanceId,
      entity.instanceId,
      [], // Не нужно выбирать relation
      existingLinksNotOnDiagram
    )
    return
  }

  // Связей нет - нужно создать новую
  emit('requestAutoLink', 
    sourceModelNodeId,
    targetModelNodeId,
    containerEntity.instanceId,
    entity.instanceId,
    groupRelations,
    [] // Нет существующих связей
  )
}

const pendingBoundaryAttachWrites = new Map<string, BoundaryAttach | null>()

const tryCreateBoundaryAutoLink = (hostPapNodeId: string, guestPapNodeId: string): void => {
  const hostEntity = nodeIdToInstance.get(hostPapNodeId)
  const guestEntity = nodeIdToInstance.get(guestPapNodeId)
  if (!hostEntity || !guestEntity) return

  const sourceComponentId = getComponentIdForInstance(hostEntity.modelNodeId, hostEntity.instanceId)
  const targetComponentId = getComponentIdForInstance(guestEntity.modelNodeId, guestEntity.instanceId)
  if (!sourceComponentId || !targetComponentId) return

  const relations = findRelationsWithSystemBoolean(sourceComponentId, targetComponentId, 'boundary')
  if (relations.length === 0) return

  const existingLinks = findExistingLinksForRelations(
    hostEntity.modelNodeId,
    guestEntity.modelNodeId,
    relations,
  )
  if (existingLinks.length > 0) return

  emit(
    'requestBoundaryAutoLink',
    hostEntity.modelNodeId,
    guestEntity.modelNodeId,
    hostEntity.instanceId,
    guestEntity.instanceId,
    relations,
    [],
  )
}

type BoundaryDropResult =
  | { kind: 'none' }
  | { kind: 'slide' }
  | { kind: 'attach'; hostPapId: string; guestPapId: string }
  | {
      kind: 'reattach'
      hostPapId: string
      guestPapId: string
      oldHostModelNodeId: string
    }
  | { kind: 'detach'; guestPapId: string; oldHostModelNodeId?: string }

const readStoredAttach = (guestPapNodeId: string): BoundaryAttach | undefined => {
  const entity = nodeIdToInstance.get(guestPapNodeId)
  if (!entity) return undefined
  const instance = instanceNodes.value.find(item => item.id === entity.instanceId)
  return parseBoundaryAttach(instance?.attrs?.boundaryAttach)
}

const collectBoundaryHostCandidates = (guestPapNodeId: string): OutlineCandidate[] => {
  if (!renderer) return []
  const guest = renderer.getNode(guestPapNodeId)
  if (!guest) return []
  const center = guestCenter(guest)
  const candidates: OutlineCandidate[] = []
  for (const [papId, host] of renderer.nodes) {
    if (papId === guestPapNodeId) continue
    if (!isBoundaryHost(papId)) continue
    const closest = host.getClosestPointOnOutline(center)
    candidates.push({ id: papId, point: closest.point, param: closest.param })
  }
  return candidates
}

const trySnapOrDetachBoundary = (guestPapNodeId: string): BoundaryDropResult => {
  if (!renderer || !isBoundaryGuest(guestPapNodeId)) return { kind: 'none' }
  const guest = renderer.getNode(guestPapNodeId)
  const guestEntity = nodeIdToInstance.get(guestPapNodeId)
  if (!guest || !guestEntity) return { kind: 'none' }

  const previous = readStoredAttach(guestPapNodeId)
  const nearest = pickNearestOutlineHost(guestCenter(guest), collectBoundaryHostCandidates(guestPapNodeId))
  if (nearest) {
    const host = renderer.getNode(nearest.id)
    const hostEntity = nodeIdToInstance.get(nearest.id)
    if (!host || !hostEntity) return { kind: 'none' }
    const point = host.getConnectionPointAtOutlineParam(nearest.param)
    placeGuestCenterAt(guest, point)
    pendingBoundaryAttachWrites.set(guestEntity.instanceId, {
      hostInstanceId: hostEntity.instanceId,
      param: nearest.param,
    })
    if (previous?.hostInstanceId === hostEntity.instanceId) {
      return { kind: 'slide' }
    }
    if (previous) {
      const oldHostInst = instanceNodes.value.find(item => item.id === previous.hostInstanceId)
      return {
        kind: 'reattach',
        hostPapId: nearest.id,
        guestPapId: guestPapNodeId,
        oldHostModelNodeId: oldHostInst?.modelNodeId ?? '',
      }
    }
    return { kind: 'attach', hostPapId: nearest.id, guestPapId: guestPapNodeId }
  }

  if (previous) {
    pendingBoundaryAttachWrites.set(guestEntity.instanceId, null)
    const oldHostInst = instanceNodes.value.find(item => item.id === previous.hostInstanceId)
    return { kind: 'detach', guestPapId: guestPapNodeId, oldHostModelNodeId: oldHostInst?.modelNodeId }
  }
  return { kind: 'none' }
}

const applyPendingBoundaryAttach = (diagramAttrs: DiagramAttrs): boolean => {
  if (pendingBoundaryAttachWrites.size === 0) return false
  let changed = false
  for (const [instanceId, attach] of pendingBoundaryAttachWrites) {
    const node = diagramAttrs.instances.nodes.find(item => item.id === instanceId)
    if (!node) continue
    if (!node.attrs) node.attrs = {}
    if (attach) {
      node.attrs.boundaryAttach = { ...attach }
    } else if (node.attrs.boundaryAttach) {
      delete node.attrs.boundaryAttach
    } else {
      continue
    }
    changed = true
  }
  pendingBoundaryAttachWrites.clear()
  return changed
}

const getEffectiveEdgeStyle = (edgeInst: DiagramEdgeInstance): DiagramStyle | undefined => {
  const instanceStyle =
    edgeInst.attrs?.diagramStyle && typeof edgeInst.attrs.diagramStyle === 'object'
      ? (edgeInst.attrs.diagramStyle as DiagramStyle)
      : undefined
  return mergeEffectiveDiagramStyle(getBoundRelationStyle(edgeInst.modelLinkId), instanceStyle)
}

const getInstanceEdgeLabel = (edgeInst: DiagramEdgeInstance): string | undefined => {
  const raw = edgeInst.attrs?.label
  if (typeof raw === 'string') return raw
  if (raw && typeof raw === 'object' && typeof (raw as { text?: unknown }).text === 'string') {
    return (raw as { text: string }).text
  }
  return undefined
}

function getLinkTypeCustomProperties(linkTypeId: string): CustomProperty[] {
  const linkType = props.linkTypes.find(lt => lt.id === linkTypeId)
  if (!linkType) return []
  return parseEntityAttrs(linkType.attrs ?? null).customProperties.filter(p => !p.system)
}

function getRelationCustomProperties(relation: RelationResponse | undefined): CustomProperty[] {
  if (!relation) return []
  return parseEntityAttrs(relation.attrs ?? null).customProperties.filter(p => !p.system)
}

function getRelationScopedPropertyValues(
  modelLinkId: string,
  edgeInstanceId?: string
): Record<string, unknown> {
  const link = linkById.value.get(modelLinkId)
  const notationId = activeNotationId.value
  if (!link || !notationId) return {}
  const relationId = link.parsedAttrs.notationRelations[notationId]?.relationId
  if (!relationId) return {}
  return getDiagramScopedLinkValues({
    diagram: props.activeDiagram?.parsedAttrs,
    modelLinkId,
    notationId,
    relationId,
    linkAttrsFallback: link.parsedAttrs,
    edgeInstanceId,
  })
}

function buildEdgeDisplayLabel(
  edgeInst: DiagramEdgeInstance,
  modelLink: EditorLink | undefined,
  relation: RelationResponse | undefined,
  ds: DiagramStyle | undefined
): string | TextLabelOptions | undefined {
  return buildModelEdgeDisplayLabel({
    instanceEdgeLabel: getInstanceEdgeLabel(edgeInst),
    relationName: relation?.name,
    ds,
    relationProperties: getRelationCustomProperties(relation),
    linkTypeProperties: modelLink ? getLinkTypeCustomProperties(modelLink.linkTypeId) : [],
    typeValues: modelLink ? { ...modelLink.parsedAttrs.typeProperties } : {},
    relationValues: modelLink
      ? getRelationScopedPropertyValues(modelLink.id, edgeInst.id)
      : {},
  })
}

const getPapEdgeLabelText = (edge: Edge): string =>
  typeof edge.label === 'string'
    ? edge.label
    : (edge.label?.editableText ?? edge.label?.text ?? '')

// ── Style resolution ──
const getBoundComponentStyle = (instance: DiagramNodeInstance): DiagramStyle | undefined => {
  const node = nodeById.value.get(instance.modelNodeId)
  const notationId = activeNotationId.value
  if (!node || !notationId) return undefined
  const componentId = resolveInstanceComponentId({
    instance,
    node,
    notationId,
    components: props.components,
  })
  if (!componentId) return undefined
  return componentDiagramStyleById.value.get(componentId)
}

const getEffectiveStyle = (instance: DiagramNodeInstance): DiagramStyle | undefined => {
  const bound = getBoundComponentStyle(instance)
  let merged: DiagramStyle | undefined
  if (instance.attrs?.diagramStyle && typeof instance.attrs.diagramStyle === 'object') {
    merged = {
      ...(bound ?? {}),
      ...(instance.attrs.diagramStyle as DiagramStyle),
    }
  } else {
    merged = bound
  }
  return withResolvedScaleSlice(merged)
}

const noteTextOrDefault = (instance: DiagramNodeInstance): string =>
  getNoteText(instance, t('diagram.newNote'))

const getInstanceDisplayName = (instance: DiagramNodeInstance): string => {
  if (isNoteInstance(instance)) return noteTextOrDefault(instance)
  if (isContainerInstance(instance)) return getContainerLabel(instance)
  if (isEdgeAnchorInstance(instance)) return ''
  return nodeById.value.get(instance.modelNodeId)?.name ?? 'Node'
}

const getInstanceDimensions = (instance: {
  modelNodeId: string
  width?: number
  height?: number
  attrs?: Record<string, unknown>
}) => {
  const full = instance as DiagramNodeInstance
  const ds = full.attrs?.diagramStyle
    ? getEffectiveStyle(full)
    : getBoundComponentStyle(full)
  return {
    width: instance.width ?? (typeof ds?.width === 'number' ? ds.width : DEFAULT_NODE_WIDTH),
    height: instance.height ?? (typeof ds?.height === 'number' ? ds.height : DEFAULT_NODE_HEIGHT),
  }
}

const getComponentMinDimensions = (instance: DiagramNodeInstance) => {
  const ds = getBoundComponentStyle(instance)
  return {
    width: typeof ds?.width === 'number' ? ds.width : DEFAULT_NODE_WIDTH,
    height: typeof ds?.height === 'number' ? ds.height : DEFAULT_NODE_HEIGHT,
  }
}

function applyTransformLock(node: DiagramNode, instance: DiagramNodeInstance): void {
  node.resizeHandlesEnabled = getEffectiveStyle(instance)?.lockTransform !== true
}

const getInstanceArea = (instance: DiagramNodeInstance): number => {
  const { width, height } = getInstanceDimensions(instance)
  return width * height
}

const getInstanceZIndex = (instance: DiagramNodeInstance): number | null => {
  const raw = instance.attrs?.zIndex
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw
  }
  return null
}

const sortInstancesByZLayer = (instances: DiagramNodeInstance[]): DiagramNodeInstance[] =>
  [...instances].sort((a, b) => {
    const areaDiff = getInstanceArea(b) - getInstanceArea(a)
    if (areaDiff !== 0) return areaDiff
    const aSelected = props.selectedModelNodeIds.includes(a.modelNodeId)
    const bSelected = props.selectedModelNodeIds.includes(b.modelNodeId)
    if (aSelected !== bSelected) return aSelected ? 1 : -1
    const aZ = getInstanceZIndex(a)
    const bZ = getInstanceZIndex(b)
    if (aZ != null && bZ != null && aZ !== bZ) return aZ - bZ
    if (aZ != null && bZ == null) return 1
    if (aZ == null && bZ != null) return -1
    return a.id.localeCompare(b.id)
  })

const reorderRendererNodesBySize = (orderedInstances: DiagramNodeInstance[]) => {
  if (!renderer) return
  const nodesMap = renderer.nodes as Map<string, DiagramNode>
  const orderedNodeIds = orderedInstances.map(instance => `instance-${instance.id}`)
  const orderedNodes: DiagramNode[] = []
  const orderedIdSet = new Set(orderedNodeIds)

  for (const nodeId of orderedNodeIds) {
    const node = nodesMap.get(nodeId)
    if (node) orderedNodes.push(node)
  }

  // Preserve any non-instance nodes (if ever added) after managed nodes.
  for (const [nodeId, node] of nodesMap) {
    if (!orderedIdSet.has(nodeId)) orderedNodes.push(node)
  }

  const currentOrder = Array.from(nodesMap.keys())
  const nextOrder = orderedNodes.map(node => node.id)
  const sameOrder =
    currentOrder.length === nextOrder.length &&
    currentOrder.every((id, index) => id === nextOrder[index])

  if (sameOrder) return

  nodesMap.clear()
  for (const node of orderedNodes) {
    nodesMap.set(node.id, node)
  }
}

function getNodeScopedPropertyValues(
  modelNodeId: string,
  nodeInstanceId?: string
): Record<string, unknown> {
  const node = nodeById.value.get(modelNodeId)
  const notationId = activeNotationId.value
  const typeProps = node ? { ...node.parsedAttrs.typeProperties } : {}
  if (!node || !notationId) return typeProps
  const componentId = getComponentIdForInstance(modelNodeId, nodeInstanceId)
  if (!componentId) return typeProps
  const diagramScoped = getDiagramScopedNodeValues({
    diagram: props.activeDiagram?.parsedAttrs,
    modelNodeId,
    notationId,
    componentId,
    nodeAttrsFallback: node.parsedAttrs,
    instanceId: nodeInstanceId,
  })
  return { ...typeProps, ...diagramScoped }
}

/** Только scoped-значения компонента нотации (без typeProperties), для шаблона `${prop}`. */
function getComponentScopedPropertyValuesOnly(
  modelNodeId: string,
  nodeInstanceId?: string
): Record<string, unknown> {
  const node = nodeById.value.get(modelNodeId)
  const notationId = activeNotationId.value
  if (!node || !notationId) return {}
  const componentId = getComponentIdForInstance(modelNodeId, nodeInstanceId)
  if (!componentId) return {}
  return getDiagramScopedNodeValues({
    diagram: props.activeDiagram?.parsedAttrs,
    modelNodeId,
    notationId,
    componentId,
    nodeAttrsFallback: node.parsedAttrs,
    instanceId: nodeInstanceId,
  })
}

function getNodeTypeCustomProperties(modelNodeId: string): CustomProperty[] {
  const node = nodeById.value.get(modelNodeId)
  if (!node) return []
  const nodeType = props.nodeTypes.find(nt => nt.id === node.nodeTypeId)
  if (!nodeType) return []
  return parseEntityAttrs(nodeType.attrs ?? null).customProperties.filter(p => !p.system)
}

function getNodeComponentCustomProperties(
  modelNodeId: string,
  nodeInstanceId?: string,
): CustomProperty[] {
  const node = nodeById.value.get(modelNodeId)
  const notationId = activeNotationId.value
  if (!node || !notationId) return []
  const componentId = getComponentIdForInstance(modelNodeId, nodeInstanceId)
  if (!componentId) return []
  const component = props.components.find(c => c.id === componentId)
  if (!component) return []
  return parseEntityAttrs(component.attrs ?? null).customProperties.filter(p => !p.system)
}

function buildInteractiveBadgeIconUrl(materialIconName: string): string {
  const allowed = getInteractiveBadgeIconIds()
  const name = allowed.includes(materialIconName) ? materialIconName : DEFAULT_INTERACTIVE_BADGE_ICON
  return `/icons/${name}.svg`
}

function getInteractiveBadgesForInstance(instance: DiagramNodeInstance): Array<{ id: string; iconUrl: string }> {
  const node = nodeById.value.get(instance.modelNodeId)
  const notationId = activeNotationId.value
  if (!node || !notationId) return []
  const componentId = resolveInstanceComponentId({
    instance,
    node,
    notationId,
    components: props.components,
  })
  if (!componentId) return []
  const component = props.components.find(c => c.id === componentId)
  if (!component) return []
  const customProperties = parseEntityAttrs(component.attrs ?? null).customProperties
  const scopedValues = getNodeScopedPropertyValues(instance.modelNodeId, instance.id)
  const result: Array<{ id: string; iconUrl: string }> = []
  for (const prop of customProperties) {
    if (!prop.interactive) continue
    if (
      !isCustomPropertyValueFilled(
        scopedValues[prop.id] ?? scopedValues[prop.name],
        prop.type,
      )
    ) {
      continue
    }
    result.push({
      id: prop.id,
      iconUrl: buildInteractiveBadgeIconUrl(prop.interactiveIcon ?? DEFAULT_INTERACTIVE_BADGE_ICON),
    })
  }
  return result
}

function buildNodeLabel(
  name: string,
  ds?: DiagramStyle,
  modelNodeId?: string,
  nodeInstanceId?: string
): string | TextLabelOptions | undefined {
  if (ds?.showLabel === false) {
    return undefined
  }

  const hasTemplate = !!ds?.labelTemplate
  let displayText = name
  if (hasTemplate && modelNodeId) {
    const node = nodeById.value.get(modelNodeId)
    const typeProps = getNodeTypeCustomProperties(modelNodeId)
    const compProps = getNodeComponentCustomProperties(modelNodeId, nodeInstanceId)
    const typeValues = node ? { ...node.parsedAttrs.typeProperties } : {}
    const componentValues = getComponentScopedPropertyValuesOnly(modelNodeId, nodeInstanceId)
    displayText = resolveDiagramNodeLabelTemplate(ds!.labelTemplate!, name, {
      typeProperties: typeProps,
      typeValues,
      componentProperties: compProps,
      componentValues,
    })
  }

  const labelInset = ds?.labelInset
  const hasStyle = !!(
    ds?.labelColor ||
    ds?.labelOpacity != null ||
    ds?.labelFontSize ||
    labelInset != null ||
    ds?.labelAlign ||
    ds?.labelVerticalAlign
  )

  if (!hasStyle && !hasTemplate) {
    return displayText
  }
  const opts: TextLabelOptions = { text: displayText }
  if (hasTemplate) {
    opts.editableText = name
  }
  const style: TextStyle = {}
  if (ds?.labelColor) style.color = ds.labelColor
  if (ds?.labelOpacity != null) style.opacity = ds.labelOpacity
  if (ds?.labelFontSize) style.fontSize = ds.labelFontSize
  if (ds?.labelAlign) style.align = ds.labelAlign as TextStyle['align']
  if (ds?.labelVerticalAlign)
    style.verticalAlign = ds.labelVerticalAlign as TextStyle['verticalAlign']
  if (Object.keys(style).length) opts.style = style
  if (labelInset != null) opts.inset = labelInset
  return opts
}

function resolveInstanceStyle(instance: DiagramNodeInstance, ds?: DiagramStyle) {
  const dims = getInstanceDimensions(instance)
  const style: Record<string, unknown> = {
    fillColor: ds?.fillColor ?? '#ffffff',
    strokeColor: ds?.strokeColor ?? '#d1d5db',
    strokeWidth: ds?.strokeWidth ?? 1,
  }
  if (ds?.fillOpacity != null) style.fillOpacity = ds.fillOpacity
  if (ds?.strokeOpacity != null) style.strokeOpacity = ds.strokeOpacity
  if (ds?.opacity != null) style.opacity = ds.opacity
  if (ds?.lineDash) style.lineDash = ds.lineDash
  return {
    width: dims.width,
    height: dims.height,
    style,
    cornerRadius: ds?.cornerRadius ?? COMPONENT_RADIUS,
  }
}

type InstanceCompositeOptions = {
  content: CContainer
  stylePatch?: Record<string, unknown>
}

function resolveInstanceComposite(
  instance: DiagramNodeInstance,
  ds: DiagramStyle | undefined,
  nodeName: string
): InstanceCompositeOptions | undefined {
  if (resolveDiagramNodeShape(ds) !== 'composite') return undefined

  const componentProperties = getNodeComponentCustomProperties(instance.modelNodeId, instance.id)
  const nodeTypeProperties = getNodeTypeCustomProperties(instance.modelNodeId)
  const nodeEntry = nodeById.value.get(instance.modelNodeId)
  const nodeTypeValues = nodeEntry ? { ...nodeEntry.parsedAttrs.typeProperties } : {}
  const componentValues = getComponentScopedPropertyValuesOnly(instance.modelNodeId, instance.id)

  const baseContent = ds?.compositeContent ?? createDefaultCompositeContent(nodeName)
  const contentWithNameAndIcon = injectCompositeNameAndIcon(baseContent, {
    displayName: nodeName,
    notationIconName: ds?.iconName,
    propertyValues: { ...nodeTypeValues, ...componentValues },
    libraryByName: libraryByName.value,
  })
  const bindingResult = applyStylePropertyBindings(ds, contentWithNameAndIcon, {
    componentProperties,
    componentValues,
    nodeTypeProperties,
    nodeTypeValues,
  })
  return {
    content: deserializeCComponent(bindingResult.content) as unknown as CContainer,
    stylePatch: bindingResult.outerPatch,
  }
}

function isCompositeContentEqual(a: CContainer, b: CContainer): boolean {
  return JSON.stringify(a.serialize()) === JSON.stringify(b.serialize())
}

/** Fingerprint of composite outer geometry (not inner content tree). */
function getCompositeOuterShapeKey(ds?: DiagramStyle): string {
  return JSON.stringify({
    compositeShapeType: ds?.compositeShapeType ?? 'rectangle',
    customShapeId: ds?.customShapeId ?? null,
    customOutline: ds?.customOutline ?? null,
    customScaleSlice: ds?.customScaleSlice ?? null,
    cornerRadius: ds?.cornerRadius ?? 0,
    cornerCut: ds?.cornerCut ?? null,
  })
}

// ── Node creation ──
function createInstanceNode(instance: DiagramNodeInstance): DiagramNode {
  const ds = getEffectiveStyle(instance)
  const visual = resolveInstanceStyle(instance, ds)
  const diffState = props.diffStateByModelNodeId?.[instance.modelNodeId]
  if (diffState) applyDiffOverlayToNodeStyle(visual.style, diffState)
  const shape = resolveDiagramNodeShape(ds)
  const nodeName = getInstanceDisplayName(instance)
  const icon = buildModelNodeIcon(ds, libraryByName.value)
  let specialRectangleShape: 'sticky-note' | 'folder-tab' | undefined
  if (shape === 'rectangle' && isDirectoryNoteInstance(instance)) {
    specialRectangleShape = 'folder-tab'
  } else if (shape === 'rectangle' && isNoteInstance(instance)) {
    specialRectangleShape = 'sticky-note'
  }
  const composite = resolveInstanceComposite(instance, ds, nodeName)

  const node = createDiagramNode({
    id: `instance-${instance.id}`,
    x: instance.x,
    y: instance.y,
    width: visual.width,
    height: visual.height,
    style: visual.style,
    diagramStyle: ds,
    anchorPoints: resolveComponentAnchorPoints(ds),
    contentInset: (ds?.contentInset ?? 0) as unknown as number,
    contentInsetBaseStyle: getBoundComponentStyle(instance),
    badges: getInteractiveBadgesForInstance(instance),
    label: buildNodeLabel(nodeName, ds, instance.modelNodeId, instance.id),
    ...(icon ? { icon } : {}),
    cornerRadius: visual.cornerRadius,
    composite,
    specialRectangleShape,
  })
  applyMinSizeConstraint(node, instance, getComponentMinDimensions)
  applyTransformLock(node, instance)
  return node
}

// ── Sync diagram ──
function syncDiagram() {
  if (!renderer) return
  const currentNodeIds = new Set<string>()
  const currentEdgeIds = new Set<string>()
  nodeIdToInstance.clear()
  edgeIdToInstance.clear()
  repairedEdgeEnds.clear()
  const nextSyncedNames = new Map<string, string>()
  const orderedInstances = sortInstancesByZLayer(instanceNodes.value)

  const edgeAnchorLookup = buildEdgeAnchorLookup(instanceNodes.value)
  const edgeInstanceIds = new Set(instanceEdges.value.map(edge => edge.id))

  // Sync nodes (skip invisible edge-anchors — junctions bind to host edges in Papirus)
  for (const instance of orderedInstances) {
    if (isEdgeAnchorInstance(instance)) continue
    const modelNode = nodeById.value.get(instance.modelNodeId)
    if (!isDiagramOnlyVisualInstance(instance) && (!modelNode || modelNode._isDeleted)) continue

    const papNodeId = `instance-${instance.id}`
    currentNodeIds.add(papNodeId)
    nodeIdToInstance.set(papNodeId, {
      modelNodeId: instance.modelNodeId,
      instanceId: instance.id,
    })
    const nodeName = getInstanceDisplayName(instance)
    if (
      !isNoteInstance(instance) &&
      !isContainerInstance(instance) &&
      !isEdgeAnchorInstance(instance)
    ) {
      nextSyncedNames.set(papNodeId, nodeName)
    }

    const existing = renderer.getNode(papNodeId)
    if (existing) {
      const ds = getEffectiveStyle(instance)
      const expectedShape = resolveDiagramNodeShape(ds)
      const existingShape = getDiagramNodeShape(existing)
      const shouldUseFolderTab = isDirectoryNoteInstance(instance) && expectedShape === 'rectangle'
      const shouldUseStickyNote =
        isNoteInstance(instance) && !isDirectoryNoteInstance(instance) && expectedShape === 'rectangle'
      const needsFolderTabRebuild =
        shouldUseFolderTab && !hasSpecialRectangleShape(existing, 'folder-tab')
      const needsStickyNoteRebuild =
        shouldUseStickyNote && !hasSpecialRectangleShape(existing, 'sticky-note')

      if (expectedShape !== existingShape || needsFolderTabRebuild || needsStickyNoteRebuild) {
        renderer.removeNode(papNodeId)
        renderer.addNode(createInstanceNode(instance))
        if (expectedShape === 'composite') {
          compositeOuterShapeKeyByPapId.set(papNodeId, getCompositeOuterShapeKey(ds))
        } else {
          compositeOuterShapeKeyByPapId.delete(papNodeId)
        }
        continue
      }

      let compositeOptions: InstanceCompositeOptions | undefined
      // Composite content or outer shape may change; rebuild then so resize still keeps selection otherwise.
      if (expectedShape === 'composite' && existing instanceof CompositeNode) {
        compositeOptions = resolveInstanceComposite(instance, ds, nodeName)
        const outerKey = getCompositeOuterShapeKey(ds)
        const contentChanged =
          !!compositeOptions && !isCompositeContentEqual(existing.content, compositeOptions.content)
        const outerChanged = compositeOuterShapeKeyByPapId.get(papNodeId) !== outerKey
        if (contentChanged || outerChanged) {
          renderer.removeNode(papNodeId)
          renderer.addNode(createInstanceNode(instance))
          compositeOuterShapeKeyByPapId.set(papNodeId, outerKey)
          continue
        }
      }

      // Update in-place
      const visual = resolveInstanceStyle(instance, ds)
      const diffState = props.diffStateByModelNodeId?.[instance.modelNodeId]
      if (diffState) applyDiffOverlayToNodeStyle(visual.style, diffState)
      const nextStyle = compositeOptions?.stylePatch
        ? { ...visual.style, ...compositeOptions.stylePatch }
        : visual.style

      existing.x = instance.x
      existing.y = instance.y
      existing.width = visual.width
      existing.height = visual.height
      existing.style = nextStyle
      existing.anchorPoints = resolveComponentAnchorPoints(ds)
      const newLabel = buildNodeLabel(nodeName, ds, instance.modelNodeId, instance.id)
      if (newLabel === undefined) {
        existing.label = undefined
      } else if (typeof newLabel === 'string') {
        existing.label = newLabel
      } else {
        existing.label = new TextLabel(newLabel)
      }
      if ('labelOverflow' in existing || ds?.labelOverflow === 'hide') {
        existing.labelOverflow = ds?.labelOverflow === 'hide' ? 'hide' : 'grow'
      }
      if (existing instanceof RectangleNode) {
        existing.cornerRadius = visual.cornerRadius
      }
      if (
        expectedShape === 'custom' &&
        existing instanceof CustomShapeNode &&
        ds?.customOutline?.length
      ) {
        const segments = ds.customOutline
        const slice = ds.customScaleSlice
        existing.setPathFactory((w, h) => customOutlineToPath2D(segments, w, h, slice))
        existing.setSvgPath((w, h) => customOutlineToSvgPath(segments, w, h, slice))
      }
      if (expectedShape === 'beveled-rectangle' && existing instanceof CustomShapeNode) {
        const cut = resolveCornerCutPx(ds)
        const factory = diagramShapeFactories['beveled-rectangle']
        existing.setPathFactory((w, h) => factory.path(w, h, cut))
        existing.setSvgPath((w, h) => factory.svgPath(w, h, cut))
      }
      existing.icon = buildModelNodeIcon(ds, libraryByName.value)
      ;(existing as DiagramNode & { badges: Array<{ id: string; iconUrl: string }> }).badges =
        getInteractiveBadgesForInstance(instance)
      applyContentInsetFromStyle(existing, ds, getBoundComponentStyle(instance))
      if (ds?.labelPlacement) {
        existing.labelPlacement = ds.labelPlacement
      }
      if (typeof ds?.labelGap === 'number') {
        existing.labelGap = ds.labelGap
      }
      applyMinSizeConstraint(existing, instance, getComponentMinDimensions)
      applyTransformLock(existing, instance)
    } else {
      renderer.addNode(createInstanceNode(instance))
      if (resolveDiagramNodeShape(getEffectiveStyle(instance)) === 'composite') {
        compositeOuterShapeKeyByPapId.set(
          papNodeId,
          getCompositeOuterShapeKey(getEffectiveStyle(instance))
        )
      }
    }
  }

  rePinAllBoundaryGuests()

  // Sync edges
  for (const edge of instanceEdges.value) {
    const modelLink = linkById.value.get(edge.modelLinkId)
    const isDiagramOnlyEdge = edge.attrs?.isDiagramOnly === true
    // Связь помечена удалённой в модели — не рисуем.
    if (!isDiagramOnlyEdge && modelLink?._isDeleted) continue
    // Связи нет в props.links (например poll после удаления на сервере), но ребро ещё в attrs —
    // всё равно рисуем, иначе стрелка пропадает при неизменном JSON диаграммы.

    if (shouldSkipEdgeRendering(edge)) continue

    const papEdgeId = `edge-${edge.id}`
    currentEdgeIds.add(papEdgeId)
    edgeIdToInstance.set(papEdgeId, { modelLinkId: edge.modelLinkId, edgeId: edge.id })

    const sourcePapId = `instance-${edge.sourceInstanceId}`
    const targetPapId = `instance-${edge.targetInstanceId}`
    const hostEdgeExists = (hostEdgeInstanceId: string): boolean =>
      edgeInstanceIds.has(hostEdgeInstanceId) || !!renderer?.getEdge(`edge-${hostEdgeInstanceId}`)
    const existing = renderer.getEdge(papEdgeId)

    const fromOutline = edge.attrs?.fromOutlineParam as number | undefined
    const toOutline = edge.attrs?.toOutlineParam as number | undefined
    const fromEndpoint = resolveDiagramEdgeEndpoint({
      instanceId: edge.sourceInstanceId,
      papNodeId: sourcePapId,
      outlineParam: fromOutline,
      portId:
        (edge.attrs?.fromPortId as string | undefined) ??
        (existing?.from.nodeId ? existing.from.portId : undefined),
      anchorLookup: edgeAnchorLookup,
      hostEdgeExists,
    })
    const toEndpoint = resolveDiagramEdgeEndpoint({
      instanceId: edge.targetInstanceId,
      papNodeId: targetPapId,
      outlineParam: toOutline,
      portId:
        (edge.attrs?.toPortId as string | undefined) ??
        (existing?.to.nodeId ? existing.to.portId : undefined),
      anchorLookup: edgeAnchorLookup,
      hostEdgeExists,
    })
    if (!fromEndpoint || !toEndpoint) continue
    // Node ends must be present on canvas; edge-attached ends use host edge id.
    if (fromEndpoint.nodeId && !currentNodeIds.has(fromEndpoint.nodeId)) continue
    if (toEndpoint.nodeId && !currentNodeIds.has(toEndpoint.nodeId)) continue

    const ds = getEffectiveEdgeStyle(edge)
    const edgeOpts = resolveModelEdgeOptions(ds)
    const linkDiffState =
      props.diffStateByEdgeInstanceId?.[edge.id] ?? props.diffStateByModelLinkId?.[edge.modelLinkId]
    if (linkDiffState) {
      const styleObj = (edgeOpts.style ?? {}) as Record<string, unknown>
      applyDiffOverlayToEdgeStyle(styleObj, linkDiffState)
      edgeOpts.style = styleObj as EdgeStyle
    }
    const edgeLabelConfigRaw = buildEdgeDisplayLabel(
      edge,
      modelLink,
      getBoundRelation(edge.modelLinkId),
      ds
    )
    const edgeLabelText =
      typeof edgeLabelConfigRaw === 'string' ? edgeLabelConfigRaw : edgeLabelConfigRaw?.text
    const edgeLabelBackground = buildModelEdgeLabelBackground(ds)
    let controlPoints = readControlPointsFromAttrs(edge.attrs)
    const seededControlPoints = seedEditablePolylineControlPoints({
      stored: controlPoints,
      existingType: existing?.type,
      nextType: edgeOpts.type,
      renderedPath: existing?.path,
    })
    if (seededControlPoints !== controlPoints) {
      controlPoints = seededControlPoints
      if (!edge.attrs) edge.attrs = {}
      edge.attrs.controlPoints = seededControlPoints.map(point => ({ x: point.x, y: point.y }))
    }

    if (existing) {
      existing.from = fromEndpoint
      existing.to = toEndpoint
      if (edgeOpts.style) existing.style = { ...existing.style, ...edgeOpts.style }
      if (edgeOpts.type) existing.type = edgeOpts.type
      // Explicit marker types (incl. 'none' for note links) disable legacy arrowType heads.
      if (ds?.startMarkerType != null || ds?.endMarkerType != null) {
        existing.arrowType = 'none'
      }
      if (edgeOpts.startMarker !== undefined) existing.startMarker = edgeOpts.startMarker
      if (edgeOpts.endMarker !== undefined) existing.endMarker = edgeOpts.endMarker
      if (!areControlPointsEqual(readControlPointsFromEdge(existing), controlPoints)) {
        ;(existing as unknown as { controlPoints?: Array<{ x: number; y: number }> }).controlPoints =
          controlPoints
      }
      existing.labelOffset = edgeOpts.labelOffset ?? existing.labelOffset
      if (edgeOpts.labelPosition != null) existing.labelPosition = edgeOpts.labelPosition
      if (edgeOpts.labelFollowPath != null) existing.labelFollowPath = edgeOpts.labelFollowPath
      if (edgeOpts.labelLineGap !== undefined) existing.labelLineGap = edgeOpts.labelLineGap
      // Update label in place — assigning a string recreates TextLabel and drops styles.
      if (edgeLabelConfigRaw === undefined) {
        existing.label = undefined
      } else if (existing.label) {
        const nextText =
          typeof edgeLabelConfigRaw === 'string' ? edgeLabelConfigRaw : edgeLabelConfigRaw.text
        existing.label.text = nextText
        if (typeof edgeLabelConfigRaw === 'object' && edgeLabelConfigRaw.editableText !== undefined) {
          existing.label.editableText = edgeLabelConfigRaw.editableText
        }
        existing.label.style = mergeEdgeLabelStyleFromDiagramStyle(
          existing.label.styleOverrides,
          ds
        )
      } else if (typeof edgeLabelConfigRaw === 'object') {
        existing.label = new TextLabel(edgeLabelConfigRaw)
      } else {
        existing.label = edgeLabelConfigRaw
        if (existing.label) {
          existing.label.style = mergeEdgeLabelStyleFromDiagramStyle(
            existing.label.styleOverrides,
            ds
          )
        }
      }
      const inset = ds?.labelInset
      if (existing.label && inset != null) {
        ;(existing.label as unknown as { inset?: unknown }).inset = inset
      }
      existing.lockAnchors = lockAnchorsEnabled.value
      ;(existing as unknown as { labelBackground?: Record<string, unknown> }).labelBackground =
        edgeLabelBackground
    } else {
      const newEdge = new Edge({
        id: papEdgeId,
        from: fromEndpoint,
        to: toEndpoint,
        type: edgeOpts.type ?? 'bezier',
        // Legacy 'single' only when style has no marker types; 'none' must not fall through
        // to Edge's default arrowType ('single') — that drew heads on note/diagram-only links.
        arrowType:
          ds?.startMarkerType != null || ds?.endMarkerType != null ? 'none' : 'single',
        style: edgeOpts.style,
        startMarker: edgeOpts.startMarker,
        endMarker: edgeOpts.endMarker,
        ...(edgeLabelText !== undefined ? { label: edgeLabelText } : {}),
        ...(edgeOpts.labelOffset != null ? { labelOffset: edgeOpts.labelOffset } : {}),
        ...(edgeOpts.labelPosition != null ? { labelPosition: edgeOpts.labelPosition } : {}),
        ...(edgeOpts.labelFollowPath ? { labelFollowPath: true } : {}),
        ...(edgeOpts.labelLineGap !== undefined ? { labelLineGap: edgeOpts.labelLineGap } : {}),
        ...(edgeLabelBackground ? { labelBackground: edgeLabelBackground } : {}),
        ...(controlPoints.length > 0 ? { controlPoints } : {}),
        lockAnchors: lockAnchorsEnabled.value,
      })
      if (newEdge.label) {
        newEdge.label.style = mergeEdgeLabelStyleFromDiagramStyle(
          newEdge.label.styleOverrides,
          ds
        )
        const newInset = ds?.labelInset
        if (newInset != null) {
          ;(newEdge.label as unknown as { inset?: unknown }).inset = newInset
        }
      }
      renderer.addEdge(newEdge)
    }
  }

  // Remove stale nodes and edges
  for (const [id] of renderer.nodes) {
    if (!currentNodeIds.has(id)) {
      renderer.removeNode(id)
      compositeOuterShapeKeyByPapId.delete(id)
    }
  }
  for (const [id] of renderer.edges) {
    if (!currentEdgeIds.has(id)) renderer.removeEdge(id)
  }

  reorderRendererNodesBySize(orderedInstances)
  syncEdgeAnchors({ persist: false, updateRenderer: true })
  syncedNodeNameByPapId.clear()
  for (const [papId, name] of nextSyncedNames) {
    syncedNodeNameByPapId.set(papId, name)
  }
  for (const papId of [...compositeOuterShapeKeyByPapId.keys()]) {
    if (!currentNodeIds.has(papId)) compositeOuterShapeKeyByPapId.delete(papId)
  }
  renderer.markDirty()
  updateSelection()
}

function collectHostEdgeMidpoints(): Map<string, { x: number; y: number }> {
  const midpoints = new Map<string, { x: number; y: number }>()
  if (!renderer) return midpoints
  for (const instance of instanceNodes.value) {
    if (!isEdgeAnchorInstance(instance)) continue
    const hostEdgeId = getHostEdgeInstanceId(instance)
    if (!hostEdgeId || midpoints.has(hostEdgeId)) continue
    const hostEdge = renderer.getEdge(`edge-${hostEdgeId}`)
    if (!hostEdge) continue
    const previousLabelPosition = hostEdge.labelPosition
    const previousLabelOffset = hostEdge.labelOffset
    hostEdge.labelPosition = 0.5
    hostEdge.labelOffset = 0
    const point = hostEdge.getLabelPosition()
    hostEdge.labelPosition = previousLabelPosition
    hostEdge.labelOffset = previousLabelOffset
    if (!point) continue
    midpoints.set(hostEdgeId, { x: point.x, y: point.y })
  }
  return midpoints
}

/**
 * Keep edge-anchor instances on the mid-point of their host edges.
 * @param persist write x/y back into diagram attrs (for dragend / history)
 * @param updateRenderer move papirus nodes immediately during live drag
 */
function syncEdgeAnchors(options: { persist: boolean; updateRenderer: boolean }): void {
  const diagram = props.activeDiagram
  if (!diagram || !renderer) return
  const midpoints = collectHostEdgeMidpoints()
  if (midpoints.size === 0) return

  if (options.updateRenderer) {
    // Junctions bind to host edges in Papirus — resync endpoints instead of moving fake nodes.
    renderer.markContentDirty()
  }

  if (options.persist) {
    const next = cloneDiagramAttrs()
    // cloneDiagramAttrs reads props that may still be pre-drag (parent has not flushed a
    // prior updateDiagram). Re-apply live renderer positions and editable bends so
    // edge-anchor persistence cannot snap moved nodes or polyline bends back.
    applyNodePositionsToDiagram(next, Array.from(nodeIdToInstance.keys()))
    const controlPointsChanged = applyEditablePolylineControlPointChangesToDiagramAttrs(
      next,
      edgeIdToInstance,
      papEdgeId => renderer?.getEdge(papEdgeId)
    )
    const { nodes, changed } = syncEdgeAnchorPositions(next.instances.nodes, midpoints)
    if (changed) {
      next.instances.nodes = nodes
    }
    if (changed || controlPointsChanged) {
      syncEdgePortIds(next)
      emit('updateDiagram', next)
    }
  }
}

// ── Selection sync ──
function updateSelection() {
  if (!renderer || !interactionManager) return
  selectionBridge.syncSelectionFromProps({
    selectedModelNodeIds: props.selectedModelNodeIds,
    selectedInstanceIds: props.selectedInstanceIds,
    selectedModelLinkId: props.selectedModelLinkId,
    selectedEdgeInstanceId: props.selectedEdgeInstanceId,
  })
}

function findTopEdgeAtPointLocal(worldPoint: { x: number; y: number }): Edge | null {
  if (!renderer) return null
  return findTopEdgeAtPoint(
    renderer.edges.values(),
    worldPoint,
    renderer.zoom,
    EDGE_HIT_TOLERANCE_MIN
  ) as Edge | null
}

function handleCanvasClickPrioritizeEdge(event: MouseEvent) {
  if (!renderer || !interactionManager || !props.activeDiagram) return
  if (event.ctrlKey || event.metaKey || event.shiftKey) return
  if (renderer.blocksDiagramPointerAtScreen(event.clientX, event.clientY)) return

  const worldPoint = renderer.screenToWorld(event.clientX, event.clientY)
  const hitEdge = findTopEdgeAtPointLocal(worldPoint)
  if (!hitEdge) return

  // Prevent InteractionManager click handler from re-selecting underlying node.
  event.preventDefault()
  event.stopImmediatePropagation()

  selectionBridge.selectEdgeSuppressingEvent(hitEdge.id)
  updateFloatingStylePanel([hitEdge.id], { x: event.clientX, y: event.clientY })

  emit('selectCanvasElementId', hitEdge.id)
  const edgeEntity = edgeIdToInstance.get(hitEdge.id)
  if (edgeEntity) {
    emit('selectLink', edgeEntity.modelLinkId)
    emit('selectEdgeInstanceId', edgeEntity.edgeId)
  }
}

function handleCanvasPointerDownForEdgeSync(event: MouseEvent) {
  canvasPointerDownForEdgeSync = true
  rendererSnapshotCommitted = false
  canvasPointerDownPoint = { x: event.clientX, y: event.clientY }
  floatingPanelClickClient = { x: event.clientX, y: event.clientY }
}

function renderedEdgeForSnapshot(papEdgeId: string) {
  const edge = renderer?.getEdge(papEdgeId)
  if (!edge) return null
  const entity = edgeIdToInstance.get(papEdgeId)
  const repaired = entity ? repairedEdgeEnds.get(entity.edgeId) : undefined
  const liveFrom = isNodeEdgeEndpoint(edge.from) ? edge.from : undefined
  const liveTo = isNodeEdgeEndpoint(edge.to) ? edge.to : undefined
  const held = repairedEndsForSnapshot(repaired, liveFrom, liveTo)
  if (repaired && !held && entity) repairedEdgeEnds.delete(entity.edgeId)
  return {
    type: edge.type,
    controlPoints: edge.controlPoints,
    labelPosition: edge.labelPosition,
    labelOffset: edge.labelOffset,
    from: held
      ? { nodeId: `instance-${held.sourceInstanceId}` }
      : liveFrom
        ? {
            nodeId: liveFrom.nodeId,
            portId: liveFrom.portId,
            outlineParam: liveFrom.outlineParam,
          }
        : undefined,
    to: held
      ? { nodeId: `instance-${held.targetInstanceId}` }
      : liveTo
        ? {
            nodeId: liveTo.nodeId,
            portId: liveTo.portId,
            outlineParam: liveTo.outlineParam,
          }
        : undefined,
  }
}

function persistCanvasPointerUpEdits() {
  if (props.readOnly || !renderer) return
  const source = props.activeDiagram?.parsedAttrs
  if (!source) return
  const result = buildPointerUpRendererSnapshot({
    source,
    edgeIdToInstance,
    getEdgeByPapId: renderedEdgeForSnapshot,
  })
  if (!result.changed) return
  emit('updateDiagram', result.next)
}

function handleCanvasMouseUpSyncEditablePolyline(event: MouseEvent) {
  // Window mouseup also fires for tree/palette UI clicks. Only flush renderer → attrs
  // when the gesture started on the canvas (drag-end handlers cover release-outside).
  if (!canvasPointerDownForEdgeSync) return
  canvasPointerDownForEdgeSync = false
  const start = canvasPointerDownPoint
  canvasPointerDownPoint = null
  // History change and reconnect already wrote one renderer snapshot. A second
  // clone here still sees pre-flush props and can put the old port back.
  if (rendererSnapshotCommitted) {
    rendererSnapshotCommitted = false
    return
  }
  // A click does not edit the diagram. The full renderer snapshot would write
  // auto-grown sizes, note text and resolved labels and mark a saved diagram dirty.
  if (!canvasPointerMoved(start, { x: event.clientX, y: event.clientY })) return
  persistCanvasPointerUpEdits()
}

function detectEdgeLabelLayoutChanges() {
  if (!renderer) return

  const next = cloneDiagramAttrs()
  const changed = applyEdgeLabelLayoutChangesToDiagramAttrs(
    next,
    edgeIdToInstance,
    papEdgeId => renderer?.getEdge(papEdgeId)
  )
  if (changed) {
    emit('updateDiagram', next)
  }
}

function handleCanvasDoubleClickOpenDirectory(event: MouseEvent) {
  if (!renderer || !props.activeDiagram) return
  if (renderer.blocksDiagramPointerAtScreen(event.clientX, event.clientY)) return
  const worldPoint = renderer.screenToWorld(event.clientX, event.clientY)
  const hitElement = renderer.getElementAtPoint(worldPoint)
  if (!(hitElement instanceof DiagramNode)) return
  const entity = nodeIdToInstance.get(hitElement.id)
  if (!entity) return
  const instance = instanceNodes.value.find(item => item.id === entity.instanceId)
  if (!instance || !isDirectoryNoteInstance(instance)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  emit('findInTree', entity.modelNodeId)
}

// ── Inline editing of composite bound text fields (double click) ──

type CompositeFieldHit = {
  component: CText
  bounds: Bounds
}

/**
 * papirus CContainer caches flex layout in runtime-only fields that are not
 * part of the public typings; we need them to compute the absolute world
 * bounds of a hit text component (to position the inline editor overlay).
 */
type PapirusContainerLayout = {
  _layoutChildren?: CContainer['children'] | null
  _cachedBounds?: Array<{ x: number; y: number; width: number; height: number }> | null
}

function pointInBounds(point: { x: number; y: number }, bounds: Bounds): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  )
}

/**
 * Mirrors papirus hit-testing (CompositeNode.getComponentAtPoint) but also
 * returns the absolute world bounds of the hit CText — and only for texts
 * bound to a custom property (the engine edits `__name__` itself).
 */
function hitTestCompositeBoundField(
  container: CContainer,
  point: { x: number; y: number },
  bounds: Bounds
): CompositeFieldHit | null {
  if (container.style.visible === false) return null
  const layout = container as unknown as PapirusContainerLayout
  const children = layout._layoutChildren
  const childBounds = layout._cachedBounds
  if (!children || !childBounds) return null
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i]
    const relative = childBounds[i]
    if (!child || child.style.visible === false || !relative) continue
    const absolute: Bounds = {
      x: bounds.x + relative.x,
      y: bounds.y + relative.y,
      width: relative.width,
      height: relative.height,
    }
    if (child instanceof CContainer) {
      const nested = hitTestCompositeBoundField(child, point, absolute)
      if (nested) return nested
      continue
    }
    if (child instanceof CShape) {
      const content = child.content
      if (content) {
        const pad = normalizeSides(child.padding)
        const borderWidth = child.borderWidth
        const contentBounds: Bounds = {
          x: absolute.x + pad.left + borderWidth,
          y: absolute.y + pad.top + borderWidth,
          width: Math.max(0, absolute.width - pad.left - pad.right - borderWidth * 2),
          height: Math.max(0, absolute.height - pad.top - pad.bottom - borderWidth * 2),
        }
        const nested = hitTestCompositeBoundField(content, point, contentBounds)
        if (nested) return nested
      }
      continue
    }
    if (child instanceof CText) {
      const bindTo = child.bindToProperty
      if (!bindTo || bindTo === BIND_TO_NAME) continue
      if (!pointInBounds(point, absolute)) continue
      return { component: child, bounds: absolute }
    }
  }
  return null
}

function handleCanvasDoubleClickEditCompositeField(event: MouseEvent) {
  if (!renderer || !props.activeDiagram) return
  if (props.readOnly || props.navigationOnlyMode) return
  if (renderer.blocksDiagramPointerAtScreen(event.clientX, event.clientY)) return
  const worldPoint = renderer.screenToWorld(event.clientX, event.clientY)
  const hitElement = renderer.getElementAtPoint(worldPoint)
  if (!(hitElement instanceof CompositeNode)) return
  if (hitElement.usesExternalLabel()) return
  const hit = hitTestCompositeBoundField(
    hitElement.content,
    worldPoint,
    hitElement.getLabelContainerBounds(hitElement.getBounds())
  )
  if (!hit) return
  event.preventDefault()
  event.stopImmediatePropagation()
  startCompositeFieldEditor(hitElement, hit)
}

let activeFieldEditor: HTMLTextAreaElement | null = null

function removeCompositeFieldEditor() {
  activeFieldEditor?.remove()
  activeFieldEditor = null
}

function commitCompositeFieldValue(
  modelNodeId: string,
  instanceId: string | undefined,
  key: string,
  value: string
) {
  const modelNode = nodeById.value.get(modelNodeId)
  const notationId = activeNotationId.value
  const componentId = getComponentIdForInstance(modelNodeId, instanceId)
  if (modelNode && notationId && componentId && props.activeDiagram) {
    const isComponentProp = getNodeComponentCustomProperties(modelNodeId, instanceId).some(
      property => property.name === key
    )
    if (isComponentProp) {
      const next = cloneDiagramAttrs()
      const changed = setDiagramScopedNodeValue({
        diagram: next,
        modelNodeId,
        notationId,
        componentId,
        key,
        value,
        nodeAttrsFallback: modelNode.parsedAttrs,
        instanceId,
      })
      if (changed) emit('updateDiagram', next)
      return
    }
  }
  emit('nodePropertyChange', modelNodeId, key, value)
}

function startCompositeFieldEditor(papNode: CompositeNode, hit: CompositeFieldHit) {
  const entity = nodeIdToInstance.get(papNode.id)
  if (!entity) return
  const key = hit.component.bindToProperty
  if (!key || key === BIND_TO_NAME) return
  if (!renderer) return

  const mergedValues = getNodeScopedPropertyValues(entity.modelNodeId, entity.instanceId)
  const rawValue = mergedValues[key]
  const initialText = rawValue == null ? '' : String(rawValue)

  removeCompositeFieldEditor()
  const zoom = renderer.zoom
  const topLeft = renderer.worldToScreen(hit.bounds.x, hit.bounds.y)
  const fontSize = Math.max(10, Math.min(28, (hit.component.fontSize || 14) * zoom))
  const minHeight = Math.max(24, hit.bounds.height * zoom)

  const textarea = document.createElement('textarea')
  textarea.value = initialText
  textarea.rows = 1
  textarea.spellcheck = false
  textarea.setAttribute('aria-label', `Edit ${key}`)
  textarea.style.cssText = `
    position: fixed;
    left: ${topLeft.x}px;
    top: ${topLeft.y}px;
    width: ${Math.max(60, hit.bounds.width * zoom)}px;
    min-height: ${minHeight}px;
    z-index: 10001;
    padding: 0 2px;
    border: 1px solid #6366f1;
    border-radius: 4px;
    box-shadow: 0 8px 18px rgba(15, 23, 42, 0.15);
    background: #ffffff;
    color: #0f172a;
    font: ${hit.component.fontStyle || 'normal'} ${hit.component.fontWeight || 'normal'} ${fontSize}px/1.3 sans-serif;
    text-align: ${hit.component.align};
    resize: none;
    overflow: hidden;
    outline: none;
  `
  const autoSize = () => {
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.max(minHeight, textarea.scrollHeight)}px`
  }
  let finished = false
  const finish = (commit: boolean) => {
    if (finished) return
    finished = true
    const value = textarea.value
    removeCompositeFieldEditor()
    if (commit && value !== initialText) {
      commitCompositeFieldValue(entity.modelNodeId, entity.instanceId, key, value)
    }
  }
  textarea.addEventListener('input', autoSize)
  textarea.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      finish(false)
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      finish(true)
    }
  })
  textarea.addEventListener('blur', () => finish(true))
  document.body.appendChild(textarea)
  activeFieldEditor = textarea
  autoSize()
  textarea.focus()
  textarea.select()
}

function getCompositeRoleNameText(node: CompositeNode): string | null {
  const visit = (value: unknown): string | null => {
    if (!value || typeof value !== 'object') return null
    const rec = value as Record<string, unknown>

    if (rec.type === 'text' && typeof rec.text === 'string' && rec.bindToProperty === BIND_TO_NAME) {
      return rec.text
    }

    const contentMatch = visit(rec.content)
    if (contentMatch) return contentMatch

    if (Array.isArray(rec.children)) {
      for (const child of rec.children) {
        const nested = visit(child)
        if (nested) return nested
      }
    }
    return null
  }

  return visit(node.content)
}

// ── Inline editing of edge label-template properties (double click) ──

type EdgeTemplatePopoverState = {
  modelLinkId: string
  edgeInstanceId: string
  anchor: { x: number; y: number }
  fields: Array<{ key: string; property: CustomProperty; value: unknown }>
}

const edgeTemplatePopover = ref<EdgeTemplatePopoverState | null>(null)

/** Schema lookup for a `${key}` placeholder; keys outside the schema fall back to a string property. */
function resolveEdgeTemplateFields(
  modelLinkId: string,
  edgeInstanceId: string,
  relationKeys: string[]
): EdgeTemplatePopoverState['fields'] {
  const schema = getRelationCustomProperties(getBoundRelation(modelLinkId))
  const values = getRelationScopedPropertyValues(modelLinkId, edgeInstanceId)
  return relationKeys.map(key => {
    const property =
      schema.find(item => item.name === key) ?? {
        id: `edge-template-placeholder-${key}`,
        name: key,
        type: 'string',
        required: false,
        min: null,
        max: null,
      }
    const rawValue = values[key]
    return { key, property, value: rawValue == null ? '' : rawValue }
  })
}

function openEdgeTemplatePopover(options: {
  modelLinkId: string
  edgeInstanceId: string
  placeholders: EdgeLabelTemplatePlaceholders
  anchorWorld: { x: number; y: number }
}) {
  if (!renderer) return
  const fields = resolveEdgeTemplateFields(
    options.modelLinkId,
    options.edgeInstanceId,
    options.placeholders.relationKeys
  )
  if (fields.length === 0) return
  const screen = renderer.worldToScreen(options.anchorWorld.x, options.anchorWorld.y)
  edgeTemplatePopover.value = {
    modelLinkId: options.modelLinkId,
    edgeInstanceId: options.edgeInstanceId,
    anchor: screen,
    fields,
  }
}

function commitEdgeTemplatePopover(changes: Record<string, unknown>) {
  const state = edgeTemplatePopover.value
  edgeTemplatePopover.value = null
  if (!state) return
  emit('edgeTemplatePropsCommit', state.modelLinkId, state.edgeInstanceId, changes)
}

function cancelEdgeTemplatePopover() {
  edgeTemplatePopover.value = null
}

function handleCanvasDoubleClickEditEdgeTemplateProps(event: MouseEvent) {
  if (!renderer || !props.activeDiagram) return
  if (props.readOnly || props.navigationOnlyMode) return
  if (renderer.blocksDiagramPointerAtScreen(event.clientX, event.clientY)) return

  const worldPoint = renderer.screenToWorld(event.clientX, event.clientY)
  // Papirus polyline editing wins: dblclick near a control point of a selected editable
  // polyline removes that point (ConnectionManager.handleDoubleClick) — never intercept.
  if (hasEdgeControlPointHit(renderer.edges.values(), worldPoint, renderer.zoom)) return

  // Label hit first — same routing as the papirus dblclick handler; the body branch
  // below covers templated edges whose label is hidden or not rendered at all.
  const labelEdge = findEdgeByLabelHit(renderer.edges.values(), worldPoint, renderer.zoom)
  if (labelEdge) {
    const entity = edgeIdToInstance.get(labelEdge.id)
    const edgeInst = entity
      ? props.activeDiagram.parsedAttrs.instances.edges.find(item => item.id === entity.edgeId)
      : undefined
    if (entity && edgeInst) {
      const ds = getEffectiveEdgeStyle(edgeInst)
      const template = ds?.labelTemplate
      // No template → keep the legacy behavior: papirus edits the visual attrs.label.
      if (hasEdgeLabelTemplateText(template)) {
        const placeholders = parseEdgeLabelTemplatePlaceholders(template)
        const route = resolveEdgeTemplateEditRoute(placeholders)
        event.preventDefault()
        event.stopImmediatePropagation()
        if (route.kind === 'popover') {
          openEdgeTemplatePopover({
            modelLinkId: entity.modelLinkId,
            edgeInstanceId: entity.edgeId,
            placeholders,
            anchorWorld: labelEdge.getLabelPosition() ?? worldPoint,
          })
        } else if (route.kind === 'selectLink') {
          // `#{key}` placeholders are edited in the properties panel — select the link.
          emit('selectCanvasElementId', labelEdge.id)
          emit('selectLink', entity.modelLinkId)
          emit('selectEdgeInstanceId', entity.edgeId)
        }
        // route.kind === 'noop' → static template, swallow the double click.
      }
    }
    return
  }

  // Body hit: route a templated edge exactly like a label hit, so the popover opens
  // wherever on the edge the user double-clicks. A single-placeholder template with an
  // empty value renders no label at all (`buildModelEdgeDisplayLabel` → undefined), and
  // the inline editor papirus would open writes into the *visual* label — edits that are
  // discarded on the next sync — so interception must not depend on the label existing.
  const bodyEdge = findTopEdgeAtPointLocal(worldPoint)
  if (!bodyEdge) return
  const entity = edgeIdToInstance.get(bodyEdge.id)
  if (!entity) return
  const edgeInst = props.activeDiagram.parsedAttrs.instances.edges.find(
    item => item.id === entity.edgeId
  )
  if (!edgeInst) return
  const ds = getEffectiveEdgeStyle(edgeInst)
  const template = ds?.labelTemplate
  // No template → keep the legacy behavior: papirus edits the visual attrs.label.
  if (!hasEdgeLabelTemplateText(template)) return
  const placeholders = parseEdgeLabelTemplatePlaceholders(template)
  const route = resolveEdgeTemplateEditRoute(placeholders)
  event.preventDefault()
  event.stopImmediatePropagation()
  if (route.kind === 'popover') {
    openEdgeTemplatePopover({
      modelLinkId: entity.modelLinkId,
      edgeInstanceId: entity.edgeId,
      placeholders,
      anchorWorld: bodyEdge.getLabelPosition() ?? worldPoint,
    })
  } else if (route.kind === 'selectLink') {
    // `#{key}` placeholders are edited in the properties panel — select the link.
    emit('selectCanvasElementId', bodyEdge.id)
    emit('selectLink', entity.modelLinkId)
    emit('selectEdgeInstanceId', entity.edgeId)
  }
  // route.kind === 'noop' → static template, swallow the double click.
}

// ── Detect label changes from inline editing ──
function detectLabelChanges() {
  if (!renderer) return
  const next = cloneDiagramAttrs()
  let diagramOnlyLabelsChanged = false
  const pendingNodeNameChanges = new Map<string, string>()
  for (const [papNodeId, entity] of nodeIdToInstance) {
    const papNode = renderer.getNode(papNodeId)
    if (!papNode) continue
    const labelText =
      typeof papNode.label === 'string'
        ? papNode.label
        : (papNode.label?.editableText ?? papNode.label?.text ?? '')
    const instance = next.instances.nodes.find(item => item.id === entity.instanceId)
    if (instance && isNoteInstance(instance)) {
      if (labelText !== noteTextOrDefault(instance)) {
        if (!instance.attrs) instance.attrs = {}
        instance.attrs.noteText = labelText
        diagramOnlyLabelsChanged = true
      }
      continue
    }
    if (instance && isContainerInstance(instance)) {
      if (applyContainerInlineLabel(instance, labelText)) {
        diagramOnlyLabelsChanged = true
      }
      continue
    }
    if (papNode instanceof CompositeNode) {
      const compositeName = getCompositeRoleNameText(papNode)
      const modelNode = nodeById.value.get(entity.modelNodeId)
      const nextName = typeof compositeName === 'string' ? compositeName.trim() : ''
      const syncedName = syncedNodeNameByPapId.get(papNodeId)
      // Skip if canvas still shows the name we last synced — model may have been renamed in the tree.
      if (syncedName !== undefined && nextName === syncedName) continue
      if (
        modelNode &&
        !pendingNodeNameChanges.has(entity.modelNodeId) &&
        nextName.length > 0 &&
        nextName !== modelNode.name
      ) {
        pendingNodeNameChanges.set(entity.modelNodeId, nextName)
      }
      continue
    }
    const modelNode = nodeById.value.get(entity.modelNodeId)
    const nextName = labelText.trim()
    const syncedName = syncedNodeNameByPapId.get(papNodeId)
    // Skip if canvas still shows the name we last synced — model may have been renamed in the tree.
    if (syncedName !== undefined && nextName === syncedName) continue
    // Never push blank names — server batch-save rejects @NotBlank name.
    if (
      modelNode &&
      !pendingNodeNameChanges.has(entity.modelNodeId) &&
      nextName.length > 0 &&
      nextName !== modelNode.name
    ) {
      pendingNodeNameChanges.set(entity.modelNodeId, nextName)
    }
  }
  for (const [modelNodeId, name] of pendingNodeNameChanges) {
    emit('nodeLabelChange', modelNodeId, name)
    for (const [papId, entity] of nodeIdToInstance) {
      if (entity.modelNodeId === modelNodeId) {
        syncedNodeNameByPapId.set(papId, name)
      }
    }
  }
  if (diagramOnlyLabelsChanged) {
    emit('updateDiagram', next)
  }
}

function detectEdgeLabelChanges() {
  if (!renderer) return

  const next = cloneDiagramAttrs()
  let changed = false

  for (const [papEdgeId, entity] of edgeIdToInstance) {
    const papEdge = renderer.getEdge(papEdgeId)
    if (!papEdge) continue

    const edgeInst = next.instances.edges.find(edge => edge.id === entity.edgeId)
    if (!edgeInst) continue

    const ds = getEffectiveEdgeStyle(edgeInst)
    // Whitespace-only templates are treated as unset (same as buildModelEdgeDisplayLabel).
    if (ds?.labelTemplate?.trim()) continue

    const nextLabel = getPapEdgeLabelText(papEdge).trim()
    const currentLabel = (getInstanceEdgeLabel(edgeInst) ?? '').trim()
    if (nextLabel === currentLabel) continue

    if (!edgeInst.attrs) edgeInst.attrs = {}
    if (nextLabel.length > 0) edgeInst.attrs.label = nextLabel
    else delete edgeInst.attrs.label

    if (Object.keys(edgeInst.attrs).length === 0) {
      delete edgeInst.attrs
    }
    changed = true
  }

  if (changed) {
    syncEdgePortIds(next)
    emit('updateDiagram', next)
  }
}

/**
 * Drop fixed outline attachments from live edges when "attach to outline" is turned off.
 * Stale outlineParam would otherwise win over ports on the next diagram sync.
 */
function clearOutlineParamsFromRendererEdges(): void {
  if (!renderer) return
  let cleared = false
  for (const [, edge] of renderer.edges) {
    if (isNodeEdgeEndpoint(edge.from) && edge.from.outlineParam !== undefined) {
      edge.from = {
        nodeId: edge.from.nodeId,
        ...(edge.from.portId ? { portId: edge.from.portId } : {}),
      }
      cleared = true
    }
    if (isNodeEdgeEndpoint(edge.to) && edge.to.outlineParam !== undefined) {
      edge.to = {
        nodeId: edge.to.nodeId,
        ...(edge.to.portId ? { portId: edge.to.portId } : {}),
      }
      cleared = true
    }
  }
  if (cleared) {
    detectEdgePortChanges()
  }
}

/**
 * Drop fixed side-port attachments when "lock link anchors" is turned off so ends can float
 * toward the opposite node. Also clears persisted fromPortId/toPortId via detectEdgePortChanges.
 */
function clearLockedPortsFromRendererEdges(): void {
  if (!renderer) return
  let cleared = false
  for (const [, edge] of renderer.edges) {
    if (isNodeEdgeEndpoint(edge.from) && edge.from.portId) {
      edge.from = {
        nodeId: edge.from.nodeId,
        ...(edge.from.outlineParam !== undefined
          ? { outlineParam: edge.from.outlineParam }
          : {}),
      }
      cleared = true
    }
    if (isNodeEdgeEndpoint(edge.to) && edge.to.portId) {
      edge.to = {
        nodeId: edge.to.nodeId,
        ...(edge.to.outlineParam !== undefined ? { outlineParam: edge.to.outlineParam } : {}),
      }
      cleared = true
    }
  }
  if (cleared) {
    detectEdgePortChanges()
  }
}

function applyEdgePortChangesToAttrs(next: DiagramAttrs): boolean {
  if (!renderer) return false
  let changed = false

  for (const [papEdgeId, entity] of edgeIdToInstance) {
    const papEdge = renderer.getEdge(papEdgeId)
    if (!papEdge) continue

    const edgeInst = next.instances.edges.find(edge => edge.id === entity.edgeId)
    if (!edgeInst) continue

    // Edge-attached ends keep the diagram instance id (anchor); only node ends remapped.
    const fromNodeId = papEdge.from.nodeId
    const toNodeId = papEdge.to.nodeId
    const nextFromInstanceId =
      fromNodeId && fromNodeId.startsWith('instance-')
        ? fromNodeId.slice('instance-'.length)
        : edgeInst.sourceInstanceId
    const nextToInstanceId =
      toNodeId && toNodeId.startsWith('instance-')
        ? toNodeId.slice('instance-'.length)
        : edgeInst.targetInstanceId
    const nextFromPortId = papEdge.from.portId ?? undefined
    const nextToPortId = papEdge.to.portId ?? undefined
    const nextFromOutline = papEdge.from.outlineParam
    const nextToOutline = papEdge.to.outlineParam
    const currentFromInstanceId = edgeInst.sourceInstanceId
    const currentToInstanceId = edgeInst.targetInstanceId
    const currentFromPortId = edgeInst.attrs?.fromPortId as string | undefined
    const currentToPortId = edgeInst.attrs?.toPortId as string | undefined
    const currentFromOutline = edgeInst.attrs?.fromOutlineParam as number | undefined
    const currentToOutline = edgeInst.attrs?.toOutlineParam as number | undefined

    if (nextFromInstanceId !== currentFromInstanceId) {
      edgeInst.sourceInstanceId = nextFromInstanceId
      changed = true
    }
    if (nextToInstanceId !== currentToInstanceId) {
      edgeInst.targetInstanceId = nextToInstanceId
      changed = true
    }

    const portMatch = nextFromPortId === currentFromPortId && nextToPortId === currentToPortId
    const outlineMatch =
      nextFromOutline === currentFromOutline && nextToOutline === currentToOutline
    if (portMatch && outlineMatch) continue

    // Always mirror renderer endpoint state (including clears). Gating by toolbar flags
    // left stale fromOutlineParam after attach-to-outline was turned off, so reconnect
    // to a port snapped back to the old outline point on the next sync.
    if (!edgeInst.attrs) edgeInst.attrs = {}
    if (nextFromPortId) edgeInst.attrs.fromPortId = nextFromPortId
    else delete edgeInst.attrs.fromPortId
    if (nextToPortId) edgeInst.attrs.toPortId = nextToPortId
    else delete edgeInst.attrs.toPortId
    if (nextFromOutline !== undefined) edgeInst.attrs.fromOutlineParam = nextFromOutline
    else delete edgeInst.attrs.fromOutlineParam
    if (nextToOutline !== undefined) edgeInst.attrs.toOutlineParam = nextToOutline
    else delete edgeInst.attrs.toOutlineParam

    if (Object.keys(edgeInst.attrs).length === 0) {
      delete edgeInst.attrs
    }
    changed = true
  }

  return changed
}

function detectEdgePortChanges() {
  if (!renderer) return

  const next = cloneDiagramAttrs()
  if (applyEdgePortChangesToAttrs(next)) {
    emit('updateDiagram', next)
  }
}

function detectEditablePolylineControlPointChanges() {
  if (!renderer) return

  const next = cloneDiagramAttrs()
  const changed = applyEditablePolylineControlPointChangesToDiagramAttrs(
    next,
    edgeIdToInstance,
    papEdgeId => renderer?.getEdge(papEdgeId)
  )

  if (changed) {
    emit('updateDiagram', next)
  }
}

function setEdgeTypeFromContext(edgeInstanceId: string, edgeType: EdgePathType) {
  const before = cloneDiagramAttrs()
  const next = cloneDiagramAttrs()
  const renderedPath = renderer?.getEdge(`edge-${edgeInstanceId}`)?.path
  if (
    !applyEdgeTypeFromContextMenu(
      next,
      edgeInstanceId,
      edgeType,
      getBoundRelationStyle,
      renderedPath
    )
  ) {
    return
  }
  emit('flushDiagramHistory')
  commitEdgeTypeChange({
    history: interactionManager?.history,
    runWithoutCanvasPersist: action => historyPersist.runWithoutCanvasPersist(action),
    apply: attrs => applyDiagramAttrsToCanvas(attrs),
    before,
    after: next,
  })
}

// ── Persist positions from papirus back to model ──
function persistNodePositions(papNodeIds: string[]) {
  if (props.readOnly || !renderer) return
  const next = cloneDiagramAttrs()
  const changed = applyNodePositionsToDiagram(next, papNodeIds)
  if (changed) {
    syncEdgePortIds(next)
    emit('updateDiagram', next)
  }
}

function persistHistoryLayoutFromRenderer(options?: { dirty?: boolean }): void {
  if (props.readOnly || !renderer) return
  const source = props.activeDiagram?.parsedAttrs
  if (!source) return
  const { next, changed: layoutChanged } = persistHistoryRendererLayout({
    source,
    papNodeIds: Array.from(nodeIdToInstance.keys()),
    nodeIdToInstance,
    edgeIdToInstance,
    getNodeByPapId: papNodeId => renderer?.getNode(papNodeId),
    getEdgeByPapId: renderedEdgeForSnapshot,
  })
  let anchorsChanged = false
  const midpoints = collectHostEdgeMidpoints()
  if (midpoints.size > 0) {
    const result = syncEdgeAnchorPositions(next.instances.nodes, midpoints)
    next.instances.nodes = result.nodes
    anchorsChanged = result.changed
  }
  const changed = layoutChanged || anchorsChanged
  if (changed || options?.dirty === false) {
    if (changed) {
      syncEdgePortIds(next)
      rendererSnapshotCommitted = true
    }
    emit('updateDiagram', next, options)
  }
}

/** Single updateDiagram for drag end: node positions + edge-anchor midpoints together. */
function persistDragEndState(papNodeIds: string[]) {
  if (props.readOnly || !renderer) return
  const next = cloneDiagramAttrs()
  const { nodeChanged, controlPointsChanged } = applyNodeAndEditablePolylineChangesToDiagramAttrs(
    next,
    papNodeIds,
    nodeIdToInstance,
    edgeIdToInstance,
    papNodeId => renderer?.getNode(papNodeId),
    papEdgeId => renderer?.getEdge(papEdgeId)
  )
  const midpoints = collectHostEdgeMidpoints()
  let anchorsChanged = false
  if (midpoints.size > 0) {
    const result = syncEdgeAnchorPositions(next.instances.nodes, midpoints)
    next.instances.nodes = result.nodes
    anchorsChanged = result.changed
    renderer.markContentDirty()
  }
  const attachChanged = applyPendingBoundaryAttach(next)
  if (nodeChanged || controlPointsChanged || anchorsChanged || attachChanged) {
    syncEdgePortIds(next)
    emit('updateDiagram', next)
  }
}

function applyNodePositionsToDiagram(diagramAttrs: DiagramAttrs, papNodeIds: string[]): boolean {
  return applyNodePositionsToDiagramAttrs(
    diagramAttrs,
    papNodeIds,
    nodeIdToInstance,
    papNodeId => renderer?.getNode(papNodeId)
  )
}

/**
 * Syncs all in-renderer state (positions, edge labels, ports, control points) into diagram attrs
 * and emits updateDiagram. Call before save so that recent edits are persisted.
 */
function flushCanvasState() {
  if (props.readOnly || !renderer) return
  persistNodePositions(Array.from(nodeIdToInstance.keys()))
  detectEdgeLabelChanges()
  detectEdgePortChanges()
  detectEditablePolylineControlPointChanges()
}

function syncEdgePortIds(diagramAttrs: DiagramAttrs) {
  if (!renderer) return
  for (const edgeInst of diagramAttrs.instances.edges) {
    const papEdge = renderer.getEdge(`edge-${edgeInst.id}`)
    if (!papEdge) continue
    // A later anchor-position update may start from stale props. Always carry
    // live node bindings too, otherwise it can overwrite a reconnect emitted
    // just before it for a host edge that has diagram-only junctions.
    if (papEdge.from.nodeId?.startsWith('instance-')) {
      edgeInst.sourceInstanceId = papEdge.from.nodeId.slice('instance-'.length)
    }
    if (papEdge.to.nodeId?.startsWith('instance-')) {
      edgeInst.targetInstanceId = papEdge.to.nodeId.slice('instance-'.length)
    }
    if (!edgeInst.attrs) edgeInst.attrs = {}
    if (papEdge.from.portId) edgeInst.attrs.fromPortId = papEdge.from.portId
    else delete edgeInst.attrs.fromPortId
    if (papEdge.to.portId) edgeInst.attrs.toPortId = papEdge.to.portId
    else delete edgeInst.attrs.toPortId
    if (papEdge.from.outlineParam !== undefined)
      edgeInst.attrs.fromOutlineParam = papEdge.from.outlineParam
    else delete edgeInst.attrs.fromOutlineParam
    if (papEdge.to.outlineParam !== undefined)
      edgeInst.attrs.toOutlineParam = papEdge.to.outlineParam
    else delete edgeInst.attrs.toOutlineParam
  }
}

function setupInteractionManager(
  manager: InteractionManager,
  currentRenderer: DiagramRenderer,
  navOnly: boolean
) {
  if (!navOnly) {
    manager.connection.setSnapToGrid(snapEnabled.value)
    manager.connection.setAttachToOutline(attachToOutlineEnabled.value)
    manager.connection.setEdgeEditPointsEnabled(edgeEditPointsEnabled.value)
    // Warchi persists connections via model state/events.
    // Disable papirus temporary connect history entries to avoid redo ghost edge replay.
    ;(manager.connection as unknown as { addEdge?: (edge: Edge) => void }).addEdge = (
      edge: Edge
    ) => {
      currentRenderer.addEdge(edge)
    }
  }
}

function bindInteractionEvents(manager: InteractionManager, currentRenderer: DiagramRenderer) {
  const flushHostHistory = (): void => emit('flushDiagramHistory')
  manager.drag.on('dragstart', flushHostHistory)
  manager.resize.on('resizeStart', flushHostHistory)
  manager.connection.on('controlPointDragStart', flushHostHistory)
  manager.connection.on('labelDragStart', flushHostHistory)

  // Selection and other interaction events (only when not read-only)
  manager.selection.on('select', (elementIds: string[]) => {
    if (selectionSuppress.value) return
    selectionBridge.emitFromPapIds(elementIds, {
      selectNodes: ids => emit('selectNodes', ids),
      selectInstanceIds: ids => emit('selectInstanceIds', ids),
      selectLink: id => emit('selectLink', id),
      selectEdgeInstanceId: id => emit('selectEdgeInstanceId', id),
      selectCanvasElementId: id => emit('selectCanvasElementId', id),
    })
    updateFloatingStylePanel(elementIds, floatingPanelClickClient)
  })

  // Drag start → initialize group drag if enabled
  manager.drag.on('dragstart', (nodeIds: string[]) => {
    if (nodeIds.length === 1) {
      startGroupDrag(nodeIds[0]!)
      if (groupDragData) {
        const managerWithGroupDrag = manager as InteractionManager & {
          recordAdditionalDragStartPositions?: (ids: string[]) => void
        }
        managerWithGroupDrag.recordAdditionalDragStartPositions?.(groupDragData.followerIds)
      }
    } else {
      groupDragData = null
    }
  })

  // Drag move → keep followers and inner polyline bends aligned with the leader
  manager.drag.on('drag', () => {
    if (floatingStylePanel.value) floatingPanelRev.value += 1
    syncGroupDragFromLeader()
    if (groupDragData) {
      rePinBoundaryGuests(groupDragData.leaderPapNodeId)
    }
    syncEdgeAnchors({ persist: false, updateRenderer: true })
  })

  // Drag end → persist position changes (include grouped nodes) + auto-link
  manager.drag.on('dragend', (_nodeIds: string[]) => {
    if (props.readOnly) return
    const draggedId = _nodeIds.length === 1 ? _nodeIds[0]! : undefined
    const drop = draggedId && isBoundaryGuest(draggedId) ? trySnapOrDetachBoundary(draggedId) : { kind: 'none' as const }
    const allIds = endGroupDrag()
    const papNodeIds = allIds.length > 0 ? allIds : _nodeIds
    if (drop.kind === 'detach') {
      const guestEntity = nodeIdToInstance.get(drop.guestPapId)
      if (guestEntity) {
        emit('requestBoundaryDetach', guestEntity.modelNodeId, guestEntity.instanceId, drop.oldHostModelNodeId)
      }
      persistDragEndState(papNodeIds)
    } else {
      if (drop.kind === 'reattach') {
        const guestEntity = nodeIdToInstance.get(drop.guestPapId)
        const hostEntity = nodeIdToInstance.get(drop.hostPapId)
        if (guestEntity && hostEntity) {
          emit(
            'requestBoundaryRebind',
            guestEntity.modelNodeId,
            guestEntity.instanceId,
            hostEntity.modelNodeId,
            hostEntity.instanceId,
            drop.oldHostModelNodeId || null,
          )
        }
      }
      persistDragEndState(papNodeIds)
      if (drop.kind === 'attach' || drop.kind === 'reattach') {
        tryCreateBoundaryAutoLink(drop.hostPapId, drop.guestPapId)
      } else if (draggedId && !isBoundaryGuest(draggedId)) {
        tryCreateAutoLink(draggedId)
      }
    }
  })

  manager.resize.on('resize', (nodeId: string) => {
    if (floatingStylePanel.value) floatingPanelRev.value += 1
    rePinBoundaryGuests(nodeId)
  })

  // Resize end → persist size changes
  manager.resize.on('resizeEnd', (nodeId: string) => {
    if (props.readOnly) return
    rePinBoundaryGuests(nodeId)
    persistNodePositions([nodeId, ...findBoundaryGuestPapIds(nodeId)])
  })

  // Connection validator: translate papirus node IDs to model node IDs and delegate
  manager.connection.connectionValidator = (
    sourcePapId: string,
    targetPapId: string
  ) => {
    const sourceEntity = nodeIdToInstance.get(sourcePapId)
    const sourceInst = sourceEntity
      ? instanceNodes.value.find(item => item.id === sourceEntity.instanceId)
      : undefined
    // Notes and drops onto a group fill (pool/lane) may glue to a crossing
    // relation. Do not show a forbidden cursor first — the connect handler
    // remaps that drop to the stroke.
    if (sourceInst && isNoteInstance(sourceInst)) return true
    if (isNodeGroupingEnabled(targetPapId)) return true
    if (!props.connectionValidator) return true
    const targetEntity = nodeIdToInstance.get(targetPapId)
    if (!sourceEntity || !targetEntity) return false
    return props.connectionValidator(
      sourceEntity.modelNodeId,
      targetEntity.modelNodeId,
      sourceEntity.instanceId,
      targetEntity.instanceId
    )
  }

  historyPersist.bindHistoryEvents(manager.history)

  // Connection → emit connectNodes / connectNodeToEdge
  manager.connection.on('connect', (edge: Edge) => {
    const fromId = edge.from.nodeId
    const toId = edge.to.nodeId
    const toHostEdgeId = edge.to.edgeId
    const fromHostEdgeId = edge.from.edgeId

    if (fromId && toHostEdgeId) {
      const sourceEntity = nodeIdToInstance.get(fromId)
      const hostEntity = edgeIdToInstance.get(toHostEdgeId)
      if (sourceEntity && hostEntity) {
        emit(
          'connectNodeToEdge',
          sourceEntity.modelNodeId,
          sourceEntity.instanceId,
          hostEntity.edgeId,
          edge.to.pathParam ?? 0.5,
          true,
          edge.from.portId ?? undefined,
          edge.from.outlineParam
        )
      }
      currentRenderer.removeEdge(edge.id)
      return
    }

    if (fromHostEdgeId && toId) {
      const targetEntity = nodeIdToInstance.get(toId)
      const hostEntity = edgeIdToInstance.get(fromHostEdgeId)
      if (targetEntity && hostEntity) {
        emit(
          'connectNodeToEdge',
          targetEntity.modelNodeId,
          targetEntity.instanceId,
          hostEntity.edgeId,
          edge.from.pathParam ?? 0.5,
          false,
          edge.to.portId ?? undefined,
          edge.to.outlineParam
        )
      }
      currentRenderer.removeEdge(edge.id)
      return
    }

    if (!fromId || !toId) {
      currentRenderer.removeEdge(edge.id)
      return
    }
    const sourceEntity = nodeIdToInstance.get(fromId)
    const targetEntity = nodeIdToInstance.get(toId)
    if (sourceEntity && targetEntity) {
      const targetPapNode = currentRenderer.getNode(toId)
      if (targetPapNode) {
        const targetIsGroup = isNodeGroupingEnabled(toId)
        const dropPoint =
          edge.to.outlineParam !== undefined
            ? targetPapNode.getConnectionPointAtOutlineParam(edge.to.outlineParam)
            : { x: edge.endPoint.x, y: edge.endPoint.y }
        const sourceInst = instanceNodes.value.find(item => item.id === sourceEntity.instanceId)
        const picked = shouldRemapConnectToExistingEdge({
          isDiagramOnlyVisual: !!sourceInst && isDiagramOnlyVisualInstance(sourceInst),
        })
          ? pickNearestEdgeForDrop({
              targetPapNodeId: toId,
              targetCenter: targetPapNode.getCenter(),
              dropPoint,
              maxDistance: 40,
              edges: [...currentRenderer.edges.values()]
                .filter(item => item.id !== edge.id && item.visible)
                .flatMap(item => {
                  const entity = edgeIdToInstance.get(item.id)
                  if (!entity) return []
                  return [
                    {
                      instanceEdgeId: entity.edgeId,
                      fromPapNodeId: item.from.nodeId,
                      toPapNodeId: item.to.nodeId,
                      path: item.path,
                    },
                  ]
                }),
            })
          : null
        if (picked) {
          emit(
            'connectNodeToEdge',
            sourceEntity.modelNodeId,
            sourceEntity.instanceId,
            picked.instanceEdgeId,
            picked.pathParam,
            true,
            edge.from.portId ?? undefined,
            edge.from.outlineParam
          )
          currentRenderer.removeEdge(edge.id)
          return
        }
        if (
          targetIsGroup &&
          props.connectionValidator &&
          !props.connectionValidator(
            sourceEntity.modelNodeId,
            targetEntity.modelNodeId,
            sourceEntity.instanceId,
            targetEntity.instanceId
          )
        ) {
          currentRenderer.removeEdge(edge.id)
          return
        }
      }
      emit(
        'connectNodes',
        sourceEntity.modelNodeId,
        targetEntity.modelNodeId,
        sourceEntity.instanceId,
        targetEntity.instanceId,
        edge.from.portId ?? undefined,
        edge.to.portId ?? undefined,
        edge.from.outlineParam,
        edge.to.outlineParam
      )
    }
    // Remove the edge papirus created — parent will add it through state
    currentRenderer.removeEdge(edge.id)
  })

  manager.connection.on('edgeReconnect', (edge: Edge, endpoint: 'start' | 'end') => {
    const entity = edgeIdToInstance.get(edge.id)
    if (!entity) return

    const hostPapEdgeId = endpoint === 'start' ? edge.from.edgeId : edge.to.edgeId
    const hostPathParam = endpoint === 'start' ? edge.from.pathParam : edge.to.pathParam
    if (hostPapEdgeId) {
      const hostEntity = edgeIdToInstance.get(hostPapEdgeId)
      if (hostEntity && hostEntity.edgeId !== entity.edgeId) {
        emit(
          'reconnectEdgeToHost',
          entity.edgeId,
          endpoint,
          hostEntity.edgeId,
          hostPathParam ?? 0.5
        )
      }
      persistReconnectGesture({
        remakeEndpoint: () => undefined,
        persistAtomic: () => {
          persistCanvasPointerUpEdits()
          syncEdgeAnchors({ persist: true, updateRenderer: true })
          rendererSnapshotCommitted = true
        },
      })
      return
    }

    const newPapNodeId = endpoint === 'start' ? edge.from.nodeId : edge.to.nodeId
    if (!newPapNodeId) return
    const newInstanceId = newPapNodeId.startsWith('instance-')
      ? newPapNodeId.slice('instance-'.length)
      : null
    if (!newInstanceId) return

    const portId =
      endpoint === 'start'
        ? (edge.from.portId ?? undefined)
        : (edge.to.portId ?? undefined)
    const outlineParam =
      endpoint === 'start'
        ? (edge.from.outlineParam ?? undefined)
        : (edge.to.outlineParam ?? undefined)

    emit('reconnectEdge', entity.edgeId, endpoint, newInstanceId, portId, outlineParam)
    persistReconnectGesture({
      remakeEndpoint: () => undefined,
      persistAtomic: () => {
        persistCanvasPointerUpEdits()
        syncEdgeAnchors({ persist: true, updateRenderer: true })
        rendererSnapshotCommitted = true
      },
    })
  })

  const onPointerMoveDuringControlPointDrag = (): void => {
    syncEdgeAnchors({ persist: false, updateRenderer: true })
  }
  manager.connection.on('controlPointDragStart', () => {
    window.addEventListener('pointermove', onPointerMoveDuringControlPointDrag)
  })
  manager.connection.on('controlPointDragEnd', () => {
    window.removeEventListener('pointermove', onPointerMoveDuringControlPointDrag)
    syncEdgeAnchors({ persist: true, updateRenderer: true })
    detectEditablePolylineControlPointChanges()
    rendererSnapshotCommitted = true
  })

  manager.connection.on('labelDragEnd', () => {
    detectEdgeLabelLayoutChanges()
    rendererSnapshotCommitted = true
  })

  if (props.diagramLiveBroadcastEnabled) {
    const block = (): void => {
      emit('liveCollaborationGesture', 'block')
    }
    const unblock = (): void => {
      emit('liveCollaborationGesture', 'unblock')
    }
    manager.drag.on('dragstart', block)
    manager.drag.on('dragend', unblock)
    manager.resize.on('resizeStart', block)
    manager.resize.on('resizeEnd', unblock)
    manager.connection.on('connectionStart', block)
    manager.connection.on('connectionEnd', unblock)
    manager.connection.on('edgeReconnectStart', block)
    manager.connection.on('edgeReconnect', unblock)
    manager.connection.on('controlPointDragStart', block)
    manager.connection.on('controlPointDragEnd', unblock)
    manager.connection.on('labelDragStart', block)
    manager.connection.on('labelDragEnd', unblock)
  }
}

// ── Renderer init ──
function initRenderer(
  r: DiagramRenderer,
  manager: InteractionManager,
  overlays: {
    gridOverlay: GridOverlay | null
    miniMap: MiniMap | null
    rulersOverlay: RulersOverlay | null
  }
) {
  renderer = r
  interactionManager = manager
  gridOverlay = overlays.gridOverlay
  miniMap = overlays.miniMap
  rulersOverlay = overlays.rulersOverlay
  gridOverlay?.setEnabled(gridVisible.value)
  miniMap?.setEnabled(miniMapVisible.value)
  rulersOverlay?.setEnabled(rulersEnabled.value)
  lastActiveDiagramId = props.activeDiagram?.id ?? null
  installRightButtonPanFor(r, manager)
  bindAltMoveOverrideEvents()
  r.getCanvas().addEventListener('click', handleCanvasClickPrioritizeEdge)
  r.getCanvas().addEventListener('mousedown', handleCanvasPointerDownForEdgeSync)
  removeDiagramDblclickHandlers = installDiagramDblclickCaptureHandlers(r.getCanvas(), {
    openDirectory: handleCanvasDoubleClickOpenDirectory,
    editCompositeField: handleCanvasDoubleClickEditCompositeField,
    editEdgeTemplateProps: handleCanvasDoubleClickEditEdgeTemplateProps,
  })
  window.addEventListener('mouseup', handleCanvasMouseUpSyncEditablePolyline)

  // Always enable interactions: when readOnly or navigationOnlyMode use navigationOnly (zoom/pan only, no edit)
  const navOnly = props.readOnly || props.navigationOnlyMode
  setupInteractionManager(manager, r, navOnly)
  bindInteractionEvents(manager, r)
  r.on('zoom', () => {
    viewportRev.value += 1
    emit('viewportChange', r.viewport)
    const diagramId = props.activeDiagram?.id
    if (!diagramId) return
    safePersistViewport(diagramId, r)
  })
  r.on('pan', () => {
    viewportRev.value += 1
    emit('viewportChange', r.viewport)
    const diagramId = props.activeDiagram?.id
    if (!diagramId) return
    safePersistViewport(diagramId, r)
  })
  r.on('render', () => {
    viewportRev.value += 1
  })

  // Permanently patch getElementAtPoint to check edges before nodes.
  // This fixes the issue where double-clicking on an edge that passes over a node
  // would select the node instead of editing the edge label.
  r.getElementAtPoint = (point: { x: number; y: number }) => {
    // Check edges first (in reverse order for top-to-bottom)
    const edges = Array.from(r.edges.values())
    for (let i = edges.length - 1; i >= 0; i--) {
      const edge = edges[i]
      if (!edge || !edge.visible) continue
      const baseTolerance = Math.max((edge.style.strokeWidth ?? 2) * 2, EDGE_HIT_TOLERANCE_MIN)
      const tolerance = baseTolerance / Math.max(r.zoom, 0.0001)
      if (edge.hitTestWithTolerance(point, tolerance)) {
        return edge
      }
    }
    // Then nodes
    const nodes = Array.from(r.nodes.values())
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]
      if (node?.visible && node.hitTest(point)) {
        return node
      }
    }
    // Then groups
    for (const group of r.groups.values()) {
      if (group.visible && group.hitTest(point)) {
        return group
      }
    }
    return undefined
  }

  emit('canvasContextChange', { renderer: r, interactionManager: manager })

  ;(r as { on(event: 'nodeBadgeClick', cb: (nodeId: string, badgeId: string) => void): void }).on(
    'nodeBadgeClick',
    (papNodeId: string, badgeId: string) => {
    const entity = nodeIdToInstance.get(papNodeId)
    if (!entity) return
    const node = nodeById.value.get(entity.modelNodeId)
    const notationId = activeNotationId.value
    if (!node || !notationId) return
    const componentId = getComponentIdForInstance(entity.modelNodeId, entity.instanceId)
    if (!componentId) return
    const component = props.components.find(c => c.id === componentId)
    if (!component) return
    const customProperties = parseEntityAttrs(component.attrs ?? null).customProperties
    const prop = customProperties.find(p => p.id === badgeId)
    if (!prop || !prop.interactive) return
    const scopedValues = getNodeScopedPropertyValues(entity.modelNodeId, entity.instanceId)
    const value = scopedValues[prop.id] ?? scopedValues[prop.name]
    if (value === undefined || value === null) return
    const kind: InteractiveKind = prop.interactiveKind ?? 'url'
    if (kind === 'url') {
      window.open(String(value), '_blank')
    } else if (kind === 'diagram') {
      emit('openDiagram', String(value))
    } else if (kind === 'document') {
      emit('openDocument', String(value))
    }
  }
  )

  if (manager) {
  // Context menu only when editable (not read-only baseline view)
  if (!props.readOnly) {
  r.enableContextMenu({
    iconToUrl: (name: string) => srcFor(name) || '/icons/widgets.svg',
    menu: buildModelDiagramContextMenu({
      findNodeEntity: papNodeId => nodeIdToInstance.get(papNodeId),
      findEdgeEntity: papEdgeId => edgeIdToInstance.get(papEdgeId),
      findNodeInstance: instanceId => instanceNodes.value.find(item => item.id === instanceId),
      findEdgeInstance: edgeId => instanceEdges.value.find(edge => edge.id === edgeId),
      getEffectiveEdgeStyle,
      isNoteInstance,
      isContainerInstance,
      isEdgeAnchorInstance,
      setEdgeType: setEdgeTypeFromContext,
      onEditNote: instanceId => emit('requestEditNote', instanceId),
      onDeleteNodeFromDiagram: instanceId => emit('requestDeleteNodeFromDiagram', instanceId),
      onFindInTree: modelNodeId => emit('findInTree', modelNodeId),
      onDeleteLink: (modelLinkId, edgeId) => emit('requestDeleteLink', modelLinkId, edgeId),
      t: key => t(key),
    }),
  })
  }

  }

  syncDiagram()
  void ensureNodeShapeScaleSliceCatalog().then((ok) => {
    if (!ok || renderer !== r) return
    // Re-apply custom path factories once catalog scaleSlice attrs are available.
    syncDiagram()
  })
  if (lastActiveDiagramId) {
    safeRestoreViewport(lastActiveDiagramId, r)
  }
}

// ── Helpers ──
const cloneDiagramAttrs = (): DiagramAttrs => {
  const source = props.activeDiagram?.parsedAttrs
  if (!source) return { instances: { nodes: [], edges: [] } }
  return JSON.parse(JSON.stringify(source)) as DiagramAttrs
}

// ── Exposed API (zoom/fit/toggles via viewportControls; undo via historyPersist) ──
const zoomToSelection = (): void => {
  viewportControls.zoomToSelection(
    instanceNodes.value,
    props.selectedModelNodeIds,
    getInstanceDimensions
  )
}

/** Центрировать и приблизить канвас на инстанс (нода по углам, связь по пути) */
const focusInstance = (instanceId: string, targetType: 'node' | 'edge'): void => {
  const r = renderer
  if (!r) return
  let rect: { x: number; y: number; width: number; height: number } | null = null
  if (targetType === 'node') {
    const node = r.getNode(`instance-${instanceId}`)
    if (node) {
      const b = node.getBounds()
      rect = { x: b.x, y: b.y, width: b.width, height: b.height }
    }
  } else {
    const path = r.getEdge(`edge-${instanceId}`)?.path
    if (path && path.length) {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const p of path) {
        if (p.x < minX) minX = p.x
        if (p.y < minY) minY = p.y
        if (p.x > maxX) maxX = p.x
        if (p.y > maxY) maxY = p.y
      }
      rect = { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }
  }
  if (rect) viewportControls.zoomToRect(rect, 96)
}

const applyDiagramAttrsToCanvas = (
  attrs: DiagramAttrs,
  options?: { dirty?: boolean }
): void => {
  emit('updateDiagram', attrs, options)
  // Parent setDiagramAttrs is sync; apply to papirus immediately so history
  // listeners (and the user) never see attrs/renderer diverge.
  syncDiagram()
}

const runLayoutHistoryCommand = (apply: () => void): void => {
  historyPersist.runWithoutCanvasPersist(apply)
}

const applyLayoutResult = (after: DiagramAttrs): void => {
  if (!props.activeDiagram || props.readOnly) return
  const before = cloneDiagramAttrs()
  const clearDirtyOnUndo = !props.diagramDirty
  const history = interactionManager?.history
  if (history && typeof history.execute === 'function') {
    history.execute({
      execute: () => {
        runLayoutHistoryCommand(() => applyDiagramAttrsToCanvas(after))
      },
      undo: () => {
        runLayoutHistoryCommand(() =>
          applyDiagramAttrsToCanvas(before, { dirty: !clearDirtyOnUndo })
        )
      },
    })
  } else {
    applyDiagramAttrsToCanvas(after)
  }
  requestAnimationFrame(() => fitToView())
}

const undo = () => historyPersist.undo(interactionManager?.history)
const redo = () => historyPersist.redo(interactionManager?.history)
const resetHistory = () => historyPersist.resetHistory(interactionManager?.history)

const getCanUndo = () => canUndo.value
const getCanRedo = () => canRedo.value

// ── Drop handling ──
const canDropModelNodeToDiagram = (modelNodeId: string): boolean => {
  const node = props.nodes.find(item => item.id === modelNodeId && !item._isDeleted)
  // Нода ещё не в сторе (search-hit) — разрешаем drop; материализацию делает ModelEditor.
  if (!node) return true
  const nodeType = props.nodeTypes.find(item => item.id === node.nodeTypeId)
  if ((nodeType?.name ?? '').trim().toLowerCase() === 'directory') {
    return true
  }

  const notationId = activeNotationId.value
  if (!notationId) return false

  return resolveCompatibleNotationComponents({
    node,
    notationId,
    components: props.components,
  }).length > 0
}

const hasDragType = (event: DragEvent, type: string): boolean =>
  Boolean(event.dataTransfer?.types?.includes(type))

const isAllowedDropEvent = (event: DragEvent): boolean => {
  const modelLinkId = event.dataTransfer?.getData('application/x-warchi-model-link-id')
  if (modelLinkId) return true
  const componentId = event.dataTransfer?.getData('application/x-notation-component-id')
  if (componentId) return true
  const notePayload = event.dataTransfer?.getData('application/x-model-diagram-note')
  if (notePayload === 'note') return true
  const containerPayload = event.dataTransfer?.getData('application/x-model-diagram-container')
  if (containerPayload === 'container') return true
  const modelNodeId = event.dataTransfer?.getData('application/x-model-node-id')
  if (modelNodeId) return canDropModelNodeToDiagram(modelNodeId)
  return false
}

/** Last reliable pointer from dragover (drop event coords are often wrong). */
let lastDragOverClient: { x: number; y: number } | null = null

const resolveModelNodeDropSize = (modelNodeId: string): { width: number; height: number } => {
  const node = props.nodes.find(item => item.id === modelNodeId)
  if (!node) return { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT }

  const nodeType = props.nodeTypes.find(item => item.id === node.nodeTypeId)
  if ((nodeType?.name ?? '').trim().toLowerCase() === 'directory') {
    return { width: 230, height: 126 }
  }

  const notationId = activeNotationId.value
  const component = resolveCompatibleNotationComponents({
    node,
    notationId,
    components: props.components,
  })[0]
  const ds = component ? parseEntityAttrs(component.attrs ?? null).diagramStyle : undefined
  return {
    width: typeof ds?.width === 'number' ? ds.width : DEFAULT_NODE_WIDTH,
    height: typeof ds?.height === 'number' ? ds.height : DEFAULT_NODE_HEIGHT,
  }
}

const hasMultipleCompatibleComponents = (modelNodeId: string): boolean => {
  const node = props.nodes.find(item => item.id === modelNodeId && !item._isDeleted)
  if (!node) return false
  return (
    resolveCompatibleNotationComponents({
      node,
      notationId: activeNotationId.value,
      components: props.components,
    }).length > 1
  )
}

const resolveDropWorldCenter = (event: DragEvent): { x: number; y: number } | null => {
  if (!renderer) return null
  const client = clientPointForDrop(
    { x: event.clientX, y: event.clientY },
    lastDragOverClient
  )
  return renderer.screenToWorld(client.x, client.y)
}

const resolveDropSize = (event: DragEvent): { width: number; height: number } => {
  const componentId = event.dataTransfer?.getData('application/x-notation-component-id')
  if (componentId) {
    const component = props.components.find(item => item.id === componentId)
    const ds = component ? parseEntityAttrs(component.attrs ?? null).diagramStyle : undefined
    return {
      width: typeof ds?.width === 'number' ? ds.width : DEFAULT_NODE_WIDTH,
      height: typeof ds?.height === 'number' ? ds.height : DEFAULT_NODE_HEIGHT,
    }
  }
  if (event.dataTransfer?.getData('application/x-model-diagram-note') === 'note') {
    return { width: 220, height: 120 }
  }
  if (event.dataTransfer?.getData('application/x-model-diagram-container') === 'container') {
    return { width: 240, height: 160 }
  }
  const modelNodeId = event.dataTransfer?.getData('application/x-model-node-id')
  if (modelNodeId) return resolveModelNodeDropSize(modelNodeId)
  return { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT }
}

const normalizeDropCoordinates = (
  event: DragEvent,
  size: { width: number; height: number }
): { x: number; y: number } => {
  if (!renderer) return { x: 0, y: 0 }
  const client = clientPointForDrop(
    { x: event.clientX, y: event.clientY },
    lastDragOverClient
  )
  const snapTo = (value: number) => (snapEnabled.value ? snapDiagramCoord(value, GRID_SIZE) : value)
  return worldTopLeftCenteredOnScreenPoint(
    client,
    point => renderer!.screenToWorld(point.x, point.y),
    size,
    snapTo
  )
}

const addExistingNodeAtViewportCenter = (modelNodeId: string): void => {
  if (
    !renderer ||
    !containerRef.value ||
    !props.activeDiagram ||
    props.readOnly ||
    props.navigationOnlyMode ||
    !canDropModelNodeToDiagram(modelNodeId)
  ) {
    return
  }
  const snapTo = (value: number) => (snapEnabled.value ? snapDiagramCoord(value, GRID_SIZE) : value)
  if (hasMultipleCompatibleComponents(modelNodeId)) {
    const canvasCenter = getCanvasCenter()
    const center = renderer.screenToWorld(canvasCenter.x, canvasCenter.y)
    emit('addExistingNode', modelNodeId, center.x, center.y, {
      centered: true,
      snapGridSize: snapEnabled.value ? GRID_SIZE : null,
    })
    return
  }
  const { x, y } = worldTopLeftCenteredOnScreenPoint(
    getCanvasCenter(),
    point => renderer!.screenToWorld(point.x, point.y),
    resolveModelNodeDropSize(modelNodeId),
    snapTo
  )
  emit('addExistingNode', modelNodeId, x, y)
}

const onDragOver = (event: DragEvent) => {
  if (!props.activeDiagram) return
  if (props.readOnly || props.navigationOnlyMode) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    return
  }

  const hasComponentPayload = hasDragType(event, 'application/x-notation-component-id')
  const hasModelNodePayload = hasDragType(event, 'application/x-model-node-id')
  const hasNotePayload = hasDragType(event, 'application/x-model-diagram-note')
  const hasContainerPayload = hasDragType(event, 'application/x-model-diagram-container')
  const hasModelLinkPayload = hasDragType(event, 'application/x-warchi-model-link-id')
  if (
    !hasComponentPayload &&
    !hasModelNodePayload &&
    !hasNotePayload &&
    !hasContainerPayload &&
    !hasModelLinkPayload
  ) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    return
  }

  // Browsers can hide dataTransfer payload during dragover.
  // Block only when we can reliably read an invalid model-node payload.
  if (hasModelNodePayload) {
    const modelNodeId = event.dataTransfer?.getData('application/x-model-node-id')
    if (modelNodeId && !canDropModelNodeToDiagram(modelNodeId)) {
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none'
      }
      return
    }
  }

  lastDragOverClient = { x: event.clientX, y: event.clientY }

  if (event.dataTransfer) {
    // Adding existing model entities via DnD creates/reuses data instead of moving DOM elements.
    event.dataTransfer.dropEffect = 'copy'
  }
  event.preventDefault()
}

const onDrop = (event: DragEvent) => {
  if (props.readOnly || props.navigationOnlyMode || !props.activeDiagram) return
  if (!isAllowedDropEvent(event)) return
  event.preventDefault()
  const modelNodeId = event.dataTransfer?.getData('application/x-model-node-id')
  if (modelNodeId && hasMultipleCompatibleComponents(modelNodeId)) {
    const center = resolveDropWorldCenter(event)
    lastDragOverClient = null
    if (center) {
      emit('addExistingNode', modelNodeId, center.x, center.y, {
        centered: true,
        snapGridSize: snapEnabled.value ? GRID_SIZE : null,
      })
    }
    return
  }
  const size = resolveDropSize(event)
  const { x, y } = normalizeDropCoordinates(event, size)
  lastDragOverClient = null

  const componentId = event.dataTransfer?.getData('application/x-notation-component-id')
  if (componentId) {
    emit('createNodeFromComponent', componentId, x, y)
    return
  }

  const notePayload = event.dataTransfer?.getData('application/x-model-diagram-note')
  if (notePayload === 'note') {
    emit('createNote', x, y)
    return
  }

  const containerPayload = event.dataTransfer?.getData('application/x-model-diagram-container')
  if (containerPayload === 'container') {
    emit('createContainer', x, y)
    return
  }

  if (modelNodeId) {
    emit('addExistingNode', modelNodeId, x, y)
    return
  }

  const modelLinkId = event.dataTransfer?.getData('application/x-warchi-model-link-id')
  if (modelLinkId) {
    emit('placeExistingModelLink', modelLinkId)
  }
}


const setPaletteVisible = (visible: boolean) => {
  if (paletteVisible.value === visible) return
  paletteVisible.value = visible
  emit('paletteVisibleChange', visible)
}

// ── Lifecycle ──
function cleanupRendererBeforeDestroy(currentRenderer: DiagramRenderer) {
  if (lastActiveDiagramId) {
    safePersistViewport(lastActiveDiagramId, currentRenderer)
    flushViewport(lastActiveDiagramId)
  }
  currentRenderer.getCanvas().removeEventListener('click', handleCanvasClickPrioritizeEdge)
  currentRenderer.getCanvas().removeEventListener('mousedown', handleCanvasPointerDownForEdgeSync)
  removeDiagramDblclickHandlers?.()
  removeDiagramDblclickHandlers = null
  window.removeEventListener('mouseup', handleCanvasMouseUpSyncEditablePolyline)
  cleanupRightButtonPan?.()
  cleanupRightButtonPan = null
  unbindAltMoveOverrideEvents()
  canvasPointerDownForEdgeSync = false
  canvasPointerDownPoint = null
  rendererSnapshotCommitted = false
  removeCompositeFieldEditor()
  renderer = null
  interactionManager = null
  emit('canvasContextChange', { renderer: null, interactionManager: null })
  gridOverlay = null
  miniMap = null
  rulersOverlay = null
  nodeIdToInstance.clear()
  edgeIdToInstance.clear()
  repairedEdgeEnds.clear()
}

useDiagramRenderer({
  canvasRef,
  containerRef,
  backgroundColor: () =>
    getComputedStyle(document.documentElement).getPropertyValue('--base-bg').trim() || '#f4f2ef',
  rendererOptions: {
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    scrollbarOverlay: true,
  },
  overlays: {
    grid: { options: { gridSize: diagramGrid.overlayGridSize, color: diagramGrid.color } },
    rulers: { options: { enabled: rulersEnabled.value } },
    miniMap: {
      options: {
        enabled: miniMapVisible.value,
        width: 120,
        height: 60,
        padding: 20,
        contentMargin: 200,
        anchor: 'bottom-left',
      },
    },
  },
  interactions: {
    snapToGrid: snapEnabled.value,
    gridSize: GRID_SIZE,
    alignToNodes: alignEnabled.value,
    alignmentScreenTolerance: 40,
      previewPathType: 'straight',
      attachToOutline: attachToOutlineEnabled.value,
      edgeEditPointsEnabled: edgeEditPointsEnabled.value,
      keymap: { deleteKeys: [] },
      navigationOnly: props.readOnly || props.navigationOnlyMode,
  } as Parameters<DiagramRenderer['enableInteractions']>[0],
  onReady: ({ renderer: readyRenderer, interactionManager: readyInteractionManager, ...overlays }) => {
    if (!readyInteractionManager) return
    initRenderer(readyRenderer, readyInteractionManager, overlays)
  },
  onBeforeDestroy: cleanupRendererBeforeDestroy,
})

// Watch for data changes
watch([instanceNodes, instanceEdges], () => syncDiagram(), { deep: true })
watch(
  () => props.liveCanvasEpoch ?? 0,
  (epoch, previous) => {
    if (epoch !== previous) syncDiagram()
  }
)
watch(
  () => props.remoteEditorPointer,
  () => {
    viewportRev.value += 1
  },
  { deep: true }
)
watch(
  () => [props.diffStateByModelNodeId, props.diffStateByModelLinkId, props.diffStateByEdgeInstanceId],
  () => syncDiagram(),
  { deep: true }
)
watch(
  () => props.nodes,
  () => syncDiagram(),
  { deep: true }
)

watch(
  () => [props.activeDiagram?.id, props.activeDiagram?.notationId],
  () => syncDiagram()
)

watch(
  () => props.activeDiagram?.id ?? null,
  (nextId, prevId) => {
    if (renderer && prevId) {
      safePersistViewport(prevId, renderer)
      flushViewport(prevId)
    }
    if (renderer && nextId) {
      safeRestoreViewport(nextId, renderer)
    }
    lastActiveDiagramId = nextId
    if (nextId !== prevId) resetHistory()
    if (nextId !== prevId) cancelEdgeTemplatePopover()
  }
)

// Re-apply interactions when navigation-only mode or readOnly changes (Papirus does not support changing navigationOnly at runtime)
watch(
  () => [props.readOnly, props.navigationOnlyMode, props.diagramLiveBroadcastEnabled],
  () => {
    if (!renderer) return
    const navOnly = props.readOnly || props.navigationOnlyMode
    renderer.disableInteractions()
    interactionManager = renderer.enableInteractions({
      snapToGrid: snapEnabled.value,
      gridSize: GRID_SIZE,
      alignToNodes: alignEnabled.value,
      alignmentScreenTolerance: 40,
      previewPathType: 'straight',
      attachToOutline: attachToOutlineEnabled.value,
      edgeEditPointsEnabled: edgeEditPointsEnabled.value,
      keymap: { deleteKeys: [] },
      navigationOnly: navOnly,
    } as Parameters<DiagramRenderer['enableInteractions']>[0])
    setupInteractionManager(interactionManager, renderer, navOnly)
    bindInteractionEvents(interactionManager, renderer)
    installRightButtonPanFor(renderer, interactionManager)
    emit('canvasContextChange', { renderer, interactionManager })
    syncDiagram()
    renderer.markDirty()
  }
)

watch(
  () => [props.selectedModelNodeIds, props.selectedInstanceIds, props.selectedModelLinkId, props.selectedEdgeInstanceId],
  () => {
    updateSelection()
    const orderedInstances = sortInstancesByZLayer(instanceNodes.value)
    reorderRendererNodesBySize(orderedInstances)
    renderer?.markDirty()
  },
  { deep: true }
)

watch(
  () => props.selectedModelLinkId,
  () => updateSelection()
)

watch(
  () => props.gridVisible,
  next => {
    if (next === gridVisible.value) return
    gridVisible.value = next
    gridOverlay?.setEnabled(next)
    renderer?.markDirty()
  }
)

watch(
  () => props.miniMapVisible,
  next => {
    if (next === miniMapVisible.value) return
    miniMapVisible.value = next
    miniMap?.setEnabled(next)
    renderer?.markDirty()
  }
)

watch(
  () => props.snapEnabled,
  next => {
    if (next === snapEnabled.value) return
    snapEnabled.value = next
    if (interactionManager) {
      interactionManager.drag.setSnapToGrid(next)
      interactionManager.resize.setSnapToGrid(next)
      interactionManager.connection.setSnapToGrid(next)
    }
  }
)

watch(
  () => props.alignEnabled,
  next => {
    if (next === alignEnabled.value) return
    alignEnabled.value = next
    interactionManager?.drag.setAlignmentEnabled(next)
  }
)

watch(
  () => props.rulersEnabled,
  next => {
    if (next === rulersEnabled.value) return
    rulersEnabled.value = next
    rulersOverlay?.setEnabled(next)
    renderer?.markDirty()
  }
)

watch(
  () => props.paletteVisible,
  next => {
    if (next === paletteVisible.value) return
    paletteVisible.value = next
  }
)

watch(
  () => props.lockAnchorsEnabled,
  next => {
    if (next === lockAnchorsEnabled.value) return
    lockAnchorsEnabled.value = next
    if (!renderer) return
    for (const [, edge] of renderer.edges) {
      edge.lockAnchors = next
    }
    if (!next) {
      clearLockedPortsFromRendererEdges()
    }
    renderer.markDirty()
  }
)

watch(
  () => props.attachToOutlineEnabled,
  next => {
    if (next === attachToOutlineEnabled.value) return
    attachToOutlineEnabled.value = next
    interactionManager?.connection.setAttachToOutline(next)
    if (!next) {
      clearOutlineParamsFromRendererEdges()
    }
    renderer?.markDirty()
  }
)

watch(
  () => props.edgeEditPointsEnabled,
  next => {
    if (next === undefined || next === edgeEditPointsEnabled.value) return
    edgeEditPointsEnabled.value = next
    interactionManager?.connection.setEdgeEditPointsEnabled(next)
    renderer?.markDirty()
  }
)

defineExpose({
  zoomIn,
  zoomOut,
  fitToView,
  zoomToSelection,
  focusInstance,
  applyLayoutResult,
  resetView,
  getViewport,
  setViewport,
  toggleGrid,
  getGridVisible,
  toggleMiniMap,
  getMiniMapVisible,
  toggleSnap,
  getSnapEnabled,
  toggleAlign,
  getAlignEnabled,
  toggleRulers,
  getRulersEnabled,
  toggleLockAnchors,
  getLockAnchorsEnabled,
  applyIntegrityEdgeEndpoints,
  dropIntegrityEdge,
  undo,
  redo,
  getCanUndo,
  getCanRedo,
  addExistingNodeAtViewportCenter,
  flushCanvasState,
  resetHistory,
})
</script>

<template>
  <div
    ref="containerRef"
    class="diagram-canvas"
    :class="{ 'diagram-canvas--disabled': !activeDiagram }"
    @dragover="onDragOver"
    @drop="onDrop"
    @mousemove="onContainerPointerMove"
    @mouseleave="onContainerPointerLeave"
  >
    <canvas
      ref="canvasRef"
      class="diagram-canvas__canvas"
      :class="{ 'diagram-canvas__canvas--hidden': !activeDiagram }"
    />

    
    <ModelDiagramCanvasHud
      :has-active-diagram="!!activeDiagram"
      :read-only="readOnly"
      :navigation-only-mode="navigationOnlyMode"
      :palette-visible="paletteVisible"
      :active-notation-id="activeNotationId"
      :components="components"
      :allowed-node-type-ids="paletteAllowedNodeTypeIds"
      :remote-pointer-style="remotePointerScreen"
      @palette-visible-change="setPaletteVisible"
    />

    <EdgeTemplatePropertiesPopover
      v-if="edgeTemplatePopover"
      :anchor="edgeTemplatePopover.anchor"
      :fields="edgeTemplatePopover.fields"
      @commit="commitEdgeTemplatePopover"
      @cancel="cancelEdgeTemplatePopover"
    />

    <NodeFloatingStylePanel
      v-if="floatingStylePanel && floatingStyleData && floatingPanelAnchor"
      :target-kind="floatingStyleData.kind"
      :anchor="{ x: floatingPanelAnchor.x, y: floatingPanelAnchor.y }"
      :anchor-bottom-y="floatingPanelAnchor.bottomY"
      :container-size="floatingContainerSize"
      :current-style="floatingStyleData.style"
      :display-name="floatingStyleData.displayName"
      :model-entity-id="floatingStyleData.modelEntityId"
      :is-note="floatingStyleData.isNote"
      :is-composite="floatingStyleData.isComposite"
      :component-options="floatingStyleData.componentOptions"
      :component-id="floatingStyleData.componentId"
      :can-restore-style="floatingStyleData.hasOverride"
      @style-change="emit('floatingStyleChange', $event)"
      @restore-style="emit('floatingRestoreStyle')"
      @label-change="(modelEntityId, label) => emit('floatingLabelChange', modelEntityId, label)"
      @bind-component="componentId => emit('floatingBindComponent', componentId)"
      @expand="emit('floatingExpand')"
      @close="closeFloatingStylePanel"
    />

    <div
      v-if="hoverTooltip"
      class="diagram-canvas__hover-tooltip"
      role="tooltip"
      :style="{ left: `${hoverTooltip.x + 14}px`, top: `${hoverTooltip.y + 16}px` }"
    >
      {{ hoverTooltip.text }}
    </div>

    <div
      v-if="activeDiagram && commentsVisible && commentBadges.length"
      class="diagram-canvas__comment-badges"
    >
      <button
        v-for="badge in commentBadges"
        :key="badge.key"
        type="button"
        class="diagram-canvas__comment-badge"
        :class="{ 'diagram-canvas__comment-badge--muted': badge.unresolved <= 0 }"
        :style="{ left: `${badge.left}px`, top: `${badge.top}px` }"
        :title="t('comments.badgeTitle', { count: badge.count })"
        @pointerdown.stop
        @mousedown.stop
        @touchstart.stop
        @dblclick.stop
        @click.stop.prevent="emit('commentBadgeClick', { targetType: badge.targetType, instanceId: badge.instanceId })"
      >
        <UiIcon
          class="diagram-canvas__comment-badge-icon"
          name="forum"
        />
        <span class="diagram-canvas__comment-badge-count">{{ badge.count > 99 ? '99+' : badge.count }}</span>
      </button>
    </div>

    <div v-if="integrityMarkerViews.length" class="diagram-canvas__integrity-markers">
      <button
        v-for="marker in integrityMarkerViews"
        :key="`${marker.targetType}:${marker.instanceId}`"
        type="button"
        class="diagram-canvas__integrity-marker"
        :class="`diagram-canvas__integrity-marker--${marker.level}`"
        :style="{ left: `${marker.left}px`, top: `${marker.top}px` }"
        :title="marker.title"
        @pointerdown.stop
        @click.stop="
          emit('integrityMarkerClick', {
            targetType: marker.targetType,
            instanceId: marker.instanceId,
          })
        "
      />
    </div>
    <div
      v-if="integrityPopoverView"
      class="diagram-canvas__integrity-popover"
      :style="{ left: `${integrityPopoverView.left}px`, top: `${integrityPopoverView.top + 12}px` }"
      @pointerdown.stop
      @click.stop
    >
      <button
        type="button"
        class="diagram-canvas__integrity-popover-close"
        :aria-label="t('common.close')"
        @click.stop="emit('integrityPopoverClose')"
      >
        ×
      </button>
      <p v-for="(line, index) in integrityPopoverView.lines" :key="index">{{ line }}</p>
      <button
        v-if="integrityPopoverView.repair"
        type="button"
        class="btn btn--primary diagram-canvas__integrity-popover-action"
        @click.stop="emit('integrityRepair')"
      >
        {{ integrityRepairLabel(integrityPopoverView.repair) }}
      </button>
    </div>
</div>
</template>

<style scoped>
.diagram-canvas {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
  background: var(--base-bg);
}

.diagram-canvas__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.diagram-canvas__canvas--hidden {
  display: none;
}

.diagram-canvas--disabled {
  background: var(--surface-muted);
}

.diagram-canvas__hover-tooltip {
  position: fixed;
  z-index: 10002;
  max-width: 320px;
  padding: 6px 10px;
  border-radius: 6px;
  background: #1f2937;
  color: #f9fafb;
  font-size: 12px;
  line-height: 1.4;
  pointer-events: none;
  white-space: pre-wrap;
}

.diagram-canvas__comment-badges {
  position: absolute;
  inset: 0;
  /* Ниже палитры/тумблера в HUD (z-index: 6), чтобы бейджи при скролле
     уезжали под панель, а не «пролетали» поверх неё; выше канвы. */
  z-index: 5;
  pointer-events: none;
}

.diagram-canvas__comment-badge {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 22px;
  min-width: 22px;
  padding: 0 6px;
  border: 1px solid #fff;
  border-radius: 11px;
  background: var(--primary);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  transform: translate(-50%, -50%);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  cursor: pointer;
  pointer-events: auto;
}

.diagram-canvas__comment-badge:hover {
  background: var(--primary-hover);
}

.diagram-canvas__comment-badge--muted,
.diagram-canvas__comment-badge--muted:hover {
  background: var(--text-subtle);
}

.diagram-canvas__comment-badge :deep(.ui-icon) {
  width: 13px;
  height: 13px;
  opacity: 1;
  filter: brightness(0) invert(1);
}

.diagram-canvas__integrity-markers {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 4;
}

.diagram-canvas__integrity-marker {
  position: absolute;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top: -7px;
  border-radius: 50%;
  border: 2px solid #fff;
  pointer-events: auto;
  cursor: pointer;
}

.diagram-canvas__integrity-marker--error {
  background: var(--danger);
}

.diagram-canvas__integrity-marker--warning {
  background: var(--warning);
}

.diagram-canvas__integrity-popover {
  position: absolute;
  z-index: 5;
  max-width: 280px;
  padding: 10px 28px 10px 12px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow);
}

.diagram-canvas__integrity-popover p {
  margin: 0 0 8px;
  font-size: 13px;
}

.diagram-canvas__integrity-popover-close {
  position: absolute;
  top: 4px;
  right: 6px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 16px;
}

.diagram-canvas__integrity-popover-action {
  margin-top: 4px;
}

.diagram-canvas__comment-badge-count {
  font-variant-numeric: tabular-nums;
}
</style>
