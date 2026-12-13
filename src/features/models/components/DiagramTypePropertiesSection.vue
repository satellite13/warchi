<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import { regexTestProperty } from '@/utils/propertyUtils'
import SearchableSelect from '@/components/forms/SearchableSelect.vue'
import PropertyValueField from '@/components/properties/PropertyValueField.vue'

withDefaults(
  defineProps<{
    diagramTypeId: string | null
    /** Пустой список — каталог недоступен: выбор типа скрыт */
    typeOptions: Array<{ id: string; label: string }>
    schema: CustomProperty[]
    values: Record<string, unknown>
    /** attrs диаграммы ещё не загружены: значения неизвестны, редактирование выключено */
    pending?: boolean
    readOnly?: boolean
    /** Тип задан, но в каталоге не найден */
    typeMissing?: boolean
  }>(),
  { pending: false, readOnly: false, typeMissing: false }
)

const emit = defineEmits<{
  setType: [typeId: string]
  setProperty: [key: string, value: unknown]
}>()

const { t } = useI18n()
</script>

<template>
  <section v-if="typeOptions.length > 0 || diagramTypeId" class="dtp">
    <span class="dtp__title">{{ t('diagramTypes.typeLabel') }}</span>
    <div v-if="pending" class="dtp__hint">{{ t('diagramTypes.attrsPending') }}</div>
    <template v-else>
      <SearchableSelect
        :model-value="diagramTypeId ?? ''"
        :options="typeOptions"
        :placeholder="t('diagramTypes.noType')"
        :search-placeholder="t('common.search')"
        :empty-text="t('common.nothingFound')"
        :disabled="readOnly"
        allow-empty
        :empty-label="t('diagramTypes.noType')"
        class="dtp__select"
        @update:model-value="emit('setType', $event)"
      />
      <div v-if="typeMissing" class="dtp__hint dtp__hint--warn">
        {{ t('diagramTypes.typeNotInCatalog') }}
      </div>
      <template v-if="schema.length > 0">
        <span class="dtp__title">{{ t('diagramTypes.typeProperties') }}</span>
        <div v-for="property in schema" :key="property.id" class="dtp__field">
          <span class="dtp__name">
            {{ property.name
            }}<span v-if="property.required" class="dtp__required" :title="t('types.requiredShort')"
              >*</span
            >
          </span>
          <PropertyValueField
            :property="property"
            :model-value="values[property.name]"
            :disabled="readOnly"
            :invalid="
              property.type === 'string' &&
              regexTestProperty(property, String(values[property.name] ?? '')) === false
            "
            :error-text="t('types.regexNoMatch')"
            @update:model-value="emit('setProperty', property.name, $event)"
          />
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.dtp {
  padding: var(--mp-pad, 12px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-bottom: 1px solid var(--border);
}

.dtp__title {
  font-size: 10px;
  font-weight: 600;
  color: var(--text-subtle);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dtp__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dtp__name {
  font-size: 12px;
  color: var(--base-text);
}

.dtp__required {
  margin-left: 2px;
  color: var(--danger);
}

.dtp__hint {
  font-size: 11px;
  color: var(--text-subtle);
}

.dtp__hint--warn {
  color: var(--warning);
}

.dtp__select :deep(.searchable-select__control) {
  padding: 5px 8px;
  font-size: 12px;
}
</style>
