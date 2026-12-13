<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { partitionToolbarOverflow } from './toolbarOverflow'

export interface ToolbarDropdownItem {
  icon?: string
  label: string
  event: string
  disabled?: boolean
  danger?: boolean
  active?: boolean
  separator?: boolean
}

export interface ToolbarButton {
  icon: string
  event: string
  title?: string
  /** Короткая подпись в меню настроек. Без неё меню показывает title. */
  label?: string
  /** Полное описание в подсказке пункта меню. Без него подсказка — title. */
  tooltip?: string
  disabled?: boolean
  badge?: boolean
  active?: boolean
  separator?: boolean
  variant?: 'default' | 'primary'
  /** Кнопка-дропдаун: по клику открывает кастомное меню из items */
  dropdown?: ToolbarDropdownItem[]
  /** Заголовок внутри раскрытого меню (опционально) */
  menuTitle?: string
  /** Выше — дольше остаётся на виду при overflow. По умолчанию 50. */
  overflowPriority?: number
}

const props = withDefaults(
  defineProps<{
    buttons: ToolbarButton[]
    /** Скрывать лишние кнопки в меню «⋯» при нехватке ширины. */
    overflowEnabled?: boolean
    moreLabel?: string
  }>(),
  {
    overflowEnabled: false,
    moreLabel: 'More actions',
  }
)

const emit = defineEmits<{
  action: [event: string]
}>()

const openDropdown = ref<string | null>(null)
const rootRef = ref<HTMLElement | null>(null)
const rowRef = ref<HTMLElement | null>(null)
const availableWidth = ref(Infinity)
const MORE_EVENT = '__toolbar-more__'
// The same dimensions drive both the layout and the overflow calculation.
const BUTTON = 30
const SEPARATOR = 9
const GAP = 2
const sizes = {
  '--toolbar-button': `${BUTTON}px`,
  '--toolbar-separator': `${SEPARATOR}px`,
  '--toolbar-gap': `${GAP}px`,
}

const partitioned = computed(() => {
  if (!props.overflowEnabled) {
    return { visible: props.buttons, overflow: [] as ToolbarButton[] }
  }
  return partitionToolbarOverflow(
    props.buttons,
    availableWidth.value,
    btn => (btn.separator ? SEPARATOR : BUTTON),
    BUTTON,
    GAP
  )
})

const visibleButtons = computed(() => partitioned.value.visible)
const overflowButtons = computed(() => partitioned.value.overflow)
const moreOpen = computed(
  () =>
    openDropdown.value === MORE_EVENT ||
    overflowButtons.value.some(b => openDropdown.value === b.event)
)

watch(overflowButtons, buttons => {
  if (!buttons.length && openDropdown.value === MORE_EVENT) closeDropdown()
})

function toggleDropdown(event: string) {
  openDropdown.value = openDropdown.value === event ? null : event
}

function closeDropdown() {
  openDropdown.value = null
}

function runItem(item: ToolbarDropdownItem) {
  if (item.separator || item.disabled) return
  closeDropdown()
  emit('action', item.event)
}

function runOverflow(btn: ToolbarButton) {
  if (btn.disabled) return
  if (btn.dropdown) {
    toggleDropdown(btn.event)
    return
  }
  closeDropdown()
  emit('action', btn.event)
}

function onDocumentPointerDown(event: PointerEvent): void {
  const root = rootRef.value
  if (!root || !(event.target instanceof Node) || root.contains(event.target)) return
  closeDropdown()
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeDropdown()
}

function updateAvailableWidth() {
  const root = rootRef.value
  const row = rowRef.value
  if (!root || !row || !props.overflowEnabled) return
  const width = root.getBoundingClientRect().width
  if (!width) return
  const style = getComputedStyle(row)
  const frame = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const
  const inset = frame.reduce((sum, key) => sum + (parseFloat(style[key]) || 0), 0)
  availableWidth.value = Math.floor(width - inset)
}

// Keep menus in the viewport even when the anchor is near either edge.
function fitMenu() {
  const menu = rootRef.value?.querySelector<HTMLElement>('.icon-toolbar__menu')
  if (!menu) return
  menu.style.translate = ''
  const { left, right } = menu.getBoundingClientRect()
  const shift = Math.max(8 - left, Math.min(0, window.innerWidth - 8 - right))
  if (shift) menu.style.translate = `${shift}px`
}

watch([openDropdown, availableWidth], () => {
  if (openDropdown.value) void nextTick(fitMenu)
})

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeydown)
  if (!props.overflowEnabled) return
  updateAvailableWidth()
  if (typeof ResizeObserver !== 'undefined' && rootRef.value) {
    resizeObserver = new ResizeObserver(updateAvailableWidth)
    resizeObserver.observe(rootRef.value)
  } else {
    window.addEventListener('resize', updateAvailableWidth)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
  window.removeEventListener('resize', updateAvailableWidth)
  resizeObserver?.disconnect()
})
</script>

<template>
  <div
    ref="rootRef"
    class="icon-toolbar"
    :class="{ 'icon-toolbar--overflow': overflowEnabled }"
    :style="sizes"
  >
    <div ref="rowRef" class="icon-toolbar__row" :role="overflowEnabled ? 'toolbar' : undefined">
      <template v-for="btn in visibleButtons" :key="btn.event">
        <div v-if="btn.separator" class="icon-toolbar__sep" />
        <slot v-else-if="$slots[btn.event]" :name="btn.event" :in-menu="false" />
        <div v-else-if="btn.dropdown" class="icon-toolbar__dd">
          <button
            type="button"
            class="icon-toolbar__btn icon-toolbar__btn--dd"
            :class="{
              'icon-toolbar__btn--active': btn.active || openDropdown === btn.event,
              'icon-toolbar__btn--primary': btn.variant === 'primary',
            }"
            :title="btn.title"
            :disabled="btn.disabled"
            :aria-expanded="openDropdown === btn.event"
            aria-haspopup="true"
            @click="toggleDropdown(btn.event)"
          >
            <UiIcon :name="btn.icon" />
            <span v-if="btn.badge" class="icon-toolbar__badge" />
          </button>
          <div v-if="openDropdown === btn.event" class="icon-toolbar__menu" role="menu">
            <div v-if="btn.menuTitle" class="icon-toolbar__menu-title">{{ btn.menuTitle }}</div>
            <template v-for="(item, i) in btn.dropdown" :key="item.event || `sep-${i}`">
              <div v-if="item.separator" class="icon-toolbar__menu-sep" />
              <button
                v-else
                type="button"
                class="icon-toolbar__menu-item"
                :class="{
                  'icon-toolbar__menu-item--active': item.active,
                  'icon-toolbar__menu-item--danger': item.danger,
                }"
                :disabled="item.disabled"
                role="menuitem"
                @click="runItem(item)"
              >
                <UiIcon v-if="item.icon" :name="item.icon" />
                <span>{{ item.label }}</span>
              </button>
            </template>
          </div>
        </div>
        <button
          v-else
          type="button"
          class="icon-toolbar__btn"
          :class="{
            'icon-toolbar__btn--active': btn.active,
            'icon-toolbar__btn--primary': btn.variant === 'primary',
          }"
          :title="btn.title"
          :disabled="btn.disabled"
          @click="emit('action', btn.event)"
        >
          <UiIcon :name="btn.icon" />
          <span v-if="btn.badge" class="icon-toolbar__badge" />
        </button>
      </template>

      <div v-if="overflowButtons.length" class="icon-toolbar__dd">
        <button
          type="button"
          class="icon-toolbar__btn icon-toolbar__btn--dd"
          :class="{ 'icon-toolbar__btn--active': moreOpen }"
          :title="moreLabel"
          :aria-label="moreLabel"
          :aria-expanded="moreOpen"
          aria-haspopup="true"
          @click="moreOpen ? closeDropdown() : toggleDropdown(MORE_EVENT)"
        >
          <UiIcon name="more_horiz" />
        </button>
        <div v-if="moreOpen" class="icon-toolbar__menu icon-toolbar__menu--more" role="menu">
          <div class="icon-toolbar__menu-title">{{ moreLabel }}</div>
          <template v-for="btn in overflowButtons" :key="`o-${btn.event}`">
            <slot v-if="$slots[btn.event]" :name="btn.event" :in-menu="true" />
            <div
              v-else-if="btn.dropdown && openDropdown === btn.event"
              class="icon-toolbar__menu-sub"
            >
              <button
                type="button"
                class="icon-toolbar__menu-item"
                @click="openDropdown = MORE_EVENT"
              >
                <UiIcon name="arrow_back" />
                <span>{{ btn.title || btn.label || btn.event }}</span>
              </button>
              <template v-for="(item, i) in btn.dropdown" :key="item.event || `osep-${i}`">
                <div v-if="item.separator" class="icon-toolbar__menu-sep" />
                <button
                  v-else
                  type="button"
                  class="icon-toolbar__menu-item"
                  :class="{
                    'icon-toolbar__menu-item--active': item.active,
                    'icon-toolbar__menu-item--danger': item.danger,
                  }"
                  :disabled="item.disabled"
                  role="menuitem"
                  @click="runItem(item)"
                >
                  <UiIcon v-if="item.icon" :name="item.icon" />
                  <span>{{ item.label }}</span>
                </button>
              </template>
            </div>
            <button
              v-else
              type="button"
              class="icon-toolbar__menu-item"
              :class="{
                'icon-toolbar__menu-item--active': btn.active,
                'icon-toolbar__menu-item--primary': btn.variant === 'primary',
              }"
              :disabled="btn.disabled"
              role="menuitem"
              @click="runOverflow(btn)"
            >
              <UiIcon :name="btn.icon" />
              <span>{{ btn.label || btn.title || btn.event }}</span>
              <UiIcon v-if="btn.dropdown" name="chevron_right" class="icon-toolbar__menu-chevron" />
              <span v-if="btn.badge" class="icon-toolbar__badge icon-toolbar__badge--inline" />
            </button>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.icon-toolbar {
  display: inline-flex;
  align-items: center;
  gap: var(--toolbar-gap);
}

.icon-toolbar--overflow {
  display: flex;
  justify-content: center;
  width: 100%;
  min-width: 0;
}

.icon-toolbar__row {
  display: contents;
}

.icon-toolbar--overflow .icon-toolbar__row {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--toolbar-gap);
  padding: 3px 5px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-muted);
}

.icon-toolbar--overflow .icon-toolbar__btn {
  box-sizing: border-box;
  width: var(--toolbar-button);
  min-width: 0;
  height: var(--toolbar-button);
}

.icon-toolbar--overflow .icon-toolbar__sep {
  width: var(--toolbar-separator);
  background: linear-gradient(var(--border), var(--border)) center / 1px 100% no-repeat;
  margin: 0;
}

.icon-toolbar__btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
  flex-shrink: 0;
}

.icon-toolbar__badge {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--primary);
  pointer-events: none;
}

.icon-toolbar__badge--inline {
  position: static;
  margin-left: auto;
}

.icon-toolbar__btn .ui-icon {
  width: 20px;
  height: 20px;
  line-height: 1;
}

.icon-toolbar__btn:hover:not(:disabled) {
  background: var(--surface);
  color: var(--base-text);
  box-shadow: var(--shadow-sm);
}

.icon-toolbar__btn:active:not(:disabled) {
  background: var(--primary-soft);
  color: var(--primary);
}

.icon-toolbar__btn--active {
  background: var(--primary-soft);
  color: var(--primary);
}

.icon-toolbar__btn:disabled {
  color: var(--text-subtle);
  cursor: not-allowed;
  opacity: 0.5;
}

.icon-toolbar__btn--primary {
  background: var(--primary);
  color: #fff;
}

.icon-toolbar__btn--primary:hover:not(:disabled) {
  background: var(--primary-hover);
  color: #fff;
  box-shadow: var(--shadow-sm);
}

.icon-toolbar__btn--primary:active:not(:disabled) {
  background: var(--primary-hover);
  color: #fff;
}

.icon-toolbar__btn--dd {
  width: auto;
  min-width: 30px;
  padding: 0 4px;
}

.icon-toolbar__sep {
  width: 1px;
  height: 20px;
  background: var(--border);
  margin: 0 6px;
  flex-shrink: 0;
}

.icon-toolbar__dd {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
}

.icon-toolbar__menu {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 80;
  box-sizing: border-box;
  min-width: min(230px, 100vw - 16px);
  max-width: calc(100vw - 16px);
  width: max-content;
  max-height: min(70vh, 420px);
  overflow: auto;
  padding: 8px 6px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.icon-toolbar__menu--more {
  right: 0;
  left: auto;
}

.icon-toolbar__menu-sub {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.icon-toolbar__menu-title {
  padding: 2px 8px 4px;
  color: var(--text-muted);
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.icon-toolbar__menu-item {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--base-text);
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  padding: 7px 8px;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

.icon-toolbar__menu-item:hover:not(:disabled) {
  border-color: var(--primary);
  background: var(--primary-soft);
}

.icon-toolbar__menu-item--active {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
}

.icon-toolbar__menu-item--primary {
  border-color: var(--primary);
  background: var(--primary);
  color: #fff;
}

.icon-toolbar__menu-item:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.icon-toolbar__menu-item :deep(.ui-icon) {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

.icon-toolbar__menu-chevron {
  margin-left: auto;
}

.icon-toolbar__menu-item--danger {
  color: var(--danger, #dc2626);
}

.icon-toolbar__menu-item--danger:hover:not(:disabled) {
  border-color: var(--danger, #dc2626);
  background: var(--danger-soft, rgba(220, 38, 38, 0.08));
  color: var(--danger, #dc2626);
}

.icon-toolbar__menu-sep {
  height: 1px;
  margin: 2px 6px;
  background: var(--border);
}
</style>
