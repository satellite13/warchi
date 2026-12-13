<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AppLogo from '@/components/layout/AppLogo.vue'
import UiIcon from '@/components/ui/UiIcon.vue'

const props = withDefaults(
  defineProps<{
    canvasMode?: boolean
    canvasElement?: HTMLElement | null
    hideToolbar?: boolean
    version?: string
    backTitle: string
  }>(),
  {
    canvasMode: false,
    canvasElement: null,
    hideToolbar: false,
    version: '',
  }
)

const emit = defineEmits<{
  back: []
}>()

const rootRef = ref<HTMLElement | null>(null)
const centerRef = ref<HTMLElement | null>(null)
const canvasShift = ref(0)
const toolbarInset = ref(0)
const width = ref(Infinity)
const density = computed(() => (width.value < 1200 ? 'compact' : 'comfortable'))
const compactStatus = computed(() => width.value < 1380)
const minimal = computed(() => width.value < 760)
// Leave room for the title beside the logo, version and secondary actions.
const leftLimit = computed(() => {
  const preferred = width.value * 0.28
  const minimum = density.value === 'compact' ? Math.min(216, Math.max(168, preferred)) : 320
  return Math.max(minimum, Math.min(preferred + Math.min(0, canvasShift.value), 500))
})

let frame = 0
function alignToolbar() {
  const root = rootRef.value?.getBoundingClientRect()
  const center = centerRef.value?.getBoundingClientRect()
  if (!root || !center) return
  const canvas = props.canvasElement?.getBoundingClientRect()
  const target = canvas?.width ? canvas : root
  const midpoint = target.left + target.width / 2
  canvasShift.value = midpoint - (root.left + root.width / 2)
  // Trimming one edge by twice the offset centers the remaining space.
  // Measure the parent, never the button row that responds to this inset.
  toolbarInset.value = 2 * midpoint - center.left - center.right
}

const observer =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(entries => {
        for (const entry of entries) {
          if (entry.target === rootRef.value && entry.contentRect.width > 0)
            width.value = entry.contentRect.width
        }
        if (!centerRef.value) return
        // Header changes can size their descendants immediately. A resize originating
        // only in the deeper canvas must wait until the next frame to resize the header.
        if (entries.some(entry => entry.target !== props.canvasElement)) alignToolbar()
        else if (!frame) {
          frame = requestAnimationFrame(() => {
            frame = 0
            alignToolbar()
          })
        }
      })
watch(
  [rootRef, centerRef, () => props.canvasElement],
  ([root, center, canvas]) => {
    observer?.disconnect()
    if (root) observer?.observe(root)
    if (center) observer?.observe(center)
    if (canvas && center) observer?.observe(canvas)
  },
  { flush: 'sync' }
)
onBeforeUnmount(() => {
  observer?.disconnect()
  if (frame) cancelAnimationFrame(frame)
})
</script>

<template>
  <div
    v-if="canvasMode"
    ref="rootRef"
    class="deh-canvas"
    :class="{ 'deh-canvas--compact': density === 'compact' }"
    :data-density="density"
  >
    <div class="deh__toolbar">
      <slot name="toolbar" :density="density" />
    </div>
    <div class="deh__center-extra">
      <slot name="center-extra" :compact="compactStatus" :minimal="minimal" />
    </div>
  </div>
  <header
    v-else
    ref="rootRef"
    class="deh"
    :style="{ '--canvas-shift': `${canvasShift}px` }"
    :class="{ 'deh--no-toolbar': hideToolbar, 'deh--compact': density === 'compact' }"
    :data-density="density"
  >
    <div class="deh__left" :style="{ maxWidth: `${leftLimit}px` }">
      <AppTooltip :text="backTitle" placement="bottom">
        <button type="button" class="deh__back" :aria-label="backTitle" @click="emit('back')">
          <UiIcon name="arrow_back" />
        </button>
      </AppTooltip>
      <AppLogo v-if="width > 440" size="sm" :show-title="false" />
      <span class="deh__divider">/</span>
      <div class="deh__title">
        <slot name="title" :density="density" />
      </div>
      <span v-if="version" class="deh__version">{{ version }}</span>
      <div class="deh__left-extra">
        <slot name="left-extra" :density="density" :compact="leftLimit < 400" />
      </div>
    </div>
    <div ref="centerRef" class="deh__center" :style="{ '--toolbar-inset': `${toolbarInset}px` }">
      <div v-if="!hideToolbar" class="deh__toolbar">
        <slot name="toolbar" :density="density" />
      </div>
    </div>
    <div
      v-if="$slots.info || $slots['center-extra'] || $slots['diagram-version']"
      class="deh__right"
    >
      <div class="deh__info">
        <slot name="info" :density="density" :minimal="minimal" />
      </div>
      <slot name="diagram-version" />
      <div class="deh__center-extra">
        <slot name="center-extra" :compact="compactStatus" :minimal="minimal" />
      </div>
    </div>
  </header>
</template>

<style scoped>
.deh,
.deh-canvas {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  container-type: inline-size;
  gap: 8px;
  min-width: 0;
}

.deh {
  padding: 7px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.deh-canvas {
  width: min(100%, 920px);
}

.deh__left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.deh__back {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-muted);
  cursor: pointer;
  flex-shrink: 0;
}

.deh__back .ui-icon {
  font-size: 16px;
}

.deh__back:hover {
  color: var(--primary);
  border-color: var(--primary);
  background: var(--primary-soft);
}

.deh__divider {
  color: var(--border-strong);
  font-size: 16px;
  font-weight: 300;
  flex-shrink: 0;
}

.deh__title {
  min-width: 0;
  overflow: hidden;
}

.deh__version {
  font-size: 12px;
  font-family: 'SF Mono', 'Fira Code', monospace;
  color: var(--text-subtle);
  background: var(--surface-strong);
  padding: 2px 8px;
  border-radius: 6px;
  flex-shrink: 0;
}

.deh__left-extra {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.deh__left-extra:empty,
.deh__center-extra:empty {
  display: none;
}

.deh__center,
.deh__toolbar {
  flex: 1 1 0%;
  min-width: 42px;
  display: flex;
  align-items: center;
}

.deh__center > .deh__toolbar {
  /* Keep save and More reachable; also reserve history when space allows. */
  --reserved: clamp(74px, 50%, 150px);
  margin-left: clamp(0px, var(--toolbar-inset), 100% - var(--reserved));
  margin-right: clamp(0px, -1 * var(--toolbar-inset), 100% - var(--reserved));
}

.deh__right,
.deh__center-extra,
.deh__info {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* Only the metadata can shrink. Keep the version and status controls in flow
   and let popups paint beyond the row. An absent info slot costs no space. */
.deh__right {
  position: relative;
  flex: none;
  justify-content: flex-end;
  width: clamp(120px, 28% - max(0px, var(--canvas-shift)), 780px);
  min-width: min-content;
}

.deh__info {
  flex: 1;
  min-width: 0;
  justify-content: flex-end;
}

.deh__center-extra {
  flex: none;
  flex-shrink: 0;
  overflow: visible;
}

@container (max-width: 760px) {
  .deh__left,
  .deh__right,
  .deh__center-extra,
  .deh__info {
    gap: 3px;
  }
  .deh__divider {
    display: none;
  }
  .deh__version {
    padding-inline: 4px;
  }
}
</style>

<style>
.deh-icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.15s ease;
}

button.deh-icon-btn .ui-icon {
  width: 16px;
  height: 16px;
}

.deh-icon-btn:hover {
  background: var(--primary-soft);
  border-color: var(--primary);
  color: var(--primary);
}
</style>
