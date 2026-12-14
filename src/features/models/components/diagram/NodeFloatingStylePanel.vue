<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DiagramStyle } from '@/domain/attrs/notationAttrs'
import type { NodeShape } from '@/features/diagram-style/composables/useNodeStyleState'
import { applyPanelDrag } from './floatingPanelDrag'
import {
  getAllComponentPresets,
  getAllRelationPresets,
} from '@/features/diagram-style/styles/stylePresets'
import UiIcon from '@/components/ui/UiIcon.vue'
import NodeShapeGlyph from './NodeShapeGlyph.vue'

/**
 * Compact Miro-style floating toolbar anchored to the selected diagram element.
 * Opens on click (see ModelDiagramCanvas selection hook). For nodes: one row with
 * the figure shape, notation component, text and background/stroke colors. For
 * lines: line type, dash style, color, width and endpoint markers. Numeric
 * fine-tuning stays in the full right-panel style tab (expand button).
 */
const props = defineProps<{
  targetKind?: 'node' | 'edge'
  /** Container-relative anchor point of the element. */
  anchor: { x: number; y: number }
  /** Container-relative y of the element bottom edge (for the below placement). */
  anchorBottomY: number
  containerSize: { width: number; height: number }
  currentStyle?: DiagramStyle
  displayName: string
  /** modelNodeId for nodes, modelLinkId for edges. */
  modelEntityId: string
  isNote: boolean
  /** Composite figures keep nodeShape; outer form is edited in the full panel. */
  isComposite?: boolean
  componentOptions: Array<{ id: string; name: string }>
  componentId: string | null
  canRestoreStyle: boolean
}>()

const emit = defineEmits<{
  (e: 'style-change', style: DiagramStyle): void
  (e: 'restore-style'): void
  (e: 'label-change', modelEntityId: string, label: string): void
  (e: 'bind-component', componentId: string): void
  (e: 'expand'): void
  (e: 'close'): void
}>()

const { t } = useI18n()

const VIEWPORT_MARGIN = 8
const ANCHOR_GAP = 10

const isNode = computed(() => props.targetKind !== 'edge')

const EDGE_TYPE_OPTIONS = [
  'straight',
  'polyline',
  'editable-polyline',
  'bezier',
] as const

type EdgeTypeKind = (typeof EDGE_TYPE_OPTIONS)[number]

const EDGE_TYPE_LABEL_KEYS: Record<EdgeTypeKind, string> = {
  straight: 'diagram.linkTypeStraight',
  polyline: 'diagram.linkTypePolyline',
  'editable-polyline': 'diagram.linkTypeEditablePolyline',
  bezier: 'diagram.linkTypeBezier',
}

const MARKER_OPTIONS = ['none', 'arrow', 'open', 'diamond', 'circle', 'square', 'stealth'] as const

type MarkerKind = (typeof MARKER_OPTIONS)[number]

const MARKER_LABEL_KEYS: Record<MarkerKind, string> = {
  none: 'nodeStyle.none',
  arrow: 'nodeStyle.markerArrow',
  open: 'nodeStyle.markerOpen',
  diamond: 'nodeStyle.markerDiamond',
  circle: 'nodeStyle.markerCircle',
  square: 'nodeStyle.markerSquare',
  stealth: 'nodeStyle.markerStealth',
}

// Local form state, re-initialized when the target element (or its effective
// style) changes. Node emits always send the full merged style so the parent's
// applyDiagramStyleToNodeInstance cannot drop sibling fields. Edge emits overlay
// only the controls the user touched. Type and markers stay unset when the
// effective style does not define them — display fallbacks must not be written
// back as an instance override.
const FLOATING_SHAPES = ['rectangle', 'circle', 'diamond'] as const
const SHAPE_LABEL_KEYS = {
  rectangle: 'diagram.shapeRectangle',
  circle: 'diagram.shapeCircle',
  diamond: 'diagram.shapeDiamond',
} as const
const shapeMenuOpen = ref(false)

const nodeForm = ref({
  fillColor: '#ffffff',
  fillOpacity: 1,
  strokeColor: '#333333',
  strokeWidth: 2,
  labelText: '',
  labelColor: '#333333',
  labelFontSize: 14,
  showLabel: true,
  nodeShape: 'rectangle' as NodeShape,
  dashed: false,
})

const edgeForm = ref({
  edgeType: undefined as EdgeTypeKind | undefined,
  strokeColor: '#666666',
  strokeWidth: 2,
  dashed: false,
  startMarkerType: undefined as MarkerKind | undefined,
  endMarkerType: undefined as MarkerKind | undefined,
  endMarkerFillColor: '#333333',
})

const toHex = (value: string | undefined, fallback: string): string =>
  typeof value === 'string' && value.trim() ? value : fallback

const toPositiveNumber = (value: number | undefined, fallback: number): number =>
  typeof value === 'number' && value > 0 ? value : fallback

watch(
  () => [props.currentStyle, props.displayName, props.modelEntityId, props.targetKind] as const,
  () => {
    shapeMenuOpen.value = false
    const style = props.currentStyle ?? {}
    if (props.targetKind === 'edge') {
      const toMarker = (value: unknown): MarkerKind | undefined =>
        MARKER_OPTIONS.find(option => option === value)
      const toEdgeType = (value: unknown): EdgeTypeKind | undefined =>
        EDGE_TYPE_OPTIONS.find(option => option === value)
      edgeForm.value = {
        edgeType: toEdgeType(style.edgeType),
        strokeColor: toHex(style.strokeColor, '#666666'),
        strokeWidth: toPositiveNumber(style.strokeWidth, 2),
        dashed: Array.isArray(style.lineDash) && style.lineDash.length > 0,
        startMarkerType: toMarker(style.startMarkerType),
        endMarkerType: toMarker(style.endMarkerType),
        endMarkerFillColor: toHex(style.endMarkerFillColor, '#333333'),
      }
      return
    }
    const toOpacity = (value: number | undefined, fallback: number): number =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback
    nodeForm.value = {
      fillColor: toHex(style.fillColor, '#ffffff'),
      fillOpacity: toOpacity(style.fillOpacity, 1),
      strokeColor: toHex(style.strokeColor, '#333333'),
      strokeWidth: toPositiveNumber(style.strokeWidth, 2),
      labelText: props.displayName ?? '',
      labelColor: toHex(style.labelColor, '#333333'),
      labelFontSize: toPositiveNumber(style.labelFontSize, 14),
      showLabel: style.showLabel !== false,
      nodeShape: (style.nodeShape as NodeShape | undefined) ?? 'rectangle',
      dashed: Array.isArray(style.lineDash) && style.lineDash.length > 0,
    }
  },
  { immediate: true, deep: true }
)

const hasComponentChoice = computed(() => isNode.value && props.componentOptions.length > 1)
const userPresets = computed(() =>
  (isNode.value ? getAllComponentPresets() : getAllRelationPresets()).filter(preset => preset._isUser)
)

function applyUserPreset(event: Event): void {
  const name = (event.target as HTMLSelectElement).value
  const preset = userPresets.value.find(item => item.name === name)
  if (!preset) return
  if (isNode.value) emitMergedStyle(preset.style)
  else emitEdgePatch(preset.style)
}

function selectNodeShape(shape: NodeShape): void {
  nodeForm.value.nodeShape = shape
  shapeMenuOpen.value = false
  emitMergedStyle({ nodeShape: shape })
}

function setNodeDash(dashed: boolean): void {
  const form = nodeForm.value
  if (!('dashed' in form) || form.dashed === dashed) return
  form.dashed = dashed
  emitMergedStyle({ lineDash: dashed ? [8, 4] : [] })
}

function emitMergedStyle(patch: Partial<DiagramStyle>): void {
  emit('style-change', { ...(props.currentStyle ?? {}), ...patch })
}

/** Edge overlay: only the fields the user changed. Absent keys stay inherited. */
function emitEdgePatch(patch: Partial<DiagramStyle>): void {
  emit('style-change', patch)
}

// ── Node controls ──
function handleComponentChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (!value || value === props.componentId) return
  emit('bind-component', value)
}

function handleFillColorChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value
  nodeForm.value.fillColor = value
  emitMergedStyle({ fillColor: value, fillOpacity: nodeForm.value.fillOpacity })
}

function handleNodeStrokeColorChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value
  nodeForm.value.strokeColor = value
  emitMergedStyle({ strokeColor: value, strokeOpacity: props.currentStyle?.strokeOpacity ?? 1 })
}

function handleLabelColorChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value
  nodeForm.value.labelColor = value
  emitMergedStyle({ labelColor: value })
}

function handleShowLabelToggle(): void {
  nodeForm.value.showLabel = !nodeForm.value.showLabel
  emitMergedStyle({ showLabel: nodeForm.value.showLabel })
}

/** Commit the text rename on blur/Enter (the parent renames the model node). */
function handleLabelTextChange(event: Event): void {
  if (props.isNote) return
  const value = (event.target as HTMLInputElement).value
  if (value === props.displayName) return
  // Id берём с пропа: к моменту blur родитель уже мог обнулить floatingStylePanel.
  emit('label-change', props.modelEntityId, value)
}

// ── Edge controls ──
function handleEdgeTypeChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (!EDGE_TYPE_OPTIONS.some(option => option === value)) return
  edgeForm.value.edgeType = value as EdgeTypeKind
  emitEdgePatch({ edgeType: value })
}

function handleEdgeStrokeColorChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value
  edgeForm.value.strokeColor = value
  const patch: Partial<DiagramStyle> = { strokeColor: value }
  if (typeof props.currentStyle?.strokeOpacity === 'number') {
    patch.strokeOpacity = props.currentStyle.strokeOpacity
  }
  emitEdgePatch(patch)
}

function handleEdgeStrokeWidthChange(event: Event): void {
  const value = parseFloat((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value) || value <= 0) return
  edgeForm.value.strokeWidth = value
  emitEdgePatch({ strokeWidth: value })
}

function handleEdgeDashToggle(dashed: boolean): void {
  if (edgeForm.value.dashed === dashed) return
  edgeForm.value.dashed = dashed
  emitEdgePatch({ lineDash: dashed ? [8, 4] : [] })
}

function handleStartMarkerChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (!MARKER_OPTIONS.some(option => option === value)) return
  edgeForm.value.startMarkerType = value as MarkerKind
  emitEdgePatch({ startMarkerType: value })
}

function handleEndMarkerChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (!MARKER_OPTIONS.some(option => option === value)) return
  edgeForm.value.endMarkerType = value as MarkerKind
  emitEdgePatch({ endMarkerType: value })
}

// ── Placement ──
const panelRef = ref<HTMLElement | null>(null)
const dragOffset = ref({ x: 0, y: 0 })

watch(
  () => props.modelEntityId,
  () => {
    dragOffset.value = { x: 0, y: 0 }
  }
)

function onDragPointerDown(event: PointerEvent): void {
  const startX = event.clientX
  const startY = event.clientY
  const origin = { ...dragOffset.value }
  const move = (ev: PointerEvent) => {
    dragOffset.value = applyPanelDrag(origin, {
      x: ev.clientX - startX,
      y: ev.clientY - startY,
    })
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  event.preventDefault()
}
const panelSize = ref({ width: 0, height: 0 })

function measurePanel(): void {
  const el = panelRef.value
  panelSize.value = { width: el?.offsetWidth ?? 0, height: el?.offsetHeight ?? 0 }
}

onMounted(() => {
  void nextTick(measurePanel)
  document.addEventListener('keydown', onDocumentKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onDocumentKeydown, true)
})

watch(
  () =>
    [
      props.anchor,
      props.currentStyle,
      props.componentOptions.length,
      props.canRestoreStyle,
      props.targetKind,
    ] as const,
  () => void nextTick(measurePanel)
)

/** Above the element by default; flip below when there is no room (container clips). */
const placement = computed<'above' | 'bottom'>(() => {
  const fitsAbove = props.anchor.y - ANCHOR_GAP - panelSize.value.height >= VIEWPORT_MARGIN
  if (fitsAbove) return 'above'
  const fitsBelow =
    props.anchorBottomY + ANCHOR_GAP + panelSize.value.height <= props.containerSize.height - VIEWPORT_MARGIN
  return fitsBelow ? 'bottom' : 'above'
})

const panelStyle = computed(() => {
  const half = panelSize.value.width / 2
  const width = props.containerSize.width
  const minX = Math.min(half + VIEWPORT_MARGIN, width / 2)
  const maxX = Math.max(width - half - VIEWPORT_MARGIN, width / 2)
  const left = Math.min(Math.max(props.anchor.x, minX), maxX)
  const height = panelSize.value.height
  // Keep the panel fully inside the container vertically: for the above placement
  // `top` is the panel bottom edge, for below — the panel top edge.
  const top =
    placement.value === 'above'
      ? Math.max(props.anchor.y - ANCHOR_GAP, height + VIEWPORT_MARGIN)
      : Math.max(
          VIEWPORT_MARGIN,
          Math.min(
            props.anchorBottomY + ANCHOR_GAP,
            props.containerSize.height - VIEWPORT_MARGIN - height
          )
        )
  return {
    left: `${Math.round(left + dragOffset.value.x)}px`,
    top: `${Math.round(top + dragOffset.value.y)}px`,
    maxWidth: `${Math.max(200, width - 2 * VIEWPORT_MARGIN)}px`,
    transform: placement.value === 'above' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
  }
})

/** Escape closes the toolbar; keys typed inside it stay out of editor hotkeys. */
function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    emit('close')
    return
  }
  const panel = panelRef.value
  if (panel && event.target instanceof Node && panel.contains(event.target)) {
    event.stopPropagation()
  }
}
</script>

<template>
  <div
    ref="panelRef"
    class="floating-style-panel"
    role="toolbar"
    :aria-label="t('nodeStyle.floatingTitle')"
    :style="panelStyle"
    @pointerdown.stop
    @mousedown.stop
    @touchstart.stop
    @dblclick.stop
    @wheel.stop
  >
    <button
      type="button"
      class="fsp-drag"
      :aria-label="t('nodeStyle.floatingDrag')"
      @pointerdown="onDragPointerDown"
    >
      <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
        <circle cx="2" cy="2.5" r="1.15" />
        <circle cx="8" cy="2.5" r="1.15" />
        <circle cx="2" cy="8" r="1.15" />
        <circle cx="8" cy="8" r="1.15" />
        <circle cx="2" cy="13.5" r="1.15" />
        <circle cx="8" cy="13.5" r="1.15" />
      </svg>
    </button>
    <select v-if="userPresets.length" class="fsp-select" @change="applyUserPreset">
      <option value="">{{ t('nodeStyle.myPresets') }}</option>
      <option v-for="preset in userPresets" :key="preset.name" :value="preset.name">
        {{ preset.label }}
      </option>
    </select>
    <template v-if="isNode">
      <select
        v-if="hasComponentChoice"
        class="fsp-select fsp-select--component"
        :value="componentId ?? ''"
        :title="t('nodeStyle.floatingComponent')"
        @change="handleComponentChange"
      >
        <option v-for="option in componentOptions" :key="option.id" :value="option.id">
          {{ option.name }}
        </option>
      </select>
      <span v-if="hasComponentChoice" class="fsp-divider" />
      <div v-if="!isComposite" class="fsp-shape">
        <button
          type="button"
          class="fsp-shape__trigger"
          :title="t('nodeStyle.figure')"
          :aria-expanded="shapeMenuOpen"
          @click="shapeMenuOpen = !shapeMenuOpen"
        >
          <NodeShapeGlyph :shape="nodeForm.nodeShape" />
        </button>
        <div v-if="shapeMenuOpen" class="fsp-shape__menu" role="listbox">
          <button
            v-for="shape in FLOATING_SHAPES"
            :key="shape"
            type="button"
            class="fsp-shape__item"
            :class="{ 'fsp-shape__item--active': nodeForm.nodeShape === shape }"
            :title="t(SHAPE_LABEL_KEYS[shape])"
            @click="selectNodeShape(shape)"
          >
            <NodeShapeGlyph :shape="shape" />
          </button>
        </div>
      </div>
      <span class="fsp-segmented" role="group" :title="t('nodeStyle.line')">
        <button
          type="button"
          class="fsp-segmented__btn"
          :class="{ 'fsp-segmented__btn--active': !nodeForm.dashed }"
          :title="t('nodeStyle.lineSolid')"
          @click="setNodeDash(false)"
        >
          <svg width="16" height="2" viewBox="0 0 16 2" aria-hidden="true">
            <line x1="0" y1="1" x2="16" y2="1" stroke="currentColor" stroke-width="2" />
          </svg>
        </button>
        <button
          type="button"
          class="fsp-segmented__btn"
          :class="{ 'fsp-segmented__btn--active': nodeForm.dashed }"
          :title="t('nodeStyle.lineDashed')"
          @click="setNodeDash(true)"
        >
          <svg width="16" height="2" viewBox="0 0 16 2" aria-hidden="true">
            <line
              x1="0"
              y1="1"
              x2="16"
              y2="1"
              stroke="currentColor"
              stroke-width="2"
              stroke-dasharray="4 3"
            />
          </svg>
        </button>
      </span>

      <input
        type="color"
        class="fsp-swatch"
        :value="nodeForm.fillColor"
        :title="t('nodeStyle.background')"
        @change="handleFillColorChange"
      />
      <input
        type="color"
        class="fsp-swatch"
        :value="nodeForm.strokeColor"
        :title="t('nodeStyle.stroke')"
        @change="handleNodeStrokeColorChange"
      />
      <span class="fsp-divider" />

      <input
        type="text"
        class="fsp-text"
        :value="nodeForm.labelText"
        :disabled="isNote"
        :placeholder="isNote ? t('nodeStyle.floatingNoteTextHint') : t('nodeStyle.labelTextPlaceholder')"
        :title="isNote ? t('nodeStyle.floatingNoteTextHint') : t('nodeStyle.floatingText')"
        @change="handleLabelTextChange"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
      <input
        type="color"
        class="fsp-swatch"
        :value="nodeForm.labelColor"
        :title="t('nodeStyle.color')"
        @change="handleLabelColorChange"
      />
      <button
        type="button"
        class="fsp-icon-btn"
        :title="t('nodeStyle.showLabel')"
        @click="handleShowLabelToggle"
      >
        <UiIcon :name="nodeForm.showLabel ? 'visibility' : 'visibility_off'" />
      </button>
    </template>

    <template v-else>
      <select
        class="fsp-select"
        :value="edgeForm.edgeType ?? ''"
        :title="t('nodeStyle.type')"
        @change="handleEdgeTypeChange"
      >
        <option v-if="!edgeForm.edgeType" value="" disabled>
          {{ t('nodeStyle.floatingInherited') }}
        </option>
        <option v-for="edgeType in EDGE_TYPE_OPTIONS" :key="edgeType" :value="edgeType">
          {{ t(EDGE_TYPE_LABEL_KEYS[edgeType]) }}
        </option>
      </select>

      <span class="fsp-segmented" role="group" :title="t('nodeStyle.line')">
        <button
          type="button"
          class="fsp-segmented__btn"
          :class="{ 'fsp-segmented__btn--active': !edgeForm.dashed }"
          @click="handleEdgeDashToggle(false)"
        >
          <svg width="16" height="2" viewBox="0 0 16 2">
            <line x1="0" y1="1" x2="16" y2="1" stroke="currentColor" stroke-width="2" />
          </svg>
        </button>
        <button
          type="button"
          class="fsp-segmented__btn"
          :class="{ 'fsp-segmented__btn--active': edgeForm.dashed }"
          @click="handleEdgeDashToggle(true)"
        >
          <svg width="16" height="2" viewBox="0 0 16 2">
            <line x1="0" y1="1" x2="16" y2="1" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3" />
          </svg>
        </button>
      </span>

      <input
        type="color"
        class="fsp-swatch"
        :value="edgeForm.strokeColor"
        :title="t('nodeStyle.color')"
        @change="handleEdgeStrokeColorChange"
      />
      <input
        type="number"
        class="fsp-num"
        :value="edgeForm.strokeWidth"
        min="0.5"
        max="20"
        step="0.5"
        :title="t('nodeStyle.thickness')"
        @change="handleEdgeStrokeWidthChange"
      />
      <span class="fsp-divider" />

      <select
        class="fsp-select fsp-select--marker"
        :value="edgeForm.startMarkerType ?? ''"
        :title="t('nodeStyle.start')"
        @change="handleStartMarkerChange"
      >
        <option v-if="!edgeForm.startMarkerType" value="" disabled>
          {{ t('nodeStyle.floatingInherited') }}
        </option>
        <option v-for="marker in MARKER_OPTIONS" :key="marker" :value="marker">
          {{ t(MARKER_LABEL_KEYS[marker]) }}
        </option>
      </select>
      <select
        class="fsp-select fsp-select--marker"
        :value="edgeForm.endMarkerType ?? ''"
        :title="t('nodeStyle.end')"
        @change="handleEndMarkerChange"
      >
        <option v-if="!edgeForm.endMarkerType" value="" disabled>
          {{ t('nodeStyle.floatingInherited') }}
        </option>
        <option v-for="marker in MARKER_OPTIONS" :key="marker" :value="marker">
          {{ t(MARKER_LABEL_KEYS[marker]) }}
        </option>
      </select>
      <input
        type="color"
        class="fsp-swatch"
        :value="edgeForm.endMarkerFillColor"
        @change="
          event => {
            const value = (event.target as HTMLInputElement).value
            edgeForm.endMarkerFillColor = value
            emitEdgePatch({ endMarkerFillColor: value })
          }
        "
      />
    </template>

    <span class="fsp-spacer" />

    <button
      v-if="canRestoreStyle"
      type="button"
      class="fsp-icon-btn"
      :title="t('nodeStyle.restoreFromNotation')"
      @click="emit('restore-style')"
    >
      <UiIcon name="restart_alt" />
    </button>
    <button
      type="button"
      class="fsp-icon-btn"
      :title="t('nodeStyle.expandStylePanel')"
      @click="emit('expand')"
    >
      <UiIcon name="open_in_full" />
    </button>
    <button type="button" class="fsp-icon-btn" :title="t('common.close')" @click="emit('close')">
      <UiIcon name="close" />
    </button>
  </div>
</template>

<style scoped>
.floating-style-panel {
  position: absolute;
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 4px;
  width: max-content;
  padding: 4px 6px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--base-text);
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.18);
  font-size: 12px;
}

.fsp-select,
.fsp-text,
.fsp-num {
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--base-text);
  font-size: 12px;
  font-family: inherit;
  min-width: 0;
  box-sizing: border-box;
}

.fsp-select {
  width: 104px;
  cursor: pointer;
  text-overflow: ellipsis;
}

.fsp-select--component {
  width: 124px;
}

.fsp-select--marker {
  width: 88px;
}

.fsp-text {
  width: 128px;
  flex: 0 1 auto;
}

.fsp-num {
  width: 44px;
  flex: none;
}

.fsp-text:disabled {
  color: var(--text-subtle);
  background: var(--surface-muted);
  cursor: not-allowed;
}

.fsp-swatch {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 2px solid color-mix(in srgb, var(--base-text) 32%, var(--surface));
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  flex: none;
  appearance: none;
  overflow: hidden;
}

.fsp-swatch:hover,
.fsp-swatch:focus-visible {
  border-color: var(--primary);
}

.fsp-swatch::-webkit-color-swatch-wrapper {
  padding: 0;
}

.fsp-swatch::-webkit-color-swatch,
.fsp-swatch::-moz-color-swatch {
  border: none;
  border-radius: 50%;
}

.fsp-drag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-subtle);
  cursor: grab;
  flex: none;
}

.fsp-drag svg {
  fill: currentColor;
}

.fsp-drag:hover {
  color: var(--text-muted);
}

.fsp-shape {
  position: relative;
  flex: none;
}

.fsp-shape__trigger,
.fsp-shape__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text-muted);
  cursor: pointer;
}

.fsp-shape__trigger {
  width: 36px;
  height: 26px;
  padding: 0;
}

.fsp-shape__trigger svg,
.fsp-shape__item svg {
  width: 22px;
  height: 16px;
}

.fsp-shape__menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 2;
  display: flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.18);
}

.fsp-shape__item {
  width: 34px;
  height: 28px;
  padding: 0;
}

.fsp-shape__item:hover,
.fsp-shape__trigger:hover {
  border-color: var(--border-strong, var(--border));
  color: var(--base-text);
}

.fsp-shape__item--active {
  border-color: var(--primary);
  color: var(--primary);
  background: var(--primary-soft, var(--surface-muted));
  box-shadow: 0 0 0 1px var(--primary);
}

.fsp-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  flex: none;
}

.fsp-icon-btn:hover {
  background: var(--surface-muted);
  color: var(--base-text);
}

.fsp-icon-btn svg {
  width: 15px;
  height: 15px;
}

.fsp-segmented {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
  flex: none;
  height: 26px;
}

.fsp-segmented__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 100%;
  padding: 0;
  border: none;
  background: var(--surface);
  color: var(--text-muted);
  cursor: pointer;
}

.fsp-segmented__btn + .fsp-segmented__btn {
  border-left: 1px solid var(--border);
}

.fsp-segmented__btn--active {
  background: var(--surface-muted);
  color: var(--primary);
}

.fsp-divider {
  width: 1px;
  height: 18px;
  background: var(--border);
  flex: none;
}

.fsp-spacer {
  flex: 1 1 0;
  min-width: 2px;
}
</style>
