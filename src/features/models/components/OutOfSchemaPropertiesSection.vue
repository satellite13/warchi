<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import CollapsibleSection from '@/components/ui/CollapsibleSection.vue'
import type { OutOfSchemaProperty } from '../utils/outOfSchemaProperties'

withDefaults(
  defineProps<{
    properties: OutOfSchemaProperty[]
    readOnly?: boolean
  }>(),
  { readOnly: false }
)

const emit = defineEmits<{
  remove: [property: OutOfSchemaProperty]
}>()

const { t } = useI18n()
// Свёрнут по умолчанию: блок служебный, раскрывается по клику.
const open = ref(false)
</script>

<template>
  <div v-if="properties.length > 0" class="oos" data-testid="out-of-schema-section">
    <CollapsibleSection
      :title="t('diagramTypes.outOfSchemaTitle')"
      :open="open"
      variant="panel"
      @toggle="open = !open"
    >
      <template #header-extra>
        <span class="oos__count">{{ properties.length }}</span>
      </template>
      <p class="oos__hint">{{ t('diagramTypes.outOfSchemaHint') }}</p>
      <ul class="oos__list">
        <li
          v-for="property in properties"
          :key="`${property.scope}:${property.key}`"
          class="oos__row"
        >
          <div class="oos__text">
            <span class="oos__key">
              {{ property.key }}
              <span v-if="property.scope === 'attrs'" class="oos__badge">
                {{ t('diagramTypes.outOfSchemaAttrsBadge') }}
              </span>
            </span>
            <code class="oos__value" :title="property.display">{{ property.display }}</code>
          </div>
          <button
            v-if="!readOnly"
            type="button"
            class="btn--icon oos__remove"
            :title="t('diagramTypes.outOfSchemaRemove', { key: property.key })"
            :aria-label="t('diagramTypes.outOfSchemaRemove', { key: property.key })"
            @click="emit('remove', property)"
          >
            <UiIcon name="delete" />
          </button>
        </li>
      </ul>
    </CollapsibleSection>
  </div>
</template>

<style scoped>
.oos__count {
  margin-left: auto;
  padding: 2px 6px;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-subtle);
  background: var(--surface-strong);
}

.oos__hint {
  margin: 0 0 8px;
  font-size: 11px;
  color: var(--text-subtle);
  line-height: 1.4;
}

.oos__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.oos__row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
}

.oos__text {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.oos__key {
  font-size: 12px;
  font-weight: 600;
  color: var(--base-text);
  word-break: break-all;
}

.oos__badge {
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 500;
  color: var(--text-muted);
  background: var(--surface-strong);
}

.oos__value {
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.oos__remove {
  flex-shrink: 0;
}
</style>
