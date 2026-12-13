<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import PropertyValueField from '@/components/properties/PropertyValueField.vue'

export type EdgeTemplatePopoverField = {
  key: string
  property: CustomProperty
  value: unknown
}

const props = defineProps<{
  /** Screen-space anchor (label position) the popover opens next to. */
  anchor: { x: number; y: number }
  fields: EdgeTemplatePopoverField[]
}>()

const emit = defineEmits<{
  commit: [changes: Record<string, unknown>]
  cancel: []
}>()

const { t } = useI18n()

const POPOVER_WIDTH = 300
const VIEWPORT_MARGIN = 8
const ANCHOR_GAP = 14

const popoverRef = ref<HTMLElement | null>(null)
const draft = reactive<Record<string, unknown>>({})
for (const field of props.fields) {
  draft[field.key] = field.value ?? ''
}

const popoverStyle = computed(() => {
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN)
  const left = Math.min(Math.max(VIEWPORT_MARGIN, props.anchor.x), maxLeft)
  const top = Math.max(VIEWPORT_MARGIN, props.anchor.y + ANCHOR_GAP)
  return { left: `${left}px`, top: `${top}px`, width: `${POPOVER_WIDTH}px` }
})

/** Only fields actually changed by the user; empty input stays '' (the key is kept). */
function buildChanges(): Record<string, unknown> {
  const changes: Record<string, unknown> = {}
  for (const field of props.fields) {
    const value = draft[field.key]
    if (Object.is(value, field.value)) continue
    changes[field.key] = value == null ? '' : value
  }
  return changes
}

function commit() {
  emit('commit', buildChanges())
}

function cancel() {
  emit('cancel')
}

function onKeydown(event: KeyboardEvent) {
  // Keep canvas/editor hotkeys out of the popover (papirus listens on the canvas).
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
    return
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    commit()
  }
}

/** Clicking outside commits — same semantics as the composite field blur-commit. */
function onDocumentPointerDown(event: PointerEvent) {
  const popover = popoverRef.value
  if (!popover) return
  if (event.target instanceof Node && popover.contains(event.target)) return
  commit()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  popoverRef.value?.querySelector<HTMLElement>('input, select')?.focus()
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
})
</script>

<template>
  <div
    ref="popoverRef"
    class="edge-template-popover"
    :style="popoverStyle"
    role="dialog"
    :aria-label="t('diagram.edgeTemplateTitle')"
    @keydown="onKeydown"
  >
    <div class="edge-template-popover__title">{{ t('diagram.edgeTemplateTitle') }}</div>
    <label v-for="field in fields" :key="field.key" class="edge-template-popover__field">
      <span class="edge-template-popover__field-label">{{ field.property.name }}</span>
      <PropertyValueField
        :property="field.property"
        :model-value="draft[field.key]"
        @update:model-value="draft[field.key] = $event"
      />
    </label>
    <div class="edge-template-popover__actions">
      <button
        type="button"
        class="edge-template-popover__btn edge-template-popover__btn--primary"
        @click="commit"
      >
        {{ t('diagram.edgeTemplateCommit') }}
      </button>
      <button type="button" class="edge-template-popover__btn" @click="cancel">
        {{ t('common.cancel') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.edge-template-popover {
  position: fixed;
  z-index: 10001;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: calc(100vh - 16px);
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--base-text);
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.15);
  overflow: auto;
}

.edge-template-popover__title {
  font-size: 13px;
  font-weight: 600;
}

.edge-template-popover__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.edge-template-popover__field-label {
  font-size: 12px;
  color: var(--text-muted);
}

.edge-template-popover__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.edge-template-popover__btn {
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
  color: var(--base-text);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
}

.edge-template-popover__btn--primary {
  border-color: var(--primary);
  background: var(--primary);
  color: #fff;
}

.edge-template-popover__btn--primary:hover {
  background: var(--primary-hover);
}
</style>
